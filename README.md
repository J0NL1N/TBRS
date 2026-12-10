# Test Bench Scheduler

The Test Bench Scheduling and Reservation System. Phase 1 (MVP) covers labs and benches, availability search, booking, an all-bench calendar, and look up or cancel by email. On top of that come operational status per bench, a scheduling assistant that shows conflicts while you book, conflict requests that a lab admin adjudicates by program priority, and a strategic plan of program efforts by month.

Stack: Next.js 16 (App Router), React 19, TypeScript 5, Tailwind CSS 4, and `pg` for Postgres. Those are the only runtime dependencies.

## Run it

You need Git and Node.js 22.18 or later (Node 24 LTS recommended; `.nvmrc` names 24.14.0). npm comes with Node. Nothing else: no database and no settings file.

```bash
git clone <repository URL> test-bench-scheduler
cd test-bench-scheduler
npm install
npm run dev
```

Open http://localhost:3000. If port 3000 is busy, Next.js picks the next free port and prints it. Stop the server with Ctrl+C.

If something goes wrong:

- `npm install` downloads the packages from the npm registry, so the computer needs access to registry.npmjs.org, or to your organization's npm mirror (`npm config set registry <url>`) or proxy (`npm config set proxy <url>`).
- PowerShell says "running scripts is disabled on this system": run `npm.cmd install` and `npm.cmd run dev` instead, or use Command Prompt.
- Errors about the engine or unexpected syntax: check `node -v` shows 22.18 or later.
- To get later changes: `git pull`, run `npm install` again if `package-lock.json` changed, and restart `npm run dev`.

With no configuration the app runs on built-in mock data: your 9 labs and 52 benches, plus sample bookings, a few benches marked partial or not mission capable, two conflict requests waiting for a decision, and a sample strategic plan. Mock data resets on every restart.

The sample people are Mike Johnson, Maneh Begi, Jon Lin and Jinesh Patel, with `@example.com` addresses (for example `jon.lin@example.com` under My bookings). Each holds 4 upcoming bookings or requests, one under the 5-per-email limit. Sample bench statuses and plan entries are attributed to Jinesh Patel. The names are in `data/sample-bookings.json` and `data/build-inventory.mjs`.

## Roll out one increment at a time

One setting, `ROLLOUT_STAGE`, controls which increments are visible. Stages are cumulative, and the default is 7 (everything). A feature that is not switched on is absent from the navigation and returns 404, in both the UI and the API.

| Stage | Adds | Where |
|---|---|---|
| 1 | Labs first, then each lab's benches, with operational status (Full, Partial, Not Mission Capable) | `/`, `/labs/{code}`, `/benches/{id}` |
| 2 | Availability search, "in use right now", each bench's schedule | `/availability` |
| 3 | Booking form with the scheduling assistant: every bench in the lab for the day, conflicts in red, free alternatives | `/book`, `/bookings/{id}` |
| 4 | All-bench calendar, day and week views, select an empty hour to book | `/calendar` |
| 5 | Look up and cancel your bookings by email | `/my-bookings` |
| 6 | Admin: conflict requests and adjudication, bench operational status, program priority | `/admin` |
| 7 | Strategic plan: program efforts by bench and month, as a tab under Calendar | `/calendar/plan` |

Copy `.env.example` to `.env.local`, set for example `ROLLOUT_STAGE=3`, and restart the dev server. The footer of every page shows the current stage and data source.

Below stage 6 a booking that conflicts is simply refused, with alternatives. From stage 6 the requester can submit it anyway, as a request for a lab admin to decide.

## How conflicts are decided

1. In the booking form, the scheduling assistant shows every bench in the lab for the chosen day. If the chosen bench (or equipment) is already booked for part of the time, the overlap turns red and the form offers free benches at the same time and later free times on the same bench.
2. The requester can pick one of those, or press **Submit for adjudication**. The request is stored as pending. It holds nothing: the existing booking keeps the bench until an admin decides.
3. On **Admin › Conflict requests**, a lab admin sees each request beside the bookings it conflicts with, both purposes, and each program's priority. They write a reason and choose:
   - **Approve and replace**: the request is confirmed, and the bookings it conflicts with are marked replaced.
   - **Approve on a free bench**: the request is confirmed on another bench in the same lab that is free for the whole time. No one is replaced.
   - **Decline**: the existing booking keeps the bench.
