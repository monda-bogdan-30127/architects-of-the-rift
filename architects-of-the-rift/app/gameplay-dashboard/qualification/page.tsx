"use client";

// QUALIFICATION_RACE — pagina „Road to <Turneu>”: câte locuri are fiecare ligă la următoarea internațională, cine s-ar
// califica azi și cât de aproape e fiecare echipă (sezonul regulat: conservator; playoff: exact). Celelalte ligi se
// arată la același progres ca liga userului (§5, fără spoilere). În timpul unei internaționale: participanții (§6).

import { useEffect, useMemo, useState } from "react";
import TeamLogo from "@/components/ui/TeamLogo";
import TeamRosterLink from "@/components/ui/TeamRosterLink";
import InfoTip from "@/components/ui/InfoTip";
import DashboardLayout from "@/components/ui/DashboardLayout";
import PageHeader, { getDashboardLabel } from "@/components/ui/PageHeader";
import useBackRedirect from "@/app/hooks/useBrowserBackRedirect";
import { useIsClient, useStoredJson } from "@/app/hooks/useClientStorage";
import { teams } from "@/app/data/teams";
import { regions } from "@/app/data/regions";
import type { Team } from "@/app/types/team";
import type { LeagueFormat } from "@/app/data/leagueFormats";
import {
  INTERNATIONAL_FORMATS,
  INTERNATIONAL_REGIONS,
  MSI_DIRECT_SECOND_SEEDS,
  formatInternationalLabel,
  type InternationalId,
  type InternationalPhase,
  type InternationalRegion,
} from "@/app/data/internationalFormats";
import { buildStandings, resolveBracket, type SeriesState } from "@/app/utils/leagueBracket";
import { getLeaguePlacings, resolveInternational, type QualifiedTeam } from "@/app/utils/internationalBracket";
import {
  SEASON_PHASE_EVENT,
  describeQualifiedTeam,
  getInternationalAfterSplit,
  getRegionQualifyRule,
  readFirstStandRanking,
  readInternationalRecord,
  readMsiOutcome,
  readSeasonPhase,
} from "@/app/utils/internationalStorage";
import {
  playoffOutlook,
  regularSeasonRace,
  upperBracketSeeds,
  type LeagueProgress,
  type PlayoffOutlook,
  type RegularRaceRow,
} from "@/app/utils/qualificationRace";
import { readSplitFormatMode } from "@/app/draft-engine/storageMigration";
import { getCurrentSplit, getCurrentSplitInfo } from "@/app/utils/splitHistoryStorage";
import { readStorageItem } from "@/app/utils/safeStorage";
import { buildSyncedView } from "@/app/utils/syncedView";
import { OTHER_LEAGUES_EVENT } from "@/app/utils/otherLeaguesController";

type DraftSave = { region?: string; controlledTeamSlug: string };

const teamsBySlug = new Map(teams.map((team) => [team.slug, team]));
const SPLIT_NAMES = { winter: "Winter", spring: "Spring", summer: "Summer" } as const;
const PHASE_NAMES: Record<InternationalPhase, string> = {
  groups: "Group Stage",
  knockout: "Knockout",
  "play-in": "Play-In",
  bracket: "Bracket Stage",
  swiss: "Swiss Stage",
};

function readSeriesState(): SeriesState {
  try {
    return JSON.parse(readStorageItem("rift-series-state") ?? "{}") as SeriesState;
  } catch {
    return {};
  }
}

// ─── Datele paginii ──────────────────────────────────────────────────────────
type LeagueView = {
  region: InternationalRegion;
  isUser: boolean;
  format: LeagueFormat;
  progress: LeagueProgress;
  asOf: string;
  regular: RegularRaceRow[] | null;
  outlook: PlayoffOutlook[] | null;
  /** Locurile ligii (fără câștigătoarea MSI), cu locul în plus de la MSI. */
  slotCount: number;
  extraSlot: boolean;
  /** Cine s-ar califica azi (fără câștigătoarea MSI). */
  qualified: QualifiedTeam[];
  /** true în sezonul regulat: proiecție din clasament. */
  projected: boolean;
};

