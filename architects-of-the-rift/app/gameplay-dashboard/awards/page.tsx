"use client";

import InfoTip from "@/components/ui/InfoTip";
import type { DraftSave } from "@/app/draft-engine/draftTypes";
import TeamLogo from "@/components/ui/TeamLogo";
import { useMemo } from "react";
import { useStoredJson } from "@/app/hooks/useClientStorage";
import DashboardLayout from "@/components/ui/DashboardLayout";
import PageHeader, { getDashboardLabel } from "@/components/ui/PageHeader";
import { getTeams } from "@/app/data/teamRegistry";
import type { Team } from "@/app/types/team";
import useBackRedirect from "@/app/hooks/useBrowserBackRedirect";
import {
  MIN_GAMES,
  getRegularSeasonTeamGames,
  getMvpRace,
  getBestTop,
  getBestJungle,
  getBestMid,
  getBestAdc,
  getBestSupport,
} from "@/app/draft-engine/awardsUtils";

type TeamRecordObject = {
  wins?: number;
  losses?: number;
  win?: number;
  loss?: number;
  record?: string;
};

type StandingEntry = {
  team?: string;
  teamName?: string;
  teamSlug?: string;
  slug?: string;
  id?: string;
  record?: string;
  wins?: number;
  losses?: number;
  win?: number;
  loss?: number;
};

// GAME_SETUP §2: salvarea din draftTypes, plus câmpurile vechi de recorduri citite aici (nu le mai scrie nimeni).
type AwardsSave = DraftSave & {
  teamRecords?: Record<string, string | TeamRecordObject>;
  updatedTeamRecords?: Record<string, string | TeamRecordObject>;
  standings?: StandingEntry[];
  updatedStandings?: StandingEntry[];
};

type PlayerEntry = {
  playerId: string;
  name: string;
  team: string;
  role: string;
  avgScore: number;
  record: string;
  gameMvps: number;
  kda: number;
};

type TeamRef = Team;

function normalizeTeamKey(value: string | undefined | null) {
  return (value ?? "").trim().toLowerCase();
}

function parseRecordValue(
  value: string | TeamRecordObject | undefined | null
): { wins: number; losses: number } | null {
  if (!value) return null;

  if (typeof value === "string") {
    const [winsRaw, lossesRaw] = value.split("-");
    const wins = Number(winsRaw ?? 0);
    const losses = Number(lossesRaw ?? 0);
    if (Number.isNaN(wins) || Number.isNaN(losses)) return null;
    return { wins, losses };
  }

  if (typeof value === "object") {
    if (typeof value.record === "string") {
      return parseRecordValue(value.record);
    }
    const wins = Number(value.wins ?? value.win ?? 0);
    const losses = Number(value.losses ?? value.loss ?? 0);
    if (Number.isNaN(wins) || Number.isNaN(losses)) return null;
    return { wins, losses };
  }

  return null;
}

function formatWinRateFromRecord(
  record: { wins: number; losses: number } | null | undefined
) {
  if (!record) return "0%";
  const total = record.wins + record.losses;
  if (!total) return "0%";
  return `${Math.round((record.wins / total) * 100)}%`;
}

function addTeamRecordToMap(
  map: Record<string, { wins: number; losses: number }>,
  key: string | undefined,
  value: string | TeamRecordObject | undefined | null
) {
  const normalizedKey = normalizeTeamKey(key);
  const parsed = parseRecordValue(value);
  if (!normalizedKey || !parsed) return;
  map[normalizedKey] = parsed;
}

