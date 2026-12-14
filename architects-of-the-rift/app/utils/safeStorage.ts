// PLAYTEST_1_FIXES §9 (după aprobare): scrierea în localStorage cu protecție la cotă. Browserul dă unui site
// 5.242.880 de caractere (chei + valori, măsurat în Chrome, Edge și Firefox) pentru tot jocul; când e depășit, `setItem`
// aruncă și salvarea ar pica fără avertisment. Aici eroarea se prinde, iar `StorageFullBanner` (în layout) arată
// mesajul „Save storage is full”.
//
// STORAGE_SAFETY §2: scrierile care trebuie să ajungă împreună (rezultatul unei serii cu jurnalul de joc, istoricul și
// Spirit-ul; sfârșitul split-ului; pașii internaționalei; scrierile din worker) se salvează complet sau deloc:
// - `writeAtomically(entries)` verifică întâi spațiul (nimic nu se scrie dacă n-ar încăpea), scrie jurnalul
//   `rift-commit-journal` cu operațiile (STORAGE_COMPACTION §1: diferențele, nu valorile complete; app/utils/journalOps.ts),
//   aplică fiecare cheie, apoi șterge jurnalul. Dacă pagina se oprește la
//   jumătate, jurnalul se aplică din nou la următoarea pornire (`recoverCommitJournal`, idempotent).
// - `runAtomically(fn)`: codul existent (modulele de stocare) scrie ca de obicei prin `safeSetItem`; cât rulează `fn`,
//   scrierile se țin deoparte (citirile prin `readStorageItem` le văd), apoi merg toate într-un singur
//   `writeAtomically`. Dacă nu încap sau `fn` aruncă, nu se scrie nimic.

import { invalidateStorageCache } from "./storageCache";
import { applyJournalOp, buildJournalOp, type JournalOp } from "./journalOps";

export const STORAGE_FULL_EVENT = "rift-storage-full";

/** Limita măsurată (STORAGE_SAFETY: Chrome 158, Edge 159, Firefox 162), în caractere, chei + valori. */
export const STORAGE_LIMIT = 5_242_880;
export const COMMIT_JOURNAL_KEY = "rift-commit-journal";

// STORAGE_SAFETY §3 + STORAGE_COMPACTION §3: avertismentul din timp. Un commit are nevoie de loc și pentru jurnal, deci
// pragurile țin cont de cel mai mare jurnal din sesiune (`reserve`, cel puțin estimarea de pornire):
// - galben (nu blochează nimic): peste 80% sau spațiul liber sub 3 × reserve;
// - „full”: spațiul liber sub reserve (următorul commit mare probabil pică).
const STORAGE_WARN_RATIO = 0.8;
const STORAGE_WARN_JOURNALS = 3;
export const STORAGE_USAGE_EVENT = "rift-storage-usage";

let lastUsage: number | null = null;

/** Ultima măsurătoare (null = încă nemăsurat): la încărcarea dashboard-ului și după fiecare writeAtomically. */
export function getLastStorageUsage(): number | null {
  return lastUsage;
}

let lastReserve = 0;

function setUsage(usage: number) {
  const { reserve } = getJournalStats();
  if (usage === lastUsage && reserve === lastReserve) return;
  lastUsage = usage;
  lastReserve = reserve;
  window.dispatchEvent(new Event(STORAGE_USAGE_EVENT));
}

export type StorageLevel = "warn" | "full" | null;

/** Nivelul avertismentului după ultima măsurătoare (null = nemăsurat sau sub praguri). */
export function getStorageLevel(): StorageLevel {
  if (lastUsage === null) return null;
  const free = STORAGE_LIMIT - lastUsage;
  const { reserve } = getJournalStats();
  if (free < reserve) return "full";
  if (lastUsage > STORAGE_LIMIT * STORAGE_WARN_RATIO || free < STORAGE_WARN_JOURNALS * reserve) return "warn";
  return null;
}

/** Recalculează folosirea (dashboard-ul, la încărcare). */
export function refreshStorageUsage() {
  if (getStore()) setUsage(getStorageUsage());
}

