# KG Cinemas — Stock Management System

Daily opening and closing stock counts for the four KG Cinemas sections
(**Gold, Lobby, Kitchen, Lounge**), with an admin area for products, reports,
Excel exports and audit history.

- **Staff** sign in with their section's shared account, enter their name and
  count every product at opening and at closing. Sale / stock reduction is
  calculated automatically. Staff can edit their submitted counts until the
  admin closes that day's stock.
- **Two counting modes.** *Automatic* shows one product at a time full-screen
  (Previous / Skip / Next, then a review list that highlights skipped items);
  *Manual* is a spreadsheet-style list. Staff can set the order products pop
  up in (saved per section, for every device; resettable to the admin order).
  Quantities can be typed as sums, e.g. `10+2` → 12 or `10-2` → 8. On phones a
  built-in keypad replaces the system keyboard so buttons are never covered.
  Counts are saved as a draft on the device, so switching modes or reloading
  loses nothing.
- **Counting together.** Several staff can sign in to the same section on
  different phones and count at once. Every count is saved to the server as
  it is entered and appears on the other devices within a few seconds (each
  device polls a single lightweight endpoint while the page is visible). In
  Automatic mode the product someone is counting is marked as taken, and
  Next / Skip move past products others have counted or are counting. Each
  product records who counted it; anyone can submit once everything is
  counted, and the other devices move on automatically. Edits made on another
  phone while you edit are merged in, keeping your own changes.
- **Admin** manages products and their per-section display order, reviews
  date-wise reports, closes each day's stock (locking it for staff), corrects
  counts (fully audited), downloads Excel reports
  and manages the shared section passwords.

## Tech stack

Next.js 16 (App Router, Cache Components / Partial Prerendering) · TypeScript ·
Tailwind CSS 4 · shadcn/ui (Base UI) · Lucide · Drizzle ORM · Neon PostgreSQL ·
ExcelJS · bcrypt · jose · dnd-kit · zod.

## Accounts and routing

One login page (`/login`). The server identifies the account and redirects:

| Username  | Lands on          |
| --------- | ----------------- |
| `admin`   | `/admin`          |
| `gold`    | `/staff/gold`     |
| `lobby`   | `/staff/lobby`    |
| `kitchen` | `/staff/kitchen`  |
| `lounge`  | `/staff/lounge`   |

A staff account can only ever reach its own section; trying another URL
redirects back to its own dashboard.

## Local setup

Requirements: Node.js 20.9+ (22 recommended) and a Neon project.

```bash
npm install
cp .env.example .env.local      # fill in the values (see below)
npm run db:migrate              # create tables
npm run db:seed                 # 4 sections + 5 accounts (passwords from SEED_*)
npm run dev                     # http://localhost:3000
```

Tip: use a separate Neon **branch** for development (`neon branches create --name dev`)
so production data is never touched.

### Environment variables

| Name | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | yes | Pooled Neon connection string (app runtime) |
| `DATABASE_URL_UNPOOLED` | for migrations | Direct Neon connection string |
| `AUTH_SECRET` | yes | ≥ 32 chars, signs session cookies (`openssl rand -base64 32`) |
| `BUSINESS_DAY_START_HOUR` | no | Business day cut-over hour in IST (default `4`) |
| `SEED_ADMIN_PASSWORD`, `SEED_GOLD_PASSWORD`, `SEED_LOBBY_PASSWORD`, `SEED_KITCHEN_PASSWORD`, `SEED_LOUNGE_PASSWORD` | seed only | Initial passwords (min 8 chars) |

### Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` / `build` / `start` | Next.js |
| `npm run lint` / `typecheck` | ESLint / `tsc --noEmit` |
| `npm test` | Unit tests (business date and quantity maths) |
| `npm run db:generate` | Generate a migration after editing `src/db/schema.ts` |
| `npm run db:migrate` | Apply pending migrations in `drizzle/` |
| `npm run db:seed` | Idempotent: creates sections/accounts, never overwrites existing passwords |
| `npm run db:seed -- --reset-passwords` | Re-applies the `SEED_*` passwords and signs those accounts out |
| `npm run db:studio` | Drizzle Studio |

## Deployment (Vercel + Neon)

1. Push this repository to GitHub and import it in Vercel (framework: Next.js).
2. In Vercel → Settings → Environment Variables, set `DATABASE_URL`,
   `DATABASE_URL_UNPOOLED` and `AUTH_SECRET` for Production (and Preview, with
   a Neon preview branch if you like). The Neon ⇄ Vercel integration can fill
   the database variables automatically.
3. Pick the Vercel function region closest to the Neon region (e.g. `iad1`
   for `aws-us-east-2`): every request talks to the database, so this keeps
   pages fast.
4. Apply migrations and seed once, from your machine, against production:
   ```bash
   DATABASE_URL=... DATABASE_URL_UNPOOLED=... npm run db:migrate
   DATABASE_URL=... SEED_ADMIN_PASSWORD=... SEED_GOLD_PASSWORD=... \
     SEED_LOBBY_PASSWORD=... SEED_KITCHEN_PASSWORD=... SEED_LOUNGE_PASSWORD=... npm run db:seed
   ```
   Then sign in as admin and change passwords from **Account Settings** if needed.
