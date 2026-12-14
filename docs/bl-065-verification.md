# BL-065 verification

Verified on 2026-12-11 on branch `feat/bl-065-expenses-profit-reports` with Node.js 26.13.0 and the repository's installed dependencies.

| Check | Result |
|---|---|
| Frontend lint | Passed with no warnings. |
| Frontend typecheck | Passed. |
| Frontend unit/contract tests | 292 passed, 0 failed, including 11 BL-065 tests. |
| Production build | Passed in both recorded browser suites. |
| BL-065 smoke and browser suite | 31 checks passed, 0 uncaught browser exceptions. |
| Existing BM27/audit browser suite | 31 checks passed against the updated portal. |
| Backend lint, typecheck, production build | Passed; no backend source changes. |
| Backend offline unit/HTTP tests | 63 passed, 0 failed. |

## Recorded browser coverage

The BL-065 suite uses the real production Next.js application, Chromium, and an isolated HTTP fixture API through the production rewrite. It covers login, expense pagination/filters, a late monthly statement, duplicate source codes across categories and after cancellation, correction reasons/revisions, stale revision recovery, and cancellation.

BM28 coverage includes inclusive period and status filtering, server version pagination, saved evidence and scope, missing-data checking guards, confirmed zero/undefined margin, signed losses, selected-version CSV bytes and BOM, unconfirmed provisional creation, blocked source issues, stale digest rejection and refresh, full line reconciliation, checking after a source conflict, snapshot preservation, management/read access denial, delegated read-only permissions, and suppressing an export that finishes after logout. Screenshots cover English desktop and Vietnamese dark-mode narrow layouts, including the expense form. The existing BM27/audit suite also passes on the updated portal.

The run produces `results.json`, `build.log`, `server.log`, screenshots, a downloaded CSV, and a WebM recording. Run `npm run test:e2e:profit` to reproduce the verification; the default output is `test-results/bl-065/<timestamp>/`. The recorded verification run used `BL065_ARTIFACT_DIR` to retain its artifacts in the owner's workspace context folder, with a convenient copy named `BL-065-e2e.webm` and a results copy named `BL-065-smoke-results.json`. Artifacts are excluded from Git.

## Verification limits

Both recorded browser suites use fixture HTTP responses and write no database data. They do not establish actual MySQL constraints, source recognition calculations, migrations applied on the deployment target, or persistent audit writes. The backend expense/profit integration suites were not run because `EXPENSE_TEST_DATABASE_URL` and `PROFIT_TEST_DATABASE_URL` are not configured. Run those suites against authorized fresh isolated migrated schemas, including current/legacy profit fixtures, before declaring database acceptance complete. No shared database was migrated, seeded, or modified.
