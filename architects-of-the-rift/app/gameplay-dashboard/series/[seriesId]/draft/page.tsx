"use client";

// CLEANUP §7: pagina ține starea și acțiunile draftului; calculele sunt în useDraftAnalysis, iar părțile vizuale
// în components/draft/.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useParams, useRouter } from "next/navigation";
import { champions } from "@/app/data/champions";
import { useDraftEngine } from "@/app/hooks/useDraftEngine";
import { initializeSwapStageAssignments } from "@/app/draft-engine/draftEngine";
import { isCurrentPillarReport } from "@/app/draft-engine/draftPillarReport";
import { ChampionContextMenu, ChampionHoverCard } from "@/components/ui/DraftInsights";
import { readStorageItem, safeSetItem } from "@/app/utils/safeStorage";
import MatchResultsDialog from "@/components/ui/MatchResultsDialog";
import { waitForPaint } from "@/app/utils/waitForPaint";
import type { ActiveDraftSeries, DraftGameState, DraftSimulationResult, Side } from "@/app/draft-engine/draftTypes";
import type { Role } from "@/app/types/champion";
import DraftScoutingPanel from "@/components/ui/DraftScoutingPanel";
import CoachMarks from "@/components/ui/CoachMarks";
import LeaveSeriesDialog from "@/components/ui/LeaveSeriesDialog";
import { HelpLinksContext } from "@/components/ui/helpLinksContext";
import { getLaneOrder } from "@/app/draft-engine/laneOrder";
import { DRAFT_STYLES, HOVER_DELAY_MS } from "@/components/draft/draftStyles";
import { championMatchesSearch, getPlayerNameById, getSlotAssignments, getTeamRosterFromSources } from "@/components/draft/draftPageUtils";
import { useDraftAnalysis } from "@/components/draft/useDraftAnalysis";
import DraftHeader from "@/components/draft/DraftHeader";
import DraftFilterBar from "@/components/draft/DraftFilterBar";
import ChampionGrid from "@/components/draft/ChampionGrid";
import DraftActionBar from "@/components/draft/DraftActionBar";
import SidebarPanel from "@/components/draft/SidebarPanel";
import { getGameSettings } from "@/app/utils/gameSettings";

/** ONBOARDING §4: modul DETAILS al draftului (ținut minte). */
const DRAFT_DETAILS_KEY = "rift-ui-draft-details";