4. The requester, and anyone whose booking was replaced, sees the outcome and the reason under My bookings. A requester can withdraw a pending request at any time.

Program priority (1 is highest) is set on **Admin › Programs and priority**. The booking form lists active programs in that order.

## Admin access

Until Active Directory roles arrive (Phase 2), admin pages use a shared key:

- `ADMIN_KEY` set: admins sign in at `/admin/sign-in` with their name and the key. Their name is recorded on every decision and change.
- `ADMIN_KEY` empty, in development: anyone can sign in with just a name, and a banner says so.
- `ADMIN_KEY` empty, in production (`npm start`): the admin pages and admin API are switched off.

The admin API takes the key in an `X-Admin-Key` header and records `X-Admin-Name`.

## Plug in a database

1. Create an empty Postgres 14+ database. The `btree_gist` extension must be installable (it ships with Postgres; some hosts need an admin to enable it).
2. In `.env.local`, set `DATABASE_URL=postgres://user:password@host:5432/dbname`.
3. Check the connection and whether `btree_gist` is available:

   ```bash
   npm run db:status
   ```

4. Create the schema and load the labs, benches and programs. `--sample` also adds the sample data described above:

   ```bash
   npm run db:setup -- --sample
   ```

5. Restart `npm run dev`. The footer now reads "Data source: Postgres".

**Already set up a database for the first version?** Run `npm run db:migrate` to apply `002_status_adjudication_plan.sql`, then restart. Your bookings are kept. `npm run db:status` lists any migration not applied yet. Sample conflict requests are only added to an empty booking table; the sample plan only to an empty plan.

To go back to mock data, remove `DATABASE_URL` or set `DATA_SOURCE=mock`.

| Command | What it does |
|---|---|
| `npm run db:status` | Connection, Postgres version, `btree_gist`, migrations applied and waiting, row counts |
| `npm run db:migrate` | Applies new files in `db/migrations` |
| `npm run db:seed` | Loads `data/inventory.json`. Safe to re-run; add `-- --sample` for sample data |
| `npm run db:setup` | Migrate, then seed |
| `npm run db:reset -- --yes` | Drops everything in the public schema |

Re-seeding updates labs and benches from `data/inventory.json` but never overwrites programs or operational status: once they exist, admins manage them in the app.

## Test it

```bash
npm test
```

Unit tests for the time, interval and plan-layout logic: daylight saving, midnight, back-to-back slots, month arithmetic, lanes for overlapping plan entries. No database needed.

```bash
npm run smoke
```

End-to-end checks through the API against the running app (start `npm run dev` first). It behaves the same on mock data and on Postgres, so it is the quickest proof that a newly connected database works. It covers eight people requesting one slot at the same instant (exactly one wins), back-to-back and overlapping bookings, bookings across midnight, malformed requests, booking limits, look up, cancel, re-booking a freed slot, and the scheduling assistant's data. From stage 6 it submits conflict requests and declines, approves, reassigns and withdraws them, and changes one bench's operational status and puts it back. It reads `ADMIN_KEY` from the environment or `.env.local`, and cancels its own test bookings afterwards.

```bash
npm run typecheck
```

## How it is put together

```
data/inventory.json        Labs, benches, programs, booking rules, sample statuses.
data/sample-bookings.json  Sample bookings and conflict requests, relative to today.
data/sample-plan.json      Sample strategic plan, relative to today.
db/migrations/             SQL schema. 001 is Phase 1; 002 adds operational status,
                           program priority, conflict requests and the plan.
scripts/db.mjs             Migrate, seed, status, reset.
scripts/smoke.mjs          End-to-end checks.
src/lib/config.ts          Rollout stages and data source selection.
src/lib/admin-auth.ts      Admin sign-in until Active Directory.
src/lib/data/store.ts      The DataStore interface. Two implementations:
  mock-store.ts              in memory
  pg-store.ts                Postgres
src/lib/services/          Business rules: bookings, admin decisions, plan. The only code that writes.
src/lib/schedule.ts        The scheduling assistant's conflict checks (run in the browser; the server repeats them).
src/lib/plan-layout.ts     Date arithmetic and lanes for the strategic plan.
src/lib/time.ts            Timezone conversion and formatting.
src/lib/intervals.ts       Free/busy arithmetic.
src/app/                   Pages, and the REST API under api/v1.
```

Design rules carried over from the technical design document:

