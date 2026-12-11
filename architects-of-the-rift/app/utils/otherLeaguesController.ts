// INTERNATIONALS §3.2 — pe firul principal: pornește worker-ul celorlalte ligi cu o copie a cheilor de care are
// nevoie, aplică scrierile lui în ordinea în care vin (applyWorkerWrites, cu verificarea ligii) și ține progresul.
// Montat din app/gameplay-dashboard/layout.tsx, deci rulează și cât userul e în draft. La reîncărcare pornește din nou,
// cu o copie nouă, de unde a rămas (seriile terminate sunt deja în `rift-series-state`).

import { readJson, SAVE_KEY } from "@/app/draft-engine/draftEngine";
import type { DraftSave } from "@/app/draft-engine/draftTypes";
import { teams } from "@/app/data/teams";
import { applyWorkerWrites, buildLeagueOwnership, SERIES_STATE_KEY, WORKER_SNAPSHOT_KEYS } from "@/app/draft-engine/workerWrites";
import type { OtherLeaguesWorkerRequest, OtherLeaguesWorkerResponse } from "@/app/workers/otherLeaguesMessages";
import { planOtherLeagues } from "./otherLeagues";
import { getCurrentSplit } from "./splitHistoryStorage";

export type OtherLeaguesProgress = {
  status: "idle" | "running" | "done" | "error";
  doneSeries: number;
  totalSeries: number;
  /** Jocurile simulate de la pornirea worker-ului (în sesiunea asta). */
  gamesThisSession: number;
};

export const OTHER_LEAGUES_EVENT = "rift-other-leagues-progress";

let worker: Worker | null = null;
let progress: OtherLeaguesProgress = { status: "idle", doneSeries: 0, totalSeries: 0, gamesThisSession: 0 };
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
  const team = teams.find((entry) => entry.slug === save.controlledTeamSlug);
  return (team?.region ?? save.region ?? "").toLowerCase();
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
    setProgress({ status: "done", doneSeries: plan.doneSeries, totalSeries: plan.totalSeries, gamesThisSession: 0 });
    return;
  }

  const splitIndex = getCurrentSplit();
  const ownership = buildLeagueOwnership(save);
  const snapshot: Record<string, string> = {};
  for (const key of WORKER_SNAPSHOT_KEYS) {
    const value = window.localStorage.getItem(key);
    if (value !== null) snapshot[key] = value;
  }

  worker = new Worker(new URL("../workers/otherLeagues.worker.ts", import.meta.url), { type: "module" });
  setProgress({ status: "running", doneSeries: plan.doneSeries, totalSeries: plan.totalSeries, gamesThisSession: 0 });
  worker.onmessage = (event: MessageEvent<OtherLeaguesWorkerResponse>) => {
    const message = event.data;
    if (message.type === "writes") {
      // Scrieri din alt split (split-ul s-a schimbat între timp): se aruncă.
      if (message.writes.splitIndex !== getCurrentSplit()) return;
      applyWorkerWrites(message.writes, userRegion, ownership);
      setProgress({
        status: "running",
        doneSeries: message.doneSeries,
        totalSeries: message.totalSeries,
        gamesThisSession: progress.gamesThisSession + message.games,
      });
    } else if (message.type === "done") {
      setProgress({ ...progress, status: "done" });
      stopOtherLeagues();
    } else {
      console.error(`[other leagues] the worker failed:\n${message.message}`);
      setProgress({ ...progress, status: "error" });
      stopOtherLeagues();
    }
  };
  worker.onerror = (event) => {
    console.error("[other leagues] the worker failed", event.message);
    setProgress({ ...progress, status: "error" });
    stopOtherLeagues();
  };
  worker.postMessage({ type: "start", snapshot, userRegion, splitIndex } satisfies OtherLeaguesWorkerRequest);
  if (pausedWanted) worker.postMessage({ type: "pause" } satisfies OtherLeaguesWorkerRequest);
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