function extractTeamRecordMap(save: AwardsSave | null) {
  const result: Record<string, { wins: number; losses: number }> = {};
  if (!save) return result;

  const recordBuckets = [save.teamRecords, save.updatedTeamRecords];
  recordBuckets.forEach((bucket) => {
    if (!bucket) return;
    Object.entries(bucket).forEach(([teamKey, value]) => {
      addTeamRecordToMap(result, teamKey, value);
      const matchedTeam = getTeams().find(
        (team) =>
          normalizeTeamKey(team.slug) === normalizeTeamKey(teamKey) ||
          normalizeTeamKey(team.id) === normalizeTeamKey(teamKey) ||
          normalizeTeamKey(team.name) === normalizeTeamKey(teamKey)
      );
      if (matchedTeam) {
        addTeamRecordToMap(result, matchedTeam.slug, value);
        addTeamRecordToMap(result, matchedTeam.id, value);
        addTeamRecordToMap(result, matchedTeam.name, value);
      }
    });
  });

  const standingsBuckets = [save.standings, save.updatedStandings];
  standingsBuckets.forEach((bucket) => {
    if (!bucket) return;
    bucket.forEach((entry) => {
      const parsed = parseRecordValue({
        record: entry.record,
        wins: entry.wins ?? entry.win,
        losses: entry.losses ?? entry.loss,
      });
      if (!parsed) return;
      const possibleKeys = [
        entry.team,
        entry.teamName,
        entry.teamSlug,
        entry.slug,
        entry.id,
      ];
      possibleKeys.forEach((key) => {
        if (!key) return;
        result[normalizeTeamKey(key)] = parsed;
      });
      const matchedTeam = getTeams().find((team) =>
        possibleKeys.some(
          (key) =>
            normalizeTeamKey(key) === normalizeTeamKey(team.slug) ||
            normalizeTeamKey(key) === normalizeTeamKey(team.id) ||
            normalizeTeamKey(key) === normalizeTeamKey(team.name)
        )
      );
      if (matchedTeam) {
        result[normalizeTeamKey(matchedTeam.slug)] = parsed;
        result[normalizeTeamKey(matchedTeam.id)] = parsed;
        result[normalizeTeamKey(matchedTeam.name)] = parsed;
      }
    });
  });

  return result;
}

function getPlayerTeam(player: PlayerEntry | undefined): TeamRef | null {
  if (!player) return null;
  const normalizedPlayerTeam = normalizeTeamKey(player.team);
  return (
    getTeams().find(
      (team) =>
        normalizeTeamKey(team.slug) === normalizedPlayerTeam ||
        normalizeTeamKey(team.id) === normalizedPlayerTeam ||
        normalizeTeamKey(team.name) === normalizedPlayerTeam
    ) ?? null
  );
}

function getPlayerTeamWinRate(
  player: PlayerEntry | undefined,
  teamRecordMap: Record<string, { wins: number; losses: number }>
) {
  if (!player) return "0%";

  const matchedTeam = getPlayerTeam(player);
  const normalizedPlayerTeam = normalizeTeamKey(player.team);

  const record =
    teamRecordMap[normalizedPlayerTeam] ??
    (matchedTeam
      ? teamRecordMap[normalizeTeamKey(matchedTeam.slug)] ??
        teamRecordMap[normalizeTeamKey(matchedTeam.id)] ??
        teamRecordMap[normalizeTeamKey(matchedTeam.name)]
      : undefined);

  if (record) return formatWinRateFromRecord(record);
  return formatWinRateFromRecord(parseRecordValue(player.record));
}

// ── Rank pill ─────────────────────────────────────────────────────────────
function RankBadge({ rank }: { rank: number }) {
  const isGold = rank === 1;
  return (
    <div
      className="flex items-center justify-center"
      style={{
        width: 28,
        height: 28,
        borderRadius: 999,
        background: isGold
          ? "color-mix(in srgb, var(--text-highlight) 18%, transparent)"
          : "var(--bg-elevated)",
        border: `1px solid ${
          isGold
            ? "color-mix(in srgb, var(--text-highlight) 50%, transparent)"
            : "var(--border-default)"
        }`,
        flexShrink: 0,
      }}
    >
      <span
        className="uppercase"
        style={{
          fontSize: 12,
          fontWeight: 700,
          letterSpacing: "0.04em",
          color: isGold ? "var(--text-highlight)" : "var(--text-secondary)",
        }}
      >
        {rank}
      </span>
    </div>
  );
}

