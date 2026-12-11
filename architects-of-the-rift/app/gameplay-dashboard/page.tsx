"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useStoredJson } from "@/app/hooks/useClientStorage";
import DashboardLayout from "@/components/ui/DashboardLayout";
import PageHeader, { getDashboardLabel } from "@/components/ui/PageHeader";
import SeriesSchedule from "@/components/ui/SeriesSchedule";
import PlayoffResultsDialog from "@/components/ui/PlayoffResultsDialog";
import { teams } from "@/app/data/teams";
import useBackRedirect from "@/app/hooks/useBrowserBackRedirect";
import type { Role } from "@/app/types/champion";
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
import { startNextSplit } from "@/app/utils/startNextSplit";
import { archiveGameLog } from "@/app/draft-engine/gameLogStorage";
import { waitForPaint } from "@/app/utils/waitForPaint";
import { whenOtherLeaguesDone } from "@/app/utils/otherLeaguesController";
import { LEAGUE_REGIONS } from "@/app/utils/otherLeagues";
import { recordRookieOfTheYear } from "@/app/draft-engine/awardsStorage";
import { getMvpRace } from "@/app/draft-engine/awardsUtils";

type DraftSave = {
  region: string;
  controlledTeamSlug: string;
  budget: number;
  roster: Record<Role, string>;
  updatedTeamRosters: Record<string, Record<Role, string>>;
  playerTeamAssignments: Record<string, string>;
  freeAgentPlayerIds: string[];
};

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

    return teams.find((team) => team.slug === save.controlledTeamSlug) ?? null;
  }, [save]);

  const standingsRegion = save?.region ?? controlledTeam?.region ?? "lck";
  const controlledTeamSlug = save?.controlledTeamSlug ?? "";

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
    window.addEventListener("rift-series-state-updated", syncSplit);
    return () => window.removeEventListener("rift-series-state-updated", syncSplit);
  }, []);
  const formatLines = useMemo(() => describeLeagueFormat(standingsRegion, formatMode), [formatMode, standingsRegion]);
  const formatSummary = useMemo(() => summarizeLeagueFormat(standingsRegion, formatMode), [formatMode, standingsRegion]);

  const dashboardLabel = getDashboardLabel(controlledTeam);

  async function handlePlayoffContinue() {
    if (playoffDialog.isFinal && playoffDialog.finalsMvp) {
      if (startingNextSplit.current) return;
      startingNextSplit.current = true;
      // INTERNATIONALS §1: spinner-ul pe buton înainte de arhivare; reîncărcarea din startNextSplit îl închide.
      setEndingSplit(true);
      await waitForPaint();
      const split = getCurrentSplit();
      // §1: protecție la dublu click / reload: un split se arhivează o singură dată.
      if (isSplitArchived(split)) {
        setEndingSplit(false);
        setPlayoffDialog(DEFAULT_PLAYOFF_DIALOG);
        return;
      }
      // INTERNATIONALS §3: arhiva și premiile de an au nevoie de split-ul complet al celorlalte ligi (până la ecranul
      // „Preparing” din §5, butonul rămâne în loading cât se termină simularea lor).
      await whenOtherLeaguesDone();
      const regularSeasonMvp = getMvpRace(standingsRegion.toLowerCase())?.[0]?.name ?? "Player Name";

      addSplitHistory({
        split,
        champion: playoffDialog.finalsMvp.team,
        finalsMvp: playoffDialog.finalsMvp.playerName,
        regularSeasonMvp,
      });

      // §9: jurnalul split-ului intră în arhivă (statisticile split-ului rămân în selectorul din Roster).
      archiveGameLog();
      // §10.1: după Summer (ultimul split al anului), Rookie of the Year pe cele trei sezoane regulate ale anului.
      const splitInfo = getCurrentSplitInfo();
      // INTERNATIONALS §3: și pentru celelalte ligi (premiile lor sunt complete, ca ale ligii userului).
      if (splitInfo.split === "summer") {
        for (const region of LEAGUE_REGIONS) recordRookieOfTheYear({ type: "league", id: region }, splitInfo.year);
      }
      incrementSplit();
      startNextSplit();
      return;
    }

    // §1 / §7: rundele confirmate nu mai apar (nici după reload).
    setPlayoffAck(standingsRegion, getCurrentSplit(), playoffDialog.round);
    setPlayoffDialog(DEFAULT_PLAYOFF_DIALOG);
    setPlayoffAckVersion((version) => version + 1);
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
            </div>
          }
        />
      }
    >
      <SeriesSchedule
        region={standingsRegion}
        controlledTeamSlug={controlledTeamSlug}
        onOpenPlayoffResults={setPlayoffDialog}
        playoffAckVersion={playoffAckVersion}
      />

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

/** UI_FIXES_2 A3: popover cu descrierea completă a formatului (închidere: click în afară sau Escape). */
function FormatDetails({ lines }: { lines: string[] }) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="label cursor-pointer whitespace-nowrap text-[var(--primary)] hover:text-[var(--text-highlight)]"
      >
        FORMAT DETAILS
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Format details"
          className="absolute right-0 top-[calc(100%+8px)] z-30 flex w-[420px] flex-col gap-[6px] rounded-[12px] border bg-[var(--bg-elevated)] p-[16px] shadow-[0_8px_24px_rgba(0,0,0,0.45)]"
          style={{ borderColor: "var(--border-strong)" }}
        >
          {lines.map((line) => (
            <p key={line} className="body-small text-[var(--text-secondary)]">
              {line}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
