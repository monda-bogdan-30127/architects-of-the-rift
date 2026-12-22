// ONBOARDING §3 — starea sfaturilor în `rift-onboarding`: sfaturile văzute și „Skip tips”. New Game nu o șterge (nu e
// în lista de chei de pe pagina de start); „Show tips again” din Help o resetează.

import { readStorageItem, safeSetItem } from "./safeStorage";

const ONBOARDING_KEY = "rift-onboarding";
export const ONBOARDING_EVENT = "rift-onboarding-updated";

export type OnboardingState = { seen: string[]; skipped: boolean };

function readOnboarding(): OnboardingState {
  if (typeof window === "undefined") return { seen: [], skipped: false };
  try {
    const parsed = JSON.parse(readStorageItem(ONBOARDING_KEY) ?? "null") as Partial<OnboardingState> | null;
    return { seen: Array.isArray(parsed?.seen) ? parsed.seen.filter((id) => typeof id === "string") : [], skipped: parsed?.skipped === true };
  } catch {
    return { seen: [], skipped: false };
  }
}

function write(state: OnboardingState) {
  safeSetItem(ONBOARDING_KEY, JSON.stringify(state));
  window.dispatchEvent(new Event(ONBOARDING_EVENT));
}

/** Sfatul trebuie arătat: nevăzut și fără „Skip tips”. */
export const shouldShowTip = (id: string) => {
  const state = readOnboarding();
  return !state.skipped && !state.seen.includes(id);
};

export function markTipSeen(id: string) {
  const state = readOnboarding();
  if (!state.seen.includes(id)) write({ ...state, seen: [...state.seen, id] });
}

export function skipAllTips() {
  write({ ...readOnboarding(), skipped: true });
}

/** GAME_SETUP §1.1: TIPS din /new-game. Off = „Skip tips”; On = apar sfaturile nevăzute încă (cele văzute rămân văzute). */
export function setTipsEnabled(enabled: boolean) {
  const state = readOnboarding();
  if (state.skipped === !enabled) return;
  write({ ...state, skipped: !enabled });
}

export function resetTips() {
  write({ seen: [], skipped: false });
}
