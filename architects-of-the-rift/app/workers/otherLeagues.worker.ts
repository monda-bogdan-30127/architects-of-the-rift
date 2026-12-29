// INTERNATIONALS §3.2 — worker-ul celorlalte ligi. Primește copia cheilor de care are nevoie simularea, simulează
// coada serie cu serie și trimite scrierile (pe entitate, lista albă din workerWrites.ts) la fiecare câteva serii.
// Firul principal le aplică (app/utils/otherLeaguesController.ts). Între serii cedează, ca să primească pause/stop.

import { loadWorkerSnapshot, workerStore } from "./workerStorage";
import { WorkerWriteTracker } from "@/app/draft-engine/workerWrites";
import { catchUpOtherLeagueAwards, simulateNextOtherLeagueSeries } from "@/app/draft-engine/otherLeaguesSim";
import { getInternationalProgress, simulateNextInternationalSeries } from "@/app/draft-engine/internationalSim";
import { planOtherLeagues } from "@/app/utils/otherLeagues";
import { invalidateStorageCache } from "@/app/utils/storageCache";
import { registerCustomTeam } from "@/app/data/teamRegistry";
import { registerCustomPlayers } from "@/app/data/playerRegistry";
import { buildCareerCustomPlayers, customPlayersOfSave } from "@/app/utils/customPlayers";
import type { DraftSave } from "@/app/draft-engine/draftTypes";
import type { BackgroundTask, OtherLeaguesWorkerRequest, OtherLeaguesWorkerResponse } from "./otherLeaguesMessages";

const SERIES_PER_POST = 5;

let paused = false;
/** Cât e în pauză (userul e în draft): promisiunea se rezolvă la resume / stop, fără să consume CPU. */
let resumeWaiters: (() => void)[] = [];
let generation = 0;

function wake() {
  const waiters = resumeWaiters;
  resumeWaiters = [];
  waiters.forEach((resolve) => resolve());
}

const post = (message: OtherLeaguesWorkerResponse) => (self as unknown as Worker).postMessage(message);
const yieldToMessages = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function progress(task: BackgroundTask) {
  const seriesState = JSON.parse(workerStore.get("rift-series-state") ?? "{}");
  if (task.kind === "international") return getInternationalProgress(task.id, task.year, seriesState);
  const plan = planOtherLeagues(task.userRegion, seriesState);
  return { doneSeries: plan.doneSeries, totalSeries: plan.totalSeries };
}

/** Un pas: următoarea serie a sarcinii (null = gata). La ligi, `milestone` = o ligă și-a terminat o etapă. */
function step(task: BackgroundTask, save: DraftSave | null): { games: number; milestone: boolean } | null {
  if (task.kind === "leagues") return simulateNextOtherLeagueSeries(task.userRegion, save);
  const next = simulateNextInternationalSeries(task.id, task.year, save, task.userTeamSlug);
  return next ? { games: next.games, milestone: false } : null;
}

async function run(snapshot: Record<string, string>, task: BackgroundTask, splitIndex: number) {
  const runId = ++generation;
  loadWorkerSnapshot(snapshot);
  invalidateStorageCache();
  const save = JSON.parse(snapshot["rift-draft-save"] ?? "null") as DraftSave | null;
  // GAME_SETUP §6.2: worker-ul n-are localStorage: echipa creată vine din salvarea din snapshot.
  registerCustomTeam(save?.customTeam ?? null);
  // LEAGUE_EDITOR §C.3: și jucătorii creați (fără poze: worker-ul nu le afișează).
  registerCustomPlayers(buildCareerCustomPlayers(customPlayersOfSave(save)));
  const tracker = new WorkerWriteTracker(workerStore, splitIndex);
  let sincePost = 0;
  let games = 0;
  try {
    if (task.kind === "leagues") catchUpOtherLeagueAwards(task.userRegion, save);
    for (;;) {
      while (paused && runId === generation) await new Promise<void>((resolve) => resumeWaiters.push(resolve));
      if (runId !== generation) return;
      const done = step(task, save);
      if (done) {
        sincePost += 1;
        games += done.games;
      }
      // La turneu, fiecare serie se trimite imediat (progresul pe meciuri de pe ecranul „Preparing”).
      if (!done || done.milestone || task.kind === "international" || sincePost >= SERIES_PER_POST) {
        post({ type: "writes", writes: tracker.collect(), games, ...progress(task) });
        sincePost = 0;
        games = 0;
      }
      if (!done) {
        post({ type: "done" });
        return;
      }
      await yieldToMessages();
    }
  } catch (error) {
    post({ type: "error", message: error instanceof Error ? error.stack ?? error.message : String(error) });
  }
}

self.onmessage = (event: MessageEvent<OtherLeaguesWorkerRequest>) => {
  const message = event.data;
  if (message.type === "start") {
    paused = false;
    wake();
    void run(message.snapshot, message.task, message.splitIndex);
  } else if (message.type === "pause") {
    paused = true;
  } else if (message.type === "resume") {
    paused = false;
    wake();
  } else if (message.type === "stop") {
    generation += 1;
    paused = false;
    wake();
  }
};
