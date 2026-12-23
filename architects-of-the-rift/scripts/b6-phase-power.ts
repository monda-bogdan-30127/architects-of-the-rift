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
/** Pasul 1b (decizia după pasul 1): listele completate, fiecare din cele 25 de atribute în cel puțin o fază. */
const LISTS_1B: Record<Phase, string[]> = {
  early: [...LISTS.early, "poke", "sideLanePressure", "waveclear"],
  mid: [...LISTS.mid, "poke", "siege", "sideLanePressure", "peel", "disengage", "backlineAccess", "globalPressure"],
  late: [...LISTS.late, "siege", "sideLanePressure", "disengage", "sustain", "antiCC", "antiTank", "backlineAccess"],
};
const N_1B = 3;
const WATCH = ["syndra", "cassiopeia", "ksante", "trundle", "lee-sin", "caitlyn", "varus", "jayce", "lulu", "janna"];
/** Condiția 3 din pasul 1b: niciunul nu e printre ultimii 3 din rolul lui (media fazelor). */
const NOT_BOTTOM3 = ["caitlyn", "varus", "jayce", "lulu", "janna"];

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

function newPower(champion: Champion, role: Role, phase: Phase, n: number, lists: Record<Phase, string[]> = LISTS) {
  const offers = getOffers(champion, role);
  const offer = (type: string) => offers.find((entry) => entry.type === type)?.strength ?? 0;
  const values = lists[phase].map((type) => (type === "lanePressure" ? lanePressure(offer, role) : offer(type) * 2)).sort((a, b) => b - a);
  return clamp(avg([...values.slice(0, n), CONSTANT[phase]]));
}

/** Formula de dinainte de B6 (championProfileSystem.ts la 253743f), reprodusă aici: codul are acum formula 1b. */
function oldPower(champion: Champion, role: Role, phase: Phase) {
  const offers = getOffers(champion, role);
  const offer = (type: string) => (offers.find((entry) => entry.type === type)?.strength ?? 0) * 2;
  if (phase === "early") return clamp(avg([lanePressure((type) => offer(type) / 2, role), offer("engage"), offer("dive"), 4]));
  if (phase === "mid") return clamp(avg([offer("engage"), offer("pick"), offer("burstDamage"), offer("waveclear"), 5]));
  return clamp(avg([offer("scaling"), offer("sustainedDamage"), offer("pick"), 5]));
}

/** Atributele din offers ale formulei de acum, pe fază (lanePressure în early e derivat și nu e niciodată 0). */
const OLD_LISTS: Record<Phase, string[]> = { early: ["engage", "dive"], mid: ["engage", "pick", "burstDamage", "waveclear"], late: ["scaling", "sustainedDamage", "pick"] };
type Row = { id: string; name: string; role: Role; old: Record<Phase, number>; next: Record<number, Record<Phase, number>>; raw1b: Record<Phase, number>; b1b: Record<Phase, number>; overridden: boolean; emptyOld: Record<Phase, boolean>; emptyNew: Record<Phase, boolean>; empty1b: Record<Phase, boolean> };
const rows: Row[] = [];
for (const champion of champions) {
  for (const role of champion.roles) {
    const profile = getChampionRoleProfile(champion, role);
    if (!profile) continue;
    const old = Object.fromEntries(PHASES.map((phase) => [phase, oldPower(champion, role, phase)])) as Record<Phase, number>;
    const next = Object.fromEntries(NS.map((n) => [n, Object.fromEntries(PHASES.map((phase) => [phase, newPower(champion, role, phase, n)]))])) as Row["next"];
    const overridden = Boolean(champion.roleData?.[role]?.profile?.scaling);
    const offers = getOffers(champion, role);
    const has = (type: string) => (offers.find((entry) => entry.type === type)?.strength ?? 0) > 0;
    const emptyOld = Object.fromEntries(PHASES.map((phase) => [phase, !OLD_LISTS[phase].some(has)])) as Record<Phase, boolean>;
    const emptyNew = Object.fromEntries(PHASES.map((phase) => [phase, !LISTS[phase].filter((type) => type !== "lanePressure").some(has)])) as Record<Phase, boolean>;
    const empty1b = Object.fromEntries(PHASES.map((phase) => [phase, !LISTS_1B[phase].filter((type) => type !== "lanePressure").some(has)])) as Record<Phase, boolean>;
    const raw1b = Object.fromEntries(PHASES.map((phase) => [phase, newPower(champion, role, phase, N_1B, LISTS_1B)])) as Record<Phase, number>;
    rows.push({ id: champion.id, name: champion.name, role, old, next, raw1b, b1b: { ...raw1b }, overridden, emptyOld, emptyNew, empty1b });
  }
}

/** Normalizarea pe fază: maparea liniară a + b·raw, aleasă ca media și abaterea pe toate perechile să fie cele de acum
 *  (după clamp 0–10; câteva iterații corectează efectul clamp-ului). */