// ── Single contender card ────────────────────────────────────────────────
function AwardContender({
  rank,
  player,
  teamWinRate,
}: {
  rank: number;
  player?: PlayerEntry;
  teamWinRate: string;
}) {
  // UI_FIXES_1 §6: loc fără jucător eligibil (mai puțin de 3 în cursă).
  if (!player) {
    return (
      <div
        className="flex min-w-0 flex-1 flex-col"
        style={{ gap: 10, padding: 14, borderRadius: 12, background: "var(--bg-elevated)", border: "1px solid var(--border-default)" }}
      >
        <RankBadge rank={rank} />
        <span className="body-small text-[var(--text-secondary)]">Not enough games yet</span>
      </div>
    );
  }
  const team = getPlayerTeam(player);
  const teamLabel = team?.abbreviation  ?? team?.name ?? player?.team ?? "—";
  const teamLogo = team?.logo ?? null;
  const isFirst = rank === 1;

  return (
    <div
      className="flex min-w-0 flex-1 flex-col"
      style={{
        gap: 10,
        padding: 14,
        borderRadius: 12,
        background: isFirst
          ? "color-mix(in srgb, var(--text-highlight) 5%, var(--bg-elevated))"
          : "var(--bg-elevated)",
        border: `1px solid ${
          isFirst
            ? "color-mix(in srgb, var(--text-highlight) 30%, transparent)"
            : "var(--border-default)"
        }`,
      }}
    >
      {/* Header: rank + team */}
      <div className="flex items-center" style={{ gap: 8 }}>
        <RankBadge rank={rank} />

        <div className="flex min-w-0 flex-1 items-center" style={{ gap: 6 }}>
          {teamLogo ? (
            <TeamLogo team={team ?? { logo: teamLogo, name: teamLabel }} size={18} />
          ) : (
            <div
              className="shrink-0"
              style={{
                width: 18,
                height: 18,
                borderRadius: 4,
                background: "var(--bg-surface)",
                border: "1px solid var(--border-default)",
              }}
            />
          )}
          <span
            className="truncate uppercase text-[var(--text-secondary)]"
            style={{
              fontSize: 11,
              fontWeight: 700,
              letterSpacing: "0.06em",
            }}
          >
            {teamLabel}
          </span>
        </div>
      </div>

      {/* Player name */}
      <h3
        className="truncate text-[var(--text-primary)]"
        style={{
          fontSize: 18,
          lineHeight: "22px",
          fontWeight: 600,
        }}
      >
        {player?.name ?? "—"}
      </h3>

      {/* Stats */}
      <div className="flex flex-col" style={{ gap: 4 }}>
        <StatRow label="Win Rate"   value={teamWinRate} />
        <StatRow label="Avg. Score" value={player ? player.avgScore.toFixed(2) : "—"} />
        <StatRow label="Game MVPs"  value={player ? String(player.gameMvps)    : "—"} />
        <StatRow label="KDA"        value={player ? player.kda.toFixed(2)      : "—"} />
      </div>
    </div>
  );
}

function StatRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between">
      <span
        className="text-[var(--text-secondary)]"
        style={{ fontSize: 13, lineHeight: "16px" }}
      >
        {label}
      </span>
      <span
        className="text-[var(--text-primary)]"
        style={{ fontSize: 13, lineHeight: "16px", fontWeight: 600 }}
      >
        {value}
      </span>
    </div>
  );
}

