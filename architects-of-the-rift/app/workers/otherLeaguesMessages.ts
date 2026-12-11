// INTERNATIONALS §3.2 — mesajele dintre firul principal și worker-ul celorlalte ligi.
import type { WorkerWrites } from "@/app/draft-engine/workerWrites";

export type OtherLeaguesWorkerRequest =
  | { type: "start"; snapshot: Record<string, string>; userRegion: string; splitIndex: number }
  | { type: "pause" }
  | { type: "resume" }
  | { type: "stop" };

export type OtherLeaguesWorkerResponse =
  | { type: "writes"; writes: WorkerWrites; games: number; doneSeries: number; totalSeries: number }
  | { type: "done" }
  | { type: "error"; message: string };
