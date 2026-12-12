@AGENTS.md

# Working on this project (for Claude sessions, local or remote)

Read README.md first: it describes every feature, the data model and the business rules.

## Checks before any commit

```bash
npm run typecheck   # or: npx tsc --noEmit  (run `npx next typegen` first after adding a route)
npm run lint
npm test            # unit tests in tests/ (pure modules only)
npm run build
```

## Database and migrations

- Schema: `src/db/schema.ts`. Migrations: `npm run db:generate -- --name <name>` (drizzle-kit),
  then append any custom SQL (triggers, seeds) to the generated file in `drizzle/`.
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

- Money is integer paise (`src/lib/cash.ts`), quantities have 3 decimals (`src/lib/quantity.ts`).
- Business dates are IST with a 4 AM cut-over (`src/lib/dates.ts`).
- Shifts are configured in Admin → Shifts (`work_shifts`); code that needs Morning/Mid/Evening uses
  the shift's `worksAs` (`src/lib/shifts.ts`), never the shift id.
- Server actions go through `runAction` (`src/lib/action.ts`) and throw `UserError` for messages
  the user should see. Every important change writes an audit row (`src/lib/audit.ts`).
- Test mode: data and action code gets the stock/cash/movement/Vista/audit tables from
  `await dataTables()` (`src/lib/data/mode.ts`) so test entries go to the `test` schema; write
  their audit rows with `auditInto(await auditTable(), …)` or `dataAudit(…)`. Rules that test
  mode lifts (roster, sections, shift windows, week off) check `isTestMode()`.
- Forms keep unsaved input on the device with `src/lib/drafts.ts` (`saveDraft`/`loadDraft`/`clearDraft`,
  `useHasDraft` to reopen an editor); tie edits of existing records to their version (`base`). New
  forms must survive reload, Back and closing the browser.
- The staff UI is phone-first (built-in keypad on touch devices). Check changes at phone and
  desktop sizes.
