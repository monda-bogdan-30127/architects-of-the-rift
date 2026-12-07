// Descarcă pozele jucătorilor noi (NEW_PLAYERS_2027) de pe Leaguepedia și le salvează ca .webp.
//
// Serverul de imagini al Leaguepedia (static.wikia.nocookie.net) refuză (HTTP 403) descărcările automate, deci
// pozele se salvează de mână, din browser. Scriptul face restul:
//
//   node scripts/fetch-player-photos.mjs --list       → caută pe Leaguepedia (prin API) poza fiecărui jucător
//                                                       și scrie photos-todo.html: link-uri de deschis în browser
//   (salvezi fiecare poză în photos-raw/ cu numele <id>.png, cum scrie în pagină)
//   node scripts/fetch-player-photos.mjs --convert    → transformă photos-raw/<id>.* în .webp la locul potrivit
//
//   --only zest,cloud   doar câțiva jucători;   --force   suprascrie pozele existente la --convert
//
// Folosește `sharp` (vine deja cu Next.js). Leaguepedia limitează cererile, deci scriptul merge încet
// (~3 secunde între cereri; la „ratelimited” așteaptă și reîncearcă). Pentru ~145 de jucători: ~15 minute.
// Poza aleasă: imaginea din infobox-ul jucătorului (Players.Image); dacă lipsește, cea mai nouă din PlayerImages.

import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const API = "https://lol.fandom.com/api.php";
const UA = "ArchitectsOfTheRift-photo-fetcher/1.0 (personal fan project)";
const WIDTH = 250; // pozele existente au ~220–250 px lățime
const DELAY_MS = Number(process.env.PHOTO_DELAY_MS ?? 3000);