function AwardSection({
  title,
  players,
  teamRecordMap,
  gamesPlayed,
}: {
  title: string;
  players: PlayerEntry[];
  teamRecordMap: Record<string, { wins: number; losses: number }>;
  /** UI_FIXES_1 §6: jocurile echipei userului în sezonul regulat (pentru „X / 4 games played”). */
  gamesPlayed: number;
}) {
  const topThree = [players[0], players[1], players[2]];

  return (
    <section
      className="rounded-[16px] bg-[var(--bg-surface)]"
      style={{ padding: 20 }}
    >
      <div className="flex flex-col" style={{ gap: 16 }}>
        <div className="flex items-center justify-between">
          <h2
            className="text-[var(--text-primary)]"
            style={{
              fontSize: 22,
              lineHeight: "28px",
              fontWeight: 600,
            }}
          >
            {title}
          </h2>
          <span
            className="uppercase text-[var(--text-secondary)]"
            style={{
              fontSize: 11,
              fontWeight: 700,
              letterSpacing: "0.08em",
            }}
          >
            Top 3
          </span>
        </div>

        {players.length === 0 ? (
          <p className="body text-[var(--text-secondary)]">
            No eligible players yet: {Math.min(gamesPlayed, MIN_GAMES)} / {MIN_GAMES} games played
          </p>
        ) : (
        <div className="grid w-full items-stretch" style={{ gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 12 }}>
          <AwardContender
            rank={1}
            player={topThree[0]}
            teamWinRate={getPlayerTeamWinRate(topThree[0], teamRecordMap)}
          />
          <AwardContender
            rank={2}
            player={topThree[1]}
            teamWinRate={getPlayerTeamWinRate(topThree[1], teamRecordMap)}
          />
          <AwardContender
            rank={3}
            player={topThree[2]}
            teamWinRate={getPlayerTeamWinRate(topThree[2], teamRecordMap)}
          />
        </div>
        )}
      </div>
    </section>
  );
}

export default function AwardsPage() {
  useBackRedirect("/");

  const save = useStoredJson<AwardsSave>("rift-draft-save");

  const controlledTeam = useMemo(() => {
    if (!save) return null;
    return getTeams().find((team) => team.slug === save.controlledTeamSlug) ?? null;
  }, [save]);

  const teamRecordMap = useMemo(() => extractTeamRecordMap(save), [save]);

  const standingsRegion = save?.region ?? controlledTeam?.region ?? "lck";

  const dashboardLabel = getDashboardLabel(controlledTeam);

  const gamesPlayed = controlledTeam ? getRegularSeasonTeamGames(controlledTeam.slug) : 0;
  // INTERNATIONALS §3: doar liga userului (jurnalul are și celelalte ligi).
  const league  = standingsRegion.toLowerCase();
  const mvp     = getMvpRace(league);
  const top     = getBestTop(league);
  const jungle  = getBestJungle(league);
  const mid     = getBestMid(league);
  const adc     = getBestAdc(league);
  const support = getBestSupport(league);

  return (
    <DashboardLayout
      region={standingsRegion}
      header={
        <PageHeader
          label={dashboardLabel}
          title="Award Race"
          subtitle={
            <span className="inline-flex items-center gap-[6px]">
              Players need at least {MIN_GAMES} games to enter the race. Rankings use regular-season games of the current split.
              <InfoTip term="award-race" size={12} />
            </span>
          }
        />
      }
    >
      <div className="flex flex-col" style={{ gap: 24 }}>
        <AwardSection title="MVP"             players={mvp}     teamRecordMap={teamRecordMap} gamesPlayed={gamesPlayed} />
        <AwardSection title="Best Toplaner"   players={top}     teamRecordMap={teamRecordMap} gamesPlayed={gamesPlayed} />
        <AwardSection title="Best Jungler"    players={jungle}  teamRecordMap={teamRecordMap} gamesPlayed={gamesPlayed} />
        <AwardSection title="Best Midlaner"   players={mid}     teamRecordMap={teamRecordMap} gamesPlayed={gamesPlayed} />
        <AwardSection title="Best ADC"        players={adc}     teamRecordMap={teamRecordMap} gamesPlayed={gamesPlayed} />
        <AwardSection title="Best Support"    players={support} teamRecordMap={teamRecordMap} gamesPlayed={gamesPlayed} />
      </div>
    </DashboardLayout>
  );
}
