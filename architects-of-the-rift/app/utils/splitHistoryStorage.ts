import { safeSetItem } from "./safeStorage";

export const SPLIT_HISTORY_KEY = "rift-split-history";
export const CURRENT_SPLIT_KEY = "rift-current-split";

// PLAYTEST_1_FIXES §7.3 pct. 5 — calendarul: 3 split-uri pe an (Winter, Spring, Summer), primul Winter 2027. Anul se
// schimbă după Summer. `rift-current-split` ține `{ year, split }`; salvările vechi aveau un număr (1, 2, 3…), care
// se migrează la citire: 1 = Winter 2027, 2 = Spring 2027, 3 = Summer 2027, 4 = Winter 2028…
// Indexul (1, 2, 3…) rămâne cheia internă: confirmările de rundă (rift-playoff-ack-…), formatul split-ului și
// istoricul (`SplitHistoryEntry.split`) îl folosesc, ca salvările vechi să rămână valabile.

export type SplitName = "winter" | "spring" | "summer";
export const SPLIT_ORDER: SplitName[] = ["winter", "spring", "summer"];
export const FIRST_SPLIT_YEAR = 2027;

export type CurrentSplit = { year: number; split: SplitName };

export type SplitHistoryEntry = {
  /** Indexul split-ului (1 = Winter 2027). */
  split: number;
  /** Lipsesc în intrările scrise înainte de §7; se deduc din index (`getSplitInfoFromIndex`). */
  year?: number;
  splitName?: SplitName;
  champion: string;
  finalsMvp: string;
  regularSeasonMvp: string;
};

export function getSplitInfoFromIndex(index: number): CurrentSplit {
  const zeroBased = Math.max(0, Math.floor(index) - 1);
  return { year: FIRST_SPLIT_YEAR + Math.floor(zeroBased / SPLIT_ORDER.length), split: SPLIT_ORDER[zeroBased % SPLIT_ORDER.length] };
}

export function getSplitIndex(info: CurrentSplit): number {
  return (info.year - FIRST_SPLIT_YEAR) * SPLIT_ORDER.length + SPLIT_ORDER.indexOf(info.split) + 1;
}

/** „Winter 2027”. */
export function formatSplitLabel(info: CurrentSplit): string {
  return `${info.split[0].toUpperCase()}${info.split.slice(1)} ${info.year}`;
}

function parseCurrentSplit(raw: string | null): CurrentSplit | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    // Salvare veche: un număr (index).
    if (typeof parsed === "number" && Number.isFinite(parsed) && parsed > 0) return getSplitInfoFromIndex(parsed);
    if (parsed && typeof parsed === "object") {
      const { year, split } = parsed as Partial<CurrentSplit>;
      if (typeof year === "number" && Number.isFinite(year) && year >= FIRST_SPLIT_YEAR && SPLIT_ORDER.includes(split as SplitName)) {
        return { year, split: split as SplitName };
      }
    }
  } catch {
    // ignorat: valoare stricată → începutul calendarului
  }
  return null;
}

export function getCurrentSplitInfo(): CurrentSplit {
  if (typeof window === "undefined") return getSplitInfoFromIndex(1);
  const raw = window.localStorage.getItem(CURRENT_SPLIT_KEY);
  const info = parseCurrentSplit(raw) ?? getSplitInfoFromIndex(1);
  // Migrarea din formatul vechi (număr): se scrie obiectul.
  const serialized = JSON.stringify(info);
  if (raw !== null && raw !== serialized) safeSetItem(CURRENT_SPLIT_KEY, serialized);
  return info;
}

/** Indexul split-ului curent (1 = Winter 2027): cheia pentru confirmări, format și istoric. */
export function getCurrentSplit(): number {
  return getSplitIndex(getCurrentSplitInfo());
}

export function incrementSplit(): boolean {
  if (typeof window === "undefined") return false;
  const next = getSplitInfoFromIndex(getCurrentSplit() + 1);
  return safeSetItem(CURRENT_SPLIT_KEY, JSON.stringify(next));
}

function readHistory(): SplitHistoryEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(SPLIT_HISTORY_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as SplitHistoryEntry[]) : [];
  } catch {
    return [];
  }
}

/** PLAYTEST_1_FIXES §1: split-ul e deja arhivat (finala confirmată), deci dialogul de final nu mai apare. */
export function isSplitArchived(split: number): boolean {
  return readHistory().some((entry) => entry.split === split);
}

export function addSplitHistory(entry: SplitHistoryEntry): boolean {
  if (typeof window === "undefined") return false;
  const info = getSplitInfoFromIndex(entry.split);
  const history = readHistory();
  history.push({ year: info.year, splitName: info.split, ...entry });
  return safeSetItem(SPLIT_HISTORY_KEY, JSON.stringify(history));
}
