# CafeInn Frontend

CafeInn is the web app for an acoustic café with food and beverage service, live events, and study rooms. Guests can browse the menu and events and manage bookings. Staff use the portal for day-to-day operations, including sales, room rentals, and reporting.

Built with Next.js App Router, React, TypeScript, Mantine, TanStack Query, i18next, and Zod. Vietnamese and light mode are the defaults. [Backend and API setup](https://github.com/Nebbilies/cafeinn-be)

![CafeInn guest home page in Vietnamese](docs/images/guest-home.jpg)

## Run locally

Use Node.js `26.13.0` (`^26.13.0`) and npm `11.20.0` or a compatible newer npm 11 release. For staff sign-in and live workflows, start the backend and prepare its demo database first. [Backend quick start](https://github.com/Nebbilies/cafeinn-be#run-locally)

```sh
npm ci
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The browser calls `http://localhost:4000/api/v1` by default. Keep the hostname consistent and set the backend's `CORS_ORIGIN` to the frontend origin, such as `http://localhost:3000`.

Use `/login` to sign in with a staff account from the connected backend. On a freshly seeded demo, `admin.sales` uses the password selected in the backend's `DEMO_SEED_PASSWORD`.

| Route | What to try |
| --- | --- |
| `/`, `/menu`, `/events` | Guest home, menu, and events. |
| `/rooms`, `/bookings`, `/booking-lookup` | Study-room browsing, booking, and lookup. |
| `/portal/sales`, `/portal/preparation`, `/portal/shifts` | Staff sales, preparation queue, and shifts. |
| `/portal/study-room-bookings`, `/portal/revenue` | Room bookings and reporting in the staff portal. |

## Environment

Set `NEXT_PUBLIC_API_BASE_URL` in `.env.local` when the backend runs at a different address. For a same-origin deployment through Next.js, set `NEXT_PUBLIC_API_BASE_URL=/api/v1` and `API_UPSTREAM_ORIGIN` to the backend origin. Use loopback HTTP for local development and HTTPS for remote origins. Set public variables before running `npm run build`.

The live flags in [.env.example](.env.example) switch specific workflows from fixtures to the API. The default configuration leaves them off.

| Workflow | Configuration |
| --- | --- |
| Study rooms and rentals | `NEXT_PUBLIC_LIVE_ROOMS=true` |
| POS, preparation, and shift management | Enable `NEXT_PUBLIC_LIVE_ORDERS` and `NEXT_PUBLIC_LIVE_PREPARATION` together. Enable `NEXT_PUBLIC_LIVE_SHIFTS` for the shift-management screen. |
| Receipts and refunds | Set `NEXT_PUBLIC_LIVE_RECEIPTS=true` and `NEXT_PUBLIC_LIVE_REFUNDS=true` for the workflows you want to demo. Configure print or email delivery separately. |

Keep database credentials and backend secrets in the backend configuration. See the live workflow and delivery requirements in [Payments and receipts](docs/payment-and-receipts.md) and [Refunds and shifts](docs/refunds-and-shifts.md).

## Artist invitation links

Set the backend's `PUBLIC_APP_ORIGIN` to the public frontend origin, such as `http://localhost:3000` for local development. Restart the backend after changing this setting and send a new invitation so the email uses the updated origin.

Artists open `/invitation-response/:invitationId/accept` or `/invitation-response/:invitationId/decline` to preview their response. Submitting the form records the choice. Both links then show the stored choice.

The frontend server uses `API_UPSTREAM_ORIGIN` when set. Otherwise, it uses the origin of an absolute `NEXT_PUBLIC_API_BASE_URL`. A relative API base requires `API_UPSTREAM_ORIGIN`.

For the shipped Compose deployment, set `API_UPSTREAM_ORIGIN` in the deployment environment to the backend HTTPS origin reachable from the frontend container, such as `https://api.example.com`, with no `/api/v1` suffix. Compose passes it to the frontend server at runtime. HTTP works only for a loopback backend in the same network namespace. [Compose configuration](deploy/compose.yml)

## Checks and production build

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm start
```

`npm start` serves the production build. For browser checks of the reporting screens, use `npm run test:e2e:reports` or `npm run test:e2e:profit`. Both use a local fixture API. [Reporting verification](docs/bl-065-verification.md)

## Project layout

- `src/app/` contains Next.js routes and layouts.
- `src/features/` contains feature UI, queries, and API adapters.
- `src/shared/` contains shared UI, HTTP transport, configuration, and Vietnamese and English translations.
- `public/` contains static assets. `docs/` contains design and integration notes.

See the [visual foundations](docs/foundations.md), [portal design](docs/portal-design.md), and [repository guidelines](AGENTS.md).