// ─── Main page ────────────────────────────────────────────────────────────────
export default function DraftPage() {
  const params = useParams<{ seriesId: string }>();
  const router = useRouter();
  const seriesId = params?.seriesId ?? "";

  const {
    draftSave, series, setSeries, currentGame, currentStep,
    userSide, blueTeam, redTeam, unavailableChampionIds,
    blueLockedChampionIds, redLockedChampionIds,
    blueWins, redWins, isUserTurn, allPicksCompleted,
    canSwapRoles, readyDisabled, commitAction, swapRoles, finishCurrentGame, dismissResults, alreadyPlayed,
  } = useDraftEngine(seriesId);

  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<Role | "all">("all");
  // ONBOARDING §4: draftul pe două niveluri — implicit esențialul; DETAILS adaugă atributele echipei, bara de claritate
  // a identității și NEEDS / WEAK INTO în hover. Ținut minte între sesiuni; închis implicit.
  const [details, setDetails] = useState(() => readStorageItem(DRAFT_DETAILS_KEY) === "true");
  const toggleDetails = () => {
    setDetails((value) => {
      safeSetItem(DRAFT_DETAILS_KEY, value ? "false" : "true");
      return !value;
    });
  };
  // GAME_SETUP §3: Hard se citește din salvare (blocat la începutul carierei), nu din `rift-ui-draft-details`;
  // fără DETAILS, deci `showDetails` e mereu fals în Hard.
  const hard = getGameSettings(draftSave).draftDetail === "hard";
  const showDetails = details && !hard;
  const [selectedChampionId, setSelectedChampionId] = useState<string | null>(null);
  const [openSwapRole, setOpenSwapRole] = useState<Role | null>(null);
  const swapMenuContainerRef = useRef<HTMLDivElement | null>(null);
  const [resultsGameNumber, setResultsGameNumber] = useState<number | null>(null);
  const [resultsSeriesFinished, setResultsSeriesFinished] = useState(false);
  // DRAFT_LOCK §2: „Leave the series?” (back-ul browserului și butonul EXIT DRAFT).
  const [leaveOpen, setLeaveOpen] = useState(false);
  const openLeave = useCallback(() => setLeaveOpen(true), []);
  const closeLeave = useCallback(() => setLeaveOpen(false), []);
  // Seria are deja rezultat (link vechi, reîncărcare după final): înapoi la dashboard, nu un draft nou.
  useEffect(() => {
    if (alreadyPlayed) router.replace("/gameplay-dashboard");
  }, [alreadyPlayed, router]);
  // DRAFT_PICK_ORDER_SLOTS §3.3: confirmarea pentru campioni pe roluri greșite, lângă DRAFT READY.
  const [confirmOffRole, setConfirmOffRole] = useState(false);
  const [readyLoading, setReadyLoading] = useState(false);
  const readyRunning = useRef(false);
  // FEEDBACK_FIXES §7.3: hover pe campion (grilă / sloturi), după ~250 ms.
  const [hovered, setHovered] = useState<{ championId: string; side: Side; rect: DOMRect } | null>(null);
  const hoverTimerRef = useRef<number | null>(null);
  function handleChampionHover(championId: string, side: Side, element: HTMLElement) {
    if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = window.setTimeout(() => setHovered({ championId, side, rect: element.getBoundingClientRect() }), HOVER_DELAY_MS);
  }
  function handleChampionHoverEnd() {
    if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current);
    hoverTimerRef.current = null;
    setHovered(null);
  }
  useEffect(() => () => { if (hoverTimerRef.current) window.clearTimeout(hoverTimerRef.current); }, []);
  // FEEDBACK_FIXES §8: click dreapta pe campion → gradele și winrate-ul jucătorilor (nu blochează draftul).
  const [contextMenu, setContextMenu] = useState<{ championId: string; x: number; y: number } | null>(null);
  const closeContextMenu = useCallback(() => setContextMenu(null), []);
  function handleChampionContextMenu(championId: string, event: React.MouseEvent) {
    event.preventDefault();
    handleChampionHoverEnd();
    setContextMenu({ championId, x: event.clientX + 4, y: event.clientY + 4 });
  }

  // CLEANUP §7: calculele derivate (rolurile pentru analiză, identitatea, hover-ul, mastery, off-role).
  const analysis = useDraftAnalysis({
    draftSave, series, currentGame, currentStep, userSide, blueTeam, redTeam, isUserTurn, allPicksCompleted,
    roleFilter, selectedChampionId, hovered, contextMenu,
  });

  useEffect(() => {
    if (!series || !currentGame || currentStep || !allPicksCompleted) return;
    if (Object.keys(currentGame.assignmentsBlue).length > 0 && Object.keys(currentGame.assignmentsRed).length > 0) return;
    setSeries((prev) => {
      if (!prev) return prev;
      // §3.2: echipa AI se aranjează pe roluri; userul rămâne în ordinea pick-urilor (își face singur swap-ul).
      return { ...prev, games: prev.games.map((g) => g.number === currentGame.number ? initializeSwapStageAssignments(g, prev, draftSave) : g) };
    });
  }, [series, currentGame, currentStep, allPicksCompleted, setSeries, draftSave]);

  // Dialogul de rezultate apare când jocul terminat are simularea în serie.
  // DRAFT_LOCK §2.4: între jocuri, jocul cu rezultatele deschise e salvat în serie (rămâne deschis la reîncărcare).
  const shownResultsGame = resultsGameNumber ?? series?.pendingResultsGame ?? null;
  const resultsGame =
    series && shownResultsGame !== null ? series.games.find((g) => g.number === shownResultsGame) ?? null : null;
  const resultsSimulation: DraftSimulationResult | null =
    resultsGame?.completed && resultsGame.simulation ? resultsGame.simulation : null;
  // DRAFT_THINKING §8: raportul pe piloni al echipei userului din jocul afișat (side-urile se schimbă între jocuri).
  const resultsUserSide: Side | null = resultsSimulation && draftSave?.controlledTeamSlug
    ? resultsSimulation.blueTeamSlug === draftSave.controlledTeamSlug
      ? "blue"
      : resultsSimulation.redTeamSlug === draftSave.controlledTeamSlug
        ? "red"
        : null
    : null;
  // Rapoartele din salvările vechi au alți piloni (priority / cohesion / …): nu le afișăm.
  const rawPillarReport = resultsGame && resultsUserSide
    ? (resultsUserSide === "blue" ? resultsGame.pillarReportBlue : resultsGame.pillarReportRed) ?? null
    : null;
  const resultsPillarReport = isCurrentPillarReport(rawPillarReport) ? rawPillarReport : null;

  const filteredChampions = useMemo(() =>
    [...champions]
      .sort((a, b) => a.name.localeCompare(b.name))
      .filter((c) => championMatchesSearch(c, search))
      .filter((c) => roleFilter === "all" ? true : c.roles.includes(roleFilter)),
    [roleFilter, search]
  );

  function handleChampionClick(championId: string) {
    if (!isUserTurn || !currentStep || unavailableChampionIds.has(championId)) return;
    setSelectedChampionId((prev) => (prev === championId ? null : championId));
  }

  function handleLockIn() {
    if (!isUserTurn || !currentStep || !selectedChampionId || unavailableChampionIds.has(selectedChampionId)) return;
    commitAction(selectedChampionId, currentStep.side, currentStep.action);
    setSelectedChampionId(null);
    setOpenSwapRole(null);
  }

  async function handleReady() {
    if (!currentGame || !series || readyRunning.current) return;
    // §3.3: campioni pe roluri pe care nu le joacă → o confirmare (nu blochează).
    if (offRoleSlots.length > 0 && !confirmOffRole) {
      setConfirmOffRole(true);
      return;
    }
    // INTERNATIONALS §1: simularea jocului (~100–200 ms): spinner pe buton întâi, click-urile repetate se ignoră.
    readyRunning.current = true;
    setReadyLoading(true);
    try {
      await waitForPaint();
      resolveReadyGame(currentGame, series);
    } finally {
      readyRunning.current = false;
      setReadyLoading(false);
    }
  }

  function resolveReadyGame(currentGame: DraftGameState, series: ActiveDraftSeries) {
    setConfirmOffRole(false);
    const completedGameNumber = currentGame.number;
    // Ce e în sloturi intră în simulare: asignarea userului salvată nu se recalculează.
    const resolvedGame = initializeSwapStageAssignments(currentGame, series, draftSave);
    flushSync(() => {
      setSeries((prev) => {
        if (!prev) return prev;
        return { ...prev, games: prev.games.map((g) => g.number === resolvedGame.number ? resolvedGame : g) };
      });
    });
    const result = finishCurrentGame();
    // STORAGE_SAFETY §1: rezultatul nu s-a salvat (memoria plină): fără ecranul de rezultate, banner-ul spune de ce.
    if (result === "unsaved") return;
    setSelectedChampionId(null);
    setOpenSwapRole(null);
    setResultsSeriesFinished(result === "series-finished");
    setResultsGameNumber(completedGameNumber);
  }

  function handleFilterToggle(nextFilter: Role | "all") {
    if (nextFilter === "all") { setRoleFilter("all"); return; }
    setRoleFilter((prev) => prev === nextFilter ? "all" : nextFilter);
  }

  function handleSwapMenuToggle(role: Role) {
    if (!currentGame || !canSwapRoles) return;
    const ua = userSide === "blue"
      ? getSlotAssignments(currentGame.assignmentsBlue, currentGame.picksBlue, true)
      : getSlotAssignments(currentGame.assignmentsRed, currentGame.picksRed, true);
    if (!ua[role]) return;
    setOpenSwapRole((prev) => (prev === role ? null : role));
  }

  function handleRoleSwap(sourceRole: Role, targetRole: Role) {
    if (!canSwapRoles || sourceRole === targetRole) return;
    swapRoles(userSide, sourceRole, targetRole);
    setOpenSwapRole(null);
    setConfirmOffRole(false);
  }

  useEffect(() => {
    if (!openSwapRole) return;
    function handlePointerDown(e: MouseEvent) {
      const container = swapMenuContainerRef.current;
      if (!container || container.contains(e.target as Node)) return;
      setOpenSwapRole(null);
    }
    window.addEventListener("mousedown", handlePointerDown);
    return () => window.removeEventListener("mousedown", handlePointerDown);
  }, [openSwapRole]);

  if (!series || !currentGame || !blueTeam || !redTeam || !analysis) {
    return (
      <main style={{ minHeight: "100dvh", background: "var(--bg-main)", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <style>{DRAFT_STYLES}</style>
        <p className="label" style={{ color: "var(--text-muted)" }}>LOADING DRAFT...</p>
      </main>
    );
  }

  const {
    masteryPlayer, rosterBlue, rosterRed, scoutedTeam, previewAssignmentsBlue, previewAssignmentsRed, previewBans,
    showMasteryWarnings, offRoleSlots, identityBlue, identityRed, attributesBlue, attributesRed,
    hoveredChampion, hoverPreview, traitPreview, contextChampion, userTeam, enemyTeam, contextMatchups, hoverMatchups,
  } = analysis;

  return (
    // DRAFT_LOCK §3: nimic din pagina seriei nu duce în altă pagină (tooltip-urile arată textul lung, fără link).
    <HelpLinksContext value="series">
    <main style={{ minHeight: "100dvh", height: "100dvh", background: "var(--bg-main)", display: "flex", flexDirection: "column", overflow: "hidden" }}>
      <style>{DRAFT_STYLES}</style>

      {/* ── TOP HEADER — bans + title ── */}
      <DraftHeader
        bo={series.bo}
        currentStep={currentStep}
        isUserTurn={isUserTurn}
        previewBans={previewBans}
        blueTeam={blueTeam}
        redTeam={redTeam}
        onExit={openLeave}
      />

      {/* ── MAIN ROW — sidebars + grid ── */}
      <div style={{ display: "flex", flex: 1, overflow: "hidden" }}>

        {/* Blue sidebar */}
        <SidebarPanel
          side="blue"
          isUser={userSide === "blue"}
          details={showDetails}
          hard={hard}
          team={blueTeam}
          score={blueWins}
          assignments={previewAssignmentsBlue}
          enemyAssignments={previewAssignmentsRed}
          laneOrder={getLaneOrder(currentGame, "blue", { blue: previewAssignmentsBlue, red: previewAssignmentsRed })}
          showSwap={canSwapRoles && userSide === "blue"}
          openSwapRole={userSide === "blue" ? openSwapRole : null}
          onSwapToggle={handleSwapMenuToggle}
          onSwapSelect={handleRoleSwap}
          swapMenuContainerRef={userSide === "blue" ? swapMenuContainerRef : null}
          lockedChampionIds={blueLockedChampionIds}
          identity={identityBlue}
          attributes={attributesBlue}
          traitPreview={userSide === "blue" ? traitPreview : null}
          onChampionHover={handleChampionHover}
          onChampionHoverEnd={handleChampionHoverEnd}
          roster={getTeamRosterFromSources({ team: blueTeam, save: draftSave })}
          currentStep={currentStep}
          isUserTurn={isUserTurn}
          showMasteryWarnings={showMasteryWarnings && userSide === "blue" && !hard}
        />

        <div style={{ width: "1px", background: "var(--divider)", flexShrink: 0 }} />

        {/* Center section */}
        <section style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>

          {/* Filters */}
          <DraftFilterBar
            roleFilter={roleFilter}
            onFilterToggle={handleFilterToggle}
            details={showDetails}
            onToggleDetails={toggleDetails}
            hideDetails={hard}
            search={search}
            onSearchChange={setSearch}
          />

          {/* ROSTERS_SCOUTING §4: scouting-ul adversarului, doar în prima fază de ban-uri */}
          {currentGame.phaseIndex === 0 && scoutedTeam.slug && (
            <DraftScoutingPanel key={`${series.seriesId}-${currentGame.number}`} teamSlug={scoutedTeam.slug} teamName={scoutedTeam.name} userRegion={draftSave?.region ?? "lck"} />
          )}

          {/* Champion grid */}
          <div className="draft-scroll" style={{ flex: 1, overflowY: "auto", overflowX: "hidden", padding: "10px 14px 14px" }}>
            <ChampionGrid
              champions={filteredChampions}
              selectedChampionId={selectedChampionId}
              unavailableChampionIds={unavailableChampionIds}
              isUserTurn={isUserTurn}
              onChampionClick={handleChampionClick}
              masteryPlayer={masteryPlayer}
              onChampionHover={(championId, element) => handleChampionHover(championId, userSide, element)}
              onChampionHoverEnd={handleChampionHoverEnd}
              onChampionContextMenu={handleChampionContextMenu}
            />
          </div>

          {/* Action bar */}
          <DraftActionBar
            currentStep={currentStep}
            isUserTurn={isUserTurn}
            selectedChampionId={selectedChampionId}
            unavailableChampionIds={unavailableChampionIds}
            onLockIn={handleLockIn}
            confirmOffRole={confirmOffRole}
            offRoleSlots={offRoleSlots}
            onCancelOffRole={() => setConfirmOffRole(false)}
            onReady={handleReady}
            readyDisabled={readyDisabled}
            readyLoading={readyLoading}
          />
        </section>

        <div style={{ width: "1px", background: "var(--divider)", flexShrink: 0 }} />

        {/* Red sidebar */}
        <SidebarPanel
          side="red"
          isUser={userSide === "red"}
          details={showDetails}
          hard={hard}
          team={redTeam}
          score={redWins}
          assignments={previewAssignmentsRed}
          enemyAssignments={previewAssignmentsBlue}
          laneOrder={getLaneOrder(currentGame, "red", { blue: previewAssignmentsBlue, red: previewAssignmentsRed })}
          showSwap={canSwapRoles && userSide === "red"}
          openSwapRole={userSide === "red" ? openSwapRole : null}
          onSwapToggle={handleSwapMenuToggle}
          onSwapSelect={handleRoleSwap}
          swapMenuContainerRef={userSide === "red" ? swapMenuContainerRef : null}
          lockedChampionIds={redLockedChampionIds}
          identity={identityRed}
          attributes={attributesRed}
          traitPreview={userSide === "red" ? traitPreview : null}
          onChampionHover={handleChampionHover}
          onChampionHoverEnd={handleChampionHoverEnd}
          roster={getTeamRosterFromSources({ team: redTeam, save: draftSave })}
          currentStep={currentStep}
          isUserTurn={isUserTurn}
          alignRight
          showMasteryWarnings={showMasteryWarnings && userSide === "red" && !hard}
        />
      </div>

      {contextMenu && contextChampion && (
        <ChampionContextMenu
          key={`${contextMenu.championId}:${contextMenu.x}:${contextMenu.y}`}
          champion={contextChampion}
          position={{ x: contextMenu.x, y: contextMenu.y }}
          ours={{ name: userTeam.name, abbreviation: userTeam.abbreviation, slug: userTeam.slug, roster: userSide === "blue" ? rosterBlue : rosterRed }}
          theirs={{ name: enemyTeam.name, abbreviation: enemyTeam.abbreviation, slug: enemyTeam.slug, roster: userSide === "blue" ? rosterRed : rosterBlue }}
          matchups={contextMatchups}
          onClose={closeContextMenu}
          hard={hard}
        />
      )}

      {hovered && hoveredChampion && !contextMenu && (
        <ChampionHoverCard champion={hoveredChampion} anchor={hovered.rect} preview={hoverPreview} matchups={hoverMatchups} details={showDetails} hard={hard} />
      )}

      {/* ONBOARDING §3: primul draft (sub dialogul de rezultate, care are tipul lui). */}
      {/* GAME_SETUP §3: în Hard, varianta fără DETAILS și avertismente. */}
      {hard ? (
        <CoachMarks tip="first-draft-hard" active={!resultsSimulation} />
      ) : (
        <CoachMarks tip="first-draft" active={!resultsSimulation} />
      )}

      <MatchResultsDialog
        open={Boolean(resultsSimulation)}
        simulation={resultsSimulation}
        onPrimaryAction={() => {
          setResultsGameNumber(null);
          dismissResults();
          if (resultsSeriesFinished) router.push("/gameplay-dashboard");
        }}
        primaryLabel={resultsSeriesFinished ? "BACK TO DASHBOARD" : "GO NEXT GAME"}
        pillarReport={resultsPillarReport}
        userSide={resultsUserSide}
        isSeriesComplete={resultsSeriesFinished}
        seriesMvpName={
          resultsSeriesFinished
            ? getPlayerNameById(
                (resultsSimulation as DraftSimulationResult & { seriesMvpPlayerId?: string | null })
                  ?.seriesMvpPlayerId ?? null
              )
            : undefined
        }
      />
      <CoachMarks tip="first-result" active={Boolean(resultsSimulation)} />
      <LeaveSeriesDialog active={!resultsSeriesFinished} open={leaveOpen} onOpen={openLeave} onClose={closeLeave} />
    </main>
    </HelpLinksContext>
  );
}
