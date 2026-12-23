// PLAYTEST_2 B6 pasul 1 — puterea campionilor pe faze: formula de acum față de „media celor mai mari N atribute”.
// Doar măsurătoare: nu schimbă nimic în joc.
//
//   npx tsx scripts/b6-phase-power.ts [--out main]
//
// Formula nouă (B6): pe fiecare fază, media celor mai mari N valori (offers ×2; lanePressure = valoarea derivată de
// acum, deja pe 0–10) din lista atributelor fazei, cu constanta fazei inclusă în medie, ca în formula de acum:
//   power = clamp(avg([...topN, constanta]))   (early 4, mid 5, late 5)
// Rezultatul: scripts/.calibration/b6-phase-power-<out>.{md,json}.

import { existsSync, mkdirSync, writeFileSync } from "fs";
import { champions } from "@/app/data/champions";
import { getChampionRoleProfile } from "@/app/draft-engine/championProfileSystem";
import { getOffers } from "@/app/draft-engine/championRoleAttributes";
import type { Champion, Role } from "@/app/types/champion";

const argv = process.argv.slice(2);
const OUT = argv.includes("--out") ? argv[argv.indexOf("--out") + 1] : "main";
const ROLES: Role[] = ["top", "jungle", "mid", "adc", "support"];
const PHASES = ["early", "mid", "late"] as const;
type Phase = (typeof PHASES)[number];
const NS = [2, 3, 4];
const CONSTANT: Record<Phase, number> = { early: 4, mid: 5, late: 5 };
const LISTS: Record<Phase, string[]> = {
  early: ["lanePressure", "earlyPrio", "engage", "dive", "pick", "burstDamage", "roamPressure"],
  mid: ["engage", "pick", "burstDamage", "waveclear", "zoneControl", "objectiveControl", "followUp", "reliableCC", "sustainedDamage", "frontline", "roamPressure"],
  late: ["scaling", "sustainedDamage", "zoneControl", "frontline", "peel", "antiDive", "reliableCC", "followUp", "burstDamage"],
};
const WATCH = ["syndra", "cassiopeia", "ksante", "trundle", "lee-sin"];

const clamp = (value: number) => Math.max(0, Math.min(10, value));
const avg = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0);

/** Copie a lui lanePressureValue (championProfileSystem.ts), pe offers-urile rolului. */
function lanePressure(offer: (type: string) => number, role: Role) {
  const [waveclear, poke, pick, engage, roam, dps] = ["waveclear", "poke", "pick", "engage", "roamPressure", "sustainedDamage"].map((type) => offer(type) * 2);
  switch (role) {
    case "mid": return clamp(avg([waveclear, poke, pick, roam, 5]));
    case "support": return clamp(avg([poke, pick, engage, roam, 4]));
    case "top": return clamp(avg([waveclear, dps, engage, 4]));
    case "jungle": return clamp(avg([engage, pick, roam, dps, 4]));
    case "adc": return clamp(avg([poke, dps, waveclear, 4]));
  }
}

function newPower(champion: Champion, role: Role, phase: Phase, n: number) {
  const offers = getOffers(champion, role);
  const offer = (type: string) => offers.find((entry) => entry.type === type)?.strength ?? 0;
  const values = LISTS[phase].map((type) => (type === "lanePressure" ? lanePressure(offer, role) : offer(type) * 2)).sort((a, b) => b - a);
  return clamp(avg([...values.slice(0, n), CONSTANT[phase]]));
}

/** Atributele din offers ale formulei de acum, pe fază (lanePressure în early e derivat și nu e niciodată 0). */
const OLD_LISTS: Record<Phase, string[]> = { early: ["engage", "dive"], mid: ["engage", "pick", "burstDamage", "waveclear"], late: ["scaling", "sustainedDamage", "pick"] };
type Row = { id: string; name: string; role: Role; old: Record<Phase, number>; next: Record<number, Record<Phase, number>>; overridden: boolean; emptyOld: Record<Phase, boolean>; emptyNew: Record<Phase, boolean> };
const rows: Row[] = [];
for (const champion of champions) {
  for (const role of champion.roles) {
    const profile = getChampionRoleProfile(champion, role);
    if (!profile) continue;
    const old = Object.fromEntries(PHASES.map((phase) => [phase, profile.scaling[phase].power])) as Record<Phase, number>;
    const next = Object.fromEntries(NS.map((n) => [n, Object.fromEntries(PHASES.map((phase) => [phase, newPower(champion, role, phase, n)]))])) as Row["next"];
    const overridden = Boolean(champion.roleData?.[role]?.profile?.scaling);
    const offers = getOffers(champion, role);
    const has = (type: string) => (offers.find((entry) => entry.type === type)?.strength ?? 0) > 0;
    const emptyOld = Object.fromEntries(PHASES.map((phase) => [phase, !OLD_LISTS[phase].some(has)])) as Record<Phase, boolean>;
    const emptyNew = Object.fromEntries(PHASES.map((phase) => [phase, !LISTS[phase].filter((type) => type !== "lanePressure").some(has)])) as Record<Phase, boolean>;
    rows.push({ id: champion.id, name: champion.name, role, old, next, overridden, emptyOld, emptyNew });
  }
}

