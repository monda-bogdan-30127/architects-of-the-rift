// Campionii jucătorilor noi (NEW_PLAYERS_2027): numără din Leaguepedia ce a jucat fiecare în 2025–2026
// și generează bestChampions + champion mastery, după regulile din NEW_PLAYERS_2027_DATA.md §3.
//
// Rulare, din folderul proiectului:  node scripts/fetch-new-player-champions.mjs
// Scrie:
//   scripts/out/new-player-champions.json   → numărătorile brute (jocuri / victorii pe campion, 2025 și 2026)
//   app/data/newPlayers2027Champions.ts      → newPlayers2027BestChampions + newPlayers2027MasteryOverrides
// Durează câteva minute (cererile sunt grupate câte 12 jucători; pauză 4 s; la rate limit așteaptă și reîncearcă).

import fs from "node:fs/promises";
import path from "node:path";

const API = "https://lol.fandom.com/api.php";
const UA = "ArchitectsOfTheRift-data/1.0 (personal fan project)";
const DELAY_MS = Number(process.env.PHOTO_DELAY_MS ?? 4000);

// [id, pagina pe Leaguepedia, rol, OVR din spec, bestChampions din spec (rezervă)]
const PLAYERS = [
  ["soboro", "Soboro", "top", 75, ["renekton", "jax", "ambessa", "jayce", "rumble"]],
  ["zest", "Zest (Kim Dong-min)", "top", 80, ["renekton", "jax", "ambessa", "gnar", "aatrox"]],
  ["adam", "Adam (Adam Maanane)", "top", 67, ["ksante", "sion", "ornn", "rumble", "renekton"]],
  ["kryze", "Kryze", "top", 68, ["renekton", "jax", "ambessa", "gnar", "aatrox"]],
  ["oscarinin", "Oscarinin", "top", 70, ["ksante", "sion", "ornn", "gwen", "gnar"]],
  ["thayger", "Thayger", "jungle", 69, ["jarvan-iv", "maokai", "sejuani", "wukong", "vi"]],
  ["daglas", "Daglas", "jungle", 66, ["jarvan-iv", "maokai", "sejuani", "wukong", "vi"]],
  ["zicssi", "Zicssi", "jungle", 64, ["xin-zhao", "vi", "wukong", "lee-sin", "nidalee"]],
  ["feisty", "Feisty", "mid", 76, ["ahri", "sylas", "yone", "azir", "akali"]],
  ["guti", "Guti (Moon Jeong-hwan)", "mid", 68, ["ahri", "sylas", "yone", "azir", "akali"]],
  ["fiesta", "FIESTA (An Hyeon-seo)", "mid", 70, ["ahri", "sylas", "yone", "azir", "akali"]],
  ["kamiloo", "Kamiloo", "mid", 64, ["sylas", "ahri", "yone", "taliyah", "akali"]],
  ["slowq", "SlowQ", "mid", 64, ["orianna", "azir", "taliyah", "ahri", "ryze"]],
  ["doggo", "Doggo", "adc", 77, ["kaisa", "ezreal", "lucian", "kalista", "varus"]],
  ["hype", "Hype (Byeon Jeong-hyeon)", "adc", 70, ["varus", "xayah", "aphelios", "kaisa", "jhin"]],
  ["harpoon", "HARPOON", "adc", 68, ["ezreal", "kaisa", "lucian", "varus", "draven"]],
  ["flakked", "Flakked", "adc", 68, ["ezreal", "kaisa", "lucian", "draven", "varus"]],
  ["3xa", "3XA", "adc", 64, ["kaisa", "ezreal", "lucian", "kalista", "varus"]],
  ["piero", "Piero (Kim Jung-hun)", "support", 67, ["lulu", "nami", "karma", "braum", "rakan"]],
  ["targamas", "Targamas", "support", 68, ["lulu", "nami", "karma", "braum", "rakan"]],
  ["stend", "Stend", "support", 64, ["nautilus", "rakan", "alistar", "neeko", "rell"]],
  ["frog", "Frog (Lee Min-hoi)", "top", 68, ["renekton", "jax", "ambessa", "jayce", "rumble"]],
  ["horder", "Horder", "top", 69, ["renekton", "jax", "ambessa", "gnar", "aatrox"]],
  ["zamudo", "Zamudo", "top", 68, ["renekton", "jax", "ambessa", "gnar", "aatrox"]],
  ["srtty", "Srtty", "top", 63, ["ksante", "sion", "ornn", "gwen", "gnar"]],
  ["armao", "Armao", "jungle", 64, ["maokai", "jarvan-iv", "sejuani", "vi", "xin-zhao"]],
  ["yukino", "Yukino", "jungle", 69, ["jarvan-iv", "maokai", "sejuani", "poppy", "xin-zhao"]],
  ["loki", "Loki (Lee Sang-min)", "mid", 77, ["sylas", "ahri", "yone", "akali", "taliyah"]],
  ["hwichan", "Hwichan", "mid", 66, ["sylas", "ahri", "yone", "akali", "taliyah"]],
  ["toasty", "Toasty", "mid", 63, ["sylas", "ahri", "yone", "akali", "taliyah"]],
  ["tactical", "Tactical", "adc", 76, ["ezreal", "kaisa", "lucian", "varus", "draven"]],
  ["yakkey", "Yakkey", "adc", 63, ["xayah", "varus", "aphelios", "jhin", "sivir"]],
  ["ackerman", "Ackerman (Gabriel Aparicio)", "support", 75, ["lulu", "nami", "karma", "braum", "rakan"]],
  ["zeyzal", "Zeyzal", "support", 67, ["lulu", "nami", "karma", "braum", "rakan"]],
  ["mixtsure", "Mixtsure", "support", 62, ["rakan", "nautilus", "alistar", "leona", "neeko"]],
  ["sharvel", "Sharvel", "jungle", 76, ["jarvan-iv", "maokai", "sejuani", "poppy", "xin-zhao"]],
  ["vincenzo", "Vincenzo (Ha Seung-min)", "jungle", 68, ["jarvan-iv", "maokai", "sejuani", "poppy", "xin-zhao"]],
  ["haetae", "Haetae", "top", 70, ["renekton", "jax", "ambessa", "gnar", "aatrox"]],
  ["calix", "Calix (Syun Hyun-bin)", "mid", 70, ["sylas", "ahri", "yone", "taliyah", "akali"]],
  ["cloud", "Cloud (Moon Hyeon-ho)", "support", 74, ["nautilus", "rakan", "alistar", "neeko", "rell"]],
  ["bluffing", "Bluffing", "support", 68, ["rakan", "nautilus", "alistar", "leona", "neeko"]],
  ["quantum", "Quantum (Son Jeong-hwan)", "support", 64, ["nami", "lulu", "karma", "bard", "rakan"]],
  ["zuian", "ZUIAN", "top", 85, ["sion", "ksante", "ornn", "renekton", "gnar"]],
  ["wenbo", "Wenbo (Yang Wen-Bo)", "top", 70, ["ksante", "sion", "ornn", "rumble", "renekton"]],
  ["beichuan", "Beichuan", "jungle", 70, ["vi", "xin-zhao", "wukong", "pantheon", "lee-sin"]],
  ["tyrion", "Tyrion", "jungle", 64, ["vi", "xin-zhao", "wukong", "naafiri", "nidalee"]],
  ["weiwei", "Weiwei", "jungle", 63, ["maokai", "jarvan-iv", "sejuani", "vi", "xin-zhao"]],
  ["nia", "Nia (Zou Guang-Lu)", "mid", 63, ["azir", "orianna", "taliyah", "galio", "ahri"]],
  ["sinian", "Sinian", "mid", 63, ["sylas", "ahri", "yone", "akali", "taliyah"]],
  ["lp", "LP", "adc", 70, ["ezreal", "kaisa", "lucian", "varus", "draven"]],
  ["photic", "Photic", "adc", 70, ["ezreal", "kaisa", "lucian", "draven", "varus"]],
  ["crisp", "Crisp", "support", 78, ["nami", "lulu", "karma", "renata-glasc", "braum"]],
  ["ming", "Ming (Shi Sen-Ming)", "support", 64, ["nami", "lulu", "karma", "renata-glasc", "braum"]],
  ["jwei", "Jwei", "support", 64, ["nami", "lulu", "karma", "bard", "rakan"]],
  ["carlsen", "Carlsen", "top", 64, ["jax", "renekton", "ambessa", "rumble", "aatrox"]],
  ["tao", "Tao (Xu Hongtao Alessandro)", "top", 62, ["renekton", "jax", "ambessa", "gnar", "aatrox"]],
  ["jool", "Jool", "mid", 64, ["ahri", "sylas", "yone", "azir", "akali"]],
  ["omon", "OMON", "mid", 64, ["ahri", "sylas", "yone", "leblanc", "taliyah"]],
  ["toffe", "Toffe", "mid", 63, ["sylas", "ahri", "yone", "akali", "taliyah"]],
  ["aetinoth", "Aetinoth", "adc", 67, ["kaisa", "ezreal", "lucian", "kalista", "varus"]],
  ["looki", "Looki", "adc", 63, ["ezreal", "kaisa", "lucian", "varus", "draven"]],
  ["cypher", "Cypher", "adc", 62, ["varus", "xayah", "aphelios", "kaisa", "jhin"]],
  ["ruep", "Ruep", "adc", 63, ["kaisa", "ezreal", "lucian", "kalista", "varus"]],
  ["myrtus", "Myrtus", "support", 64, ["lulu", "nami", "karma", "rakan", "braum"]],
  ["prime", "Prime (Olivier Payet)", "support", 62, ["rakan", "nautilus", "alistar", "poppy", "rell"]],
  ["carry", "Carry (Mustafa Selim Yılmaz)", "support", 63, ["nautilus", "rakan", "alistar", "neeko", "rell"]],
  ["thumb", "Thumb", "support", 61, ["nami", "lulu", "karma", "renata-glasc", "braum"]],
  ["nightslayer", "NightSlayer", "top", 64, ["renekton", "jax", "ambessa", "jayce", "rumble"]],
  ["kozi", "Kozi", "top", 64, ["jax", "renekton", "ambessa", "rumble", "aatrox"]],
  ["app", "APP", "top", 63, ["jax", "renekton", "ambessa", "aatrox", "rumble"]],
  ["th3antonio", "Th3Antonio", "top", 60, ["sion", "ksante", "ornn", "renekton", "gnar"]],
  ["pasameelcelo", "Pasameelcelo", "top", 60, ["renekton", "jax", "ambessa", "jayce", "rumble"]],
  ["13", "13", "adc", 63, ["kaisa", "ezreal", "lucian", "kalista", "varus"]],
  ["levy", "Levy", "adc", 62, ["kaisa", "ezreal", "lucian", "kalista", "varus"]]
];

