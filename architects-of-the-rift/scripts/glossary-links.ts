// ONBOARDING §5.2 — fiecare legătură spre glosar duce la un termen care există, rulat de `npm run check`:
//   - `seeAlso` din glosar; id-uri unice; `short` ≤ 140 de caractere;
//   - fiecare `<InfoTip term="…">` din app/ și components/ (literal; un `term={…}` calculat trebuie să fie în
//     DYNAMIC_TERM_SOURCES, verificat aparte);
//   - fiecare sfat din app/data/onboardingTips.ts: termenii lui, `<CoachMarks tip="…">` din cod și ancorele
//     `data-coach` ale pașilor.
//   npx tsx scripts/glossary-links.ts

import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";
import { GLOSSARY, getGlossaryEntry, traitGlossaryId } from "@/app/data/glossary";
import { PLAYER_TRAIT_IDS } from "@/app/types/playerTraits";
import { INTERNATIONAL_FORMATS } from "@/app/data/internationalFormats";
import { ONBOARDING_TIPS } from "@/app/data/onboardingTips";

const INTERNATIONAL_IDS = Object.keys(INTERNATIONAL_FORMATS);

/** `term={…}` calculate, acceptate: id-urile lor sunt verificate mai jos (toate trait-urile au intrare). */
const DYNAMIC_TERMS = new Set<string>(["traitGlossaryId(trait.id)", "traitGlossaryId(id)", "term", "tip"]);

const failures: string[] = [];
const check = (name: string, ok: boolean) => {
  if (!ok) failures.push(name);
};

const ids = new Set<string>();
for (const entry of GLOSSARY) {
  check(`duplicate id ${entry.id}`, !ids.has(entry.id));
  ids.add(entry.id);
  check(`${entry.id}: short over 140 chars (${entry.short.length})`, entry.short.length <= 140);
  check(`${entry.id}: empty long text`, entry.long.length > 0);
  for (const target of entry.seeAlso ?? []) check(`${entry.id}: seeAlso ${target} missing`, Boolean(getGlossaryEntry(target)));
}
for (const id of PLAYER_TRAIT_IDS) check(`trait ${id} missing from the glossary`, Boolean(getGlossaryEntry(traitGlossaryId(id))));
// `term={term}` (FormatDetails): formatul ligii și fiecare turneu internațional.
for (const id of ["league-format", ...INTERNATIONAL_IDS]) check(`format term ${id} missing from the glossary`, Boolean(getGlossaryEntry(id)));

// InfoTip-urile din cod.
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}
let infoTips = 0;
const usedTips = new Map<string, number>();
/** Rândurile care pomenesc o ancoră (`data-coach=…`, `coach={…}`): ancora unui pas trebuie să apară ca literal într-unul. */
const coachLines: string[] = [];
for (const file of [...walk("app"), ...walk("components")]) {
  const source = readFileSync(file, "utf8");
  for (const match of source.matchAll(/<CoachMarks\b[^>]*?\btip="([^"]+)"/g)) usedTips.set(match[1], (usedTips.get(match[1]) ?? 0) + 1);
  for (const line of source.split("\n")) if (/\b(data-coach|coach)=/.test(line)) coachLines.push(line);
  for (const match of source.matchAll(/<InfoTip\b[^>]*?\bterm=(?:"([^"]+)"|\{([^}]+)\})/g)) {
    infoTips += 1;
    if (match[1]) check(`${file}: InfoTip term "${match[1]}" missing`, Boolean(getGlossaryEntry(match[1])));
    else check(`${file}: InfoTip with a computed term (${match[2]}) not listed in glossary-links.ts`, DYNAMIC_TERMS.has(match[2].trim()));
  }
  // `term={tip}`: tip-urile sunt literale în configurația coloanelor (`tip: "roster-points"`).
  if (/<InfoTip\b[^>]*\bterm=\{tip\}/.test(source)) {
    for (const match of source.matchAll(/\btip: "([^"]+)"/g)) check(`${file}: column tip "${match[1]}" missing`, Boolean(getGlossaryEntry(match[1])));
  }
}

// Sfaturile (ONBOARDING §3).
for (const tip of ONBOARDING_TIPS) {
  for (const term of tip.terms) check(`tip ${tip.id}: term ${term} missing`, Boolean(getGlossaryEntry(term)));
  check(`tip ${tip.id}: no <CoachMarks tip="${tip.id}"> in the code (or more than one)`, usedTips.get(tip.id) === 1);
  for (const step of tip.steps) {
    if (step.anchor) check(`tip ${tip.id}: anchor ${step.anchor} not found as data-coach`, coachLines.some((line) => line.includes(`"${step.anchor}"`)));
  }
}
for (const id of usedTips.keys()) check(`<CoachMarks tip="${id}"> has no entry in onboardingTips.ts`, ONBOARDING_TIPS.some((tip) => tip.id === id));

if (failures.length) {
  console.error(`glossary-links: ${failures.length} failure(s)\n  ${failures.join("\n  ")}`);
  process.exit(1);
}
console.log(`glossary-links: ok (${GLOSSARY.length} terms, ${infoTips} InfoTips, ${ONBOARDING_TIPS.length} tips)`);
