# Hand-off guide

Written 2026-10-18 and added to since (the last section is the newest) for whoever continues this work (a person, or another Claude account with no memory of the earlier sessions). Read it top to bottom once, then use it as a reference. It says what was asked, what was built, and **how and why it was built that way**. A dated section is the record of its day: where a later one changed something, the later one holds, and AGENTS.md has the rules as they are now.

Related files: [`README.md`](../README.md) (overview and run commands), [`AGENTS.md`](../AGENTS.md) (rules for the Flutter app and agent workflow), [`docs/module-plan.md`](module-plan.md) (what each module does and what is left of it), [`docs/one-shot-plan.md`](one-shot-plan.md) and [`docs/one-shot-status.md`](one-shot-status.md) (the modules still planned, and what needs the owner), [`docs/import-plan.md`](import-plan.md) (the import engine's redesign, not started), [`docs/product-map.md`](product-map.md) (where everything lives), [`docs/roles-and-flows.md`](roles-and-flows.md) (who does what), [`docs/integrations.md`](integrations.md) (the Integrations Hub), [`docs/deploy-free-test.md`](deploy-free-test.md) (deploying), [`design/README.md`](../design/README.md) (the design boards). Section numbers like "section 12.5" in older notes and code comments refer to the first platform design, which is in git history (`docs/superpowers/specs/2026-10-14-tangent-platform-design.md`, removed 2026-11-10).

---

## 1. The brief, as the owner gave it

The owner (Kaushal) runs Tangent. In order, over several sessions:

1. Built a Flutter school app (students, parents, teachers) on mock JSON, redesigned as "Chalk & Glass". Done on branch `redesign/chalk-glass`.
2. Asked for a plan for a platform around it: an **admin panel** (school staff), a **console** (Tangent developers/staff), a **backend**, all in **one repository**, role-based access, a configurable app so features can be shown/hidden without code changes. The result is the 1,150-line plan.
3. Designed the admin and console in a design canvas ("Nest" language), then said: the design is "crazy and impeccable" but **replace the childish parts** (pencil-shaped columns, the fee jars, the bird mascot "Nesti") — **in the build, not in the canvas**. Also: onboarding a school and deploying for it must be done **from the console and be configurable** (blueprints, deploy targets). The test deployment must be **hosted free** and all three (app, admin, console) must work together there.
4. Final instruction: "implement the entire plan end to end", design **byte-identical to the canvas** except the childish items, jars become filled bars, **no UI bugs** ("I do not want to go through the debugging arc, so test thoroughly"), **deploy on Render** (it is fine if it shuts down), keep it **free**, ask for step-by-step instructions when something needs the owner (accounts), and **bars must not be thin**.
5. After the first deploy the owner reported a black screen. That was two real bugs (section 8.4), fixed.
6. Then: build everything still marked "coming soon" and fix the admin and console UI bugs (overlapping or cut-off things, no scrollbars). Done in the second session (section 12).
7. Then two rounds of UI bug reports: empty spaces, dropdowns clipped behind cards, the browser's dropdown, heavy toggles, charts without tooltips, glow effects, slow scrolling, the collapsed menu that could not be expanded; then distorted timetable tabs, columns ending unevenly (Reports, Events), laggy scroll areas and table headings that scroll away. Fixed in shared code, with scan scripts so they stay fixed (section 13). The owner's rule from this round: **never fix empty space by making a card bigger**.

Standing rules from the owner: no Chalk & Glass in admin/console; admin and console are one consistent language; the login has an animation and **vibrating errors**; empty pages have a picture, and it stands still; smooth animation everywhere else; no themed metaphors beyond the references the owner picked (see `design/README.md`).

What "the entire plan" means in practice: the plan's build order (section 24) has 11 steps and describes a production system for 500 schools on AWS. That cannot be finished in one go. What was built is the **free test track slice of steps 0–2, 8 and parts of 3–5**: a working multi-tenant backend, the school admin for the core jobs, a complete console, provisioning from the console, and a free hosted deployment. Section 9 lists precisely what is left.

## 2. What exists

### 2.1 Running system

- **Deployed test track:** `https://tangent.uno` (Render free web service `tangent`, Neon Postgres). Admin at `/`, console at `/console/`. It starts with no school; the test school is moved in with `tools/dataset/load.mjs` (`docs/deploy-free-test.md`), then at `/s/sunrise-valley`. See section 8.
- **Local:** `bash tools/dev-reset.sh` plus the two Vite dev servers (README).

### 2.2 Code by area

| Area | Path | What it does |
| --- | --- | --- |
| Shared types | `packages/contracts` | zod schemas and TypeScript types for every request/response of both APIs, the 7 provisioning `STEP_KEYS`, permission keys, console roles/permissions, the settings and their owners, country and board packs, dates and money in the school's own zone, locale and currency. Everything that crosses the wire is defined here first. |
| Config engine | `packages/config-engine` | Module manifests (which modules exist, what each requires, its pages, settings, permissions, messages and flows: the admin's menu comes from them), plans, `closeModules` (add required, drop dependents), `resolveConfig` (layers: platform defaults, plan entitlements, school settings, platform locks, audience), `validateSettingsChanges` (schema + locks), `contrastRatio` (WCAG, used for brand colours). |
| Security | `packages/security` | scrypt password hashing, AES-256-GCM `seal/unseal` for connection strings, HS256 JWT sign/verify, constant-time compare. |
| Database | `packages/db` | **Hand-reviewed SQL migrations** (they are the schema of a school's database; the registry also has Drizzle tables for its row types) with `-- kind: expand|backfill|contract` headers; migrator (advisory lock, checksums, refuses edited applied files); a new school's starter seed (its year, roles, principal, settings; a starter bell and subjects when it starts empty); `dev.ts` starts a throwaway PostgreSQL with `pg_ctl`. |
| Tenancy | `packages/tenancy` | `Registry` (looks up a school by slug, unseals its URL, 15 s positive / 5 s negative cache) and `PoolManager` (LRU of connection pools per school). |
| Nest kit | `packages/nest-kit` | `ApiError` with machine codes and field errors, `ZodPipe`, `ApiExceptionFilter`. |
| API client | `packages/api-client` | `createHttp` (bearer token, `X-School` header, one refresh-and-retry on 401, sign-out when refresh fails, network-error message) plus `schoolApi` and `consoleApi` typed from contracts. Tested. |
| Web UI | `packages/web-ui` | Tangent Hue's layouts in the Nest look as React: `nest.css`, `hue.css` (the colours, generated), `hue-parts.css` (the boards' parts, generated), `shell/shell.css` (menu stickiness, dock, sheet, account menu), `blocks.css` (grid, status pills, usage bars, key-value rows, tables, option cards, support banner), `Shell`, `Sidebar`, `Dock`, `Palette` (Ctrl K), `Dialog`, `Toast`, `Field`/`SelectField`/`useShake`, `Select` and `Pop` (dropdown and menu drawn on the page root so nothing clips them), `Tooltips` (`data-tip`), `EvenRows` (lines up side-by-side columns), `Segmented`, `EmptyState` with a scene per page, `EmptyNote`, `EmptyCard`, 12 illustrations, `Roll` digits, `useTheme`, `useMedia`, and the sign-in page (`login/`). `controls.css` holds the dropdown, tooltip and switch; `polish.css` (loaded last) the scroll, fit and sticky-header rules. |
| School API | `apps/api` | NestJS 11 on Fastify. Sign-in (a password, then a code on the web; in the app as the console sets for each role; 5 wrong passwords lock the account for 15 minutes; a code lasts 10 minutes with 3 tries), refresh-token rotation with replay detection, students (list/filter/sort/page, summary, views, detail, create, CSV import/export, message, assign fee), attendance (day view, roll call save, reminders), fees (summary, invoices, payments with receipts, reminders), approvals (decide with undo), notices (draft → pending → published, approval rule from settings), timetable (view, loads, teacher options, patch, cover, publish with clash detection), dashboard (+shell data), settings (versioned, locks, audit, plan usage), search, audit log, health, metrics. Every other live module (`MODULES` in the config engine) and the family API for the app (`/v1/f/*`, [`API_CONTRACT.md`](API_CONTRACT.md)). Permission guard (`@Require`) and module guard (`@RequireModule`, which also honours kill switches). Tested on a real PostgreSQL. |
| Console API | `apps/console-api` | Auth (password + code, sessions), schools, plans, catalog, **wizard** (drafts, review, dry run, launch), **provisioning** (blueprints + drivers `local`, `free-test`, `aws-cell`; runs with per-step logs, retry, skip optional), **actions** (suspend, resume, erase, push entitlements, run migrations, set domain, build app, backup) with **second-person approval** and typed confirmation, **releases** in waves with auto-halt and rollback, migrations view, health prober and incidents, support sessions (read-only signed token for one school), flags, billing (monthly invoices, idempotent), team, audit (filterable per school), policy (approvals, waves, halt thresholds, freeze), sandbox message inbox, build callback, demo seed on first start, cells, compliance desk, integrations, languages, the vault, the cockpit and sales. |
| Server | `apps/server` | One process: both APIs, and (if `apps/admin/dist` and `apps/console/dist` exist) serves the admin at `/` and the console at `/console/` with SPA fallback and long caching for hashed files. |
| School admin | `apps/admin` | A page per live module, listed with its tabs in [`product-map.md`](product-map.md) §3; each module's settings on its own page; phone home and dock, design-system page, support banner, a public status page at `/status`. |
| Console | `apps/console` | Its pages and tabs, and a school's eight tabs, are in [`product-map.md`](product-map.md) §4 (`apps/console/src/app/nav.ts`): schools and their onboarding, plans and modules, blueprints, releases, builds, integrations, cells, health, languages, billing, cockpit, sales, compliance, approvals, team, vault. |
| Mobile app | `lib/` | Always built with `--dart-define=SCHOOL=<slug> --dart-define=API_BASE_URL=<address>` (it refuses to start without them) and runs on **the school's data**: `ApiClient` (token, `X-School`, one refresh), sign-in as the console sets for each role, and every repository reads the family API (`/v1/f/*`, section 9.3). There is no sample content; its tests read the local test school (`docs/test-school.md`). |
| Tooling | `tools/` | `dataset/` (the test school: `school.mjs` writes its files, `load.mjs` moves it in through the console, `build.mjs` in-process for the API tests, `session.mjs` signs people in with codes from the Test inbox, `app-sessions.mjs` for the app's tests), `check-pages.mjs`, `e2e-flows.mjs`, `e2e-onboard.mjs`, `shot.mjs`, `dev-reset.sh`, plus one-time conversion scripts (section 5). |
| Delivery | `render.yaml`, `.github/workflows/ci.yml`, `mobile-build.yml`, `.node-version` | Render blueprint; CI (platform build+types+tests, Flutter analyze+test; green on GitHub); Android build workflow started by the console. |

### 2.3 How the pieces behave (the parts that are not obvious)

- **Tenant selection.** School API calls carry `X-School: <slug>`. The admin gets the slug from the page itself where the address is the school's own (the server writes `<meta name="school">`: `schoolPages` in `apps/server/src/static.ts`), else from the URL, `/s/<slug>/...` (router basepath), or `VITE_DEFAULT_SCHOOL`. **A school's own address** is its custom domain, or `<web address>.<SCHOOL_DOMAIN>` once that variable is set (off by default: it needs a wildcard DNS record, `docs/deploy-free-test.md`): every link the server writes starts from `schoolSite` (`packages/tenancy/src/site.ts`), a page at `/s/<name>` moves there (307, so older links and printed QR codes go on working), the console is never served there, and names in `RESERVED_SLUGS` are never a school's. Cookies belong to one address, so people sign in once more after the switch. The tab shows the school's name and logo from the first paint (`GET /v1/brand/icon/<slug>`), and the logo turns over to Tangent's mark now and then (`packages/web-ui/src/schoolTab.ts`). A bare host name is **not** treated as a school (that was a deployed bug, section 8.4). A school can be opened by a second name (`schools.web_address`, console → the school → Details → Web address): `Registry.school` finds it by either, and everything inside (database, files, sign-in, messages, the app's `SCHOOL`) stays under the slug; only links use `TenantInfo.webAddress`.
- **Sign-in.** `POST /v1/auth/login` returns either `{step:'otp', challenge}` or tokens (when the school turned two-step off). The code goes to the **sandbox inbox** (console → Test inbox). The console never returns the code in production (`NODE_ENV=production`). Staff who can change settings, staff or refunds confirm with an authenticator app instead (`security.staffAuthenticator`, on by default). The tools answer it themselves: the first sign-in's key is kept in `.tangent-data/authenticators.json`.
- **Settings.** Versioned: a save sends `expectedVersion`; a stale one gets a conflict. Locked keys (set by the platform per school) are read-only in the UI and refused by the API. The admin never writes `modules.enabled` outside the plan (`closeModules` + entitlement check).
- **Roles.** Permissions are strings (`students.read`, `fees.setup`...). A role is a job (the starting pack, `ROLE_TEMPLATES`) and a person may hold several; what a role may not see is left out of the API's answers and the UI offers only what it can do. The whole model is in [`docs/roles-and-flows.md`](roles-and-flows.md) and §26.
- **Support sessions.** The console issues a JWT with `support: true`, the school as audience, read permissions only and 30 minutes (display says one hour max). The admin reads it from `#support=<token>`, shows a red frame and "End session", and the API refuses non-GET requests from it.
- **Provisioning.** `Blueprints.pick(target, plan)` chooses the active blueprint; `Provisioner` runs enabled steps in order, saving a log after each; a restart marks interrupted runs failed so they can be retried from the failing step. Steps are idempotent (database step reuses an existing database).
- **Modules per school (Phase 2B).** The catalogue (`MODULES` in `config-engine`) lists every module and the features inside it; a school's entitlement holds its modules, features switched off, per-module dates and its trial end. `activeModules` and `activeFeatures` say what it has today, and `resolveConfig` hands that to the admin and the app. The school API's `PermissionsGuard` refuses anything outside it, and refuses any route that does not declare `@RequireModule(key)` or `@Core()`. The console's Plans and modules page and each school's Plan and modules tab push changes through `entitlements.push`; taking anything away needs a second person.
- **Releases.** One process serves every school, so the code reaches every school when it is deployed, and the server migrates every school's database at start-up before it takes requests (`Bootstrap.upgradeSchools`). A release is a version name plus waves computed from policy (`internal`, `pilot`, `rest`): starting it signs schools off wave by wave with health checks and halts on a breach; "roll back" puts the previous version labels back. It does not stage or undo code (redeploy for that); real staged deployments need a second cell.
- **Timed jobs** (backups, OTP/session sweep, console sweep, health probes) go through `scheduleJob` (`packages/db/src/jobs.ts`): a `jobs` row in the registry is claimed atomically, so one server runs each job, and a job that fell due while the server slept runs when it wakes.
- **Backups** stream gzipped JSON lines table by table (`packages/db/src/backup.ts`, format 2; format 1 still restores). They are kept in the platform's file storage (console → Integrations → File storage, the `tangent` route), outside every database. A full-year 3,000-student-sized school: backup 2 s, restore 33 s, about 130 MB of memory.
- **Connection pooler ready:** statement and idle-transaction limits are database defaults (school 0007, registry 0008), not connection options, and the migrator locks per transaction, so PgBouncer or Neon's `-pooler` address works. Default pools: 20 schools × 3 connections.
- **Free test track database layout.** A cell with no School databases connection puts its schools on the registry's own Postgres server (`REGISTRY_DATABASE_URL`): the driver creates a role `school_<slug>_app` and a database `school_<slug>` and stores the sealed connection string. A cell given a School databases connection (console → Integrations: a Postgres server, or Neon for a project per school) makes them there instead.

## 3. Design decisions and why

| Decision | Why |
| --- | --- |
| **Database per school** (not `school_id` + row-level security) | One missed filter would leak children's data between schools; per-school backup, restore, erasure and moves become trivial. Cost: a registry and a pool manager. (Plan section 6 and section 25.) |
| **TypeScript monorepo (pnpm + Turborepo), NestJS on Fastify, SQL migrations, zod contracts** | One language for admin, console, API; contracts shared so a changed field breaks the build everywhere. Plain SQL through `pg` for the many small school databases (no per-database ORM client); the registry's Drizzle tables give the console its row types. |
| **Hand-reviewed SQL migrations with expand/backfill/contract kinds** | During a deploy the previous instance keeps serving while the new one migrates every school, so every migration must be safe while old code still runs (contract only after the code that used the old shape is gone). The migrator verifies checksums; **never edit an applied migration, add a new file**. |
| **Config in data, layered** | The owner wants to show/hide features without code. Layers make "who may change what" explicit (platform locks beat school settings). |
| **Console-driven onboarding through editable blueprints** | The owner wants onboarding and deployment to be configurable. A blueprint is data; a target picks drivers. The same wizard works on a laptop, the free track and (later) AWS. |
| **Second-person approval for risky actions; typed confirmation for erase** | Erasing or suspending a school is irreversible or disruptive; one person must not be able to do it alone. |
| **Read-only support access with a short signed token and a visible banner** | Support must see what staff see without ever being able to change data; the banner prevents forgetting. |
| **Admin, console and app on Tangent Hue** (`design/hue/`) | Owner decision, 10 November 2026; replaced Nest and Chalk & Glass. Admin and console share one stylesheet (`nest.css` + `hue.css` + `hue-parts.css`) so they cannot drift. |
| **Canvas → React by converter, then hand edits** | The boards were drawn in a design tool; converting preserves markup and class names exactly (the "byte-identical" requirement) instead of re-drawing. After the first import they are normal React files. |
| **Page CSS scoped by `.pg-<page>`; shared pieces in `blocks.css`** | Board CSS reuses short class names (`.sm`, `.err`, `.big`, `.roll`), which collided when pages shared one stylesheet. Scoping per page fixed that; new pages reuse only the shared blocks. **Beware new class names**: `.roll` already exists in `nest.css` (rolling digits); a page-level `.roll` collapsed a card (renamed `.rcall`). |
| **One free web service serves everything** | Render's free tier gives one always-on-ish service; serving the SPAs from the API process means no CORS, no URLs to wire, one cold start. In production they are separate (CDN for SPAs). The console is built with Vite `base: /console/` (`CONSOLE_BASE`). |
| **Phone: a different home screen plus a dock; other pages stack** | The canvas has a phone board with a dock. `useIsPhone()` swaps the dashboard for `PhoneDashboard`; the dock and a "More" sheet replace the side menu under 900 px on every page. |
| **Menu is sticky** (`.fr{overflow:clip}`, `.sb{position:sticky}`) | On a long page the menu used to scroll away. `overflow:hidden` would break sticky; `clip` keeps the rounded frame. |
| **Settings page saves only changed keys with the version** | Prevents clobbering, and gives a precise audit entry. |
| **No demo school: the test school moves in from its files** (`tools/dataset`) | A seeded school tested the seed, not onboarding. Sunrise Valley goes through the wizard and the import engine like a real school, so every test reads data shaped as schools bring it. |
| **Console never returns the sign-in code in production** | Otherwise the code would add no security on a public host. |
| **UI checks are scripts, not screenshots by eye** | The owner does not want a debugging arc. `check-pages.mjs` finds overflow/clipping/errors across 4 widths × 2 themes; `e2e-flows.mjs` clicks the real flows. They found real bugs (stale memo hid the search box, clipped buttons, dead layout at 360 px). Keep them green. |

## 4. The design

Tangent Hue's boards, spec and empty states are in [`design/hue/`](../design/hue/README.md); the rules are in [`design/README.md`](../design/README.md).

## 5. How the code was produced (so you can reason about it)

1. The first pages were converted from the old Nest boards into a `<page>.view.tsx` and a scoped `<page>.css`; the boards and the converter were removed in 2026-11 (git history has them).
2. One-time Python scripts then edited the converted views (real values, working controls, extra states); they were removed in 2026-11 once applied, and git history has them.
3. Each page has a `<Page>Page.tsx` hook that owns data and state and passes a values object to the view. Pages without a board use `app/Page.tsx` (admin and console each have one) and the shared blocks.
4. Data comes from TanStack Query with query keys like `['students', ...]`; mutations invalidate by key prefix (`predicate`), so a payment refreshes the fees page, the student list and the dashboard together.
5. Every write that can fail on the server shows its message through `Field` errors (red, vibrating) or a toast; every list has an `EmptyCard` state; every page has loading and error states.

## 6. Running, checking, debugging

Commands are in the README. Practical notes learned the hard way:

- `bash tools/dev-reset.sh` **hangs in the foreground of some shells**: run it in the background and poll `/tmp/reset.log` for "has moved in". Run one at a time: two resets at once restart each other's server and the load stops with `fetch failed`.
- The dev server (`tsx src/main.ts`) imports `@tangent/api` and `@tangent/console-api` **from their `dist/`**. After changing either, run `pnpm --filter @tangent/api build` (or `console-api`) and restart, or you are testing old code.
- Editing frontend files while the page checks run against Vite triggers hot reload and false "hook order" errors. Finish edits, then check; or check the built apps the server serves (`ADMIN=http://127.0.0.1:4000 CONSOLE=http://127.0.0.1:4000/console`), as CI does.
- `e2e-flows.mjs` changes the school's data (approves, publishes, adds a student). Re-run `dev-reset.sh` before the next full run; `ONLY="text"` runs matching flows.
- Git Bash rewrites values starting with `/` (`CONSOLE_BASE=/console/` becomes a Windows path): prefix `MSYS_NO_PATHCONV=1`. Large quote-heavy heredocs in some tool shells fail: write files with an editor tool.
- Vite dev: admin proxies `/v1` to port 4000; console proxies `/console` and `/v1`.
- The Flutter SDK on the owner's machine is `D:\dev\flutter` (`docs/dev-environment.md`).

## 7. Testing strategy

- Unit: contracts, config engine (layers, locks, contrast), security, db (migrator, seed invariants), api-client (refresh, sign-out), web-ui helpers, registry.
- API: `apps/api/test` and `apps/console-api/test` run against a real PostgreSQL. The API tests start one for the run (`apps/api/test/global-setup.ts`); each file copies ready-made registry and school databases (`ensureTemplate`/`cloneDatabase` in `packages/db/src/dev.ts`), so files run four at a time and none migrates or seeds a school from nothing.
- Pages: `tools/check-pages.mjs` loads each admin and console page once per size and theme, several at a time, and runs the audit and, with `--scans`, the layout scans of section 13 (`tools/lib/scans.mjs`; `--scans gaps` runs one). `--changed` checks only the pages a change reaches. `--slow` loads each page twice with its answers let in one at a time (the first asked first, then the last) and fails one that says something is empty, "No …" or 0 and then takes it back: on a fast machine that flash is a frame nobody sees, on a school's own line it is a wrong answer.
- When they run (AGENTS.md, How work ships): the narrowest check while working; `pnpm check` before every push (the pre-push hook: only what the change reaches); everything on the pull request in CI (`.github/workflows/ci.yml`: rules, platform, Flutter, flows and every page, side by side, the browser jobs against the built apps the server serves, as on Render). `main` merges only on a green `CI passed`.
- **Not covered:** pixel comparison against the canvas (pages show real data, boards show sample data), real devices, iOS, screen readers beyond labels and roles, load.

## 8. The deployment

### 8.1 What runs

One Render web service `tangent` (free, Singapore, auto-deploys from `main`; work on a branch only reaches the live site once merged to `main`) runs `node apps/server/dist/main.js`. Build command (in `render.yaml`): `corepack pnpm install --frozen-lockfile --prod=false && CONSOLE_BASE=/console/ corepack pnpm exec turbo run build --concurrency=2` (avoid `corepack enable` — it tries to write shims under `/usr/bin` and fails with EROFS on Render). Neon (free) holds the registry and each school's database.

### 8.2 Environment variables (set in Render → Environment)

| Variable | Meaning |
| --- | --- |
| `REGISTRY_DATABASE_URL` | The Neon **direct** (non-pooled) connection string. Its role must be able to `CREATE ROLE` and `CREATE DATABASE` (schools' databases and restore drills' scratch databases are made on it). |
| `SECRETS_KEY` | Seals every stored secret: schools' database addresses, connections' keys, authenticator keys. To change it, put the old one in `SECRETS_KEY_PREVIOUS` and the new one here, deploy, and read the Alerts: at start-up the console re-seals everything with the new key and says when nothing is left on the old one (then remove `SECRETS_KEY_PREVIOUS`). Without `BACKUP_KEY`, backups taken before still open while `SECRETS_KEY_PREVIOUS` is set (they are kept 14 days). Changing it without that empties every school. |
| `SECRETS_KEY_PREVIOUS` | Only while rotating `SECRETS_KEY` (above): values are read with it, never sealed with it. |
| `SCHOOL_DOMAIN` | Gives each school's admin a name under this domain (`tangent.uno`: `sunrisevalley.tangent.uno`). Needs a wildcard custom domain at the host and its DNS records first (`docs/deploy-free-test.md`); unset, schools open at `/s/<name>`. |
| `CONSOLE_HOST` | The console's own address (for example `console.tangent.uno`, a custom domain pointed at the same service). Set, the console's pages, API and sign-in cookies are served only there; console pages on any other address move to it, and the school API and admin are not served on it. Set `CONSOLE_URL` to `https://<CONSOLE_HOST>/console` with it (invitation links). Unset (the free test track today), everything is served on every address, so a script that got into the admin could reach the console's session: set it before real schools. |
| `JWT_SECRET` | Signs tokens. Changing it signs everyone out. |
| `BOOTSTRAP_EMAIL`, `BOOTSTRAP_PASSWORD` | The first console super admin (created only when no console user exists). Changing the password later does nothing; use My account. A production server refuses to start without a console user unless the password is your own and at least 12 characters, and alerts while the first super admin still has the one written in the code. |
| `DEMO_CODE` | The six-digit second step for console sign-in on a developer's machine and in tests. A production server ignores it: every console account uses an authenticator app. |
| `ALLOW_DEMO=true` | Marks the console as the test track: the free test hosting target. Schools have no demo code. |
| `TRUST_PROXY` | How many proxies sit in front of the server (default 1), or their addresses, or `false`. The live service names addresses (Render’s private ones and Cloudflare’s published list): its two web addresses pass a different number of proxies, so no count is right for both. Never `true`: the client would choose its own address for every sign-in limit. |
| `BACKUP_KEY` | Seals school backups; without it a key is derived from `SECRETS_KEY`. |
| `API_REGISTRY_DATABASE_URL` | Optional registry login for the school API without the console's tables (`tools/registry-api-role.sql`). |
| `ALLOW_PRIVATE_HOSTS` | Private hosts a typed-in integration address may reach. |
| `TENANT_MAX_POOLS`, `TENANT_PER_POOL` | Connection pools: schools held open × connections each (defaults 20 × 3). |
| `RENDER_EXTERNAL_URL` | Provided by Render; used as the admin/API base address when `ADMIN_BASE_URL` and `API_BASE_URL` are not set. |

Everything else outside Tangent is a connection in the console's **Integrations** (n8n-style: pick a provider, fill its template, Test, go live): team alerts (Slack, Discord, e-mail), file scanning (ClamAV), app builds (GitHub), the app stores (Google Play, App Store Connect), school databases (Postgres server, Neon), hosting (Render), file storage, messaging and payments. The messaging mode (test inbox or real delivery) is a console switch under Integrations, not a variable.

### 8.3 Free-tier behaviour

Sleeps after 15 minutes idle; the first request takes about a minute (the pages show skeletons meanwhile). Neon free: 0.5 GB. Anyone with the address and the test passwords can open the test school, so keep real data out. A restart interrupts a school setup in progress; the console shows it failed and offers Retry.

### 8.4 The first-deploy black screen (fixed) and what it teaches

Two independent bugs: (1) `CONSOLE_BASE` never reached the console build because **Turborepo strips environment variables it is not told about**; the console's assets were requested from `/assets/` (admin's folder) and 404'd, leaving a blank page. `turbo.json` now lists `CONSOLE_BASE` and `VITE_*` in the build task's `env`. (2) The admin treated the first part of any host name with three parts (`tangent.onrender.com`) as a school address, asked for school `tangent`, got "not found", and showed that message in black on the dark page. Host-based schools only count where the server says so (`schoolOfHost`), and the not-found screen is a styled card. Lesson: test the **production build served the way production serves it** (`node apps/server/dist/main.js`, assets under the real base) and with a host name that is not `localhost`/`127.0.0.1`. `tools/check-pages.mjs` can target it with `API=… ADMIN=… CONSOLE=…`.

### 8.5 Redeploying and troubleshooting

Push or merge to `main`, or Render → service → Manual Deploy → Deploy latest commit. Logs: Render → Logs. A health check hits `/health`. If the console shows a blank page, check `index.html`'s asset paths start with `/console/`. If sign-in says the school was not found, check the address is `/s/<slug>`. If provisioning a school fails at the database step, check `REGISTRY_DATABASE_URL` (or the cell's School databases connection) is the direct string and its role can `CREATE ROLE` and `CREATE DATABASE`.