// Campionii cei mai des notați pe fiecare rol în championMasteryOverrides.ts (pentru completarea C/D).
const ROLE_POOLS = {
  "top": [
    "ksante",
    "renekton",
    "jax",
    "sion",
    "ambessa",
    "rumble",
    "gwen",
    "malphite",
    "ornn",
    "poppy",
    "gnar",
    "jayce",
    "camille",
    "yorick",
    "aatrox",
    "gragas",
    "kennen",
    "olaf",
    "zaahen",
    "aurora",
    "galio",
    "vayne",
    "gangplank",
    "fiora",
    "udyr",
    "irelia",
    "chogath",
    "reksai",
    "kayle",
    "mordekaiser"
  ],
  "jungle": [
    "lee-sin",
    "maokai",
    "xin-zhao",
    "jarvan-iv",
    "nocturne",
    "vi",
    "wukong",
    "sejuani",
    "pantheon",
    "trundle",
    "viego",
    "skarner",
    "poppy",
    "naafiri",
    "lillia",
    "volibear",
    "nidalee",
    "zyra",
    "hecarim",
    "graves",
    "diana",
    "qiyana",
    "dr-mundo",
    "khazix",
    "brand",
    "ivern",
    "kindred",
    "aatrox",
    "udyr",
    "sylas"
  ],
  "mid": [
    "ahri",
    "orianna",
    "annie",
    "ryze",
    "viktor",
    "aurora",
    "lissandra",
    "galio",
    "akali",
    "cassiopeia",
    "taliyah",
    "azir",
    "sylas",
    "syndra",
    "hwei",
    "yone",
    "tristana",
    "twisted-fate",
    "leblanc",
    "anivia",
    "zoe",
    "yasuo",
    "aurelion-sol",
    "swain",
    "kassadin",
    "irelia",
    "vex",
    "locke",
    "mel",
    "veigar"
  ],
  "adc": [
    "jhin",
    "aphelios",
    "caitlyn",
    "corki",
    "ezreal",
    "kalista",
    "lucian",
    "senna",
    "varus",
    "zeri",
    "ashe",
    "sivir",
    "xayah",
    "kaisa",
    "yunara",
    "ziggs",
    "jinx",
    "miss-fortune",
    "smolder",
    "tristana",
    "samira",
    "kogmaw",
    "vayne",
    "draven",
    "mel",
    "twitch",
    "nilah",
    "syndra",
    "seraphine",
    "taliyah"
  ],
  "support": [
    "nami",
    "karma",
    "lulu",
    "rakan",
    "alistar",
    "bard",
    "braum",
    "leona",
    "rell",
    "nautilus",
    "thresh",
    "neeko",
    "renata-glasc",
    "milio",
    "seraphine",
    "shen",
    "tahm-kench",
    "blitzcrank",
    "poppy",
    "yuumi",
    "lux",
    "camille",
    "pyke",
    "senna",
    "maokai",
    "heimerdinger",
    "elise",
    "taric",
    "morgana",
    "soraka"
  ]
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function api(params, attempt = 1) {
  await sleep(DELAY_MS);
  const res = await fetch(`${API}?${new URLSearchParams({ format: "json", ...params })}`, { headers: { "User-Agent": UA } });
  const json = await res.json().catch(() => ({}));
  if (json.error) {
    if (/rate ?limit/i.test(json.error.info ?? json.error.code ?? "") && attempt <= 8) {
      const wait = 20000 * attempt;
      console.log(`   rate limit, aștept ${wait / 1000}s…`);
      await sleep(wait);
      return api(params, attempt + 1);
    }
    throw new Error(json.error.info ?? JSON.stringify(json.error));
  }
  return json;
}
const esc = (s) => s.replace(/"/g, '\\"');
const chunks = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, k) => arr.slice(k * n, k * n + n));

