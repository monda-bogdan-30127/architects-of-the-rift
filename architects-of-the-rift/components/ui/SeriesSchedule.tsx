"use client";

import TeamLogo from "@/components/ui/TeamLogo";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@/components/ui/Button";
import InfoTip from "@/components/ui/InfoTip";
import { getCustomTeamAccent, getTeams } from "@/app/data/teamRegistry";
import type { Team } from "@/app/types/team";
import {
  createInitialSeries,
  readJson,
  SAVE_KEY,
  writeJson,
} from "@/app/draft-engine/draftEngine";
import type { SeriesBestOf } from "@/app/draft-engine/draftTypes";
import { simulateAiVsAiSeries } from "@/app/draft-engine/aiSeriesSimulator";
import type { DraftSave } from "@/app/draft-engine/draftTypes";
import { getRegularSeasonAwards, recordRegularSeasonAwards, recordSplitEndAwards } from "@/app/draft-engine/awardsStorage";
import type { PlayoffDialogState } from "@/app/utils/playoffTypes";
import { getPlayoffAck, saveFinalsMvp, savePlayoffChampion } from "@/app/utils/playoffStorage";
import { getCurrentSplit, getCurrentSplitInfo, isSplitArchived } from "@/app/utils/splitHistoryStorage";
import { getLeagueFormat, type SplitFormatMode } from "@/app/data/leagueFormats";
import {
  buildRoundRobinSchedule,
  buildStandings,
  describeRoundResults,
  getCurrentPlayoffRound,
  getPlayoffChampionSlug,
  getRoundCount,
  getSeriesMeta,
  isRoundComplete,
  resolveBracket,
  type SeriesDefinition,
  type SeriesResult,
  type SeriesState,
} from "@/app/utils/leagueBracket";
import { resolveSplitFormatMode } from "@/app/draft-engine/storageMigration";
import { getTeamFinalsMvpCandidate } from "@/app/utils/playoffUtils";
import { waitForPaint } from "@/app/utils/waitForPaint";
import {
  BE_AWARE_THRESHOLD,
  buildRecommendation,
  type BeAwareEntry,
} from "@/components/ui/BeAwareDialog";
import EnterSeriesDialog from "@/components/ui/EnterSeriesDialog";
import RegularSeasonAwardsDialog from "@/components/ui/RegularSeasonAwardsDialog";
import { getSpirit } from "@/app/draft-engine/playerSpiritStorage";
import { players } from "@/app/data/players";
import type { Role } from "@/app/types/champion";
import { afterCommit, readStorageItem, runAtomically, safeRemoveItem, safeSetItem } from "@/app/utils/safeStorage";
import { readGameLog, type GameLogRow } from "@/app/draft-engine/gameLogStorage";
import { getChampionById } from "@/app/draft-engine/draftEvaluator";

type SeriesScheduleProps = {
  region: string;
  controlledTeamSlug: string;
  onOpenPlayoffResults?: (dialogState: PlayoffDialogState) => void;
  /** PLAYTEST_1_FIXES §1: crește la fiecare confirmare de rundă, ca efectul să deschidă runda următoare. */
  playoffAckVersion?: number;
};

/** Spațiul dintre antetul sticky și primul card vizibil după auto-scroll. */
const SCROLL_GAP = 16;

const STORAGE_KEY = "rift-series-state";
const ACTIVE_DRAFT_SERIES_KEY = "rift-active-series-draft";
const REGULAR_SEASON_AWARDS_SHOWN_KEY_PREFIX = "rift-regular-season-awards-shown";

function getWinsNeeded(bestOf: SeriesBestOf) {
  return Math.ceil(bestOf / 2);
}

function getAwardsShownStorageKey(region: string) {
  return `${REGULAR_SEASON_AWARDS_SHOWN_KEY_PREFIX}-${region.toLowerCase()}`;
}