## 9. What is left, why, and how to do it

**This section was written on 2026-10-19.** **Most of it has been done since** (sections 14 on): read it for how the first slice was built, not for what is left. What is left now is in [`module-plan.md`](module-plan.md) and [`one-shot-status.md`](one-shot-status.md). Only §9.1 (how to add a page) is kept as the way to do it; elsewhere lines that have changed are marked *(now: …)*.

Status against the plan's build order (section 24), as of 2026-10-19: **0** foundations — partial (monorepo, CI done; no Dart workspace/Melos, no `apps/mobile` move, no ADR folder, no OpenTofu/EKS/Argo; `docs/DESIGN.md` covers both surfaces). **1** platform core — done for the test track (tenancy, identity with code + password, permissions, config engine, audit, provisioning with three drivers); missing passkeys/TOTP, files/jobs/realtime/renderer, the 500-school synthetic fleet and tenancy property tests. **2** vertical slice attendance — done, including the app on the real API; no push. **3** people and academics — mostly (students, staff, admissions, timetable, homework, exams with marks and results, events calendar; no report-card designer, certificates, subjects/years UI). **4** finance — partly (invoices, payments, receipts, reminders, reports; no Razorpay, autopay, late fees, reconciliation, Tally). **5** communication — partly (notices with approvals, events with replies, family messages, templates and notification rules; no real SMS/WhatsApp/email/push providers, no realtime chat). **6** operations — partly (leave; transport route and library loans read-only; no live bus, catalogue or gallery). **7** admin experience — every menu page and settings tab exists; no setup checklist, year-end rollover, live app preview or guided tours. **8** console complete — done for the test track (cells, move-school bookkeeping, blueprints and parameters, compliance desk, status page, kill switches); missing catalog update offers and data-copying moves. **9** mobile distribution — Android workflow only. **10** production readiness — not started.

