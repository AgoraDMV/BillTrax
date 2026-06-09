import tseslint from "typescript-eslint"
import nextPlugin from "@next/eslint-plugin-next"
import reactPlugin from "eslint-plugin-react"
import reactHooks from "eslint-plugin-react-hooks"

// Flat config (ESLint 9). We compose the plugins' native flat configs directly
// instead of bridging eslint-config-next through FlatCompat — that bridge hits a
// circular-structure crash in eslint-plugin-react at these versions. This keeps
// the same effective ruleset: typescript-eslint recommended + Next core-web-vitals
// + React/Hooks recommended. (Next 16 removed `next lint`; lint runs via `eslint .`.)
export default tseslint.config(
  {
    ignores: [
      ".next/**",
      "node_modules/**",
      "coverage/**",
      "next-env.d.ts",
      "**/*.config.{js,mjs,ts}",
      // Design-reference sub-projects — not part of the app, not built or shipped.
      "ui-reference/**",
    ],
  },
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{ts,tsx,js,jsx,mjs}"],
    plugins: {
      "@next/next": nextPlugin,
      react: reactPlugin,
      "react-hooks": reactHooks,
    },
    settings: { react: { version: "detect" } },
    rules: {
      ...nextPlugin.configs.recommended.rules,
      ...nextPlugin.configs["core-web-vitals"].rules,
      ...reactPlugin.configs.flat.recommended.rules,
      ...reactHooks.configs.recommended.rules,
      // Next uses the automatic JSX runtime; no React import or prop-types needed.
      "react/react-in-jsx-scope": "off",
      "react/prop-types": "off",
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
    },
  },
)