function readSeriesState(): SeriesState {
  if (typeof window === "undefined") return {};

  try {
    const raw = readStorageItem(STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as SeriesState;
  } catch {
    return {};
  }
}

function saveSeriesState(state: SeriesState): boolean {
  if (typeof window === "undefined") return false;

  if (!safeSetItem(STORAGE_KEY, JSON.stringify(state))) return false;
  afterCommit(() => window.dispatchEvent(new Event("rift-series-state-updated")));
  return true;
}

function getDeterministicSeriesResult(
  series: SeriesDefinition,
  leftTeam: Team,
  rightTeam: Team,
  resolution: "played" | "simulated"
): SeriesResult {
  const winsNeeded = getWinsNeeded(series.bestOf);

  const leftSeed = leftTeam.sortOrder * 13 + series.round * 7 + series.leg * 3;
  const rightSeed = rightTeam.sortOrder * 11 + series.round * 5 + series.leg * 2;

  const leftPower = 100 - leftTeam.sortOrder * 3 + (leftSeed % 10);
  const rightPower = 100 - rightTeam.sortOrder * 3 + (rightSeed % 10);

  const leftWinsSeries = leftPower >= rightPower;
  const isClose = (leftSeed + rightSeed) % 2 === 0;

  if (series.bestOf === 3) {
    if (leftWinsSeries) {
      return {
        winnerTeamSlug: leftTeam.slug,
        leftWins: 2,
        rightWins: isClose ? 1 : 0,
        completedAt: Date.now(),
        resolution,
      };
    }

    return {
      winnerTeamSlug: rightTeam.slug,
      leftWins: isClose ? 1 : 0,
      rightWins: 2,
      completedAt: Date.now(),
      resolution,
    };
  }

  if (leftWinsSeries) {
    return {
      winnerTeamSlug: leftTeam.slug,
      leftWins: winsNeeded,
      rightWins: Math.max(0, isClose ? winsNeeded - 1 : winsNeeded - 2),
      completedAt: Date.now(),
      resolution,
    };
  }

  return {
    winnerTeamSlug: rightTeam.slug,
    leftWins: Math.max(0, isClose ? winsNeeded - 1 : winsNeeded - 2),
    rightWins: winsNeeded,
    completedAt: Date.now(),
    resolution,
  };
}

/** UI_FIXES_2 B3: un joc dintr-o serie terminată, din `rift-game-log` (doar citire). */
export type GameDetail = {
  gameNumber: number;
  winnerTeamSlug: string;
  blueTeamSlug: string;
  kills: Record<string, number>;
  mvp: { playerName: string; championName: string } | null;
};

/** Rândurile jurnalului grupate pe serie și pe joc (câștigătorul, partea albastră, kill-urile, MVP-ul). */
export function buildGameDetails(rows: GameLogRow[]): Record<string, GameDetail[]> {
  const bySeries: Record<string, Record<number, GameDetail>> = {};
  for (const row of rows) {
    const games = (bySeries[row.seriesId] ??= {});
    const game = (games[row.gameNumber] ??= {
      gameNumber: row.gameNumber,
      winnerTeamSlug: "",
      blueTeamSlug: "",
      kills: {},
      mvp: null,
    });
    if (row.result === "win") game.winnerTeamSlug = row.teamSlug;
    if (row.side === "blue") game.blueTeamSlug = row.teamSlug;
    game.kills[row.teamSlug] = (game.kills[row.teamSlug] ?? 0) + row.kills;
    if (row.isGameMvp) {
      game.mvp = {
        playerName: players.find((player) => player.id === row.playerId)?.name ?? row.playerId,
        championName: getChampionById(row.championId)?.name ?? row.championId,
      };
    }
  }
  return Object.fromEntries(
    Object.entries(bySeries).map(([seriesId, games]) => [
      seriesId,
      Object.values(games).sort((a, b) => a.gameNumber - b.gameNumber),
    ]),
  );
}

type SeriesCardProps = {
  series: SeriesDefinition;
  leftTeam: Team;
  rightTeam: Team;
  result?: SeriesResult;
  regionLabel: string;
  isActive: boolean;
  canPlay: boolean;
  canSimulate: boolean;
  isLoading: boolean;
  onPlay: () => void;
  onSimulate: () => void;
  cardRef?: (node: HTMLDivElement | null) => void;
  /** Echipa userului, dacă joacă seria (tag-ul W / L în loc de FINAL). */
  userTeamSlug: string | null;
  games: GameDetail[];
  expanded: boolean;
  onToggle: () => void;
  /** INTERNATIONALS §5.2: regiunea fiecărei echipe („LCK”), în label mic lângă abreviere. */
  teamTags?: { left: string; right: string };
};

const LOSER_OPACITY = 0.45;

export function SeriesCard({
  series,
  leftTeam,
  rightTeam,
  result,
  regionLabel,
  isActive,
  canPlay,
  canSimulate,
  isLoading,
  onPlay,
  onSimulate,
  cardRef,
  userTeamSlug,
  games,
  expanded,
  onToggle,
  teamTags,
}: SeriesCardProps) {
  const isCompleted = Boolean(result);
  // B3: se extinde doar dacă jurnalul are jocurile seriei (salvările vechi / rezultatul determinist nu au).
  const canExpand = isCompleted && games.length > 0;
  const isOpen = canExpand && expanded;

  // B2: câștigătorul la text-primary / bold, învinsul (abreviere, scor, logo) estompat.
  const sideStyle = (team: Team): React.CSSProperties => {
    if (!result) return {};
    return result.winnerTeamSlug === team.slug ? { fontWeight: 700 } : { opacity: LOSER_OPACITY };
  };
  // GAME_SETUP R1: abrevierea echipei create, subliniată cu culoarea ei.
  const abbreviationStyle = (team: Team): React.CSSProperties => {
    const accent = getCustomTeamAccent(team);
    return accent ? { ...sideStyle(team), borderBottom: `3px solid ${accent}`, paddingBottom: 2 } : sideStyle(team);
  };
  const logoStyle = (team: Team): React.CSSProperties =>
    result && result.winnerTeamSlug !== team.slug ? { opacity: LOSER_OPACITY } : {};

  const userWon = result && userTeamSlug ? result.winnerTeamSlug === userTeamSlug : null;

  return (
    <div
      ref={cardRef}
      data-series-card={series.id}
      data-active={isActive || undefined}
      data-coach={isActive ? "schedule" : undefined}
      className={`relative overflow-hidden rounded-[8px] border border-[var(--border-default)] ${
        isActive ? "shadow-[0_0_0_1px_rgba(16,228,249,0.24)]" : ""
      }`}
      // B2: seriile terminate au fundalul mai stins, ca ochiul să meargă la cardul activ.
      style={{
        background: isCompleted
          ? "color-mix(in srgb, var(--bg-surface) 55%, var(--bg-main))"
          : "var(--bg-surface)",
      }}
    >
      <div
        className={`relative flex min-h-[112px] items-center px-[24px] py-[16px] ${canExpand ? "cursor-pointer" : ""}`}
        {...(canExpand
          ? {
              role: "button",
              tabIndex: 0,
              "aria-expanded": isOpen,
              onClick: onToggle,
              onKeyDown: (event: React.KeyboardEvent) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onToggle();
                }
              },
            }
          : {})}
      >
        <div className="flex w-full items-center justify-center">
          <div className="flex items-center justify-center gap-[24px]">
            <div className="flex items-center gap-[16px]">
              <p className="label text-[var(--text-primary)]" style={abbreviationStyle(leftTeam)} data-team-accent={getCustomTeamAccent(leftTeam) ? "" : undefined}>
                {leftTeam.abbreviation}
              </p>
              {teamTags && <RegionTag region={teamTags.left} />}

              <span style={logoStyle(leftTeam)}>
                <TeamLogo team={leftTeam} size={40} />
              </span>

              {isCompleted && (
                <span
                  className="body-large min-w-[20px] text-center text-[var(--text-primary)]"
                  style={sideStyle(leftTeam)}
                >
                  {result?.leftWins}
                </span>
              )}
            </div>

            <div className="h-[40px] w-[1px] rotate-[30deg] bg-[var(--border-default)]" />

            <div className="flex items-center gap-[16px]">
              {isCompleted && (
                <span
                  className="body-large min-w-[20px] text-center text-[var(--text-primary)]"
                  style={sideStyle(rightTeam)}
                >
                  {result?.rightWins}
                </span>
              )}

              <span style={logoStyle(rightTeam)}>
                <TeamLogo team={rightTeam} size={40} />
              </span>

              {teamTags && <RegionTag region={teamTags.right} />}
              <p className="label text-[var(--text-primary)]" style={abbreviationStyle(rightTeam)} data-team-accent={getCustomTeamAccent(rightTeam) ? "" : undefined}>
                {rightTeam.abbreviation}
              </p>
            </div>
          </div>
        </div>

        {/* B2: în locul butonului, „FINAL” (sau W / L pe seriile userului). */}
        {isCompleted && (
          <span
            className="label absolute bottom-[16px] right-[16px] rounded-[6px] border px-[8px] py-[2px]"
            style={
              userWon === null
                ? { color: "var(--text-secondary)", borderColor: "var(--border-default)" }
                : {
                    color: userWon ? "var(--success)" : "var(--danger)",
                    borderColor: userWon
                      ? "color-mix(in srgb, var(--success) 45%, transparent)"
                      : "color-mix(in srgb, var(--danger) 45%, transparent)",
                  }
            }
          >
            {userWon === null ? "FINAL" : userWon ? "W" : "L"}
          </span>
        )}

        {!isCompleted && canPlay && (
          <Button
            variant="main"
            onClick={onPlay}
            data-coach="play"
            className="absolute bottom-[16px] right-[16px] min-w-[117px]"
          >
            PLAY
          </Button>
        )}

        {/* INTERNATIONALS §1: în timpul simulării, același buton în loading (și în lot). */}
        {!isCompleted && (canSimulate || isLoading) && (
          <Button
            variant="main"
            onClick={onSimulate}
            loading={isLoading}
            className="absolute bottom-[16px] right-[16px] min-w-[117px]"
          >
            SIMULATE
          </Button>
        )}
      </div>

      {/* B3: un rând pe joc (câștigătorul, partea albastră, kill-urile stânga – dreapta, MVP-ul). */}
      {isOpen && (
        <div className="flex flex-col gap-[6px] border-t border-[var(--divider)] px-[24px] py-[12px]">
          {games.map((game) => {
            const winner = game.winnerTeamSlug === leftTeam.slug ? leftTeam : game.winnerTeamSlug === rightTeam.slug ? rightTeam : null;
            const blue = game.blueTeamSlug === leftTeam.slug ? leftTeam : game.blueTeamSlug === rightTeam.slug ? rightTeam : null;
            return (
              <div
                key={game.gameNumber}
                data-game-row
                className="body-small grid items-center text-[var(--text-secondary)]"
                style={{ gridTemplateColumns: "32px 72px 88px 120px minmax(0, 1fr)", columnGap: 12 }}
              >
                <span className="label text-[var(--text-primary)]">G{game.gameNumber}</span>
                <span className="text-[var(--text-primary)]" style={{ fontWeight: 700 }}>
                  {winner?.abbreviation ?? "—"} <span style={{ color: "var(--success)" }}>✓</span>
                </span>
                <span>Blue: {blue?.abbreviation ?? "—"}</span>
                <span>
                  Kills {game.kills[leftTeam.slug] ?? 0} – {game.kills[rightTeam.slug] ?? 0}
                </span>
                <span className="truncate">
                  MVP: {game.mvp ? `${game.mvp.playerName} (${game.mvp.championName})` : "—"}
                </span>
              </div>
            );
          })}
        </div>
      )}

      <div className="flex items-center justify-between bg-[rgba(255,255,255,0.02)] px-[16px] py-[8px]">
        <p className="label text-[var(--primary)]">{regionLabel}</p>
        <p className="body-small text-[var(--text-secondary)]">
          {series.stageLabel}
        </p>
        <p className="body-small text-[var(--text-secondary)]">
          Bo{series.bestOf}
        </p>
      </div>
    </div>
  );
}

