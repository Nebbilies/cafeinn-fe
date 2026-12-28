# CafeInn Frontend

Next.js App Router foundation with strict TypeScript, Mantine, TanStack Query, and i18next. The startup page checks service connectivity and locale switching; it is not a finished business screen.

## Staff portal

Open `/login` to sign in or `/forgot-password` to reset a password. Staff with `users.manage` can administer employees at `/portal/employees`.

The revenue report requires `reports.read`, and the audit log requires `audit.read`, matching backend authorization. `ADMIN` receives these permissions by default; delegated read permissions also grant access.

The reporting branch uses the implemented collection/refund, operational metrics, and audit APIs. See [Reports and audit integration](docs/reports-and-audit.md) for the endpoints, filter semantics, CSV downloads, and verification scope.

Staff with `expenses.manage` can maintain expense allocations at `/portal/expenses`. The BM28 tab in `/portal/revenue` shows saved profit reports, and `reports.manage` grants preparation and checking controls. See [Period expenses and profit reporting](docs/period-expenses-profit-reporting.md) for the BL-065 contract and verification.

Use the API URL from `.env.example` for local development. For a same-origin demo, set `NEXT_PUBLIC_API_BASE_URL=/api/v1` and `API_UPSTREAM_ORIGIN` to the Express origin before building. The rewrite accepts HTTP on loopback and requires HTTPS for remote origins. Set backend `CORS_ORIGIN` to the portal origin.

## Requirements

- Node.js **26.13.0 LTS** (supported range: `^26.13.0`).
- npm **11.20.0** or a compatible newer npm 11 release.

Check the runtime in the terminal running this project. `.node-version` records the target but does not automatically override every version manager's selection.

## Install and run

```sh
npm ci
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). A compatible CafeInn backend is expected at `http://localhost:4000/api/v1` by default. The page remains usable when the backend is unavailable and offers retry.

The event schedule workspace requires CafeInn backend revision `654d705` (or a descendant retaining its contract). Draft saves include the required `ownerAccountId` in JSON or multipart `fields`; the backend checks it against the authenticated account before uploading a cover and again in the save transaction. Older schedule schemas that reject this field are incompatible.

Schedule, invitation, and delivery writes recheck the session before submitting a confirmation. Draft invitations, release, disruption, and notification retry still need a backend account precondition, checked in the same transaction as the operation, to bind the confirming account atomically. A cookie switch between session verification and the write remains possible; the frontend does not send unsupported account fields to those endpoints.

### Artist invitation links

Set the backend's `PUBLIC_APP_ORIGIN` to the public frontend origin to send email links that open the CafeInn response page. For local development, use `http://localhost:3000`. Restart the backend after changing the origin and use a newly delivered email so both links use that origin.

The frontend serves `/invitation-response/:invitationId/accept` and `/invitation-response/:invitationId/decline`. It calls the backend over `API_UPSTREAM_ORIGIN` when configured, or the origin of an absolute `NEXT_PUBLIC_API_BASE_URL` otherwise. A relative API base requires `API_UPSTREAM_ORIGIN`. Opening a link previews the response, and submitting the form records the choice. Once recorded, both links display the same stored choice.

For the shipped `deploy/compose.yml`, set `API_UPSTREAM_ORIGIN` in the Compose interpolation environment (for example, the deployment `.env` file) to the backend HTTPS origin reachable from the frontend container, such as `https://api.example.com`. Use the Express origin without `/api/v1` and do not point it at the frontend. Compose passes this value to the standalone server at runtime. HTTP is only accepted for a backend on loopback in the same network namespace.

Production:

```sh
npm run build
npm start
```

The build does not require a running backend or database. Health fetching happens through a client-side feature hook.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Run the Next.js development server. |
| `npm start` | Serve the production build. |
| `npm run build` | Build the production application. |
| `npm run typecheck` | Generate Next route types, then check TypeScript. |
| `npm run lint` | Run the Next.js and TypeScript ESLint configuration. |
| `npm test` | Test the framework-independent HTTP transport using native Node TypeScript support. |
| `npm run test:e2e:reports` | Build and smoke-test the production BL-064 screens, exercise browser workflows against an isolated HTTP fixture API, and record a video. |
| `npm run test:e2e:profit` | Build and smoke-test period expenses and BM28 workflows against an isolated HTTP fixture API, and record a video. |

