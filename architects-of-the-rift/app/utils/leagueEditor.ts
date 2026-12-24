// LEAGUE_EDITOR_AND_CUSTOM_PLAYERS §B — editorul de ligă: rosterele tuturor echipelor înainte de începutul carierei.
// Lucrul stă în sessionStorage (`rift-league-editor`) cât ține setup-ul (Back îl păstrează) și se șterge când pornește
// cariera. Rezultatul intră în salvare prin `buildDraftSave` (`updatedTeamRosters` și `freeAgentPlayerIds`).
// Singura limită e cea de importuri (MAX_IMPORTS); fiecare echipă are din construcție 5 titulari, câte unul pe rol.

import { getPlayerById, getPlayers } from "@/app/data/playerRegistry";
import { teams } from "@/app/data/teams";
import { MAX_IMPORTS, countImports, isLeagueRegion } from "@/app/data/regions";
import { getBaseRosters } from "@/app/draft-engine/buildDraftSave";
import type { Role } from "@/app/types/champion";
import type { Player } from "@/app/types/player";

export const ROLE_ORDER: Role[] = ["top", "jungle", "mid", "adc", "support"];

export type TeamRosters = Record<string, Record<Role, string>>;

/** Lumea de pornire: rosterele echipelor statice și agenții liberi (toți jucătorii care nu sunt în nicio echipă). */
export type LeagueWorld = { rosters: TeamRosters; freeAgentIds: string[]; moves: number };

/** Agenții liberi ai unor rostere: jucătorii din registru care nu sunt în nicio echipă, în ordinea registrului. */
export function freeAgentsOf(rosters: TeamRosters): string[] {
  const rostered = new Set(Object.values(rosters).flatMap((roster) => Object.values(roster)));
  return getPlayers().filter((player) => !rostered.has(player.id)).map((player) => player.id);
}

export function getBaseWorld(): LeagueWorld {
  const rosters = getBaseRosters();
  return { rosters, freeAgentIds: freeAgentsOf(rosters), moves: 0 };
}

/** Echipa fiecărui jucător titular (id → teamId). */
export function teamOfPlayer(rosters: TeamRosters): Map<string, string> {
  const owner = new Map<string, string>();
  for (const [teamId, roster] of Object.entries(rosters)) for (const role of ROLE_ORDER) if (roster[role]) owner.set(roster[role], teamId);
  return owner;
}

export type Slot = { teamId: string; role: Role };

/**
 * O mutare: jucătorul ales (titular sau agent liber) intră în slotul țintă, de pe același rol.
 * - între două echipe, jucătorii fac schimb;
 * - un agent liber pus într-un slot îl trimite pe titular la agenții liberi.
 * Fără efect (aceeași lume) dacă rolul diferă, ținta e chiar jucătorul ales sau datele nu se potrivesc.
 */
export function movePlayer(world: LeagueWorld, playerId: string, target: Slot): LeagueWorld {
  const player = getPlayerById(playerId);
  const targetRoster = world.rosters[target.teamId];
  if (!player || !targetRoster || player.role !== target.role) return world;
  const outgoingId = targetRoster[target.role];
  if (outgoingId === playerId) return world;

  const sourceTeamId = teamOfPlayer(world.rosters).get(playerId) ?? null;
  const rosters: TeamRosters = { ...world.rosters, [target.teamId]: { ...targetRoster, [target.role]: playerId } };
  if (sourceTeamId) {
    if (sourceTeamId === target.teamId) return world; // același rol, aceeași echipă: e chiar titularul
    rosters[sourceTeamId] = { ...world.rosters[sourceTeamId], [target.role]: outgoingId };
  }
  return { rosters, freeAgentIds: freeAgentsOf(rosters), moves: world.moves + 1 };
}

/** RESET TEAM: rosterul real al echipei. Jucătorii ei reali vin înapoi de unde sunt (schimb cu echipa care îi are). */
export function resetTeam(world: LeagueWorld, teamId: string): LeagueWorld {
  const base = getBaseRosters()[teamId];
  if (!base) return world;
  let next = world;
  for (const role of ROLE_ORDER) if (base[role]) next = movePlayer(next, base[role], { teamId, role });
  return next === world ? world : { ...next, moves: world.moves + 1 };
}

