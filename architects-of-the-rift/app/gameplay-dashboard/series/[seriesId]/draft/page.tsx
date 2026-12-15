"use client";


import TeamLogo from "@/components/ui/TeamLogo";
import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { useParams, useRouter } from "next/navigation";
import { champions } from "@/app/data/champions";
import { players } from "@/app/data/players";
import { useDraftEngine } from "@/app/hooks/useDraftEngine";
import { initializeSwapStageAssignments } from "@/app/draft-engine/draftEngine";
import { getOpenRolesForPickedChampions, getPreferredRolesForChampion, mapPicksToRoleOrder, resolveRoleAssignments } from "@/app/draft-engine/draftRoleResolver";
import { isCurrentPillarReport } from "@/app/draft-engine/draftPillarReport";
import {
  getChampionMatchupsVs,
  getIdentitySummary,
  getPickPreview,
  getTeamAttributes,
  type IdentitySummary,
  type TeamAttributes,
} from "@/app/draft-engine/draftInsights";
import {
  ChampionContextMenu,
  ChampionHoverCard,
  CompIdentityIndicator,
  CompositionWarnings,
  GRADE_COLORS,
  TeamAttributesPanel,
} from "@/components/ui/DraftInsights";
import { readStorageItem, safeSetItem } from "@/app/utils/safeStorage";
import MatchResultsDialog from "@/components/ui/MatchResultsDialog";
import { ButtonLabel, ButtonSpinner } from "@/components/ui/Button";
import { waitForPaint } from "@/app/utils/waitForPaint";
import type { ActiveDraftSeries, DraftGameState, DraftSave, DraftSimulationResult, DraftStep, Side } from "@/app/draft-engine/draftTypes";
import type { Champion, Role } from "@/app/types/champion";
import type { Player } from "@/app/types/player";
import type { ChampionMasteryGrade } from "@/app/types/championMastery";
import { getChampionGrade } from "@/app/utils/championMasteryUtils";
import DraftScoutingPanel from "@/components/ui/DraftScoutingPanel";
import { traitShort } from "@/app/data/glossary";
import InfoTip from "@/components/ui/InfoTip";
import CoachMarks from "@/components/ui/CoachMarks";
import LeaveSeriesDialog from "@/components/ui/LeaveSeriesDialog";
import { InSeriesContext } from "@/components/ui/inSeriesContext";
import { getResourceDemand } from "@/app/draft-engine/championResource";
import { PLAYER_TRAIT_INFO, isActiveTrait } from "@/app/types/playerTraits";
import { getTraitTone } from "@/app/utils/playerTraitUtils";
import { getLaneOrder, type LaneOrder } from "@/app/draft-engine/laneOrder";
import { teamSetupFor } from "@/app/draft-engine/traitEffects";

const CHAMPION_CARD_SIZE = 86;
const CHAMPION_CARD_GAP = 5;
const CHAMPION_GRID_COLUMNS = 6;
const MINI_SLOT_SIZE = 34;
/** §7.3: hover-ul pe campion apare după atât. */
const HOVER_DELAY_MS = 250;

const ROLE_ORDER: Role[] = ["top", "jungle", "mid", "adc", "support"];
const FILTERS: Array<{ key: Role | "all"; label: string; icon: string }> = [
  { key: "top", label: "TOP", icon: "/pictures/filter-tag.png" },
  { key: "jungle", label: "JG", icon: "/pictures/filter-tag-1.png" },
  { key: "mid", label: "MID", icon: "/pictures/filter-tag-2.png" },
  { key: "adc", label: "ADC", icon: "/pictures/filter-tag-3.png" },
  { key: "support", label: "SUP", icon: "/pictures/filter-tag-4.png" },
];

const ROLE_ICONS: Record<Role, string> = {
  top: "/pictures/filter-tag.png",
  jungle: "/pictures/filter-tag-1.png",
  mid: "/pictures/filter-tag-2.png",
  adc: "/pictures/filter-tag-3.png",
  support: "/pictures/filter-tag-4.png",
};

function getChampionById(id: string) {
  return champions.find((c) => c.id === id) ?? null;
}
function getPlayerNameById(id: string | null | undefined): string | undefined {
  if (!id) return undefined;
  return players.find((p) => p.id === id)?.name;
}
function championMatchesSearch(champion: Champion, query: string) {
  if (!query.trim()) return true;
  const q = query.trim().toLowerCase();
  return champion.name.toLowerCase().includes(q) || champion.id.toLowerCase().includes(q);
}
function getRoleLabel(role: Role) {
  if (role === "top") return "TOP";
  if (role === "jungle") return "JUNGLE";
  if (role === "mid") return "MID";
  if (role === "adc") return "ADC";
  return "SUPPORT";
}
function getSwapLabel(role: Role) {
  if (role === "top") return "SWAP TOP";
  if (role === "jungle") return "SWAP JUNGLE";
  if (role === "mid") return "SWAP MID";
  if (role === "adc") return "SWAP ADC";
  return "SWAP SUPP";
}

function getTeamRosterFromSources({ team, save }: { team: unknown; save: DraftSave | null }): Partial<Record<Role, string>> {
  if (!team || typeof team !== "object") return {};
  const typedTeam = team as { slug?: string; roster?: Partial<Record<Role, string>> };
  const teamSlug = typedTeam.slug ?? "";
  const baseRoster = typedTeam.roster && typeof typedTeam.roster === "object" ? typedTeam.roster : {};
  if (!save) return baseRoster;
  const updatedRoster = teamSlug ? save.updatedTeamRosters?.[teamSlug] : undefined;
  if (updatedRoster && typeof updatedRoster === "object") return updatedRoster;
  if (teamSlug && save.controlledTeamSlug === teamSlug && save.roster) return save.roster;
  return baseRoster;
}

/**
 * DRAFT_PICK_ORDER_SLOTS §3.1 — ce se afișează în sloturi (ca în pro): în timpul draftului, pick-urile în
 * ordinea în care au fost luate (pick-ul i → slotul i), pentru ambele echipe; după ultimul pick, asignarea
 * salvată (AI: aranjată pe roluri; user: ordinea pick-urilor + swap-urile lui). Asta intră în simulare.
 */
function getSlotAssignments(savedAssignments: Partial<Record<Role, string>>, picks: string[], swapStage: boolean) {
  if (swapStage && Object.keys(savedAssignments).length > 0) return savedAssignments;
  return mapPicksToRoleOrder(picks);
}

/**
 * Rolurile probabile (din roster + rolurile blocate), folosite doar în calcule (identitate, hover, matchup-uri),
 * nu afișate. Un pick care nu încape (combinație imposibilă) ia primul rol liber.
 */