/** GAME_SETUP §6.3: runda liberă a echipei userului într-o ligă cu număr impar de echipe. */
function ByeRow({ round, team, regionLabel }: { round: number; team: Team; regionLabel: string }) {
  return (
    <div
      data-bye-round={round}
      className="overflow-hidden rounded-[8px] border border-dashed border-[var(--border-default)]"
      style={{ background: "color-mix(in srgb, var(--bg-surface) 55%, var(--bg-main))" }}
    >
      <div className="flex min-h-[64px] items-center justify-center gap-[16px] px-[24px] py-[12px]">
        <TeamLogo team={team} size={28} />
        <p className="label flex items-center gap-[6px] text-[var(--text-secondary)]">
          {team.abbreviation} · Bye this round <InfoTip term="bye" size={11} />
        </p>
      </div>
      <div className="flex items-center justify-between bg-[rgba(255,255,255,0.02)] px-[16px] py-[8px]">
        <p className="label text-[var(--primary)]">{regionLabel}</p>
        <p className="body-small text-[var(--text-secondary)]">Round {round}</p>
        <p className="body-small text-[var(--text-secondary)]">No match</p>
      </div>
    </div>
  );
}

/** INTERNATIONALS §5.2: regiunea unei echipe la turneele internaționale, în label mic. */
export function RegionTag({ region }: { region: string }) {
  return (
    <span
      className="uppercase"
      style={{
        fontSize: 10,
        lineHeight: "14px",
        fontWeight: 700,
        letterSpacing: "0.06em",
        padding: "0 5px",
        borderRadius: 4,
        border: "1px solid var(--border-default)",
        color: "var(--text-secondary)",
      }}
    >
      {region}
    </span>
  );
}

