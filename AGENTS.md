# AGENTS.md

Guidelines for AI coding agents working on this repository. See the [README](README.md) for the project overview, Docker/native spin-up, and the full command list — this file covers the non-obvious conventions and gotchas.

## Quick reference

```bash
npm install                  # deps (heavy; required for any gate below)
npm run typecheck            # tsc -b --noEmit
npm run lint                 # eslint . (flat config, ESLint 9)
npm test                     # vitest run (unit)
npm run test:e2e             # playwright (spins an ephemeral DB)
npm run build                # next build — needs a live MySQL (DB-backed pages prerender)
```

The full app runs in Docker Compose (`docker compose up -d`, app on :3002); many app commands run inside the container. See README "Developer spin-up".

## Conventions & gotchas

- **PRs target `develop`, not `main`.** `develop` is the integration branch (same convention as the sibling DeltaTrack repo). Branch off it; don't open PRs against `main`.
- **The npm-audit gate blocks merges.** `.github/workflows/security.yml` runs `npm audit --omit=dev --audit-level=high`; a red audit prevents merging any PR. Fix advisories with a targeted bump or a `package.json` `overrides`. Never `npm audit fix --force` — it would downgrade `next`.
- **Color comes from brand tokens, not raw palette.** BillTrax is the design-token authority (for the BillTrax↔DeltaTrack split). Define colors as CSS-variable tokens in `src/app/globals.css :root` + `tailwind.config.ts`; don't reach for raw Tailwind palette (`green-50`, `amber-400`) in components. Diff-op colors live in a single `src/lib/diff-op-styles.ts` map.
- **Dark mode is non-functional and being removed.** No theme provider or toggle exists; don't add `dark:` variants.
- **Diff-engine split.** `src/lib/section-diff.ts` runs the DeltaTrack Python engine when both versions have XML (superior algorithm), else a TypeScript fallback. DeltaTrack owns the diff engine; BillTrax consumes it.
- **Two diff renderers.** `BillDetailClient` is the primary bill view (also mounted by the public bill route and the public share view `s/[token]`); it embeds `SectionDiffEmbed` for compare mode.
- **ESLint flat config composes plugins directly** (not via `eslint-config-next`/FlatCompat) to avoid a circular-structure crash — see the comment in `eslint.config.mjs`. Don't revert it.
- **Data layer:** MySQL via `mysql2/promise`; migrations via knex (`npm run db:migrate`). `next build` and Playwright both need a live DB.
- **Auth:** next-auth v5 (Auth.js) beta, configured in `auth.ts` at the repo root.

## Tests

- Unit: Vitest, colocated `*.test.ts(x)` (`npm test`). E2E: Playwright under `e2e/` (`npm run test:e2e`).
- CI (`.github/workflows/ci.yml`): typecheck + lint, then build + test against a DB; the security audit runs separately (`security.yml`).
