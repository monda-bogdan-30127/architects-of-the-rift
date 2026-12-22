"use client";

import { readStorageItem, runAtomically } from "@/app/utils/safeStorage";

import { useEffect, useMemo, useRef, useState } from "react";
import { useStoredJson } from "@/app/hooks/useClientStorage";
import DashboardLayout from "@/components/ui/DashboardLayout";
import PageHeader, { getDashboardLabel } from "@/components/ui/PageHeader";
import SeriesSchedule from "@/components/ui/SeriesSchedule";
import PlayoffResultsDialog from "@/components/ui/PlayoffResultsDialog";
import { getTeams } from "@/app/data/teamRegistry";
import useBackRedirect from "@/app/hooks/useBrowserBackRedirect";
import type { PlayoffDialogState } from "@/app/utils/playoffTypes";
import {
  addSplitHistory,
  formatSplitLabel,
  getCurrentSplit,
  getCurrentSplitInfo,
  incrementSplit,
  isSplitArchived,
} from "@/app/utils/splitHistoryStorage";
import { describeLeagueFormat, summarizeLeagueFormat, type SplitFormatMode } from "@/app/data/leagueFormats";
import { readSplitFormatMode } from "@/app/draft-engine/storageMigration";
import { setPlayoffAck } from "@/app/utils/playoffStorage";
import { clearSplitKeys, startNextSplit } from "@/app/utils/startNextSplit";
import { archiveGameLog, compactSplitArchive } from "@/app/draft-engine/gameLogStorage";
import { waitForPaint } from "@/app/utils/waitForPaint";
import { whenOtherLeaguesDone } from "@/app/utils/otherLeaguesController";
import { LEAGUE_REGIONS } from "@/app/utils/otherLeagues";
import { recordRookieOfTheYear } from "@/app/draft-engine/awardsStorage";
import { onSpiritSplitTransition } from "@/app/draft-engine/playerSpiritStorage";
import { getMvpRace } from "@/app/draft-engine/awardsUtils";
import FormatDetails from "@/components/ui/FormatDetails";
import CoachMarks from "@/components/ui/CoachMarks";
import { PreparingStep, QualificationStep, SimulatingStep, TournamentMode } from "@/components/InternationalFlow";
import {
  getInternationalAfterSplit,
  readInternationalRecord,
  readSeasonPhase,
  recordInternationalAwards,
  SEASON_PHASE_EVENT,
  writeSeasonPhase,
  type SeasonPhase,
} from "@/app/utils/internationalStorage";
import { PLAYOFF_CHAMPION_KEY, PLAYOFF_MVP_KEY } from "@/app/utils/playoffStorage";
import { readJson, SAVE_KEY } from "@/app/draft-engine/draftEngine";
import type { DraftSave } from "@/app/draft-engine/draftTypes";
import { describeGameSettings, getGameSettings } from "@/app/utils/gameSettings";
import type { FinalsMvpResult } from "@/app/utils/playoffTypes";

// GAME_SETUP §2: un singur tip de salvare, cel din draftTypes.

const DEFAULT_PLAYOFF_DIALOG: PlayoffDialogState = {
  open: false,
  round: 0,
  roundLabel: "",
  isFinal: false,
  results: [],
};

