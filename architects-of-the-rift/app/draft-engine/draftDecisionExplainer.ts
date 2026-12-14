import { championsById } from "@/app/data/champions";
import { players } from "@/app/data/players";
import { getChampionGrade } from "@/app/utils/championMasteryUtils";
import type { DraftCandidateBreakdown } from "./draftTypes";

function championName(championId: string) {
  return championsById[championId]?.name ?? championId;
}

/** „Combo botlane: Xayah → Rakan (mastery A)” (DRAFT_REWORK §5.2). */
export function describeMustWithLock(
  lock: NonNullable<DraftCandidateBreakdown["mustWithLock"]>,
  isBotPair: boolean,
): string {
  const label = isBotPair ? "Combo botlane" : "Combo mustWith";
  const mastery = lock.grade ? ` (mastery ${lock.grade})` : "";
  return `${label}: ${championName(lock.anchorId)} → ${championName(lock.partnerId)}${mastery}`;
}

/** „Braum would move Poppy to top (Zeus: F): rejected” (DRAFT_THINKING §1.4). */
export function describeReassignment(
  candidateId: string,
  entry: { championId: string; toRole: string; playerId: string | null; grade: string | null },
  rejected: boolean,
): string {
  const who = entry.playerId ? ` (${entry.playerId}: ${entry.grade ?? "?"})` : "";
  return `${championName(candidateId)} would move ${championName(entry.championId)} to ${entry.toRole}${who}${rejected ? ": rejected" : ""}`;
}

/** „Plan: dive, built around Vi (B1)” (DRAFT_THINKING §4). */
export function describePlanAnchor(planType: string, anchorId: string, side: "blue" | "red", lockedAtPick?: number): string {
  const locked = lockedAtPick ? ", locked" : "";
  return `Plan: ${planType}, built around ${championName(anchorId)} (${side === "blue" ? "B1" : "R1"}${locked})`;
}

/** DRAFT_THINKING §7.4: „Ban Olaf: G2 is 6–1 with it this season”. */
export function describeSeasonBan(teamName: string, championId: string, wins: number, games: number): string {
  return `Ban ${championName(championId)}: ${teamName} is ${wins}–${games - wins} with it this season`;
}

/** „Leaving Olaf open: we have Poppy (A) as an answer”. */
export function describeSeasonPlan(championId: string, counterId: string, grade: string | undefined): string {
  return `Leaving ${championName(championId)} open: we have ${championName(counterId)}${grade ? ` (${grade})` : ""} as an answer`;
}

/** „Counter to their Olaf (6–1 this season)”. */
export function describeSeasonCounter(championId: string, wins: number, games: number): string {
  return `Counter to their ${championName(championId)} (${wins}–${games - wins} this season)`;
}

/** „Zeus doesn't play Poppy (F): excluded” (§1.5). */
export function describeMasteryBlock(playerId: string, championId: string, grade: string): string {
  return grade === "F"
    ? `${playerId} doesn't play ${championName(championId)} (F): excluded`
    : `${playerId} has ${championName(championId)} at grade ${grade}: penalized`;
}

/** „Pool emptied by bans / fearless: Zeus on Poppy, outside their pool, the only option” (§1.5). */
export function describeForcedOffPool(playerId: string | null, championId: string): string {
  return `Pool emptied by bans / fearless: ${playerId ?? "the player"} on ${championName(championId)}, outside their pool, the only option`;
}

/** „Anti-synergy with Pyke (Pyke roams, Kog'Maw is left alone in lane)”, din `note`. */
export function describeBadSynergy(entry: { partnerId: string; note: string }): string {
  return `Anti-synergy with ${championName(entry.partnerId)} (${entry.note})`;
}

/** Etichetele pilonilor din raport (FEEDBACK_FIXES §5.1), în ordinea din UI. */
export const PILLAR_LABELS: { key: "composition" | "lanes" | "players" | "preparation"; label: string }[] = [
  { key: "composition", label: "Composition" },
  { key: "lanes", label: "Lanes" },
  { key: "players", label: "Players" },
  { key: "preparation", label: "Preparation" },
];