Why not done: the plan describes a production system for 500 schools over eleven steps; the owner asked for the whole plan, but a free, working, tested slice that all parts share had to come first, and each remaining item is a feature-sized project (a backend module, its admin screens and, for most, the app screens). Items that need the owner's accounts or paid services (AWS, Razorpay, SMS/WhatsApp providers, Apple/Google store accounts) cannot be done without them.

### 9.1 Add an admin page (the pattern, and what is already built)

Built on 2026-10-18: homework, exams (marks grid, ranks, publish), staff, admissions (enquiry → applied → test → offer → enrolled), invoices and receipts, reports (7, with CSV), messages (family inbox), events (calendar and replies), data requests. Backend: `apps/api/src/school/{learning,people,office,family}.service.ts` with controllers in `modules.controllers.ts` and `family.controller.ts`; migrations `0001`–`0003` under `packages/db/migrations/school/`; sample content in `packages/db/src/seed/modules.ts` (also applied to an existing demo school at start, `Bootstrap.upgradeDemo`). To add another page:

1. **Contracts first** (`packages/contracts/src/modules.ts`, permissions in `permissions.ts`).
2. **Migration:** a new SQL file (kind header; never edit an applied file); the migrations are the schema. Its data comes in through the import engine (an `IMPORT_KINDS` entry, section 15), and the test school's file for it in `tools/dataset/school.mjs`.
3. **Service + controller** with `@RequireModule`, `@Require`, `ZodPipe`, audit entries; tests in `apps/api/test/modules.test.ts`.
4. **api-client** method, then the page (copy `HomeworkPage.tsx` or `InvoicesPage.tsx`: `Page`, shared blocks, `EmptyCard`, `Dialog`, `Segmented`, kit helpers in `app/kit.tsx`), route in `router.tsx`, and the page with its menu group, tabs and permissions in its module's manifest (`config-engine/src/modules.ts`: the admin's menu is built from it; a console page goes in `apps/console/src/app/nav.ts`).
5. Add the route to `tools/lib/pages.mjs` (the page checks) and a flow to `tools/e2e-flows.mjs`. Pages without a canvas board still need the owner's design review (none of the pages above has had one).
6. Messages sent by the school go through `Messenger.notify(key, …)` so Notifications and Message templates apply; add the message to `MESSAGE_EVENTS` in `contracts/src/modules.ts`.

### 9.2 Settings tabs

All built. Roles and access edits `roles` (custom roles, a role cannot grant what its author lacks, the principal role is fixed; people get changes at their next sign-in). App layout edits `app.dock/home/quick` (resolved against enabled modules into `config.app`). Notifications edit `notify.rules` and quiet hours; Message templates edit `templates.messages`; Privacy edits `privacy.*` and keeps data requests. *(then the settings moved to the console's Configuration tab; since 2026-11-12 the school edits its own settings again on each module's Settings tab (`apps/admin/src/app/SettingsView.tsx`), §23. The app reads `config.app` (tabs, Home cards in order, quick buttons) and asks families for consent; quiet hours still only mark messages as held until the Phase 4 queue.)*

### 9.3 The mobile app on real data