function getAnalysisRoles(
  picks: string[],
  roster: Partial<Record<Role, string>>,
  pickRoles: Partial<Record<string, Role>> | undefined
) {
  const assignments = resolveRoleAssignments(picks, roster, pickRoles ?? {});
  const placed = new Set(Object.values(assignments));
  for (const championId of picks) {
    if (placed.has(championId)) continue;
    const openRole = ROLE_ORDER.find((role) => !assignments[role]);
    if (openRole) assignments[openRole] = championId;
  }
  return assignments;
}

function getPreviewBans(game: DraftGameState, currentStep: DraftStep | null, selectedChampionId: string | null, userSide: Side, isUserTurn: boolean) {
  let bansBlue = [...game.bansBlue];
  let bansRed = [...game.bansRed];
  if (currentStep && selectedChampionId && isUserTurn && currentStep.action === "ban") {
    if (userSide === "blue") bansBlue = [...bansBlue, selectedChampionId];
    if (userSide === "red") bansRed = [...bansRed, selectedChampionId];
  }
  return { bansBlue, bansRed };
}

// ─── Draft-specific scoped styles ─────────────────────────────────────────────
// Only styles that can't be expressed with existing globals.css classes.
const DRAFT_STYLES = `
  .draft-pick-slot {
    position: relative;
    overflow: hidden;
    clip-path: polygon(0 0, 94% 0, 100% 6%, 100% 100%, 0 100%);
    transition: box-shadow 0.2s ease;
  }
  .draft-pick-slot-right {
    clip-path: polygon(0 0, 100% 0, 100% 100%, 6% 100%, 0 94%);
  }
  .draft-pick-slot-active {
    box-shadow: 0 0 0 1px var(--primary), 0 0 14px rgba(16,228,249,0.25);
  }
  .draft-champ-btn {
    transition: transform 0.12s ease, filter 0.12s ease;
  }
  .draft-champ-btn:not([aria-disabled="true"]):hover .draft-champ-img {
    filter: brightness(1.18);
    transform: scale(1.03);
  }
  .draft-champ-btn[aria-disabled="true"] {
    cursor: not-allowed;
  }
  .draft-champ-img {
    transition: filter 0.12s ease, transform 0.12s ease;
  }
  .draft-ban-active {
    box-shadow: 0 0 0 1px var(--danger), 0 0 8px rgba(239,68,68,0.3);
  }
  .draft-lock-btn {
    background: var(--primary);
    color: var(--bg-main);
    font-family: "Spiegel", sans-serif;
    font-size: 14px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.12em;
    border: none;
    padding: 11px 44px;
    clip-path: polygon(10px 0%, 100% 0%, calc(100% - 10px) 100%, 0% 100%);
    cursor: pointer;
    transition: background 0.15s ease, box-shadow 0.15s ease;
  }
  .draft-lock-btn:hover:not(:disabled) {
    background: var(--primary-hover);
    box-shadow: 0 0 20px rgba(16,228,249,0.35);
  }
  .draft-lock-btn:disabled {
    background: var(--bg-elevated);
    color: var(--text-muted);
    box-shadow: none;
    cursor: not-allowed;
  }
  .draft-ready-btn {
    background: transparent;
    color: var(--primary);
    font-family: "Spiegel", sans-serif;
    font-size: 14px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.12em;
    border: 1px solid var(--primary);
    padding: 11px 36px;
    clip-path: polygon(10px 0%, 100% 0%, calc(100% - 10px) 100%, 0% 100%);
    cursor: pointer;
    transition: background 0.15s ease, box-shadow 0.15s ease;
  }
  .draft-ready-btn:hover:not(:disabled) {
    background: rgba(16,228,249,0.08);
    box-shadow: 0 0 14px rgba(16,228,249,0.2);
  }
  .draft-ready-btn:disabled {
    border-color: var(--border-default);
    color: var(--text-muted);
    box-shadow: none;
    cursor: not-allowed;
  }
  .draft-ready-btn[aria-busy="true"] {
    position: relative;
    border-color: var(--primary);
    cursor: wait;
  }
  .draft-scroll::-webkit-scrollbar { width: 3px; }
  .draft-scroll::-webkit-scrollbar-track { background: transparent; }
  .draft-scroll::-webkit-scrollbar-thumb { background: var(--border-default); border-radius: 2px; }
  .draft-filter-btn { transition: opacity 0.15s ease, filter 0.15s ease; }
  .draft-filter-btn:hover { opacity: 0.85 !important; }
  @keyframes draft-pulse {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.4; }
  }
  .draft-picking-pulse { animation: draft-pulse 1.4s ease-in-out infinite; }

  @keyframes draft-side-glow {
    0%, 100% { box-shadow: inset 0 0 20px rgba(16,228,249,0.04); }
    50%      { box-shadow: inset 0 0 30px rgba(16,228,249,0.10); }
  }
  .draft-active-side {
    animation: draft-side-glow 2.4s ease-in-out infinite;
  }

  /* ── Custom mastery tooltip (0.4s delay, position-aware) ──────────────── */
  [data-mastery-tip] {
    position: relative;
  }
  [data-mastery-tip]::after {
    content: attr(data-mastery-tip);
    position: absolute;
    bottom: calc(100% + 6px);
    padding: 5px 10px;
    border-radius: 6px;
    background: rgba(20,20,26,0.94);
    border: 1px solid rgba(255,255,255,0.12);
    color: rgba(255,255,255,0.88);
    font-size: 11px;
    font-weight: 500;
    font-family: "Spiegel", sans-serif;
    letter-spacing: 0.02em;
    line-height: 1.3;
    white-space: nowrap;
    pointer-events: none;
    z-index: 50;
    opacity: 0;
    transition: opacity 0.12s ease 0s;
  }
  [data-mastery-tip]:hover::after {
    opacity: 1;
    transition: opacity 0.12s ease 0.4s;
  }
  [data-tip-align="left"]::after  { left: 0; }
  [data-tip-align="center"]::after { left: 50%; transform: translateX(-50%); }
  [data-tip-align="right"]::after  { right: 0; }
`;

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

  // ── Mastery overlay: resolve which player's mastery to show ───────────────
  const masteryPlayer = useMemo(() => {
    if (roleFilter === "all" || !currentStep || !blueTeam || !redTeam) return null;
    const role = roleFilter as Role;
    const isBan = currentStep.action === "ban";
    const relevantTeam = isBan
      ? (userSide === "blue" ? redTeam : blueTeam)
      : (userSide === "blue" ? blueTeam : redTeam);
    const roster = getTeamRosterFromSources({ team: relevantTeam, save: draftSave });
    const playerId = roster[role];
    if (!playerId) return null;
    const player = players.find((p) => p.id === playerId);
    return player ?? null;
  }, [roleFilter, currentStep, userSide, blueTeam, redTeam, draftSave]);

  if (!series || !currentGame || !blueTeam || !redTeam) {
    return (
      <main style={{ minHeight: "100dvh", background: "var(--bg-main)", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <style>{DRAFT_STYLES}</style>
        <p className="label" style={{ color: "var(--text-muted)" }}>LOADING DRAFT...</p>
      </main>
    );
  }

  const rosterBlue = getTeamRosterFromSources({ team: blueTeam, save: draftSave });
  const rosterRed = getTeamRosterFromSources({ team: redTeam, save: draftSave });
  // §3.1: sloturile (afișare) în ordinea pick-urilor până la ultimul pick; rolurile probabile doar pentru calcule.
  const swapStage = allPicksCompleted && !currentStep;
  const currentAssignmentsBlue = getSlotAssignments(currentGame.assignmentsBlue, currentGame.picksBlue, swapStage);
  const currentAssignmentsRed = getSlotAssignments(currentGame.assignmentsRed, currentGame.picksRed, swapStage);
  const analysisBlue = swapStage ? currentAssignmentsBlue : getAnalysisRoles(currentGame.picksBlue, rosterBlue, currentGame.pickRolesBlue);
  const analysisRed = swapStage ? currentAssignmentsRed : getAnalysisRoles(currentGame.picksRed, rosterRed, currentGame.pickRolesRed);

  // ROSTERS_SCOUTING §4: scouting-ul adversarului în prima fază de ban-uri (panou închis implicit, doar afișare).
  const scoutedTeam = userSide === "blue" ? redTeam : blueTeam;

  const previewAssignmentsBlue = selectedChampionId && isUserTurn && currentStep?.action === "pick" && currentStep.side === "blue"
    ? mapPicksToRoleOrder([...currentGame.picksBlue, selectedChampionId])
    : currentAssignmentsBlue;

  const previewAssignmentsRed = selectedChampionId && isUserTurn && currentStep?.action === "pick" && currentStep.side === "red"
    ? mapPicksToRoleOrder([...currentGame.picksRed, selectedChampionId])
    : currentAssignmentsRed;

  const previewBans = getPreviewBans(currentGame, currentStep, selectedChampionId, userSide, isUserTurn);
  // FEEDBACK_FIXES §9: avertismentul F / D doar după toate cele 10 pick-uri (etapa de asignare, înainte de
  // confirmare): până atunci flex-urile pot schimba rolurile. Se recalculează după fiecare swap.
  const showMasteryWarnings = swapStage;
  // §3.3: campionii userului pe un rol care nu e în `roles` lor (după aranjamentul real din sloturi).
  const userSlots = userSide === "blue" ? currentAssignmentsBlue : currentAssignmentsRed;
  const offRoleSlots = swapStage
    ? ROLE_ORDER.flatMap((role) => {
        const champion = userSlots[role] ? getChampionById(userSlots[role]!) : null;
        return champion && !champion.roles.includes(role) ? [champion.name] : [];
      })
    : [];

  // §7.1 / §7.2: identitatea și atributele fiecărei echipe (informație publică pentru ambele).
  const identityBlue = getIdentitySummary(currentGame.picksBlue, analysisBlue);
  const identityRed = getIdentitySummary(currentGame.picksRed, analysisRed);
  const attributesBlue = getTeamAttributes(currentGame.picksBlue, currentGame.picksRed);
  const attributesRed = getTeamAttributes(currentGame.picksRed, currentGame.picksBlue);

  // §7.3: hover — preview dacă e rândul userului la pick, matchup-uri contra pick-urilor adversarului.
  const hoveredChampion = hovered ? getChampionById(hovered.championId) ?? null : null;
  const hoverPreview = (() => {
    if (!hoveredChampion || !hovered || hovered.side !== userSide || !isUserTurn || currentStep?.action !== "pick") return null;
    const ownPicks = userSide === "blue" ? currentGame.picksBlue : currentGame.picksRed;
    if (ownPicks.includes(hoveredChampion.id)) return null;
    const roster = userSide === "blue" ? rosterBlue : rosterRed;
    const pickRoles = userSide === "blue" ? currentGame.pickRolesBlue : currentGame.pickRolesRed;
    return getPickPreview(ownPicks, hoveredChampion.id, getAnalysisRoles([...ownPicks, hoveredChampion.id], roster, pickRoles));
  })();
  // PLAYER_TRAITS §1.5 pct. 4: la hover pe un campion (rândul userului, pick), trait-urile jucătorului de pe rolul
  // proiectat se colorează după el (preview).
  const traitPreview = (() => {
    if (!hoveredChampion || !hovered || hovered.side !== userSide || !isUserTurn || currentStep?.action !== "pick") return null;
    const ownPicks = userSide === "blue" ? currentGame.picksBlue : currentGame.picksRed;
    if (ownPicks.includes(hoveredChampion.id)) return null;
    const roster = userSide === "blue" ? rosterBlue : rosterRed;
    const pickRoles = userSide === "blue" ? currentGame.pickRolesBlue : currentGame.pickRolesRed;
    const roles = getAnalysisRoles([...ownPicks, hoveredChampion.id], roster, pickRoles);
    const role = ROLE_ORDER.find((entry) => roles[entry] === hoveredChampion.id);
    return role ? { role, championId: hoveredChampion.id } : null;
  })();
  const contextChampion = contextMenu ? getChampionById(contextMenu.championId) ?? null : null;
  const userTeam = userSide === "blue" ? blueTeam : redTeam;
  const enemyTeam = userSide === "blue" ? redTeam : blueTeam;
  // PLAYTEST_1_FIXES §3.2: matchup-urile de linie doar pe rolurile pe care campionul le poate juca în echipa lui
  // (deja ales → rolul din sloturi; candidat → rolurile lui încă libere, primul cel proiectat). Rolul inamicului e
  // sigur în etapa de swap sau dacă are un singur rol; altfel linia spune „(if Rumble goes top)”.
  const matchupRolesFor = (championId: string, side: Side): Role[] => {
    const champion = getChampionById(championId);
    if (!champion) return [];
    const picks = side === "blue" ? currentGame.picksBlue : currentGame.picksRed;
    const analysis = side === "blue" ? analysisBlue : analysisRed;
    const assigned = ROLE_ORDER.find((role) => analysis[role] === championId);
    if (assigned) return [assigned];
    const roster = side === "blue" ? rosterBlue : rosterRed;
    const pickRoles = side === "blue" ? currentGame.pickRolesBlue : currentGame.pickRolesRed;
    const open = getOpenRolesForPickedChampions(picks, roster, pickRoles);
    const projected = getPreferredRolesForChampion(picks, championId, roster, pickRoles)[0];
    const possible = champion.roles.filter((role) => open.includes(role));
    if (!possible.length) return projected ? [projected] : champion.roles;
    return projected && possible.includes(projected) ? [projected, ...possible.filter((role) => role !== projected)] : possible;
  };
  const isRoleCertain = (championId: string) => swapStage || (getChampionById(championId)?.roles.length ?? 1) <= 1;

  const contextMatchups = contextChampion
    ? getChampionMatchupsVs(contextChampion, userSide === "blue" ? analysisRed : analysisBlue, matchupRolesFor(contextChampion.id, userSide), isRoleCertain)
    : [];

  const hoverMatchups = hoveredChampion && hovered
    ? getChampionMatchupsVs(hoveredChampion, hovered.side === "blue" ? analysisRed : analysisBlue, matchupRolesFor(hoveredChampion.id, hovered.side), isRoleCertain)
    : [];

  const activeTeamAbbr = currentStep?.side === "blue" ? blueTeam.abbreviation : redTeam.abbreviation;
  const title = currentStep
    ? `${activeTeamAbbr}'s ${currentStep.action === "ban" ? "Ban" : "Pick"} ${currentStep.label.replace(/[BR]/g, "")}`
    : "Draft Complete";

  return (
    // DRAFT_LOCK §3: nimic din pagina seriei nu duce în altă pagină (tooltip-urile arată textul lung, fără link).
    <InSeriesContext value={true}>
    <main style={{ minHeight: "100dvh", height: "100dvh", background: "var(--bg-main)", display: "flex", flexDirection: "column", overflow: "hidden" }}>
      <style>{DRAFT_STYLES}</style>

      {/* ── TOP HEADER — bans + title ── */}
      <header style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        padding: "10px 16px 8px",
        background: "var(--bg-surface)",
        borderBottom: "1px solid var(--divider)",
        flexShrink: 0,
        gap: "12px",
      }}>
        {/* Blue bans */}
        <div style={{ display: "flex", gap: "4px", alignItems: "center" }}>
          {Array.from({ length: 5 }).map((_, i) => {
            const chamId = previewBans.bansBlue[i];
            const cham = chamId ? getChampionById(chamId) : null;
            const isActive = isUserTurn && currentStep?.action === "ban" && currentStep.side === "blue" && i === previewBans.bansBlue.length;
            return <BanSlot key={`bb-${i}`} champion={cham} isActive={isActive} size={MINI_SLOT_SIZE} />;
          })}
        </div>

        {/* Center title */}
        <div style={{ textAlign: "center", flex: 1 }}>
          <h3 className="h3" data-coach="draft-title" style={{ color: "var(--text-primary)", marginBottom: "2px" }}>{title}</h3>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: "16px" }}>
            <span className="body-small" style={{ color: "var(--text-muted)", display: "inline-flex", alignItems: "center", gap: 6 }}>
              Bo{series.bo} · Fearless <InfoTip term="fearless" size={11} />
            </span>
            {/* DRAFT_LOCK §2.2: ieșirea trece prin „Leave the series?” (seria rămâne salvată). */}
            <button
              type="button"
              onClick={openLeave}
              className="button"
              style={{
                background: "none",
                border: "none",
                cursor: "pointer",
                color: "var(--text-muted)",
                fontFamily: "inherit",
                transition: "color 0.15s",
                padding: "2px 6px",
              }}
              onMouseEnter={(e) => (e.currentTarget.style.color = "var(--text-secondary)")}
              onMouseLeave={(e) => (e.currentTarget.style.color = "var(--text-muted)")}
            >
              EXIT DRAFT
            </button>
          </div>
        </div>

        {/* Red bans */}
        <div style={{ display: "flex", gap: "4px", alignItems: "center", flexDirection: "row-reverse" }}>
          {Array.from({ length: 5 }).map((_, i) => {
            const chamId = previewBans.bansRed[i];
            const cham = chamId ? getChampionById(chamId) : null;
            const isActive = isUserTurn && currentStep?.action === "ban" && currentStep.side === "red" && i === previewBans.bansRed.length;
            return <BanSlot key={`br-${i}`} champion={cham} isActive={isActive} size={MINI_SLOT_SIZE} />;
          })}
        </div>
      </header>

      {/* ── MAIN ROW — sidebars + grid ── */}
      <div style={{ display: "flex", flex: 1, overflow: "hidden" }}>

        {/* Blue sidebar */}
        <SidebarPanel
          side="blue"
          isUser={userSide === "blue"}
          details={details}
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
          showMasteryWarnings={showMasteryWarnings && userSide === "blue"}
        />

        <div style={{ width: "1px", background: "var(--divider)", flexShrink: 0 }} />

        {/* Center section */}
        <section style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>

          {/* Filters */}
          <div style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "8px 14px 6px",
            borderBottom: "1px solid var(--divider)",
            flexShrink: 0,
          }}>
            <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
              {FILTERS.map((f) => {
                const isActive = roleFilter === f.key;
                return (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => handleFilterToggle(f.key)}
                    className="draft-filter-btn"
                    style={{
                      width: "26px",
                      height: "26px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      background: "none",
                      border: "none",
                      cursor: "pointer",
                      opacity: isActive ? 1 : 0.3,
                      filter: isActive ? "drop-shadow(0 0 5px rgba(16,228,249,0.45))" : "none",
                      padding: 0,
                      transition: "opacity 0.15s ease, filter 0.15s ease",
                    }}
                    aria-label={f.label}
                  >
                    <Image src={f.icon} alt={f.label} width={22} height={22} style={{ objectFit: "contain" }} />
                  </button>
                );
              })}
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            {/* ONBOARDING §4: comutatorul DETAILS */}
            <button
              type="button"
              onClick={toggleDetails}
              aria-pressed={details}
              data-coach="draft-details"
              data-draft-details={details ? "on" : "off"}
              className="label"
              style={{
                background: details ? "color-mix(in srgb, var(--primary) 14%, transparent)" : "none",
                border: `1px solid ${details ? "var(--primary)" : "var(--border-default)"}`,
                color: details ? "var(--primary)" : "var(--text-secondary)",
                cursor: "pointer",
                padding: "5px 10px",
                fontSize: 11,
              }}
            >
              DETAILS {details ? "▾" : "▸"}
            </button>
            {/* Search */}
            <div style={{
              display: "flex",
              alignItems: "center",
              gap: "7px",
              background: "var(--bg-elevated)",
              border: "1px solid var(--border-default)",
              padding: "5px 10px",
              width: "172px",
            }}>
              <Image src="/svg/search.svg" alt="search" width={13} height={13} style={{ opacity: 0.45, flexShrink: 0 }} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="SEARCH"
                className="body-small"
                style={{
                  background: "transparent",
                  border: "none",
                  outline: "none",
                  width: "100%",
                  color: "var(--text-primary)",
                  fontFamily: '"Spiegel", sans-serif',
                }}
              />
            </div>
            </div>
          </div>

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
          <div style={{
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            padding: "10px 14px 12px",
            background: "var(--bg-surface)",
            borderTop: "1px solid var(--divider)",
            flexShrink: 0,
          }}>
            {currentStep ? (
              <button
                type="button"
                className="draft-lock-btn"
                data-coach="lock-in"
                onClick={handleLockIn}
                disabled={!isUserTurn || !selectedChampionId || (!!selectedChampionId && unavailableChampionIds.has(selectedChampionId))}
              >
                LOCK IN
              </button>
            ) : (
              <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap", justifyContent: "center" }}>
                {/* §3.3: confirmare pentru campioni pe roluri greșite (nu blochează). */}
                {confirmOffRole && offRoleSlots.length > 0 && (
                  <span className="body-small" style={{ color: "var(--warning)" }}>
                    Some champions are off-role ({offRoleSlots.join(", ")}). Continue?
                  </span>
                )}
                {confirmOffRole && offRoleSlots.length > 0 && (
                  <button
                    type="button"
                    className="body-small"
                    onClick={() => setConfirmOffRole(false)}
                    style={{ background: "none", border: "1px solid var(--border-default)", color: "var(--text-secondary)", cursor: "pointer", padding: "6px 12px" }}
                  >
                    CANCEL
                  </button>
                )}
                <button
                  type="button"
                  className="draft-ready-btn"
                  onClick={handleReady}
                  disabled={readyDisabled || readyLoading}
                  aria-busy={readyLoading || undefined}
                >
                  <ButtonLabel hidden={readyLoading}>
                    {confirmOffRole && offRoleSlots.length > 0 ? "CONTINUE" : "DRAFT READY"}
                  </ButtonLabel>
                  {readyLoading && <ButtonSpinner />}
                </button>
              </div>
            )}
          </div>
        </section>

        <div style={{ width: "1px", background: "var(--divider)", flexShrink: 0 }} />

        {/* Red sidebar */}
        <SidebarPanel
          side="red"
          isUser={userSide === "red"}
          details={details}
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
          showMasteryWarnings={showMasteryWarnings && userSide === "red"}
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
        />
      )}

      {hovered && hoveredChampion && !contextMenu && (
        <ChampionHoverCard champion={hoveredChampion} anchor={hovered.rect} preview={hoverPreview} matchups={hoverMatchups} details={details} />
      )}

      {/* ONBOARDING §3: primul draft (sub dialogul de rezultate, care are tipul lui). */}
      <CoachMarks tip="first-draft" active={!resultsSimulation} />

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
    </InSeriesContext>
  );
}

