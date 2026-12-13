"use client";

// Mesajul vizibil când o scriere în localStorage depășește cota (app/utils/safeStorage.ts). STORAGE_SAFETY §3: și
// înainte de asta: peste 95% același banner („full”), peste 80% un avertisment care nu blochează nimic.

import { useState, useSyncExternalStore, type CSSProperties } from "react";
import {
  STORAGE_FULL_EVENT,
  STORAGE_FULL_RATIO,
  STORAGE_LIMIT,
  STORAGE_USAGE_EVENT,
  STORAGE_WARN_RATIO,
  clearStorageFullState,
  getLastStorageUsage,
  getStorageFullState,
} from "@/app/utils/safeStorage";

function subscribeFull(onChange: () => void) {
  window.addEventListener(STORAGE_FULL_EVENT, onChange);
  return () => window.removeEventListener(STORAGE_FULL_EVENT, onChange);
}

function subscribeUsage(onChange: () => void) {
  window.addEventListener(STORAGE_USAGE_EVENT, onChange);
  return () => window.removeEventListener(STORAGE_USAGE_EVENT, onChange);
}

const FULL_STYLE = { border: "1px solid #E84868", background: "#2A0F16", color: "#FFD1DA" };
const WARN_STYLE = { border: "1px solid #E0A93B", background: "#2A2010", color: "#FFE7B8" };

export default function StorageFullBanner() {
  const failure = useSyncExternalStore(subscribeFull, getStorageFullState, () => null);
  const usage = useSyncExternalStore(subscribeUsage, getLastStorageUsage, () => null);
  // Închis de user: nivelul la care a fost închis (reapare doar la nivelul următor sau la o scriere eșuată).
  const [dismissedLevel, setDismissedLevel] = useState<"warn" | "full" | null>(null);

  const ratio = usage === null ? 0 : usage / STORAGE_LIMIT;
  const level = failure || ratio > STORAGE_FULL_RATIO ? "full" : ratio > STORAGE_WARN_RATIO ? "warn" : null;
  if (!level) return null;
  if (!failure && (dismissedLevel === level || (dismissedLevel === "full" && level === "warn"))) return null;

  const dismiss = () => {
    setDismissedLevel(level);
    if (failure) {
      clearStorageFullState();
      window.dispatchEvent(new Event(STORAGE_FULL_EVENT));
    }
  };
  const percent = Math.floor(ratio * 100);

  return (
    <div role="alert" style={{ ...BANNER_STYLE, ...(level === "full" ? FULL_STYLE : WARN_STYLE) }}>
      <div>
        {failure ? (
          <>
            <strong>Save storage is full.</strong> The latest data could not be saved ({failure.key}). Starting a New Game
            frees the space.
          </>
        ) : level === "full" ? (
          <>
            <strong>Save storage is full.</strong> {percent}% of the space is used, so the next results may not be saved.
            Starting a New Game frees the space.
          </>
        ) : (
          <>
            <strong>Save storage is {percent}% full.</strong> Older season archives will need to be trimmed soon.
          </>
        )}
      </div>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss"
        style={{ background: "transparent", border: "none", color: "inherit", cursor: "pointer", fontSize: 16, lineHeight: "20px" }}
      >
        ×
      </button>
    </div>
  );
}

const BANNER_STYLE: CSSProperties = {
  position: "fixed",
  top: 16,
  left: "50%",
  transform: "translateX(-50%)",
  zIndex: 1000,
  maxWidth: 560,
  padding: "12px 16px",
  borderRadius: 10,
  fontSize: 14,
  lineHeight: "20px",
  boxShadow: "0 12px 40px rgba(0,0,0,0.5)",
  display: "flex",
  gap: 12,
  alignItems: "flex-start",
};
