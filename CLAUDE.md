@AGENTS.md

# Working on this project (for Claude sessions, local or remote)

Read README.md first: it describes every feature, the data model and the business rules.

## Layout (npm workspaces + Turborepo)

- `apps/cashier` (`@kg/cashier`, port 3000): the staff and office app.
- `apps/order` (`@kg/order`, port 3001): the public customer ordering page. No sign-in: it must never
  read a staff session or use the staff's order functions (`tests/boundary.test.ts` checks this).
- `packages/db` (schema, client, migrations), `packages/core` (money, quantity, dates, actions, audit,
  test mode), `packages/qr` (QR order rules, orders, Razorpay), `packages/ui` (shared components, theme,
  live-update hooks), `packages/config` (env loading, security headers, tsconfig),
  `packages/testing` (runs server actions against a real database in `tests-db/`; tests only).
- Import shared code as `@kg/<package>/<file>`; `@/…` is the app's own `src/`. Packages never import
  from an app. Add a dependency with `npm install <name> -w @kg/<workspace>`.
- Env files stay at the repository root and serve both apps. A new variable must also be listed in
  `turbo.json`, or builds won't see it.

## Checks before any commit

```bash
npm run typecheck   # every workspace (one: npm run typecheck -- --filter=@kg/order)
npm run lint
npm run format      # Prettier; CI fails when a file isn't formatted
npm test            # unit tests in each workspace's tests/ (pure modules only)
npm run test:db     # cash, closing and payments on a throwaway local PostgreSQL (needs Docker); one file: -- cash
npm run build
```

## Database and migrations

- Schema: `packages/db/src/schema.ts`. Migrations: `npm run db:generate -- --name <name>` (drizzle-kit),
  then append any custom SQL (triggers, seeds) to the generated file in `packages/db/drizzle/`.
- Two databases: development is in `.env.local`, production in `.env`. Neither file is committed.
  Apply migrations with `set -a; source <env file>; set +a; npm run db:migrate`, and check the host it
  prints before going on.
- **Production must be migrated before code that needs the new schema is pushed to `main`**
  (pushing deploys). Ask the owner before migrating production.
- Never run destructive SQL (DROP, DELETE/UPDATE of real data, disabling triggers) on either
  database without the owner's explicit OK. Tests create and clean up only their own rows.
- Locked cash records are protected by triggers (SQLSTATE `KGL01`): don't work around them.

## Git

- Never commit `.env`, `.env.local` or `.env.example` (the last one has local edits that stay
  uncommitted). Stage files by explicit path, never `git add -A` / `git add .`.
- Don't commit the owner's working files in the repo root (`*.xlsx`, `*.xls`, `*.pdf`, `formula.md`).
- Commit or push only when asked.

## Conventions

- Money is integer paise (`packages/core/src/cash.ts`), quantities have 3 decimals (`packages/core/src/quantity.ts`).
- Business dates are IST with a 6 AM cut-over (`packages/core/src/dates.ts`).
- Shifts are configured in Admin → Shifts (`work_shifts`); code that needs Morning/Mid/Evening uses
  the shift's `worksAs` (`apps/cashier/src/lib/shifts.ts`), never the shift id.
- Server actions go through `runAction` (`packages/core/src/action.ts`) and throw `UserError` for messages
  the user should see. Every important change writes an audit row (`packages/core/src/audit.ts`).
- Test mode: data and action code gets the stock/cash/movement/Vista/audit tables from
  `await dataTables()` (`packages/core/src/test-mode.ts`) so test entries go to the `test` schema; write
  their audit rows with `auditInto(await auditTable(), …)` or `dataAudit(…)`. Rules that test
  mode lifts (roster, sections, shift windows, week off) check `isTestMode()`.
- Forms keep unsaved input on the device with `apps/cashier/src/lib/drafts.ts` (`saveDraft`/`loadDraft`/`clearDraft`,
  `useHasDraft` to reopen an editor); tie edits of existing records to their version (`base`). New
  forms must survive reload, Back and closing the browser.
- The staff UI is phone-first (built-in keypad on touch devices). Check changes at phone and
  desktop sizes.
