# Deferred dependency upgrades — QA-gated TODO

During the **2026-06 dependency modernization**, BillTrax was taken to the latest
"tip" versions of nearly everything (Node 24, Next 16, React 19.2, zod 4,
TypeScript 6, vitest 4, bcryptjs 3, lucide v1, …) and verified green
(typecheck + lint + 263 tests + production build).

**Four packages were intentionally held below their latest versions.** Each needs a
focused, verified migration — do NOT bump them in a routine `npm-check-updates` pass.

After upgrading any of these, re-run the full gate (bring up MySQL first):
```bash
docker compose up -d mysql
docker compose run --rm web sh -c "npm install && npm run typecheck && npm run lint && npm test && npm run db:migrate && npm run build"
```

---

## 1. Tailwind CSS 3 → 4 (+ `tailwind-merge` 2 → 3) — needs VISUAL QA
- v4 changes rendering defaults (preflight, default border/ring color) and moves to a
  CSS-first config model.
- Lowest-risk path: keep `tailwind.config.ts` via `@config` in `globals.css`, swap the
  PostCSS plugin to `@tailwindcss/postcss`, and replace the `@tailwind base/components/
  utilities` directives with `@import "tailwindcss"`.
- **Blocker:** requires eyeballing the UI — the design system relies on CSS-var tokens
  plus custom shadows/radii. Do it on a branch, screenshot key pages (dashboard, bill
  detail, compare, money), and diff before merge.
- Bump `tailwind-merge` to 3 in the same change (its class list tracks Tailwind 4).

## 2. pdf-parse 1 → 2 — needs EXTRACTION-CORPUS QA
- v2 is a full rewrite: new export shape (no default export; class-based API) and it can
  extract text differently than v1.
- `src/lib/pdf-normalize.ts` heuristics depend on the exact text layout pdf-parse v1
  produces, so a silent extraction change would regress normalization.
- **Blocker:** validate v2 output against the bill-PDF corpus (`npm run validate:pdf`
  and the concordance scripts) before adopting. Update the ~10 call sites
  (`src/app/api/catalog/upload/**`, `src/app/api/reports/route.ts`,
  `src/lib/govinfo-pdf-fetch.ts`, several `scripts/*`) to the v2 API.

## 3. nodemailer 7 → 8 — BLOCKED upstream
- `next-auth@5.0.0-beta` peer-depends on `nodemailer@^7`, so npm can't resolve v8.
- Revisit once next-auth's email provider supports nodemailer 8 (or next-auth ships a
  stable release). No code change needed on our side — just the version bump + reinstall.

## 4. eslint 9 → 10 — BLOCKED upstream
- `eslint-config-next` peer range is `^7 || ^8 || ^9` (no 10 yet).
- Revisit once it supports ESLint 10. At that point also re-check whether
  `eslint-config-next` ships a FlatCompat-clean flat config — the current
  `eslint.config.mjs` hand-composes the native plugin flat configs to work around a
  circular-structure crash in `eslint-plugin-react` under FlatCompat at these versions.
