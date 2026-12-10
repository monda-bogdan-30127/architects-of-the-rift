// ROSTER_IMPORTS_AND_INFO §1.3 — validatorul datelor de jucător: fiecare jucător are cel puțin o naționalitate,
// codurile sunt ISO 3166-1 alpha-2 valide, iar `residentRegions` conține doar regiuni de ligă. Rulat de `npm run check`.

import { newPlayers2027Ids, players } from "@/app/data/players";
import { newPlayers2027MasteryOverrides } from "@/app/data/newPlayers2027Champions";
import { championsById } from "@/app/data/champions";
import { LEAGUE_REGIONS, isLeagueRegion, isValidCountryCode } from "@/app/data/regions";
import { teams } from "@/app/data/teams";
import { calculateRosterPoints } from "@/app/utils/playerUtils";

const errors: string[] = [];
for (const player of players) {
  // NEW_PLAYERS_2027 §1: un id greșit (ex. "oriana") nu se potrivea cu niciun campion și era ignorat în tăcere.
  for (const [field, list] of [["bestChampions", player.bestChampions], ["comfortChampions", player.comfortChampions], ["championPool", player.championPool]] as const) {
    for (const championId of list) {
      if (!championsById[championId]) errors.push(`${player.id}: campion inexistent „${championId}” în ${field}`);
    }
  }
  if (!player.nationalities?.length) errors.push(`${player.id}: fără naționalitate`);
  for (const code of player.nationalities ?? []) {
    if (!isValidCountryCode(code)) errors.push(`${player.id}: cod de țară invalid „${code}”`);
  }
  if (new Set(player.nationalities).size !== player.nationalities.length) errors.push(`${player.id}: naționalitate duplicată`);
  for (const region of player.residentRegions ?? []) {
    if (!isLeagueRegion(region)) errors.push(`${player.id}: regiune de rezidență invalidă „${region}”`);
  }
}

// NEW_PLAYERS_2027 §5 — roster points: override-ul (Caps, Inspired) e între 6 și 9 și diferă cu cel mult 1 de valoarea
// calculată (ca să nu rămână uitat dacă se schimbă seed-ul); fiecare ligă are cel puțin 3 jucători de 6, 7 și 8 RP;
// niciun jucător sub 60 OVR (media celor 6 stats, ca în ecranul de draft).
const ovr = (player: (typeof players)[number]) => {
  const { mec, mac, tfg, clt, con, iq } = player.stats;
  return Math.round((mec + mac + tfg + clt + con + iq) / 6);
};
const regionByTeam = new Map(teams.map((team) => [team.id, team.region]));
const rpByLeague = new Map<string, Record<number, number>>();
for (const player of players) {
  const calculated = calculateRosterPoints(player.stats);
  if (player.rosterPoints !== calculated) {
    if (player.rosterPoints < 6 || player.rosterPoints > 9) errors.push(`${player.id}: rosterPointsOverride ${player.rosterPoints} în afara intervalului 6–9`);
    if (Math.abs(player.rosterPoints - calculated) > 1) errors.push(`${player.id}: rosterPointsOverride ${player.rosterPoints} diferă cu mai mult de 1 de valoarea calculată (${calculated})`);
  }
  if (ovr(player) < 60) errors.push(`${player.id}: OVR ${ovr(player)} sub minimul de 60`);
  const region = regionByTeam.get(player.teamId);
  if (!region || !isLeagueRegion(region)) continue;
  const counts = rpByLeague.get(region) ?? {};
  counts[player.rosterPoints] = (counts[player.rosterPoints] ?? 0) + 1;
  rpByLeague.set(region, counts);
}
for (const region of LEAGUE_REGIONS) {
  const counts = rpByLeague.get(region) ?? {};
  for (const rp of [6, 7, 8]) {
    if ((counts[rp] ?? 0) < 3) errors.push(`${region}: doar ${counts[rp] ?? 0} jucători de ${rp} RP (minim 3)`);
  }
}

// NEW_PLAYERS_2027_DATA §3.3 — mastery-ul generat al jucătorilor noi: fiecare jucător nou are note, iar fiecare campion
// notat există în joc.
for (const playerId of newPlayers2027Ids) {
  const grades = newPlayers2027MasteryOverrides[playerId];
  if (!grades || Object.keys(grades).length === 0) {
    errors.push(`${playerId}: jucător nou fără champion mastery`);
    continue;
  }
  for (const championId of Object.keys(grades)) {
    if (!championsById[championId]) errors.push(`${playerId}: campion inexistent „${championId}” în mastery`);
  }
}
// bestChampions al jucătorilor noi: doar campioni de pe rolul jucătorului (§3.3).
for (const player of players) {
  if (!newPlayers2027Ids.has(player.id)) continue;
  for (const championId of player.bestChampions) {
    const champion = championsById[championId];
    if (champion && !champion.roles.includes(player.role)) {
      errors.push(`${player.id}: „${championId}” din bestChampions nu are rolul ${player.role}`);
    }
  }
}
for (const playerId of Object.keys(newPlayers2027MasteryOverrides)) {
  if (!newPlayers2027Ids.has(playerId)) errors.push(`${playerId}: mastery generat pentru un jucător care nu e în newPlayers2027`);
}

if (errors.length) {
  console.error(`Jucători: ${errors.length} erori`);
  for (const error of errors) console.error(`  ${error}`);
  process.exit(1);
}
console.log(`Jucători: ${players.length}, naționalitățile valide`);
