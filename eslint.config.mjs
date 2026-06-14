// Flat ESLint config for the whole monorepo.
// - TypeScript everywhere (typescript-eslint recommended)
// - React hooks rules for the frontend
// - Prettier owns formatting; eslint-config-prettier turns off conflicting style rules
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import prettier from "eslint-config-prettier";
import globals from "globals";

export default tseslint.config(
  // Never lint build output, deps, or generated SQL migrations.
  {
    ignores: [
      "**/dist/**",
      "**/dist-esm/**",
      "**/node_modules/**",
      "apps/backend/drizzle/**",
    ],
  },

  // Base JS + TypeScript recommended rules for every source file.
  js.configs.recommended,
  ...tseslint.configs.recommended,

  // Project-wide rule tuning.
  {
    files: ["**/*.{ts,tsx}"],
    rules: {
      // The DB/SQL layer uses deliberate `any` casts to bridge Drizzle's tx
      // generics. Keep it visible as a warning instead of failing the build.
      "@typescript-eslint/no-explicit-any": "warn",
      // Allow intentionally-unused args when prefixed with _ (e.g. _data, _tx).
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },

  // Backend + libraries run in Node.
  {
    files: ["apps/backend/**/*.ts", "packages/**/*.ts"],
    languageOptions: { globals: { ...globals.node } },
  },

  // Frontend runs in the browser and uses React + hooks.
  {
    files: ["apps/frontend/**/*.{ts,tsx}"],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { "react-hooks": reactHooks },
    rules: { ...reactHooks.configs.recommended.rules },
  },

  // Disable ESLint style rules that would conflict with Prettier. Must be last.
  prettier,
);