export default function GameplayDashboardPage() {
  useBackRedirect("/");

  const save = useStoredJson<DraftSave>("rift-draft-save");
  const [playoffDialog, setPlayoffDialog] =
    useState<PlayoffDialogState>(DEFAULT_PLAYOFF_DIALOG);
  // PLAYTEST_1_FIXES §1: crește la fiecare rundă confirmată, ca programul să deschidă dialogul rundei următoare.
  const [playoffAckVersion, setPlayoffAckVersion] = useState(0);
  // §1: al doilea click (înainte de reload-ul din startNextSplit) ar arhiva și split-ul nou.
  const startingNextSplit = useRef(false);
  const [endingSplit, setEndingSplit] = useState(false);

  const controlledTeam = useMemo(() => {
    if (!save) return null;

    return getTeams().find((team) => team.slug === save.controlledTeamSlug) ?? null;
  }, [save]);

  const standingsRegion = save?.region ?? controlledTeam?.region ?? "lck";
  const controlledTeamSlug = save?.controlledTeamSlug ?? "";
  // GAME_SETUP §7: setările carierei, discret în antet (nimic în jocul implicit).
  const settingsLine = save ? describeGameSettings(getGameSettings(save)) : null;

  // PLAYTEST_1_FIXES §7: split-ul curent („Winter 2027”) și formatul lui (programul îl hotărăște la prima deschidere;
  // efectele copiilor rulează înaintea celui de aici, deci marcajul e deja scris).
  const [splitLabel, setSplitLabel] = useState("");
  const [formatMode, setFormatMode] = useState<SplitFormatMode>("current");
  useEffect(() => {
    const syncSplit = () => {
      setSplitLabel(formatSplitLabel(getCurrentSplitInfo()));
      setFormatMode(readSplitFormatMode(getCurrentSplit()));
    };
    syncSplit();
    // Comasarea arhivei rămasă nesalvată (vezi finishSeason); fără nimic de comasat nu scrie nimic.
    compactSplitArchive(getCurrentSplitInfo().year, runAtomically);
    window.addEventListener("rift-series-state-updated", syncSplit);
    return () => window.removeEventListener("rift-series-state-updated", syncSplit);
  }, []);
  const formatLines = useMemo(() => describeLeagueFormat(standingsRegion, formatMode), [formatMode, standingsRegion]);
  const formatSummary = useMemo(() => summarizeLeagueFormat(standingsRegion, formatMode), [formatMode, standingsRegion]);

  const dashboardLabel = getDashboardLabel(controlledTeam);

  // INTERNATIONALS §5.5: faza sezonului (split sau pasul internaționalei de după el).
  const [phase, setPhase] = useState<SeasonPhase | null>(null);
  useEffect(() => {
    const sync = () => setPhase(readSeasonPhase());
    sync();
    window.addEventListener(SEASON_PHASE_EVENT, sync);
    return () => window.removeEventListener(SEASON_PHASE_EVENT, sync);
  }, []);
  const international = phase && phase !== "split" ? phase : null;

  async function handlePlayoffContinue() {
    if (playoffDialog.isFinal && playoffDialog.finalsMvp) {
      if (startingNextSplit.current) return;
      startingNextSplit.current = true;
      // §1: protecție la dublu click / reload: un split se arhivează o singură dată.
      if (isSplitArchived(getCurrentSplit())) {
        setPlayoffDialog(DEFAULT_PLAYOFF_DIALOG);
        return;
      }
      // INTERNATIONALS §5.1: după finală, calificarea la turneul de după split. Sfârșitul split-ului (premiile de an,
      // arhiva, split-ul următor, §3.4) vine după dialogul de rezultate al turneului (finishSeason).
      const { id, year } = getInternationalAfterSplit(getCurrentSplitInfo());
      startingNextSplit.current = false;
      // STORAGE_SAFETY §1: nesalvat (memoria plină) → dialogul rămâne deschis.
      if (!writeSeasonPhase({ international: id, year, step: "qualification" })) return;
      setPlayoffDialog(DEFAULT_PLAYOFF_DIALOG);
      return;
    }

    // §1 / §7: rundele confirmate nu mai apar (nici după reload). Nesalvat → dialogul rămâne deschis.
    if (!setPlayoffAck(standingsRegion, getCurrentSplit(), playoffDialog.round)) return;
    setPlayoffDialog(DEFAULT_PLAYOFF_DIALOG);
    setPlayoffAckVersion((version) => version + 1);
  }

  /**
   * INTERNATIONALS §5.3: CONTINUE din dialogul de rezultate al turneului: premiile turneului (§5.4), apoi sfârșitul
   * split-ului mutat aici (§3.4): istoricul, arhiva jurnalului, Rookie of the Year după Summer, split-ul următor.
   */
  async function finishSeason() {
    if (!international || startingNextSplit.current) return;
    startingNextSplit.current = true;
    // INTERNATIONALS §1: spinner-ul pe buton înainte de arhivare; reîncărcarea din startNextSplit îl închide.
    setEndingSplit(true);
    await waitForPaint();
    const split = getCurrentSplit();
    if (isSplitArchived(split)) {
      writeSeasonPhase("split");
      setEndingSplit(false);
      startingNextSplit.current = false;
      return;
    }
    await whenOtherLeaguesDone();
    // STORAGE_SAFETY §2: premiile turneului, istoricul split-ului, arhiva jurnalului, Rookie of the Year, faza,
    // split-ul următor și curățarea cheilor split-ului se salvează împreună sau deloc. Nesalvat → userul rămâne pe
    // dialogul de rezultate (banner-ul spune de ce) și poate încerca din nou.
    const saved = runAtomically(() => {
      const splitInfo = getCurrentSplitInfo();
      const record = readInternationalRecord(international.international, international.year);
      if (record) recordInternationalAwards(record, splitInfo, readJson(SAVE_KEY));

      const regularSeasonMvp = getMvpRace(standingsRegion.toLowerCase())?.[0]?.name ?? "Player Name";
      let leagueFinalsMvp: FinalsMvpResult | null = null;
      try {
        leagueFinalsMvp = JSON.parse(readStorageItem(PLAYOFF_MVP_KEY) ?? "null") as FinalsMvpResult | null;
      } catch {
        leagueFinalsMvp = null;
      }
      addSplitHistory({
        split,
        champion: leagueFinalsMvp?.team ?? readStorageItem(PLAYOFF_CHAMPION_KEY) ?? "",
        finalsMvp: leagueFinalsMvp?.playerName ?? "",
        regularSeasonMvp,
      });

      // §9: jurnalul split-ului (cu jocurile turneului) intră în arhivă (statisticile rămân în selectorul din Roster).
      archiveGameLog();
      // §10.1: după Summer (ultimul split al anului), Rookie of the Year pe cele trei sezoane regulate ale anului.
      // INTERNATIONALS §3: și pentru celelalte ligi (premiile lor sunt complete, ca ale ligii userului).
      if (splitInfo.split === "summer") {
        for (const region of LEAGUE_REGIONS) recordRookieOfTheYear({ type: "league", id: region }, splitInfo.year);
      }
      writeSeasonPhase("split");
      incrementSplit();
      // SPIRIT_VOLATILITY §4: oboseala scade la jumătate între split-uri, 0 în anul nou.
      onSpiritSplitTransition(getCurrentSplitInfo());
      clearSplitKeys();
    });
    if (!saved) {
      setEndingSplit(false);
      startingNextSplit.current = false;
      return;
    }
    // STORAGE_COMPACTION (decizia după raportul pe 6 ani): la trecerea în anul nou, comasarea arhivei se face după
    // commit-ul de sfârșit de split, în commit-uri proprii (jurnale mici). Nesalvată → se reia la următoarea deschidere.
    compactSplitArchive(getCurrentSplitInfo().year, runAtomically);
    startNextSplit();
  }

  if (international && (international.step === "playing" || international.step === "results")) {
    return (
      <TournamentMode phase={international} controlledTeamSlug={controlledTeamSlug} finishing={endingSplit} onFinishSeason={finishSeason} />
    );
  }

  return (
    <DashboardLayout
      region={standingsRegion}
      header={
        <PageHeader
          label={dashboardLabel}
          title={<>Games Schedule{splitLabel ? ` · ${splitLabel}` : ""}</>}
          // UI_FIXES_2 A3: un singur rând de rezumat; textul complet al formatului e în „FORMAT DETAILS”.
          subtitle={
            <div className="flex items-center gap-[12px]">
              <span className="min-w-0 truncate">{formatSummary}</span>
              <FormatDetails lines={formatLines} />
              {settingsLine && (
                <span className="ml-auto shrink-0 text-[var(--text-muted)]" data-game-settings>
                  {settingsLine}
                </span>
              )}
            </div>
          }
        />
      }
    >
      <SeriesSchedule
        region={standingsRegion}
        controlledTeamSlug={controlledTeamSlug}
        // INTERNATIONALS §5: după finală (split-ul nu e încă arhivat) dialogul de playoff nu mai apare.
        onOpenPlayoffResults={phase === "split" ? setPlayoffDialog : undefined}
        playoffAckVersion={playoffAckVersion}
      />

      {/* ONBOARDING §3: primul tip din dashboard, doar fără vreun dialog deschis peste program. */}
      <CoachMarks tip="dashboard" active={!international && !playoffDialog.open} />

      {international?.step === "qualification" && (
        <QualificationStep phase={international} userRegion={standingsRegion} controlledTeamSlug={controlledTeamSlug} />
      )}
      {international?.step === "preparing" && (
        <PreparingStep phase={international} userRegion={standingsRegion} controlledTeamSlug={controlledTeamSlug} />
      )}
      {international?.step === "simulating" && <SimulatingStep phase={international} />}

      <PlayoffResultsDialog
        open={playoffDialog.open}
        roundLabel={playoffDialog.roundLabel}
        isFinal={playoffDialog.isFinal}
        results={playoffDialog.results}
        finalsMvp={playoffDialog.finalsMvp}
        onContinue={handlePlayoffContinue}
        continueLoading={endingSplit}
      />
    </DashboardLayout>
  );
}
