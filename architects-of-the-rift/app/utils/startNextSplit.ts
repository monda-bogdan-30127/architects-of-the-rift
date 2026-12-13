import { listStorageKeys, safeRemoveItem } from "@/app/utils/safeStorage";

/** Cheile split-ului care se încheie (programul, draftul activ, marcajele premiilor de sezon). */
export function clearSplitKeys() {
  if (typeof window === "undefined") return;

  safeRemoveItem("rift-series-state");
  safeRemoveItem("rift-active-series-draft");

  listStorageKeys().forEach((key) => {
    if (key.startsWith("rift-regular-season-awards-shown")) {
      safeRemoveItem(key);
    }
  });
}

/** STORAGE_SAFETY §2: apelantul curăță cheile în același commit cu restul sfârșitului de split, apoi reîncarcă. */
export function startNextSplit() {
  if (typeof window === "undefined") return;
  window.location.reload();
}
