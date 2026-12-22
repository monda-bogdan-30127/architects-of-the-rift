import { readStorageItem } from "@/app/utils/safeStorage";
// INTERNATIONALS §3.2 — pe firul principal: pornește worker-ul celorlalte ligi cu o copie a cheilor de care are
// nevoie, aplică scrierile lui în ordinea în care vin (applyWorkerWrites, cu verificarea ligii) și ține progresul.
// Montat din app/gameplay-dashboard/layout.tsx, deci rulează și cât userul e în draft. La reîncărcare pornește din nou,
// cu o copie nouă, de unde a rămas (seriile terminate sunt deja în `rift-series-state`).

import { readJson, SAVE_KEY } from "@/app/draft-engine/draftEngine";
import type { DraftSave } from "@/app/draft-engine/draftTypes";
import { getTeams } from "@/app/data/teamRegistry";
import { applyWorkerWrites, buildLeagueOwnership, SERIES_STATE_KEY, WORKER_SNAPSHOT_KEYS, type WorkerScope } from "@/app/draft-engine/workerWrites";
import type { BackgroundTask, OtherLeaguesWorkerRequest, OtherLeaguesWorkerResponse } from "@/app/workers/otherLeaguesMessages";
import type { InternationalId } from "@/app/data/internationalFormats";
import { getInternationalProgress } from "@/app/draft-engine/internationalSim";
import { planOtherLeagues } from "./otherLeagues";
import { getCurrentSplit } from "./splitHistoryStorage";
import { SCHEDULE_SHUFFLE_KEY_PREFIX } from "./scheduleShuffle";
import { internationalKey } from "./internationalStorage";

export type OtherLeaguesProgress = {
  /** INTERNATIONALS §5: aceeași mecanică simulează și un turneu în care userul nu joacă. */
  task: "leagues" | "international";
  status: "idle" | "running" | "done" | "error";
  doneSeries: number;
  totalSeries: number;
  /** Jocurile simulate de la pornirea worker-ului (în sesiunea asta). */
  gamesThisSession: number;
};

export const OTHER_LEAGUES_EVENT = "rift-other-leagues-progress";

let worker: Worker | null = null;
let progress: OtherLeaguesProgress = { task: "leagues", status: "idle", doneSeries: 0, totalSeries: 0, gamesThisSession: 0 };
let waiters: (() => void)[] = [];
/** Userul e în draft: worker-ul stă în pauză (și dacă pornește abia după). */
let pausedWanted = false;

function setProgress(next: OtherLeaguesProgress) {
  progress = next;
  if (next.status !== "running") {
    const pending = waiters;
    waiters = [];
    pending.forEach((resolve) => resolve());
  }
  window.dispatchEvent(new Event(OTHER_LEAGUES_EVENT));
}

export function getOtherLeaguesProgress(): OtherLeaguesProgress {
  return progress;
}

/** Se rezolvă când celelalte ligi au terminat split-ul (sau worker-ul a dat eroare / nu rulează). */
export function whenOtherLeaguesDone(): Promise<void> {
  if (progress.status !== "running") return Promise.resolve();
  return new Promise((resolve) => waiters.push(resolve));
}

function userRegionOf(save: DraftSave): string {
  const team = getTeams().find((entry) => entry.slug === save.controlledTeamSlug);
  return (team?.region ?? save.region ?? "").toLowerCase();
}

function snapshotKeys(extra: string[] = []): Record<string, string> {
  const snapshot: Record<string, string> = {};
  // PLAYTEST_2 A5: marcajele split-ului curent, ca worker-ul să construiască același program (amestecat sau nu).
  const split = getCurrentSplit();
  const splitMarkers = [`${SCHEDULE_SHUFFLE_KEY_PREFIX}${split}`, `rift-split-format-${split}`];
  for (const key of [...WORKER_SNAPSHOT_KEYS, ...splitMarkers, ...extra]) {
    const value = readStorageItem(key);
    if (value !== null) snapshot[key] = value;
  }
  return snapshot;
}

