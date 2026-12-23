# AGENTS.md

## Cursor Cloud specific instructions

Autostrum is a single Next.js 16 (App Router) T3-stack app at the repo root — there is no monorepo and no local service orchestration. Dependencies install with `npm install` (its `postinstall` runs `prisma generate`).

### Services and how they run

- **Web app (dev):** `npm run dev` (generates theme tokens and starts the Next.js dev server on port 3000). For an explicit Webpack run, use `npm run dev -- --webpack`. This is the only long-running service you start locally.
- **PostgreSQL:** provided remotely via the `DATABASE_URL` secret (a hosted Railway Postgres). There is no local database to provision or start — do not install Postgres. The schema is already migrated; `npx prisma migrate status` should report "up to date".
- **Clerk (auth), AWS S3 (screenshots), and the external screenshot server:** all external SaaS configured entirely through injected secrets. The Clerk instance is a `pk_test_` dev instance.

### Environment variables / secrets

All env vars validated in `src/env.js` (`DATABASE_URL`, `CLERK_SECRET_KEY`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `CRON_SECRET`, `SCREENSHOT_SERVER_URL`, `SCREENSHOT_SECRET`, `NEXT_PUBLIC_DOMAIN_URL`) are injected as Cloud Agent secrets and are required for the app to boot. If any are missing, boot fails env validation; you can set `SKIP_ENV_VALIDATION=true` to bypass validation for build-only checks, but the app needs a real `DATABASE_URL` to serve data.

### Lint / test / build

- **Lint:** `npm run lint` (`eslint .`). Note: the repo currently has many pre-existing lint errors/warnings unrelated to setup — a non-zero result is expected and is not a regression.
- **E2E tests (manual, local only):** Start the app with `npm run dev`, then run `npm run test:e2e` in another terminal. The Playwright tab publish/delete lifecycle uses `E2E_BASE_URL` (defaults to `http://localhost:3000`), real Clerk authentication, and the matching database; configure `E2E_CLERK_USER_EMAIL` for an existing onboarded account. See `docs/e2e.md` for setup. These tests are not part of CI/CD or the Vercel build. `npm run test:e2e -- --list` only lists tests. Additional verification helpers live in `scripts/`, including `node scripts/verifyStaticTabVirtualization.mjs`.
- **Build:** `npm run build` runs `generate:theme-tokens`, then `prisma generate && prisma migrate deploy && next build`. Caution: `migrate deploy` targets the shared remote `DATABASE_URL`; prefer `npm run dev` for local verification and avoid running the full build unless necessary. `next.config.js` sets `typescript.ignoreBuildErrors: true`.

### Gotchas

- `.npmrc` sets `force=true`, so `npm install` prints "Recommended protections disabled" — expected.
- Installing with a different npm version than the committed lockfile can produce spurious `package-lock.json` diffs (e.g. removed `libc` fields); revert those rather than committing them.
- Since the database and Clerk are shared remote/dev instances, data created during testing (tabs, users) persists remotely.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
