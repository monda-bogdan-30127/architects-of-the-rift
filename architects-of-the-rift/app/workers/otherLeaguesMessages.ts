// INTERNATIONALS §3.2 / §5 — mesajele dintre firul principal și worker-ul de simulare în fundal: celelalte ligi (în
// timpul split-ului) sau un turneu internațional în care userul nu joacă.
import type { WorkerWrites } from "@/app/draft-engine/workerWrites";
import type { InternationalId } from "@/app/data/internationalFormats";

export type BackgroundTask =
  | { kind: "leagues"; userRegion: string }
  | { kind: "international"; id: InternationalId; year: number; userTeamSlug: string };

export type OtherLeaguesWorkerRequest =
  | { type: "start"; snapshot: Record<string, string>; task: BackgroundTask; splitIndex: number }
  | { type: "pause" }
  | { type: "resume" }
  | { type: "stop" };

export type OtherLeaguesWorkerResponse =
  | { type: "writes"; writes: WorkerWrites; games: number; doneSeries: number; totalSeries: number }
  | { type: "done" }
  | { type: "error"; message: string };