type RoadData = {
  kind: "road";
  id: InternationalId;
  year: number;
  label: string;
  subtitle: string;
  leagues: LeagueView[];
  msiChampion: string | null;
  msiDirectNote: string | null;
  computeMs: number;
};

type LiveTeam = { slug: string; seedLabel: string; status: string; tone: "good" | "muted" | "neutral" };
type LiveData = { kind: "live"; id: InternationalId; year: number; label: string; byRegion: { region: InternationalRegion; teams: LiveTeam[] }[]; computeMs: number };

function describeAsOf(progress: LeagueProgress, format: LeagueFormat, partialRound: boolean): string {
  if (progress.stage === "done") return "Playoffs complete";
  if (progress.stage === "playoff") return `Playoffs · ${format.bracket.roundLabels[progress.rounds] ?? ""}`;
  if (progress.rounds === 0 && !partialRound) return `Before Round 1 of ${progress.totalRounds}`;
  if (partialRound) return `Round ${progress.rounds + 1} of ${progress.totalRounds} in progress`;
  return `As of Round ${progress.rounds} of ${progress.totalRounds}`;
}

const joinNames = (names: string[]) => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** Subtitlul, generat din formatul turneului (§2). */
function buildSubtitle(id: InternationalId, year: number, msi: ReturnType<typeof readMsiOutcome>): string {
  const format = INTERNATIONAL_FORMATS[id];
  const bySlots = new Map<number, string[]>();
  for (const region of INTERNATIONAL_REGIONS) bySlots.set(format.slots[region], [...(bySlots.get(format.slots[region]) ?? []), region.toUpperCase()]);
  const groups = [...bySlots.entries()].sort((a, b) => b[0] - a[0]);
  const slots =
    groups.length === 1
      ? `the top ${groups[0][0]} teams of every league`
      : groups.map(([count, names], index) => `the top ${count}${index === 0 ? " teams" : ""} of ${joinNames(names)}`).join(" and ");
  const label = formatInternationalLabel(id, year);
  let text = `After the ${SPLIT_NAMES[format.afterSplit]} playoffs, ${slots} qualify for ${label}. Playoff placement decides, not the regular season.`;
  if (id === "worlds" && msi) {
    const champion = teamsBySlug.get(msi.champion.slug)?.name ?? msi.champion.slug;
    const extra = msi.regionRanking.find((region) => region !== msi.champion.region);
    text += ` MSI champion ${champion} is already in (${msi.champion.region.toUpperCase()}'s slots go to the next teams)`;
    text += extra ? `, and ${extra.toUpperCase()} gets an extra slot as the best other region at MSI.` : ".";
  }
  return text;
}