function launch(task: BackgroundTask, scope: WorkerScope, save: DraftSave, snapshot: Record<string, string>, initial: { doneSeries: number; totalSeries: number }) {
  const splitIndex = getCurrentSplit();
  const ownership = buildLeagueOwnership(save);
  worker = new Worker(new URL("../workers/otherLeagues.worker.ts", import.meta.url), { type: "module" });
  setProgress({ task: task.kind, status: "running", ...initial, gamesThisSession: 0 });
  worker.onmessage = (event: MessageEvent<OtherLeaguesWorkerResponse>) => {
    const message = event.data;
    if (message.type === "writes") {
      // Scrieri din alt split (split-ul s-a schimbat între timp): se aruncă.
      if (message.writes.splitIndex !== getCurrentSplit()) return;
      // STORAGE_SAFETY §2: lotul nu s-a salvat (memoria plină). Worker-ul a mers deja mai departe cu el, deci se
      // oprește: la următoarea pornire reia din ce e salvat.
      if (applyWorkerWrites(message.writes, scope, ownership) === null) {
        console.warn("[background simulation] stopped: the results could not be saved (storage is full)");
        setProgress({ ...progress, status: "error" });
        stopOtherLeagues();
        return;
      }
      setProgress({
        task: task.kind,
        status: "running",
        doneSeries: message.doneSeries,
        totalSeries: message.totalSeries,
        gamesThisSession: progress.gamesThisSession + message.games,
      });
      // Programul și clasamentele se recitesc (ca după un SIMULATE).
      if (task.kind === "international") window.dispatchEvent(new Event("rift-series-state-updated"));
    } else if (message.type === "done") {
      setProgress({ ...progress, status: "done" });
      stopOtherLeagues();
    } else {
      console.error(`[background simulation] the worker failed:\n${message.message}`);
      setProgress({ ...progress, status: "error" });
      stopOtherLeagues();
    }
  };
  worker.onerror = (event) => {
    console.error("[background simulation] the worker failed", event.message);
    setProgress({ ...progress, status: "error" });
    stopOtherLeagues();
  };
  worker.postMessage({ type: "start", snapshot, task, splitIndex } satisfies OtherLeaguesWorkerRequest);
  if (pausedWanted) worker.postMessage({ type: "pause" } satisfies OtherLeaguesWorkerRequest);
}

/** Pornește worker-ul dacă celelalte ligi mai au serii în split-ul curent (idempotent). */
export function startOtherLeagues() {
  if (typeof window === "undefined" || worker) return;
  const save = readJson<DraftSave>(SAVE_KEY);
  if (!save) return;
  const userRegion = userRegionOf(save);
  if (!userRegion) return;
  const plan = planOtherLeagues(userRegion, readJson(SERIES_STATE_KEY) ?? {});
  if (!plan.next) {
    setProgress({ task: "leagues", status: "done", doneSeries: plan.doneSeries, totalSeries: plan.totalSeries, gamesThisSession: 0 });
    return;
  }
  launch({ kind: "leagues", userRegion }, { kind: "leagues", userRegion }, save, snapshotKeys(), plan);
}

/**
 * INTERNATIONALS §5.1 pct. 4: simulează restul turneului în worker (userul nu s-a calificat sau a fost eliminat).
 * Idempotent; se rezolvă când turneul s-a terminat (sau worker-ul a dat eroare).
 */
export function startInternationalSimulation(id: InternationalId, year: number): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (worker && progress.task === "international") return whenOtherLeaguesDone();
  // Celelalte ligi au terminat deja (ecranul „Preparing” le așteaptă); un worker rămas se oprește.
  stopOtherLeagues();
  const save = readJson<DraftSave>(SAVE_KEY);
  if (!save) return Promise.resolve();
  const initial = getInternationalProgress(id, year, readJson(SERIES_STATE_KEY) ?? {});
  const userTeamSlug = save.controlledTeamSlug;
  launch(
    { kind: "international", id, year, userTeamSlug },
    { kind: "international", competitionId: id, seriesPrefix: `${id}-${year}-`, userTeamSlug },
    save,
    snapshotKeys([internationalKey(id, year)]),
    initial,
  );
  return whenOtherLeaguesDone();
}

export function stopOtherLeagues() {
  if (!worker) return;
  worker.terminate();
  worker = null;
  if (progress.status === "running") setProgress({ ...progress, status: "idle" });
}

export function pauseOtherLeagues(paused: boolean) {
  pausedWanted = paused;
  worker?.postMessage({ type: paused ? "pause" : "resume" } satisfies OtherLeaguesWorkerRequest);
}
