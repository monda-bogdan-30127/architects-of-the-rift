// TRAITS_FROM_POOL §1 — generează app/data/playerPoolStats.ts din report.csv (meciurile reale, gol.gg, toată cariera):
// playerId → { championId: games }. Jocul nu citește CSV-ul la runtime; doar scriptul ăsta.
// Se numără doar campionii valizi pe rolul jucătorului (champion.roles). Rândurile cu un jucător sau un campion
// necunoscut se raportează și se sar.
//
//   npx tsx scripts/player-pool-stats.ts [--check]
//
// --check: nu scrie; iese cu cod 1 dacă fișierul generat diferă de cel din repo.

import { readFileSync, writeFileSync } from "fs";
import { championsById } from "@/app/data/champions";
import { players } from "@/app/data/players";

const CSV_PATH = "report.csv";
const OUT_PATH = "app/data/playerPoolStats.ts";

const [header, ...rows] = readFileSync(CSV_PATH, "utf8").trim().split(/\r?\n/);
const columns = header.split(",");
const col = (name: string) => {
  const index = columns.indexOf(name);
  if (index < 0) throw new Error(`${CSV_PATH}: lipsește coloana ${name}`);
  return index;
};
const [playerCol, championCol, gamesCol] = [col("player"), col("champion"), col("games")];

const playersById = new Map(players.map((player) => [player.id, player]));
const pools = new Map<string, Map<string, number>>();
const skipped = { unknownPlayer: new Set<string>(), unknownChampion: new Set<string>(), offRole: 0, offRoleGames: 0, badGames: 0 };

for (const row of rows) {
  const cells = row.split(",");
  const player = playersById.get(cells[playerCol]);
  const champion = championsById[cells[championCol]];
  const games = Number(cells[gamesCol]);
  if (!player) {
    skipped.unknownPlayer.add(cells[playerCol]);
    continue;
  }
  if (!champion) {
    skipped.unknownChampion.add(cells[championCol]);
    continue;
  }
  if (!Number.isInteger(games) || games <= 0) {
    skipped.badGames += 1;
    continue;
  }
  if (!champion.roles.includes(player.role)) {
    skipped.offRole += 1;
    skipped.offRoleGames += games;
    continue;
  }
  const pool = pools.get(player.id) ?? new Map<string, number>();
  pool.set(champion.id, (pool.get(champion.id) ?? 0) + games);
  pools.set(player.id, pool);
}

const entries = [...pools].sort(([a], [b]) => a.localeCompare(b));
const body = entries
  .map(([playerId, pool]) => {
    const champions = [...pool].sort(([a, x], [b, y]) => y - x || a.localeCompare(b));
    return `  ${JSON.stringify(playerId)}: { ${champions.map(([id, games]) => `${JSON.stringify(id)}: ${games}`).join(", ")} },`;
  })
  .join("\n");
const content = `// GENERAT de scripts/player-pool-stats.ts din report.csv: nu edita de mână.
// TRAITS_FROM_POOL §1: meciurile reale pe campion (gol.gg, toată cariera, deci și meta-uri vechi), doar campionii
// valizi pe rolul jucătorului. playerId → { championId: games }, campionii după meciuri. Jucătorii fără date lipsesc.

export const playerPoolStats: Readonly<Record<string, Readonly<Record<string, number>>>> = {
${body}
};
`;

const totalGames = entries.reduce((sum, [, pool]) => sum + [...pool.values()].reduce((a, b) => a + b, 0), 0);
console.log(
  `player-pool-stats: ${entries.length} din ${players.length} jucători, ${entries.reduce((sum, [, pool]) => sum + pool.size, 0)} perechi, ${totalGames} meciuri; ` +
    `sărite: ${skipped.unknownPlayer.size} jucători necunoscuți, ${skipped.unknownChampion.size} campioni necunoscuți, ` +
    `${skipped.offRole} rânduri în afara rolului (${skipped.offRoleGames} meciuri), ${skipped.badGames} rânduri cu meciuri invalide`,
);
if (skipped.unknownPlayer.size) console.log(`  jucători necunoscuți: ${[...skipped.unknownPlayer].join(", ")}`);
if (skipped.unknownChampion.size) console.log(`  campioni necunoscuți: ${[...skipped.unknownChampion].join(", ")}`);

if (process.argv.includes("--check")) {
  const current = readFileSync(OUT_PATH, "utf8").replace(/\r\n/g, "\n");
  if (current !== content) {
    console.error(`${OUT_PATH} diferă de report.csv: rulează npx tsx scripts/player-pool-stats.ts`);
    process.exit(1);
  }
  console.log(`${OUT_PATH}: identic`);
} else {
  writeFileSync(OUT_PATH, content);
  console.log(`scris ${OUT_PATH}`);
}
