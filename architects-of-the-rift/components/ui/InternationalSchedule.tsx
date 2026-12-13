"use client";

// INTERNATIONALS §5.2 — calendarul în modul turneu: același card și aceleași acțiuni ca la split (PLAY cu
// confirmare, SIMULATE, simularea în lot, detaliile pe jocuri), cu taburi pe etape (GROUPS / KNOCKOUT, PLAY-IN /
// BRACKET, SWISS / KNOCKOUT). Seriile vin din `resolveInternational` (pagina le dă în `view`); rezultatele se scriu în
// `rift-series-state`, ca la ligi.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@/components/ui/Button";
import EnterSeriesDialog from "@/components/ui/EnterSeriesDialog";
import { BE_AWARE_THRESHOLD, buildRecommendation, type BeAwareEntry } from "@/components/ui/BeAwareDialog";
import { buildGameDetails, SeriesCard, type GameDetail } from "@/components/ui/SeriesSchedule";
import { teams } from "@/app/data/teams";
import { players } from "@/app/data/players";
import type { Team } from "@/app/types/team";
import type { Role } from "@/app/types/champion";
import {
  formatInternationalLabel,
  GSL_4,
  INTERNATIONAL_FORMATS,
  MSI_BRACKET,
  SINGLE_ELIMINATION_4,
  SINGLE_ELIMINATION_8,
  type InternationalPhase,
} from "@/app/data/internationalFormats";
import { createInitialSeries, readJson, SAVE_KEY, writeJson } from "@/app/draft-engine/draftEngine";
import { simulateAiVsAiSeries } from "@/app/draft-engine/aiSeriesSimulator";
import type { DraftSave } from "@/app/draft-engine/draftTypes";
import { getSpirit } from "@/app/draft-engine/playerSpiritStorage";
import { readGameLog } from "@/app/draft-engine/gameLogStorage";
import { getSeriesMeta, type SeriesResult, type SeriesState } from "@/app/utils/leagueBracket";
import type { InternationalSeries, InternationalState, InternationalView } from "@/app/utils/internationalBracket";
import { readInternationalRecord, resolveStoredInternational } from "@/app/utils/internationalStorage";
import { afterCommit, readStorageItem, runAtomically, safeSetItem } from "@/app/utils/safeStorage";
import { waitForPaint } from "@/app/utils/waitForPaint";

const SERIES_STATE_KEY = "rift-series-state";
const ACTIVE_DRAFT_SERIES_KEY = "rift-active-series-draft";
const ROLES: Role[] = ["top", "jungle", "mid", "adc", "support"];
const teamsBySlug: Record<string, Team> = Object.fromEntries(teams.map((team) => [team.slug, team]));

function readSeriesState(): SeriesState {
  try {
    return JSON.parse(readStorageItem(SERIES_STATE_KEY) ?? "{}") as SeriesState;
  } catch {
    return {};
  }
}

function saveSeriesResult(seriesId: string, result: SeriesResult): boolean {
  if (!safeSetItem(SERIES_STATE_KEY, JSON.stringify({ ...readSeriesState(), [seriesId]: result }))) return false;
  afterCommit(() => window.dispatchEvent(new Event("rift-series-state-updated")));
  return true;
}

/** Câte serii are o etapă (progresul simulării în lot până la sfârșitul ei). */
function phaseSeriesCount(state: InternationalState, phase: InternationalPhase): number {
  if (phase === "groups") return 2 * GSL_4.matches.length;
  if (phase === "play-in") return GSL_4.matches.length;
  if (phase === "bracket") return MSI_BRACKET.matches.length;
  if (phase === "swiss") return 8 + 8 + 8 + 6 + 3;
  return (state.id === "first-stand" ? SINGLE_ELIMINATION_4 : SINGLE_ELIMINATION_8).matches.length;
}