export const resetAll = (): LeagueWorld => getBaseWorld();

/** Câte importuri are echipa în lineup, față de regiunea ei (0 pentru regiunile fără regula de import). */
export function teamImportCount(rosters: TeamRosters, teamId: string): number {
  const team = teams.find((entry) => entry.id === teamId);
  if (!team || !isLeagueRegion(team.region)) return 0;
  const lineup = ROLE_ORDER.map((role) => getPlayerById(rosters[teamId]?.[role])).filter((p): p is Player => Boolean(p));
  return countImports(lineup, team.region);
}

/** Echipele care trec de limita de importuri (blochează CONTINUE). */
export function teamsOverImportLimit(world: LeagueWorld): string[] {
  return teams.filter((team) => teamImportCount(world.rosters, team.id) > MAX_IMPORTS).map((team) => team.id);
}

/** Verificarea completă (editorul și `scripts/league-editor.ts`); lista e goală dacă lumea e validă. */
export function validateWorld(world: LeagueWorld): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const team of teams) {
    const roster = world.rosters[team.id];
    if (!roster) {
      problems.push(`${team.id}: fără roster`);
      continue;
    }
    for (const role of ROLE_ORDER) {
      const player = getPlayerById(roster[role]);
      if (!player) problems.push(`${team.id}/${role}: slot gol`);
      else if (player.role !== role) problems.push(`${team.id}/${role}: ${player.id} e ${player.role}`);
      else if (seen.has(player.id)) problems.push(`${player.id}: în două echipe`);
      else seen.add(player.id);
    }
    if (teamImportCount(world.rosters, team.id) > MAX_IMPORTS) problems.push(`${team.id}: peste ${MAX_IMPORTS} importuri`);
  }
  const expectedFree = getPlayers().filter((player) => !seen.has(player.id)).map((player) => player.id);
  if (expectedFree.join(",") !== world.freeAgentIds.join(",")) problems.push("agenții liberi nu sunt exact cei din afara echipelor");
  return problems;
}

// ─── sessionStorage ──────────────────────────────────────────────────────────

const EDITOR_KEY = "rift-league-editor";
const listeners = new Set<() => void>();
let memoryWorld: string | null = null;

export function subscribeLeagueWorld(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function readLeagueWorldRaw(): string | null {
  try {
    return sessionStorage.getItem(EDITOR_KEY) ?? memoryWorld;
  } catch {
    return memoryWorld;
  }
}

/**
 * Lumea salvată, verificată pe registrul de acum (un id necunoscut, un rol greșit sau un jucător dublat o resping);
 * `null` = editorul n-a fost folosit, sau datele nu mai sunt valabile (se pornește din rosterele reale).
 */
export function parseLeagueWorld(raw: string | null): LeagueWorld | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { rosters?: TeamRosters; moves?: number };
    if (!parsed.rosters) return null;
    const rosters: TeamRosters = {};
    const seen = new Set<string>();
    for (const team of teams) {
      const stored = parsed.rosters[team.id];
      if (!stored) return null;
      const roster = {} as Record<Role, string>;
      for (const role of ROLE_ORDER) {
        const player = getPlayerById(stored[role]);
        if (!player || player.role !== role || seen.has(player.id)) return null;
        seen.add(player.id);
        roster[role] = player.id;
      }
      rosters[team.id] = roster;
    }
    return { rosters, freeAgentIds: freeAgentsOf(rosters), moves: Number.isFinite(parsed.moves) ? Number(parsed.moves) : 0 };
  } catch {
    return null;
  }
}

export function writeLeagueWorld(world: LeagueWorld | null) {
  const value = world ? JSON.stringify({ rosters: world.rosters, moves: world.moves }) : null;
  memoryWorld = value;
  try {
    if (value === null) sessionStorage.removeItem(EDITOR_KEY);
    else sessionStorage.setItem(EDITOR_KEY, value);
  } catch {
    // sessionStorage indisponibil: lucrul rămâne doar în pagină.
  }
  listeners.forEach((listener) => listener());
}
