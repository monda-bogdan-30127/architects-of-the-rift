"use client";

import { useEffect } from "react";
import { recoverCommitJournal, refreshStorageUsage } from "@/app/utils/safeStorage";

/**
 * STORAGE_SAFETY §2: un commit întrerupt (pagina închisă în timpul unei scrieri pe mai multe chei) se termină aici,
 * înaintea oricărei citiri din pagină și înainte de worker. Randat înaintea paginii, deci rulează primul; idempotent.
 * (readStorageItem face același lucru la prima citire, ca plasă de siguranță.) §3: apoi se măsoară memoria folosită,
 * pentru avertismentul de 80% / 95%.
 */
export default function StorageJournalRecovery() {
  if (typeof window !== "undefined") recoverCommitJournal();
  useEffect(() => {
    refreshStorageUsage();
  }, []);
  return null;
}