// [id, pagina de pe Leaguepedia, fișierul de ieșire]
const PLAYERS = [
  ["13", "13", "public/players/free-agents/13.webp"],
  ["3xa", "3XA", "public/players/free-agents/3xa.webp"],
  ["ackerman", "Ackerman (Gabriel Aparicio)", "public/players/free-agents/ackerman.webp"],
  ["adam", "Adam (Adam Maanane)", "public/players/free-agents/adam.webp"],
  ["armao", "Armao", "public/players/free-agents/armao.webp"],
  ["daglas", "Daglas", "public/players/free-agents/daglas.webp"],
  ["doggo", "Doggo", "public/players/free-agents/doggo.webp"],
  ["feisty", "Feisty", "public/players/free-agents/feisty.webp"],
  ["fiesta", "FIESTA (An Hyeon-seo)", "public/players/free-agents/fiesta.webp"],
  ["flakked", "Flakked", "public/players/free-agents/flakked.webp"],
  ["frog", "Frog (Lee Min-hoi)", "public/players/free-agents/frog.webp"],
  ["guti", "Guti (Moon Jeong-hwan)", "public/players/free-agents/guti.webp"],
  ["haetae", "Haetae", "public/players/free-agents/haetae.webp"],
  ["harpoon", "HARPOON", "public/players/free-agents/harpoon.webp"],
  ["horder", "Horder", "public/players/free-agents/horder.webp"],
  ["hwichan", "Hwichan", "public/players/free-agents/hwichan.webp"],
  ["hype", "Hype (Byeon Jeong-hyeon)", "public/players/free-agents/hype.webp"],
  ["kamiloo", "Kamiloo", "public/players/free-agents/kamiloo.webp"],
  ["kryze", "Kryze", "public/players/free-agents/kryze.webp"],
  ["loki", "Loki (Lee Sang-min)", "public/players/free-agents/loki.webp"],
  ["mixtsure", "Mixtsure", "public/players/free-agents/mixtsure.webp"],
  ["oscarinin", "Oscarinin", "public/players/free-agents/oscarinin.webp"],
  ["phymini", "PhyMini", "public/players/free-agents/phymini.webp"],
  ["piero", "Piero (Kim Jung-hun)", "public/players/free-agents/piero.webp"],
  ["sharvel", "Sharvel", "public/players/free-agents/sharvel.webp"],
  ["slowq", "SlowQ", "public/players/free-agents/slowq.webp"],
  ["soboro", "Soboro", "public/players/free-agents/soboro.webp"],
  ["srtty", "Srtty", "public/players/free-agents/srtty.webp"],
  ["stend", "Stend", "public/players/free-agents/stend.webp"],
  ["tactical", "Tactical", "public/players/free-agents/tactical.webp"],
  ["targamas", "Targamas", "public/players/free-agents/targamas.webp"],
  ["thayger", "Thayger", "public/players/free-agents/thayger.webp"],
  ["toasty", "Toasty", "public/players/free-agents/toasty.webp"],
  ["vincenzo", "Vincenzo (Ha Seung-min)", "public/players/free-agents/vincenzo.webp"],
  ["yakkey", "Yakkey", "public/players/free-agents/yakkey.webp"],
  ["yukino", "Yukino", "public/players/free-agents/yukino.webp"],
  ["zamudo", "Zamudo", "public/players/free-agents/zamudo.webp"],
  ["zest", "Zest (Kim Dong-min)", "public/players/free-agents/zest.webp"],
  ["zeyzal", "Zeyzal", "public/players/free-agents/zeyzal.webp"],
  ["zicssi", "Zicssi", "public/players/free-agents/zicssi.webp"],
  ["aetinoth", "Aetinoth", "public/players/free-agents/aetinoth.webp"],
  ["app", "APP", "public/players/free-agents/app.webp"],
  ["beichuan", "Beichuan", "public/players/free-agents/beichuan.webp"],
  ["bluffing", "Bluffing", "public/players/free-agents/bluffing.webp"],
  ["calix", "Calix (Syun Hyun-bin)", "public/players/free-agents/calix.webp"],
  ["carlsen", "Carlsen", "public/players/free-agents/carlsen.webp"],
  ["carry", "Carry (Mustafa Selim Yılmaz)", "public/players/free-agents/carry.webp"],
  ["cloud", "Cloud (Moon Hyeon-ho)", "public/players/free-agents/cloud.webp"],
  ["crisp", "Crisp", "public/players/free-agents/crisp.webp"],
  ["cypher", "Cypher", "public/players/free-agents/cypher.webp"],
  ["jool", "Jool", "public/players/free-agents/jool.webp"],
  ["jwei", "Jwei", "public/players/free-agents/jwei.webp"],
  ["kozi", "Kozi", "public/players/free-agents/kozi.webp"],
  ["looki", "Looki", "public/players/free-agents/looki.webp"],
  ["lp", "LP", "public/players/free-agents/lp.webp"],
  ["ming", "Ming (Shi Sen-Ming)", "public/players/free-agents/ming.webp"],
  ["myrtus", "Myrtus", "public/players/free-agents/myrtus.webp"],
  ["nia", "Nia (Zou Guang-Lu)", "public/players/free-agents/nia.webp"],
  ["nightslayer", "NightSlayer", "public/players/free-agents/nightslayer.webp"],
  ["niqkl", "Niqkl", "public/players/free-agents/niqkl.webp"],
  ["oleg", "Oleg (Oleg Karkachev)", "public/players/free-agents/oleg.webp"],
  ["omon", "OMON", "public/players/free-agents/omon.webp"],
  ["panda", "Panda (Hamza Siala)", "public/players/free-agents/panda.webp"],
  ["pasameelcelo", "Pasameelcelo", "public/players/free-agents/pasameelcelo.webp"],
  ["photic", "Photic", "public/players/free-agents/photic.webp"],
  ["prime", "Prime (Olivier Payet)", "public/players/free-agents/prime.webp"],
  ["quantum", "Quantum (Son Jeong-hwan)", "public/players/free-agents/quantum.webp"],
  ["ruep", "Ruep", "public/players/free-agents/ruep.webp"],
  ["sinian", "Sinian", "public/players/free-agents/sinian.webp"],
  ["tao", "Tao (Xu Hongtao Alessandro)", "public/players/free-agents/tao.webp"],
  ["th3antonio", "Th3Antonio", "public/players/free-agents/th3antonio.webp"],
  ["thumb", "Thumb", "public/players/free-agents/thumb.webp"],
  ["toffe", "Toffe", "public/players/free-agents/toffe.webp"],
  ["tyrion", "Tyrion", "public/players/free-agents/tyrion.webp"],
  ["weiwei", "Weiwei", "public/players/free-agents/weiwei.webp"],
  ["wenbo", "Wenbo (Yang Wen-Bo)", "public/players/free-agents/wenbo.webp"],
  ["xiaofang", "Xiaofang", "public/players/free-agents/xiaofang.webp"],
  ["xns", "XnS", "public/players/free-agents/xns.webp"],
  ["zoelys", "Zoelys", "public/players/free-agents/zoelys.webp"],
  ["zuian", "ZUIAN", "public/players/free-agents/zuian.webp"],
  ["achael", "Achael", "public/players/free-agents/achael.webp"],
  ["adrianlaneitor", "Adrianlaneitor", "public/players/free-agents/adrianlaneitor.webp"],
  ["andariel", "ANDARIEL", "public/players/free-agents/andariel.webp"],
  ["attila", "Attila", "public/players/free-agents/attila.webp"],
  ["bluerzor", "Bluerzor", "public/players/free-agents/bluerzor.webp"],
  ["buddy", "Buddy (Song Jae-hyuk)", "public/players/free-agents/buddy.webp"],
  ["clark", "Clark (Kim Hee-soo)", "public/players/free-agents/clark.webp"],
  ["dyenn", "Dyenn", "public/players/free-agents/dyenn.webp"],
  ["enoch", "Enoch", "public/players/free-agents/enoch.webp"],
  ["escik", "ESCIK", "public/players/free-agents/escik.webp"],
  ["exofeng", "Exofeng", "public/players/free-agents/exofeng.webp"],
  ["flint", "Flint (Yoo Beom-gun)", "public/players/free-agents/flint.webp"],
  ["fresskowy", "Fresskowy", "public/players/free-agents/fresskowy.webp"],
  ["fun-k3y", "Fun K3y", "public/players/free-agents/fun-k3y.webp"],
  ["hydra", "Hydra (Raúl Moreno Valero)", "public/players/free-agents/hydra.webp"],
  ["ilevi", "ILEVI", "public/players/free-agents/ilevi.webp"],
  ["ivama", "Ivama", "public/players/free-agents/ivama.webp"],
  ["jnx", "JNX", "public/players/free-agents/jnx.webp"],
  ["kaii", "Kaii", "public/players/free-agents/kaii.webp"],
  ["lurox", "Lurox", "public/players/free-agents/lurox.webp"],
  ["markoon", "Markoon", "public/players/free-agents/markoon.webp"],
  ["mercy9", "Mercy9", "public/players/free-agents/mercy9.webp"],
  ["midnight", "Midnight", "public/players/free-agents/midnight.webp"],
  ["nexus", "Nexus (Lee Seung-woo)", "public/players/free-agents/nexus.webp"],
  ["passzi", "Passzi", "public/players/free-agents/passzi.webp"],
  ["pegaso", "Pegaso", "public/players/free-agents/pegaso.webp"],
  ["powerofevil", "PowerOfEvil", "public/players/free-agents/powerofevil.webp"],
  ["rayito", "Rayito", "public/players/free-agents/rayito.webp"],
  ["rin", "Rin (Khalil Sahraoui)", "public/players/free-agents/rin.webp"],
  ["seaz", "Seaz", "public/players/free-agents/seaz.webp"],
  ["shelfmade", "Shelfmade", "public/players/free-agents/shelfmade.webp"],
  ["shift", "Shift", "public/players/free-agents/shift.webp"],
  ["time", "Time (Tiago Almeida)", "public/players/free-agents/time.webp"],
  ["timr", "TIMR", "public/players/free-agents/timr.webp"],
  ["tockimo", "Tockimo", "public/players/free-agents/tockimo.webp"],
  ["tpon", "TpoN", "public/players/free-agents/tpon.webp"],
  ["weather", "Weather", "public/players/free-agents/weather.webp"],
  ["wolorz", "Wolorz", "public/players/free-agents/wolorz.webp"],
  ["xagog", "Xagog", "public/players/free-agents/xagog.webp"],
  ["xixauxas", "Xixauxas", "public/players/free-agents/xixauxas.webp"],
  ["akira", "AKIRA (Jeon Do-kyeong)", "public/players/free-agents/akira.webp"],
  ["ark", "Ark (Yoo Yeong-woo)", "public/players/free-agents/ark.webp"],
  ["bean", "Bean (Kim Jong-wan)", "public/players/free-agents/bean.webp"],
  ["calcifer", "Calcifer", "public/players/free-agents/calcifer.webp"],
  ["eggbap", "Eggbap", "public/players/free-agents/eggbap.webp"],
  ["felix", "Felix (Lee Seung-min)", "public/players/free-agents/felix.webp"],
  ["ggomzi", "GGomZi", "public/players/free-agents/ggomzi.webp"],
  ["gun", "Gun (Nam Gun-woo)", "public/players/free-agents/gun.webp"],
  ["heart", "Heart (Seo Jeong-min)", "public/players/free-agents/heart.webp"],
  ["hinata", "Hinata", "public/players/free-agents/hinata.webp"],
  ["hound", "Hound (Eo Jin-seo)", "public/players/free-agents/hound.webp"],
  ["hyun", "Hyun (Kim Hyun-seo)", "public/players/free-agents/hyun.webp"],
  ["jesus", "Jesus (Hong Eun-chong)", "public/players/free-agents/jesus.webp"],
  ["levy", "Levy", "public/players/free-agents/levy.webp"],
  ["loid", "Loid", "public/players/free-agents/loid.webp"],
  ["mirae", "Mirae", "public/players/free-agents/mirae.webp"],
  ["precede", "Precede", "public/players/free-agents/precede.webp"],
  ["rapport", "Rapport", "public/players/free-agents/rapport.webp"],
  ["revenge", "Revenge (Yoon Jeong-bin)", "public/players/free-agents/revenge.webp"],
  ["savvy", "Savvy (Lee Seung-hyeon)", "public/players/free-agents/savvy.webp"],
  ["sebin", "Sebin", "public/players/free-agents/sebin.webp"],
  ["wooper", "Wooper", "public/players/free-agents/wooper.webp"],
  ["yuny", "Yuny", "public/players/free-agents/yuny.webp"],
  ["zealot", "Zealot (Lee Jong-seok)", "public/players/free-agents/zealot.webp"],
  ["peter", "Peter (Jeong Yoon-su)", "public/players/lck/dns/peter.webp"]
];