Done: the family API (`apps/api/src/school/family.{service,controller}.ts`, `/v1/f/*`, tested in `apps/api/test/family.test.ts`) answers in the shapes the app's models already parse, scoped to the signed-in parent or teacher. `lib/core/network/api_client.dart` is the real client (tests in `test/remote_api_test.dart`); `AuthRepository` signs in as the school's rule for the role says (`app.signIn`; `OtpRequired` when a code is asked). `test/live_api_test.dart` reads every screen's data from a running school and parses it with the app's models (run it after `dev-reset.sh`, see its header). On the test school the people are in `.tangent-data/manifest.json` (`docs/test-school.md`): staff with `TEST_PASSWORD`, families with the password they set by “Forgot it?”, every code from the Test inbox. Students and drivers sign in when the console turns their role on (`app.roles`); `test/live_api_test.dart` (`--dart-define=LIVE_API=http://localhost:4000`) signs in as parent and teacher and reads every screen.

Not done *(now: the shell follows `/v1/config`: tabs, Home, quick buttons, profile tiles, languages, consent)*: library (only loans, no catalogue or reservations), gallery (empty), transport (route only, no stops or live position), assistant, push registration, offline store, deep links; moving `lib/` to `apps/mobile`, the Tangent picker app, store pipelines and code push (plan section 19). A real phone was not checked *(the liquid glass shader is no longer used: `Glass` is a solid fill)*.

### 9.4 Hosting and production (plan sections 5–11, 18–22)

Everything here needs paid or owner-owned services: AWS accounts and OpenTofu for cells (EKS, RDS/Aurora or per-cell Postgres, Valkey, S3, KMS), Argo CD, Cloudflare for domains (the `domain` step currently records the address; implement the Cloudflare/Route53 driver and certificate validation in `drivers.ts`), the **GitHub App** for build-profile commits, Razorpay (billing and school fee payments), SMS (DLT), WhatsApp, email and push providers (replace the `Messenger` sandbox in `apps/api/src/school/support.ts` with providers behind the same interface), Sentry/Grafana. The `aws-cell` driver exists and needs `CELL_<KEY>_ADMIN_URL` per cell.

### 9.5 Security hardening before real schools

Done: access JWT (15 min, HS256, `iss`/`aud`/`alg`/`typ` checked, key derived per audience, `JWT_SECRET_PREVIOUS` for rotation). Web refresh tokens are httpOnly `SameSite=Strict` cookies with CSRF double-submit (`gd_csrf` + `x-csrf`) and Origin check; the phone keeps the refresh token in the body and in `flutter_secure_storage`. Admin and console keep the access token in memory *(now: nothing reads tokens from browser storage)*. `AuthGuard` checks `sid` and `users.token_version` on every request (about 30 s cache). `POST /v1/auth/logout-all`. Helmet (HSTS, CSP, Referrer-Policy, Permissions-Policy), production refuses `CORS_ORIGINS=*`, `@fastify/rate-limit` (300/min) plus stricter login/verify/refresh limits, 256 KB body limit (2 MB on CSV import), scrypt N=32768 with rehash, school indexes and daily OTP/session sweep, `statement_timeout` / `idle_in_transaction_session_timeout` as database defaults, `TENANT_MAX_POOLS` × `TENANT_PER_POOL`. Deploying this signs everyone out once (new keys and cookies).

Still open: passkeys; SSO (the sign-in buttons are disabled placeholders); CSP nonces, Trusted Types and SRI; penetration test. *(now done: TOTP for console staff, password reset by code, a cap of five codes per account in fifteen minutes, consent in the app, data requests including erasure, full export.)*

A production server ignores `DEMO_CODE`; schools never had a fixed code.

### 9.6 Console gaps

Done on 2026-10-18: creating a cell, editing it, closing it to new schools, moving a school (bookkeeping on the test track: cells of one kind share a database server), blueprint creation and step parameters, release waves and maintenance window, kill switches (`kill.<module>` flags stop the module in the school API within 15 seconds and remove it from the config), compliance desk, public status page, alerts dialog, `api_version` set at provisioning.

Still open: a move that copies data between servers (aws-cell), catalog "update available" offers (plan 12.4), release "deployment" that does more than record versions, invoices via Razorpay and GST documents, targets as data (they are still the three built-in drivers).

### 9.7 Quality items

- Run the owner's review on every page that has no board; adjust spacing/wording on request.
- Screen-reader pass; keyboard-only pass of the wizard and dialogs. (Hindi, Gujarati and Marathi are whole in the admin and the app since December 2026; the console stays in English.)
- Per-surface `PRODUCT.md`/`DESIGN.md` (plan step 0).
- Small known items: `package` unit tests for `apps/admin` and `apps/console` do not exist (the browser scripts cover them).

## 10. Things that went wrong (so they are not repeated)

- Environment variables vanished in Turborepo (8.4). Always declare build-time env in `turbo.json`.
- A hook-based page cached its values in `useMemo` without the menu/search state in its dependencies, so Ctrl K never opened on the dashboard. When a page builds a values object in `useMemo`, include every piece of shared chrome state.
- Class-name collisions between pages and `nest.css` (`.roll`, `.sm`, `.err`, `.big`, `.act`, `.sw`) collapsed layouts. Scope page CSS; check new class names with a search in `nest.css`.
- Case-insensitive file systems: `roll.ts` vs `Roll.tsx` collided on Windows (renamed `digits.ts`).
- Dev tooling: see section 6.
- Every code is random: a test reads it from the Test inbox (`harness.codeSentTo` in the API tests, `tools/dataset/session.mjs` for the tools).

## 11. If you only have an hour

1. `README.md` → run locally.
2. `node tools/check-pages.mjs` and `node tools/e2e-flows.mjs` to see the baseline is green.
3. Pick a section 9.1 page (Attendance shows the shape; Homework is the most valuable next, then Exams and Staff), follow the steps, keep the audit and flows green, push, and check the Render deploy.

## 12. Second session (2026-10-18): what changed and what to know

- **UI bugs fixed across both apps** (`packages/web-ui/src/polish.css`, loaded last): visible themed scrollbars everywhere, scroll shadows on anything that scrolls, the menu fits short windows (account block pinned, hidden scrollbar removed), long lists scroll inside their card (`.lscroll`), tiles size to their own width (container queries), phone tables keep their main columns, names wrap to two lines instead of being cut. `--scans cutoff` finds text cut by an ellipsis, hidden-scrollbar areas and clipped boxes (audit-ui does not).
- **Traps found**: `.nest .rw` has a fixed `height:64px` (a table row that wraps needs `height:auto`); `Page` loads `pages.css`, the settings page does not, so shared controls live in `web-ui/blocks.css`; `h2` titles in `.card>.ch` need `min-width:max-content` or they wrap one letter at a time beside chips.
- **Checks**: `pnpm typecheck && pnpm test` (API 57, console API 29), the page audit (now `tools/check-pages.mjs`), `tools/e2e-flows.mjs` (36 flows then, 38 now), `tool/verify.sh`.

## 13. UI fix sessions (2026-10-18/19): what changed, why, and the rules that came out of it

Everything below is in shared code (`packages/web-ui`), so it applies to every page of both websites.

