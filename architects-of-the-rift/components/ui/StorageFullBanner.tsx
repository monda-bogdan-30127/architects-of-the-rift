"use client";

// Mesajul vizibil când o scriere în localStorage depășește cota (app/utils/safeStorage.ts).

import { useSyncExternalStore } from "react";
import { STORAGE_FULL_EVENT, clearStorageFullState, getStorageFullState } from "@/app/utils/safeStorage";

function subscribe(onChange: () => void) {
  window.addEventListener(STORAGE_FULL_EVENT, onChange);
  return () => window.removeEventListener(STORAGE_FULL_EVENT, onChange);
}

export default function StorageFullBanner() {
  const state = useSyncExternalStore(subscribe, getStorageFullState, () => null);
  if (!state) return null;

  const dismiss = () => {
    clearStorageFullState();
    window.dispatchEvent(new Event(STORAGE_FULL_EVENT));
  };

  return (
    <div
      role="alert"
      style={{
        position: "fixed",
        top: 16,
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 1000,
        maxWidth: 560,
        padding: "12px 16px",
        borderRadius: 10,
        border: "1px solid #E84868",
        background: "#2A0F16",
        color: "#FFD1DA",
        fontSize: 14,
        lineHeight: "20px",
        boxShadow: "0 12px 40px rgba(0,0,0,0.5)",
        display: "flex",
        gap: 12,
        alignItems: "flex-start",
      }}
    >
      <div>
        <strong>Save storage is full.</strong> The latest data could not be saved ({state.key}). Starting a New Game frees
        the space.
      </div>
      <button
        type="button"
        onClick={dismiss}
        aria-label="Dismiss"
        style={{ background: "transparent", border: "none", color: "#FFD1DA", cursor: "pointer", fontSize: 16, lineHeight: "20px" }}
      >
        ×
      </button>
    </div>
  );
}