function computeRoad(id: InternationalId, year: number, userRegion: InternationalRegion): RoadData {
  const started = performance.now();
  const seriesState = readSeriesState();
  const msi = id === "worlds" ? readMsiOutcome(year) : null;
  const extraRegion = msi?.regionRanking.find((region) => region !== msi.champion.region) ?? null;

  // ROSTERS_SCOUTING §3: aceeași vedere sincronizată ca în Rosters.
  const { year: currentYear, split: currentSplit } = getCurrentSplitInfo();
  const synced = buildSyncedView(seriesState, userRegion, currentYear, currentSplit, readSplitFormatMode(getCurrentSplit()));

  const leagues = INTERNATIONAL_REGIONS.map((region): LeagueView => {
    const { isUser, format, schedule, seriesState: state, progress } = synced.leagues[region];
    const qualify = getRegionQualifyRule(id, year, region);
    const mode = format.bracket.id === "legacy-single-8" ? "legacy" : "current";
    const order = buildStandings(region, schedule, state, mode).map((row) => row.team.slug);
    const withoutChampion = (list: QualifiedTeam[]) => list.filter((team) => team.via !== "msi-champion");
    const slotCount = INTERNATIONAL_FORMATS[id].slots[region] + (region === extraRegion ? 1 : 0);
    const partialRound =
      progress.stage === "regular" && schedule.some((series) => series.round === progress.rounds + 1 && state[series.id]);
    const base = { region, isUser, format, progress, asOf: describeAsOf(progress, format, partialRound), slotCount, extraSlot: region === extraRegion };

    if (progress.stage === "regular") {
      return { ...base, regular: regularSeasonRace(region, schedule, state, format), outlook: null, qualified: withoutChampion(qualify(order)), projected: true };
    }
    const outlook = playoffOutlook(region, format, order, state, qualify);
    if (progress.stage === "done") {
      const placings = getLeaguePlacings(format.bracket, resolveBracket(region, format, order.slice(0, format.bracket.teams), state), order);
      return { ...base, regular: null, outlook, qualified: placings ? withoutChampion(qualify(placings)) : [], projected: false };
    }
    const sure = outlook
      .filter((entry) => entry.status === "qualified")
      .map((entry) => entry.guaranteedSeed ?? { slug: entry.slug, region, leagueSeed: 99, via: "league" as const })
      .sort((a, b) => a.leagueSeed - b.leagueSeed);
    return { ...base, regular: null, outlook, qualified: withoutChampion(sure), projected: false };
  });

  const firstStand = id === "msi" ? readFirstStandRanking(year) : null;
  const msiDirectNote = firstStand
    ? `${joinNames(firstStand.slice(0, MSI_DIRECT_SECOND_SEEDS).map((region) => region.toUpperCase()))} 2nd seeds go straight to the Bracket Stage (First Stand ranking)`
    : null;
  return {
    kind: "road",
    id,
    year,
    label: formatInternationalLabel(id, year),
    subtitle: buildSubtitle(id, year, msi),
    leagues,
    msiChampion: msi?.champion.slug ?? null,
    msiDirectNote,
    computeMs: performance.now() - started,
  };
}

/** §6: turneul în curs (după tragerea la sorți): participanții, pe regiuni, cu seed-ul și statusul. */
function computeLive(id: InternationalId, year: number): LiveData | null {
  const started = performance.now();
  const record = readInternationalRecord(id, year);
  if (!record) return null;
  const { view } = resolveInternational(record.state, readSeriesState());
  const placements = new Map(view.placements.map((placement) => [placement.slug, placement]));
  const describe = (slug: string): Pick<LiveTeam, "status" | "tone"> => {
    if (view.championSlug === slug && view.currentPhase === null) return { status: "Champion", tone: "good" };
    const placement = placements.get(slug);
    if (placement) return { status: `Eliminated · ${placement.label}`, tone: "muted" };
    return { status: view.currentPhase ? `Alive · ${PHASE_NAMES[view.currentPhase]}` : "Alive", tone: "neutral" };
  };
  const byRegion = INTERNATIONAL_REGIONS.map((region) => ({
    region,
    teams: record.state.teams
      .filter((team) => team.region === region)
      .sort((a, b) => a.leagueSeed - b.leagueSeed)
      .map((team) => ({ slug: team.slug, seedLabel: describeQualifiedTeam(team), ...describe(team.slug) })),
  }));
  return { kind: "live", id, year, label: formatInternationalLabel(id, year), byRegion, computeMs: performance.now() - started };
}