- Pages and API routes contain no business rules. Both call `src/lib/services`, so they cannot diverge.
- The database prevents double-booking. `allocation` has an exclusion constraint on resource and period for active holds, so two overlapping confirmed bookings on one bench cannot both commit, however the requests arrive. A pending request's allocations sit outside the constraint until an admin approves it; approving re-checks it in the same transaction. The application check only exists to give a better message.
- Times are stored in UTC as half-open ranges, so a booking ending at 10:00 does not conflict with one starting at 10:00. Each lab has its own timezone, and screens show lab-local time. Plan entries are whole calendar days, inclusive.
- Every request is logged in `booking_request`, including denied ones and those sent for adjudication, with a reason code: `no_capacity`, `policy_limit` or `invalid_request`.
- Rows are never deleted. Cancelling, declining and replacing change the booking's state and release its allocations; removing a plan entry marks it removed. `audit_event` is append-only, enforced by a trigger, and records every admin decision and change.
- Labs, benches, timezones, slot length and booking limits are data. Adding a lab is an edit to `data/inventory.json` and a re-seed, with no code change.

## API

All under `/api/v1`. Errors are RFC 7807 problem details with a stable `code`.

| Method and path | Stage | Purpose |
|---|---|---|
| `GET /labs` | 1 | Labs with their settings, and programs in priority order |
| `GET /benches?lab=CODE&kind=bench` | 1 | Benches or equipment, with operational status |
| `GET /benches/{id}/availability?from=&to=` | 2 | Busy and free intervals |
| `GET /labs/{code}/schedule?date=YYYY-MM-DD` | 3 | The scheduling assistant's data: benches, bookings and requests for 48 hours, without emails |
| `POST /booking-requests` | 3 | 201 booking; 202 pending request when `onConflict: "submit"` (stage 6); 409 denial with alternatives; 422 invalid |
| `GET /bookings/{id}` | 3 | One booking or request, without the email |
| `GET /calendar?from=&to=&lab=CODE` | 4 | Bookings in a window, without emails |
| `POST /bookings/search` | 5 | Body `{ email }`: that person's bookings and requests |
| `POST /bookings/{id}/cancel` | 5 | Body `{ email }`: cancel a booking or withdraw a request |
| `GET /admin/conflicts` | 6 | Admin: requests waiting for a decision, with what they conflict with |
| `POST /admin/conflicts/{id}/decision` | 6 | Admin: `{ decision: approve \| reassign \| decline, note, benchId? }` |
| `PATCH /admin/benches/{id}` | 6 | Admin: `{ operationalStatus: fmc \| pmc \| nmc, note }` |
| `GET /plan?from=&to=&lab=CODE&program=CODE` | 7 | Strategic plan entries, with overlaps on the same bench |

`GET /api/health` reports the data source, rollout stage and whether the database is reachable.

## Placeholders to confirm

These were not in the bench list or are open items in the design document. Each is data, not code.

- **Programs and priority.** SiAW, AARGM-ER, International, WOSA, Other, in that priority order. Replace them with the real list on Admin › Programs and priority (or in `data/inventory.json` before the first seed).
- **Timezones.** Baltimore is `America/New_York`. Every other lab is `America/Los_Angeles`.
- **Booking rules.** 30-minute slots, 30 minutes minimum, 24 hours maximum, up to 30 days ahead, 5 upcoming bookings or requests per email, bookable around the clock. A purpose needs at least 20 characters.
- **Operational status.** Every bench starts Full Mission Capable. The six sample statuses (in mock mode and with `--sample`) are made up to show the colors.
- **Not Mission Capable benches** can still be booked, with a warning, since a bench may be needed for troubleshooting.
- **Equipment.** The bench list had none, so two items named "Sample equipment" exist in Engineering Lab to exercise bench-plus-equipment bookings. They appear in mock mode and when seeding with `--sample`.

## Known limits

- There is no sign-in for requesters. Identity is the email typed into the form, remembered in a cookie, so anyone who knows an email can view and cancel that person's bookings. Admins share one key. Active Directory replaces both in Phase 2.
- Decisions are shown in the app, not sent: there are no email notifications yet.
- Not built yet: maintenance and downtime windows, check-in and check-out, recurring bookings, notifications, reporting views and the statistics page, API tokens, and requirements-based scheduling. The schema leaves room for each as a new migration.