// ─── Ban slot ──────────────────────────────────────────────────────────────────
function BanSlot({ champion, isActive, size }: { champion: Champion | null; isActive: boolean; size: number }) {
  return (
    <div
      className={isActive ? "draft-ban-active" : ""}
      style={{
        width: size,
        height: size,
        background: champion ? "transparent" : "var(--bg-elevated)",
        border: champion ? "none" : "1px solid var(--border-default)",
        position: "relative",
        overflow: "hidden",
        flexShrink: 0,
      }}
    >
      {champion && (
        <>
          <Image src={champion.image || "/pictures/champion-thumbnail-placeholder.png"} alt={champion.name} fill sizes={`${size}px`} style={{ objectFit: "cover", filter: "grayscale(0.5) brightness(0.55)" }} />
          <div style={{
            position: "absolute",
            inset: 0,
            background: "rgba(239,68,68,0.35)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}>
            <svg width={size * 0.38} height={size * 0.38} viewBox="0 0 14 14" fill="none">
              <line x1="2" y1="2" x2="12" y2="12" stroke="rgba(239,68,68,0.95)" strokeWidth="2" strokeLinecap="round" />
              <line x1="12" y1="2" x2="2" y2="12" stroke="rgba(239,68,68,0.95)" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </div>
        </>
      )}
    </div>
  );
}

// ─── Sidebar Panel ─────────────────────────────────────────────────────────────
function SidebarPanel({
  side, team, score, assignments, showSwap, openSwapRole,
  onSwapToggle, onSwapSelect, swapMenuContainerRef,
  lockedChampionIds, roster, currentStep, isUserTurn, alignRight = false, showMasteryWarnings = false,
  identity, attributes, onChampionHover, onChampionHoverEnd, traitPreview = null, enemyAssignments, laneOrder, isUser = false, details = false,
}: {
  /** ONBOARDING §4: modul DETAILS. */
  details?: boolean;
  /** ONBOARDING §3: coloana userului poartă ancorele tipului „first-draft”. */
  isUser?: boolean;
  side: Side;
  team: { name: string; abbreviation: string; logo: string; slug?: string };
  score: number;
  assignments: Partial<Record<Role, string>>;
  showSwap: boolean;
  openSwapRole: Role | null;
  onSwapToggle: (role: Role) => void;
  onSwapSelect: (sourceRole: Role, targetRole: Role) => void;
  swapMenuContainerRef?: { current: HTMLDivElement | null } | null;
  lockedChampionIds: string[];
  roster?: Partial<Record<Role, string>>;
  currentStep?: DraftStep | null;
  isUserTurn?: boolean;
  alignRight?: boolean;
  /** DRAFT_THINKING §1.6 — avertisment F / D pe sloturile userului (nu blochează). */
  showMasteryWarnings?: boolean;
  /** FEEDBACK_FIXES §7.1 / §7.2 — identitatea și atributele echipei. */
  identity: IdentitySummary;
  attributes: TeamAttributes;
  onChampionHover: (championId: string, side: Side, element: HTMLElement) => void;
  onChampionHoverEnd: () => void;
  /** PLAYER_TRAITS §1.5 — campionul din hover, pe rolul proiectat: preview-ul culorii trait-urilor. */
  traitPreview?: { role: Role; championId: string } | null;
  /** PLAYER_TRAITS §7.4 — asignările adversarului și ordinea pe lane (culoarea counter / blind). */
  enemyAssignments?: Partial<Record<Role, string>>;
  laneOrder?: LaneOrder;
}) {
  const swapButtonRefs = useRef<Partial<Record<Role, HTMLButtonElement | null>>>({});
  // Poziția e legată de rolul pentru care a fost măsurată: la închidere sau la
  // schimbarea rolului nu se afișează o poziție veche.
  const [measuredSwapMenu, setMeasuredSwapMenu] = useState<{ role: Role; top: number; left?: number; right?: number } | null>(null);
  const swapMenuPosition = measuredSwapMenu && measuredSwapMenu.role === openSwapRole ? measuredSwapMenu : null;

  useEffect(() => {
    if (!openSwapRole) return;
    const update = () => {
      const btn = swapButtonRefs.current[openSwapRole];
      if (!btn) return;
      const rect = btn.getBoundingClientRect();
      setMeasuredSwapMenu({
        role: openSwapRole,
        top: rect.top,
        ...(alignRight ? { right: Math.max(window.innerWidth - rect.left + 8, 8) } : { left: rect.right + 8 }),
      });
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => { window.removeEventListener("resize", update); window.removeEventListener("scroll", update, true); };
  }, [alignRight, openSwapRole]);

  // Which role slot is currently being filled
  const currentPickRole = (() => {
    if (!currentStep || currentStep.action !== "pick" || currentStep.side !== side) return null;
    return ROLE_ORDER.find((role) => !assignments[role]) ?? null;
  })();

  const isActiveTeam = currentStep?.side === side;

  return (
    <aside
      data-coach={isUser ? "draft-team" : undefined}
      className={isActiveTeam ? "draft-active-side" : ""}
      style={{
      width: 240,
      flexShrink: 0,
      display: "flex",
      flexDirection: "column",
      height: "100%",
      background: "var(--bg-surface)",
      borderRight: !alignRight ? "none" : undefined,
      padding: "12px 10px 10px",
      overflow: "hidden",
      transition: "box-shadow 0.4s ease",
    }}>

      {/* Team header */}
      <div style={{
        display: "flex",
        alignItems: "center",
        gap: "8px",
        flexDirection: alignRight ? "row-reverse" : "row",
        marginBottom: "8px",
        padding: "0 2px",
      }}>
        {team.logo && (
          <TeamLogo team={team} size={26} />
        )}
        <div style={{ flex: 1 }}>
          <div
            className="label"
            style={{
              color: isActiveTeam ? "var(--primary)" : "var(--text-highlight)",
              textAlign: alignRight ? "right" : "left",
              transition: "color 0.2s",
            }}
          >
            {team.abbreviation}
          </div>
          <div
            className="body-small"
            style={{ color: "var(--text-muted)", textAlign: alignRight ? "right" : "left", fontSize: "12px" }}
          >
            {score} WIN{score !== 1 ? "S" : ""}
          </div>
        </div>
      </div>

      {/* §7.1: tipul de comp, sub header */}
      <CompIdentityIndicator summary={identity} alignRight={alignRight} showStrength={details} />

      {/* Thin accent line */}
      <div style={{
        height: "1px",
        background: isActiveTeam
          ? "linear-gradient(" + (alignRight ? "270deg" : "90deg") + ", var(--primary), transparent)"
          : "var(--divider)",
        marginBottom: "10px",
        transition: "background 0.3s",
      }} />

      {/* Pick rows */}
      <div style={{ display: "flex", flexDirection: "column", gap: "5px", flex: 1, overflow: "hidden" }}>
        {ROLE_ORDER.map((role) => {
          const championId = assignments[role];
          const champion = championId ? getChampionById(championId) : null;
          const isCurrentSlot = currentPickRole === role;
          const isSwapOpen = openSwapRole === role;

          return (
            <div
              key={`${side}-${role}`}
              ref={isSwapOpen ? (swapMenuContainerRef as React.RefObject<HTMLDivElement> | null) ?? null : null}
              style={{
                display: "flex",
                alignItems: "stretch",
                flexDirection: alignRight ? "row-reverse" : "row",
                gap: "5px",
              }}
            >
              {/* Swap button */}
              {showSwap && champion ? (
                <button
                  ref={(node) => { swapButtonRefs.current[role] = node; }}
                  type="button"
                  onClick={() => onSwapToggle(role)}
                  style={{
                    width: "18px",
                    flexShrink: 0,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    background: "none",
                    border: "none",
                    cursor: "pointer",
                    opacity: isSwapOpen ? 1 : 0.45,
                    transition: "opacity 0.15s",
                    padding: 0,
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.opacity = "1")}
                  onMouseLeave={(e) => (e.currentTarget.style.opacity = isSwapOpen ? "1" : "0.45")}
                >
                  <Image src="/svg/swap.svg" alt="swap" width={13} height={13} style={{ objectFit: "contain" }} />
                </button>
              ) : (
                <div style={{ width: "18px", flexShrink: 0 }} />
              )}

              {/* Pick card */}
              <div
                className={`draft-pick-slot ${alignRight ? "draft-pick-slot-right" : ""}`}
                onMouseEnter={champion ? (event) => onChampionHover(champion.id, side, event.currentTarget) : undefined}
                onMouseLeave={champion ? onChampionHoverEnd : undefined}
                style={{
                  flex: 1,
                  // UI_FIXES_1 §5: cartonașul crește cu trait-urile și avertismentele (înălțimea fixă le tăia).
                  minHeight: "64px",
                  display: "flex",
                  flexDirection: alignRight ? "row-reverse" : "row",
                  alignItems: "center",
                  gap: "8px",
                  background: "var(--bg-elevated)",
                  border: `1px solid ${champion ? "var(--border-default)" : "var(--divider)"}`,
                  opacity: champion ? 1 : 0.7,
                  padding: "5px 8px",
                  overflow: "hidden",
                }}
              >
                {/* Square champion image */}
                <div style={{
                  width: "52px",
                  height: "52px",
                  flexShrink: 0,
                  position: "relative",
                  overflow: "hidden",
                  borderRadius: "3px",
                  background: "var(--bg-surface)",
                  border: "1px solid var(--border-default)",
                }}>
                  {champion ? (
                    <Image
                      src={champion.image || "/pictures/champion-thumbnail-placeholder.png"}
                      alt={champion.name}
                      fill
                      sizes="52px"
                      style={{ objectFit: "cover", objectPosition: "50% 15%" }}
                    />
                  ) : (
                    <div style={{
                      width: "100%",
                      height: "100%",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}>
                      <Image
                        src={ROLE_ICONS[role]}
                        alt={getRoleLabel(role)}
                        width={18}
                        height={18}
                        style={{ objectFit: "contain", opacity: 0.2 }}
                      />
                    </div>
                  )}
                </div>

                {/* Role + name text */}
                <div style={{
                  flex: 1,
                  display: "flex",
                  flexDirection: "column",
                  gap: "2px",
                  overflow: "hidden",
                  textAlign: alignRight ? "right" : "left",
                }}>
                  {/* Role label */}
                  {/* UI_FIXES_1 §5: rândul se rupe (flexWrap) în loc să taie trait-urile. */}
                  <div style={{ display: "flex", alignItems: "center", columnGap: "4px", rowGap: "1px", flexWrap: "wrap", flexDirection: alignRight ? "row-reverse" : "row" }}>
                    <Image src={ROLE_ICONS[role]} alt={getRoleLabel(role)} width={10} height={10} style={{ objectFit: "contain", opacity: 0.5, flexShrink: 0 }} />
                    <span style={{
                      fontSize: "8px",
                      fontFamily: '"Spiegel", sans-serif',
                      fontWeight: 700,
                      letterSpacing: "0.12em",
                      color: "var(--text-muted)",
                      textTransform: "uppercase",
                    }}>
                      {getRoleLabel(role)}
                    </span>
                    {/* PLAYER_TRAITS §3: trait-urile jucătorului, colorate după campionul din slot (sau din hover) */}
                    {(() => {
                      const player = roster?.[role] ? players.find((entry) => entry.id === roster[role]) : undefined;
                      const traits = (player?.traits ?? []).filter(isActiveTrait);
                      if (!traits.length) return null;
                      const colorChampionId = championId ?? (traitPreview?.role === role ? traitPreview.championId : null);
                      const demand = colorChampionId ? getResourceDemand(colorChampionId, role) : null;
                      const grade = colorChampionId && player ? getChampionGrade(player, colorChampionId) : null;
                      // Ordinea pe lane: rol deja ocupat la ei → din secvența de pick-uri; altfel, dacă au ales deja pe rol.
                      const order = laneOrder?.[role] ?? (enemyAssignments?.[role] ? "counter" : "blind");
                      // UI_FIXES_1 §5: cel mult 2 trait-uri pe card; restul în „+N”, cu toate în tooltip.
                      const describe = (entry: (typeof traits)[number]) =>
                        `${PLAYER_TRAIT_INFO[entry.id].label}${entry.intensity === 2 ? " (Strong)" : ""}: ${traitShort(entry.id)}`;
                      const shown = traits.length > 2 ? traits.slice(0, 2) : traits;
                      const hidden = traits.length - shown.length;
                      const chips = shown.map((trait) => {
                        const setup = teamSetupFor(Object.values(assignments), colorChampionId);
                        const tone = getTraitTone(trait.id, { demand, grade, order, setup });
                        return (
                          <span
                            key={trait.id}
                            title={describe(trait)}
                            style={{
                              fontSize: "9px",
                              fontFamily: '"Spiegel", sans-serif',
                              fontWeight: 700,
                              letterSpacing: "0.04em",
                              textTransform: "uppercase",
                              whiteSpace: "nowrap",
                              color: tone === "good" ? "var(--success)" : tone === "bad" ? "var(--danger)" : "var(--text-muted)",
                              cursor: "help",
                            }}
                          >
                            · {PLAYER_TRAIT_INFO[trait.id].label}{trait.intensity === 2 ? " ●" : ""}
                          </span>
                        );
                      });
                      if (hidden > 0) {
                        chips.push(
                          <span
                            key="more"
                            title={traits.map(describe).join("\n")}
                            style={{ fontSize: "9px", fontFamily: '"Spiegel", sans-serif', fontWeight: 700, whiteSpace: "nowrap", color: "var(--text-muted)", cursor: "help" }}
                          >
                            +{hidden}
                          </span>,
                        );
                      }
                      return chips;
                    })()}
                  </div>

                  {/* Player name */}
                  <span style={{
                    fontSize: "11px",
                    fontFamily: '"Spiegel", sans-serif',
                    fontWeight: 700,
                    letterSpacing: "0.04em",
                    color: champion ? "var(--text-primary)" : roster?.[role] ? "var(--text-secondary)" : "var(--text-muted)",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    textTransform: "uppercase",
                  }}>
                    {roster?.[role] ? roster[role] : "—"}
                  </span>

                  {/* Champion name — shown only after pick */}
                  {champion && (
                    <span style={{
                      fontSize: "9px",
                      fontFamily: '"Spiegel", sans-serif',
                      fontWeight: 500,
                      letterSpacing: "0.03em",
                      color: "var(--text-muted)",
                      whiteSpace: "nowrap",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      textTransform: "uppercase",
                    }}>
                      {champion.name}
                    </span>
                  )}

                  {/* DRAFT_PICK_ORDER_SLOTS §3.3: campionul nu joacă rolul slotului — doar avertisment */}
                  {showMasteryWarnings && champion && !champion.roles.includes(role) && (() => {
                    const text = `${champion.name} doesn't play ${role === "adc" ? "ADC" : role.charAt(0).toUpperCase() + role.slice(1)}`;
                    return (
                      <span title={text} style={{
                        fontSize: "9px",
                        fontFamily: '"Spiegel", sans-serif',
                        fontWeight: 700,
                        letterSpacing: "0.03em",
                        lineHeight: 1.2,
                        color: "var(--danger)",
                        // UI_FIXES_1 §5: pe 2 rânduri, nu tăiat pe unul; textul complet rămâne în title.
                        whiteSpace: "normal",
                        overflow: "hidden",
                        display: "-webkit-box",
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: "vertical",
                      }}>
                        {text}
                      </span>
                    );
                  })()}

                  {/* §1.6: jucătorul nu știe campionul (F / D) — doar avertisment */}
                  {showMasteryWarnings && champion && roster?.[role] && (() => {
                    const player = players.find((entry) => entry.id === roster[role]);
                    const grade = player ? getChampionGrade(player, champion.id) : null;
                    if (grade !== "F" && grade !== "D") return null;
                    const text = grade === "F"
                      ? `${player!.name} doesn't play ${champion.name} (F): no contribution in the simulation`
                      : `Grade D: reduced performance`;
                    return (
                      <span title={text} style={{
                        fontSize: "9px",
                        fontFamily: '"Spiegel", sans-serif',
                        fontWeight: 700,
                        letterSpacing: "0.03em",
                        lineHeight: 1.2,
                        color: grade === "F" ? "var(--danger)" : "var(--warning)",
                        // UI_FIXES_1 §5: pe 2 rânduri, nu tăiat pe unul; textul complet rămâne în title.
                        whiteSpace: "normal",
                        overflow: "hidden",
                        display: "-webkit-box",
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: "vertical",
                      }}>
                        {text}
                      </span>
                    );
                  })()}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* ONBOARDING §4: avertismentele de needs mereu; atributele echipei (live, pliabil) doar în DETAILS. */}
      <CompositionWarnings attributes={attributes} alignRight={alignRight} />
      {details && <TeamAttributesPanel attributes={attributes} alignRight={alignRight} />}

      {/* Locked champions */}
      {lockedChampionIds.length > 0 && (
        <div style={{ marginTop: "10px", borderTop: "1px solid var(--divider)", paddingTop: "8px" }}>
          <div className="label" style={{ color: "var(--text-muted)", fontSize: "9px", marginBottom: "5px", textAlign: alignRight ? "right" : "left" }}>
            LOCKED <InfoTip term="fearless" size={9} />
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "3px", justifyContent: alignRight ? "flex-end" : "flex-start" }}>
            {lockedChampionIds.map((chamId, i) => {
              const cham = chamId ? getChampionById(chamId) : null;
              return (
                <div key={i} style={{
                  width: MINI_SLOT_SIZE,
                  height: MINI_SLOT_SIZE,
                  position: "relative",
                  overflow: "hidden",
                  opacity: 0.45,
                  background: "var(--bg-elevated)",
                  border: "1px solid var(--border-default)",
                }}>
                  {cham && <Image src={cham.image} alt={cham.name} fill sizes={`${MINI_SLOT_SIZE}px`} style={{ objectFit: "cover" }} />}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Swap portal */}
      {openSwapRole && swapMenuPosition && typeof document !== "undefined" && createPortal(
        <div
          ref={swapMenuContainerRef ?? null}
          style={{
            position: "fixed",
            zIndex: 120,
            top: swapMenuPosition.top,
            left: swapMenuPosition.left,
            right: swapMenuPosition.right,
            width: "152px",
            background: "var(--bg-elevated)",
            border: "1px solid var(--primary)",
            boxShadow: "0 8px 24px rgba(0,0,0,0.55)",
            padding: "6px",
          }}
        >
          {ROLE_ORDER.filter((r) => r !== openSwapRole).map((targetRole) => (
            <button
              key={`${side}-${openSwapRole}-${targetRole}`}
              type="button"
              onClick={() => onSwapSelect(openSwapRole, targetRole)}
              className="button"
              style={{
                width: "100%",
                padding: "8px 10px",
                background: "none",
                border: "none",
                cursor: "pointer",
                textAlign: "left",
                color: "var(--text-secondary)",
                fontFamily: '"Spiegel", sans-serif',
                transition: "color 0.1s, background 0.1s",
              }}
              onMouseEnter={(e) => { e.currentTarget.style.color = "var(--primary)"; e.currentTarget.style.background = "var(--bg-hover)"; }}
              onMouseLeave={(e) => { e.currentTarget.style.color = "var(--text-secondary)"; e.currentTarget.style.background = "none"; }}
            >
              {getSwapLabel(targetRole)}
            </button>
          ))}
        </div>,
        document.body
      )}
    </aside>
  );
}

// ─── Champion Grid ─────────────────────────────────────────────────────────────
// ── Mastery grade colours & tooltip descriptions ─────────────────────────────

// GRADE_COLORS: components/ui/DraftInsights.tsx (comun cu popover-ul de click dreapta, §8).

const GRADE_TOOLTIP: Record<ChampionMasteryGrade, string> = {
  SS: "Best in the world — must-ban",
  S:  "Elite level — strong priority",
  A:  "Reliable competitive pick",
  B:  "Decent pick — solid baseline",
  C:  "Below average — narrow situations",
  D:  "Underperforms — avoid unless forced",
  F:  "Cannot play this champion",
};

function MasteryBadgeSmall({ grade }: { grade: ChampionMasteryGrade }) {
  const colors = GRADE_COLORS[grade];
  return (
    <span
      style={{
        position: "absolute",
        top: -3,
        left: -3,
        zIndex: 3,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        width: grade === "SS" ? 22 : 18,
        height: 18,
        borderRadius: 5,
        background: colors.bg,
        border: `1.5px solid ${colors.border}`,
        color: colors.text,
        fontSize: 8,
        fontWeight: 800,
        letterSpacing: "0.04em",
        fontFamily: '"Spiegel", sans-serif',
        lineHeight: 1,
        pointerEvents: "none",
      }}
    >
      {grade}
    </span>
  );
}

function ChampionGrid({
  champions: champs, selectedChampionId, unavailableChampionIds, isUserTurn, onChampionClick, masteryPlayer,
  onChampionHover, onChampionHoverEnd, onChampionContextMenu,
}: {
  champions: Champion[];
  selectedChampionId: string | null;
  unavailableChampionIds: Set<string>;
  isUserTurn: boolean;
  onChampionClick: (id: string) => void;
  masteryPlayer: Player | null;
  onChampionHover: (championId: string, element: HTMLElement) => void;
  onChampionHoverEnd: () => void;
  onChampionContextMenu: (championId: string, event: React.MouseEvent) => void;
}) {
  return (
    <div style={{
      display: "grid",
      gridTemplateColumns: `repeat(${CHAMPION_GRID_COLUMNS}, ${CHAMPION_CARD_SIZE}px)`,
      gap: CHAMPION_CARD_GAP,
    }}>
      {champs.map((champion, idx) => {
        const isUnavailable = unavailableChampionIds.has(champion.id);
        const isSelected = selectedChampionId === champion.id;

        const grade = masteryPlayer ? getChampionGrade(masteryPlayer, champion.id) : null;
        const gradeColors = grade ? GRADE_COLORS[grade] : null;
        const tooltipText = masteryPlayer && grade
          ? `${masteryPlayer.name}: ${grade} — ${GRADE_TOOLTIP[grade]}`
          : undefined;

        // Tooltip alignment based on grid column
        const col = idx % CHAMPION_GRID_COLUMNS;
        const tipAlign = col <= 1 ? "left" : col >= CHAMPION_GRID_COLUMNS - 2 ? "right" : "center";

        return (
          <button
            key={champion.id}
            type="button"
            onClick={() => onChampionClick(champion.id)}
            onMouseEnter={(event) => onChampionHover(champion.id, event.currentTarget)}
            onMouseLeave={onChampionHoverEnd}
            onContextMenu={(event) => onChampionContextMenu(champion.id, event)}
            // aria-disabled, nu disabled: butoanele dezactivate nu primesc evenimente de mouse, iar hover-ul
            // și click-ul dreapta (§7.3 / §8) trebuie să meargă și în afara rândului userului.
            // Click-ul e oricum ignorat în handleChampionClick.
            aria-disabled={!isUserTurn || isUnavailable}
            className="draft-champ-btn"
            {...(tooltipText ? { "data-mastery-tip": tooltipText, "data-tip-align": tipAlign } : {})}
            style={{
              width: CHAMPION_CARD_SIZE,
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: "3px",
              background: "none",
              border: "none",
              padding: 0,
              filter: isUnavailable ? "grayscale(1)" : "none",
              opacity: isUnavailable ? 0.3 : 1,
            }}
          >
            <div style={{
              width: CHAMPION_CARD_SIZE,
              height: CHAMPION_CARD_SIZE,
              position: "relative",
              overflow: "visible",
              background: "var(--bg-elevated)",
              outline: isSelected
                ? "2px solid var(--primary)"
                : grade && gradeColors
                  ? `2px solid ${gradeColors.border}`
                  : "1px solid var(--border-default)",
              outlineOffset: isSelected ? "-1px" : "0px",
              boxShadow: isSelected ? "0 0 12px rgba(16,228,249,0.3)" : "none",
              transition: "outline 0.12s, box-shadow 0.12s",
              borderRadius: 2,
            }}>
              {grade && !isUnavailable && <MasteryBadgeSmall grade={grade} />}
              <div style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden" }}>
                <Image
                  src={champion.image || "/pictures/champion-thumbnail-placeholder.png"}
                  alt={champion.name}
                  fill
                  sizes={`${CHAMPION_CARD_SIZE}px`}
                  className="draft-champ-img"
                  style={{ objectFit: "cover" }}
                />
              </div>
              {isSelected && (
                <div style={{
                  position: "absolute",
                  inset: 0,
                  background: "rgba(16,228,249,0.1)",
                  pointerEvents: "none",
                }} />
              )}
            </div>
            <div
              className="tooltip"
              style={{
                width: CHAMPION_CARD_SIZE,
                textAlign: "center",
                color: isSelected ? "var(--primary)" : "var(--text-secondary)",
                fontSize: "9px",
                letterSpacing: "0.06em",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                padding: "0 2px",
                transition: "color 0.12s",
                fontFamily: '"Spiegel", sans-serif',
                textTransform: "uppercase",
                fontWeight: isSelected ? 600 : 400,
              }}
            >
              {champion.name}
            </div>
          </button>
        );
      })}
    </div>
  );
}