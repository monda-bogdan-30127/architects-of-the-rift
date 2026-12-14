"use client";

import { readStorageItem, runAtomically } from "@/app/utils/safeStorage";

// INTERNATIONALS §5.1–§5.3 — pașii de după finala split-ului, fiecare dintr-un `rift-season-phase` (deci reluați după
// reîncărcare): dialogul de calificare, ecranul „Preparing”, simularea turneului (userul nu joacă) și modul turneu
// (calendarul, coloana din dreapta, eliminarea, rezultatele).

import { useCallback, useEffect, useMemo, useState } from "react";
import DashboardLayout from "@/components/ui/DashboardLayout";
import PageHeader from "@/components/ui/PageHeader";
import FormatDetails from "@/components/ui/FormatDetails";
import InternationalSchedule from "@/components/ui/InternationalSchedule";
import InternationalStandings from "@/components/ui/InternationalStandings";
import PreparingScreen from "@/components/ui/PreparingScreen";
import { EliminatedDialog, InternationalResultsDialog, QualificationDialog } from "@/components/ui/InternationalDialogs";
import {
  describeInternationalFormat,
  formatInternationalLabel,
  INTERNATIONAL_FORMATS,
  summarizeInternationalFormat,
  type InternationalRegion,
} from "@/app/data/internationalFormats";
import type { SeriesState } from "@/app/utils/leagueBracket";
import {
  buildInternationalResult,
  createInternationalRecord,
  describeQualifiedTeam,
  getRegionPlacings,
  getRegionQualification,
  readAllPlacings,
  readInternationalRecord,
  resolveStoredInternational,
  writeInternationalRecord,
  writeSeasonPhase,
  type InternationalPhase,
  type InternationalRecord,
} from "@/app/utils/internationalStorage";
import {
  getOtherLeaguesProgress,
  OTHER_LEAGUES_EVENT,
  startInternationalSimulation,
  startOtherLeagues,
  whenOtherLeaguesDone,
} from "@/app/utils/otherLeaguesController";
import { getInternationalProgress, simulateNextInternationalSeries } from "@/app/draft-engine/internationalSim";
import { readJson, SAVE_KEY } from "@/app/draft-engine/draftEngine";
import type { DraftSave } from "@/app/draft-engine/draftTypes";
import { readSplitFormatMode } from "@/app/draft-engine/storageMigration";
import { getCurrentSplit } from "@/app/utils/splitHistoryStorage";
import { waitForPaint } from "@/app/utils/waitForPaint";

/** STORAGE_SAFETY §1: un pas care nu s-a putut salva (memoria plină) nu trece mai departe. */
const SAVE_FAILED_TEXT = "The game could not be saved: storage is full.";

/** §5.1 pct. 3: ecranul „Preparing” rămâne cel puțin atât, chiar dacă totul era gata. */
const MIN_PREPARING_MS = 1500;