const args = process.argv.slice(2);
const force = args.includes("--force");
const onlyArg = args.find((a) => a.startsWith("--only"));
const only = onlyArg ? new Set((onlyArg.split("=")[1] ?? args[args.indexOf(onlyArg) + 1] ?? "").split(",").filter(Boolean)) : null;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function api(params, attempt = 1) {
  await sleep(DELAY_MS);
  const url = `${API}?${new URLSearchParams({ format: "json", ...params })}`;
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  const json = await res.json().catch(() => ({}));
  if (json.error) {
    if (/rate ?limit/i.test(json.error.info ?? json.error.code ?? "") && attempt <= 6) {
      const wait = Number(process.env.PHOTO_RETRY_MS ?? 30000) * attempt;
      console.log(`   rate limit, aștept ${wait / 1000}s…`);
      await sleep(wait);
      return api(params, attempt + 1);
    }
    throw new Error(json.error.info ?? JSON.stringify(json.error));
  }
  return json;
}

const cargo = (tables, fields, where, extra = {}) =>
  api({ action: "cargoquery", tables, fields, where, limit: "50", ...extra }).then((j) => (j.cargoquery ?? []).map((r) => r.title));

const esc = (s) => s.replace(/"/g, '\\"');

/** Cea mai nouă poză din PlayerImages, după anul și split-ul din numele fișierului. */
function newest(files) {
  const score = (f) => {
    const y = Number(f.match(/(20\d\d)/)?.[1] ?? 0);
    const s = Number(f.match(/Split[ _]?(\d)/i)?.[1] ?? 0);
    return y * 10 + s;
  };
  return [...files].sort((a, b) => score(b) - score(a))[0];
}

async function findFile(page) {
  const [player] = await cargo("Players", "Players.Image=Image", `Players.OverviewPage="${esc(page)}"`);
  if (player?.Image) return player.Image;
  const imgs = await cargo("PlayerImages", "PlayerImages.FileName=File", `PlayerImages.Link="${esc(page)}"`);
  return imgs.length ? newest(imgs.map((i) => i.File)) : null;
}

async function fileUrl(file) {
  const j = await api({ action: "query", prop: "imageinfo", iiprop: "url", titles: `File:${file}` });
  const pageObj = Object.values(j.query?.pages ?? {})[0];
  return pageObj?.imageinfo?.[0]?.url ?? null;
}

const exists = (p) => fs.access(p).then(() => true, () => false);
const todo = PLAYERS.filter(([id]) => !only || only.has(id));
const RAW_DIR = "photos-raw";
const htmlEsc = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

async function listMode() {
  const rows = [];
  const notFound = [];
  for (const [id, page, out] of todo) {
    if (!force && (await exists(out))) continue;
    try {
      const file = await findFile(page);
      const url = file ? await fileUrl(file) : null;
      if (!url) notFound.push(id);
      rows.push({ id, page, file, url });
      console.log(`${url ? "✓" : "✗"} ${id}${file ? `  ←  ${file}` : "  (nicio poză pe Leaguepedia)"}`);
    } catch (err) {
      console.log(`✗ ${id}: ${err.message}`);
      rows.push({ id, page, file: null, url: null, error: err.message });
    }
  }
  const pageUrl = (p) => `https://lol.fandom.com/wiki/${encodeURIComponent(p.replace(/ /g, "_"))}`;
  const html = `<!doctype html><meta charset="utf-8"><title>Poze de salvat</title>
<style>body{font:14px system-ui;background:#111;color:#eee;margin:24px}table{border-collapse:collapse}td{padding:6px 10px;border-bottom:1px solid #333}
img{max-height:90px}a{color:#7cf}code{background:#222;padding:2px 6px;border-radius:4px}</style>
<h1>Poze de salvat (${rows.length})</h1>
<p>Pentru fiecare rând: deschide poza (click pe ea), salveaz-o (click dreapta → Save image as) în folderul <code>${RAW_DIR}/</code>
din proiect, cu numele din coloana „Salvează ca”. Apoi rulează <code>node scripts/fetch-player-photos.mjs --convert</code>.</p>
<table>${rows.map((r) => `<tr><td><b>${htmlEsc(r.id)}</b></td><td>${r.url ? `<a href="${htmlEsc(r.url)}" target="_blank"><img src="${htmlEsc(r.url)}" loading="lazy" referrerpolicy="no-referrer" alt=""></a>` : "—"}</td>
<td>Salvează ca <code>${htmlEsc(r.id)}.png</code></td><td><a href="${htmlEsc(pageUrl(r.page))}" target="_blank">pagina pe Leaguepedia</a>${r.url ? "" : " (fără poză: caut-o de mână)"}</td></tr>`).join("\n")}</table>`;
  await fs.writeFile("photos-todo.html", html);
  await fs.mkdir(RAW_DIR, { recursive: true });
  console.log(`\nScris photos-todo.html (${rows.length} jucători). Folderul ${RAW_DIR}/ e pregătit.`);
  if (notFound.length) console.log(`Fără poză pe Leaguepedia (${notFound.length}): ${notFound.join(", ")}`);
}

async function convertMode() {
  const files = await fs.readdir(RAW_DIR).catch(() => []);
  const byId = new Map(files.map((f) => [path.parse(f).name.toLowerCase(), f]));
  const report = { saved: [], skipped: [], missing: [] };
  for (const [id, , out] of todo) {
    const raw = byId.get(id.toLowerCase());
    if (!raw) { report.missing.push(id); continue; }
    if (!force && (await exists(out))) { report.skipped.push(id); continue; }
    await fs.mkdir(path.dirname(out), { recursive: true });
    await sharp(path.join(RAW_DIR, raw)).resize({ width: WIDTH, withoutEnlargement: true }).webp({ quality: 88 }).toFile(out);
    report.saved.push(id);
    console.log(`✓ ${id}  →  ${out}`);
  }
  console.log(`\nConvertite: ${report.saved.length}; existau deja: ${report.skipped.length}`);
  if (report.missing.length) console.log(`Încă lipsesc din ${RAW_DIR}/ (${report.missing.length}): ${report.missing.join(", ")}`);
}

if (args.includes("--convert")) await convertMode();
else if (args.includes("--list")) await listMode();
else console.log("Folosește --list (caută pozele și scrie photos-todo.html) sau --convert (transformă photos-raw/ în .webp).");
