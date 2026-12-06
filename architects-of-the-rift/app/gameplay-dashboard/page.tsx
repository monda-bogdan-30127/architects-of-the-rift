"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useStoredJson } from "@/app/hooks/useClientStorage";
import PageContainer from "@/components/ui/PageContainer";
import DashboardSidebar from "@/components/ui/DashboardSidebar";
import RegionalStandings from "@/components/ui/RegionalStandings";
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
import { describeLeagueFormat, type SplitFormatMode } from "@/app/data/leagueFormats";
import { readSplitFormatMode } from "@/app/draft-engine/storageMigration";
import { setPlayoffAck } from "@/app/utils/playoffStorage";
import { startNextSplit } from "@/app/utils/startNextSplit";
import { archiveGameLog } from "@/app/draft-engine/gameLogStorage";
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

  const dashboardLabel =
    controlledTeam?.name != null
      ? `${controlledTeam.name} Dashboard`
      : "Gameplay Dashboard";

  function handlePlayoffContinue() {
    if (playoffDialog.isFinal && playoffDialog.finalsMvp) {
      if (startingNextSplit.current) return;
      startingNextSplit.current = true;
      const split = getCurrentSplit();
      // §1: protecție la dublu click / reload: un split se arhivează o singură dată.
      if (isSplitArchived(split)) {
        setPlayoffDialog(DEFAULT_PLAYOFF_DIALOG);
        return;
      }
      const regularSeasonMvp = getMvpRace()?.[0]?.name ?? "Player Name";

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
      if (splitInfo.split === "summer") recordRookieOfTheYear({ type: "league", id: standingsRegion.toLowerCase() }, splitInfo.year);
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
    <PageContainer className="min-h-screen bg-[var(--bg-main)] py-[16px]">
      <div className="flex items-start gap-[32px]">
        <DashboardSidebar />

        <main className="min-w-0 flex-1">
          <div className="flex flex-col">
            <div className="sticky top-0 z-20 bg-[var(--bg-main)] px-[16px] pt-[16px] pb-[32px]">
              <div className="flex flex-col gap-[8px]">
                <p className="body-small text-[var(--text-primary)]">
                  {dashboardLabel}
                </p>

                <h1 className="h1 text-[var(--text-primary)]">
                  Games Schedule{splitLabel ? ` · ${splitLabel}` : ""}
                </h1>

                <div className="flex flex-col gap-0">
                  {formatLines.map((line) => (
                    <p key={line} className="body-small text-[var(--text-secondary)]">
                      {line}
                    </p>
                  ))}
                </div>
              </div>
            </div>

            <div className="px-[16px] pb-[16px]">
              <SeriesSchedule
                region={standingsRegion}
                controlledTeamSlug={controlledTeamSlug}
                onOpenPlayoffResults={setPlayoffDialog}
                playoffAckVersion={playoffAckVersion}
              />
            </div>
          </div>
        </main>

        <RegionalStandings region={standingsRegion} />
      </div>

      <PlayoffResultsDialog
        open={playoffDialog.open}
        roundLabel={playoffDialog.roundLabel}
        isFinal={playoffDialog.isFinal}
        results={playoffDialog.results}
        finalsMvp={playoffDialog.finalsMvp}
        onContinue={handlePlayoffContinue}
      />
    </PageContainer>
  );
}
