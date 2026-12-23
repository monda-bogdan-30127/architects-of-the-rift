"use client";

import { readStorageItem } from "@/app/utils/safeStorage";

import TeamLogo from "@/components/ui/TeamLogo";
import { getCustomTeamAccent } from "@/app/data/teamRegistry";
import { useEffect, useMemo, useState } from "react";
import { getLeagueFormat, type SplitFormatMode } from "@/app/data/leagueFormats";
import { buildRoundRobinSchedule, buildStandings, type SeriesState } from "@/app/utils/leagueBracket";
import { getCurrentSplit, getCurrentSplitInfo } from "@/app/utils/splitHistoryStorage";
import { readSplitFormatMode, resolveSplitFormatMode } from "@/app/draft-engine/storageMigration";
import { useEntranceAnimation } from "@/app/hooks/useEntranceAnimation";
import { buildSyncedView } from "@/app/utils/syncedView";
import type { InternationalRegion } from "@/app/data/internationalFormats";
import { OTHER_LEAGUES_EVENT } from "@/app/utils/otherLeaguesController";
import TeamRosterLink from "@/components/ui/TeamRosterLink";

type Props = {
  region: string;
};

const STORAGE_KEY = "rift-series-state";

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

function readUserRegion(): string {
  try {
    const raw = readStorageItem("rift-draft-save");
    return ((raw ? (JSON.parse(raw) as { region?: string }).region : null) ?? "lck").toLowerCase();
  } catch {
    return "lck";
  }
}

// ── Top-3 colour palette (gold / silver / bronze) ─────────────────────────
function getRankAccent(rank: number): { color: string; glow: string } | null {
  if (rank === 1) return { color: "#FFD466", glow: "rgba(255, 212, 102, 0.35)" };
  if (rank === 2) return { color: "#D8DCE6", glow: "rgba(216, 220, 230, 0.30)" };
  if (rank === 3) return { color: "#E0A878", glow: "rgba(224, 168, 120, 0.30)" };
  return null;
}