// ─── Pagina ──────────────────────────────────────────────────────────────────
export default function QualificationPage() {
  useBackRedirect("/");
  const isClient = useIsClient();
  const save = useStoredJson<DraftSave>("rift-draft-save");
  const controlledTeam = useMemo(() => (save ? teams.find((team) => team.slug === save.controlledTeamSlug) ?? null : null), [save]);
  const userRegion = ((controlledTeam?.region ?? save?.region ?? "lck").toLowerCase()) as InternationalRegion;

  // Programul se recitește după fiecare serie (a userului sau din worker) și la schimbarea fazei sezonului.
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const bump = () => setVersion((value) => value + 1);
    const events = ["rift-series-state-updated", "storage", OTHER_LEAGUES_EVENT, SEASON_PHASE_EVENT];
    events.forEach((name) => window.addEventListener(name, bump));
    return () => events.forEach((name) => window.removeEventListener(name, bump));
  }, []);

  const data = useMemo((): RoadData | LiveData | null => {
    if (!isClient || !save) return null;
    const phase = readSeasonPhase();
    if (phase !== "split") {
      const live = computeLive(phase.international, phase.year);
      if (live) return live;
      return computeRoad(phase.international, phase.year, userRegion);
    }
    const { id, year } = getInternationalAfterSplit(getCurrentSplitInfo());
    return computeRoad(id, year, userRegion);
    // `version`: recalcul la fiecare eveniment de mai sus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isClient, save, userRegion, version]);

  const [selectedRegion, setSelectedRegion] = useState<InternationalRegion | null>(null);
  const tab = selectedRegion ?? userRegion;

  const title = data ? (data.kind === "live" ? data.label : `Road to ${data.label}`) : "Road to";
  return (
    <DashboardLayout
      region={userRegion}
      header={
        <PageHeader
          label={getDashboardLabel(controlledTeam)}
          title={title}
          subtitle={data?.kind === "road" ? data.subtitle : data?.kind === "live" ? "The tournament is under way: every team, its seed and where it stands." : undefined}
        />
      }
    >
      {data && (
        <div className="flex flex-col" style={{ gap: 24 }} data-qualification-page={data.kind} data-compute-ms={data.computeMs.toFixed(1)}>
          {data.kind === "live" ? (
            <LiveView data={data} controlledTeamSlug={save?.controlledTeamSlug ?? ""} />
          ) : (
            <>
              <SlotsCard data={data} />
              <section className="flex flex-col" style={{ gap: 12 }}>
                <div className="flex gap-[8px]" role="tablist">
                  {data.leagues.map((league) => {
                    const selected = league.region === tab;
                    return (
                      <button
                        key={league.region}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        onClick={() => setSelectedRegion(league.region)}
                        className="label flex cursor-pointer items-center gap-[8px] rounded-[8px] border px-[16px] py-[8px] transition-colors"
                        style={{
                          color: selected ? "var(--text-highlight)" : "var(--primary)",
                          borderColor: selected ? "color-mix(in srgb, var(--text-highlight) 55%, transparent)" : "var(--border-default)",
                          background: selected ? "color-mix(in srgb, var(--text-highlight) 6%, var(--bg-surface))" : "transparent",
                        }}
                      >
                        {league.region.toUpperCase()}
                        {league.isUser && (
                          <span className="body-small text-[var(--text-secondary)]" style={{ fontSize: 11 }}>
                            Your league
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
                {data.leagues
                  .filter((league) => league.region === tab)
                  .map((league) => (
                    <LeagueTable key={league.region} league={league} controlledTeamSlug={save?.controlledTeamSlug ?? ""} />
                  ))}
              </section>
            </>
          )}
        </div>
      )}
    </DashboardLayout>
  );
}

// ─── Cardul de locuri (§3) ───────────────────────────────────────────────────
/** PLAYTEST_2 C5: logo-ul ligii; un wordmark lat (LEC) primește lățime dublă, ca să nu se piardă la 24–28 px. */
function LeagueLogo({ region, size }: { region: string; size: number }) {
  const entry = regions.find((item) => item.id === region);
  if (!entry) return null;
  const width = entry.logoWide ? size * 2 : size;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={entry.logo} alt={region.toUpperCase()} className="shrink-0 object-contain" style={{ width, height: size }} />;
}

function SlotsCard({ data }: { data: RoadData }) {
  const champion = data.msiChampion ? teamsBySlug.get(data.msiChampion) ?? null : null;
  return (
    <section className="rounded-[16px] bg-[var(--bg-surface)]" style={{ padding: 20 }} data-slots-card>
      <div className="flex flex-col" style={{ gap: 12 }}>
        <div className="flex items-center justify-between">
          <h2 className="text-[var(--text-primary)]" style={{ fontSize: 22, lineHeight: "28px", fontWeight: 600 }}>
            Slots
          </h2>
          {/* PLAYTEST_2 C4: nota de proiecție o singură dată, sub titlul coloanei. */}
          <div className="flex flex-col items-end gap-[2px]">
            <span className="uppercase text-[var(--text-secondary)]" style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.08em" }}>
              If the playoffs ended today
            </span>
            {data.leagues.some((league) => league.projected) && (
              <span className="body-small text-[var(--text-secondary)]" style={{ fontSize: 11 }}>
                Projected from current standings
              </span>
            )}
          </div>
        </div>
        {champion && (
          <div className="flex items-center gap-[12px] rounded-[10px] border border-[var(--border-default)] px-[12px] py-[8px]">
            <TeamRosterLink slug={champion.slug} className="flex items-center gap-[12px]">
              <TeamLogo team={champion} size={24} />
              <span className="label text-[var(--text-primary)]">{champion.name}</span>
            </TeamRosterLink>
            <span className="body-small" style={{ color: "var(--success)" }}>
              MSI champion — qualified
            </span>
          </div>
        )}
        {data.leagues.map((league) => (
          <div key={league.region} className="flex items-center gap-[12px]" style={{ minHeight: 36 }}>
            <LeagueLogo region={league.region} size={28} />
            <div className="flex w-[96px] shrink-0 flex-col">
              <span className="label text-[var(--text-primary)]">{league.region.toUpperCase()}</span>
              <span className="body-small text-[var(--text-secondary)]" style={{ fontSize: 11 }}>
                {league.slotCount} {league.slotCount === 1 ? "slot" : "slots"}
                {league.extraSlot && <span style={{ color: "var(--text-highlight)" }}> +1 (MSI)</span>}
              </span>
            </div>
            <div className="flex items-center gap-[8px]">
              {Array.from({ length: league.slotCount }, (_, index) => {
                const team = league.qualified[index] ? teamsBySlug.get(league.qualified[index].slug) ?? null : null;
                return team ? (
                  <TeamRosterLink key={index} slug={team.slug} title={team.name} className="flex h-[32px] w-[32px] items-center justify-center">
                    <TeamLogo team={team} size={28} />
                  </TeamRosterLink>
                ) : (
                  <span
                    key={index}
                    aria-label="Undecided slot"
                    className="h-[28px] w-[28px] rounded-full"
                    style={{ border: "1.5px dashed var(--border-strong)", margin: 2 }}
                  />
                );
              })}
            </div>
            {!league.projected && data.leagues.some((entry) => entry.projected) && (
              <span className="body-small ml-auto" style={{ fontSize: 11, color: "var(--success)" }}>
                Final
              </span>
            )}
          </div>
        ))}
        {data.msiDirectNote && <p className="body-small text-[var(--text-secondary)]">{data.msiDirectNote}</p>}
      </div>
    </section>
  );
}

// ─── Tabelul ligii (§4) ──────────────────────────────────────────────────────
const STATUS_COLORS = { good: "var(--success)", accent: "var(--text-highlight)", neutral: "var(--text-secondary)", muted: "var(--text-muted)" } as const;

function LeagueTable({ league, controlledTeamSlug }: { league: LeagueView; controlledTeamSlug: string }) {
  return (
    <section className="rounded-[16px] bg-[var(--bg-surface)]" style={{ padding: 20 }} data-league-table={league.region}>
      <p className="label mb-[12px] text-[var(--text-secondary)]" data-as-of>
        {league.asOf}
      </p>
      {league.regular ? <RegularTable league={league} rows={league.regular} controlledTeamSlug={controlledTeamSlug} /> : null}
      {league.outlook ? <PlayoffTable league={league} rows={league.outlook} controlledTeamSlug={controlledTeamSlug} /> : null}
    </section>
  );
}

function Row({ team, isUser, dim, children }: { team: Team | undefined; isUser: boolean; dim?: boolean; children: React.ReactNode }) {
  return (
    <div
      className="flex items-center gap-[12px] rounded-[8px] px-[8px] py-[6px]"
      style={{ background: isUser ? "color-mix(in srgb, var(--text-highlight) 8%, transparent)" : "transparent", opacity: dim ? 0.45 : 1 }}
      data-team-row={team?.slug}
    >
      {children}
    </div>
  );
}

function TeamCell({ team }: { team: Team | undefined }) {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-[8px]">
      {team ? (
        <TeamRosterLink slug={team.slug} title={`Open ${team.name} roster`} className="flex min-w-0 items-center gap-[8px]">
          <TeamLogo team={team} size={24} />
          <span className="label truncate text-[var(--text-primary)]">{team.name}</span>
        </TeamRosterLink>
      ) : (
        <span className="label truncate text-[var(--text-primary)]">—</span>
      )}
    </div>
  );
}

function Divider({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-[8px] py-[4px]" aria-label={`${label} line`}>
      <span className="h-px flex-1" style={{ background: "var(--border-strong)" }} />
      <span className="uppercase text-[var(--text-secondary)]" style={{ fontSize: 10, fontWeight: 700, letterSpacing: "0.08em" }}>
        {label}
      </span>
      <span className="h-px flex-1" style={{ background: "var(--border-strong)" }} />
    </div>
  );
}

const REGULAR_STATUS = {
  clinched: { text: "Playoffs clinched", color: STATUS_COLORS.good },
  eliminated: { text: "Eliminated", color: STATUS_COLORS.muted },
  race: { text: "In the race", color: STATUS_COLORS.neutral },
} as const;

function RegularTable({ league, rows, controlledTeamSlug }: { league: LeagueView; rows: RegularRaceRow[]; controlledTeamSlug: string }) {
  const playoffTeams = league.format.bracket.teams;
  const upper = upperBracketSeeds(league.format.bracket);
  return (
    <div className="flex flex-col gap-[2px]">
      <div className="flex items-center gap-[12px] px-[8px] pb-[6px] text-[var(--text-secondary)]" style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.06em" }}>
        <span className="w-[20px]">#</span>
        <span className="flex-1">TEAM</span>
        <span className="w-[48px] text-right">W–L</span>
        <span className="w-[48px] text-right">GAMES</span>
        <span className="flex w-[140px] items-center justify-end gap-[4px]">
          STATUS <InfoTip term="qualification-status" size={11} />
        </span>
      </div>
      {rows.map((row, index) => {
        const team = teamsBySlug.get(row.slug);
        const status = REGULAR_STATUS[row.status];
        const diff = row.gameWins - row.gameLosses;
        return (
          <div key={row.slug} className="flex flex-col gap-[2px]">
            {index === upper && upper < playoffTeams && <Divider label="Upper bracket" />}
            {index === playoffTeams && <Divider label="Playoffs" />}
            <Row team={team} isUser={row.slug === controlledTeamSlug} dim={row.status === "eliminated"}>
              <span className="label w-[20px] text-[var(--text-secondary)]">{row.rank}</span>
              <TeamCell team={team} />
              <span className="label w-[48px] text-right text-[var(--text-primary)]">
                {row.wins}–{row.losses}
              </span>
              <span className="label w-[48px] text-right text-[var(--text-secondary)]">{diff > 0 ? `+${diff}` : diff}</span>
              <span className="label w-[140px] text-right" style={{ color: status.color }} data-status={row.status}>
                {status.text}
              </span>
            </Row>
          </div>
        );
      })}
    </div>
  );
}

function playoffStatusLines(entry: PlayoffOutlook): { text: string; color: string }[] {
  if (entry.status === "qualified") {
    return [{ text: entry.guaranteedSeed ? `Qualified · ${describeQualifiedTeam(entry.guaranteedSeed)}` : "Qualified", color: STATUS_COLORS.good }];
  }
  if (entry.status === "out") return [{ text: "Out", color: STATUS_COLORS.muted }];
  const lines: { text: string; color: string }[] = [];
  if (entry.winAndIn) lines.push({ text: `Qualifies with a win in the ${entry.nextMatchLabel}`, color: STATUS_COLORS.accent });
  if (entry.oneLossFromOut) lines.push({ text: `Eliminated with a loss in the ${entry.nextMatchLabel}`, color: STATUS_COLORS.neutral });
  return lines.length ? lines : [{ text: "In the race", color: STATUS_COLORS.neutral }];
}

function PlayoffTable({ rows, controlledTeamSlug }: { league: LeagueView; rows: PlayoffOutlook[]; controlledTeamSlug: string }) {
  const inPlayoff = rows.filter((entry) => entry.inPlayoff);
  const missed = rows.filter((entry) => !entry.inPlayoff);
  return (
    <div className="flex flex-col gap-[2px]">
      <div className="flex items-center gap-[12px] px-[8px] pb-[6px] text-[var(--text-secondary)]" style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.06em" }}>
        <span className="w-[20px]">SEED</span>
        <span className="flex-1 pl-[8px]">TEAM</span>
        <span className="w-[150px]">BRACKET</span>
        <span className="flex w-[230px] items-center justify-end gap-[4px]">
          STATUS <InfoTip term="qualification-status" size={11} />
        </span>
      </div>
      {inPlayoff.map((entry) => {
        const team = teamsBySlug.get(entry.slug);
        return (
          <Row key={entry.slug} team={team} isUser={entry.slug === controlledTeamSlug} dim={entry.status === "out"}>
            <span className="label w-[20px] text-[var(--text-secondary)]">{entry.seed}</span>
            <TeamCell team={team} />
            <span className="body-small w-[150px] text-[var(--text-secondary)]">{entry.position}</span>
            <span className="flex w-[230px] flex-col items-end text-right" data-status={entry.status}>
              {playoffStatusLines(entry).map((line) => (
                <span key={line.text} className="label" style={{ color: line.color, lineHeight: "16px" }}>
                  {line.text}
                </span>
              ))}
            </span>
          </Row>
        );
      })}
      {missed.length > 0 && <Divider label="Missed playoffs" />}
      {missed.map((entry) => {
        const team = teamsBySlug.get(entry.slug);
        return (
          <Row key={entry.slug} team={team} isUser={entry.slug === controlledTeamSlug} dim>
            <span className="label w-[20px] text-[var(--text-secondary)]">{entry.seed}</span>
            <TeamCell team={team} />
            <span className="body-small w-[150px] text-[var(--text-secondary)]" />
            <span className="label w-[230px] text-right" style={{ color: STATUS_COLORS.muted }} data-status="missed">
              Missed playoffs
            </span>
          </Row>
        );
      })}
    </div>
  );
}

// ─── În timpul unei internaționale (§6) ──────────────────────────────────────
function LiveView({ data, controlledTeamSlug }: { data: LiveData; controlledTeamSlug: string }) {
  const tones = { good: STATUS_COLORS.good, muted: STATUS_COLORS.muted, neutral: STATUS_COLORS.neutral };
  return (
    <div className="flex flex-col" style={{ gap: 16 }}>
      {data.byRegion.map(({ region, teams: regionTeams }) => (
        <section key={region} className="rounded-[16px] bg-[var(--bg-surface)]" style={{ padding: 20 }} data-live-region={region}>
          <div className="mb-[12px] flex items-center gap-[10px]">
            <LeagueLogo region={region} size={24} />
            <h2 className="text-[var(--text-primary)]" style={{ fontSize: 18, lineHeight: "24px", fontWeight: 600 }}>
              {region.toUpperCase()}
            </h2>
          </div>
          <div className="flex flex-col gap-[2px]">
            {regionTeams.map((entry) => {
              const team = teamsBySlug.get(entry.slug);
              return (
                <Row key={entry.slug} team={team} isUser={entry.slug === controlledTeamSlug} dim={entry.tone === "muted"}>
                  <TeamCell team={team} />
                  <span className="body-small w-[220px] text-[var(--text-secondary)]">{entry.seedLabel}</span>
                  <span className="label w-[220px] text-right" style={{ color: tones[entry.tone] }}>
                    {entry.status}
                  </span>
                </Row>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
