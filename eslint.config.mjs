import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";

export default defineConfig([
  globalIgnores([
    "node_modules/**",
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "generated/**",
    "src/generated/**",
    "cli/node_modules/**",
    "cli/dist/**",
  ]),
  ...nextVitals,
  {
    files: ["**/*.{js,jsx,mjs,ts,tsx,mts,cts}"],
    rules: {
      // TEMPORARY (Next 16 upgrade): eslint-plugin-react-hooks v7 flags 20 existing
      // setState-in-effect patterns. Several of those files have in-flight edits, so
      // they are migrated in a follow-up rather than here. Remove this override then.
      "react-hooks/set-state-in-effect": "warn",
    },
  },
]);
