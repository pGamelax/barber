// @ts-check
import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/node_modules/**", "**/dist/**", "**/drizzle/meta/**", "**/.expo/**", "**/.next/**", "**/out/**", "**/next-env.d.ts"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      // ARCHITECTURE §13: `any` proibido (exceção justificada com eslint-disable + comentário).
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      "@typescript-eslint/consistent-type-imports": ["error", { fixStyle: "inline-type-imports" }],
      eqeqeq: ["error", "always"],
      "no-console": "off",
    },
  },
  {
    // Arquivos de configuração CommonJS (Metro, Babel).
    files: ["**/*.config.js", "**/metro.config.js"],
    ignores: ["eslint.config.js"],
    languageOptions: { sourceType: "commonjs", globals: globals.node },
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
  {
    // Scripts Node (ESM) de teste/infra.
    files: ["**/*.mjs", "**/e2e/**"],
    languageOptions: { globals: globals.node },
  },
  {
    // Fronteiras entre módulos (ARCHITECTURE §2): um módulo só importa outro pelo seu index.ts.
    files: ["apps/api/src/modules/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex: "^\\.\\./[a-z0-9-]+/(?!index\\.js$).+",
              message: "Importe outro módulo apenas pelo seu index.ts (fronteira de módulo).",
            },
          ],
        },
      ],
    },
  },
);
