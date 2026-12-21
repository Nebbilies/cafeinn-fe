# PR #30 POS and preparation treatment

The table board now separates table occupancy from open orders. The POS keeps order identity and payment status together. Preparation acts on the quantities the employee saw.

Reviewed the table board, POS cart, room picker and preparation queue in the running Next.js app, with the existing CafeInn theme and live API.

## Scores

| Dimension | Before | After | Evidence |
| --- | --- | --- | --- |
| Task path | 1 | 3 | Table entry and bulk preparation work. Large orders still require individual preparation until at most 100 lines remain. |
| Truth | 2 | 4 | The board distinguishes occupancy from an open order. Bulk preparation leaves later rounds pending. |
| Native fit | 3 | 3 | Mantine controls, native keyboard operation for the quantity menu and visible category focus. |
| States and input | 2 | 3 | Verified the closed-shift state, an ambiguous order response and explicit bulk limits. |
| Access | 2 | 3 | Labeled controls, text alongside badge colors and narrow layouts. Full assistive technology and browser zoom testing remain open. |
| Specificity | 3 | 3 | The UI is organized around tables, room rentals, takeaway and preparation quantities. |

Total 13/24 before and 19/24 after. Performance was not profiled.

## Before and after

The earlier screenshots are in the neighboring `fe-pr30-review/live-smoke` directory. The updated screenshots are in `fe-pr30-review/after`.

- Table board shows semantic occupancy badges, a search icon, a route into POS for an occupied table with no open order and enough desktop viewport height for the 10-row default.
- The POS places the order code next to the payment badge and the view button next to the unit count. The room picker shows room, booking and order on separate lines. Menu search and the view button use existing icons.
- Preparation keeps the status badges and omits the footer hint when bulk preparation is available. The button sends a snapshot of the pending quantities in the displayed order and reports the 100-line limit when needed.
- The fresh reviewer found that the footer clipped the last table row and that an occupied table could read as an open order. The final desktop screenshot verifies all ten rows and the explicit “Chưa có đơn mở” label. Repeated items still rely on the existing line quantities and notes to distinguish them. There is no new batch label.
- Existing controls and visual identity stay recognizable. Status colors always have text. Card borders and tinted regions are comparable to before. Wiring check preserved all 153 handlers. The detector flagged two Mantine menu items. They render as buttons. The live quantity option was exercised with Enter.

## Verification

- 635 checks in the repository test command. Lint, typecheck and production Webpack build passed. Turbopack could not resolve the worktree's linked dependency folder.
- Live Chrome smoke with BE main and seeded temporary MySQL. Covered table entry and add-on, room entry, takeaway and add-on, HTTP 504 and dropped transport after commit, partial and bulk preparation, a concurrent later round, a 101-line order and the closed-shift gate.
- No document-wide overflow at 320, 375, 640, 768, 1280 and 1920 CSS pixels in light and dark at native viewport sizes. The 640 px run exercises the viewport width available at 200% on a 1280 px window. Browser-native zoom and a full screen-reader pass were not run. Payment and cancellations are outside the live order-entry scope.

## Rewritten

See `src/shared/i18n/locales/{vi,en}/common.json` and `src/shared/i18n/locales/{vi,en}/tables.json` for the exact translations.

- Room identity moved from a separator string to “Room name (code)”. Room option booking, walk-in contact and order get independent lines.
- The order summary separator string became distinct code, payment status, unit count and view controls.
- Table context now says “Start or resume an order by table” in live mode. “No open order” labels occupied tables when applicable.
- Success toast uses “Sent N items to order CODE”. Category and search counts use parentheses. Cart and item-options titles use natural phrases.
- Takeaway help reads “Pay at the counter.” The generic preparation footer hint was replaced with the 100-line message only when it applies.
