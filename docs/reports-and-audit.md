# Reports and audit integration

The staff pages `/portal/revenue` and `/portal/audit-log` use the BL-064 backend API. Revenue requires an authenticated staff session with `reports.read`; audit requires `audit.read`. `ADMIN` has these grants by default, and delegated grants work without a role-name restriction. Requests include the staff session cookie and disable HTTP caching. The backend remains responsible for authorization and calculations.

## Connection

The default public API address is `http://localhost:4000/api/v1`. For a same-origin connection, put these public/local settings in an untracked `.env.local` before starting or building the frontend:

```dotenv
NEXT_PUBLIC_API_BASE_URL=/api/v1
API_UPSTREAM_ORIGIN=http://127.0.0.1:4000
```

Next.js forwards `/api/v1/*` to Express. Run the frontend at `http://localhost:3000` and configure the backend's allowed staff origin to match it. The rewrite preserves session cookies and request query parameters. Set both variables before a production build; changing a bundled public address requires rebuilding. No database credentials belong in the frontend.

## Endpoints

| Page action | Method and API path |
| --- | --- |
| BM27 collections, refunds, totals, item ranking | `GET /api/v1/collection-refund-reports` |
| BM27 CSV | `GET /api/v1/collection-refund-reports/export` |
| Operational metrics | `GET /api/v1/reports/operational-metrics` |
| Audit summaries | `GET /api/v1/audit-logs` |
| Audit details and related references | `GET /api/v1/audit-logs/{id}` |
| Audit CSV | `GET /api/v1/audit-logs/export` |

Use the backend's `/api-docs.json` for the complete contract. There is no `/reports/revenue` endpoint or JSON export. The profit tab remains reserved for BL-065.

## Periods, filters, and results

- Date/time inputs use `Asia/Ho_Chi_Minh` (`+07:00`). The selected end minute is included. Collections and audit send the next minute as the exclusive end; metrics send the selected minute's last millisecond as the inclusive end. Reports and metrics accept at most 366 days. Validation checks the backend's supported timestamp bounds after converting the final minute.
- BM27 sends lowercase `groupBy=day|month|year`. Optional filters are `method=CASH|BANK_TRANSFER`, `source=ORDER_ITEMS|EVENT_SURCHARGE|ROOM_RENTAL`, `eventId`, `shiftId`, and `orderId`. “All” omits the corresponding filter. Query IDs and their echoed response filters are decimal strings; movement references are numeric IDs.
- Totals and item sales values remain exact decimal strings. Formatting passes those strings directly to `Intl.NumberFormat`, including two decimal places when the average payment requires them. The unique order count includes orders with partial collections, with full, partial, and unclassified counts shown separately.
- The reconciliation table uses the returned `items` and `pagination`, showing both collections and refunds with their original order references. It resets to page 1 when filters change and recovers when the number of pages shrinks. Item rankings support negative quantities and sales values for later returns.
- Financial evidence, item evidence, and operational evidence are displayed separately. `MISSING_DATA` results show verified available activity with warnings; `FILTERED_OUT` explains when item ranking does not apply and hides the ranking table. Missing preparation samples show an explicit no-samples message. Calculation notes explain cash flow, distinct orders, event occurrence dates, item returns, room opening windows and overlapping artist attribution.
- Audit filters include optional period boundaries, employee, action, entity type/ID, and newest/oldest ordering. Clear either date for one-sided history or both for all history. Invalid IDs, entity types and dates cannot replace applied results. Action choices and displayed actions are translated in Vietnamese and English. List rows contain summaries, not details. Opening a drawer fetches the entry separately and displays approved before/after fields, other approved details, and verified related order, transaction, and shift IDs. Audit IDs stay strings to preserve values beyond JavaScript's safe integer range.
- CSV requests use the selected filters without pagination or a `format` parameter. Downloads preserve an existing UTF-8 BOM or add it when absent so Vietnamese text opens correctly in Excel. They cover all matching rows, subject to backend limits. Successful exports record `REPORT_EXPORTED` on the backend and refresh audit queries. Financial transactions are unchanged.
- Refresh buttons update the current scope, and BM27 shows its backend generation time. Background refresh errors preserve cached report/audit data with a retry notice. HTTP 401/403 from reads, details, or exports hide private data and evict the relevant account's cache. CSV downloads recheck the session generation, account, permission and denial state after asynchronous file preparation. A response from an earlier login cannot download into or deny a newer session. Other errors preserve the backend's stable error codes for translated messages.

## Verification

`npm test` covers the API request/response contracts, monetary strings, reconciliation paging data, date boundaries, filtered CSV exports and their bytes, exact audit IDs, separate detail loading, and access-denial handling. Fixtures include older-order refunds, negative item returns, and incomplete evidence. These tests do not prove shared-database financial calculations or database audit persistence.

Run `npm run lint`, `npm run typecheck`, and `npm run build` for the repository checks. A backend and database are not required to build the frontend.

### Recorded smoke and end-to-end suite

Install the locked development dependencies with `npm ci`, then install the matching browser once with `npx playwright-core install chromium`. Run:

```sh
npm run test:e2e:reports
```

The suite builds the production frontend with a temporary API rewrite, starts an isolated HTTP fixture server, and drives Chromium through sign-in, BM27 filters/pagination, exact monetary values, evidence and empty states, metrics, CSV downloads, audit filters/details, access denial/recovery, delegated permissions, and a download finishing after sign-out. It also checks the login/report/audit HTML and their JavaScript/CSS assets, Vietnamese labels, dark mode, and a 390px viewport. It records the browser session and saves screenshots, downloaded CSVs, build/server logs and `results.json` under a timestamped `test-results/bl-064/` directory.

Set `BL064_ARTIFACT_DIR` to choose an artifact directory and `BL064_BROWSER_PATH` to use an existing Chromium/Chrome executable. Test artifacts are ignored by Git. The suite uses fixture responses over real HTTP; it does not access MySQL or verify financial calculations and audit persistence. The fixture build runs in a temporary project under `out/` and is removed when the suite finishes. The regular `npm start` continues to use the checkout's production build in `.next`.

Verified on 2026-12-10 on `feat/bl-064-reporting-integration`, with feature changes committed as `e1f0691`: lint, typecheck, all **281 unit tests**, and all **31 production smoke/browser checks** passed. Smoke checks loaded 27 JavaScript/CSS assets. The 1440×1000 WebM recording was opened and played in Chromium to verify it decodes. The regular production build was restored and passed after the fixture suite. The recording, screenshots, CSV downloads and machine-readable results were saved as local verification artifacts.

Integration verified on 2026-12-08 against backend `main` commit `b323712`: 212 frontend tests, 9 backend report/audit tests, lint, typecheck, and the production build passed. An additional 23 integration checks exercised the production frontend through the Next rewrite and the real Express application in headless Chrome, including downloads, pagination, filters, detail loading, permission denial/recovery, monetary precision, Vietnamese text, and a 390px viewport. Database transactions used in-memory substitutes; shared-database calculations and audit persistence were not verified. Remote commit freshness could not be confirmed because GitHub was unreachable.