/** Titlul unei runde din calendar: „Opening Matches”, „Upper Round 2 & Lower Round 1”, „Round 3”, „Quarterfinals”. */
function roundTitle(state: InternationalState, phase: InternationalPhase, round: number): string {
  if (phase === "groups" || phase === "play-in") return GSL_4.roundLabels[round - 1] ?? `Round ${round}`;
  if (phase === "bracket") return MSI_BRACKET.roundLabels[round - 4] ?? `Round ${round}`;
  if (phase === "swiss") return `Round ${round}`;
  return state.id === "first-stand" ? SINGLE_ELIMINATION_4.roundLabels[round - 4] ?? "" : SINGLE_ELIMINATION_8.roundLabels[round - 6] ?? "";
}

type Props = {
  state: InternationalState;
  view: InternationalView;
  seriesState: SeriesState;
  controlledTeamSlug: string;
};

export default function InternationalSchedule({ state, view, seriesState, controlledTeamSlug }: Props) {
  const router = useRouter();
  const format = INTERNATIONAL_FORMATS[state.id];
  const tournamentLabel = formatInternationalLabel(state.id, state.year);
  const regionOf = useCallback((slug: string) => state.teams.find((team) => team.slug === slug)?.region.toUpperCase() ?? "", [state.teams]);

  const currentPhase = view.currentPhase ?? format.phases[format.phases.length - 1].key;
  const [selectedTab, setSelectedTab] = useState<InternationalPhase | null>(null);
  const tab = selectedTab ?? currentPhase;
  // La trecerea într-o etapă nouă, calendarul o arată.
  const lastPhase = useRef(currentPhase);
  useEffect(() => {
    if (lastPhase.current === currentPhase) return;
    lastPhase.current = currentPhase;
    setSelectedTab(null);
  }, [currentPhase]);

  const tabSeries = useMemo(() => view.series.filter((series) => series.phase === tab), [tab, view.series]);
  const rounds = useMemo(() => [...new Set(tabSeries.map((series) => series.round))].sort((a, b) => a - b), [tabSeries]);
  /** Seria activă: prima nejucată din program (toate etapele, în ordinea rundelor). */
  const activeSeries = useMemo(() => view.series.find((series) => !seriesState[series.id]) ?? null, [seriesState, view.series]);
  const isUserSeries = useCallback(
    (series: InternationalSeries) => series.leftTeamSlug === controlledTeamSlug || series.rightTeamSlug === controlledTeamSlug,
    [controlledTeamSlug],
  );

  const gameDetails = useMemo<Record<string, GameDetail[]>>(
    () => (Object.keys(seriesState).length === 0 ? {} : buildGameDetails(readGameLog().filter((row) => row.competition.id === state.id))),
    [seriesState, state.id],
  );
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const toggle = (seriesId: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(seriesId)) next.delete(seriesId);
      else next.add(seriesId);
      return next;
    });

  // ─── SIMULATE (o serie) ───
  const [loadingSeriesId, setLoadingSeriesId] = useState<string | null>(null);
  const resolving = useRef(false);
  /** false = nu s-a salvat nimic (memoria plină sau click în plus). */
  const simulate = async (series: InternationalSeries): Promise<boolean> => {
    if (resolving.current || isUserSeries(series)) return false;
    resolving.current = true;
    setLoadingSeriesId(series.id);
    await waitForPaint();
    try {
      if (readSeriesState()[series.id]) return true;
      const save = readJson<DraftSave>(SAVE_KEY);
      // STORAGE_SAFETY §2: jocurile și rezultatul seriei împreună sau deloc.
      let hasResult = false;
      const saved = runAtomically(() => {
        const result = simulateAiVsAiSeries(createInitialSeries(series.id, "__ai__", getSeriesMeta(series)), save).result;
        if (result) hasResult = saveSeriesResult(series.id, result);
      });
      return saved && hasResult;
    } finally {
      resolving.current = false;
      setLoadingSeriesId(null);
    }
  };

  // ─── Simularea în lot: până la primul meci al userului sau la sfârșitul etapei ───
  const [batch, setBatch] = useState<{ done: number; total: number; label: string } | null>(null);
  const batchCancelled = useRef(false);
  useEffect(() => {
    batchCancelled.current = false;
    return () => {
      batchCancelled.current = true;
    };
  }, []);
  const phaseRemaining = phaseSeriesCount(state, currentPhase) - view.series.filter((series) => series.phase === currentPhase && seriesState[series.id]).length;
  const userStillIn = !view.placements.some((placement) => placement.slug === controlledTeamSlug);
  const batchLabel = userStillIn && state.teams.some((team) => team.slug === controlledTeamSlug) ? "SIMULATE TO MY NEXT MATCH" : "SIMULATE REST OF STAGE";
  const canBatch = Boolean(activeSeries && !isUserSeries(activeSeries) && activeSeries.phase === currentPhase && !loadingSeriesId);

  const runBatch = async () => {
    if (batch || resolving.current || !activeSeries) return;
    const phase = activeSeries.phase;
    const label = batchLabel;
    const total = phaseRemaining;
    let done = 0;
    setBatch({ done, total, label });
    try {
      while (!batchCancelled.current) {
        // Seriile rundei următoare apar abia după rezultate: programul se recalculează după fiecare serie.
        const record = readInternationalRecord(state.id, state.year);
        if (!record) break;
        const current = readSeriesState();
        const next = resolveStoredInternational(record, current).series.find((series) => !current[series.id]);
        if (!next || next.phase !== phase || isUserSeries(next)) break;
        if (!(await simulate(next))) break;
        done += 1;
        setBatch({ done, total, label });
      }
    } finally {
      if (!batchCancelled.current) setBatch(null);
    }
  };

  // ─── PLAY ───
  const [pendingPlay, setPendingPlay] = useState<InternationalSeries | null>(null);
  const [beAware, setBeAware] = useState<BeAwareEntry[]>([]);
  const openPlay = (series: InternationalSeries) => {
    const save = readJson<DraftSave>(SAVE_KEY);
    const roster = save?.updatedTeamRosters?.[controlledTeamSlug] ?? (save?.controlledTeamSlug === controlledTeamSlug ? save.roster : undefined);
    const entries: BeAwareEntry[] = [];
    for (const role of ROLES) {
      const playerId = (roster as Partial<Record<Role, string>> | undefined)?.[role];
      if (!playerId) continue;
      const spirit = getSpirit(playerId);
      if (spirit >= BE_AWARE_THRESHOLD) continue;
      entries.push({ playerId, playerName: players.find((player) => player.id === playerId)?.name ?? playerId, spirit, recommendation: buildRecommendation(spirit) });
    }
    setBeAware(entries);
    setPendingPlay(series);
  };
  const cancelPlay = useCallback(() => {
    setPendingPlay(null);
    setBeAware([]);
  }, []);
  const enterSeries = () => {
    const series = pendingPlay;
    cancelPlay();
    if (!series) return;
    writeJson(ACTIVE_DRAFT_SERIES_KEY, createInitialSeries(series.id, controlledTeamSlug, getSeriesMeta(series)));
    router.push(`/gameplay-dashboard/series/${series.id}/draft`);
  };

  // Auto-scroll la seria activă (când se schimbă).
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const scrolled = useRef(false);
  useEffect(() => {
    if (!activeSeries || activeSeries.phase !== tab) return;
    const node = cardRefs.current[activeSeries.id];
    if (!node) return;
    const offset = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--page-header-h")) || 0;
    window.scrollTo({ top: node.getBoundingClientRect().top + window.scrollY - offset - 140, behavior: scrolled.current ? "smooth" : "auto" });
    scrolled.current = true;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSeries?.id, tab]);

  const tabCompleted = tabSeries.filter((series) => seriesState[series.id]).length;

  return (
    <>
      <EnterSeriesDialog
        open={pendingPlay !== null}
        leftTeam={pendingPlay ? teamsBySlug[pendingPlay.leftTeamSlug] ?? null : null}
        rightTeam={pendingPlay ? teamsBySlug[pendingPlay.rightTeamSlug] ?? null : null}
        bestOf={pendingPlay?.bestOf ?? 5}
        phaseLabel={pendingPlay ? `${tournamentLabel} · ${pendingPlay.stageLabel}` : ""}
        beAwareEntries={beAware}
        onEnter={enterSeries}
        onCancel={cancelPlay}
      />

      <div className="flex flex-col gap-[16px]">
        <div
          data-sticky-status
          className="flex flex-col gap-[16px] bg-[var(--bg-main)]"
          style={{ position: "sticky", top: "var(--page-header-h, 0px)", zIndex: 15, paddingBottom: 16, marginBottom: -16 }}
        >
          <div role="tablist" className="flex items-center gap-[8px]">
            {format.phases.map((phase) => {
              const started = view.series.some((series) => series.phase === phase.key);
              const selected = tab === phase.key;
              return (
                <button
                  key={phase.key}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  disabled={!started}
                  onClick={() => setSelectedTab(phase.key)}
                  className="label rounded-[8px] border px-[16px] py-[8px] transition-colors enabled:cursor-pointer disabled:opacity-40"
                  style={{
                    color: selected ? "var(--text-highlight)" : "var(--primary)",
                    borderColor: selected ? "color-mix(in srgb, var(--text-highlight) 55%, transparent)" : "var(--border-default)",
                    background: selected ? "color-mix(in srgb, var(--text-highlight) 6%, var(--bg-surface))" : "transparent",
                  }}
                >
                  {phase.tab}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between rounded-[8px] border border-[var(--border-default)] bg-[var(--bg-surface)] px-[16px] py-[12px]">
            <div className="flex flex-col">
              <p className="label text-[var(--text-primary)]">
                {tournamentLabel} · {format.phases.find((phase) => phase.key === tab)?.tab}
              </p>
              <p className="body-small text-[var(--text-secondary)]">
                {tabCompleted} / {phaseSeriesCount(state, tab)} series completed
              </p>
            </div>
            {batch ? (
              <div className="flex items-center gap-[12px]">
                <span className="label whitespace-nowrap text-[var(--text-secondary)]" aria-live="polite">
                  Simulating {Math.min(batch.done + 1, batch.total)} / {batch.total}…
                </span>
                <Button variant="secondary" loading>
                  {batch.label}
                </Button>
              </div>
            ) : canBatch ? (
              <Button variant="secondary" onClick={runBatch}>
                {batchLabel}
              </Button>
            ) : null}
          </div>
        </div>

        {rounds.map((round) => (
          <div key={round} className="flex flex-col gap-[16px]" data-round-group={roundTitle(state, tab, round)}>
            <p className="label text-[var(--text-secondary)]" style={{ marginTop: 8 }}>
              {roundTitle(state, tab, round)}
            </p>
            {tabSeries
              .filter((series) => series.round === round)
              .map((series) => {
                const left = teamsBySlug[series.leftTeamSlug];
                const right = teamsBySlug[series.rightTeamSlug];
                if (!left || !right) return null;
                const result = seriesState[series.id];
                const isActive = series.id === activeSeries?.id;
                const mine = isUserSeries(series);
                return (
                  <SeriesCard
                    key={series.id}
                    series={series}
                    leftTeam={left}
                    rightTeam={right}
                    result={result}
                    regionLabel={format.name.toUpperCase()}
                    isActive={isActive}
                    canPlay={!result && isActive && mine}
                    canSimulate={!result && isActive && !mine && !batch}
                    isLoading={loadingSeriesId === series.id}
                    onPlay={() => openPlay(series)}
                    onSimulate={() => simulate(series)}
                    cardRef={(node) => {
                      cardRefs.current[series.id] = node;
                    }}
                    userTeamSlug={mine ? controlledTeamSlug : null}
                    games={gameDetails[series.id] ?? []}
                    expanded={expanded.has(series.id)}
                    onToggle={() => toggle(series.id)}
                    teamTags={{ left: regionOf(series.leftTeamSlug), right: regionOf(series.rightTeamSlug) }}
                  />
                );
              })}
          </div>
        ))}
      </div>
    </>
  );
}
