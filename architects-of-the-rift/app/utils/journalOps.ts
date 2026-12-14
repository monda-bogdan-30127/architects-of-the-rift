// STORAGE_COMPACTION §1 — jurnalul de commit pe diferențe. Fără importuri din modulele de stocare (îl folosește
// safeStorage, inclusiv la recuperare, înainte de orice altă citire).
//
// Jurnalul nu mai ține valorile complete ale cheilor mari, ci operațiile care duc de la valoarea veche la cea nouă.
// Recuperarea le aplică din nou peste ce găsește în storage (valoarea veche sau, dacă cheia apucase să se scrie, cea
// nouă). Fiecare operație e idempotentă:
// - `set`: valoarea întreagă (cheile mici și orice cheie fără o operație mai scurtă);
// - `remove`: ștergerea;
// - `mergeEntities`: `obiect[id] = valoare` pe entități (și arhiva de statistici, pe split / an). La istoricul jucătorului și la sezonul pe echipă, entitatea e
//   linia (jucător → campion / matchup; echipă → campion / identitate): un batch atinge câteva linii ale multor
//   jucători, iar un jucător întreg are ~3K;
// - `appendRows`: rândurile noi ale jurnalului de joc și ale premiilor, fără dubluri (identitatea rândului).
//
// `buildJournalOp` folosește o operație doar dacă, aplicată pe valoarea veche și pe cea nouă, dă exact valoarea nouă;
// altfel scrie `set`. Recuperarea e deci la fel de sigură ca jurnalul cu valori complete.

import { decodeCompactLog, encodeLog, gameLogRowId, type GameLogRow } from "@/app/draft-engine/gameLogCodec";
import { encodePlayerHistoryStore, normalizePlayerHistoryStore } from "@/app/draft-engine/playerHistoryCodec";
import type { PlayerHistoryStore } from "@/app/draft-engine/playerHistoryTypes";
import type { AwardRecord } from "@/app/draft-engine/awardsStorage";

type Path = string[];

export type JournalOp =
  | { k: string; op: "set"; v: string }
  | { k: string; op: "remove" }
  | { k: string; op: "mergeEntities"; set: unknown; del: Path[] }
  | { k: string; op: "appendRows"; rows: unknown };

/** Identitatea unui premiu: aceeași regulă ca la `addAwards` (nu se adaugă de două ori). */
export const awardRecordId = (award: AwardRecord) =>
  [award.playerId, award.award, award.league.type, award.league.id, award.year, award.split ?? "-"].join("|");

const isPlainObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);