export default function SeriesSchedule({
  region,
  controlledTeamSlug,
  onOpenPlayoffResults,
  playoffAckVersion = 0,
}: SeriesScheduleProps) {
  const router = useRouter();
  const [seriesState, setSeriesState] = useState<SeriesState>({});
  const [isAwardsDialogOpen, setIsAwardsDialogOpen] = useState(false);
  const [loadingSeriesId, setLoadingSeriesId] = useState<string | null>(null);
  // Garda sincronă (state-ul se actualizează abia la următorul render): seria care se simulează acum.
  const resolvingSeriesId = useRef<string | null>(null);
  const [pendingPlaySeries, setPendingPlaySeries] = useState<SeriesDefinition | null>(null);
  const [beAwareEntries, setBeAwareEntries] = useState<BeAwareEntry[]>([]);
  // UI_FIXES_1 §2: simularea în lot (progresul; null = nu rulează) și oprirea la demontare.
  // INTERNATIONALS §1: eticheta butonului rămâne cea de la pornire (lista seriilor rămase se schimbă în timpul lotului).
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number; label: string } | null>(null);
  const batchCancelled = useRef(false);
  const batchRunning = useRef(false);
  useEffect(() => {
    batchCancelled.current = false;
    return () => {
      batchCancelled.current = true;
    };
  }, []);
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const hasAutoScrolled = useRef(false);
  // UI_FIXES_2 B3: cardurile terminate deschise (mai multe deodată).
  const [expandedSeriesIds, setExpandedSeriesIds] = useState<Set<string>>(() => new Set());
  const toggleExpanded = useCallback((seriesId: string) => {
    setExpandedSeriesIds((current) => {
      const next = new Set(current);
      if (next.has(seriesId)) next.delete(seriesId);
      else next.add(seriesId);
      return next;
    });
  }, []);

  // PLAYTEST_1_FIXES §7: formatul split-ului (nou / vechi) se hotărăște la prima deschidere a programului.
  const [formatMode, setFormatMode] = useState<SplitFormatMode | null>(null);
  useEffect(() => {
    const state = readSeriesState();
    setSeriesState(state);
    setFormatMode(resolveSplitFormatMode(getCurrentSplit(), state));
  }, []);

  const format = useMemo(() => getLeagueFormat(region, formatMode ?? "current"), [region, formatMode]);

  const regularSeasonSchedule = useMemo(() => {
    if (!formatMode) return [] as SeriesDefinition[];
    return buildRoundRobinSchedule(region, format.regularSeason.legs);
  }, [format, formatMode, region]);

  // GAME_SETUP §6.2: din registru (cu echipa creată); instanța listei se schimbă doar când se schimbă echipele.
  const allTeams = getTeams();
  const teamsBySlug = useMemo(() => {
    return allTeams.reduce<Record<string, Team>>((acc, team) => {
      acc[team.slug] = team;
      return acc;
    }, {});
  }, [allTeams]);

  const regularSeasonCompletedCount = useMemo(() => {
    return regularSeasonSchedule.filter((series) => seriesState[series.id]).length;
  }, [regularSeasonSchedule, seriesState]);

  const regularSeasonComplete =
    regularSeasonSchedule.length > 0 &&
    regularSeasonCompletedCount === regularSeasonSchedule.length;

  const regularStandings = useMemo(() => {
    return buildStandings(region, regularSeasonSchedule, seriesState, formatMode ?? "current");
  }, [formatMode, region, regularSeasonSchedule, seriesState]);

  // §7: bracket-ul din șablonul ligii; seed-urile = primele locuri din clasament.
  const bracketMatches = useMemo(() => {
    if (!regularSeasonComplete) return [];
    const seeds = regularStandings.slice(0, format.bracket.teams).map((row) => row.team.slug);
    return resolveBracket(region, format, seeds, seriesState);
  }, [format, region, regularSeasonComplete, regularStandings, seriesState]);

  const currentPlayoffRound = useMemo(() => getCurrentPlayoffRound(format, bracketMatches), [bracketMatches, format]);
  // După finală rămâne afișată ultima rundă (cu rezultatul).
  const displayedPlayoffRound = currentPlayoffRound ?? getRoundCount(format);

  const playoffStageSchedule = useMemo(() => {
    if (!regularSeasonComplete) return [] as SeriesDefinition[];
    return bracketMatches
      .filter((match) => match.template.round === displayedPlayoffRound && match.series)
      .map((match) => match.series!);
  }, [bracketMatches, displayedPlayoffRound, regularSeasonComplete]);

  const displayedSchedule = regularSeasonComplete
    ? playoffStageSchedule
    : regularSeasonSchedule;

  const sectionLabel = regularSeasonComplete
    ? `Playoff · ${format.bracket.roundLabels[displayedPlayoffRound - 1] ?? ""}`
    : "Regular Season";

  const activeSeriesIndex = useMemo(() => {
    return displayedSchedule.findIndex((series) => !seriesState[series.id]);
  }, [displayedSchedule, seriesState]);

  // UI_FIXES_2 B5: în playoff, taburile REGULAR SEASON / PLAYOFFS (implicit PLAYOFFS).
  const [scheduleTab, setScheduleTab] = useState<"regular" | "playoffs">("playoffs");
  const showingRegularHistory = regularSeasonComplete && scheduleTab === "regular";

  /** Ce se afișează: sezonul regulat (în desfășurare sau, în playoff, ca istorie) sau rundele de playoff jucate până acum. */
  const scheduleGroups = useMemo(() => {
    if (!regularSeasonComplete) return [{ key: "regular", title: null as string | null, series: displayedSchedule }];
    if (scheduleTab === "regular") return [{ key: "regular", title: null as string | null, series: regularSeasonSchedule }];
    const groups: { key: string; title: string | null; series: SeriesDefinition[] }[] = [];
    for (let round = 1; round <= displayedPlayoffRound; round += 1) {
      groups.push({
        key: `round-${round}`,
        title: format.bracket.roundLabels[round - 1] ?? `Round ${round}`,
        series: bracketMatches
          .filter((match) => match.template.round === round && match.series)
          .map((match) => match.series!),
      });
    }
    return groups;
  }, [bracketMatches, displayedPlayoffRound, displayedSchedule, format, regularSeasonComplete, regularSeasonSchedule, scheduleTab]);
  const renderedSeries = useMemo(() => scheduleGroups.flatMap((group) => group.series), [scheduleGroups]);
  // GAME_SETUP §6.3: în liga impară, runda liberă a echipei userului (rândul „Bye this round” după ultima serie a rundei).
  const byeRoundAfter = useMemo(() => {
    const byRound = new Map<number, SeriesDefinition[]>();
    for (const series of regularSeasonSchedule) byRound.set(series.round, [...(byRound.get(series.round) ?? []), series]);
    const after = new Map<string, number>();
    for (const [round, list] of byRound) {
      const plays = list.some((series) => series.leftTeamSlug === controlledTeamSlug || series.rightTeamSlug === controlledTeamSlug);
      if (!plays && list.length > 0) after.set(list[list.length - 1].id, round);
    }
    return after;
  }, [controlledTeamSlug, regularSeasonSchedule]);
  const activeSeriesId = activeSeriesIndex >= 0 ? displayedSchedule[activeSeriesIndex]?.id ?? null : null;

  const awardsShownStorageKey = useMemo(() => {
    return getAwardsShownStorageKey(region);
  }, [region]);

  // PLAYTEST_1_FIXES §10.1: premiile de sezon se scriu în rift-awards când sezonul regulat se termină; dialogul le
  // citește de acolo (înainte, numele se calculau o dată la montare și puteau fi vechi).
  const league = useMemo(() => ({ type: "league" as const, id: region.toLowerCase() }), [region]);
  const [seasonAwards, setSeasonAwards] = useState<ReturnType<typeof getRegularSeasonAwards> | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!regularSeasonComplete) return;

    const { year, split } = getCurrentSplitInfo();
    const alreadyShown = readStorageItem(awardsShownStorageKey) === "true";
    // STORAGE_SAFETY §2: premiile și marcajul împreună; nesalvat → dialogul nu apare (ar apărea din nou la reload).
    const saved = runAtomically(() => {
      recordRegularSeasonAwards(league, year, split);
      if (!alreadyShown) safeSetItem(awardsShownStorageKey, "true");
    });
    if (alreadyShown || !saved) return;
    setSeasonAwards(getRegularSeasonAwards(league, year, split));
    setIsAwardsDialogOpen(true);
  }, [awardsShownStorageKey, league, regularSeasonComplete]);

  /** Offset-ul auto-scroll-ului (B1 / B6): primul card vizibil ajunge la 16 px sub bara sticky. */
  // B6: antetul paginii + blocul sticky (taburi, bara de status și fâșia de 16 px de sub ea).
  const stickyBarRef = useRef<HTMLDivElement>(null);
  const getStickyOffset = () =>
    (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--page-header-h")) || 0) +
    (stickyBarRef.current ? stickyBarRef.current.getBoundingClientRect().height : SCROLL_GAP);

  // UI_FIXES_2 B3: jocurile din `rift-game-log`, grupate pe seriile din program (doar citire; se recitesc când se
  // schimbă `rift-series-state`, adică după fiecare serie).
  const gameDetailsBySeries = useMemo(() => {
    if (typeof window === "undefined" || Object.keys(seriesState).length === 0) return {} as Record<string, GameDetail[]>;
    return buildGameDetails(readGameLog());
  }, [seriesState]);

  useEffect(() => {
    if (isAwardsDialogOpen) return;
    if (activeSeriesIndex < 0) return;

    // UI_FIXES_2 B1: ținta e seria terminată de dinainte (primul card vizibil sub antet), apoi cea activă sub ea.
    // B5: pe lista afișată (în playoff, seria de dinainte poate fi ultima din runda anterioară); nimic pe tabul
    // REGULAR SEASON din playoff, unde seria activă nu e afișată.
    const renderedIndex = renderedSeries.findIndex((series) => series.id === displayedSchedule[activeSeriesIndex].id);
    if (renderedIndex < 0) return;
    const previousSeries = renderedIndex > 0 ? renderedSeries[renderedIndex - 1] : null;
    const targetSeries =
      previousSeries && seriesState[previousSeries.id] ? previousSeries : renderedSeries[renderedIndex];
    const node = cardRefs.current[targetSeries.id];

    if (!node) return;

    const y = node.getBoundingClientRect().top + window.scrollY - getStickyOffset();

    window.scrollTo({
      top: y,
      behavior: hasAutoScrolled.current ? "smooth" : "auto",
    });

    hasAutoScrolled.current = true;
    // seriesState lipsește intenționat: auto-scroll-ul pornește doar când se schimbă seria activă.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSeriesIndex, displayedSchedule, isAwardsDialogOpen, scheduleTab]);

  // PLAYTEST_1_FIXES §1: dialogul unei runde de playoff se deschide din state, nu din handler-ul de Simulate, deci
  // și când userul își joacă seria (draft → înapoi în dashboard) sau dă reload. Runda terminată și neconfirmată
  // (rift-playoff-ack) → dialogul ei; finala terminată și split-ul nearhivat → dialogul de final.
  const openedPlayoffDialog = useRef<string | null>(null);
  useEffect(() => {
    if (!onOpenPlayoffResults || !regularSeasonComplete || bracketMatches.length === 0) return;
    const split = getCurrentSplit();
    const acked = getPlayoffAck(region, split);
    const roundCount = getRoundCount(format);
    const open = (key: string, state: PlayoffDialogState) => {
      if (openedPlayoffDialog.current === key) return;
      openedPlayoffDialog.current = key;
      onOpenPlayoffResults(state);
    };
    const roundLabel = (round: number) => format.bracket.roundLabels[round - 1] ?? `Round ${round}`;

    // §7: fiecare rundă terminată și neconfirmată are dialogul ei (cu unde merge fiecare echipă).
    for (let round = 1; round < roundCount; round += 1) {
      if (acked < round && isRoundComplete(bracketMatches, round)) {
        open(`${split}-round-${round}`, {
          open: true,
          round,
          roundLabel: roundLabel(round),
          isFinal: false,
          results: describeRoundResults(format, bracketMatches, round, teamsBySlug),
        });
        return;
      }
    }
    const championSlug = getPlayoffChampionSlug(format, bracketMatches);
    if (!championSlug || isSplitArchived(split)) return;
    const winnerTeam = teamsBySlug[championSlug];
    if (!winnerTeam) return;
    if (openedPlayoffDialog.current === `${split}-finals`) return;
    const finalSeriesId = bracketMatches.find((match) => match.template.key === format.bracket.finalKey)?.series?.id;
    const finalsMvp =
      getTeamFinalsMvpCandidate(winnerTeam.slug, winnerTeam.name, finalSeriesId) ?? {
        playerName: `${winnerTeam.abbreviation} Player`,
        team: winnerTeam.name,
        grade: 8.5,
      };
    // §10.1: titlul pe fiecare jucător al echipei campioane și Finals MVP (idempotent, deci și după reload).
    // STORAGE_SAFETY §2: campioana, Finals MVP și premiile se salvează împreună; nesalvat → dialogul nu apare.
    const saved = runAtomically(() => {
      savePlayoffChampion(winnerTeam.name);
      saveFinalsMvp(finalsMvp);
      const { year, split: splitName } = getCurrentSplitInfo();
      recordRegularSeasonAwards(league, year, splitName);
      const save = readJson<DraftSave>(SAVE_KEY);
      recordSplitEndAwards({
        league,
        year,
        split: splitName,
        championTeamSlug: winnerTeam.slug,
        rosterPlayerIds: Object.values(save?.updatedTeamRosters?.[winnerTeam.id] ?? {}),
        finalsMvpPlayerId: finalsMvp.playerId ?? null,
      });
    });
    if (!saved) return;
    open(`${split}-finals`, {
      open: true,
      round: roundCount,
      roundLabel: roundLabel(roundCount),
      isFinal: true,
      results: describeRoundResults(format, bracketMatches, roundCount, teamsBySlug),
      finalsMvp,
    });
  }, [bracketMatches, format, league, onOpenPlayoffResults, playoffAckVersion, region, regularSeasonComplete, teamsBySlug]);

  /**
   * O serie rezolvată. UI_FIXES_1 §2.4: noul state pornește din `rift-series-state` citit acum din storage (nu din
   * `seriesState` din closure), ca un lot de simulări să acumuleze rezultatele și un refresh să nu piardă nimic.
   */
  const handleResolveSeries = async (
    series: SeriesDefinition,
    resolution: "played" | "simulated"
  ): Promise<boolean> => {
    const leftTeam = teamsBySlug[series.leftTeamSlug];
    const rightTeam = teamsBySlug[series.rightTeamSlug];

    if (!leftTeam || !rightTeam) return false;

    if (resolution === "simulated") {
      // INTERNATIONALS §1: un click în plus în timpul simulării se ignoră.
      if (resolvingSeriesId.current) return false;
      resolvingSeriesId.current = series.id;
      setLoadingSeriesId(series.id);
      await waitForPaint();
    }

    try {
      // STORAGE_SAFETY §2: jocurile seriei (jurnal, istoric, sezonul echipelor, MVP) și rezultatul ei se salvează
      // împreună sau deloc. Nesalvat (memoria plină) → seria rămâne nejucată, banner-ul spune de ce.
      let nextState: SeriesState | null = null;
      const saved = runAtomically(() => {
        let result: SeriesResult | null;
        if (resolution === "simulated") {
          const save = readJson<DraftSave>(SAVE_KEY);
          const initialSeries = createInitialSeries(series.id, "__ai__", getSeriesMeta(series));
          result = simulateAiVsAiSeries(initialSeries, save).result;
        } else {
          result = getDeterministicSeriesResult(series, leftTeam, rightTeam, resolution);
        }
        if (!result) return;
        nextState = { ...readSeriesState(), [series.id]: result };
        saveSeriesState(nextState);
      });
      if (!saved || !nextState) return false;
      setSeriesState(nextState);
      return true;

      // PLAYTEST_1_FIXES §1: dialogurile de rundă le deschide efectul derivat din state (mai sus).
    } finally {
      if (resolution === "simulated") {
        resolvingSeriesId.current = null;
        setLoadingSeriesId((current) => (current === series.id ? null : current));
      }
    }
  };

  const buildBeAwareEntries = (): BeAwareEntry[] => {
    if (!controlledTeamSlug) return [];

    const save = readJson<DraftSave>(SAVE_KEY);
    if (!save) return [];

    const roster =
      save.updatedTeamRosters?.[controlledTeamSlug] ??
      (save.controlledTeamSlug === controlledTeamSlug ? save.roster : undefined);
    if (!roster) return [];

    const entries: BeAwareEntry[] = [];
    const ROLES: Role[] = ["top", "jungle", "mid", "adc", "support"];
    for (const role of ROLES) {
      const playerId = (roster as Partial<Record<Role, string>>)[role];
      if (!playerId) continue;
      const spirit = getSpirit(playerId);
      if (spirit >= BE_AWARE_THRESHOLD) continue;

      const player = players.find((p) => p.id === playerId);
      entries.push({
        playerId,
        playerName: player?.name ?? playerId,
        spirit,
        recommendation: buildRecommendation(spirit),
      });
    }
    return entries;
  };

  const navigateToSeriesDraft = (series: SeriesDefinition) => {
    if (typeof window !== "undefined") {
      // INTERNATIONALS §2: seria nouă pornește cu formatul și competiția din definiție (draftul o citește de aici;
      // fără ea, pagina de draft deduce formatul din id).
      writeJson(ACTIVE_DRAFT_SERIES_KEY, createInitialSeries(series.id, controlledTeamSlug, getSeriesMeta(series)));
    }
    router.push(`/gameplay-dashboard/series/${series.id}/draft`);
  };

  // UI_FIXES_1 §2.5: PLAY deschide întâi confirmarea (cu avertismentele de Spirit în același dialog).
  const handlePlaySeries = (series: SeriesDefinition) => {
    setBeAwareEntries(buildBeAwareEntries());
    setPendingPlaySeries(series);
  };

  const handleEnterSeries = () => {
    const series = pendingPlaySeries;
    setPendingPlaySeries(null);
    setBeAwareEntries([]);
    if (series) {
      navigateToSeriesDraft(series);
    }
  };

  const handleCancelEnterSeries = useCallback(() => {
    setPendingPlaySeries(null);
    setBeAwareEntries([]);
  }, []);

  // UI_FIXES_1 §2.2–§2.3: lotul = seriile de la cea activă până la primul meci al userului (exclusiv) sau până la
  // capătul listei afișate (sfârșitul sezonului regulat / al rundei de playoff curente).
  const isUserSeries = (series: SeriesDefinition) =>
    series.leftTeamSlug === controlledTeamSlug || series.rightTeamSlug === controlledTeamSlug;
  const batchSeries = useMemo(() => {
    if (activeSeriesIndex < 0) return [] as SeriesDefinition[];
    const list: SeriesDefinition[] = [];
    for (const series of displayedSchedule.slice(activeSeriesIndex)) {
      if (seriesState[series.id]) continue;
      if (series.leftTeamSlug === controlledTeamSlug || series.rightTeamSlug === controlledTeamSlug) break;
      list.push(series);
    }
    return list;
  }, [activeSeriesIndex, controlledTeamSlug, displayedSchedule, seriesState]);
  const userHasUpcomingSeries = displayedSchedule.some((series, index) => index > activeSeriesIndex && !seriesState[series.id] && isUserSeries(series));
  const batchLabel = userHasUpcomingSeries
    ? "SIMULATE TO MY NEXT MATCH"
    : regularSeasonComplete
      ? "SIMULATE REST OF ROUND"
      : "SIMULATE REST OF REGULAR SEASON";

  const handleSimulateBatch = async () => {
    const queue = batchSeries;
    // INTERNATIONALS §1: garda sincronă împotriva dublului click (batchProgress e state, deci vine abia la render).
    if (!queue.length || batchProgress || batchRunning.current) return;
    batchRunning.current = true;
    const label = batchLabel;
    setBatchProgress({ done: 0, total: queue.length, label });
    try {
      for (let index = 0; index < queue.length; index += 1) {
        if (batchCancelled.current) break;
        // Seria poate fi deja rezolvată (alt tab / refresh): se sare.
        if (readSeriesState()[queue[index].id]) continue;
        // STORAGE_SAFETY §1: o serie nesalvată oprește lotul.
        if (!(await handleResolveSeries(queue[index], "simulated"))) break;
        setBatchProgress({ done: index + 1, total: queue.length, label });
      }
    } finally {
      batchRunning.current = false;
      if (!batchCancelled.current) setBatchProgress(null);
    }
  };

  const pendingPhaseLabel = pendingPlaySeries
    ? `${regularSeasonComplete ? "Playoff" : "Regular Season"}${pendingPlaySeries.stageLabel && pendingPlaySeries.stageLabel !== "Playoff" ? ` · ${pendingPlaySeries.stageLabel}` : ""}`
    : "";

  const handleReset = () => {
    if (typeof window !== "undefined") {
      safeRemoveItem(STORAGE_KEY);
      safeRemoveItem(ACTIVE_DRAFT_SERIES_KEY);
      safeRemoveItem(awardsShownStorageKey);
    }

    setIsAwardsDialogOpen(false);
    setSeriesState({});
    setLoadingSeriesId(null);
    hasAutoScrolled.current = false;
  };

  const completedCount = displayedSchedule.filter((series) => seriesState[series.id]).length;

  // UI_FIXES_2 B4: ultima serie terminată a userului în split-ul curent (sezon regulat sau playoff).
  const lastUserSeries = useMemo(() => {
    if (!controlledTeamSlug) return null;
    const all = [
      ...regularSeasonSchedule,
      ...bracketMatches.flatMap((match) => (match.series ? [match.series] : [])),
    ];
    let last: { series: SeriesDefinition; result: SeriesResult } | null = null;
    for (const series of all) {
      if (series.leftTeamSlug !== controlledTeamSlug && series.rightTeamSlug !== controlledTeamSlug) continue;
      const result = seriesState[series.id];
      if (result && (!last || result.completedAt > last.result.completedAt)) last = { series, result };
    }
    return last;
  }, [bracketMatches, controlledTeamSlug, regularSeasonSchedule, seriesState]);

  /** B4: click pe „Last series” → cardul se deschide și pagina se derulează la el. */
  const handleShowLastSeries = () => {
    if (!lastUserSeries) return;
    const seriesId = lastUserSeries.series.id;
    setExpandedSeriesIds((current) => new Set(current).add(seriesId));
    // B5: în playoff, seria poate fi pe celălalt tab.
    if (regularSeasonComplete) {
      setScheduleTab(regularSeasonSchedule.some((series) => series.id === seriesId) ? "regular" : "playoffs");
    }
    window.requestAnimationFrame(() => {
      const node = cardRefs.current[seriesId];
      if (!node) return;
      window.scrollTo({ top: node.getBoundingClientRect().top + window.scrollY - getStickyOffset(), behavior: "smooth" });
    });
  };

  return (
    <>
      <RegularSeasonAwardsDialog
        open={isAwardsDialogOpen}
        awards={seasonAwards}
        userTeam={controlledTeamSlug}
        onClose={() => setIsAwardsDialogOpen(false)}
      />

      <EnterSeriesDialog
        open={pendingPlaySeries !== null}
        leftTeam={pendingPlaySeries ? teamsBySlug[pendingPlaySeries.leftTeamSlug] ?? null : null}
        rightTeam={pendingPlaySeries ? teamsBySlug[pendingPlaySeries.rightTeamSlug] ?? null : null}
        bestOf={pendingPlaySeries?.bestOf ?? 3}
        phaseLabel={pendingPhaseLabel}
        beAwareEntries={beAwareEntries}
        onEnter={handleEnterSeries}
        onCancel={handleCancelEnterSeries}
      />

      <div className="flex flex-col gap-[16px]">
        {/* UI_FIXES_2 B6: taburile, bara de status, „Last series” și butonul de lot rămân lipite sub antetul paginii.
            Fundalul paginii + fâșia de 16 px de jos: cardurile dispar curat sub bară. Marginea negativă păstrează
            distanța de 16 px până la primul card. */}
        <div
          ref={stickyBarRef}
          data-sticky-status
          className="flex flex-col gap-[16px] bg-[var(--bg-main)]"
          style={{ position: "sticky", top: "var(--page-header-h, 0px)", zIndex: 15, paddingBottom: 16, marginBottom: -16 }}
        >
          {regularSeasonComplete && (
            <div role="tablist" className="flex items-center gap-[8px]">
              {([
                ["regular", "REGULAR SEASON"],
                ["playoffs", "PLAYOFFS"],
              ] as const).map(([tab, label]) => {
                const selected = scheduleTab === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setScheduleTab(tab)}
                    className="label cursor-pointer rounded-[8px] border px-[16px] py-[8px] transition-colors"
                    style={{
                      color: selected ? "var(--text-highlight)" : "var(--primary)",
                      borderColor: selected
                        ? "color-mix(in srgb, var(--text-highlight) 55%, transparent)"
                        : "var(--border-default)",
                      background: selected
                        ? "color-mix(in srgb, var(--text-highlight) 6%, var(--bg-surface))"
                        : "transparent",
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex items-center justify-between rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-[16px] py-[12px]">
            <div className="flex flex-col">
              <p className="label text-[var(--text-primary)]">{showingRegularHistory ? "Regular Season" : sectionLabel}</p>
              {!regularSeasonComplete || showingRegularHistory ? (
                <p className="body-small text-[var(--text-secondary)]">
                  {regularSeasonCompletedCount} / {regularSeasonSchedule.length} series completed
                </p>
              ) : (
                <p className="body-small text-[var(--text-secondary)]">
                  {completedCount} / {displayedSchedule.length} series completed
                </p>
              )}
            </div>
            <div className="flex items-center gap-[16px]">
              {lastUserSeries && (() => {
                const left = teamsBySlug[lastUserSeries.series.leftTeamSlug];
                const right = teamsBySlug[lastUserSeries.series.rightTeamSlug];
                const won = lastUserSeries.result.winnerTeamSlug === controlledTeamSlug;
                return (
                  <button
                    type="button"
                    onClick={handleShowLastSeries}
                    className="body-small cursor-pointer whitespace-nowrap text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  >
                    Last series:{" "}
                    <span className="text-[var(--text-primary)]" style={{ fontWeight: 700 }}>
                      {left?.abbreviation} {lastUserSeries.result.leftWins}–{lastUserSeries.result.rightWins} {right?.abbreviation}
                    </span>{" "}
                    ·{" "}
                    <span style={{ fontWeight: 700, color: won ? "var(--success)" : "var(--danger)" }}>{won ? "W" : "L"}</span>
                  </button>
                );
              })()}
              {/* UI_FIXES_1 §2.3: simularea în lot, doar când seria activă nu e a userului. */}
              {/* INTERNATIONALS §1: în timpul lotului, același buton în loading, cu progresul lângă el. */}
              {batchProgress ? (
                <div className="flex items-center gap-[12px]">
                  <span className="label whitespace-nowrap text-[var(--text-secondary)]" aria-live="polite">
                    Simulating {Math.min(batchProgress.done + 1, batchProgress.total)} / {batchProgress.total}…
                  </span>
                  <Button variant="secondary" loading>
                    {batchProgress.label}
                  </Button>
                </div>
              ) : batchSeries.length > 0 && !loadingSeriesId ? (
                <Button variant="secondary" onClick={handleSimulateBatch} data-coach="batch">
                  {batchLabel}
                </Button>
              ) : null}
            </div>
            {/* 
            <Button variant="secondary" onClick={handleReset}>
              Reset Schedule
            </Button>*/}
          </div>
        </div>

        {scheduleGroups.map((group) => (
          <div key={group.key} data-round-group={group.title ?? undefined} className="flex flex-col gap-[16px]">
            {/* B5: titlul rundei de playoff */}
            {group.title && (
              <p className="label text-[var(--text-secondary)]" style={{ marginTop: 8 }}>
                {group.title}
              </p>
            )}
            {group.series.map((series) => {
              const leftTeam = teamsBySlug[series.leftTeamSlug];
              const rightTeam = teamsBySlug[series.rightTeamSlug];

              if (!leftTeam || !rightTeam) return null;

              const result = seriesState[series.id];
              const isCompleted = Boolean(result);
              const isActive = series.id === activeSeriesId;
              const involvesControlledTeam =
                series.leftTeamSlug === controlledTeamSlug ||
                series.rightTeamSlug === controlledTeamSlug;

              const byeRound = group.key === "regular" ? byeRoundAfter.get(series.id) : undefined;
              return (
                <Fragment key={series.id}>
                <SeriesCard
                  series={series}
                  leftTeam={leftTeam}
                  rightTeam={rightTeam}
                  result={result}
                  regionLabel={region.toUpperCase()}
                  isActive={isActive}
                  canPlay={!isCompleted && isActive && involvesControlledTeam}
                  canSimulate={!isCompleted && isActive && !involvesControlledTeam && !batchProgress}
                  isLoading={loadingSeriesId === series.id}
                  onPlay={() => handlePlaySeries(series)}
                  onSimulate={() => handleResolveSeries(series, "simulated")}
                  cardRef={(node) => {
                    cardRefs.current[series.id] = node;
                  }}
                  userTeamSlug={involvesControlledTeam ? controlledTeamSlug : null}
                  games={gameDetailsBySeries[series.id] ?? []}
                  expanded={expandedSeriesIds.has(series.id)}
                  onToggle={() => toggleExpanded(series.id)}
                />
                {byeRound !== undefined && teamsBySlug[controlledTeamSlug] && (
                  <ByeRow round={byeRound} team={teamsBySlug[controlledTeamSlug]} regionLabel={region.toUpperCase()} />
                )}
                </Fragment>
              );
            })}
          </div>
        ))}
      </div>
    </>
  );
}