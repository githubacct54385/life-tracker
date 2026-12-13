# Decisions (ADRs)

One entry per decision that is costly to reverse. Each says what we chose, why, and what it costs us. To change a decision, add a new entry that supersedes the old one. Do not delete history.

**Status values:** *Accepted* (agreed, build on it), *Verify* (agreed, but it rests on a cloud-provider fact that must be checked in the portal or the provider's docs before we depend on it), *Superseded* (replaced by a later entry; kept for history), and *Withdrawn* (the feature it served is out of scope; kept for history).

| # | Decision | Status |
|---|---|---|
| 0001 | Hosting and database | Superseded by 0021 |
| 0002 | Data access and migrations | Accepted (Postgres `pg` driver since MIG-02) |
| 0003 | Database credentials and network | Superseded by 0021 |
| 0004 | Source control, pull requests, and manual release | Accepted (deploy target changes with 0021) |
| 0005 | Testing strategy | Accepted |
| 0006 | Auth testing and request protection | Accepted (identity mechanics superseded by 0021, sign-in model amended by 0026) |
| 0007 | Dates, time zones, money | Accepted |
| 0008 | Weekly mileage algorithm | Accepted |
| 0009 | Apple Health is parsed in the browser | Superseded by 0031 |
| 0010 | Import fingerprints and commit validation | Withdrawn (finance moved out, 0021) |
| 0011 | Income and transfers are category types | Withdrawn (finance moved out, 0021) |
| 0012 | Frontend and tooling stack | Accepted (Functions model superseded by 0021) |
| 0013 | Public repo, license, and planning documents | Accepted |
| 0014 | Demo parity | Accepted |
| 0015 | Product choices from the spec's open questions | Accepted |
| 0016 | Bank export layout and pending rows | Withdrawn (finance moved out, 0021) |
| 0017 | Navigation and layout | Accepted, amended by 0021 (no Money) |
| 0018 | Integration tests run in CI; locally they are optional | Accepted (Postgres container with 0021) |
| 0019 | Pull request screenshots are release assets | Accepted |
| 0020 | How the API and `shared` are packaged for deploy | Superseded by 0021 |
| 0021 | Move to Cloudflare Workers + Neon Postgres; finance moved out of this app | Accepted |
| 0022 | Spreadsheet reader for the mileage import | Accepted |
| 0023 | A read-only smoke-test identity for the production API | Accepted |
| 0024 | Maintenance documents are stored privately in Cloudflare R2 | Accepted |
| 0025 | A staging environment sits in front of production | Accepted (built in steps, OPS-08) |
| 0026 | The app owns its people: Google sign-in, invitations, and per-person data | Accepted (built in steps, SET-04 to SET-10) |

---

## ADR-0001: Hosting and database

> **Superseded by [ADR-0021](#adr-0021-move-to-cloudflare-workers--neon-postgres-and-move-finance-out-of-this-app) (2026-11-10).** Kept for history. Do not build on the Azure details below.


**Decision.** Azure Static Web Apps (Free plan) serves the React app and runs the managed API (Azure Functions, HTTP triggers only). Data is in Azure SQL Database, serverless, on the free offer. We choose the setting "auto-pause until next month" when the monthly free allowance is used up, instead of "continue and bill".

**Why.** It keeps the cost at $0 as a hard cap, which matches the $0 to $2 target.

**Consequences.**
- The database auto-pauses and the first request after a pause is slow (cold start of up to about a minute). The client shows a loading state and retries once.
- If the free allowance runs out, the app is unavailable until the next month. Accept this.
- The availability check pings the static home page only, never the database, so it does not burn free seconds.
- Checked against Microsoft's documentation in November 2026: each free database gets 100,000 vCore seconds, 32 GB of data, and 32 GB of backup storage per month. Up to 10 free databases per subscription. Auto-pause after 15 idle minutes is fixed. Choosing "bill over usage" can never be switched back to auto-pause, so choose auto-pause at creation. The region of the first free database applies to all free databases in the subscription. An alert on the "Free amount remaining" metric warns before the allowance runs out (AC-OPS-02.5). Still confirm the setting in the portal after creation (AC-OPS-02.4).
- **Region (November 2026):** everything is in **Central US**. West US 2, East US 2, East US and West Europe were restricted for new SQL servers on this subscription, and Central US is the only Static Web Apps API region that accepts them, so the API and database share a region. The subscription is Pay-As-You-Go (real billing, no spending cap), so the budget alert and the free-allowance alert matter.
- **Auto-pause delay:** Microsoft's page says free-tier databases pause after 15 idle minutes, but the created database reports a 60-minute delay. Watch the "Free amount remaining" metric over the first weeks. At 60 minutes, each wake-up uses up to about 1,800 vCore seconds of the 100,000 monthly allowance, so roughly 55 wake-ups a month fit.

## ADR-0002: Data access and migrations

> **Amended by ADR-0021 (2026-11-10, implemented in MIG-02).** The driver is `pg` (node-postgres), not `mssql`. The journal is `migrations.schema_migrations`, in a schema the app role cannot see. Each migration file runs in one transaction; there is no `GO` batch splitting. Everything else (hand-written parameterized SQL only in `repositories/`, numbered journaled migrations that refuse to run if an applied file changed) stands. In the Worker (MIG-03) the same code may use Neon's serverless driver, which has the same API.


**Decision.** The API uses the `mssql` package with hand-written, parameterized SQL, only inside `repositories/`. Migrations are numbered `.sql` files (`0001_create_accounts.sql`) in `db/migrations/`, applied by a small script (`pnpm migrate`, code in `api/src/db/`) that records applied files in a journal table and refuses to run if an already-applied file changed.

**Why.** It keeps SQL visible and reviewable in a portfolio, and makes the "SQL only in repositories" rule easy to check. A query builder or ORM would add a layer to learn for little gain at this size.

**Consequences.** More typing for queries. Every repository function needs an integration test against a real database (see TESTING.md).

## ADR-0003: Database credentials and network

> **Superseded by [ADR-0021](#adr-0021-move-to-cloudflare-workers--neon-postgres-and-move-finance-out-of-this-app) (2026-11-10).** Kept for history. The two-login idea carries over (app role and admin role); the Azure firewall and Static Web Apps details do not.


**Decision.** Two database logins:
- An **app login** for the API with read and write on the app's tables only. No schema changes. Its password lives in the Static Web Apps application settings. Rotate it once a year.
- An **admin login** used only by the release workflow and by the owner locally to run migrations. It lives in the GitHub `production` environment secrets.

The free SWA plan has no fixed outbound IPs and no managed identity, so the database firewall must allow Azure services. The least-privilege app login is what limits the damage.

**Why.** Managed identity needs a paid plan (about $9 per month). We can revisit that if the app ever outgrows the free plan.

**Consequences.** One long-lived password to rotate. **Verify** whether GitHub-hosted runners can reach the database through "allow Azure services". If not, the release workflow opens a firewall rule for the runner's IP and removes it afterward (already sketched in `release.yml`).

## ADR-0004: Source control, pull requests, and manual release

> **Amended by ADR-0025 (2026-11-20).** A staging environment is added in front of production, and a Release will refuse a commit that has not passed on staging. The release stays manual and approved.

> **Amended by ADR-0021 (2026-11-10).** Same release gates. The deploy target is Cloudflare (`wrangler deploy` with a scoped API token), migrations run against Neon, and there is no Azure OIDC login, Static Web Apps "Other" source, or firewall step.


**Decision.**
- The code lives in a **public GitHub repository**.
- `main` is protected: no direct pushes (also for the owner), pull requests only, the required CI checks must pass, the branch must be up to date, conversations must be resolved, squash merge only, linear history, no force pushes.
- **Merging to `main` does not deploy.** Production changes through the manual **Release** workflow (`workflow_dispatch`, `main` only). The job uses the GitHub `production` environment, which requires the owner's approval. Steps: check that CI passed on this commit (waiting up to 10 minutes if CI is still running, and stopping at once if a check failed, so a release can be started right after a merge), log in to Azure with OIDC (no stored Azure password), apply pending SQL migrations, deploy the site and API, write a summary (commit, migrations applied).
- **Migrations run before the deploy.** If a migration fails, nothing is deployed. Because the old code runs for a short time on the new schema, migrations must be backward compatible: expand first, remove later. CI fails on destructive statements unless the file has an explicit `-- allow-destructive` marker.
- The Azure Static Web Apps resource must be created **without** its built-in GitHub deployment (choose "Other", or delete the workflow Azure adds), because that workflow deploys on every push and would bypass the release gate.
- PR preview environments are off on the free plan until we confirm they cannot reach the production database.
- Commit email is the GitHub noreply address. The one-time setup is `scripts/setup-github.sh`.

**Why.** It gives a safe, reviewable path to production even for a solo project, and it is a good portfolio story. A manual release means a bad merge cannot reach real data by itself.

**Consequences.**
- Releasing needs one extra click (the approval). That is intended.
- Rolling back means releasing an earlier fix or revert. Migrations are not rolled back automatically, which is why they must be additive.
- Dependabot, secret scanning, push protection, and CodeQL are enabled (AC-FND-01.3).

## ADR-0005: Testing strategy

**Decision.** A test pyramid: most tests are unit tests, fewer are integration tests, and very few are end-to-end tests. Each acceptance criterion is proven at the lowest level that can prove it. Details are in [TESTING.md](TESTING.md).

**Why.** Unit tests are fast and pinpoint failures. The risky parts of this app (parsing, dedupe, mileage math, auth) are pure logic or database behavior, which the lower levels cover well. End-to-end tests are slow and flaky, so they cover only a few critical journeys.

**Consequences.** The layer rules in ARCHITECTURE.md are also what make unit testing cheap: services depend on repository interfaces and can be tested with in-memory fakes.

## ADR-0006: Auth testing and request protection

> **Amended by ADR-0021 (2026-11-10).** Identity comes from a signed Cloudflare Access token, not the `x-ms-client-principal` header. `ownerGuard` verifies the token (signature, audience, expiry) and compares the identity to the owner setting; it still fails closed and has no bypass. The `OWNER_ID`, `staticwebapp.config.json`, Microsoft-sign-in block, and SWA CLI emulator details below are replaced by Access policy and signed test tokens. The custom-header rule and "no rate limiting" stand.


**Decision.**
- `ownerGuard` reads only the identity header and the owner setting. There is no environment-based bypass. Tests send synthetic owner, non-owner, and missing identities.
- **Who counts as the owner (corrected November 2026).** Static Web Apps passes the API an `x-ms-client-principal` header with `identityProvider`, `userDetails` (the GitHub username), `userRoles`, and a `userId`. That `userId` is **not** the GitHub numeric ID: it is an opaque ID that is unique per app and per user, and it changes if the user is removed and re-added. The owner check therefore compares that `userId` to the `OWNER_ID` app setting, and also requires the `owner` role and the `github` provider. The username is never used, because usernames can be renamed and reused. If the owner is ever removed and re-invited, the ID changes, access fails closed, and `OWNER_ID` must be updated. After the first sign-in, the owner reads their `userId` from `/.auth/me` and stores it as `OWNER_ID`. Until it is set, every request is denied.
- The edge rules in `staticwebapp.config.json` require the `owner` role for every route except the sign-in and demo pages, and block the pre-configured Microsoft sign-in (`/.auth/login/aad` returns 404), because that provider lets any Microsoft account sign in.
- Local development and Playwright use the SWA CLI auth emulator.
- Every non-GET request must carry a custom header (and uploads use it too). Requests without it are rejected. This protects cookie-based sessions from cross-site requests.
- No rate limiting in the API for now. The edge role check plus the 403-spike alert is enough for one user.

**Why.** A test-only bypass is the most common way "fail closed" quietly stops being true.

## ADR-0007: Dates, time zones, money

**Decision.**
- Dates are plain local calendar dates (SQL `date`). One owner time zone is an app setting, used for "this week", "today", and the due-banner. *(Implemented 2026-11-19: the browser sends the Settings value in the `x-owner-time-zone` header on every request. The API uses it, when it is a real zone, to date a new reading, weight or workout, and falls back to America/Los_Angeles otherwise. It is stored in the browser only, so no table or endpoint was needed.)*
- Apple Health workouts are stored as a UTC start time plus a local date derived at import with the owner's time zone.
- Money is `decimal(12,2)` in the database and integer cents in code, converted once at the parser boundary. US dollars only.
- Weight was stored in one unit (pounds), with a setting for pounds or kilograms. *(Weight tracking was removed by ADR-0032.)*

**Why.** It avoids off-by-one-day bugs and floating-point money errors, which are the usual sources of wrong totals.

## ADR-0008: Weekly mileage algorithm

> **Amended 2026-11-10 (owner decision, MIL-02).** The app no longer guesses a missing Friday. The original rule (interpolating a Friday value between the readings on either side, and marking such weeks "estimated") is replaced by the rule below. The original is kept at the end for history.

**Decision.** Weeks run **Friday to Thursday**. Each week has at most one **check-in**: its earliest reading. A reading taken on Saturday (or any day up to Thursday) still counts for that week; the period since the last check-in is then simply longer (8 days instead of 7). Miles for a period are the difference between two consecutive check-in readings. A week with no reading at all is **missing**: the app shows it as a gap ("no reading") and the next period covers the longer gap. Readings are always dated when they are entered (the screen never asks for a date), so a late reading counts for the week it is entered in and an old gap stays a gap; history from before the app comes in through the spreadsheet import, which carries its own dates. Nothing is interpolated or extrapolated, so there are no "estimated" weeks. Two readings on one date keep the higher value, so the result never depends on the order readings were entered.

**Why.** The owner wants the app to be forgiving about a late reading or a missed week but never to invent odometer values.

**Consequences.** Periods can be 6, 7, 8 or more days long. Charts show each period's actual miles as they are, with no scaling to 7 days, so an 8-day period is drawn as an 8-day period (owner decision, 2026-11-10). Editing a reading keeps its date; deleting one removes it for good. Needs property tests: results do not change when readings are added in a different order, and periods join end to end so days and miles add up to the first-to-last change.

**Original decision (superseded).** Each Friday got an odometer value: the actual reading if one was taken that day, otherwise linear interpolation by date between the nearest readings on either side. A week using an interpolated value was marked estimated. No extrapolation past the last reading.

## ADR-0009: Apple Health is parsed in the browser

> **Superseded by [ADR-0031](#adr-0031-workouts-and-the-apple-health-import-are-removed) (2026-12).** The Apple Health import no longer exists. Kept for history.

**Decision.** The Apple Health export ZIP is opened in the browser, in a Web Worker, with a streaming unzip and a streaming XML reader. Only workouts are read. Only the workout rows are sent to the API, which validates them and saves them. Duplicates are detected with a key of start time, type, and duration.

**Why.** Exports can be hundreds of megabytes or more. Uploading them to a managed Function would hit size and time limits. Parsing in the browser also guarantees the file is never stored (hard rule 5).

**Consequences.** Memory limits on iPhone Safari are the risk. **Spike first** (before HLT-03 starts): test with a large synthetic export on a real phone. If it cannot work, fall back to "import from a computer" and say so (AC-HLT-03.7). The architecture gets a browser-side `importers/` module.

**Amendment while building HLT-03 (2026-12-02).**
- **The phone spike became a check on staging.** The owner chose to build first and run the large-export check on a real iPhone before the story is Done (docs/manual-checks.md). Until then the phone limit is provisional (`HEALTH_LIMITS` in `web/src/importers/appleHealth/healthExport.ts`: 2 GiB on a phone, 8 GiB on a computer). A file over the limit is refused before it is read, and a worker that dies is treated the same way, with the same message and nothing saved.
- **Streaming end to end.** `fflate`'s streaming `Unzip` (already a dependency, no new one) feeds a streaming text decoder and a small scanner that reads only the opening tag of each `<Workout>`; the millions of `<Record>` lines and every other file in the ZIP (routes, ECG) are never read. Tests cover ZIPs with sizes in the header and with data descriptors, in pieces from one byte up, and cuts at any point of a tag. The reading runs in a Web Worker; Cancel ends the worker and with it everything it read.
- **What is read.** All workouts. A watch type maps to the app's own where one exists (Running to Run, Walking to Walk, Cycling to Cycle, Swimming to Swim, both strength types to Strength, Yoga, Hiking to Hike) and anything else is `Other`. The length is rounded to whole minutes (seconds and hours are converted); a workout with no readable start, a length under half a minute or over a day is left out and counted. The day is the date as the watch wrote it, and the start time is stored as a UTC instant.
- **Saving.** Rows go to `POST /api/workouts/import` in batches of 500, each one statement and one transaction. Migration 0021 adds a nullable `started_at` to `workouts` and a unique index on person, start time, type and minutes where a start time exists, so sending a row again adds nothing and a failed import can simply be started again. Manual workouts have no start time and are never matched. The server validates every row again and refuses a batch with one bad row. The log event `workouts.import` carries only a row count.

## ADR-0010: Import fingerprints and commit validation

> **Withdrawn (2026-11-10).** Finance and transaction tracking moved to a separate private repository ([ADR-0021](#adr-0021-move-to-cloudflare-workers--neon-postgres-and-move-finance-out-of-this-app)). Kept for history only; nothing here applies to this app.


**Decision.** A transaction's fingerprint is a hash of account, posted date, amount, and cleaned description, plus an **occurrence number** (1 for the first identical row in that account on that date, 2 for the second, and so on). The unique index covers the fingerprint (which includes the occurrence). The preview marks a row duplicate when its fingerprint already exists.

The commit call receives rows from the browser, so it does not trust them: it validates the schema, caps the row count (5,000), recomputes fingerprints, and rejects unknown categories or accounts.

**Why.** Bank rows have no unique ID, and two identical purchases on one day are real (AC-FIN-04.3). Without an occurrence number, either they collapse into one or the unique index rejects the import.

**Known gap.** If a bank changes a description between exports it will look new. Pending rows, the most common cause, are skipped on import (ADR-0016). Imports can be undone (FIN-09) to recover.

## ADR-0011: Income and transfers are category types

> **Withdrawn (2026-11-10).** Finance and transaction tracking moved to a separate private repository ([ADR-0021](#adr-0021-move-to-cloudflare-workers--neon-postgres-and-move-finance-out-of-this-app)). Kept for history only; nothing here applies to this app.


**Decision.** Every category has a type: **expense**, **income**, or **transfer**. "Spent" counts expenses only. This is in the MVP because AC-FIN-07.4 needs it. Automatic detection of transfers between own accounts and splitting a transaction stay in *Next*.

## ADR-0012: Frontend and tooling stack

> **Amended by ADR-0021 (2026-11-10).** The Azure Functions Node v4 model is replaced by Hono on a Cloudflare Worker. Recharts mention of FIN-07.5 below referred to a retired criterion; chart accessibility now applies to mileage and health charts (AC-MIL-03.4, AC-HLT-01.2).


**Decision.** pnpm workspaces (`web`, `api`, `shared`). React, TypeScript, Vite, React Router, TanStack Query, Recharts, Tailwind. zod schemas in `shared/` for every request and response. ESLint and Prettier. `dependency-cruiser` enforces the layer rules. Azure Functions Node programming model v4.

**Why.** These are common, well documented, and recognizable to reviewers. Recharts is quick to build with; its accessibility (text alternatives, colors) is our responsibility and is covered by AC-FIN-07.5.

**Consequences.** Low-stakes choices. Swap a library if it gets in the way, and add a new entry.

## ADR-0013: Public repo, license, and planning documents

> **Amended by ADR-0021 (2026-11-10).** The "primary bank's CSV format" wording no longer applies; there is no bank data in this project.


**Decision.** MIT license. The planning documents are public, so they use generic wording: "a child", "charitable giving", "the primary bank's CSV format", and the wireframes use "Example Bank". Real names, amounts, bank, and dates stay out of the repo.

**Why.** Hard rule 1. The spec describes how the app is used, not who the owner is.

## ADR-0014: Demo parity

**Decision.** `demoApi.ts` and `client.ts` implement one TypeScript interface. A shared contract test suite runs against both, so the demo cannot drift. Every feature story adds its methods to both. A page-level test suite runs the real pages against `demoApi`, with no network.

## ADR-0015: Product choices from the spec's open questions

**Decision.**
- Mood and sleep logging stay in *Next*, not the first release.
- Look: calm and professional, in forest green (primary #2F6B4F, full palette in wireframes-suite.html). Light, dark, and system themes are offered.
- Domain: the free Azure URL for now. Revisit before sharing the demo widely.
- AI-assisted insights: no. The privacy cost is not worth it.
- Family journal: free text, with tags later. The module itself is *Next*.
- Real column layout of the primary bank's export: confirmed from a redacted sample, see ADR-0016. Only column names and fake rows may ever be committed.

## ADR-0016: Bank export layout and pending rows

> **Withdrawn (2026-11-10).** Finance and transaction tracking moved to a separate private repository ([ADR-0021](#adr-0021-move-to-cloudflare-workers--neon-postgres-and-move-finance-out-of-this-app)). Kept for history only; nothing here applies to this app.


**Context.** Redacted samples of the primary bank's checking and credit-card downloads (checked November 2026) showed the real layout. The bank's own download is a **CSV with a header row** (DATE, DESCRIPTION, AMOUNT, CHECK #, STATUS), every field in double quotes except that an empty CHECK # may be written as nothing at all (`,,`), dates as text in MM/DD/YYYY, amounts as decimal text with two places, signed (negative is money out, the same for both account types), a STATUS of Posted or Pending, and newest first. Checking and credit card use the same layout. The owner also keeps an Excel copy made by converting that CSV; it gains a merged title row naming the account, stores dates as text and amounts as numbers, and declares a sheet range far past the last data row. One checking row in the CSV sample had only 4 fields instead of 5 (probably a redaction artifact, but a real file could do the same).

**Decision.**
- The importer accepts **.csv and .xlsx**. The spreadsheet reader already needed for the mileage import (MIL-04) is reused. Limits: 5 MB and 5,000 rows, and a cap on uncompressed size, because an .xlsx is a zip file.
- Layout detection finds the header row by its column names (case-insensitive), so an optional title row above it (as in the Excel copy) is skipped. **A file with no header row is not supported in the MVP**: no real sample needs it. The configurable column mapping is where it would be added later. Trailing empty rows are ignored.
- The CSV reader follows standard quoting. Quoted and unquoted empty fields both mean "empty". It tolerates a UTF-8 byte-order mark and Windows line endings. A row with the wrong number of fields is **rejected with its row number** and the rest still import (AC-FIN-02.7). The parser never guesses which column is missing.
- The title row may suggest which account a file belongs to, but its digits are dropped like any account number (hard rule 5 and AC-FIN-02.5). The same goes for file names: nothing is taken from them.
- Dates are parsed from text with an explicit format, never guessed. Amounts from CSV text are parsed digit by digit into integer cents with no floating point (thousands separators are tolerated). Amounts from spreadsheet cells, which arrive as a mix of whole numbers and decimals, are rounded to cents.
- **Pending rows are skipped** and counted in the preview. A pending row can change date and text when it posts, so importing it would create a duplicate later. The cost is that very recent purchases appear a day or two late.
- The CHECK # column is read but not stored for now. It may help with giving later.

**Status.** Settled. The .xlsx is a conversion of the bank's CSV, and both are supported. Still unknown: whether large amounts ever contain thousands separators or whether other account types (savings, loans) use a different layout. The parser reports an unrecognized layout clearly instead of guessing.

## ADR-0017: Navigation and layout

> **Amended by ADR-0021 (2026-11-10).** The Money destination, transaction editing sheet/panel, CSV bank import rule, and "Upload CSV" quick action are removed. Current navigation: **Mobile:** bottom tab bar with five tabs, Home, Giving, Health, Car, More (Settings inside More). **Tablet:** icon rail with Home, Giving, Health, Car, More. **Desktop:** sidebar with Home, Giving, Health, Car, Settings. Quick actions: add weight, add workout, log odometer, add giving. The rest of this entry is historical.


**Decision.** Decided while reviewing [wireframes-suite.html](wireframes-suite.html).
- **Destinations:** Home, Money, Giving, Health, Car, Settings. **Giving is its own feature**, not part of Money's transaction handling.
- **Mobile (under 640 px):** a bottom tab bar with five tabs: Home, Money, Health, Car, More. Giving and Settings are inside More (Giving first). A sixth tab would be cramped.
- **Tablet (640 to 1023 px):** a left icon rail with labels: Home, Money, Giving, Health, Car, More.
- **Desktop (1024 px and up):** a left sidebar with all six destinations. The active group expands to show its pages.
- **Editing a transaction:** a bottom sheet below 1024 px, including on tablet, and a side panel at 1024 px and up (AC-FIN-05.4).
- **CSV bank import** is desktop only. No "remind me" shortcut on smaller screens.
- **Quick actions** on the dashboard: log odometer everywhere (add workout was removed by ADR-0031, add weight by ADR-0032). Upload CSV on desktop only.
- **Accent:** forest green. **Theme:** light, dark, or system (AC-SET-01.3).

**Why.** It keeps the phone bar at the usual maximum of five tabs while giving Giving its own place where there is room. If Giving turns out to be used often on the phone, promoting it to a sixth tab or swapping it with Car is a small change.

## ADR-0018: Integration tests run in CI; locally they are optional

> **Amended by ADR-0021 (2026-11-10).** The database is Postgres, not SQL Server. The Postgres image is small and runs natively on Apple Silicon, so the "x86 only, slow locally" reason below mostly goes away. CI still always runs integration tests and `CI=true` still turns a skip into a failure. Revisit making them required locally once the Postgres container is in place.


**Decision.** Integration tests that need SQL Server run in a Testcontainers container, one container per run. CI always runs them. On a developer machine they run only if Docker is available, and are skipped with a warning if not. The decision logic (which migrations to run, change detection) is a pure module with unit tests, so the important rules are checked on every machine.

**Why.** The SQL Server image is x86 only, so Apple Silicon needs slow emulation, and Docker is not installed on the owner's Mac. Requiring it locally would slow every change for little gain, while CI on `ubuntu-latest` has Docker and runs the full set before any merge.

**Consequences.** A database bug can first show up in CI. Setting `CI=true` turns the skip into a failure, so CI cannot silently skip. Revisit if a local Docker setup becomes convenient.

Migration code lives in `api/src/db/` (the only non-repository place allowed to import `mssql`), the API's app login is the `db_datareader` + `db_datawriter` user from `docs/azure-setup.md`, and the integration test creates the same kind of login to prove it cannot change the schema.

## ADR-0019: Pull request screenshots are release assets, added by the agent

> **Amended by OPS-05 (2026-11-19).** The upload now runs in GitHub Actions, not in the agent's session. A pull request names its changed screens on a `Screens: Home=/, Car=/car` line under its Screenshots heading, and `.github/workflows/pr-screenshots.yml` runs `pnpm pr-screenshots --pr <n> --from-body` with the built-in token (contents and pull-requests write). Reason: the agent's cloud session cannot use GitHub's GraphQL API or upload release assets, so the script failed there at the GitHub steps (pnpm's "ELIFECYCLE" line was only its echo of the exit code). The script also now uses the REST API only. Everything else below stands: release assets, the `pr-<number>-` names, and the cleanup workflow.

**Decision.** Screenshots for a pull request are taken, uploaded, and attached by `scripts/pr-screenshots.mjs` (`pnpm pr-screenshots`), with no manual step for the owner.
- It builds `main` (before) and the branch (after), serves each with the Static Web Apps CLI using a synthetic owner identity, and screenshots each named screen at 360, 768, and 1280 px.
- Images are uploaded to one prerelease tagged `pr-screenshots`, named `pr-<number>-<screen>-<width>-<before|after>.png`, and the Screenshots table in the pull request is rewritten with links. A screen missing on `main` is marked "new screen".
- The workflow `.github/workflows/pr-screenshots-cleanup.yml` deletes a pull request's assets (by the `pr-<number>-` prefix) when the pull request merges or closes.
- AGENTS.md makes the agent responsible for getting a pull request fully ready, so the owner only reviews.

**Why.** GitHub has no supported API for attaching images to a description, and AGENTS.md forbids image files in the repo. Release assets are not files in the repo or its history, `gh` can upload them, and they can be deleted. Rejected: an orphan branch of images (puts image files in the repo), CI artifacts (need a login and do not show inline), browser automation of drag and drop (undocumented and fragile), and an outside image host (sends content to a third party).

**Consequences.** The repo is public, so the images are public. That is acceptable only because they show synthetic demo data, and the script never serves anything else. Running the script creates a release and tag if they do not exist. The `Release` workflow is manual only, so it is not triggered. If the cleanup workflow fails, old images stay until deleted by hand with `gh release delete-asset pr-screenshots <name>`.

## ADR-0020: How the API and `shared` are packaged for deploy

> **Superseded by [ADR-0021](#adr-0021-move-to-cloudflare-workers--neon-postgres-and-move-finance-out-of-this-app) (2026-11-10).** Kept for history. The Worker is bundled by Wrangler, so the staged-folder packaging and Oryx workarounds no longer apply. The idea of testing the built output (`verify-api-bundle`) should carry over.


**Decision.**
- `shared` stays plain TypeScript for development: `main` points at `src/index.ts`, so Vite, Vitest, and `tsc -p .` need no build step. It also has `tsconfig.build.json` (NodeNext, with declarations) and a `publishConfig` that points at the compiled `dist/`.
- `@life-tracker/shared` is a runtime `dependency` of the API in development, because compiled API code imports it. It is not installed as a package in the deployed folder (see below).
- `scripts/stage-api.mjs` builds the deploy folder `.stage/api`: `pnpm deploy --prod` with the hoisted layout (a flat `node_modules` of real folders that survives being zipped), and no source or config files. `shared` is copied, compiled, to `dist/_shared`, and the script rewrites `from "@life-tracker/shared"` in the compiled files to a relative path. The staged `package.json` has no build script and no dependency on `shared`.
- `scripts/verify-api-bundle.mjs` loads every compiled module in that folder with plain Node. CI and the Release workflow both run it, so a build that only works under Vitest cannot reach production.
- The Release workflow deploys prebuilt folders (`web/dist` and `.stage/api`) with `skip_app_build` and no `api_build_command`, so what CI verified is what ships. The deploy client then cannot detect the API language, so the step sets `FUNCTION_LANGUAGE=node` and `FUNCTION_LANGUAGE_VERSION=22`. (`skip_api_build` is not an input of the v1 action.) Setting the language makes the deploy client run an Oryx build on `.stage/api`: `npm install --production` inside a hidden `.oryx_prod_node_modules` folder (with only `package.json` copied in), a copy into `node_modules`, a plain `npm install` (which deletes any package `package.json` does not list), and `npm run build` if a build script exists. Keeping `shared` in `node_modules` failed three ways in three Release runs: as a `file:` dependency it became a symlink that clashed with the real folder, left out of `package.json` it was deleted, and as a relative `file:` path it did not resolve inside the hidden folder. So `shared` ships as plain files in `dist/_shared`, imported by relative path, and Oryx has nothing to resolve, copy, prune or build.
- The migration CLI is not compiled into the API build. It runs from source with `pnpm migrate`.

**Why.** The first handler that imported `shared` crashed under Node, and nothing in CI ran the built output. A prebuilt, verified folder removes the difference between what is tested and what is deployed, and avoids Azure's Oryx build guessing at a pnpm workspace.

**Consequences.** The staged folder is about 70 MB, mostly the `mssql` dependency tree. Watch it against the Static Web Apps API size limit (**Verify** on the first release). If it gets close, bundle the API with a bundler instead.

## ADR-0021: Move to Cloudflare Workers + Neon Postgres, and move finance out of this app

**Status.** Accepted, 2026-11-10. The full write-up and open items are in the Linear document "ADR-0021: Move to Cloudflare Workers + Neon Postgres". Work is tracked in the Linear milestone "0. Platform migration" (MIG-01 to MIG-07).

**Context.** The app ran on Azure Static Web Apps (Free), Azure Functions, and an Azure SQL free-offer database. Developer experience was poor: the first Release run failed at the Static Web Apps deploy step, serverless auto-pause made the first request slow, GitHub runners needed a firewall workaround, and local development relied on an Azure-specific emulator and header. Separately, the owner decided that bank transactions must not live on an internet-hosted app at all, even encrypted.

**Decision.**

*Scope.* Finance and transaction tracking is removed from this project and handled in a separate private repository. Giving (regular gifts and special contributions) stays. There are no accounts, categories, rules, bank CSV import, or transaction tables here. FIN-01 to FIN-09 are canceled. ADR-0010, 0011 and 0016 are withdrawn. Navigation has no Money destination (see ADR-0017 note).

*Platform.*

| Concern | Choice |
|---|---|
| Web hosting | Cloudflare Workers with static assets (React/Vite build) |
| API | Hono on the same Worker, `/api/*`, TypeScript |
| Database | Neon Postgres (free plan, scale to zero) |
| Login | Cloudflare Access with GitHub as identity provider and an owner-only policy. `ownerGuard` also verifies the signed Access token in the API. |
| Migrations | Numbered `.sql` files via `pnpm migrate`, journaled, admin role only (ADR-0002 model) |
| Database roles | App role (read/write, no schema changes) and admin role (migrations only, GitHub `production` secret) |
| Logging | Workers Logs through the existing allow-listed logger; optional Sentry free tier |
| Release | Same manual, approval-gated workflow; `wrangler deploy` with a scoped Cloudflare API token |
| Tests | Integration tests on a Postgres Testcontainer |

**Why.** One tool (`wrangler`) for local dev, preview and deploy. Owner-only access is still enforced at the edge and again in the API. Neon wakes quickly and offers branching. Total cost stays at about $0.

**Alternatives rejected.** Vercel Hobby + Neon: good developer experience, but no edge identity layer, so login would be application code, and Hobby is non-commercial only. Supabase: free projects pause after a week of inactivity and Pro ($25 per month) breaks the $0 cap. Staying on Azure: the pain is structural.

**Consequences and risks (Verify).**
- **Worker CPU time.** The free plan caps CPU per request, so spreadsheet parsing (MIL-04) happens in the browser and only validated rows are sent, as in ADR-0009. Check current limits in MIG-03.
- **Neon free plan.** Limited compute hours, 0.5 GB storage, and a short restore window. Confirm current numbers on neon.com/pricing in MIG-02. Mitigation: `pg_dump` export procedure (OPS-02).
- **No IP allow-list on the Neon free plan.** Security rests on TLS, long random credentials, and least-privilege roles. Credentials live only in Cloudflare and GitHub secrets.
- **iOS PWA sign-in through Access** is the main unknown. Test early (AC-MIG-04.7).
- **Cloudflare Access free tier.** Confirm the user limit and session length (MIG-04).
- Pricing figures were taken from third-party summaries on 2026-11-10. Confirm on the official pages.
- Rewrite needed for `ownerGuard`, handler wiring, the SQL repositories, the Release workflow, the logger sink, and the setup docs. Until MIG-02 to MIG-07 land, the code in the repo still targets Azure.

**Order of work.** MIG-01 (docs and scope) then MIG-02 (database), MIG-03 (Worker API), MIG-04 (Access), MIG-05 (release), MIG-06 (logging), MIG-07 (decommission Azure). Resume FND-04, FND-05, SET-03, and Mileage work after MIG-05 passes.

## ADR-0022: Spreadsheet reader for the mileage import

**Decision.** `web/src/importers/` reads the owner's mileage history in the browser (MIL-04). CSV goes through a small in-house reader (standard quoting, byte-order mark, Windows line endings). `.xlsx` goes through the `read-excel-file` package (MIT, browser build). The sheet's rows are turned into readings by a pure function (`mileageGrid.ts`) that finds the header row by its column names, reads Date (ISO, US month/day/year, or a date cell) and Start Miles, ignores the sheet's Miles Driven except to compare, and reports a bad row by its row number while the rest still import. Limits follow ADR-0016: 5 MB, 5,000 rows, and 50 MB uncompressed (checked from the zip's central directory before parsing). `write-excel-file` is a dev dependency used only to build `.xlsx` test fixtures in code (no spreadsheet is ever committed).

**Why.** Parsing in the browser keeps the file off the server (hard rule 5) and off the Worker's CPU limit (ADR-0009, ADR-0021). `read-excel-file` is small, maintained, MIT-licensed and reads date cells as dates. SheetJS `xlsx` on npm is no longer published there. Writing our own `.xlsx` reader would mean hand-parsing zip, shared strings and date styles for no gain.

**Duplicates.** A reading is a duplicate when a stored reading has the same date and the same miles. The server skips duplicates in one statement and also within one request, so importing the same file twice adds nothing and the unique-index change is not needed (an old build that logs two equal readings on one day keeps working).

**Miles Driven.** A row's Miles Driven is read as the miles driven in the week that starts on that row (the next Start Miles minus this one). This is the assumption that decides which rows are flagged; confirm it against the real sheet.

**Note.** ADR-0016 (bank layout) is withdrawn, so no finance import will reuse this reader here.

## ADR-0023: A read-only smoke-test identity for the production API

**Decision.** The owner can create one Cloudflare Access **service token** and give its client ID to the Worker as the optional setting `SMOKE_CLIENT_ID`. `ownerGuard` then accepts a token that has no email and whose `common_name` claim equals that client ID, and marks it read-only. `app.ts` allows only GET and HEAD for a read-only identity and answers 403 to every other method. Everything else about the token is checked as for the owner: signature, issuer, audience, expiry. With the setting absent, behavior is unchanged: every service token still gets 403 (AC-MIG-04.3). `scripts/smoke-prod.mjs` uses it to read each list endpoint of the live API.

**Why.** After a release the owner had to read Cloudflare logs by hand to learn why a request failed, because no one else could reach the API. A read-only identity lets the agent check the live API without the owner's login. A permission, password or connection mistake in `DATABASE_URL` shows up on a read just as it does on a write, and a smoke test does not need to change any data.

**Not a bypass (hard rule 9).** There is no flag, no environment check and no unsigned path. The identity is a real Access token that Cloudflare signs, and it exists only if the owner makes the token, adds a **Service Auth** policy to the Access application and sets the Worker secret. Removing the secret, or deleting the token in Zero Trust, ends it. It can never write, so a leaked secret cannot change or delete data. It can read everything the owner's pages show, so treat the client secret like a password.

**Alternatives rejected.** A public health endpoint that reports database status: it would answer without an owner check (hard rule 4). A write-capable test identity: a leaked secret could alter or delete the owner's data. A separate staging Worker and database: more cloud resources to run and pay attention to (cost rule), and it would not show a mistake in the real configuration.

**Consequences.** The owner does the one-time Cloudflare setup in `docs/cloudflare-access-setup.md` section 9. Writing paths (saving a reading) cannot be tested on production by this identity; they are covered by the integration tests, which run under the same least-privilege role grants.

## ADR-0024: Maintenance documents are stored privately in Cloudflare R2

**Decision.** The owner can attach documents (a photo, a screenshot or a PDF that a shop gave) to a car service in the maintenance log (MIL-05 to MIL-08). They are stored in a **private Cloudflare R2 bucket** bound to the Worker. This is a narrow exception to AGENTS.md hard rule 5 ("Do not store uploaded files"), agreed by the owner on 2026-11-19. The rule stands for everything else: spreadsheets and the Apple Health export are still parsed in the browser and discarded.

**Why.** A shop's summary is the proof of what was done, and a photo of it is the simplest way to keep it. R2 is on the platform already in use, so it adds no second cloud, no extra credentials, and no egress fees. Its free allowance should cover a few dozen small documents a year (verify the current allowance and whether R2 asks for a payment method before the bucket is created, because the target cost is $0).

**Limits that keep the exception small.**
- Only maintenance documents, only attached to a service, at most 10 per service.
- JPEG, PNG, WebP or PDF, checked from the file's own first bytes and not its name or the type the browser claims.
- At most **100 MB per file** and **250 MB per service** (raised from 5 MB on 2026-11-19, after a real 36 MB shop scan was refused). 100 MB is also the most the Worker accepts in one request on the free plan. The Worker streams an upload straight into R2 and a download straight out, and never holds a file in memory. A bigger limit would need uploads direct from the browser to R2, which means access keys and bucket CORS; that is not worth it for one user's paperwork. R2's free allowance is 10 GB, so the per-service total stops one service from using a large share of it.
- The screen shows a file's size before it is stored (the owner presses Add) and the size of every stored document and each service's total, so the owner sees what is being kept.
- The browser shrinks photos before sending, which drops location and camera data. Photos open full screen in the app; a PDF opens in the browser's own PDF viewer in a new tab (an app-framed PDF would need looser frame headers, and iPhone Safari shows only the first page of a framed PDF). A Download button saves a copy under a made-up name; the copy then lives on the phone outside the app, so it is a deliberate tap and never automatic.
- A PDF can be made smaller by a checkbox, off by default (MIL-07.14 to 07.17). The browser draws each page with pdf.js (the legacy build, for older iPhones) and writes the pictures into a new PDF, so nothing leaves the phone. The text can then no longer be selected or searched, and the screen says so. The copy is used only if it is smaller. Pages are drawn 1600 pixels on the longest side at JPEG quality 0.72, one at a time, so memory stays at one page; a PDF over 150 pages is refused. pdf.js is loaded only when the box is ticked, so the rest of the app is no bigger. The PDF writer is about 60 lines of our own (`pdfWriter.ts`) rather than another dependency. Alternatives left out: stripping or recompressing images inside the PDF (keeps text, but needs a large PDF library or a server), and doing it in the Worker (CPU and memory limits on the free plan).
- Several files can be chosen at once (MIL-07.18 to 07.20). They are stored one at a time, in order, each through the same upload and the same server checks, so a large batch never becomes one large request and the 100 MB per file, 250 MB and 10-document limits apply exactly as before. A file that fails stays in the list; a full service stops the rest, which stay in the list. The browser leaves out files over the size limit or beyond the room left before sending anything. There is no new API: the server still sees one file per request.
- Random storage keys. The original file name is not kept. Nothing about a document is logged (hard rule 6).
- The bucket has no public access. A document is read only through the API after the owner check, with `nosniff` and `Cache-Control: private, no-store`.
- Deleting a document or its service deletes the file. Demo mode never touches storage (hard rule 7).
- "Export my data" must include the documents when it is built.

**Alternatives rejected.** AWS S3: a second cloud account, credentials in the Worker, and a billing risk against the $0 rule. Storing the images in Neon: no new service, but the free database is small (0.5 GB), and images bloat backups and restores. Cloudflare Images: a paid service.

**Risks.** A document can show a name, address, VIN, licence plate or card digits, so it is treated as sensitive. R2 has no point-in-time restore like the database, so a deleted document cannot be brought back. Testing real uploads is safest on a staging environment, not on the owner's production data.

## ADR-0025: A staging environment sits in front of production

**Decision.** The app gets a second, complete copy called **staging**: its own Cloudflare Worker (`life-tracker-staging`, from the `staging` environment in `api/wrangler.jsonc`), its own **separate Neon project** (database `lt_staging`), its own R2 bucket (`life-tracker-documents-staging`), its own Cloudflare Access application, and its own GitHub `staging` environment with its own secrets. It holds **synthetic data only**.

The path to production becomes: merge to `main`, CI passes, **staging deploys automatically** (migrations first, then the Worker, then a smoke test), and the manual, approved **Release** deploys to production only a commit that has passed on staging. Merging still does not deploy to production (ADR-0004).

It is built in steps (OPS-08):
1. The Wrangler `staging` environment, the setup guide ([docs/staging-setup.md](docs/staging-setup.md)) and this ADR. *(done)*
2. The owner creates the Neon project, the Access application and tokens, and the GitHub environment. *(done 2026-11-20)*
3. The staging workflow (`staging.yml`: migrate, deploy, smoke test, then the `staging-smoke` commit status) and the smoke test. *(done)* The sample data (`pnpm seed:staging`, `--reset` to start over) refuses any database not named `lt_staging`. *(done)*
4. The Release gate on the `staging-smoke` status: Release reads the commit status and refuses a commit whose staging smoke test did not pass. *(done)*

**Why.** Changes that touch the schema, the login or storage cannot be fully proven by tests on a laptop and in CI. Staging runs them on the real platform without risking the owner's data. It comes first because the planned move to sign-in with Google and per-person data (SET-04 onward) is the riskiest change so far, and its migrations should be rehearsed on a copy before production sees them. It is also a good portfolio story.

**Rules that keep it safe.**
- **A separate Neon project, never a branch of production.** A branch starts as a copy of production's data, and deleting rows later does not remove them from the branch's history.
- **Synthetic data only.** Staging never receives a real spreadsheet, health export or document. The seed script builds data from code and refuses to run unless the database name is `lt_staging`.
- **Nothing is shared with production.** Different Worker, database, bucket, Access application (so a different `ACCESS_AUD`), passwords and tokens. Settings and secrets live in Cloudflare and GitHub, not in the repository (hard rule 2).
- **Staging stays behind Cloudflare Access**, owner only, and the API fails closed there too (hard rule 4). This holds even after a new login is tried on staging.
- **One deploy path each.** The staging workflow only ever runs `wrangler deploy --env staging` and uses only the `staging` environment's secrets. The Release workflow only deploys production. A test fails the build if either changes. A Cloudflare token cannot be limited to one Worker, so this workflow design, not the token, is the safeguard.
- **Wrangler without `--env staging` means production.** The setup guide says so in capitals where it matters.

**Alternatives rejected.** A Neon branch of production for staging: it copies real data. A staging database inside the production project: one mistake in a connection string reaches real data. Preview deployments per pull request: still off (ADR-0004), and they would multiply the secrets. Skipping staging and relying on CI: it cannot rehearse a migration or a login change on the real platform.

**Consequences.** Another Worker, Neon project and Access application to look after, all on free plans, so the $0 rule holds (verify each vendor's limits before creating the resource). The Release workflow gains a check. A migration is applied twice, staging first, which is the point. The seed data and the smoke test need upkeep when the app changes.


---
## ADR-0026: The app owns its people: Google sign-in, invitations, and per-person data

**Decision.** Life Tracker stops being a one-person app. The app keeps its own list of people and decides who may in.
- **Sign-in:** Google only (OpenID Connect, authorization-code flow with PKCE) for version 1. No passwords are stored. The Worker verifies the ID token and requires a verified email.
- **People:** a `users` table (id, email, role `admin` or `user`, status, joined, last sign-in). Access is by invitation only. An admin invites by Google email on the Admin page, or approves a request made from the public homepage.
- **Sessions:** a signed, `HttpOnly`, `Secure`, `SameSite=Lax` cookie. The person's row is read on every request, so removing access blocks the next request. Writes keep the custom-header check (ADR-0006).
- **Per-person data:** every table that holds a person's data gets a `user_id`, added nullable, backfilled to the owner, the code switched, then `NOT NULL` and per-person unique rules in a later Release (the usual additive path). Every repository query is limited to the signed-in person. Another person's row answers "not found", never "forbidden". Documents in R2 are keyed per person.
- **Admin page:** lists people with email, role, status and last sign-in. It never shows another person's data. An admin can invite, remove access (reversible), and delete a non-admin's data (permanent, typed confirmation). An admin cannot delete their own data or another admin's. Every admin action goes in an audit log keyed by user id.
- **Self-service:** a person (not an admin, in version 1) can delete all their own data. It uses the same deletion routine as the admin's delete, including documents in R2.
- **Public surface:** exactly the homepage, the login page, the demo, the Google sign-in callback, and one write route for "request access" (protected by Cloudflare Turnstile, a rate limit and a cap). Every other route refuses an unsigned request, and a test proves it for each route.
- **Cloudflare Access:** stays in front of **staging** as an extra layer while this is built. For **production** it is removed from the app routes in the last Release of the plan ([docs/multi-person-plan.md](docs/multi-person-plan.md)), after staging has proven the new sign-in.
- **Email:** Resend, to the owner only (a "new access request" note with no message text) while there is no verified domain. Resend cannot send to other people without one (verify on Resend's docs at setup). The owner tells invited, approved or deleted people by hand, using copy-ready messages on the Admin page. A domain would later allow emails to them, as a small separate slice.
- **Demo:** kept. The homepage offers "Try the demo", "Sign in" and "Request access". The demo never calls the real API (hard rule 7) and shows a visible banner.

**Why.** The owner wants to invite family and friends and show the app on a résumé. Cloudflare Access keeps its allow-list in a dashboard, cannot front a public homepage, and makes the owner leave the app to add anyone. An app-owned list with Google sign-in is the usual pattern for a small invite-only app, needs no password storage or reset flow, and keeps the owner inside the app.

**Rules that keep it safe.**
- **Fail closed (hard rule 4, reworded).** If the person cannot be confirmed as an active, invited user, the API returns nothing. Nothing in a response, log or error says whether an email has an account.
- **No test-only bypass (hard rule 9, reworded).** The guard reads no environment flag. Tests sign synthetic Google ID tokens with a throwaway key and pass that key in.
- **Row-level security as a backstop (decision).** Application queries are limited by `user_id`, and a test per route proves person A cannot touch person B. Postgres row-level security keyed to a per-request setting is added as defence in depth only if SET-04 shows it can be done without breaking the pooled connection. If not, the per-route tests are the safeguard, and this ADR gets a note.
- **Secrets** (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `SESSION_KEY`, the Resend key, the Turnstile secret) are Worker secrets, never in the repository, logs or telemetry (hard rules 2 and 6). Emails are stored in the database only.
- **Rehearsal.** Every step runs on staging first (ADR-0025), including the per-person migration with owner-shaped rows.
- **Admin who leaves.** An admin's data cannot be deleted from the Admin page or by the self-service button in version 1, and an admin cannot be removed either, so nobody can lock the owner out. An admin leaves only by the owner changing the database directly (decided 2026-12-02). A "make someone else admin" feature is a later decision.

**Not chosen.**
- Cloudflare Access for every person: needs dashboard edits for each invite, and no public homepage.
- Passwords in the app: adds hashing, reset, breach and lockout work for no benefit over Google.
- A separate database or Worker per person: more resources and cost (cost rule), and no easier to prove isolated than per-person queries and tests.
- Letting any Google account in and deciding later: the app would become the only gate with nothing in front, and strangers could create rows.

**Consequences.** Hard rules 4 and 9 and the product description are reworded in AGENTS.md, SPEC.md and README.md. A privacy note ([docs/privacy.md](docs/privacy.md)) says what is stored and how it is deleted. Deleted data stays in Neon's backups until the restore window ends, and the note says so. The build is split into SET-06 (this ADR), SET-04 (per-person data), SET-07 (Google sign-in), SET-10 (public homepage), SET-08 (Admin page), SET-05 (request access) and SET-09 (self-service delete).

**Amendment while building SET-07 (2026-12-01).**
- **Order of checks.** A request is for the person named by a valid sign-in session, whose row is read fresh on every request. Only when there is no valid session does it fall back to the Cloudflare Access owner check. That keeps the old path working for the owner and the smoke test (ADR-0023) until the cutover, and it lets an invited person who is not the owner through staging once the owner has also added them to the staging Access policy: Access is the outer layer there, the session is what names the person. After the cutover the Access path is the thing that is removed.
- **Sessions are stateless.** The cookie holds only the person's id and an end time, signed with `SESSION_KEY`. Removing access works at once because the row is read every request. Sign out clears the cookie in that browser; a copy of the cookie stolen earlier would stay valid until it ends or the person is removed. Thirty days is the owner's choice. A per-person session version, to end every session at once, can be added later if that matters.
- **Invitations** are a table (`invites`, migration 0016): one open invite per email, used once, expiring after 14 days. Signing in with the invited, verified email creates the person as an ordinary user and uses the invite in one transaction. Until the Admin page (SET-08) an invite is made with `pnpm invite:create` on staging.
- **No account is revealed.** A bad state, a bad token, an unverified email, no invite, an expired invite and a removed person all end at the same address with the same words. Google being unreachable is told apart (it is not the person's fault) as "sign-in is not available".
- **Admin page (SET-08, first part).** `/api/admin/*` and the Admin page are for admins only; for anyone else every admin route answers "not found", the same as a path that does not exist. The role is read from the person's row on every request. Admin code reads only `users`, `invites` and `admin_audit`, and a test fails if it ever names a table that holds a person's data. An admin cannot be removed, by anyone, themselves included, so nobody can lock the owner out. Removing access is reversible and keeps data. Each admin action (invite, remove, restore) is recorded by user id only, never an email. `GET /api/me` tells a screen the person's own role so it can show or hide the Admin entry; it decides nothing, the server decides every permission itself. Permanent delete and per-person settings follow in later parts of SET-08.
- **A pretend Google for tests.** `GOOGLE_BASE_URL` points the Worker at a pretend Google on this computer for the browser tests. It is accepted only for a plain-http address on this computer (the same rule as Cloudflare Access's key address) and otherwise ignored, so setting it on a deployed Worker changes nothing. The tokens must still verify against the pretend Google's published keys.
- **Public surface so far:** the health check and `GET /api/auth/google/start`, `GET /api/auth/google/callback` and `POST /api/auth/signout`. A test lists them and proves every other route answers 401 to a signed-out request.


---

**Amendment while building SET-08 permanent delete (2026-12-02).**
- **One routine** (`personDataService.deleteEverything`) erases a person for both the admin's "Delete data" and the person's own "Delete my data". It decides nothing about who may ask: the callers do.
- **Order.** (1) Delete their documents in R2. (2) Delete every row of every person table, their invitations and the person in one all-or-nothing database step. If a step fails before step 2 finishes, the person's rows are all still there, they can still sign in, and running it again is safe. Nothing is blocked while it runs: a row added meanwhile goes with the rest, a row added after is refused by the database because its person is gone, and a document saved by a request that was already running is removed after step 2.
- **Every table is covered or a test fails.** The routine walks `PERSON_TABLES` (`api/src/db/personTables.ts`); the integration test seeds a row in each listed table, and a test fails if a table holding a person's data is not listed.
- **Typed confirmation is checked by the server**, not only by the page: the request carries the person's email and it must match. An admin cannot be deleted, whoever asks and whatever is typed.
- **Audit log.** The deletion is recorded first (admin id, action `delete_data`, target id). When the person is deleted the record keeps its other fields and loses the pointer to them (`ON DELETE SET NULL`). A person's own deletion is not an admin action and is not written to the admin log.
- **Backups.** Deleted data stays in Neon's restore window until it passes (docs/privacy.md).

**Amendment while building SET-11 sign in with Microsoft (2026-12-02).** The earlier decision that Google is the only sign-in is replaced: **Google and personal Microsoft accounts**.
- **Personal accounts only** (the owner's choice). A work or school account belongs to an organisation whose admin can change the email on it, so matching an invitation by that email would be weaker for an invite-only app. The Worker checks the ID token's tenant against Microsoft's personal-accounts tenant (`9188040d-6c67-4c5b-b112-36a304b66dad`) as well as the signature, issuer, audience, expiry and nonce, and uses Microsoft's "consumers" addresses, which take personal accounts only. A token with no email (it reads `email`, then the account's sign-in name) or one that says the address was not verified is refused.
- **One flow, two profiles.** The same code runs the authorization-code flow with PKCE for both providers (`api/src/auth/google/oidc.ts`), and a small `ProviderProfile` says what each asks for and what its token must prove. The sign-in cookie records which provider started the attempt, so one started with Google cannot be finished as Microsoft, or the other way round. The Microsoft module is `api/src/auth/microsoft/oidc.ts`; the routes are `/api/auth/microsoft/start` and `/callback` beside Google's, both open to a signed-out visitor and listed in the public-surface test.
- **One person per email address** (the owner's choice). Matching, invitations, sessions, removal, deletion and cancelling are the same code for both, so an address used with both is one person with one row. The log events do not say which provider was used.
- **Not set up is safe.** Without `MICROSOFT_CLIENT_ID` and `MICROSOFT_CLIENT_SECRET` the Microsoft start address sends the browser to the login page's "not available" note and Google is untouched. (Google's start address still answers 503 when it is not set up, as before.)
- **Tests.** A pretend Microsoft checks what Microsoft checks (client id and secret, redirect, PKCE) in unit tests and, served beside the pretend Google, in the browser tests. Its address is honoured only when it is a plain-http address on this computer, and its tokens still have to carry the real personal-accounts tenant, so nothing is bypassed (hard rule 9). Whether a real personal account's token carries the `email` claim is checked in the manual check on staging (AC-SET-11.7).

**Amendment while building SET-08 cancel invite (2026-12-02).**
- **One tap, no confirmation** (the owner's choice): an invitation is easy to make again, so cancelling is reversible. `POST /api/admin/invites/:id/cancel` deletes an invitation that is still waiting, open or expired (`DELETE ... WHERE used_at IS NULL`), so a used invitation is never touched. If it is already used, already cancelled or never existed the answer is `404 not_found` and the page says it is no longer waiting. Only admins can reach it, like every admin route.
- **Audit.** Cancelling writes `cancel_invite` with no target and no address, like `invite`. Migration 0022 adds the word to the allowed actions (the list only grows).
- The button is on each row of "Invitations" next to "Renew invite", with the name "Cancel invite for <address>" so it matches what is on screen. It also works on the sample people in the demo's own memory, and is blocked in the read-only public demo.

**Amendment while building SET-08 per-person settings (2026-12-02).**
- **Which settings.** The time zone follows a person between devices (it was joined by a weight unit until ADR-0032 removed it) (table `user_settings`, one row per person, null for a value never saved; migration 0020; listed in `PERSON_TABLES`, so deleting a person deletes it). The theme stays on each device, because a phone and a laptop can differ. The weekly workout goal already had its own per-person route.
- **Routes.** `GET` and `PUT /api/me/settings` always act on the signed-in person and name no one else. A save keeps a value that is left out, refuses a time zone that is not a real one and a unit that is not lb or kg, and logs `account.save_settings` with no fields.
- **Sync.** When the app frame opens for a signed-in person (not in the demo), it fetches the saved settings once. With nothing saved yet, this device's values are saved to the account, so nobody sets anything again. With values saved, they replace this device's, and the screens draw again (the frame remounts) so the unit and zone are right. A value the account lacks is filled from the device. Changing either in Settings also saves it to the account; if that fails, the page says it is saved on this device only. The browser still sends its time zone with every request, now taken from the synced value.

**Amendment while building SET-10 pull request 2, the read-only demo (2026-12-02).**
- **The demo is the real app.** `DemoApp` renders the app's own routes under `/demo` (router basename) with `createDemoApi({ readOnly: true, rolling: true })`, so the screens cannot drift from the real ones. The menu has only Home, Giving, Health and Car; the other addresses lead back to the demo's Home screen. The mileage import walkthrough and the demo grocery list are dropped, so AC-DEM-02.1 to 02.3 are retired. The demo ribbon stays.
- **Read-only by the data layer.** Every method of `Api` that writes is in `DEMO_WRITES`; in the read-only demo each announces the demo note and rejects with `DemoReadOnlyError`. A test fails if a method of the interface is in neither the reads nor the writes list. `FailureText` shows the demo note instead of the page's own "could not be saved" text. The note shows at the top of the screen with a link to Request access, and can be dismissed.
- **Dated from today.** `rolling` seeds the odometer, gifts and services relative to today's date, so every chart and the "This week" card are full whenever someone looks. The fixed seed stays for tests.
- **Lighthouse** measures `/demo`, `/demo/car` and `/demo/health`. The first-screen JavaScript is 177.4 KB against the 180 KB budget, so little room is left: load heavy code later rather than raise the budget.

**Amendment while building SET-10 pull request 1, the homepage (2026-12-02).**
- **Split.** SET-10 is two pull requests: this one (homepage, login link back, redirects, public-surface test, demo banner link) and a second for the read-only demo (AC-SET-10.3, 10.8 to 10.15).
- **The main address decides.** The app frame's layout route asks `GET /api/me` once when it opens (`api.checkSignedIn()`, which treats a 401 as "no" and never as a redirect). At `/`, a visitor sees the homepage and a signed-in person the app's home screen. At any other app page a visitor is sent to the login page, because a page with no data of its own (for example Car) makes no call that would return a 401. If the check fails (server down or no signal) the app is shown, never the homepage, so a problem is not mistaken for being signed out. The frame stays mounted while moving between pages.
- **Homepage links.** "Try the demo" and "Request access" are plain links (the demo is a separate app; the request page has its own security policy, see the SET-05 amendment). "Sign in" goes to the login page, which now has a link back.

**Amendment while building SET-05 request access (2026-12-02).**
- **One public write.** `POST /api/access-requests` (plus the read `GET /api/access-requests/form`, which says whether the door is open and gives the public Turnstile site key) are registered before the identity check, like the sign-in routes. The write needs the custom request header, takes an email and a message of up to 200 characters, and answers the same (`202`) for a new email, a repeat, and an email that already has access. A test lists every other route as closed to a signed-out visitor.
- **Bot check, cap, merging.** Cloudflare Turnstile is verified on the server before anything is stored; without its secret or site key the route answers `503` and stores nothing. One row per email (the same email merges, and an empty repeat keeps the earlier message), at most 50 waiting (`429` beyond, nothing stored), requests older than 30 days are deleted whenever the list is read or a request arrives. "A limit per address" is read as that one-row-per-email rule.
- **Email to the owner only.** Resend sends one short note with no request text, after the request is stored. A failed or missing email never loses the request. A repeat of the same email does not email again.
- **Content Security Policy per page.** Only `/request-access` may load a script and a frame from `challenges.cloudflare.com`; every other page keeps the strict policy. A router link from another page would keep that page's policy, so "Request access" on the No-access page is a plain link that loads the page fresh.
- **Approve, decline.** Approving makes an invitation (the SET-08 invite, audited as `invite`) and deletes the request; declining deletes it (audited as `decline_request`; migration 0019 adds the word). The audit line holds no email. Deleting a person also deletes a request made with their address.

**Amendment while building SET-09 self-service delete (2026-12-02).**
- **No id in the request.** `POST /api/me/delete` takes only the typed email and always acts on the signed-in person, so there is no way to name someone else. It uses the same routine as the admin's delete. An admin is refused (`409 cannot_delete_admin`).
- **Nothing is blocked while deleting** (this changes the SET-08 note above): a person whose file store call fails is still signed in and presses the button again.
- **After deleting** the session cookie is cleared, the browser clears the grocery list kept on the device, and the person lands on `/data-deleted?on=<date>`, a page outside the app that shows only the date. Signing in again is the ordinary refusal (no invitation, no account).
- **Privacy page** in the app at `/privacy`, outside the app shell, with the same text as docs/privacy.md (a test keeps key sentences in step).
- **Demo:** the demo person is the sample owner (an admin), so the demo API refuses deleting; a test builds the demo API with an ordinary person to show the flow. SET-10 decides who the public demo person is.

**Amendment while rehearsing the cutover on staging (2026-12-02).**
- **Why.** Cloudflare Access in front of staging meant an invited person had to pass a second login (GitHub) before reaching the app's own sign-in. The owner asked to remove it, which is step 6 of `docs/multi-person-plan.md`. It is done on staging first.
- **How, with no code in the gate.** The Worker already names the person by the session and refuses everything else, so nothing in the gate changes. On the staging Access application the owner keeps the smoke token's **Service Auth** rule first and adds a **Bypass for everyone** rule below it (`docs/staging-setup.md` section 11). The smoke test (ADR-0023) still arrives with a signed Access token and still reads data; visitors arrive with none and meet only the open routes. Rolling back is deleting the Bypass rule.
- **Sign out** is chosen by the build: staging ends the app's session and goes to `/login`; production and local builds keep the Access sign-out until production's own cutover, which changes one line (`signOutUrl` in `web/src/settings/preferences.ts`). The owner signs in with Google or Microsoft as the same admin row, matched by address (AC-SET-07.10).
- **Not decided here.** What replaces the smoke token on production when its Access application is removed (a public-only smoke test, or a dedicated read-only smoke person). Decide that before the production cutover.

## ADR-0027: The grocery list is kept on the device so it works with no signal

**Decision.** The grocery list (GRO-01) is the one exception to "the app stores nothing about a person on the device" (SPEC 6.10, AC-FND-05.2). The phone keeps two things in the browser's IndexedDB, in one small database used by one module (`web/src/groceries/offlineStore.ts`):
- **A copy of the list** as this phone last saw it, with the changes made since.
- **A queue of changes** not yet sent: add, edit, remove, and clear.

Nothing else is kept. No health, mileage, giving, document or account data is saved on the device, the service worker still never touches `/api/*`, and a test checks both.

**How it behaves.**
- Offline, the list opens from the saved copy under an "Offline" notice. Adding, ticking, editing and removing show on screen at once and join the queue.
- The queue is sent in order when the browser says it is online again, when the app comes back to the front (`visibilitychange`), and whenever the list is opened. It does not rely on Background Sync, which iOS Safari does not support.
- Adds are safe to send twice, because the browser chooses each item's id (ADR-0026 per-person ids, GRO-01). Changes to one item that are still waiting are folded into the last one, and an item added and removed while offline is never sent.
- **Latest change wins.** An edit replaces the whole item on the server, and the change that reaches the server last is the one that stays. There are no timestamps and no merging. If two phones change the same item, whichever reaches the server last wins. A phone that is offline for a long time can therefore overwrite a newer change made elsewhere. For a shopping list that is the right size of rule.
- **Refusals are shown, never lost silently.** If the server refuses a waiting change (the item was removed on another device, or the list is full), the change is dropped from the queue and the screen says which one, until the person dismisses the message. A failed send because of no signal, a sign-in problem or a server error leaves the change waiting.
- Once the queue is empty the saved copy is replaced by the server's list, so the screen and the server match. **The server is always the source of truth.**

**When the copy is deleted.** At sign out, at "Finish trip" and "Clear list", and by "Delete my data" (SET-09 must call `clearGroceryDevice`). Signing out of a shared or lost phone therefore removes the list. A phone that is lost while signed in still holds the list, which has item names only; the person can sign out of Google or remove access, and the next sign-in as someone else replaces the copy with theirs.

**Why.** The owner shops in stores with poor signal. Reading the list and ticking items must work there. Keeping only the grocery list, on the device, behind one module, keeps the privacy promise as close to its original as the feature allows.

**Not chosen.**
- Caching `/api/groceries` in the service worker: it would be hard to queue changes, to clear on sign out, and to keep other API answers out.
- Background Sync: not available on iOS Safari.
- Merging changes by timestamp or per field: more code and more ways to be wrong, for a list of item names.
- Keeping any other data offline: out of scope; health, mileage, giving and documents stay online only.

**Consequences.** SPEC 6.10 and the README privacy line say "no private data stored on the device, except the grocery list". `docs/privacy.md` says what the device holds and when it is cleared. A new test-only dependency, `fake-indexeddb`, lets the module be tested without a browser.

## ADR-0028: Releases are tagged, and the GitHub Release page is the changelog

**Decision.** The last step of a successful Release tags the deployed commit and publishes a GitHub Release (OPS-11). The tag is the date plus a counter for that day, for example `v2026.11.25.1`. The release notes list the merged pull requests since the previous release, grouped by story key, and name any migration that ran. **There is no `CHANGELOG.md`, and the workflow never commits to `main`.** The app shows its tag and short commit in Settings, About. Staging and local builds also show a "Staging" or "Local" strip on every page, and production shows none.

**Why.** A tag per release makes the history easy to read and a bad release easy to find. Date tags need no decision about major or minor versions for an app with one deployment. A changelog file would need the release workflow to commit to protected `main`, which breaks the rule that nobody pushes there and the noreply-email check. Squash-merge subjects already start with the story key, so the notes need no extra writing.

**How it is built.** `scripts/release-notes.mjs` works the tag and notes out from the git history, with the logic in `scripts/release-lib.mjs` and its tests. The step runs in `release.yml` before anything is changed, and a **dry run** input stops after it. Tagging is the final step, so a release that fails anywhere earlier creates no tag and no release. Only release tags (`vYYYY.MM.DD.N`) count, so the `badges` and `pr-screenshots` releases are ignored. The release job is the only one with `contents: write`.

**Rolling back** is a new Release of a fix or a revert, never an automatic migration rollback (see ADR-0004 and docs/setup.md).

**Not chosen.** Semantic version numbers (a decision on every release for no benefit here), a committed `CHANGELOG.md` (needs write access to `main`), and a plain-English summary written by hand for each release (it would drift from what shipped).

## ADR-0029: Homework plans store only what the parent types about the plan

**Decision.** HWK-01 adds four tables, each with `user_id`: `homework_plans` (name, start and due dates, weekday pattern), `homework_tasks`, `homework_off_days` and `homework_marks` (what was typed or picked for a task on a day). All four are in `PERSON_TABLES`, so "Delete my data" and an admin's delete remove them, children first.

**What is not stored.** No child's name, birthdate, photo or school. There is no child record and no child login: the parent marks work on their own account. The plan form tells the parent to use a nickname or a plan name, because a free-text field cannot be checked for a real name.

**Dates.** Plan and mark dates are plain dates with no time zone. "Today" and "this day has not come yet" use the person's time zone setting, sent with each request (SET-08).

**Rules held in the database as well as the service.** Due date not before start, at most 365 days between them (366 days inclusive), a weekday pattern of 1 to 127, a choice board of 2 to 12 options, one mark per task per day, one position per task in a plan. Two quick taps on the same day make one mark (an upsert on the task and day).

**Why.** The owner wants the parent to track a child's packet without the app holding anything that identifies the child. Everything else follows ADR-0026: one person's plans are invisible to another, and a plan id from someone else answers "not found".

**Amendment (HWK-02).** Each mark also stores `done_on`, the person's own date when it was first recorded, kept apart from the day it is for. A day whose last mark was recorded on a later date is "made up". A changed mark keeps its first date, and clearing then marking again records a new one. Missed, owed, days left and overdue are never stored: they are worked out from the marks, the breaks and the person's today every time (`shared/src/homeworkProgress.ts`), so they cannot drift.

**Amendment (HWK-03).** A new plan is made by copying an old one: the repository does it in one transaction (the new plan, then the source's tasks with their options in order, selected by the source's id and the same person), so there is never a plan without its tasks. Marks and breaks are not copied. The plans list works out "finished" (the due date is before the person's own today), done, made up and owed from the stored marks with the same `homeworkProgress` the plan page uses, in three queries for the whole list. Finished plans stay in the list and stay editable, so a late day can still be made up. Deleting a plan removes it and, by `ON DELETE CASCADE`, its tasks, breaks and marks. Both new routes check the person like every other homework route, so someone else's plan answers "not found".

**Amendment (HWK-04).** A task can be marked `pick_one` (a new column, false by default, so every existing plan behaves as before). The `pick_one` tasks of a plan form one "pick at least one" group: a day is complete when every other task is marked and at least one task of the group is marked, so a school packet that asks for a reading log plus one or more of six categories fits (the reading log is a normal task, each category is a choice task in the group). A plan has at most one group. With no group the rule is unchanged, every task. Missed, made up and owed are still worked out from the marks (`homeworkProgress` takes the group's task ids as an optional last argument), so nothing new is stored but the flag. A copy of a plan keeps the flag.

## ADR-0030: The same five menu entries at every screen width

**Decision.** The phone tab bar, the tablet icon rail and the desktop sidebar all list the same five entries: Home, Giving, Health, Car and More. Settings, Groceries and Homework are reached from More on every width. This amends ADR-0017 as amended by ADR-0021, which gave the desktop sidebar a Settings entry instead of More.

**Why.** The desktop list was written when Settings was the only thing in More. Groceries (GRO-01) and Homework (HWK-01) were then added to More only, so on a wide screen they had no menu entry and could be reached only from the Home cards. A feature must be reachable on every screen size, so there is now one list (`MAIN_NAV` in `web/src/nav/destinations.ts`) and a new feature is added to the More page once. The cost is that desktop loses the one-click Settings link. The wireframes (wireframes-suite.html) still show the older desktop sidebar.

## ADR-0031: Workouts and the Apple Health import are removed

**Decision.** Life Tracker no longer tracks workouts. The owner uses a separate application for them. The following are removed: logging workouts (including push-up counts, running, weightlifting and cardio), the weekly workout goal and chart, the weight-and-workouts chart, the workout tiles and counts on Home, the Apple Health import, and the `/api/workouts` routes. Migration `0026_drop_workouts.sql` deletes every workout row and the weekly-goal rows for every person and drops the `workouts` and `workout_goals` tables. Health now holds weight only. The `fflate` zip library was removed with the importer.

**Why.** The feature is not used here any more, and keeping unused screens, importer code and a table of personal health data costs maintenance and widens what is stored about a person (docs/privacy.md).

**Consequences.**
- The data deletion is permanent. It was approved by the owner, a database backup or branch was taken first, and the migration is marked `-- allow-destructive` (AGENTS.md).
- The release applies the migration before the new code is live, so for a short moment the previous version's workout screens would fail. Nothing else reads these tables (the Home "This week" card and tiles no longer count workouts).
- `PERSON_TABLES` (the list used when deleting a person's data) no longer lists the two tables, because they do not exist after the migration.
- Acceptance criteria HLT-02, HLT-03, HLT-04, HLT-05, HLT-06 are retired in `docs/ac-ids.txt`. The older ADR-0009 (Apple Health is parsed in the browser) is superseded.

> **Amended by ADR-0032 (2026-12).** Health was removed, so the five entries are now Home, Giving, Groceries, Car and More. Groceries moved from More to its own tab. Settings and Homework are reached from More on every width.

## ADR-0032: Health and weight tracking are removed, and Groceries takes the tab

**Decision.** Life Tracker no longer tracks health. The Health page, the Log weight page, the weight tile and "Add weight" action on Home, the weight change figure on the "This week" card, the weight unit setting, the `/api/weight` routes and the weight data are removed. Migration `0027_drop_weight.sql` deletes every row of `weight_entries` for every person and drops the table, and drops the `weight_unit` column of `user_settings` (the time zone stays). The migration is marked `-- allow-destructive` (AGENTS.md). The freed main-menu entry goes to Groceries, which was in More: the menu is Home, Giving, Groceries, Car and More (this amends ADR-0030). The public demo offers Home, Giving and Car.

**Why.** The owner does not want Life Tracker to hold health data (docs/privacy.md). After workouts were removed (ADR-0031), weight was all the Health page held. Groceries is opened often, in a shop, on a phone, so it gains most from a one-tap tab. Homework stays reachable from its Home card and from More.

**Consequences.**
- The data deletion is permanent. A Neon backup or branch is taken first. The release applies the migration before the new code is live, so for a short moment the previous version's weight screens would fail.
- Nothing else read weight data: only the Home tile, the "This week" figure and the weight unit setting, all removed here.
- `PERSON_TABLES` no longer lists `weight_entries`. The smoke test reads `/api/maintenance` instead of `/api/weight`.
- Acceptance criteria HLT-01.1 to HLT-01.4 are retired in `docs/ac-ids.txt`. ADR-0007's weight rule is superseded.
- The README screenshots and the Lighthouse demo pages use Giving in place of Health.

## ADR-0033: A person chooses which item sits under More

**Decision.** The main menu is Home, three of Giving, Groceries, Car and Homework, and More, at every width. A person picks, in Settings, the one of those four that goes under More instead (the default is Homework, so the menu stays Home, Giving, Groceries, Car, More). The choice is saved to the account as `menu_items` on `user_settings` (migration 0028, a nullable `text[]` of exactly three of the four ids, null for "never chose") and follows the person to other devices, like the time zone (ADR-0026, SET-08). The More page lists the item that was left out, then Settings. Home and More are fixed. The public demo keeps its fixed three screens. This extends ADR-0030 and ADR-0032.

**Why.** People use these features differently: one person opens Homework daily and rarely opens Giving, another the reverse. A fixed menu favours one of them, and the menu has room for only three. Picking the one to leave out is always a valid choice, where picking three of four boxes can pass through invalid states.

**Consequences.**
- The migration is additive (one nullable column), so the code live during a Release is not affected and nothing is deleted.
- A menu choice that is not exactly three different known items is refused by the API (400), and ignored if found in saved device preferences.
- A page of an item under More highlights More, not a menu entry, at every width.
- Acceptance criterion AC-SET-08.11.


## ADR-0034: Passes, and what "no finance" means

**Decision.** Life Tracker gains Passes (PAS-01): memberships and season passes the person pays for, such as a monthly indoor playground or a yearly theme park pass. A pass has a name, a billing (monthly or yearly), a start date, an optional end date and an optional link to the pass it renewed. Each person on it (a nickname the user types) has a tier, a price and an optional walk-up price. The app records the days someone went, the charges (what the card was charged and the day), and extras such as parking and food, and works out cost per visit, a per-person cost per visit and break-even. A monthly pass is assumed to carry on at the last amount until it is ended, and that is worked out when it is read (nothing is written each month). The only reminder is a "Renews soon" badge, 14 days before a renewal. Passes is a fifth item a person can place in the main menu (migration 0030 widens the `menu_items` check), under More by default, and Settings now lets the person tick any three of Giving, Groceries, Car, Homework and Passes. Migration 0029 adds `passes`, `pass_people`, `pass_visits`, `pass_visit_people`, `pass_charges` and `pass_expenses`, all with `user_id` and all in `PERSON_TABLES`.

**What ADR-0021 means now (clarified by the owner, 2026-12-13).** ADR-0021 keeps finance out of this app so that no bank or investment data is held on an internet-hosted app. That rule stands: **no bank, card or investment account, no balance, no transaction import, no budgets.** A person may type in an amount they spent on something this app tracks (a pass, a car service, a gift), because that is the tracked thing's own cost and nothing is read from a bank. Monthly budgeting and spending analysis stay in the separate private app.

**Why.** The owner buys passes and wants to know whether each one was worth it. That needs the price, the dates, the visits and the break-even, and none of it is bank data.

**Consequences.**
- Money is whole cents typed by the person (`*_cents` integer columns, like maintenance costs). Charge dates are the day the card was charged, typed by the person, never imported.
- Charges are stored only when the person types or edits one. Assumed charges, the upcoming one, cost per visit and break-even are computed in `shared/src/passes.ts`, used by the API and by the demo, so they cannot differ.
- A person's label on a pass is a nickname. The form asks for no full names, and the demo uses made-up labels.
- Migration 0030 replaces a check constraint with a wider one. It deletes nothing, and the code live during a Release only writes ids the new check also allows, so it carries the `-- allow-destructive` marker only because the hygiene check flags any `DROP CONSTRAINT`.
- The public demo shows made-up passes and is read-only like the rest of it.
- Acceptance criteria AC-PAS-01.1 to AC-PAS-01.11.
