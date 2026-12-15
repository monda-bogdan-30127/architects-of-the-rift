// `npm test` (CLEANUP §1): draft-scenarios, amprenta simulării și hash-ul pe mai multe split-uri, ultimele două comparate
// cu referințele versionate din scripts/baselines/, plus determinismul Spirit-ului (SPIRIT_VOLATILITY §10.3). Rulează în
// paralel, fiecare în procesul lui.
//
//   npm test                    → pică la orice diferență și arată primele linii diferite
//   npm run baselines:update    → rescrie referințele (doar la o schimbare INTENȚIONATĂ de simulare, în același commit,
//                                 cu motivul în mesajul de commit)

import { spawn } from "child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

const update = process.argv.includes("--update");
const baselineDir = join("scripts", "baselines");
const fingerprintBaseline = join(baselineDir, "sim-fingerprint.txt");
const multiSplitBaseline = join(baselineDir, "multi-split-hash.txt");
const workDir = mkdtempSync(join(tmpdir(), "rift-test-"));
const MAX_DIFF_LINES = 10;

type Run = { code: number; output: string; seconds: number };

function runScript(script: string, args: string[] = []): Promise<Run> {
  const started = Date.now();
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["--import", "tsx", script, ...args], { stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("close", (code) => resolve({ code: code ?? 1, output, seconds: (Date.now() - started) / 1000 }));
  });
}

const tail = (text: string, lines: number) => text.trimEnd().split("\n").slice(-lines).join("\n");

// Primele linii diferite între două texte, ca „- referință / + acum”.
function firstDifferences(expected: string, actual: string): string[] {
  const a = expected.trimEnd().split("\n");
  const b = actual.trimEnd().split("\n");
  const out: string[] = [];
  let total = 0;
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    if (a[i] === b[i]) continue;
    total += 1;
    if (out.length < MAX_DIFF_LINES) out.push(`  line ${i + 1}\n    - ${a[i] ?? "(missing)"}\n    + ${b[i] ?? "(missing)"}`);
  }
  if (total) out.unshift(`  ${total} of ${Math.max(a.length, b.length)} lines differ${total > MAX_DIFF_LINES ? ` (first ${MAX_DIFF_LINES} shown)` : ""}:`);
  return out;
}

function readBaseline(file: string): string | null {
  try {
    return readFileSync(file, "utf8").replace(/\r\n/g, "\n");
  } catch {
    return null;
  }
}

async function main() {
  const fingerprintOut = join(workDir, "sim-fingerprint.txt");
  const [scenarios, fingerprint, multiSplit, spiritDeterminism] = await Promise.all([
    update ? Promise.resolve<Run | null>(null) : runScript("scripts/draft-scenarios.ts"),
    runScript("scripts/sim-fingerprint.ts", ["--out", fingerprintOut]),
    runScript("scripts/multi-split-hash.ts"),
    update ? Promise.resolve<Run | null>(null) : runScript("scripts/spirit-determinism.ts"),
  ]);

  const failures: string[] = [];

  // 1. Scenariile: codul de ieșire al scriptului (known issue-urile nu blochează).
  if (scenarios) {
    const summary = scenarios.output.match(/^\d+\/\d+ scenarii trec.*$/m)?.[0] ?? "(no summary line)";
    console.log(`draft-scenarios: ${summary} · ${scenarios.seconds.toFixed(0)}s`);
    if (scenarios.code !== 0) {
      const failed = scenarios.output.split("\n").filter((line, i, all) => line.startsWith("FAIL") || all[i - 1]?.startsWith("FAIL"));
      failures.push(`draft-scenarios failed:\n${failed.join("\n") || tail(scenarios.output, 20)}`);
    }
  }

  // 2. Amprenta simulării.
  if (fingerprint.code !== 0) {
    failures.push(`sim-fingerprint crashed:\n${tail(fingerprint.output, 20)}`);
  } else {
    const now = readFileSync(fingerprintOut, "utf8");
    console.log(`sim-fingerprint: ${now.trimEnd().split("\n").length} games · ${fingerprint.seconds.toFixed(0)}s`);
    if (update) {
      writeFileSync(fingerprintBaseline, now);
    } else {
      const base = readBaseline(fingerprintBaseline);
      const diff = base === null ? [`  missing ${fingerprintBaseline}: run npm run baselines:update`] : firstDifferences(base, now);
      if (diff.length) failures.push(`sim-fingerprint differs from ${fingerprintBaseline}:\n${diff.join("\n")}`);
    }
  }

  // 3. Hash-ul pe mai multe split-uri: doar linia cu hash-ul (restul ieșirii sunt mărimi, informative).
  const hashLine = multiSplit.output.match(/^multi-split hash \((\d+) splits\): ([0-9a-f]+)/m);
  if (multiSplit.code !== 0 || !hashLine) {
    failures.push(`multi-split-hash crashed:\n${tail(multiSplit.output, 20)}`);
  } else {
    const now = `multi-split hash (${hashLine[1]} splits): ${hashLine[2]}\n`;
    console.log(`multi-split-hash: ${hashLine[2]} · ${multiSplit.seconds.toFixed(0)}s`);
    if (update) {
      writeFileSync(multiSplitBaseline, now);
    } else {
      const base = readBaseline(multiSplitBaseline);
      const diff = base === null ? [`  missing ${multiSplitBaseline}: run npm run baselines:update`] : firstDifferences(base, now);
      if (diff.length) failures.push(`multi-split-hash differs from ${multiSplitBaseline}:\n${diff.join("\n")}`);
    }
  }

  // 4. SPIRIT_VOLATILITY §10.3: aceeași serie, reluată din aceeași stare, dă aceleași evenimente de Spirit.
  if (spiritDeterminism) {
    console.log(`${spiritDeterminism.output.trim().split("\n").pop()} · ${spiritDeterminism.seconds.toFixed(0)}s`);
    if (spiritDeterminism.code !== 0) failures.push(`spirit-determinism failed:\n${tail(spiritDeterminism.output, 20)}`);
  }

  rmSync(workDir, { recursive: true, force: true });
  if (update) {
    console.log(`\nbaselines updated in ${baselineDir}. Commit them with the change, and say why in the commit message.`);
    if (failures.length) console.error(`\n${failures.join("\n\n")}`);
  } else if (failures.length) {
    console.error(`\nFAILED\n\n${failures.join("\n\n")}\n\nIf the change to the simulation is intentional: npm run baselines:update, in the same commit.`);
  } else {
    console.log("\nall tests pass");
  }
  process.exitCode = failures.length ? 1 : 0;
}

mkdirSync(baselineDir, { recursive: true });
void main();
