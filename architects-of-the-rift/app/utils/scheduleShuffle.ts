// PLAYTEST_2 A5 — programul sezonului regulat diferă de la un split la altul: ordinea rundelor și partea din jocul 1
// se amestecă determinist pe split (indexul split-ului = an + split) și regiune. Formatul rămâne același.
//
// Un split început înainte de A5 își păstrează programul vechi. Marcajul `rift-schedule-shuffle-<index>` se scrie
// odată cu marcajul de format (`resolveSplitFormatMode`): fără serii jucate → „on”, cu serii deja jucate → „off”.
// Fără marcaj: dacă formatul split-ului e deja hotărât, split-ul a pornit înainte de A5 → „off”; altfel → „on”.

import { readStorageItem } from "./safeStorage";
import { getCurrentSplit } from "./splitHistoryStorage";

export const SCHEDULE_SHUFFLE_KEY_PREFIX = "rift-schedule-shuffle-";
const SPLIT_FORMAT_KEY_PREFIX = "rift-split-format-";

/** `null`: programul fix (de dinainte de A5). */
export type ScheduleShuffle = { splitIndex: number } | null;

export function readScheduleShuffle(splitIndex: number = getCurrentSplit()): ScheduleShuffle {
  const stored = readStorageItem(`${SCHEDULE_SHUFFLE_KEY_PREFIX}${splitIndex}`);
  if (stored === "off") return null;
  if (stored === "on") return { splitIndex };
  return readStorageItem(`${SPLIT_FORMAT_KEY_PREFIX}${splitIndex}`) !== null ? null : { splitIndex };
}
