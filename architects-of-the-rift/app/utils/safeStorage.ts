// PLAYTEST_1_FIXES §9 (după aprobare): scrierea în localStorage cu protecție la cotă. Browserul dă unui site ~5 MB
// pentru tot jocul; când e depășit, `setItem` aruncă și salvarea ar pica fără avertisment. Aici eroarea se prinde,
// iar `StorageFullBanner` (în layout) arată mesajul „Save storage is full”.

import { invalidateStorageCache } from "./storageCache";

export const STORAGE_FULL_EVENT = "rift-storage-full";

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

/** `setItem` care nu aruncă. false = nu s-a scris (la cotă depășită, userul vede mesajul). */
export function safeSetItem(key: string, value: string): boolean {
  if (typeof window === "undefined") return false;
  // INTERNATIONALS A: valoarea din cache nu mai e cea din storage (și dacă scrierea eșuează mai jos).
  invalidateStorageCache(key);
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch (error) {
    if (isQuotaError(error)) {
      lastFailure = { key, at: Date.now() };
      window.dispatchEvent(new CustomEvent(STORAGE_FULL_EVENT, { detail: { key } }));
    } else {
      console.error(`localStorage.setItem(${key}) failed`, error);
    }
    return false;
  }
}
