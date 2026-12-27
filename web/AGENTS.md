# AGENTS.md — `web/`

One React app, one deploy, for every person in CampusTour DT-AMR: visitor, Student, Representative, Staff, Technical
Staff and Admin. Read the repo-root `AGENTS.md` first; this file covers only what is specific to `web/`.

Rules a machine can check live in tests, not here (section 5). When a rule below and the code disagree, say so instead
of guessing which one is right.

---

## 1. Stack and areas

- TypeScript, React + Vite, Tailwind CSS, npm. No plain `.js`/`.jsx` for app source.
- **TanStack Query** owns server data. **Zustand** owns app-wide client state only (session, theme, sidebar). The same
  data never lives in both.
- **SignalR** (`@microsoft/signalr`) for realtime (section 4).
- Local run: `npm install && npm run dev` (port 5173). `README.md` has the environment variables; the backend address is
  `VITE_API_BASE_URL`, read only by `src/api/`.

| Address | For | Notes |
|---|---|---|
| `/` | everyone | landing page and other public pages, no login |
| `/tour`, `/tour/:tourId` | Student | personal access code exchanged for a browser session (ADR-0010/0015); not an account |
| `/dai-dien/*` | Representative | registration and invitations of the own group: `docs/representative-registration.md` |
| `/staff/*` | Staff | operating Tours (ADR-0042/0043): `docs/staff-operations.md` |
| `/staff/manage/*` | Staff | preparing Tours by shift (ADR-0034/0035), registrations, POIs, narration approved by a second Staff (ADR-0060), routes: `docs/admin-tours.md`, `docs/route-management.md` |
| `/technical/*` | Technical Staff | maps and robot scans (ADR-0092/0097), robots, POI checks by robot (ADR-0095), pose files (ADR-0038), route tests by robot (ADR-0098) |
| `/admin/*` | Admin | accounts, roles, shift blocks, robot key history, infrastructure, audit log. Admin never prepares or runs a Tour and never controls a robot |

- **Who may enter an area is written once, in `src/auth/access.ts`.** The router's `RequireArea` and the "Vai trò & quyền"
  screen call the same function. A new signed-in page is not done until it is behind the guard; hiding its menu entry is
  not a guard.
- **Signed-in areas are lazy-loaded**, shell included, so no visitor downloads a console and no role downloads another
  role's pages. `vite.config.ts` groups the small shared modules per set of areas.
- Moved addresses keep a redirect in `src/app/router/index.tsx`; `router.test.tsx` holds them.
- **Session.** Access token (15 minutes) in memory only (`stores/auth-store.ts`), never in `localStorage` or
  `sessionStorage`; refresh token (7 days) in an HttpOnly cookie the browser code never reads. A reload restores the
  session through `POST /api/auth/refresh`. Logout calls `POST /api/auth/logout` first and clears local state after,
  otherwise a stolen refresh token stays valid. Student access is a separate cookie session: `auth: false` with
  `credentials: 'include'`, and a Student 401 never triggers the account refresh.
- Target business behaviour is in `../docs/requirements/`; the code is evidence of what exists, not of what is wanted.

---

## 2. Structure

```
src/
├── api/ auth/ components/ stores/   shared: know nothing of the business
├── features/
│   ├── robots maps narration pois quest-stream tour-vote tour-talk
│   │   digital-twin tour-routes tours registrations account        domains
│   └── administration landing representative staff student technical    areas
├── routes/<area>/                   one file per page: address, params, page composition
└── app/                             providers, router, navigation titles
```

Imports go one way only: **shared ← domains ← areas ← routes ← app.** `src/architecture.test.ts` enforces it, type
imports included, and says what to do when it fails. In short:

- **An area never imports another area.** When a second area needs something, move it into the domain that owns it.
- **A domain imports only the domains listed before it** in that test, so domains cannot form a cycle.
- A new folder under `features/` is registered in that test. A real exception is listed there with its reason.

Where a thing belongs:

- **By who owns the data**, not by who asked for it first or which menu shows it. A POI type belongs to `pois` even when
  only Technical Staff read it today.
- A **domain** holds what several areas use: API calls and types (`api/`), query hooks and keys (`hooks.ts`), wording and
  shared UI. An **area** holds its shell, menu, page frame and what only that role does.
- `routes/` holds no API client and nothing another area's page imports.
- `components/ui/` is for neutral UI with consumers in several features and no business words.
- `api/` holds the transport (`client.ts`, `signalr.ts`), the envelope (`contracts/shared.ts`) and error text. Endpoint
  calls live in the feature that owns the data. `contracts/{admin,staff,staff-realtime}.ts` are older shared
  types with live consumers: do not add to them.
- **Query keys are written once**, beside the hooks that read them (`mapKeys`, `robotKeys`, `poiKeys`, `tourKeys`,
  `technicalKeys`). A page or a realtime handler that refreshes a list uses the key, never a copied array.
- Tests sit beside the code they cover.

Split a file when it holds **different jobs** (API, wording and hooks of several business areas in one module), not
because it is long. A 3D scene or one long form may stay in one file.

---

## 3. Development rules

**Business and data**

- No business rule is reimplemented here. A computed value comes from the backend; form validation only helps the user.
  Counting the rows already on screen is presentation.
- No mock data: nothing invented is shown in place of a failed request, a missing battery level or an unknown pose. The
  simulated robots of `/staff/digital-twin` are opt-in and labelled.
- **No backend enum reaches a screen.** Status words and tones come from the owning feature (`features/staff/status.ts`,
  `features/pois/poi-labels.ts`, ...). Values sent to the API stay the English enum. Colour is never the only carrier.
