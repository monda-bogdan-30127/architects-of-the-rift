// INTERNATIONALS §3.2 — în worker nu există `window`: modulele de stocare ar citi store-uri goale și n-ar scrie nimic.
// Aici, un `window` cu un localStorage în memorie, umplut cu copia trimisă de firul principal. Trebuie importat
// înaintea modulelor de simulare (le folosesc doar la apel, nu la import, dar ordinea e mai sigură).

export const workerStore = new Map<string, string>();

const memoryStorage: Storage = {
  get length() {
    return workerStore.size;
  },
  clear: () => workerStore.clear(),
  getItem: (key: string) => (workerStore.has(key) ? workerStore.get(key)! : null),
  key: (index: number) => [...workerStore.keys()][index] ?? null,
  removeItem: (key: string) => void workerStore.delete(key),
  setItem: (key: string, value: string) => void workerStore.set(key, String(value)),
};

const scope = globalThis as unknown as { window?: unknown; localStorage?: Storage };
if (typeof scope.window === "undefined") {
  scope.window = {
    localStorage: memoryStorage,
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true,
  };
  scope.localStorage = memoryStorage;
}

/** Înlocuiește conținutul cu copia de la firul principal. */
export function loadWorkerSnapshot(snapshot: Record<string, string>) {
  workerStore.clear();
  for (const [key, value] of Object.entries(snapshot)) workerStore.set(key, value);
}
