// INTERNATIONALS, decizia A: cache în memorie pentru store-urile mari citite de mii de ori într-un draft
// (`rift-player-history`, `rift-team-season-champions`). Fără cache, fiecare citire copia și re-parsa tot JSON-ul din
// localStorage (cu istoricul tuturor ligilor, secunde pe pick-ul AI-ului).
//
// Valoarea din cache e exact ce ar da o citire nouă: parsarea textului din localStorage. Se golește la orice scriere
// (safeSetItem și ștergerile modulelor de stocare), la evenimentul `storage` (alt tab) și când se aplică scrierile
// din worker. O scriere directă cu `localStorage.setItem` pe una dintre chei trebuie să cheme `invalidateStorageCache`.

const entries = new Map<string, unknown>();
let listening = false;

function listen() {
  if (listening || typeof window === "undefined" || typeof window.addEventListener !== "function") return;
  listening = true;
  window.addEventListener("storage", (event) => {
    // event.key === null: alt tab a golit tot localStorage-ul.
    if (event.key === null) entries.clear();
    else invalidateStorageCache(event.key);
  });
}

/** Valoarea parsată a cheii: din cache, sau `read()` (care citește localStorage) la prima cerere după o scriere. */
export function readCached<T>(key: string, read: () => T): T {
  if (entries.has(key)) return entries.get(key) as T;
  listen();
  const value = read();
  entries.set(key, value);
  return value;
}

/**
 * Fără argument: tot cache-ul (ex. joc nou, scrierile aplicate din worker). Cu o cheie: și valorile derivate din ea,
 * cache-uite sub `<cheie>#<nume>` (GAME_SETUP §6.2: registrul de echipe din `rift-draft-save`).
 */
export function invalidateStorageCache(key?: string) {
  if (key === undefined) {
    entries.clear();
    return;
  }
  entries.delete(key);
  for (const cached of [...entries.keys()]) if (cached.startsWith(`${key}#`)) entries.delete(cached);
}