/**
 * RESULTS_DIALOG_TABS §3.2 — „Draft score: 6.8 vs 7.2 (theirs +0.4)”: scorul brut de draft al ambelor echipe
 * (altă mărime decât „Draft impact” din Why it ended, care e contribuția ponderată la rezultat).
 */
export function describeDraftScore(ours: number, theirs: number): string {
  const gap = Math.round((ours - theirs) * 10) / 10;
  const owner = gap > 0 ? ` (yours +${gap.toFixed(1)})` : gap < 0 ? ` (theirs +${Math.abs(gap).toFixed(1)})` : " (even)";
  return `Draft score: ${ours.toFixed(1)} vs ${theirs.toFixed(1)}${owner}`;
}
export const DRAFT_SCORE_TOOLTIP = "Raw draft strength of both teams";

// ─── DRAFT_REALISM §13: decizia AI în trei linii ─────────────────────────────

const BUCKET_LABELS: Record<string, string> = {
  power: "power", comp: "comp", counter: "counter", comfort: "comfort", deny: "deny", info: "info",
  target: "target", protect: "protect", compDeny: "comp deny", predict: "predict", hygiene: "hygiene",
};

function weightedBuckets(entry: DraftCandidateBreakdown): [string, number][] {
  const weights = entry.bucketWeights ?? {};
  return Object.entries(entry.buckets ?? {}).map(([bucket, value]) => [bucket, (value as number) * ((weights as Record<string, number>)[bucket] ?? 1)]);
}

/**
 * „[R1 pick · pick1-open] Intent: deny (8.4): <reason>”
 * „Picked: Vi (jungle, Oner A). power 9.1 · deny 6.2 · comp 2.0 · info 3.4”
 * „Alternative: Rumble (−1.8): lost most on deny (−3.1).”
 */
export function describeDecision(args: {
  label: string;
  action: "pick" | "ban";
  phase: string;
  chosen: DraftCandidateBreakdown;
  ranked: readonly DraftCandidateBreakdown[];
}): string[] {
  const { chosen } = args;
  const main = chosen.intents?.[0];
  const header = `[${args.label} ${args.action} · ${args.phase}]`;
  const lines = [main ? `${header} Intent: ${main.id} (${main.urgency.toFixed(1)}): ${main.reason ?? ""}` : header];

  const player = chosen.projectedPlayerId ? players.find((entry) => entry.id === chosen.projectedPlayerId) : undefined;
  const who = chosen.projectedRole
    ? ` (${chosen.projectedRole}${player ? `, ${player.name} ${getChampionGrade(player, chosen.championId)}` : ""})`
    : "";
  const top = weightedBuckets(chosen)
    .filter(([bucket]) => bucket !== "hygiene")
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .slice(0, 4)
    .map(([bucket, value]) => `${BUCKET_LABELS[bucket] ?? bucket} ${value.toFixed(1)}`)
    .join(" · ");
  lines.push(`${args.action === "ban" ? "Banned" : "Picked"}: ${championName(chosen.championId)}${who}. ${top}`);

  const alternative = args.ranked.find((entry) => entry.championId !== chosen.championId);
  if (alternative) {
    const gap = alternative.totalScore - chosen.totalScore;
    const mine = new Map(weightedBuckets(chosen));
    const [bucket, delta] = weightedBuckets(alternative)
      .map(([key, value]) => [key, value - (mine.get(key) ?? 0)] as [string, number])
      .sort((a, b) => a[1] - b[1])[0] ?? ["", 0];
    const reason = delta < 0 ? `: lost most on ${BUCKET_LABELS[bucket] ?? bucket} (${delta.toFixed(1)})` : "";
    lines.push(`Alternative: ${championName(alternative.championId)} (${gap >= 0 ? "+" : "−"}${Math.abs(gap).toFixed(1)})${reason}.`);
  }
  return lines;
}