/** Numele de campion din Leaguepedia → id-ul din joc ("Kai'Sa" → "kaisa", "Jarvan IV" → "jarvan-iv"). */
const toId = (name) => name.toLowerCase().replace(/ & willump/, "").replace(/['.]/g, "").trim().replace(/\s+/g, "-");

async function validChampionIds() {
  const dir = "app/data/champions";
  const ids = new Set();
  for (const f of await fs.readdir(dir)) {
    if (!f.endsWith(".ts") || f.startsWith("_")) continue;
    const m = (await fs.readFile(path.join(dir, f), "utf8")).match(/\bid:\s*"([^"]+)"/);
    if (m) ids.add(m[1]);
  }
  return ids;
}

/** id → rolurile campionului (din app/data/champions/*.ts). */
async function championRoles() {
  const dir = "app/data/champions";
  const roles = new Map();
  for (const f of await fs.readdir(dir)) {
    if (!f.endsWith(".ts") || f.startsWith("_")) continue;
    const src = await fs.readFile(path.join(dir, f), "utf8");
    const id = src.match(/\bid:\s*"([^"]+)"/)?.[1];
    const r = src.match(/\broles:\s*\[([^\]]*)\]/)?.[1];
    if (id) roles.set(id, r ? [...r.matchAll(/"([^"]+)"/g)].map((m) => m[1]) : []);
  }
  return roles;
}

