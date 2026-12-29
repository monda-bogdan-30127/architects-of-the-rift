// GAME_SETUP §6.4 — când echipa creată ia un jucător care are echipă, echipa lui semnează un agent liber de pe același
// rol, în ordinea asta:
//   1. aceeași naționalitate (cel puțin una comună), cu echipa rămasă la cel mult MAX_IMPORTS importuri;
//   2. altfel, un local pentru regiunea echipei (`isImportForRegion` = false).
// La fiecare pas: cel mai apropiat OVR de jucătorul plecat; la egalitate OVR-ul mai mare, apoi `id`.
// Limita de nivel: dacă există amândoi candidații și |OVR(N) − OVR(P)| − |OVR(L) − OVR(P)| > prag, se ia localul.
// Un agent liber ales de user nu e niciodată înlocuitor; un înlocuitor nu e folosit de două ori.
// LEAGUE_EDITOR_AND_CUSTOM_PLAYERS §F: jucătorii creați nu sunt candidați (`isAiSelectableFreeAgent`), la niciun pas.

import { getPlayerById } from "@/app/data/playerRegistry";
import { teams } from "@/app/data/teams";
import { MAX_IMPORTS, countImports, isImportForRegion, isLeagueRegion } from "@/app/data/regions";
import type { Role } from "@/app/types/champion";
import type { Player } from "@/app/types/player";
import { calculateOverall } from "@/app/utils/playerUtils";
import { isAiSelectableFreeAgent } from "@/app/utils/customPlayers";
import { DRAFT_THINKING_CONFIG } from "./draftThinkingConfig";

const ROLE_ORDER: Role[] = ["top", "jungle", "mid", "adc", "support"];

export type ReplacementRule = "nationality" | "local" | "level-gap";

export type ReplacementMove = {
  teamId: string;
  role: Role;
  departedId: string;
  replacementId: string;
  /** nationality = pasul 1; local = pasul 2 (nu exista N); level-gap = L luat în locul lui N (limita de nivel). */
  rule: ReplacementRule;
  /** Candidatul de aceeași naționalitate respins de limita de nivel (doar la `level-gap`). */
  rejectedId?: string;
};

const ovr = (player: Player) => calculateOverall(player.stats);

/** Cel mai apropiat OVR de `target`; la egalitate OVR-ul mai mare, apoi `id`. */
function closest(candidates: Player[], target: number): Player | null {
  let best: Player | null = null;
  for (const candidate of candidates) {
    if (!best) {
      best = candidate;
      continue;
    }
    const gap = Math.abs(ovr(candidate) - target);
    const bestGap = Math.abs(ovr(best) - target);
    if (gap < bestGap || (gap === bestGap && (ovr(candidate) > ovr(best) || (ovr(candidate) === ovr(best) && candidate.id < best.id)))) best = candidate;
  }
  return best;
}

/**
 * Mutările pentru echipa creată: `selection` = rosterul ei (id-uri pe rol), `rosters` = rosterele de pornire ale
 * echipelor (id-uri pe rol). Aruncă dacă un rol n-are niciun înlocuitor (o eroare în date, prinsă de script).
 */
export function planCustomTeamReplacements(
  selection: Record<Role, string>,
  rosters: Record<string, Record<Role, string>>,
  freeAgentIds: Iterable<string>,
): ReplacementMove[] {
  const chosen = new Set(Object.values(selection).filter(Boolean));
  const available = new Set([...freeAgentIds].filter((id) => !chosen.has(id)));
  const working: Record<string, Record<Role, string>> = Object.fromEntries(Object.entries(rosters).map(([teamId, roster]) => [teamId, { ...roster }]));
  const levelGap: number = DRAFT_THINKING_CONFIG.gameSetup.replacementLevelGap;
  const moves: ReplacementMove[] = [];

  for (const role of ROLE_ORDER) {
    const departed = getPlayerById(selection[role]);
    if (!departed) continue;
    const teamId = Object.keys(working).find((id) => working[id][role] === departed.id);
    if (!teamId) continue; // agent liber: nu pleacă de nicăieri
    const team = teams.find((entry) => entry.id === teamId);
    const region = team?.region;
    if (!region || !isLeagueRegion(region)) throw new Error(`planCustomTeamReplacements: echipa ${teamId} fără ligă`);

    const pool = [...available].map((id) => getPlayerById(id)!).filter((player) => player && player.role === role && isAiSelectableFreeAgent(player));
    const others = ROLE_ORDER.filter((r) => r !== role).flatMap((r) => (getPlayerById(working[teamId][r]) ? [getPlayerById(working[teamId][r])!] : []));
    const target = ovr(departed);

    const sameNationality = pool.filter(
      (player) => player.nationalities.some((code) => departed.nationalities.includes(code)) && countImports([...others, player], region) <= MAX_IMPORTS,
    );
    const nationalityPick = closest(sameNationality, target);
    const localPick = closest(pool.filter((player) => !isImportForRegion(player, region)), target);

    let replacement: Player | null = null;
    let rule: ReplacementRule = "nationality";
    let rejectedId: string | undefined;
    if (nationalityPick && localPick && Math.abs(ovr(nationalityPick) - target) - Math.abs(ovr(localPick) - target) > levelGap) {
      replacement = localPick;
      rule = "level-gap";
      rejectedId = nationalityPick.id;
    } else if (nationalityPick) {
      replacement = nationalityPick;
    } else if (localPick) {
      replacement = localPick;
      rule = "local";
    }
    if (!replacement) throw new Error(`planCustomTeamReplacements: niciun înlocuitor pentru ${departed.id} (${teamId}, ${role})`);

    available.delete(replacement.id);
    working[teamId][role] = replacement.id;
    moves.push({ teamId, role, departedId: departed.id, replacementId: replacement.id, rule, ...(rejectedId ? { rejectedId } : {}) });
  }
  return moves;
}
