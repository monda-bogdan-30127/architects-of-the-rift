import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
  // STORAGE_SAFETY §1: localStorage se scrie doar prin safeSetItem (app/utils/safeStorage.ts), care prinde memoria
  // plină și arată banner-ul. §2: citirile și ștergerile trec prin readStorageItem / safeRemoveItem, ca o tranzacție
  // (runAtomically) să le vadă. Excepții: safeStorage.ts însuși și shim-ul din worker; sessionStorage e liber.
  {
    files: ["app/**/*.{ts,tsx}", "components/**/*.{ts,tsx}"],
    ignores: ["app/utils/safeStorage.ts", "app/workers/workerStorage.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression > MemberExpression.callee[property.name='setItem']:not([object.name='sessionStorage'])",
          message: "Write localStorage through safeSetItem (app/utils/safeStorage.ts): a direct setItem throws when storage is full.",
        },
        {
          selector: "CallExpression > MemberExpression.callee[property.name=/^(getItem|removeItem)$/]:not([object.name='sessionStorage'])",
          message: "Read and remove localStorage keys through readStorageItem / safeRemoveItem (app/utils/safeStorage.ts), so atomic writes stay consistent.",
        },
      ],
    },
  },
]);

export default eslintConfig;