function parseJson(raw: string | null): unknown {
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

// ─── mergeEntities ───────────────────────────────────────────────────────────
/** Entitățile schimbate: drumurile până la adâncimea `depth` (sub ea, valoarea se compară întreagă). */
function diffEntities(before: Record<string, unknown>, after: Record<string, unknown>, depth: number, prefix: Path = [], out = { set: [] as [Path, unknown][], del: [] as Path[] }) {
  for (const key of Object.keys(before)) if (!(key in after)) out.del.push([...prefix, key]);
  for (const [key, value] of Object.entries(after)) {
    const old = before[key];
    if (depth > 1 && isPlainObject(value) && isPlainObject(old)) {
      diffEntities(old, value, depth - 1, [...prefix, key], out);
    } else if (!(key in before) || JSON.stringify(old) !== JSON.stringify(value)) {
      out.set.push([[...prefix, key], value]);
    }
  }
  return out;
}

function applyEntities(target: Record<string, unknown>, set: [Path, unknown][], del: Path[]) {
  for (const path of del) {
    let node: unknown = target;
    for (const part of path.slice(0, -1)) node = isPlainObject(node) ? node[part] : undefined;
    if (isPlainObject(node)) delete node[path[path.length - 1]];
  }
  for (const [path, value] of set) {
    let node = target;
    for (const part of path.slice(0, -1)) {
      if (!isPlainObject(node[part])) node[part] = {};
      node = node[part] as Record<string, unknown>;
    }
    node[path[path.length - 1]] = value;
  }
  return target;
}

/** Cheile cu obiecte de entități: cum se citesc, cum se scriu și până la ce adâncime e o entitate. */
type EntityCodec = {
  depth: number;
  decode: (raw: string | null) => Record<string, unknown> | null;
  encode: (value: Record<string, unknown>) => string;
  /** Forma scurtă a entităților din operație (istoricul: formatul compact, cu dicționarul lui de campioni). */
  pack?: (set: [Path, unknown][]) => unknown;
  unpack?: (packed: unknown) => [Path, unknown][];
};

const plainCodec = (depth: number): EntityCodec => ({
  depth,
  decode: (raw) => {
    if (raw === null) return {};
    const value = parseJson(raw);
    return isPlainObject(value) ? value : null;
  },
  encode: (value) => JSON.stringify(value),
});

// Istoricul jucătorului: entitatea e linia (jucător → champions / matchups → cheie). În operație, liniile merg în
// formatul compact al istoricului (un store parțial), deci au aceeași mărime ca în storage.
const historyCodec: EntityCodec = {
  depth: 3,
  decode: (raw) => {
    if (raw === null) return {};
    const value = parseJson(raw);
    return isPlainObject(value) ? (normalizePlayerHistoryStore(value) as Record<string, unknown>) : null;
  },
  encode: (value) => JSON.stringify(encodePlayerHistoryStore(value as PlayerHistoryStore)),
  pack: (set) => {
    // Liniile se pun într-un store parțial; ce nu e linie (un jucător nou întreg, de exemplu) rămâne pe drum.
    const partial: PlayerHistoryStore = {};
    const other: [Path, unknown][] = [];
    for (const [path, value] of set) {
      if (path.length === 3 && (path[1] === "champions" || path[1] === "matchups")) {
        const record = (partial[path[0]] ??= { champions: {}, matchups: {} });
        record[path[1] as "champions" | "matchups"][path[2]] = value as never;
      } else if (path.length === 1) {
        partial[path[0]] = value as PlayerHistoryStore[string];
      } else {
        other.push([path, value]);
      }
    }
    return { h: encodePlayerHistoryStore(partial), o: other };
  },
  unpack: (packed) => {
    const { h, o } = (packed ?? {}) as { h?: unknown; o?: [Path, unknown][] };
    const partial = normalizePlayerHistoryStore(h);
    const set: [Path, unknown][] = [];
    for (const [playerId, record] of Object.entries(partial)) {
      for (const [id, line] of Object.entries(record.champions)) set.push([[playerId, "champions", id], line]);
      for (const [id, line] of Object.entries(record.matchups)) set.push([[playerId, "matchups", id], line]);
      // Un jucător fără nicio linie (nou, gol): obiectul întreg.
      if (Object.keys(record.champions).length === 0 && Object.keys(record.matchups).length === 0) set.push([[playerId], record]);
    }
    return [...set, ...(Array.isArray(o) ? o : [])];
  },
};

const ENTITY_KEYS: Record<string, EntityCodec> = {
  "rift-player-history": historyCodec,
  // Echipă → champions / identities → cheie; games și wins ale echipei sunt la adâncimea 2.
  "rift-team-season-champions": plainCodec(3),
  "rift-player-mvp-stats": plainCodec(1),
  "rift-series-state": plainCodec(1),
  // Arhiva: entitatea e split-ul (sau anul comasat). La sfârșitul split-ului se adaugă doar split-ul nou, iar la
  // comasare se șterg split-urile anului și se adaugă anul, deci jurnalul nu copiază toată arhiva.
  "rift-split-archive": plainCodec(1),
};

// ─── appendRows ──────────────────────────────────────────────────────────────
type RowCodec<Row> = {
  decode: (raw: string | null) => Row[] | null;
  encode: (rows: Row[]) => string;
  id: (row: Row) => string;
  pack: (rows: Row[]) => unknown;
  unpack: (packed: unknown) => Row[];
};

const gameLogRows: RowCodec<GameLogRow> = {
  // Doar formatul compact (cel vechi, array de obiecte, se rescrie întreg, cu `set`).
  decode: (raw) => (raw === null ? [] : decodeCompactLog(parseJson(raw))),
  encode: (rows) => JSON.stringify(encodeLog(rows)),
  id: gameLogRowId,
  pack: (rows) => encodeLog(rows),
  unpack: (packed) => decodeCompactLog(packed) ?? [],
};

const awardRows: RowCodec<AwardRecord> = {
  decode: (raw) => {
    if (raw === null) return [];
    const value = parseJson(raw);
    return Array.isArray(value) ? (value as AwardRecord[]) : null;
  },
  encode: (rows) => JSON.stringify(rows),
  id: awardRecordId,
  pack: (rows) => rows,
  unpack: (packed) => (Array.isArray(packed) ? (packed as AwardRecord[]) : []),
};

const ROW_KEYS: Record<string, RowCodec<unknown>> = {
  "rift-game-log": gameLogRows as unknown as RowCodec<unknown>,
  "rift-awards": awardRows as unknown as RowCodec<unknown>,
};

// ─── Construirea și aplicarea ────────────────────────────────────────────────
function mergeDecoded(codec: EntityCodec, target: Record<string, unknown>, op: { set: unknown; del: Path[] }) {
  const set = codec.unpack ? codec.unpack(op.set) : (op.set as [Path, unknown][]);
  return codec.encode(applyEntities(target, set, op.del));
}

function appendDecoded(codec: RowCodec<unknown>, rows: unknown[], packed: unknown) {
  const seen = new Set(rows.map(codec.id));
  for (const row of codec.unpack(packed)) {
    const id = codec.id(row);
    if (seen.has(id)) continue;
    seen.add(id);
    rows.push(row);
  }
  return codec.encode(rows);
}

/** Valoarea după operație, pornind de la ce e acum în storage (null = cheia se șterge). */
export function applyJournalOp(current: string | null, op: JournalOp): string | null {
  if (op.op === "set") return op.v;
  if (op.op === "remove") return null;
  if (op.op === "mergeEntities") {
    const codec = ENTITY_KEYS[op.k];
    if (!codec) throw new Error(`[journal] no entity codec for ${op.k}`);
    return mergeDecoded(codec, codec.decode(current) ?? {}, op);
  }
  const codec = ROW_KEYS[op.k];
  if (!codec) throw new Error(`[journal] no row codec for ${op.k}`);
  return appendDecoded(codec, codec.decode(current) ?? [], op.rows);
}

/**
 * Operația pentru o cheie cu codec, verificată: aplicată pe valoarea veche dă exact valoarea nouă, iar valoarea nouă
 * citită și rescrisă e identică (deci reaplicarea peste ea, după o întrerupere, n-o schimbă: entitățile au deja
 * valorile, rândurile sunt deja acolo). Fiecare valoare se decodează o singură dată (istoricul are ~1 M).
 */
function verifiedOp(key: string, before: string | null, after: string): JournalOp | null {
  const entity = ENTITY_KEYS[key];
  if (entity) {
    const old = entity.decode(before);
    const next = entity.decode(after);
    if (!old || !next) return null;
    const { set, del } = diffEntities(old, next, entity.depth);
    const op: JournalOp = { k: key, op: "mergeEntities", set: entity.pack ? entity.pack(set) : set, del };
    if (JSON.stringify(op).length >= after.length) return null;
    if (entity.encode(next) !== after || mergeDecoded(entity, old, op) !== after) return null;
    return op;
  }
  const rowCodec = ROW_KEYS[key];
  if (rowCodec) {
    const old = rowCodec.decode(before);
    const next = rowCodec.decode(after);
    if (!old || !next || next.length < old.length) return null;
    const op: JournalOp = { k: key, op: "appendRows", rows: rowCodec.pack(next.slice(old.length)) };
    if (JSON.stringify(op).length >= after.length) return null;
    if (rowCodec.encode(next) !== after || appendDecoded(rowCodec, old, op.rows) !== after) return null;
    return op;
  }
  return null;
}

/**
 * Operația jurnalului pentru o cheie: cea mai scurtă care, aplicată pe valoarea veche și pe cea nouă, dă exact valoarea
 * nouă (deci și reaplicarea după o întrerupere); altfel `set` / `remove` (o cheie mică, rescrisă aproape toată,
 * rămâne `set`).
 */
export function buildJournalOp(key: string, before: string | null, after: string | null): JournalOp {
  if (after === null) return { k: key, op: "remove" };
  try {
    return verifiedOp(key, before, after) ?? { k: key, op: "set", v: after };
  } catch {
    return { k: key, op: "set", v: after };
  }
}
