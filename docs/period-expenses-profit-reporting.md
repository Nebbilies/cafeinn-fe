# Period expenses and BM28 profit reporting

BL-065 adds `/portal/expenses` and enables the BM28 tab in `/portal/revenue`. The screens call the backend through the configured `/api/v1` base. They use feature-level TanStack Query hooks, validate DTOs with Zod, and provide Vietnamese and English resources.

## Access and cached data

| Permission | Operations |
|---|---|
| `expenses.manage` | List, view, create, correct, and cancel expense allocations. |
| `reports.read` | Browse saved report versions and evidence, and export CSV. |
| `reports.manage` | Preview source summaries, create report versions, and mark complete reports checked. |

Permissions apply independently of the role name. A report reader sees saved reports without preparation or checking controls. Management access failures hide preparation controls while retaining readable snapshots. Read failures remove the affected cached data and expose an explicit retry. Private queries are scoped by account; permission changes and logout evict expense/report caches. Pending mutations and downloads verify the current login generation before updating data or starting a browser download.

## Expense allocations

The list sends server pagination, inclusive recognition dates, category, cancellation status, and the supported recognition-date sort. Blank dates select unbounded history. Changing a filter resets the page; a page beyond the last result recovers to the last page. The backend does not support search or document-reference filtering here.

Creation submits `sourceCode`, category, a positive whole-VND amount, allocation end date, description, and optional monthly statement receipt date, document reference, and allocation basis. COGS and monthly statements require the allocation basis. Monthly statements require a month-end allocation date. The backend returns the recognition date, including moving a late monthly statement to the end of its receipt month. The frontend does not prorate amounts or calculate the authoritative recognition date.

Corrections load the current expense detail and submit its revision and a required reason. Established source codes are read-only. A stale revision requires reloading the current record before retrying. Cancellation posts `{ revision, reason }` to `/expenses/{id}/cancel`; canceled records remain available under the cancellation-status filter, and their source codes remain reserved.

| Method | Relative path |
|---|---|
| `GET`, `POST` | `/expenses` |
| `GET`, `PATCH` | `/expenses/{id}` |
| `POST` | `/expenses/{id}/cancel` |

## Saved reports and reconciliation

BM28 has its own inclusive Vietnam calendar dates; it does not reuse BM27 timestamp filters. History is paginated and filterable by saved period and provisional/checked status. Selecting a version loads saved lines, source evidence, preparer/reviewer information, and authoritative backend totals. Money remains whole-VND JSON numbers; the frontend formats the returned margin to two decimal places for display.

The statement distinguishes missing data, available amounts, and confirmed no activity. Missing lines remain null. A zero-revenue margin is undefined. Derived indicators and signed losses are displayed from the backend response. The financing-cost/income-tax scope note stays visible.

Creating a report reads expense and revenue summaries in parallel. A manager confirms each reconciled line and enters a note. Confirming an empty line explicitly confirms no activity; leaving a line unselected preserves missing data. Lines with source issues cannot be confirmed. The request sends each selected line's current SHA-256 digest and note in `expenseConfirmations` or `revenueConfirmations`. A changed digest clears that line's selection when the summaries refresh. A stale confirmation or changed review evidence directs the user to reconcile and create another version.

Checking is enabled only for a complete provisional version. A successful response supplies the checked snapshot; checked versions have no editing controls. Existing evidence remains visible after later source changes. Export downloads the selected version's CSV, adds/preserves a UTF-8 BOM, and suppresses the download if the login or read access changes during asynchronous processing. JSON export and report-line patching are outside this backend contract.

| Method | Relative path |
|---|---|
| `GET`, `POST` | `/profit-reports` |
| `GET` | `/profit-reports/expense-summary` |
| `GET` | `/profit-reports/revenue-summary` |
| `GET` | `/profit-reports/{id}` |
| `POST` | `/profit-reports/{id}/check` |
| `GET` | `/profit-reports/{id}/export` |

## Verification

Run `npm run lint`, `npm run typecheck`, and `npm test`. The focused contract/access tests are in `tests/expenses-profit.test.ts`. Run `npm run test:e2e:profit` for a production build, HTTP/asset smoke checks, and recorded Chromium workflows. `npm run test:e2e:reports` covers BM27/audit regression.

The recorded suites require the installed `playwright-core` and a compatible Chromium browser with Playwright's video encoder. `BL065_BROWSER_PATH` can select an existing Chromium executable. `BL065_ARTIFACT_DIR` overrides the default `test-results/bl-065` output directory. Every run creates a timestamped directory containing results JSON, build/server logs, screenshots, CSV output, and a WebM recording. The scripts start and stop their own loopback servers and browser.

The browser suites use an isolated HTTP fixture API, not MySQL. They verify the frontend's HTTP contracts, interactions, and downloads; actual backend revenue recognition, database constraints, concurrency, and audit persistence require separate backend integration tests. See [BL-065 verification](bl-065-verification.md) for recorded results and remaining checks.