async function fetchCounts() {
  // counts[pagină cu litere mici][championName] = { g26, w26, g25, w25 }
  // Leaguepedia potrivește Link fără să țină cont de majuscule (ex. "SinIan" vs "Sinian"),
  // așa că totul se adună pe cheia cu litere mici.
  const counts = {};
  const pages = PLAYERS.map((p) => p[1]);
  for (const [from, to, key] of [["2026-01-01", "2027-01-01", "26"], ["2025-01-01", "2026-01-01", "25"]]) {
    for (const group of chunks(pages, 12)) {
      const where = `ScoreboardPlayers.Link IN (${group.map((p) => `"${esc(p)}"`).join(",")}) AND ScoreboardPlayers.DateTime_UTC >= "${from}" AND ScoreboardPlayers.DateTime_UTC < "${to}"`;
      for (let offset = 0; ; offset += 500) {
        const j = await api({
          action: "cargoquery", tables: "ScoreboardPlayers", limit: "500", offset: String(offset), where,
          fields: "ScoreboardPlayers.Link=L,ScoreboardPlayers.Champion=C,ScoreboardPlayers.PlayerWin=W,COUNT(*)=N",
          group_by: "ScoreboardPlayers.Link,ScoreboardPlayers.Champion,ScoreboardPlayers.PlayerWin",
        });
        const rows = (j.cargoquery ?? []).map((r) => r.title);
        for (const r of rows) {
          const c = ((counts[String(r.L).toLowerCase()] ??= {})[r.C] ??= { g26: 0, w26: 0, g25: 0, w25: 0 });
          const n = Number(r.N) || 0;
          c[`g${key}`] += n;
          if (r.W === "Yes") c[`w${key}`] += n;
        }
        console.log(`   ${key === "26" ? "2026" : "2025"}: ${group.length} jucători, ${rows.length} rânduri`);
        if (rows.length < 500) break;
      }
    }
  }
  return counts;
}