function readSeriesState(): SeriesState {
  try {
    return JSON.parse(readStorageItem("rift-series-state") ?? "{}") as SeriesState;
  } catch {
    return {};
  }
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Pasul rulează o singură dată pe fază (StrictMode montează efectele de două ori în dezvoltare). */
const runningSteps = new Set<string>();
const stepKey = (phase: InternationalPhase) => `${phase.international}-${phase.year}-${phase.step}`;

// ─── Calificarea ─────────────────────────────────────────────────────────────
export function QualificationStep({ phase, userRegion, controlledTeamSlug }: { phase: InternationalPhase; userRegion: string; controlledTeamSlug: string }) {
  const name = INTERNATIONAL_FORMATS[phase.international].name;
  const content = useMemo(() => {
    const region = userRegion.toLowerCase() as InternationalRegion;
    const placings = getRegionPlacings(region, readSeriesState(), readSplitFormatMode(getCurrentSplit())) ?? [];
    const qualified = getRegionQualification(phase.international, phase.year, region, placings);
    const mine = qualified.find((team) => team.slug === controlledTeamSlug);
    return {
      message: mine ? `You qualified for ${name} as ${describeQualifiedTeam(mine)}.` : `You did not qualify for ${name}.`,
      others: qualified.filter((team) => team !== mine).map((team) => ({ slug: team.slug, description: describeQualifiedTeam(team) })),
    };
  }, [controlledTeamSlug, name, phase.international, phase.year, userRegion]);
  return (
    <QualificationDialog
      tournamentName={name}
      message={content.message}
      qualifiedFromLeague={content.others}
      leagueLabel={userRegion.toUpperCase()}
      onContinue={() => writeSeasonPhase({ ...phase, step: "preparing" })}
    />
  );
}

// ─── „Preparing”: celelalte ligi, apoi tragerea la sorți ────────────────────
const DRAW_TEXT = { "first-stand": "Drawing groups…", msi: "Seeding the Play-In…", worlds: "Drawing the Swiss Stage…" } as const;

export function PreparingStep({ phase, userRegion, controlledTeamSlug }: { phase: InternationalPhase; userRegion: string; controlledTeamSlug: string }) {
  const label = formatInternationalLabel(phase.international, phase.year);
  const [status, setStatus] = useState("Simulating other leagues…");
  const [progress, setProgress] = useState<number | null>(null);

  useEffect(() => {
    const showLeagues = () => {
      const current = getOtherLeaguesProgress();
      if (current.task !== "leagues" || current.totalSeries === 0) return;
      setStatus(`Simulating other leagues: ${current.doneSeries} / ${current.totalSeries} series`);
      setProgress(current.doneSeries / current.totalSeries);
    };
    showLeagues();
    window.addEventListener(OTHER_LEAGUES_EVENT, showLeagues);
    return () => window.removeEventListener(OTHER_LEAGUES_EVENT, showLeagues);
  }, []);

  useEffect(() => {
    const key = stepKey(phase);
    if (runningSteps.has(key)) return;
    runningSteps.add(key);
    const started = performance.now();
    void (async () => {
      try {
        const mode = readSplitFormatMode(getCurrentSplit());
        let placings = readAllPlacings(readSeriesState(), userRegion.toLowerCase(), mode);
        // Celelalte ligi (worker-ul din layout, pornit și aici: efectul paginii rulează înaintea celui din layout).
        for (let attempt = 0; !placings && attempt < 3; attempt += 1) {
          startOtherLeagues();
          await whenOtherLeaguesDone();
          placings = readAllPlacings(readSeriesState(), userRegion.toLowerCase(), mode);
        }
        if (!placings) {
          setStatus("The other leagues could not finish. Reload the page to try again.");
          return;
        }
        setStatus(DRAW_TEXT[phase.international]);
        setProgress(null);
        await waitForPaint();
        const record =
          readInternationalRecord(phase.international, phase.year) ?? createInternationalRecord(phase.international, phase.year, placings);
        await sleep(Math.max(0, MIN_PREPARING_MS - (performance.now() - started)));
        const qualified = record.state.teams.some((team) => team.slug === controlledTeamSlug);
        // STORAGE_SAFETY §2: turneul (cu prima tragere la sorți) și pasul următor împreună sau deloc.
        const saved = runAtomically(() => {
          writeInternationalRecord(record);
          resolveStoredInternational(record, readSeriesState());
          writeSeasonPhase({ ...phase, step: qualified ? "playing" : "simulating" });
        });
        if (!saved) setStatus(SAVE_FAILED_TEXT);
      } finally {
        runningSteps.delete(key);
      }
    })();
  }, [controlledTeamSlug, phase, userRegion]);

  return <PreparingScreen title={`Preparing ${label}`} status={status} progress={progress} />;
}

// ─── Simularea turneului (userul nu joacă) ──────────────────────────────────
/**
 * Turneul terminat: rezultatul (cu Finals MVP) se scrie o singură dată în înregistrare. "pending" = turneul nu s-a
 * terminat; "unsaved" = memoria e plină (STORAGE_SAFETY §1).
 */
function storeResult(record: InternationalRecord): "stored" | "pending" | "unsaved" {
  const view = resolveStoredInternational(record, readSeriesState());
  const result = buildInternationalResult(view);
  if (!result) return "pending";
  if (!record.result) {
    if (!writeInternationalRecord({ ...record, result })) return "unsaved";
    record.result = result;
  }
  return "stored";
}

export function SimulatingStep({ phase }: { phase: InternationalPhase }) {
  const label = formatInternationalLabel(phase.international, phase.year);
  const initial = useMemo(() => getInternationalProgress(phase.international, phase.year, typeof window === "undefined" ? {} : readSeriesState()), [phase]);
  const [progress, setProgress] = useState(initial);
  const [saveFailed, setSaveFailed] = useState(false);

  useEffect(() => {
    const show = () => {
      const current = getOtherLeaguesProgress();
      if (current.task === "international") setProgress({ doneSeries: current.doneSeries, totalSeries: current.totalSeries });
    };
    window.addEventListener(OTHER_LEAGUES_EVENT, show);
    return () => window.removeEventListener(OTHER_LEAGUES_EVENT, show);
  }, []);

  useEffect(() => {
    const key = stepKey(phase);
    if (runningSteps.has(key)) return;
    runningSteps.add(key);
    const started = performance.now();
    void (async () => {
      try {
        await startInternationalSimulation(phase.international, phase.year);
        const record = readInternationalRecord(phase.international, phase.year);
        if (!record) return;
        // Dacă worker-ul n-a putut termina: restul pe firul principal, cu o pauză de desen între serii.
        const save = readJson<DraftSave>(SAVE_KEY);
        // STORAGE_SAFETY §2: fiecare serie (jocurile și rezultatul) e un commit; nesalvat → simularea se oprește.
        let finished = false;
        while (!finished) {
          let step: ReturnType<typeof simulateNextInternationalSeries> = null;
          const saved = runAtomically(() => {
            if (resolveStoredInternational(record, readSeriesState()).currentPhase === null) return;
            step = simulateNextInternationalSeries(phase.international, phase.year, save, save?.controlledTeamSlug ?? "");
          });
          if (!saved) {
            setSaveFailed(true);
            return;
          }
          setProgress(getInternationalProgress(phase.international, phase.year, readSeriesState()));
          if (!step) finished = true;
          else await waitForPaint();
        }
        await sleep(Math.max(0, MIN_PREPARING_MS - (performance.now() - started)));
        // Rezultatul turneului (cu Finals MVP) și pasul „results” împreună.
        const saved = runAtomically(() => {
          if (storeResult(record) === "stored") writeSeasonPhase({ ...phase, step: "results" });
        });
        if (!saved) setSaveFailed(true);
      } finally {
        runningSteps.delete(key);
      }
    })();
  }, [phase]);

  return (
    <PreparingScreen
      title={label}
      status={saveFailed ? SAVE_FAILED_TEXT : `Simulating ${label}… ${progress.doneSeries} / ${progress.totalSeries} series`}
      progress={progress.totalSeries ? progress.doneSeries / progress.totalSeries : null}
    />
  );
}

// ─── Modul turneu ────────────────────────────────────────────────────────────
export function TournamentMode({
  phase,
  controlledTeamSlug,
  finishing,
  onFinishSeason,
}: {
  phase: InternationalPhase;
  controlledTeamSlug: string;
  finishing: boolean;
  onFinishSeason: () => void;
}) {
  const label = formatInternationalLabel(phase.international, phase.year);
  const [seriesState, setSeriesState] = useState<SeriesState>({});
  useEffect(() => {
    const sync = () => setSeriesState(readSeriesState());
    sync();
    window.addEventListener("rift-series-state-updated", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("rift-series-state-updated", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  const record = useMemo(
    () => (typeof window === "undefined" ? null : readInternationalRecord(phase.international, phase.year)),
    // Înregistrarea se recitește după fiecare serie (tragerile la sorți noi).
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [phase.international, phase.year, seriesState],
  );
  const view = useMemo(() => (record ? resolveStoredInternational(record, seriesState) : null), [record, seriesState]);
  const regionOf = useCallback((slug: string) => record?.state.teams.find((team) => team.slug === slug)?.region.toUpperCase() ?? "", [record]);

  // Turneul s-a terminat cu userul în el (a jucat finala sau a fost ultimul meci): rezultatele.
  useEffect(() => {
    if (!record || !view || phase.step !== "playing" || view.currentPhase !== null) return;
    // STORAGE_SAFETY §2: rezultatul turneului și pasul „results” împreună sau deloc.
    runAtomically(() => {
      if (storeResult(record) === "stored") writeSeasonPhase({ ...phase, step: "results" });
    });
  }, [phase, record, view]);

  const userPlacement = view?.placements.find((placement) => placement.slug === controlledTeamSlug) ?? null;
  const eliminated = phase.step === "playing" && view !== null && view.currentPhase !== null && userPlacement !== null;
  const result = phase.step === "results" ? record?.result ?? null : null;

  if (!record || !view) return null;
  return (
    <DashboardLayout
      region={record.state.teams[0]?.region ?? "lck"}
      aside={<InternationalStandings state={record.state} view={view} seriesState={seriesState} controlledTeamSlug={controlledTeamSlug} />}
      header={
        <PageHeader
          label={label}
          title="Games Schedule"
          subtitle={
            <div className="flex items-center gap-[12px]">
              <span className="min-w-0 truncate">{summarizeInternationalFormat(phase.international)}</span>
              <FormatDetails lines={describeInternationalFormat(phase.international)} term={phase.international} />
            </div>
          }
        />
      }
    >
      <InternationalSchedule state={record.state} view={view} seriesState={seriesState} controlledTeamSlug={controlledTeamSlug} />
      {eliminated && userPlacement && (
        <EliminatedDialog tournamentLabel={label} placeLabel={userPlacement.label} onContinue={() => writeSeasonPhase({ ...phase, step: "simulating" })} />
      )}
      {result && (
        <InternationalResultsDialog
          tournamentLabel={label}
          championSlug={result.championSlug}
          runnerUpSlug={result.runnerUpSlug}
          regionOf={regionOf}
          finalsMvp={result.finalsMvp}
          userResult={result.placements.find((placement) => placement.slug === controlledTeamSlug)?.label ?? null}
          loading={finishing}
          onContinue={onFinishSeason}
        />
      )}
    </DashboardLayout>
  );
}
