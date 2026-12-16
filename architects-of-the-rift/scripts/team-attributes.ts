// PLAYTEST_2 C7 — barele din Team Attributes (Fight / Protect / Threat / Damage / Map).
//
//   npx tsx scripts/team-attributes.ts                → testul: fiecare campion crește cel puțin o bară
//   npx tsx scripts/team-attributes.ts --calibrate    → + barele pe 20 de compoziții AI (10 drafturi, ca draft-importance)
//   npx tsx scripts/team-attributes.ts --thin-offers  → + lista campionilor cu ≤ 3 offers (pentru chatul de date)
//
// Verifică:
//  1. orice atribut din `offers` (lista globală și override-urile pe rol) intră într-o grupă;
//  2. fiecare campion, adăugat într-o compoziție goală, ridică cel puțin o bară la o valoare vizibilă (≥ 0,5,
//     afișată ca 1).

import { writeFileSync } from "fs";
import { champions } from "@/app/data/champions";
import { getOffers } from "@/app/draft-engine/championRoleAttributes";
import { TEAM_ATTRIBUTE_GROUPS, getTeamAttributes } from "@/app/draft-engine/draftInsights";
import { commitActionToGame, getAiChoice, getCurrentStep } from "@/app/draft-engine/draftEngine";
import type { DraftGameState } from "@/app/draft-engine/draftTypes";
import type { CompAttribute } from "@/app/types/compAttributes";
import { makeSave, newAiSeries } from "./draftHarness";

const args = process.argv.slice(2);
const VISIBLE = 0.5;
const grouped = new Set<CompAttribute>(TEAM_ATTRIBUTE_GROUPS.flatMap((group) => [...group.attributes]));
const failures: string[] = [];

// 1. Acoperirea grupelor.
for (const champion of champions) {
  for (const role of [undefined, ...champion.roles]) {
    for (const offer of getOffers(champion, role)) {
      if (!grouped.has(offer.type)) failures.push(`${champion.id}${role ? ` (${role})` : ""}: offer ${offer.type} is in no group`);
    }
  }
}

// 2. Fiecare campion ridică o bară.
let weakest = { id: "", value: Infinity };
for (const champion of champions) {
  const best = Math.max(...getTeamAttributes([champion.id]).attributes.map((bar) => bar.value));
  if (best < VISIBLE) failures.push(`${champion.id}: highest bar ${best.toFixed(2)} < ${VISIBLE}`);
  if (best < weakest.value) weakest = { id: champion.id, value: best };
}
console.log(`team-attributes: ${champions.length} champions, weakest highest bar ${weakest.id} ${weakest.value.toFixed(2)}`);

// --calibrate: 20 de compoziții AI, aceleași perechi la fiecare rulare.
if (args.includes("--calibrate")) {
  const save = makeSave();
  const pairs = [["geng", "t1"], ["hle", "dk"], ["blg", "jdg"], ["tes", "al"], ["g2", "fnc"], ["kc", "mkoi"], ["fly", "tlaw"], ["c9", "sen"], ["kt", "bro"], ["wbg", "ig"]];
  const rows: number[][] = [];
  console.log(`\n${"composition".padEnd(52)} ${TEAM_ATTRIBUTE_GROUPS.map((group) => group.label.padStart(7)).join(" ")}`);
  for (const [blue, red] of pairs) {
    const series = newAiSeries("c7", blue, red);
    let game: DraftGameState = series.games[0];
    for (let step = getCurrentStep(game); step; step = getCurrentStep(game)) {
      const choice = getAiChoice(series, game, step, save);
      if (!choice) break;
      game = commitActionToGame(game, choice.championId, step.side, step.action, choice.projectedRole);
    }
    for (const picks of [game.picksBlue, game.picksRed]) {
      const values = getTeamAttributes(picks).attributes.map((bar) => bar.value);
      rows.push(values);
      console.log(`${picks.join(", ").padEnd(52)} ${values.map((value) => value.toFixed(1).padStart(7)).join(" ")}`);
    }
  }
  const quantile = (values: number[], q: number) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * q))];
  console.log("");
  TEAM_ATTRIBUTE_GROUPS.forEach((group, index) => {
    const values = rows.map((row) => row[index]);
    console.log(`${group.label.padEnd(8)} min ${quantile(values, 0).toFixed(1)} · median ${quantile(values, 0.5).toFixed(1)} · p75 ${quantile(values, 0.75).toFixed(1)} · max ${quantile(values, 1).toFixed(1)} · at 10: ${values.filter((value) => value >= 10).length}/${values.length}`);
  });
  const top = rows.map((row) => [...row].sort((a, b) => b - a));
  const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  console.log(`strongest bar per comp: mean ${mean(top.map((row) => row[0])).toFixed(1)} · second: mean ${mean(top.map((row) => row[1])).toFixed(1)} · weakest: mean ${mean(top.map((row) => row[4])).toFixed(1)}`);
}

const offersText = (id: string) =>
  (champions.find((champion) => champion.id === id)?.offers ?? []).map((offer) => `${offer.type} ${offer.strength}`).join(", ") || "—";
/** Golurile semnalate de user din capturi (pentru chatul de date). */
const OBVIOUS_GAPS = [
  { id: "vi", missing: "`dive` (Vi e un diver clasic: Q + R pe carry)" },
  { id: "kennen", missing: "`engage` / teamfight (ultimate-ul e un engage de teamfight)" },
  { id: "jhin", missing: "`sustainedDamage`, de verificat (acum are doar burst ca damage)" },
];

// --thin-offers: campionii cu ≤ 3 offers, pentru chatul de date (o schimbare de date intră doar cu calibrare).
if (args.includes("--thin-offers")) {
  const thin = champions
    .filter((champion) => (champion.offers ?? []).length <= 3)
    .sort((a, b) => (a.offers ?? []).length - (b.offers ?? []).length || a.name.localeCompare(b.name));
  const lines = [
    "# Campioni cu ≤ 3 offers (PLAYTEST_2 C7)",
    "",
    `Generat de \`npx tsx scripts/team-attributes.ts --thin-offers\`: ${thin.length} din ${champions.length} campioni.`,
    "Pentru chatul de date: unii par să aibă `offers` incomplete (exemplul din spec: Kennen, fără nimic de teamfight sau",
    "engage, deși ultimate-ul lui e un engage de teamfight). O schimbare de date schimbă simularea, deci intră doar cu calibrare.",
    "",
    "| Campion | Roluri | Offers |",
    "|---|---|---|",
    ...thin.map((champion) => `| ${champion.name} | ${champion.roles.join(" / ")} | ${offersText(champion.id)} |`),
    "",
    "## Goluri evidente",
    "",
    "Văzute în capturile de draft (PLAYTEST_2 C7, după capturi), indiferent de numărul de offers:",
    "",
    "| Campion | Offers acum | Ce pare să lipsească |",
    "|---|---|---|",
    ...OBVIOUS_GAPS.map((gap) => `| ${champions.find((champion) => champion.id === gap.id)?.name ?? gap.id} | ${offersText(gap.id)} | ${gap.missing} |`),
    "",
  ];
  writeFileSync("THIN_OFFERS.md", lines.join("\n"));
  console.log(`\nTHIN_OFFERS.md: ${thin.length} champions with ≤ 3 offers`);
}

if (failures.length) {
  console.error(`\nFAILED\n${failures.join("\n")}`);
  process.exitCode = 1;
} else {
  console.log("team-attributes: ok");
}