export default function RegionalStandings({ region }: Props) {
  const [seriesState, setSeriesState] = useState<SeriesState>({});
  const [formatMode, setFormatMode] = useState<SplitFormatMode>("current");
  const [isUserLeague, setIsUserLeague] = useState(true);
  const mounted = useEntranceAnimation("standings");

  useEffect(() => {
    const syncStandings = () => {
      const state = readSeriesState();
      const userRegion = readUserRegion();
      const own = region.toLowerCase() === userRegion;
      setIsUserLeague(own);
      if (own) {
        setSeriesState(state);
        setFormatMode(resolveSplitFormatMode(getCurrentSplit(), state));
        return;
      }
      // ROSTERS_SCOUTING §3: altă ligă, în split-ul curent doar până la progresul userului (formatul curent, ca în Road to).
      const info = getCurrentSplitInfo();
      const view = buildSyncedView(state, userRegion as InternationalRegion, info.year, info.split, readSplitFormatMode(getCurrentSplit()));
      setSeriesState(view.leagues[region.toLowerCase() as InternationalRegion]?.seriesState ?? state);
      setFormatMode("current");
    };
    syncStandings();

    const events = ["storage", "rift-series-state-updated", OTHER_LEAGUES_EVENT];
    events.forEach((name) => window.addEventListener(name, syncStandings));
    return () => events.forEach((name) => window.removeEventListener(name, syncStandings));
  }, [region]);

  // PLAYTEST_1_FIXES §7: același clasament (și aceeași departajare) ca seeding-ul de playoff din program.
  const format = useMemo(() => getLeagueFormat(region, formatMode), [formatMode, region]);
  const standings = useMemo(() => {
    const schedule = buildRoundRobinSchedule(region, format.regularSeason.legs);
    return buildStandings(region, schedule, seriesState, formatMode).map((row) => ({
      id: row.team.id,
      slug: row.team.slug,
      abbreviation: row.team.abbreviation,
      logo: row.team.logo,
      logoOnLight: row.team.logoOnLight,
      logoScale: row.team.logoScale,
      wins: row.wins,
      losses: row.losses,
      gameWins: row.gameWins,
      gameLosses: row.gameLosses,
    }));
  }, [format, formatMode, region, seriesState]);
  const playoffSpots = format.bracket.teams;

  return (
    <>
      <style>{`
        @keyframes standings-fade-in {
          from { opacity: 0; transform: translateY(6px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        .standings-row {
          transition: background-color 0.18s ease, transform 0.18s ease;
        }
        .standings-row:hover {
          background-color: var(--bg-hover);
          transform: translateY(-1px);
        }
        @media (prefers-reduced-motion: reduce) {
          .standings-anim { animation: none !important; }
          .standings-row  { transition: none !important; }
        }
      `}</style>

      <aside
        className="
          w-[240px] shrink-0
          max-h-[calc(100vh-32px)]
          overflow-y-auto no-scrollbar
          rounded-[24px]
          border
          bg-[var(--bg-elevated)]
          p-[16px]
          shadow-[0_8px_8px_rgba(0,0,0,0.25)]
        "
        style={{ borderColor: "var(--border-strong)" }}
      >
        <div className="flex flex-col gap-[12px]">
          <h2 className="h2 text-[var(--text-primary)]">{isUserLeague ? "Region Standings" : `${region.toUpperCase()} Standings`}</h2>

          <div
            className="h-px self-stretch"
            style={{ backgroundColor: "var(--border-default)" }}
          />

          <div className="flex flex-col gap-[6px]">
            {standings.map((team, index) => {
              const rank = index + 1;
              const accent = getRankAccent(rank);
              // GAME_SETUP R1: dunga în culoarea echipei create, pe marginea din stânga a rândului.
              const teamAccent = getCustomTeamAccent(team);
              const animDelay = `${0.04 + index * 0.025}s`;

              return (
                <div key={team.id} className="flex flex-col gap-[6px]">
                {/* §7: linia de după ultimul loc de playoff. */}
                {index === playoffSpots && (
                  <div
                    className="h-px self-stretch"
                    style={{ backgroundColor: "var(--border-strong)" }}
                    aria-label="Playoff line"
                  />
                )}
                <TeamRosterLink slug={team.slug} title={`Open ${team.abbreviation} roster`} className="block">
                <div
                  data-team-accent={teamAccent ? "" : undefined}
                  className={`standings-row flex items-center gap-[8px] ${
                    mounted ? "standings-anim" : ""
                  }`}
                  style={{
                    padding: "6px 6px",
                    borderRadius: 8,
                    border: "1px solid transparent",
                    background: accent
                      ? `linear-gradient(90deg, ${accent.color}10 0%, transparent 60%)`
                      : "transparent",
                    boxShadow: teamAccent ? `inset 3px 0 0 ${teamAccent}` : "none",
                    animation: mounted
                      ? `standings-fade-in 0.4s cubic-bezier(0.22, 1, 0.36, 1) ${animDelay} both`
                      : undefined,
                  }}
                >
                  {/* Rank */}
                  <div className="w-[16px] shrink-0">
                    <span
                      className="label"
                      style={{
                        color: accent?.color ?? "var(--text-primary)",
                        fontWeight: accent ? 700 : 500,
                      }}
                    >
                      {rank}
                    </span>
                  </div>

                  {/* Logo */}
                  <div
                    className="shrink-0"
                    style={{
                      filter: accent
                        ? `drop-shadow(0 0 6px ${accent.glow})`
                        : "none",
                    }}
                  >
                    <TeamLogo team={team} size={24} />
                  </div>

                  {/* Abbreviation */}
                  <div className="min-w-0 flex-1">
                    <span className="label text-[var(--text-primary)] truncate block">
                      {team.abbreviation}
                    </span>
                  </div>

                  {/* Series W-L + Game W-L */}
                  <div
                    className="shrink-0 text-right"
                    style={{ minWidth: 70 }}
                  >
                    <div
                      className="label text-[var(--text-primary)]"
                      style={{
                        fontWeight: accent ? 700 : 500,
                        lineHeight: "14px",
                      }}
                    >
                      {team.wins}-{team.losses}
                    </div>
                    <div
                      style={{
                        fontSize: 10,
                        lineHeight: "12px",
                        color: "var(--text-secondary)",
                        fontFamily: '"Spiegel", sans-serif',
                        fontWeight: 500,
                        marginTop: 2,
                      }}
                    >
                      ({team.gameWins}-{team.gameLosses})
                    </div>
                  </div>
                </div>
                </TeamRosterLink>
                </div>
              );
            })}
          </div>
        </div>
      </aside>
    </>
  );
}