type StorageFullState = { key: string; at: number } | null;
let lastFailure: StorageFullState = null;

/** Ultima scriere eșuată din cauza cotei (pentru banner-ul montat după eveniment). */
export function getStorageFullState(): StorageFullState {
  return lastFailure;
}

export function clearStorageFullState() {
  lastFailure = null;
}

function isQuotaError(error: unknown): boolean {
  if (!(error instanceof Error) && typeof error !== "object") return false;
  const { name, code } = (error ?? {}) as { name?: string; code?: number };
  return name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED" || code === 22 || code === 1014;
}

function getStore(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

function reportFull(key: string) {
  lastFailure = { key, at: Date.now() };
  window.dispatchEvent(new CustomEvent(STORAGE_FULL_EVENT, { detail: { key } }));
}

// ─── Tranzacția (scrierile ținute deoparte) ──────────────────────────────────
let staged: Map<string, string | null> | null = null;
let afterCommitQueue: (() => void)[] = [];

/** Citirea unei chei; în `runAtomically` vede și scrierile încă nesalvate. */
export function readStorageItem(key: string): string | null {
  const store = getStore();
  if (!store) return null;
  recoverCommitJournal();
  if (staged?.has(key)) return staged.get(key)!;
  try {
    return store.getItem(key);
  } catch {
    return null;
  }
}

/** Cheile din localStorage (cu cele adăugate / șterse în tranzacția curentă). */
export function listStorageKeys(): string[] {
  const store = getStore();
  if (!store) return [];
  recoverCommitJournal();
  const keys = new Set<string>();
  for (let index = 0; index < store.length; index += 1) {
    const key = store.key(index);
    if (key !== null) keys.add(key);
  }
  for (const [key, value] of staged ?? []) {
    if (value === null) keys.delete(key);
    else keys.add(key);
  }
  return [...keys];
}

/** `setItem` care nu aruncă. false = nu s-a scris (la cotă depășită, userul vede mesajul). */
export function safeSetItem(key: string, value: string): boolean {
  const store = getStore();
  if (!store) return false;
  // INTERNATIONALS A: valoarea din cache nu mai e cea din storage (și dacă scrierea eșuează mai jos).
  invalidateStorageCache(key);
  if (staged) {
    staged.set(key, value);
    return true;
  }
  // O scriere peste un commit rămas la jumătate l-ar amesteca: întâi jurnalul.
  if (!recoverCommitJournal()) {
    reportFull(key);
    return false;
  }
  try {
    store.setItem(key, value);
    return true;
  } catch (error) {
    if (isQuotaError(error)) reportFull(key);
    else console.error(`localStorage.setItem(${key}) failed`, error);
    return false;
  }
}

/** `removeItem` (în tranzacție: ștergerea se aplică odată cu restul). */
export function safeRemoveItem(key: string) {
  const store = getStore();
  if (!store) return;
  invalidateStorageCache(key);
  if (staged) {
    staged.set(key, null);
    return;
  }
  recoverCommitJournal();
  try {
    store.removeItem(key);
  } catch {
    // removeItem nu aruncă la cotă; alt motiv (storage dezactivat): nimic de făcut
  }
}

/** `fn` după ce tranzacția curentă s-a salvat (evenimentele care fac UI-ul să recitească); fără tranzacție, imediat. */
export function afterCommit(fn: () => void) {
  if (staged) afterCommitQueue.push(fn);
  else fn();
}

/**
 * Rulează `fn` (sincron) cu scrierile ținute deoparte, apoi le salvează pe toate cu `writeAtomically`. false = nu s-a
 * salvat nimic (memoria plină; banner-ul e deja afișat). Dacă `fn` aruncă, nu se salvează nimic și eroarea merge mai
 * departe. Imbricat: face parte din tranzacția exterioară.
 */
export function runAtomically(fn: () => void): boolean {
  if (staged) {
    fn();
    return true;
  }
  if (!getStore()) return false;
  staged = new Map();
  afterCommitQueue = [];
  let entries: Map<string, string | null>;
  let queue: (() => void)[];
  try {
    fn();
  } catch (error) {
    const discarded = staged;
    staged = null;
    afterCommitQueue = [];
    for (const key of discarded.keys()) invalidateStorageCache(key);
    throw error;
  } finally {
    entries = staged ?? new Map();
    queue = afterCommitQueue;
    staged = null;
    afterCommitQueue = [];
  }
  const saved = writeAtomically(Object.fromEntries(entries));
  if (!saved) {
    // Cache-ul a putut citi valorile ținute deoparte: se recitește din storage.
    for (const key of entries.keys()) invalidateStorageCache(key);
    return false;
  }
  queue.forEach((callback) => callback());
  return true;
}

// ─── Scrierea atomică și jurnalul ────────────────────────────────────────────
/** STORAGE_COMPACTION §3: cel mai mare jurnal din sesiune (estimarea de pornire până la primul commit mare). */
const JOURNAL_SIZE_ESTIMATE = 50_000;
let maxJournalSize = 0;
let lastJournalSize = 0;

function noteJournalSize(size: number) {
  lastJournalSize = size;
  if (size > maxJournalSize) maxJournalSize = size;
}

// used by scripts/multi-split-hash.ts (through the namespace import, so knip cannot see it: @public below)
/** Mărimea jurnalului ultimului commit și cea mai mare din sesiune (caractere, cu cheia). @public */
export function getJournalStats() {
  return { last: lastJournalSize, max: maxJournalSize, reserve: Math.max(maxJournalSize, JOURNAL_SIZE_ESTIMATE) };
}

/** Caracterele folosite acum (chei + valori), cum le numără browserul pentru limită. */
function getStorageUsage(): number {
  const store = getStore();
  if (!store) return 0;
  let total = 0;
  for (let index = 0; index < store.length; index += 1) {
    const key = store.key(index);
    if (key === null) continue;
    total += key.length + (store.getItem(key)?.length ?? 0);
  }
  return total;
}

const entrySize = (key: string, value: string | null) => (value === null ? 0 : key.length + value.length);

/** Aplică intrările, întâi cele care eliberează spațiu (pe parcurs, totalul nu trece de cel final). */
function applyEntries(store: Storage, entries: [string, string | null][], afterEach?: (applied: number) => void) {
  const sized = entries.map(([key, value]) => ({ key, value, delta: entrySize(key, value) - entrySize(key, store.getItem(key)) }));
  sized.sort((left, right) => left.delta - right.delta);
  sized.forEach(({ key, value }, index) => {
    if (value === null) store.removeItem(key);
    else store.setItem(key, value);
    invalidateStorageCache(key);
    afterEach?.(index + 1);
  });
}

/**
 * Doar pentru testul de recuperare (STORAGE_SAFETY §5 pct. 2): după atâtea chei aplicate, `writeAtomically` se oprește
 * ca o pagină închisă la jumătate (jurnalul rămâne).
 */
type TestHooks = { __RIFT_ABORT_ATOMIC_AFTER__?: number };

/** Un commit rămas la jumătate (aplicarea a eșuat): până nu se aplică jurnalul, nu se mai scrie nimic. */
let journalPending = false;
let journalChecked = false;

/**
 * Scrie toate cheile sau niciuna (`null` = ștergere). false = nu s-a scris nimic (n-ar încăpea; banner-ul e afișat).
 * Într-o tranzacție (`runAtomically`), intrările se adaugă la ea.
 */
export function writeAtomically(entries: Record<string, string | null>): boolean {
  const store = getStore();
  if (!store) return false;
  if (staged) {
    for (const [key, value] of Object.entries(entries)) {
      staged.set(key, value);
      invalidateStorageCache(key);
    }
    return true;
  }
  const firstKey = Object.keys(entries)[0] ?? COMMIT_JOURNAL_KEY;
  if (!recoverCommitJournal()) {
    reportFull(firstKey);
    return false;
  }
  const changed = Object.entries(entries).filter(([key, value]) => store.getItem(key) !== value);
  if (changed.length === 0) return true;

  // 1. Spațiul: valorile noi în locul celor vechi, plus jurnalul (care stă în storage până la sfârșit).
  const ops = changed.map(([key, value]) => buildJournalOp(key, store.getItem(key), value));
  const journal = JSON.stringify({ v: 2, ops, at: Date.now() });
  noteJournalSize(COMMIT_JOURNAL_KEY.length + journal.length);
  const delta = changed.reduce((sum, [key, value]) => sum + entrySize(key, value) - entrySize(key, store.getItem(key)), 0);
  const usage = getStorageUsage();
  if (usage + delta + COMMIT_JOURNAL_KEY.length + journal.length > STORAGE_LIMIT) {
    setUsage(usage);
    reportFull(changed[0][0]);
    return false;
  }

  // 2. Jurnalul.
  try {
    store.setItem(COMMIT_JOURNAL_KEY, journal);
  } catch (error) {
    if (isQuotaError(error)) reportFull(changed[0][0]);
    else console.error("rift-commit-journal could not be written", error);
    return false;
  }

  // 3. Cheile. 4. Jurnalul se șterge.
  const abortAfter = (globalThis as TestHooks).__RIFT_ABORT_ATOMIC_AFTER__;
  try {
    applyEntries(store, changed, (applied) => {
      if (abortAfter !== undefined && applied >= abortAfter) throw new TestAbort();
    });
  } catch (error) {
    if (error instanceof TestAbort) {
      // Ca o pagină închisă: nicio altă scriere din pagina asta nu trece peste commit-ul neterminat.
      journalPending = true;
      throw new Error(`[test] writeAtomically stopped after ${abortAfter} key(s); the journal stays`);
    }
    // Nu trebuia să se întâmple (spațiul a fost verificat): jurnalul rămâne și se aplică înaintea oricărei alte scrieri.
    journalPending = true;
    console.error("[storage] a commit stopped halfway; the journal will be applied again", error);
    reportFull(changed[0][0]);
    return false;
  }
  store.removeItem(COMMIT_JOURNAL_KEY);
  setUsage(usage + delta);
  return true;
}

class TestAbort extends Error {}

/**
 * Un commit întrerupt (pagina închisă la jumătate): jurnalul se aplică din nou și se șterge. Idempotent; rulează o dată
 * la pornire (și din nou cât timp un commit a rămas neaplicat). false = jurnalul încă n-a putut fi aplicat.
 */
export function recoverCommitJournal(): boolean {
  if (journalChecked && !journalPending) return true;
  const store = getStore();
  if (!store) return true;
  journalChecked = true;
  let raw: string | null;
  try {
    raw = store.getItem(COMMIT_JOURNAL_KEY);
  } catch {
    return true;
  }
  if (raw === null) {
    journalPending = false;
    return true;
  }
  let entries: [string, string | null][] = [];
  try {
    let parsed: { entries?: Record<string, unknown>; ops?: JournalOp[] } = {};
    try {
      parsed = JSON.parse(raw);
    } catch {
      // Jurnal stricat: scrierea lui a fost întreruptă înainte de orice cheie, deci nu e nimic de aplicat.
      parsed = {};
    }
    if (Array.isArray(parsed.ops)) {
      // v2: operațiile, aplicate peste ce e acum în storage (idempotente).
      entries = parsed.ops.map((op) => [op.k, applyJournalOp(store.getItem(op.k), op)]);
    } else {
      // v1 (valorile complete): un jurnal rămas de dinainte de STORAGE_COMPACTION.
      entries = Object.entries(parsed.entries ?? {}).filter(
        (entry): entry is [string, string | null] => typeof entry[1] === "string" || entry[1] === null,
      );
    }
    applyEntries(store, entries);
  } catch (error) {
    journalPending = true;
    console.error("[storage] the commit journal could not be applied", error);
    return false;
  }
  store.removeItem(COMMIT_JOURNAL_KEY);
  journalPending = false;
  invalidateStorageCache();
  return true;
}