const mean = (values: number[]) => avg(values);
const sd = (values: number[]) => { const m = mean(values); return Math.sqrt(avg(values.map((v) => (v - m) ** 2))); };
const NORM: Record<Phase, { scale: number; offset: number; oldMean: number; oldSd: number; rawMean: number; rawSd: number }> = {} as never;
for (const phase of PHASES) {
  const oldValues = rows.map((row) => row.old[phase]);
  const raw = rows.map((row) => row.raw1b[phase]);
  const [oldMean, oldSd, rawMean, rawSd] = [mean(oldValues), sd(oldValues), mean(raw), sd(raw)];
  let scale = oldSd / rawSd;
  let offset = oldMean - scale * rawMean;
  for (let iteration = 0; iteration < 50; iteration += 1) {
    const mapped = raw.map((value) => clamp(offset + scale * value));
    scale *= oldSd / sd(mapped);
    const remapped = raw.map((value) => clamp(offset + scale * value));
    offset += oldMean - mean(remapped);
  }
  NORM[phase] = { scale, offset, oldMean, oldSd, rawMean, rawSd };
  for (const row of rows) row.b1b[phase] = clamp(offset + scale * row.raw1b[phase]);
}
/** După B6, codul (`scaling[faza].power`) trebuie să dea 1b, cu factorii rotunjiți din config. */
let codeMismatch = 0;
for (const row of rows) {
  const champion = champions.find((entry) => entry.id === row.id)!;
  const profile = getChampionRoleProfile(champion, row.role)!;
  for (const phase of PHASES) if (Math.abs(profile.scaling[phase].power - row.b1b[phase]) > 0.01) codeMismatch += 1;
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
  { label: "1b", get: (row: Row, phase: Phase) => row.b1b[phase] },
];
/** „La minim” = niciun atribut din offers al fazei (puterea iese doar din constantă, plus lanePressure în early). */
const atMinimum = (row: Row, phase: Phase, label: string) => (label === "acum" ? row.emptyOld[phase] : label === "1b" ? row.empty1b[phase] : row.emptyNew[phase]);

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

lines.push("", "## 1b. Pasul 1b: listele completate, N = 3, normalizat pe fază", "");
lines.push("Maparea pe fază `putere = clamp(offset + scale × raw)`, cu raw = formula nouă cu listele completate și N = 3.", "");
lines.push("| Faza | scale | offset | media acum | media 1b | sd acum | sd 1b | raw: media / sd | la minim (1b) |", "|---|---|---|---|---|---|---|---|---|");
const conditions: string[] = [];
for (const phase of PHASES) {
  const norm = NORM[phase];
  const mapped = rows.map((row) => row.b1b[phase]);
  const minCount = rows.filter((row) => row.empty1b[phase]).length;
  lines.push(`| ${phase} | ${norm.scale.toFixed(4)} | ${norm.offset.toFixed(4)} | ${f2(norm.oldMean)} | ${f2(mean(mapped))} | ${f2(norm.oldSd)} | ${f2(sd(mapped))} | ${f2(norm.rawMean)} / ${f2(norm.rawSd)} | ${minCount} (${pct(minCount / rows.length)}) |`);
  const limit = phase === "early" ? 0.1 : 0.05;
  conditions.push(`${minCount / rows.length < limit ? "✓" : "✗"} la minim ${phase} ${pct(minCount / rows.length)} (< ${pct(limit)})`);
  const okLevel = Math.abs(mean(mapped) - norm.oldMean) <= 0.05 && Math.abs(sd(mapped) - norm.oldSd) <= 0.05;
  conditions.push(`${okLevel ? "✓" : "✗"} nivel ${phase}: media ${f2(mean(mapped))} vs ${f2(norm.oldMean)}, sd ${f2(sd(mapped))} vs ${f2(norm.oldSd)} (±0,05)`);
}
for (const id of NOT_BOTTOM3) {
  for (const row of rows.filter((entry) => entry.id === id)) {
    const sorted = rows.filter((entry) => entry.role === row.role).map((entry) => ({ entry, value: avg(PHASES.map((phase) => entry.b1b[phase])) })).sort((a, b) => b.value - a.value);
    const rank = 1 + sorted.findIndex((item) => item.entry === row);
    conditions.push(`${rank <= sorted.length - 3 ? "✓" : "✗"} ${row.name} ${row.role}: locul ${rank}/${sorted.length} (media fazelor ${f2(avg(PHASES.map((phase) => row.b1b[phase])))})`);
  }
}
lines.push("", "Condițiile pentru trecerea la pasul 2:", "", ...conditions.map((line) => `- ${line}`));
lines.push("", `Perechi × faze unde codul (scaling.power) diferă de 1b cu peste 0,01: ${codeMismatch}.`);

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
