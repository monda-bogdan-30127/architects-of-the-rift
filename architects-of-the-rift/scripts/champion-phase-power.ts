// PLAYTEST_2 B6: verifică normalizarea puterii campionilor pe faze (`championPhasePower` în draftThinkingConfig).
//
//   npx tsx scripts/champion-phase-power.ts          verificare (în `npm run check`): media și abaterea pe toate perechile
//                                                    campion–rol, pe fiecare fază, egale cu `target` în ±0,05
//   npx tsx scripts/champion-phase-power.ts --fit    recalculează `normalization` (scale / offset) pentru datele de acum
//
// Factorii sunt constante în config, nu se recalculează la pornire. Dacă datele campionilor se schimbă, verificarea poate
// pica: rulează --fit și copiază valorile în config (schimbă simularea, deci cu calibrare și `baselines:update`).

import { champions } from "@/app/data/champions";
import { getChampionRoleProfile, getRawChampionPhasePower } from "@/app/draft-engine/championProfileSystem";
import { DRAFT_THINKING_CONFIG } from "@/app/draft-engine/draftThinkingConfig";

const CFG = DRAFT_THINKING_CONFIG.championPhasePower;
const PHASES = ["early", "mid", "late"] as const;
const TOLERANCE = 0.05;
const clamp = (value: number) => Math.max(CFG.powerMin, Math.min(10, value));
const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
const sd = (values: number[]) => {
  const m = mean(values);
  return Math.sqrt(mean(values.map((value) => (value - m) ** 2)));
};

const pairs = champions.flatMap((champion) => champion.roles.map((role) => ({ champion, role })));
let failed = false;

if (process.argv.includes("--fit")) {
  console.log(`${pairs.length} perechi campion–rol. normalization:`);
  for (const phase of PHASES) {
    const raw = pairs.map(({ champion, role }) => getRawChampionPhasePower(champion, role, phase));
    const { mean: targetMean, sd: targetSd } = CFG.target[phase];
    let scale = targetSd / sd(raw);
    let offset = targetMean - scale * mean(raw);
    // Clamp-ul la powerMin–10 mută puțin media și abaterea: câteva iterații le readuc la țintă.
    for (let iteration = 0; iteration < 50; iteration += 1) {
      scale *= targetSd / sd(raw.map((value) => clamp(offset + scale * value)));
      offset += targetMean - mean(raw.map((value) => clamp(offset + scale * value)));
    }
    console.log(`  ${phase}: { scale: ${scale.toFixed(4)}, offset: ${offset.toFixed(4)} },`);
  }
} else {
  for (const phase of PHASES) {
    const values = pairs.map(({ champion, role }) => getChampionRoleProfile(champion, role)!.scaling[phase].power);
    const [m, s] = [mean(values), sd(values)];
    const { mean: targetMean, sd: targetSd } = CFG.target[phase];
    const ok = Math.abs(m - targetMean) <= TOLERANCE && Math.abs(s - targetSd) <= TOLERANCE;
    if (!ok) failed = true;
    console.log(`${ok ? "ok  " : "FAIL"} ${phase}: media ${m.toFixed(3)} (țintă ${targetMean}), abaterea ${s.toFixed(3)} (țintă ${targetSd})`);
  }
  if (failed) {
    console.error("Normalizarea puterii pe faze nu mai corespunde datelor: rulează `npx tsx scripts/champion-phase-power.ts --fit`.");
    process.exit(1);
  }
}