const f2 = (value: number) => value.toFixed(2);
const pct = (value: number) => `${(value * 100).toFixed(1)}%`;
const quantile = (values: number[], q: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * (sorted.length - 1) + 0.5))];
};
const five = (values: number[]) => [0, 0.25, 0.5, 0.75, 1].map((q) => f2(quantile(values, q))).join(" / ");
const variants: { label: string; get: (row: Row, phase: Phase) => number }[] = [
  { label: "acum", get: (row, phase) => row.old[phase] },
  ...NS.map((n) => ({ label: `N=${n}`, get: (row: Row, phase: Phase) => row.next[n][phase] })),
];
/** „La minim” = niciun atribut din offers al fazei (puterea iese doar din constantă, plus lanePressure în early). */
const atMinimum = (row: Row, phase: Phase, label: string) => (label === "acum" ? row.emptyOld[phase] : row.emptyNew[phase]);

const lines: string[] = [
  "# Puterea campionilor pe faze: formula de acum față de media celor mai mari N atribute (PLAYTEST_2 B6, pasul 1)",
  "",
  `\`npx tsx scripts/b6-phase-power.ts --out ${OUT}\` · ${rows.length} perechi campion–rol · fără nicio schimbare în joc.`,
  "",
  "Formula nouă: `clamp(avg([cele mai mari N valori din lista fazei (offers × 2), constanta fazei]))`, constantele 4 / 5 / 5 ca acum. lanePressure (early) e valoarea derivată de acum (0–10).",
  `Perechi cu \`scaling\` scris în roleData (suprascrie formula, în ambele variante): ${rows.filter((row) => row.overridden).length}.`,
  "",
  "## 1. Câte perechi stau la minim (ținta: sub 5%)",
  "",
  "„La minim” = perechea nu are niciun atribut din lista fazei în offers, deci puterea iese doar din constantă (în early, plus lanePressure, derivat). Formula de acum citește early: engage, dive; mid: engage, pick, burstDamage, waveclear; late: scaling, sustainedDamage, pick.",
  "",
  `| Faza | ${variants.map((variant) => variant.label).join(" | ")} |`,
  `|---|${variants.map(() => "---").join("|")}|`,
];
for (const phase of PHASES) {
  lines.push(`| ${phase} | ${variants.map((variant) => {
    const count = rows.filter((row) => atMinimum(row, phase, variant.label)).length;
    return `${count} (${pct(count / rows.length)})`;
  }).join(" | ")} |`);
}

lines.push("", "## 2. Distribuția pe fază și pe rol (min / p25 / mediană / p75 / max)", "");
for (const phase of PHASES) {
  lines.push(`### ${phase}`, "", `| Rol | Perechi | ${variants.map((variant) => variant.label).join(" | ")} |`, `|---|---|${variants.map(() => "---").join("|")}|`);
  for (const role of [...ROLES, "toate"] as const) {
    const subset = role === "toate" ? rows : rows.filter((row) => row.role === role);
    lines.push(`| ${role} | ${subset.length} | ${variants.map((variant) => five(subset.map((row) => variant.get(row, phase)))).join(" | ")} |`);
  }
  lines.push("");
}

lines.push("## 3. Campionii urmăriți: valoarea și locul în rol (1 = cel mai puternic)", "");
lines.push(`| Campion | Rol | Faza | ${variants.map((variant) => variant.label).join(" | ")} |`, `|---|---|---|${variants.map(() => "---").join("|")}|`);
for (const id of WATCH) {
  for (const row of rows.filter((entry) => entry.id === id)) {
    const peers = rows.filter((entry) => entry.role === row.role);
    for (const phase of PHASES) {
      lines.push(`| ${row.name} | ${row.role} | ${phase} | ${variants.map((variant) => {
        const value = variant.get(row, phase);
        const rank = 1 + peers.filter((entry) => variant.get(entry, phase) > value + 1e-9).length;
        return `${f2(value)} (${rank}/${peers.length})`;
      }).join(" | ")} |`);
    }
  }
}

lines.push("", "## 4. Top 10 și ultimii 10 pe rol (media celor 3 faze)", "");
for (const variant of variants) {
  lines.push(`### ${variant.label}`, "", "| Rol | Top 10 | Ultimii 10 |", "|---|---|---|");
  for (const role of ROLES) {
    const sorted = rows.filter((row) => row.role === role).map((row) => ({ row, value: avg(PHASES.map((phase) => variant.get(row, phase))) })).sort((a, b) => b.value - a.value);
    const fmt = (entries: typeof sorted) => entries.map((entry) => `${entry.row.name} ${f2(entry.value)}`).join(", ");
    lines.push(`| ${role} | ${fmt(sorted.slice(0, 10))} | ${fmt(sorted.slice(-10).reverse())} |`);
  }
  lines.push("");
}

const dir = "scripts/.calibration";
if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
writeFileSync(`${dir}/b6-phase-power-${OUT}.md`, `${lines.join("\n")}\n`);
writeFileSync(`${dir}/b6-phase-power-${OUT}.json`, JSON.stringify(rows));
console.log(lines.join("\n"));
console.log(`\nwritten ${dir}/b6-phase-power-${OUT}.md`);