- **Dates and times are printed through `components/ui/date-time.ts`**, always in campus time (Asia/Ho_Chi_Minh), whatever
  the machine's zone.
- No dead navigation: a menu entry opens a page that works on real data.
- An old report is not a current one: a stale Mini PC report prints no numbers, and stale telemetry says how old it is.

**Requests**

- Every request goes through `src/api/client.ts` and a feature's query or mutation hook; the few direct `fetch` calls
  (media signalling, uploads to Cloudinary) are listed in `src/architecture.test.ts`.
- A write that can be retried reuses its request ID for the same content, and gets a new one when the content changes.
- Handle loading, empty, error and disconnected states where the user can meet them. Never print a raw error, payload or
  stack trace; `api/error-text.ts` turns a refusal into a sentence.

**One pattern each**

- Success: close the dialog and call `notify()` once. Refusal: stay in the form, beside the field when it has one, with
  nothing typed lost. Failed load: the page's error panel with a retry. `useNotifiedMutation` does the first and refreshes.
- Risky or operational actions go through `ConfirmationDialog`, never `window.confirm`. Its dismiss button says "Quay lại"
  or "Đóng", never "Hủy": "Hủy Tour" is a real action.
- A dialog whose row can move between lists while saving holds the row in state, not a lookup by ID.
- `<select>` uses `inputClass`; a required one sets `title=""` (Chrome shows an English tooltip otherwise).
- Visible text uses no em or en dash; an empty value prints `-`.

**Look**

- Consoles (Staff, Technical, Admin) are Tailwind utilities on one component set in `components/ui/`: `ConsolePage`,
  `ConsolePrimitives`, `ConsoleTable`, `Notice`, `ToneBadge`, `EmptyState`, `Drawer`, `DateInput`, `ui-classes.ts`.
  Take colours, sizes and buttons from them; look there before writing a second copy, and do not give a console its own
  CSS file.
- Colour on a console means severity (`status-tone.ts`), so tiles and headings are not tinted by meaning.
- Motion is short, on opacity, transform or colour, and off under `prefers-reduced-motion`.
- Visitor-facing pages extend one design layer instead: `features/landing/landing.css` (`--lp-*` under `.lp`),
  `auth/auth.css`, `features/landing/lucian-ux.css` (MIT, keep each element's licence line). Representative and Student
  have their own tokens (`features/representative/design.md`, `features/student/design.md`).

**Code**

- Prefer the simplest code that meets the requirement. No interface, factory, wrapper, context, store or generic helper
  for a need that does not exist yet; share something once it has a second real consumer.
- `strict` TypeScript; no `any`, `@ts-ignore` or disabled lint rule to get past a check.
- Derive values during render; `useEffect` is for real external work (timers, sockets, browser APIs) and always cleans
  up. Do not silence a hook dependency warning, fix the lifecycle.
- Comments say why. Dead code is deleted, not commented out.
- Tests protect behaviour a user can see. Refactoring must not need new expectations.

---

## 4. Realtime

- `src/api/signalr.ts` only builds a connection; nothing connects on import. One owner starts and stops each hub, and a
  reconnect must not register handlers twice.
- `/hubs/operations` is owned by the Staff shell (`features/staff/operations/fleet-telemetry.ts`): `FleetUpdated` carries
  telemetry, `TourUpdated` carries nothing and means "read the Tours again".
- `/hubs/technical` is owned by the Technical shell (`features/technical/technical-poi-sync.ts`). Its events also only say
  which lists to read again; the file lists them with their keys.
- A hint can be lost, so screens also poll and re-read everything after a reconnect.
- Telemetry is not a Tour state and not proof that a command ran.
- The 3D Digital Twin converts poses through one ROS-map to Twin-world transform (`features/digital-twin/`), never
  formulas in components. It is a view, not a physics engine or a remote control.

---

## 5. Verification

```bash
web/scripts/verify
```

`npm ci`, `maps:check`, `typecheck`, `lint`, `test`, `build`, in that order; `.github/workflows/web-verify.yml` runs the
same script. `maps:check` compares the shipped map with `robot/robot_maps/`; no robot, SQL or credential is needed. Session
cookies between the deployed web and API sites are not covered: check them over real HTTPS. Checks that hold the rules above:

| Test | Holds |
|---|---|
| `src/architecture.test.ts` | import direction, no cycles, registered features, where `fetch` is allowed |
| `src/app/router/router.test.tsx` | guards, redirects |
| `src/app/nav-page-titles.test.ts` | menu names match page titles |
| `src/ui-spelling.test.ts`, `src/routes/staff/staff-status-wording.test.ts`, `src/components/ui/{notice-pattern,placeholder-wording}.test.ts`, `src/muted-text.test.ts` | wording, `Notice`, readable text |

The wording tests choose files by path. When you move files, check that their lists still cover them.

jsdom has no WebGL: do not assert on canvas output, look at `/staff/digital-twin` in a browser.

---

## 6. Definition of Done

**DONE (verified)** from the root `AGENTS.md`, plus: a UI change is not done until it has been rendered and looked at. If
you cannot render the page, say what changed and ask for a visual check.

---

## 7. Hard constraints

- No token, credential or secret in source or in a `VITE_*` variable: everything shipped to the browser is public.
- No operational control action (assign, reassign, cancel a mission or leg) without an explicit confirmation.
- A web cancel action is **not** an Emergency Stop. Never label it as one or rely on the browser for safety; fail-safe
  behaviour stays on the robot.
- No `node_modules/` or build output in Git.