ESLint is pinned to a release supported by the Next lint plugins. The lockfile records the exact dependency graph; use `npm ci` to reproduce it.

## Environment

No real environment file is created automatically. Copy `.env.example` to `.env.local` only when local overrides are needed.

| Variable | Default |
| --- | --- |
| `NEXT_PUBLIC_API_BASE_URL` | `http://localhost:4000/api/v1` |

Public Next.js environment variables are included in the browser bundle. Never place database URLs, passwords, or backend secrets here. Set the public API address before a production build and rebuild when changing it. Configure the backend's allowed CORS origin to match the frontend origin.

## Locale behavior

- Vietnamese (`vi`) is the default; English (`en`) is also available.
- The `cafeinn-locale` cookie remembers the choice for one year.
- Server HTML language and the initial i18next resources use the same validated locale.
- Unknown locale values fall back to Vietnamese.
- URLs currently have no locale prefix.
- Add matching keys to both translation resources when adding user-facing text. Vietnamese translation resources are application data; repository documentation is written in English.

## Visual foundations

The shared Mantine theme uses the CafeInn Figma Light/Dark foundations, a vendored Be Vietnam Pro font (400/500/600), and the approved logo exports. Fonts are served locally through Next.js; no external font service is required at build or runtime. Light is the default; Mantine remembers an explicit scheme selection independently of the locale cookie.

Run `npm run dev` and open [the foundations gallery](http://localhost:3000/dev/foundations) to review colors, typography, components and keyboard states. Its fixtures need no backend. `/dev/foundations` returns 404 when served from a production build (`npm run build` followed by `npm start`).

Read [docs/foundations.md](docs/foundations.md) for source nodes, values, asset provenance/licenses, supported semantic colors, and Mantine fallback coverage. Verify changes with the existing lint, typecheck, test and build scripts, plus browser checks in both schemes and locales.

## Internal portal

Open `/portal` for the internal layout preview. Its 15 destinations share a persistent header and sidebar; the menu collapses on desktop and opens in a drawer below 48em. Business pages currently contain placeholders, except `/portal/study-rooms`, which shows the study room management UI over local fixture data (see [docs/study-room-management.md](docs/study-room-management.md)), and `/portal/study-room-bookings`, the room schedule and booking list over a fixture-backed API adapter (see [docs/study-room-booking.md](docs/study-room-booking.md)), with check-in, extension, room transfer and checkout (see [docs/study-room-check-in-out.md](docs/study-room-check-in-out.md)). The account name `Minh` is fixture data, and all destinations are shown without authentication or permission filtering. Public guest pages for room booking live at `/rooms` and `/bookings` (same document).

See [docs/portal-design.md](docs/portal-design.md) for routes, Figma references, asset provenance, and verification results.

## Structure

- `src/app/`: route/layout composition.
- `src/features/system-status/`: API function, TanStack Query hook, and startup status panel.
- `src/shared/api/`: framework-independent fetch transport and normalized HTTP errors.
- `src/shared/config/`: public configuration and Mantine theme.
- `src/shared/i18n/`: locale configuration and vi/en resources.
- `src/shared/providers/`: Mantine, Query, and translation providers.
- `src/shared/ui/`: locale selector.

Client fetching belongs in feature hooks; API functions remain independent of React. Server Components use server functions or prefetching when actually needed. Read [AGENTS.md](AGENTS.md) and the linked [.agents/ guides](.agents/architecture-and-naming.md) before feature work.

## Connectivity and checks

The status panel calls `GET /api/v1/health` and expects:

```json
{ "status": "ok", "service": "cafeinn-be" }
```

It retries a failed query once and checks again every 15 seconds while active. A connected status confirms the API response only, not database readiness.

Transport tests cover JSON success, empty 204 responses, unsuccessful response normalization, and cancellation. They do not test TanStack internals or database access. Check locale persistence, hydration, keyboard access, narrow/desktop layouts, and backend failure/recovery in a browser after changes affecting those behaviors.