/**
 * Câte S și câte A primește un jucător nou, după OVR (NEW_PLAYERS_2027_DATA.md §3.2).
 * Sunt valorile tipice ale jucătorilor existenți după plafonare, nu maximul din masteryABudget,
 * ca jucătorii noi să nu stea toți la plafon.
 */
function quota(ovr) {
  if (ovr < 60) return { s: 0, a: 0 };
  if (ovr < 65) return { s: 0, a: 1 };
  if (ovr < 70) return { s: 0, a: 2 };
  if (ovr < 75) return { s: 0, a: 3 };
  if (ovr < 78) return { s: 0, a: 3 };
  if (ovr <= 80) return { s: 0, a: 4 };
  if (ovr < 85) return { s: 1, a: 4 };
  return { s: 2, a: 5 };
}

const valid = await validChampionIds();
const roles = await championRoles();
console.log(`Campioni în joc: ${valid.size}. Jucători: ${PLAYERS.length}.`);
const counts = await fetchCounts();
await fs.mkdir("scripts/out", { recursive: true });
await fs.writeFile("scripts/out/new-player-champions.json", JSON.stringify(counts, null, 2));

const best = {};
const mastery = {};
const report = [];
const summary = [];
for (const [id, page, role, ovr, fallbackBest] of PLAYERS) {
  const raw = counts[page.toLowerCase()] ?? {};
  const all = Object.entries(raw)
    .map(([name, s]) => {
      const G = s.g26 + 0.5 * s.g25;
      const W = s.w26 + 0.5 * s.w25;
      return { id: toId(name), name, s, G, wr: G > 0 ? W / G : 0 };
    })
    .filter((c) => {
      if (valid.has(c.id)) return true;
      if (c.G >= 2) report.push(`${id}: ${c.name} nu există în joc, ignorat`);
      return false;
    })
    .sort((a, b) => b.G - a.G);
  const onRole = (c) => (roles.get(c.id) ?? []).includes(role);
  const mine = all.filter(onRole);
  // Campionii de pe alt rol (ex. Vi la un top laner) intră doar în mastery, maxim B, și doar de la 3 jocuri.
  const offRole = all.filter((c) => !onRole(c) && c.G >= 3);

  const q = quota(ovr);
  const grades = {};
  let sLeft = q.s;
  let aLeft = q.a;
  mine.forEach((c, i) => {
    const qualifiesA = (c.G >= 6 && c.wr >= 0.45) || c.G >= 10;
    if (sLeft > 0 && i < 3 && c.s.g26 >= 8 && c.wr >= 0.6) { grades[c.id] = "S"; sLeft--; }
    else if (qualifiesA && aLeft > 0) { grades[c.id] = "A"; aLeft--; }
    else if (qualifiesA || c.G >= 3) grades[c.id] = "B";
    else grades[c.id] = "C";
  });
  for (const c of offRole) if (!(c.id in grades)) grades[c.id] = "B";

  // Fără date deloc: primii 5 din bestChampions-ul din spec devin B (nu inventăm A).
  if (all.length === 0) {
    for (const c of fallbackBest) if (valid.has(c)) grades[c] = "B";
    report.push(`${id}: nicio partidă găsită pe Leaguepedia (${page}); mastery din rezervă`);
  }
  // Completare: cel puțin 25 de intrări, din campionii obișnuiți ai rolului.
  for (const [i, champ] of ROLE_POOLS[role].entries()) {
    if (Object.keys(grades).length >= 25) break;
    if (!(champ in grades)) grades[champ] = i < 15 ? "C" : "D";
  }
  mastery[id] = grades;

  // bestChampions: doar campioni de pe rolul jucătorului, jucați de cel puțin 2 ori.
  const top = mine.filter((c) => c.G >= 2).slice(0, 5).map((c) => c.id);
  for (const c of fallbackBest) {
    if (top.length < 5 && !top.includes(c) && valid.has(c) && (roles.get(c) ?? []).includes(role)) top.push(c);
  }
  best[id] = top;
  const nS = Object.values(grades).filter((g) => g === "S").length;
  const nA = Object.values(grades).filter((g) => g === "A").length;
  summary.push(`${id} (${ovr}): ${nS} S, ${nA} A, ${Object.keys(grades).length} intrări`);
  console.log(`✓ ${id}: ${all.length} campioni jucați → best [${top.join(", ")}] · ${nS} S, ${nA} A`);
}

const header = `// GENERAT de scripts/fetch-new-player-champions.mjs din Leaguepedia (ScoreboardPlayers, 2025–2026).
// Nu edita de mână: rulează scriptul din nou. Regulile: NEW_PLAYERS_2027_DATA.md §3.
import type { ChampionMasteryOverrides } from "../types/championMastery";
`;
const body = `
export const newPlayers2027BestChampions: Record<string, string[]> = ${JSON.stringify(best, null, 2)};

export const newPlayers2027MasteryOverrides: ChampionMasteryOverrides = ${JSON.stringify(mastery, null, 2)} as ChampionMasteryOverrides;
`;
await fs.writeFile("app/data/newPlayers2027Champions.ts", header + body);
await fs.writeFile("scripts/out/new-player-champions-summary.txt", summary.join("\n") + "\n");
console.log(`\nScris app/data/newPlayers2027Champions.ts (${Object.keys(mastery).length} jucători).`);
console.log("Rezumat S/A pe jucător: scripts/out/new-player-champions-summary.txt");
if (report.length) console.log("\nDe verificat:\n  " + report.join("\n  "));