| Owner's report | Root cause | Fix | Where |
| --- | --- | --- | --- |
| Dropdowns hidden behind cards | Menus were positioned inside cards with `overflow` and inside page headers that later cards painted over | `Select` and `Pop` render in a portal on the `.nest` root with fixed coordinates, flip upward near the bottom, close on outside click; `.hd` sits above the cards (`z-index`) | `Select.tsx`, `controls.css`, `polish.css` |
| The browser's own dropdown | Native `<select>` | `Select` with a search box above 10 options and full keyboard support; every `<select>` replaced; the e2e flows pick options with a `pick()` helper | `Select.tsx`, pages, `tools/e2e-flows.mjs` |
| Heavy toggles | 48×28 switch with a springy shadowed knob | 38×22 flat switch | `controls.css` |
| Charts not interactive | The dashboard's hover bubble had no hover rule | One `Tooltips` component mounted by `Shell`; `data-tip` on marks; every `.us` usage row gets a tooltip automatically | `Tip.tsx` |
| Glow | Radial gradients, coloured shadows, pulsing rings, 5 px focus halos | All removed; focus is a crisp 1 px line | `nest.css`, page CSS |
| Collapsed menu could not be expanded | The hidden text still took width and pushed the toggle out of the 88 px menu | Collapsed header stacks logo and toggle; names in tooltips; account menu opens beside the menu in a portal | `Sidebar.tsx`, `polish.css` |
| Empty spaces | Grids aligned to start, narrow wrappers (`maxWidth: 560`), a 780 px cap on settings | Layouts rearranged: full-width rows, tiles, two-column modules, the roles and templates list above the editor, summary tiles on near-empty console pages, wide empty states with the picture beside the words. **Stretching cards was tried and rejected by the owner** | page files, `empty.css` |
| Columns ending unevenly | Side-by-side columns of different content heights | `EvenRows`: on a row marked `data-even`, the lists marked `data-even-scroll` give up height (they scroll inside) or show more of a capped list, so columns end on one line without stretching anything; `data-even="fill"` and `data-fill` let a last list grow to the bottom of the window. Measured with `offsetTop`/`offsetHeight`, so entry animations do not confuse it; `scrollbar-gutter: stable` so capping does not rewrap text and loop | `EvenRows.tsx` (unit-tested in `ui.test.ts`), `blocks.css` |
| Distorted timetable tabs | The board-converted views sized the segmented knob from guessed text widths | `SegFit` measured the selected tab after every change, resize and font load | `SegFit.tsx` (since replaced by web-ui's `Segmented`) |
| Slow, laggy scrolling | The reduced-motion rule set only `transition-duration: 1ms`, which enabled `transition: all` on every element (Windows' "animation effects off" turns reduced motion on); scroll areas repainted painted-in shadows; tooltips opened and closed while rows slid under the mouse | `transition: none` under reduced motion; plain scroll backgrounds and `will-change: scroll-position`; tooltips wait until scrolling stops | `nest.css`, `polish.css`, `Tip.tsx` |
| Table headings scrolled away | — | `.grd.th` is sticky inside scrolling tables; on phones the first column is sticky while the table scrolls sideways | `polish.css` |

Also fixed: the timetable's "Not placed yet" rows showed no subject (`u.n` instead of `u.name`), empty states nested in cards showed a second frame and title, grids asked for more width than a phone has (`minmax(min(Npx,100%),1fr)`), and a dangling selector at the end of `apps/admin/src/app/pages.css`.

New scan scripts (need running servers, like the audit):

- `--scans gaps`: side-by-side columns ending more than 16 px apart, blank inside cards, content stopping short of the right edge, holes under the last card (informational: a short page has space under it).
- `--scans holes`: a row of a grid that ends half empty, on the page and inside its popups.
- `--scans fields`: fields side by side that start or end apart, a tick or button out of level with the box beside it, rows of a form unevenly apart, a popup's title on its first field, a note that touches what is above it, a hint nearer the next field than its own, an example cut short in its field.
- `--scans longdata`: every name, email and link made long: text running out of its card, a tooltip off its element, rows of a scrolling list pressed onto one another.
- `--scans fit`: segmented knobs off their tab, text wrapping inside a pill, text outside its box, `undefined`/`NaN`/`null` or a dangling `·` shown as text.
- `--scans scroll`: frame times while each scroll area scrolls, and column titles that scroll away.

Traps from these sessions: Vite on this machine binds `localhost` (IPv6) unless started with `--host 127.0.0.1`, and the tools use `127.0.0.1`; `dev-reset.sh` stops every Node process of the repository, including the Vite servers, so start them again after it.

## 14. Phase 1 and 2A (2026-11-04/05): what changed and what to know

The plan at the time was the production plan, since replaced (today: `docs/one-shot-plan.md`). The rules that now hold:

- **Schools configure nothing** *(replaced on 2026-11-12, §23: the school edits its own settings with `PATCH /v1/settings`, except `TANGENT_SETTINGS`; AGENTS.md has the rule as it holds)*. At the time the school API had no settings or role writes; `settings.write` and `roles.manage` are gone (migration `0006_roles_config_to_console`). The console API owns configuration (`apps/console-api/src/config.ts`): `GET/PATCH /console/v1/schools/:id/config` (stale version → 409; keys marked `risky` go through Approvals as `config.apply`), rollback, roles, staff roles, templates, preview and the requests schools send. **A new setting** goes into `SchoolSettingsSchema` and `SETTINGS_META` (`packages/contracts/src/settings-meta.ts`); the console's Configuration tab renders it with no new screen. Mark it `notUsedYet` until something acts on it.
- **Accounts.** Family logins are made when a student is added, imported or enrolled (`students.service.ts` `create`); families signed in with a code alone, `POST /v1/auth/code` *(now: as the console sets for each role, `app.signIn`)*; `POST /v1/auth/reset/start|finish` resets a password (codes carry a purpose, migration `0005`). With `security.schoolGivesSecrets` on (no SMS or email codes) the office makes and hands out every password and PIN instead (`apps/api/src/school/sign-ins.service.ts`, `apps/admin/src/app/GiveSignIns.tsx`), and people are told to ask the school. Tokens carry `kind`; family tokens only reach `/v1/f`, `/v1/auth`, `/v1/me`, `/v1/config`, `/v1/brand`, `/v1/errors` (`guards.ts`). Console staff use an authenticator app (`DEMO_CODE` stands in only on a developer's machine).
- **Operations.** Errors: `error_reports` in the registry, fed by the exception filter and `POST /v1/errors` / `POST /console/v1/errors`; listed on the console's Health page. Backups: `packages/db/src/backup.ts` (gzipped JSON of every table, any PostgreSQL), daily per live school, kept 14, restore needs a second approver. Receipt numbers are taken under an advisory lock.
- **Browser tools** send their token as a request header (`setExtraHTTPHeaders`); the admin and console keep tokens in memory only and come back from the refresh cookie.
- **App.** `SchoolConfig` (`lib/core/services/school_config.dart`) loads `/v1/config` when the shell opens; each role's tabs come from `app.layout` (three at most, `APP_DOCK_TABS`, then More, which lists every page the bar leaves out) and `ShellController.showTab('chat')` takes a tab key, opening the page itself where the bar does not have it. Every tile, link and page asks `mayOpen` (`core/routes/page_access.dart`) whether the school has it and the person may open it. A release build needs `SCHOOL` and `API_BASE_URL`.
- **Checks**: `pnpm typecheck && pnpm test`, the page audit (now `tools/check-pages.mjs --full`), `tools/e2e-flows.mjs`, `tool/verify.sh`; CI runs all of them, plus `tools/check-name.mjs` and `tools/check-migrations.mjs`.

## 15. Phase 3, moving in (2026-11-06): what changed and what to know

- **The import engine** is `packages/db/src/import`: `engine.ts` (preview, commit, undo, templates, export, the Fedena and Entab presets), `kinds.ts` (one `Impl` per kind: `load` lookups, `check` a row, `writes` as `{table, pk, cols, rows}`, `totals`, `export`, optional `notes`), `files.ts` (CSV, .xlsx reader, ZIP writer) and `sample.ts` (the realistic test school). The kinds and their columns are in `packages/contracts/src/import.ts` (`IMPORT_KINDS`, in import order). **A new module ships its importer**: add the kind there (with its `module`) and an `Impl` in `kinds.ts`, add it to `sample.ts`, and the console, templates, export and tests pick it up.
- **How a batch works:** one transaction under `pg_advisory_xact_lock(hashtext('imports'))` with no statement timeout; rows with problems are left out; each write records the rows it created and the rows it changed (as they were), and undo puts them back in reverse order. Only the newest batch from the last 30 days can be undone. Column matches are remembered per kind and set of headers (`import_mappings`). Messages meant for people are thrown as `ImportError`; the exception filter answers them as 400s by name.
- **Who uses it:** Tangent's team in the console (`apps/console-api/src/migration.ts`, `/console/v1/schools/:id/import/*`, `schools.configure`); the school's own screens use the same engine: Classes and calendar saves a typed row (`apps/api/src/school/setup.ts`) and the Students page import (`importCsv`). Files the school sends sit in `import_uploads` (text, or a data URL for Excel, PDF or photos) until the team opens one. The import routes take up to 26 MB (`BIG_BODIES` in `nest-kit/src/http.ts`); everything else keeps 256 KB.
- **Go-live** is on the admin's Moving in page (`apps/api/src/school/moving-in.ts`): family invites make the guardian's login if there is none, then set `users.invited_at`; staff from Migration have no password until "Send staff their invites". The console's readiness list counts staff with a password as invited.
- **Locks:** `classes.schoolEdits`, `calendar.schoolEdits`, `feeStructures.schoolEdits` (console, Academic year and Fees) stop the school's edits with "Ask Tangent". `setup.write` (migration `0009`) goes to every role that could add students.
- **Watch out:** the SQL migrations are a school database's only schema (the Drizzle school schema that disagreed with them is gone). The Git Bash here eats backslashes in heredocs: write scripts with the Write tool.

## 16. The UI foundation (2026-11-08): what changed and what to know

- **One shell per app.** `apps/*/src/app/Layout.tsx` mounts the menu, search, phone dock and "More" sheet once, inside the signed-in route; the active menu item comes from the path (`activeNav` in `nav.ts`). Pages render in `PageScope` (their `pg-<page>` style scope, content and own overlays) and read the shell with `useShellChrome()`. The sidebar keeps its scroll and open menus across pages and nothing replays.
- **Overlays.** `.mod` is a fixed grid layer, so opening animations never move a dialog or the search box (the old jump). `Presence` keeps a closed overlay for `LEAVE_MS` (280 ms) with `data-leaving` and `inert`, and `useReturnFocus` gives focus back the moment it starts leaving. `Page`'s `overlays` and `toast` go through it already; a board view wraps its own (`<Presence>{v.dialog}</Presence>`, `<ToastSlot toast={…} />`). Everything that opens from a button is one `Pop` (`Menu.tsx`); `Menu` and `MenuButton` are uses of it.
- **Fields** live in `packages/web-ui/src/fields.tsx`: date, time, month, number, colour, swatches, checkbox, file pick. `Field` refuses date, number and other non-text types at the type level.
- **Motion.** `--t1/--t2/--t3` (180/280/420 ms), `--e` for what moves, `--es` for what fades; no overshoot curve. Keyframes are defined once (shared ones in `nest.css`).
- **No new dependency.** The plan proposed Base UI, Motion, React 19.3's view transitions and react-day-picker. The existing parts already did the behaviour (portals, placement, keyboard); the bugs were positioning, timing and missing exits, fixed at the root, and the calendar is a small month grid. Page changes animate with the content's own short rise instead of a view transition, which would block clicks while it runs.
- **The guard test** `packages/web-ui/src/rules.test.ts` runs with `pnpm test` and names the part to use instead.
- **Watch out:** class names are global; the calendar first used `.cal`, which the Events page already had (`pages.css`). Check new names against `nest.css`, `pages.css` and the page stylesheets.

## 17. Finishing Phases 0 to 3 (2026-11-08): what changed and what to know

Branch `feat/finish-phases-0-3`. The aim was to leave in Phases 0 to 3 only what needs the owner (accounts, vendors, decisions, design review) or belongs to a later phase; each such item is now in `docs/one-shot-plan.md` (section 10 for what needs the owner).

- **Codes are capped per account** (`auth.service.ts`, `OTP_SENDS`): five sign-in or reset codes in fifteen minutes, on top of the per-device rate limit. Families signed in only by code then, so without the cap a phone number could be guessed against and, once SMS is real, run up the bill. The tools keep sessions for ten minutes (`.tangent-data/sessions.json`) to stay under it.
- **Alerts** (`packages/nest-kit/src/alerts.ts`): `alert(text)` logs and sends through the console's Alerts connections (Slack, Discord, e-mail; `PlatformHub.alert`). A new error fingerprint alerts once (`recordError` returns whether the row is new); probes alert when a school stops and starts answering; backups, drills and start-up migrations alert on failure. Production logs are JSON (`ConsoleLogger({ json: true })`), and the exception filter logs school and request ID.
- **Restore drills and bring-forward** (`apps/console-api/src/backups.ts`, `packages/db/src/backup.ts`): the drill takes a fresh backup of a random live school, reads it back from the backup store and restores it into a scratch database (`tangent_scratch_*` on the registry's server, dropped afterwards), weekly through the `jobs` table and from Health. `restoreDatabase` refuses a backup taken at another migration version, so a restore now first brings an older backup forward (`bringForward`: migrate a scratch database up to the backup's version, restore, migrate the rest, back up again). Registry `0010_restore_drills`.
- **Start-up migration** runs four schools at a time (`upgradeSchools`), so deploy time no longer grows one school at a time.
- **No app carries sample content:** there is none; every build is for a school (`AppConfig.assertSchool`).
- **Configuration reaching the screens:** brand colour on the school's mark (`markStyle` in web-ui, `SchoolMark` in the app); privacy notice on the sign-in pages (`/v1/brand` carries it) and in the app's Settings; consent (`POST /v1/f/consent`, school `0010_family_consent`, counted per class in Moving in); Home in the console's order (`homeSections` in `dashboard_view.dart`) with `QuickRow`; offered languages; vocabulary in the admin menu and the Students page (`plural` in contracts); new settings `fees.receiptNote`, `fees.paymentMethods` (checked on `POST /v1/fees/payments`), `app.languages`, `app.teachers` (mobile staff sign-in refused when off; *now `app.roles`, a switch per role*).
- **Catalogue honesty:** Transport, Library and Gallery are `beta` with blurbs that say what works; plans can carry `features` (registry `0011_plan_features`).
- **Go-live:** Migration's readiness reconciles open dues against the old system's total (`PATCH …/import/readiness`), and adds the timetable and two items the team ticks.
- **Dead or wrong things removed:** the "Reduce transparency" switch (nothing read it once glass became solid), a made-up founding year and office hours in the app's About, dead Privacy and Help links on the sign-in pages, receipts that did not name the school, a parent greeted by the child's name on tablets.
- **Checked:** `pnpm typecheck && pnpm test`, the page audit (every page, four widths, light and dark: clean), the 49 browser flows, the layout scans, `flutter analyze` and `flutter test`, and headless shots of every app screen for parents and teachers in light and dark from 360 wide to tablet. **Not checked:** a real phone, iOS, the live console.

## 18. Finishing Phases 0 to 3, second pass (2026-11-08): what changed and what to know

Branch `feat/finish-phases-0-3-part-2`.

- **Contact lists** (`contacts` in `packages/db/src/import/kinds.ts`): students may now come in without a family phone (`guardian_phone` is optional; such a guardian belongs to that child alone, and a re-import never touches a family that has since got a phone). The `contacts` kind matches a contact list to guardians without a phone by name (`matchFamily`: name, then child, then class), skips numbers the school already has, and refuses a name two families share. Both kinds note how many students still have no family phone.
- **Excel templates** (`xlsx` in `packages/db/src/import/files.ts`, `templateXlsx` in `engine.ts`): a stored-ZIP .xlsx written by hand (text cells, bold frozen header, list validations, a "How to fill" sheet). `ImportColumn.options` lists a column's fixed values; the importer's lists for period kind, admission stage and weekday now come from the same constants in contracts, so the dropdown and the check cannot drift apart; payment method's spelling map (`METHOD`) contains every value of `PAY_METHODS`. Served by `GET /console/v1/schools/:id/import/template/:kind` and `GET /v1/moving-in/template/:kind` (`setup.write`). The test reads every kind's template back through `previewImport`.
- **Typing in** (`apps/admin/src/pages/moving-in/TypeRows.tsx`): a grid for one kind, sent as an upload (`<kind> (typed).csv`), which the console opens like any file.
- **Payment methods** in payment history are read from many spellings (`METHOD` in `kinds.ts`) and anything else is an error, not stored as typed.
- **Weekly off days** (`calendar.weeklyOff`, `SettingsService.offDays`): every service reads it instead of a local `OFF_DAYS = [0]`; the app fills `weeklyOffDays` from `/v1/config` on a school build.
- **The admin's sign-in page** retries `/v1/brand` unless it answered 404, and shows "not answering yet" with Try again for anything but a missing school.
- **An error that was not reproduced:** "Failed to execute 'removeChild' on 'Node'" was reported five times from the admin's sign-in page during the first pass, in one fifth of a second, while the server was being reset under an open browser. Six reconstructions (session ending, server down then back, tooltips open, the school missing then back, hot reload, every sign-in flow) and two full flow runs on fresh data did not bring it back. It is left to the error list and alerts: if it comes back, its stack and page are recorded there.
- **Checked:** `pnpm typecheck && pnpm test`, `flutter analyze` and `flutter test`, the page audit, the browser flows, and a look at the new pieces in the browser. **Not checked:** a real phone, iOS, the live console.

## 19. Design systems and console colours (2026-11-09): what changed and what to know

Branch `feat/design-system`. The owner asked for one precise design system for the app and one for admin and console, with no inconsistency anywhere, and for **every colour to be set from the console per school, with full freedom**.

- **Colours are data: one hue per school.** `packages/contracts/src/hue.ts` turns the school's brand colour into every token (light, dark, AMOLED; every hue passes AA, tested); `node tools/gen-hue.mjs` writes the defaults (`packages/web-ui/src/hue.css`, `lib/core/theme/app_palette_defaults.dart`). Older note, superseded: `WEB_TOKENS` (admin and console, light and dark), `APP_TOKENS` (Chalk, Blackboard, AMOLED) and `APP_SHARED` (main action, states, subjects, houses), each with a label, help and the default. A school's changes are the setting `theme.colors` (only changed keys, e.g. `web.dark.v`, `app.mari`, `app.subject.maths`); the console's own are `console_settings` key `theme` (`GET/PUT /console/v1/theme`, the GET is public so the sign-in page wears them). `resolveWeb`/`resolveApp` work out a full palette; a changed base carries its soft fill, text and "text on it" unless those are changed too (text is checked against its own soft fill). `webThemeCss` turns changes into one `<style>` over `.nest` (`useThemeColors` in web-ui; the admin reads it from `/v1/shell` and `/v1/brand`). `/v1/brand` also sends the app its `palette` per theme, worked out on the server; the app keeps it (`StorageKeys.palette`) so the first frame of the next start is already in the school's colours.
- **The editor** *(since replaced: every colour comes from the school's one hue, `packages/contracts/src/hue.ts`, and the console sets only the brand colour)* (then `apps/console/src/app/ThemeEditor.tsx`): school → Configuration → Colours (Admin/App) and Team → Console colours. Every colour per theme, a live preview (admin light and dark; a phone in each app theme), contrast warnings below 4.5:1, "Default" per colour, "Accent from the brand colour". `ColourPicker`/`ColourField` in web-ui: saturation square, hue and opacity, hex/`rgb()`/`hsl()`, eyedropper. The six brand swatches are gone; any brand colour is allowed because text on it is chosen by contrast (`readableOn`, `markStyle`, `AppPalette.on`).
- **Changing a default colour:** edit the catalogue and `nest.css` together (a test compares them), then regenerate *(now: change `packages/contracts/src/hue.ts`, then `node tools/gen-hue.mjs` writes both apps' defaults)*.
- **Nest (admin, console):** retired `--b`, `--bS`, `--r`, `--rS`, `--rF`, `--sbg` and the blue button; tones are `v g a c n k`; new `--onCi`, `--onCF`, `--knob`, `--priH`, `--subj-<id>`. Ten type sizes, three weights, radius and spacing scales, fields 42 px (sign-in 50), every button state, focus ring following each shape, `useToast()` in web-ui for every toast (4 s, 6 s with an action, held under the pointer, errors until closed), one-frame theme swap, entrance stagger capped at 100 ms, the admin menu cached per school so it does not jump on load. `rules.test.ts` fails on raw colours, off-scale values, retired names and page-made toast timers.
- **Chalk & Glass (app):** `AppText` roles (with `num`, `ts`, `chip`, `capB`, `stamp`, `tiny`), `AppMotion` (`press`, `t1`–`t4`, `spring`, `stagger`, loops, `intro`) with `kEase`/`kFade`/`kSpring`/`kLoop`, `AppRadius` steps, every literal colour replaced by a palette colour or a blend, taps through `Pressable`, counts through `'key'.trn(n)` with `_one` keys. `test/design_rules_test.dart` holds it. Fixed on the way: the ribbon's narrow free period and the now badge over a start time, quick actions that shrank ("Roll call"), Homework's filter moved under the title.
- **Dev:** `TANGENT_API` points the admin and console dev servers at another backend, so a second checkout can run its own servers beside the first.
- **Checked:** typecheck of every package, web-ui and contracts tests, the app's analyze and every test (54 passed), headless shots of parent and teacher screens in light and dark, and the colour change end to end in the browser (console → saved → the school's admin in the new accent). **Not checked in this pass** (the owner asked to skip the full run): the page audit, the 49 browser flows and the layout scans after the last changes, the platform API tests, and real devices.

## 20. After the design systems (2026-11-09): the failed merge, a fading-dialog bug and dashboard permissions

- **CI on the design-system merge failed** in two jobs. The console test `config.test.ts` still expected `#FFFFF0` to be refused as a brand colour; the design system removed that check on purpose (text on the brand is white or ink, whichever reads), so the test now checks that a value which is not a colour is refused.
- **`Presence` reused a leaving overlay** (`packages/web-ui/src/Presence.tsx`). Page overlays render as `<Presence>{open && <Dialog/>}</Presence>`; when a new dialog opened inside the last one's 200 ms fade, React matched it to the leaving component and kept its state. The browser flow for Classes and calendar hit it on CI's slower machine: the fee dialog kept the holiday dialog's fields, so "Fee head is empty". Each opening is now a new generation (a keyed fragment), so an overlay always starts fresh. The flow *a dialog opened while the last one is still fading starts fresh* opens one inside another's fade. The unreproduced `removeChild` report in section 18 turned out to be the dev server: it came back in a page audit at the moment a shared `packages/web-ui` file was saved, together with "createRoot() on a container that has already been passed to createRoot()", which is a hot reload re-running the app's entry under an open page. It happens only in development, when shared files change under open pages; a production build never hot-reloads. Do not edit shared files while the audit or the flows run.
- **Dashboard permissions** (`dashboard.service.ts`, `approvals.service.ts`): the dashboard, the shell's badges and "Needs you" filtered by the school's modules only, so a teacher saw school-wide fee totals and pending fee waivers. Each module's numbers now also need the person's read permission (`SEE` in `dashboard.service.ts`); `ApprovalsService.mine` keeps the kinds whose decide permissions (`NEEDS`) the person holds; admission and message badges need `admissions.read` and `messages.read`. The admin already leaves out the widgets of modules not listed, so a teacher's dashboard simply has no fee widgets. Tested in `apps/api/test/family.test.ts`.


## 21. Phase 3B and Phase 4 (2026-11-09): the Integrations Hub, and making what exists real

Branch `feat/phase-3b-4`. Read `docs/integrations.md` first for anything that talks to a third party.

**The Integrations Hub (3B).**

- **Where:** `packages/integrations` (the adapters, the `Hub` class: resolution, sending, retries, webhooks), `apps/console-api/src/integrations.ts` (the console's routes, the 15-minute health check), `apps/api/src/school/hub.service.ts` (the school API's Hub and its worker), `apps/api/src/school/hooks.controller.ts` (provider webhooks, the test checkout, sandbox file links, the page after paying). Tables: registry migration `0012_integrations.sql` (connections, routes, templates, `message_log`, hook events, `sandbox_files`, `job_queue`).
- **Providers built:** MSG91, Gupshup, Twilio and Kaleyra (SMS); Meta Cloud API, Gupshup and Interakt (WhatsApp); SES, SMTP and Resend (email); FCM (push); Razorpay and Cashfree (payments); S3-compatible storage; Google Maps and Mapbox; Custom HTTP; outgoing webhooks. No SDKs: SigV4, SMTP, the FCM service-account JWT and every signature check are written out (each file is short).
- **The Messenger is on the Hub** (`support.ts`): every message is a `message_log` row; quiet hours hold it (`held`, `send_after`) instead of only labelling it; the plan's `smsPerMonth` refuses texts (never sign-in codes); sign-in codes and Test inbox messages go at once, the rest through the worker (every 20 s, SKIP LOCKED). The console's **Test inbox** still reads `sandbox_messages`, which the sandbox provider writes, so nothing about it changed. The app's notification list reads `message_log`.
- **Console:** Integrations page (Connections, Routing, Templates, Activity, Webhooks, the mode banner and allow-list), a school's Integrations tab and Records tab, the logo upload in Configuration, background jobs with Retry on Health. Going live is the `integration.live` action (a second person); `ActionRequest.schoolId` is optional for it.
- **Messaging mode** (test inbox or live) is one console switch (Integrations → mode, a second person to go live), stored in the registry and read by both APIs. `API_BASE_URL` on the school API is its public address (webhooks, return links); Render sets it from `RENDER_EXTERNAL_URL`.

**Phase 4.**

| Track | What is real now | Where |
|---|---|---|
| 4.1 Messages | Templates mapped to DLT and WhatsApp IDs (the approved wording is what is sent), delivery reports, HTML email in one layout with the school's colour (`email-html.ts`), push through FCM with phone tokens (`POST /v1/f/devices`), SMS parts and cost per school and month | `packages/integrations`, `support.ts` |
| 4.2 Jobs | `job_queue` with leases and retries (`packages/db/src/queue.ts`); daily per school: fee reminders by due date (once per invoice per day), late fines (a fine invoice per overdue invoice per month, so every balance counts it), payment reconciliation; also file scans and retention erasure. Health page lists jobs with Retry. The three settings lost "not used yet" | `hub.service.ts`, `fees.service.ts` |
| 4.3 Files | `files` table (school 0011), presigned uploads, a type check by first bytes, scanning through the File scanning connection (ClamAV; in live mode uploads are refused without one), downloads presigned for five minutes after a permission check per kind, the school's storage limit, usage on the console's school page. Wired: homework attachments and hand-ins (admin and app), notice attachments, student photo and documents (admin's student drawer), the logo (console → Configuration; admin menu, sign-in page, app build icon), gallery photos, receipts and report cards as PDFs | `files.service.ts`, `pdf.ts`, `documents.service.ts` |
| 4.4 Payments | Payment links (Razorpay, Cashfree, or the test checkout), `POST /v1/f/fees/:id/order` and `GET /v1/f/orders/:id`, receipts written once per provider payment ID, refunds (a second person above `fees.refundApprovalAbove`), daily reconciliation, GST lines on receipts (`fees.gstin`, rate, SAC, taxable heads). The old `POST /v1/f/fees/:id/pay`, which marked fees paid by itself, refuses | `payments.service.ts`, admin **Online payments** |
| 4.5 App | Pays through the checkout and waits for the receipt; deep links `tangent://open/<route>` (cold and warm start, after sign-in); Home, timetable, fees, homework, notices and events kept encrypted for offline with "last updated"; attendance marked offline is queued and sent when back online; homework hand-in uploads the photo | `lib/core/network/api_client.dart`, `lib/core/routes/middlewares.dart` |
| 4.6 One app or many | The build workflow puts the school's short name and logo on the Android app; `GET /v1/finder?code=` finds a school by its code for a shared app | `.github/workflows/mobile-build.yml`, `campus.controllers.ts` |
| 4.7 Library, transport, gallery | Live in the catalogue with admin pages: the catalogue with copies, issue and return with fines, reservations (the next family is told); routes with stops, times, places on the map, riders, route fees, the live bus from the driver's phone with "the bus is near" (`bus.near`); albums with photos and videos, tags and photo consent (a photo with a child whose family has not said yes never reaches families). Import kind `library_books`; the `transport` import makes real routes | `library.service.ts`, `transport.service.ts`, `gallery.service.ts` |
| 4.8 Year-end | Draft the next year, promote every class at once (detained and leaving students, undo of the latest run), start the year (classes, terms and fee due dates move; the old year is archived), leavers with dates and reasons, retention erasure after two people in the console (Records tab), dues carried forward | `year.service.ts`, admin **Year-end** |

**Decisions worth knowing.**

- Classes are lasting sections (Grade 5 A every year): every class list reads `classes` without a year filter, so a new year re-points classes instead of copying them.
- A late fine is its own invoice (head `fine`), so no balance query had to change. Refunds reduce `payments.refunded`, and every "paid" sum subtracts it.
- Sandbox payments and files work with no provider at all, so the whole flow is testable locally and on the test track.
- The app has no Firebase yet (it needs the owner's project files); the API side of push is complete.

**Not done (needs the owner or a later phase):** the providers' accounts and keys (and DLT registration), Firebase project files, a ClamAV host, a bucket, a verified email domain, app links on `tangent.uno` (custom-scheme links work), the iOS build's icon, photos and documents by zip in Migration, attachments inside chat threads (the files API takes kind `chat`; the chat screens do not show files yet), image thumbnails (they need an image library), a school finder by phone number (it would reveal which school a number belongs to).

**Tests:** `packages/integrations/src/integrations.test.ts` (signatures, templating, SMS parts, signed links), `apps/console-api/test/integrations.test.ts` (sealed secrets, required fields, go-live needs a second person, routing, delivery reports, a forged payment webhook refused), `apps/api/test/family.test.ts` (checkout paid once despite repeats, receipt PDF, quiet hours hold, the SMS limit, late fines once per month).

## 22. The one-pass repair (2026-11-10/11, branch `fix/one-pass`): what changed and what to know

The owner's audit (`docs/product-map.md`) found pages in the wrong place, half-built flows and settings no one could reach. The one-pass fix carried it out; the commits on `fix/one-pass` follow its steps.

- **Modules own everything.** `packages/config-engine/src/modules.ts` declares each module's admin pages (menu groups, tabs with their own URLs), app pieces per role, settings, permissions, messages, imports, approvals and dashboard pieces. `modules.test.ts` fails when any of these has no owner. The admin menu (`ShellData.menu`) and the app's dock/Home/quick actions (`app.layout[role]`) come from it.
- **App roles.** Parent, teacher, student and driver, each switched per school (`app.roles`). Students hand in homework or not by `homework.handedInBy`; fees are never shown to them. A driver has a Trips tab (`lib/features/driver/`) and shares the bus position; families see the bus live but never the driver's number (`transport.familyCalls` picks who they can call).
- **Live.** `GET /v1/f/stream` (SSE over PostgreSQL LISTEN/NOTIFY) carries chat messages, typing, read receipts, notifications and the bus. The app's `LiveStream` reconnects on its own and stops at sign-out. The driver's position comes in, and goes to the office's map, over a WebSocket on `/v1/live` (`live-socket.ts`, `docs/API_CONTRACT.md` → The bus); whatever sits in front of the server must pass WebSockets on.
- **Console.** Navigation is grouped (Schools, Product, Platform, Business, Console) and every tab is a route (`apps/console/src/app/nav.ts`; `tools/lib/pages.mjs` reads it for the audits). Plans are edited in the console, role templates live in Blueprints → Starting roles, team members join by link (`/join`), invoices are sent and marked paid, compliance items need the signed file. `schools.went_live_at` (registry 0015) ends the school's Moving in.
- **Admin.** Families' and staff invites live on Students → On the app and Staff; Moving in holds only files and imports. Approvals have one page; decline needs a note.
- **Not built (needs the owner):** real file pick and share in the app, and the "Which school?" picture and gallery empty art (waiting for the design system). Push notifications work once the Firebase connection is set in the console (`docs/integrations.md`).

## 23. After the one-pass (2026-11-12): the direction changed

The owner set three standing rules after the one-pass: **the school never changes how it works to fit Tangent** (its steps, layouts, numbers, fields, lists, words and rules are its data or settings, with defaults from a starter pack so nothing has to be set up); **the school runs its own day from its admin** while Tangent keeps only what is paid for, risky or technical (this replaces "schools configure nothing"); and **Tangent is international, in any language**, with India as one country pack. The whole of the next pass (settings ownership, starter packs, locale and money, languages and right-to-left, the shared building blocks, every existing module rebuilt to the standard, the one-pass leftovers, and every new module except the rare ones) is planned in `docs/one-shot-plan.md`. It starts after the design system is merged.


## 24. The console's own guards (2026-11-29, branch `fix/console-security-gaps`)

A review of the console found ways one person alone could get past its rules. What holds now:

- **A second super admin for what would get past every other rule.** Loosening the rules for risky changes (a rule that no longer needs a second person, more roles who may approve, the freeze lifted, releases that stop later), making someone a super admin (or inviting one), and switching off, demoting or resetting another super admin's authenticator go to Approvals as `policy.change` and `team.grant` (`ALWAYS_SECOND_PERSON` in `contracts/src/console.ts`; `PolicyController` and `Admin.setMember` in `ops.ts`). Tightening and freezing apply at once. A console with a single active super admin has nobody to ask, so these apply at once there (a new install, or after a break-glass), and the Alerts say so. A loosening is applied only to the rules it was asked against (`Policy.savedAt`).
- **Who approves is the rule's.** Approve and reject check the roles each rule names (`approverRoles`), never an auditor, and only super admins for the always-second-person actions; the Approvals page draws its buttons from the same function. Before, the rule's role choice was shown but every approval needed a super admin.
- **A school's every record** leaves only through `school.export` (asked on the school's Data tab, `POST …/import/export/request`): once approved, the person who asked downloads it for a day (`Actions.exportGrant`). **A school staff member's authenticator** is reset through `staff.authenticator`. Both need a second person by default; the Settings page can relax them (a loosening, so it needs a second super admin itself). These four actions are refused as bare `POST /actions`.
- **Invitations**: the link comes back to the person inviting only on a test track or when the email could not go (`TeamAnswer`).
- **Sign-in**: each session records its address and browser (`console_sessions.ip/agent/seen_at`, registry 0026); My account lists them and ends any other. A sign-in from a browser the person has not used before (version numbers left out, `console_users.known_devices`) is told to the Alerts and to the person. Dropping one's own authenticator needs a code from it (five wrong tries in fifteen minutes stop it) and ends every session; a lost phone is reset by another super admin. The guard no longer has a `sid: 'system'` path (no such token was ever made).
- **History**: `console_audit` is a chain (`seq`, `prev_hash`, `hash`, written one at a time by `Db.audit`). `GET /console/v1/audit/verify` walks it (Health shows the result to those who may read the audit), and once a day its length and latest fingerprint go to the Alerts, so even the newest lines taken out show against an earlier alert. Lines from before 0026 are outside the chain.
- **Rotating `SECRETS_KEY`** (§8.2): `rememberPreviousSealKey`/`sealedWith` in `packages/security`, `Bootstrap.reseal` at start-up.
- **The console on its own address**: `CONSOLE_HOST` (§8.2, `apps/server/src/host-gate.ts`). It needs a custom domain at Render pointed at the service, which is the owner's to add.
- **Also fixed**: the rules endpoint checked its body by hand (a malformed save was a server error; `PolicyPut` now), and the team endpoints had no schema (`TeamInvite`, `TeamPatch`). `deviceOf` moved to contracts (one copy for the school and the console). Correction to the review: link signing already used a key of its own (`token.ts`), so nothing changed there.
- **Not done here**: passkeys for the console, and binding each sealed value to its row; both are in `docs/console-vault-and-cockpit-plan.md` with the vault.

## 25. The vault and the founders' cockpit (2026-12-01, branch `feat/console-vault-cockpit`)

What the founders see and how to use it is in `docs/console-vault-and-cockpit-plan.md` (A3 to A8, B0). For the code:

- **Who**: the vault needs `vault.use`, which only `super_admin` holds (every permission); nothing more is asked once signed
  in (the owners' choice). The cockpit and sales read with `billing.read` and change with `billing.write`; a deal's set-up also
  needs `schools.write`. Console invitation links and reset codes (school slug `console` in `sandbox_messages`) are shown only
  to super admins, in the Test inbox (`Sandbox.list`) and in Integrations activity.
- **Data** (registry `0027_vault_cockpit.sql`, revoked from `tangent_api` there and in `tools/registry-api-role.sql`):
  `vault_items` (one sealed JSON per item; folder, kind, owner, dates open), `vault_versions` (the last 50), `vault_files`
  (sealed bytes, 20 an item, 10 MB each), `invoice_payments` (back-filled from paid invoices), invoice cancel, dispute and
  reminder columns, `deals`, `schools.renewal_reminded`. All sealed columns are in `Bootstrap.reseal`.
- **Server**: `apps/console-api/src/vault.ts` (`Vault`, `VaultController` at `/console/v1/vault`: a save carries
  `expectedVersion` and a stale one is a 409; the TOTP code is worked out on the server; CSV import with Bitwarden, 1Password,
  LastPass and Chrome column names; the locked copy is scrypt plus AES-256-GCM, opened offline by `tools/vault-open.mjs`; a
  daily job empties the 30-day bin and alerts expiry at 30, 7, 1 and 0 days), `cockpit.ts` (revenue, owed, costs and their
  settings, health, the summary; the daily job sends invoice reminders, renewal reminders and cost alerts, the weekly one the
  summary), `sales.ts` (deals, a twin warning as a 409 unless `force`, set-up into an idempotent wizard draft, renewals),
  `pricing.ts` (one price for billing, revenue and deals: `priceMonth`, `toBase`, `inTrial`; the sum itself is in
  `config-engine/src/pricing.ts`, which the console's Price card also uses). A school's own prices (`contract.perStudentYear`,
  `contract.modules`) are set on its Plan tab or in the wizard (`PATCH :id/price`, `billing.write`) and win over the price list from
  the next invoice. Billing (`ops.ts`) records part
  payments, takes one back, cancels with a credit note and marks disputes; big bodies (vault files, import, restore) are
  allowed in `nest-kit/src/http.ts` `BIG_BODIES`.
- **Contracts**: `packages/contracts/src/vault.ts`, `cockpit.ts`; `SchoolContract.endsOn`/`noticeDays`; `InvoiceRowC` gains
  `part` and `cancelled`, `paid`, `left`, `payments`, `dispute`, `cancelNote`, `reminders`.
- **Console**: `pages/vault`, `pages/cockpit`, `pages/sales` (menu in `app/nav.ts`, routes in `router.tsx`), the invoice
  dialog in `pages/billing`, contract end and notice on a school's Details. Empty scenes on `design/hue/src/EmptyConsole6.html`
  (vault, vault bin, revenue, owed, costs, school health, deals, renewals); icons `vault`, `gauge`, `briefcase`.
- **Checks**: `apps/console-api/test/vault-cockpit.test.ts` (17: permissions, sealing at rest, versions and conflicts, TOTP,
  files and their limit, the bin, import and the locked copy round trip, revenue and owed sums, part payments, credit notes,
  disputes, deals and their twins, renewals); five browser flows (`ONLY="vault"`, `"cockpit"`, `"sales adds"`,
  `"a deal is dragged"`, `"part of a payment"`).
- **Fixed on the way**: `.nest .ghost{display:none}` in `web-ui/src/empty.css` (left from an old empty-state placeholder) hid
  every `btn ghost` button: the vault's show and copy, a school's Config tab lock buttons, and settings lists' move and remove
  buttons. Removed, and `rules.test.ts` ("never hides a class a button wears") fails if a stylesheet hides a class buttons
  wear without a media rule showing it again. School health's ten-minute cache now also ends when a school is added, paused or
  taken live (the start-up job used to fill it before any school existed).

## 26. Roles by job and work that flows (2026-12-02, branch `feat/roles-scopes-flows`)

The owner's audit: everything felt thrown together, the principal saw and did everything, teachers saw families' fees, a
class teacher could not answer a leave a family sent them, pages offered buttons that failed. The rules that came out of it are
[`docs/roles-and-flows.md`](roles-and-flows.md); what changed:

- **Roles** (`packages/contracts/src/permissions.ts`): eleven starting roles by job; the principal oversees with the keys to the
  school (`KEYS_TO_THE_SCHOOL`, never removable from the `locked` role, whose holder may give any role). People hold several
  roles (`StaffCreate.roleIds`, the staff import's "Teacher; Librarian"); a coordinator's classes are `staff.looks_after`
  (school 0080). New permissions `students.contacts` and `fees.setup`, given to every role that had them before (0081).
- **Reach**: `classScope` is the one rule (four copies of its query now call it); `attendance.rollBy` keeps the daily roll
  call to the class teacher by default.
- **Requests**: starting steps per kind are data (`DEFAULT_WORKFLOWS`, shown and changed in Approvals → Settings); the two
  hardcoded "class teacher may decide" shortcuts are gone; nobody is asked to decide their own request; staff answer theirs
  on the app's Home (`/v1/f/requests`, `approvals.inApp`).
- **What a role sees**: student lists and records without fees or contacts where the role lacks them; reports by their area
  (`ReportInfo.see`), scheduled reports only to readers; settings by `maySetting` (`settings.manage` with sight of the module,
  or the module's `setup`); fee structures and heads by `fees.setup`; Moving in's photos by `setup.write`.
- **Screens**: Add/Import, reveal, staff edit form, invigilators, fee heads and the timetable's Publish only for those who can;
  tabs not on the menu redirect; a staff member with no admin role is told where their work is.
- **Data, not code**: notice categories say which roles post in them (`roles`), and the app reads the school's own categories
  instead of five fixed ones; a new school names its country, and its first year starts when that country's does
  (`SCHOOL_YEAR_STARTS`); the unused default fee heads 0016 gave every school are removed (0082); routes, stops, buses and
  drivers come in through a new import kind (`transport_routes`).
- **Test school**: staff hold the new roles (with a coordinator and an exams officer), routes have stops and drivers, and
  `load.mjs` adds a few days of school life (homework, the diary, a notice, a family's leave, a colleague's leave, a visitor).
- **Checks**: module flows (`modules.test.ts`), `apps/api/test/roles.test.ts`, and `tools/check-roles.mjs` in CI.


## Emails, files, Hindi and Gujarati, tangent.uno (8 December 2026)

- **Emails** (`packages/integrations/src/email-html.ts`): one layout for every email, made from its plain text: "Label: value"
  lines a list, tab-separated lines a table, a link a button, a code shown large. The signature's logo is
  `design/logo/tangent-mail.gif` (from `tools/gen-logo.mjs`), served at `/hooks/mail/tangent.gif`. The Test inbox shows the
  email as it looks (registry 0028).
- **Files**: every export is a laid-out .xlsx, every PDF and print follows the school's look (`pdf.ts`, `printDoc.ts`).
- **Languages**: Hindi and Gujarati whole in the admin, the app and the server's text, in everyday speech (the voice is in
  `AGENTS.md`). Gujarati is offered to Indian schools (school 0087). The app sends its language with every call. Requests are
  kept in English and read in each person's language (`approval-text.ts`); the activity log has words for every action
  (`audit-words.ts`). What a school typed itself (subjects, period names, job titles, notices) stays as typed. Arabic, Spanish and
  French are partly translated (Marathi was finished on 15 December).
- **The console is English only** (12 December 2026): it is for Tangent's own people. Its other catalogues, its language
  picker and its surface on the Languages page are gone (registry 0031 drops its kept translations); `configureLanguages`
  takes `englishOnly`, which also ignores the admin's saved language on the same address, and the server answers every
  `/console/` request in English. `rules.test.ts` ('the console in English only') keeps it so.
- **Address**: everything says `tangent.uno` (`render.yaml`, the console's defaults, the app's builds). The server accepts a
  browser's calls from the address the page itself came from, so a new domain needs no CORS change. School subdomains need
  a wildcard DNS record that does not exist yet: `tangent.uno/s/<school>` until then (`SCHOOL_DOMAIN`, §8.2). App ids stay `com.tangent.*`.
- **Who may change whom**: the staff and role lists say which people and roles have more access than the reader (`above`), so
  the staff form is read-only for them and the role is not offered, instead of an error on Save.
- **Checks added**: `level`, `looks`, `pops` and `english` scans (`tools/lib/scans.mjs`), `--lang`, the wholeness checks, and
  `--as`: popups used to be opened only as the principal, who cannot open most forms. CI's `people` job walks every role's
  forms at 1440 and 390, and the admin in Hindi and Gujarati.

## Alerts, motion, outlines and fonts (9 December 2026)

- **Alerts** show under the field that is wrong in the admin, the console and the app. A wrong sign-in names the email (or phone)
  or the password, the owner's choice: someone can learn from it whether an email has an account. One address is told 20 times
  in 15 minutes at a school and 5 times at the console, then gets an answer that names both. "Forgot it?" still tells nothing.
- **Motion** is back to soft curves and longer times on the web (`docs/DESIGN.md` §5) and in the app (`AppMotion`, `kEase`,
  `kFade`); in the app a page and a tab settle in as they fade.
- **Outlines**: the boards' inset ring was drawn over the product's own border on fields, cards and buttons, so they looked
  thick. `design/hue/build.mjs` (`oneOutline`) leaves one.
- **Fonts**: Poppins for Hindi and Marathi, Baloo Bhai 2 for Gujarati, on the web, in the app (bundled), PDFs, prints and emails.
  A PDF with a rare Devanagari letter Poppins lacks prints its Devanagari in Noto.
- **Checks added**: the `pairs` and `twice` scans, the curve and alert rules in `rules.test.ts` and `design_rules_test.dart`.

## The modules in depth, Marathi, and fees by UPI (13 to 27 December 2026)

What each module gained, and what is left of it, is in [`module-plan.md`](module-plan.md); this is only what someone changing the
code needs to know. School migrations `0095` to `0125`, registry `0032`.

- **Country and board packs** start a school with its country's fields, fee heads, job names, document types and registers. What
  is one country's lives in its pack, never in the engine (`tools/guard-international.mjs` fails otherwise).
- **One report engine** makes the registers and the school's own reports (Reports → Registers).
- **Fees** are billed by plan, one receipt can pay several bills, a cheque clears or bounces, and what is paid over is credit.
- **A school's own UPI ID** (24 December): a family pays in any UPI app, any amount, and the office checks it before it counts
  (`0125_upi_checks.sql`).
- **Payroll, timetable generation, admission forms and seats, the service book, library copies and the year's result** are built.
- **Marathi is whole** (15 December) in the admin, the app and the server's text. A pack offers a language only once it is whole.
- **PostgreSQL runs in UTC** locally and in tests, as in CI and production; a restored backup does not run its triggers again.
- **The import engine's redesign** is planned, not started: [`import-plan.md`](import-plan.md).
- **The attendance lock counts from the last school day**, not from today (`markable`): after a break longer than the window, a teacher
  can still correct the day the page opens on.
- **Checks added** (27 December): `docs/API_CONTRACT.md` must name every family route and no other (`apps/api/test/plan.test.ts`);
  the app prints nothing outside a debug build, and never a password, PIN or code; the admin and console write nothing to the
  browser's console.
- **A test that reads files outside its package** has them named in `turbo.json` (`inputs`), or the cache keeps its old pass when they
  change.

## School types and preschools (27 and 28 December 2026)

What was built, and what waits for the owner, is at the top of [`preschool-plan.md`](preschool-plan.md); this is what someone
changing the code needs to know. School migrations `0127` to `0135`, registry `0033` to `0039`.

- **A type is a starter pack, not a mode.** It fills in modules, features, settings, classes, subjects, the day and roles when a
  school is set up. Nothing afterwards asks for it: `rules.test.ts` fails on code outside the packs, the wizard and Blueprints that
  reads it. A preschool and a school with a pre-primary wing run the same code with other settings.
- **Two test schools** ([`test-school.md`](test-school.md)): what works at Sunrise Valley can fail at Little Lanterns, where most
  modules a page once took for granted are off. CI runs the pages, roles, flows and app tests on both.
- **Any module may be off, and so may any part of one.** A page or an app screen loads each part by itself and leaves out what the
  school does not have (`tools/check-modules.mjs`, `test/modules_off_test.dart`). Every tab beyond a page's first has its own feature
  or a written reason in `modules.test.ts`; every feature closes its routes when off (`plan.test.ts`) and is read by something
  (`modules.test.ts`: a switch nothing reads fails, and so does an admin button for a route whose switch the admin never asks about: `useHas()`). A feature that stands on another names it in `needs`, and is off without it. A
  kind of request, a message, an import and a report name the feature they belong to (`PROCESS_NEEDS`, `needs`, `module`).
- **The school's own words reach everything.** A text names a student or class as `{@word}`; the plain words "subject", "exam" and
  "bus" are replaced as the text is read (`plainWords`), on the web, in the app and in what the server says. So do not use those
  three in another sense ("subject to…").
- **What a phone may see is the server's decision.** `transport.families`, `gallery.downloads`, each module's `families` setting
  and `web` on a role are enforced in the API; the app and the admin only leave the control out.
- **Early years in the app** (`lib/features/early_years`) are one feature with one repository; its pages open only where their module
  is on (`lib/core/routes/day_pages.dart`).
- **A fleet-wide pause can be lifted for one school** (console → Flags). Live tracking is still paused for everyone else.
- **Videos and photos taken in the app** go through the `tangent/media` channel in `MainActivity.kt` and `AppDelegate.swift`, with no
  plugin. A video is limited by `gallery.videoMb` and by the school's storage.