5. Deploy. Check `/api/health` returns `{"status":"ok"}`, sign in with each
   account, and download an Excel report from the admin dashboard.

Future schema changes: edit `src/db/schema.ts` → `npm run db:generate` →
commit the new file in `drizzle/` → run `npm run db:migrate` before (or as
part of) the deploy.

## Architecture

```
src/
  proxy.ts                 optimistic routing from the signed cookie (no DB)
  db/schema.ts             Drizzle schema (single source of truth)
  db/index.ts              Neon HTTP client, atomic batches, interactive transactions
  lib/auth/                token (jose), DB sessions, DAL (getSession/requireAdmin/…),
                           bcrypt, Postgres-backed login rate limiting
  lib/data/                read queries (sections are cached with `use cache`)
  lib/dates.ts             IST business date, DD-MM-YYYY formatting
  lib/quantity.ts          parsing and exact (thousandths) arithmetic
  lib/excel.ts             ExcelJS workbook builder
  actions/                 server actions (auth, stock, admin-stock, products, settings)
  app/login                common login page
  app/staff/[section]      one reusable staff dashboard for all four sections
  app/admin/*              dashboard, products, sections, reports, activity, audit, settings
  app/api/admin/export     Excel download (admin only)
drizzle/                   SQL migrations
scripts/                   migrate + seed
tests/                     unit tests
```

### Database

`users`, `sections`, `products`, `section_products` (per-section
`display_order`, unique per section/product), `stock_entries` (unique per
section + business date), `stock_entry_items`, `audit_logs`, plus `sessions`
and `login_attempts`.

- Counted items **snapshot** the product name, unit and display order at
  opening, so renaming, reordering, removing or deactivating products never
  changes historical counts or exports.
- Quantities are `numeric(12,3)` (fractional kg / litres). Check constraints
  enforce `opening ≥ 0`, `closing ≥ 0` and `closing ≤ opening + adjustment`.
- `stock_entry_items.adjustment_quantity` is the hook for authorised stock
  movements (deliveries, wastage); the schema leaves room for transfers, POS
  reconciliation and low-stock alerts without changing stock counting.

### Security

- Passwords hashed with bcrypt (cost 12); constant-time path for unknown users.
- HTTP-only, `SameSite=Lax`, `Secure` (in production) session cookie holding a
  signed reference to a server-side session row. A fresh session id is issued
  on every login (prevents fixation); sessions expire after 12 hours; logout,
  password resets and account/section deactivation revoke sessions immediately.
- Every page, server action and route handler re-checks the session and role
  on the server (the proxy is only a fast pre-filter).
- Login throttling in Postgres: 5 failures per IP+username or 20 per username
  in 15 minutes lock that bucket for 15 minutes.
- All inputs validated server-side with zod; security headers set in
  `next.config.ts`; password hashes never leave the server.

### Performance

- Reads use Neon's HTTP driver (one round trip per query, no connection
  pool to keep warm). Independent queries run in parallel.
- Writes that need atomicity run as a single **atomic batch** (one round trip,
  one transaction). Duplicate submissions are rejected by database
  constraints rather than read-then-write checks. Only admin corrections use
  an interactive transaction with row locks.
- Pages are Partially Prerendered: the static shell is served instantly and
  only the per-user data streams in.

## Business rules and assumptions

- **Business date** is Asia/Kolkata with a 04:00 cut-over (configurable), so a
  closing count after the last show (e.g. 01:30) belongs to the same day.
  Staff can only count the current business date.
- **Sale / stock reduction** = opening + adjustment − closing. It is a stock
  reduction, not verified POS sales.
- Closing cannot exceed opening unless an admin records a positive adjustment
  (e.g. stock received) on that day's count.
- The products counted on a day are those active in the section when opening
  is submitted. Products added later appear from the next opening.
- **Editing and closing.** Statuses run Pending → Opening Completed →
  Closing Completed → Fully Completed. Until the admin closes a count, staff
  can edit today's opening (and closing, once submitted); each edit records
  the editor's name and before/after values in the audit log. The admin can
  close a section once its closing count is submitted, or close every finished
  section for a date at once from the dashboard. Closed counts are locked for
  staff; the admin can reopen them. Edits from two devices are guarded by a
  version check, so a stale edit is rejected rather than overwriting.
- **Admin corrections** can change opening, adjustment and closing values and
  staff names, and can complete a missing closing count. A reason is required
  and before/after values are written to the audit log. If two people edit the
  same count, the later save is rejected instead of silently overwriting.
- Staff names are typed by staff on shared accounts: they are an
  accountability record, not a verified identity.
- Excel exports contain **closing balances only**. A single date gives one
  sheet per section; a date range (max 93 days) gives one sheet per section
  with the business date on every row. Sections or days without a closing
  count are clearly marked.
- Deactivating a section blocks and signs out its shared account; its history
  stays in reports.
