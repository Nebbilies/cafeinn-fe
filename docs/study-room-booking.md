# Study room availability and booking (BL-055, BL-056)

Status: UI implemented with a fixture-backed API adapter on 2026-12-04. *Since 2026-12-19 availability (paged rooms with half-hour cells), staff bookings (backend names, a cancel reason) and the guest verification flow (challenge, management token) follow the backend, and `NEXT_PUBLIC_LIVE_ROOMS=true` sends them over HTTP; see [Cancellation, refunds and cashier shifts](refunds-and-shifts.md), V1–V10, B1–B14 and K1–K9. The live checks were not run (see its verification).* With the switch off, no HTTP calls are made for rooms or bookings; data lives in an in-memory store in the browser and resets on reload. Business values the backend must own are listed under [Backend gaps](#backend-gaps).

## Scope

| Backlog | Use cases | Implemented |
| --- | --- | --- |
| BL-055 · Room availability lookup | UC-030 | Day grid 07:00–23:00 in 30-minute cells, filtered by date and guest count, for guests and for sales staff. Guests see busy intervals only. |
| BL-056 · Study room booking | UC-031 and staff-assisted booking | Online booking after email OTP, guest lookup and cancellation by email OTP, staff-assisted booking without email, staff cancellation and no-show. |

Routes:

| Route | Who | Screens |
| --- | --- | --- |
| `/rooms?date&guests` | Guest (public) | KH07 schedule |
| `/rooms/[roomId]?date&start&end&guests` | Guest | KH08 room page, KH09 contact dialog, KH05 verification |
| `/bookings` | Guest | KH06 lookup and cancellation |
| `/portal/study-room-bookings` | Staff, `sales.manage` | BH08 schedule, BH09 assisted booking, BH10 held-booking actions |
| `/portal/study-room-bookings/list` | Staff, `sales.manage` | BH08Bookings list and detail |

Code lives in `src/features/room-bookings/`. Guest routes share the `src/app/(guest)` layout with `CustomerTopBar` (`src/shared/ui/customer-top-bar.tsx`). The static portal routes take precedence over `/portal/[section]`, and the portal navigation matches by prefix, so the list page keeps "Đặt phòng học" active.

Out of scope: check-in, extension, room transfer and checkout (BL-057, see [study-room-check-in-out.md](study-room-check-in-out.md)), payments, event bookings in the guest lookup (BL-052), the operating-policy screen (BL-040), real email delivery, and the backend.

## Business rules

Sources: backlog BL-055/BL-056 acceptance criteria, UC-031 sequence and activity diagrams, class diagram, ERD configuration keys, the backend Prisma schema (`StudyRoom`, `RoomBooking`, `RoomRental`) and owner decisions of 2026-12-04. Values marked *fixture* are temporary (see [Backend gaps](#backend-gaps)).

1. **Grid.** Bookable time is 07:00–23:00 in `Asia/Ho_Chi_Minh`, 32 cells of 30 minutes. The cell is a selection unit, not a billing unit. All date and time math uses Vietnam time regardless of the device time zone (no date library).
2. **Intervals are half-open** `[start, end)`; adjacent bookings do not overlap.
3. **Room conflicts.** A room cannot have two overlapping `HELD` bookings or an overlapping active rental. Cancelled and no-show bookings free their time.
4. **Guest conflicts.** One guest cannot hold overlapping bookings, even in different rooms. Same guest = same phone **or** same email (*fixture*); phones are compared without spaces and dots, emails case-insensitively.
5. **Bookable rooms** are `ACTIVE` rooms with capacity ≥ guest count. Rooms below the guest count are hidden; if none remain, the grid shows an empty state suggesting fewer guests. Maintenance rooms show an unavailable overlay for the whole day.
6. **Duration and horizon.** A selection is at least the room's `minimumDurationMinutes` (*fixture*: 60 for every room) and lies within opening hours on one date. Past time cannot be selected. Bookings are accepted from today through today + 6 (*fixture*). Guests cannot move the date outside this window; staff can browse any date but book only inside it.
7. **Online booking** requires name, phone and email (phone required, *fixture* decision following UC-031 and `room_bookings.phone NOT NULL`). Phone: 10 digits starting with 0 after removing spaces and dots. Name and email ≤ 100 characters.
8. **Email OTP.** 6 digits, valid 10 minutes, invalid after 5 wrong attempts. Verifying the code and creating the booking happen in one request ("Xác thực và tiếp tục"); nothing is held before verification. Resending replaces the previous code.
9. **Staff-assisted booking** requires name and phone; email is optional. No OTP.
10. **Atomic hold.** Creation re-checks room status, capacity, time, horizon and both conflict rules, then creates a `HELD` booking with a display code (`DP001`…). A failed confirmation email never undoes the booking.
11. **No prepayment.** Estimated price = hourly rate × selected hours.
12. **Guest lookup** requires email OTP and returns only bookings made with that email, plus a short-lived token (*fixture*: 15 minutes) used for cancellation.
13. **Cancellation.** Guests can cancel a `HELD` booking until 6 hours before its start (*fixture*). Staff can cancel any `HELD` booking and can mark it no-show once its start has passed. The UI renders the backend's `allowedActions` and never computes eligibility itself.
14. **Hold expiry.** An unchecked `HELD` booking becomes `NO_SHOW` 45 minutes after its start (*fixture*). The fixture applies this lazily on every read.
15. **Privacy.** Guest availability contains busy intervals only; codes, names and phones appear only in staff views.

Status labels: `HELD` Đã đặt / Booked (guest grid: "Bận"), `CHECKED_IN` Đã nhận phòng / Checked in, `CANCELLED` Đã hủy / Cancelled, `NO_SHOW` Không đến / No-show. Staff grid rental blocks: "Đang dùng" (rental in use) and "Chờ sẵn sàng" (checked out, room not yet ready).

## Design references

Figma file: https://www.figma.com/design/uFGpsRjt8VmGoUInMn4XNA. Node IDs and texts were read from a local `.fig` export because the Figma MCP refuses the file (view-only seat).

| Screen | Node | Implemented as |
| --- | --- | --- |
| Customer top bar | instance `9038:1884` | `CustomerTopBar`: Thực đơn, Sự kiện, logo mark, Đặt phòng (active), Liên hệ |
| KH07 · Lịch đặt phòng | `8686:4000`, grid `9106:1163` | `GuestRoomsPage`, `RoomGrid` (guest variant, 44px cells), `RoomDateControls`, `SelectionSummary` |
| KH08 · Phòng Mộc | `8686:4153` | `GuestRoomBookingPage` with `BookingSlotSummary` |
| KH09 · Dialog · Đặt phòng học | `8686:4221` | `BookingContactForm` (online) in a 440px modal |
| KH05 · Dialog · Xác thực email (room and lookup states) | `8686:3216`, `8871:317196` | `VerificationDialog` |
| KH06 · Tra cứu lượt đặt, State/KH06Room, State/KH06RoomCancelled | `8686:3461`, `8686:4549`, `8879:26625` | `GuestLookupPage`, `BookingCard` |
| KH06RoomCancel · Dialog | `8686:4570` | `CancelBookingDialog` |
| BH08 · Lịch phòng | `8685:2488` | `RoomSchedulePage`, `RoomGrid` (staff variant, 24px cells), `ContactsPanel` |
| BH09 · Dialog · Đặt phòng hộ | `8685:2610` | `AssistedBookingDialog` |
| BH10 · Chi tiết lượt thuê (held state) | `8685:2919` | `BookingActionsDialog` |
| Room · Confirm cancel | `9078:1063` | `CancelBookingDialog` |
| BH08Bookings · Danh sách lượt đặt, detail | `8758:12686`, `8763:256478`, `8763:242695`, sample data `8900:979` | `RoomBookingsListPage`, `BookingDetailDialog` |

New icons in `public/icons/` (`calendar`, `menu-book`, `room`, `phone`, `minus`) were rebuilt from the `.fig` vector geometry and checked visually, like the BL-054 icons.

## Behavior

Guest:

1. **KH07.** Date (default today) and guest count (default 1) live in the URL. Changing either clears the selection. The guest taps a start cell, then an end cell in the same room; a range with a busy, maintenance or past cell, or shorter than the minimum, is rejected with an inline message. A third tap or a tap in another room starts over. Arrow keys, Home and End move focus between cells (roving tabindex); Enter or Space selects. The summary card shows "P02 · Phòng Lá · 08:00–10:00", duration and estimate, with "Bỏ chọn" and "Tiếp tục".
2. **KH08.** The slot from the URL is re-validated against current availability (format, horizon, past, busy or maintenance, minimum duration, capacity). An invalid slot shows the reason and "Quay lại lịch".
3. **KH09 → KH05.** Validation runs on submit and per field afterwards. "Xác thực và đặt phòng" sends the code; the dialog shows the masked email. A wrong code shows the remaining attempts; expired or exhausted codes ask for "Gửi lại mã". "Quay lại" returns to the filled form.
4. **Result.** Success shows the toast "Đã đặt phòng · DPxxx" and the booking card; if the confirmation email failed, a warning asks the guest to note the code. A lost slot (`SLOT_CONFLICT`, `GUEST_OVERLAP`, `ROOM_UNAVAILABLE`, `CAPACITY_EXCEEDED`, `INVALID_TIME_RANGE`, `BELOW_MINIMUM_DURATION`) returns to KH07 for the same date with the reason (`?error=CODE`), refreshed availability, and the contact details kept in memory (not in storage) for the next attempt.
5. **KH06.** Email → code → booking cards, newest first. "Hủy đặt phòng" appears only when allowed; a held booking past the deadline says to contact the cafe. After cancelling, the card shows "Đã hủy". An expired lookup token returns to the email step.

Staff:

1. **BH08.** Same date and guest controls (any date). Held bookings show their code and open BH10; rentals show "Đang dùng" or "Chờ sẵn sàng". "Liên hệ người đặt" lists code · room, time, name and a `tel:` link for the day's held bookings. "Đặt phòng hộ" is enabled only for a valid selection inside the horizon; a selection that became busy after a refresh is flagged.
2. **BH09.** Summary, name, optional email, phone and guest count (1…room capacity). Success closes the dialog, clears the selection and shows "Đã đặt phòng · DPxxx". A lost slot closes the dialog and shows the reason under the grid.
3. **BH10.** Room, date, time, code, booker, status, rate and estimated room charge. "Hủy đặt phòng" (with confirmation) and "Đánh dấu không đến" follow `allowedActions`.
4. **BH08Bookings.** Server-side search (code, room, name, phone digits; diacritics ignored), status and room filters, sort (start time, code), page sizes 10/25/50 and the empty state "Không tìm thấy lượt đặt phù hợp.". "Chi tiết" opens BH10 for held bookings and the read-only detail dialog for the others.

All UI text exists in Vietnamese and English.

## Data and API

Components use hooks only; hooks use TanStack Query options and the API functions; the API functions parse every response with zod schemas (`schemas/room-booking.schema.ts`). Replacing the fixture body of each function in `api/public-room-bookings.api.ts` and `api/staff-room-bookings.api.ts` with an HTTP call is the only change needed once the backend exists.

Proposed endpoints:

| Method and path | Access | Purpose |
| --- | --- | --- |
| `GET /public/room-availability?date&guestCount` | Public | KH07/KH08: rooms with `busy` intervals only |
| `POST /public/email-verifications` `{ email, purpose: 'ROOM_BOOKING' \| 'BOOKING_LOOKUP' }` | Public, rate-limited | Send OTP; `{ maskedEmail, expiresAt }` |
| `POST /public/room-bookings` `{ roomId, start, end, guestCount, contactName, phone, email, verificationCode }` | Public | Verify and create atomically; `{ booking, confirmationEmailSent }` |
| `POST /public/booking-lookups` `{ email, verificationCode }` | Public | `{ token, expiresAt, bookings }` |
| `POST /public/room-bookings/:id/cancel` | Lookup token | Guest cancellation |
| `GET /room-schedule?date&guestCount` | `sales.manage` | BH08 rooms with blocks, and contacts |
| `GET /room-bookings?page&pageSize&search&status&roomId&sort` | `sales.manage` | List, `{ items, pagination }` |
| `GET /room-bookings/:id` | `sales.manage` | Detail |
| `POST /room-bookings` | `sales.manage` | Staff-assisted booking |
| `POST /room-bookings/:id/cancel`, `POST /room-bookings/:id/no-show` | `sales.manage` | Staff actions |

Day responses carry `date`, `opensAt`, `closesAt`, `slotMinutes` and `bookingWindow { firstDate, lastDate }`. Bookings carry `id`, `code`, `room`, contact fields, `channel`, `guestCount`, `expectedCheckinAt`, `expectedCheckoutAt`, `status`, `estimatedAmount`, `hourlyRate` and `allowedActions` (`CANCEL`, `MARK_NO_SHOW`). Instants are ISO strings; dates are `YYYY-MM-DD` in Vietnam time.

Error codes mapped to messages: `ROOM_UNAVAILABLE`, `SLOT_CONFLICT`, `GUEST_OVERLAP`, `CAPACITY_EXCEEDED`, `INVALID_TIME_RANGE`, `BELOW_MINIMUM_DURATION`, `OTP_INVALID` (with `remainingAttempts`), `OTP_EXPIRED`, `OTP_ATTEMPTS_EXCEEDED`, `EMAIL_SEND_FAILED`, `BOOKING_NOT_CANCELLABLE`, `BOOKING_NOT_FOUND`, `LOOKUP_EXPIRED`, `VALIDATION_ERROR`; anything else shows a generic message. Mutations never retry. Successful mutations, and errors that mean the slot is gone, refresh availability, the schedule and the list.

Fixture adapter (`api/room-booking-store.ts`, `fixtures/room-bookings.fixture.ts`):

- All temporary business values are in one object, `roomBookingFixturePolicy`.
- Rooms come from the BL-054 fixture plus `minimumDurationMinutes`. Bookings and rentals are generated relative to today, following the BH08Bookings sample (`DP001` Nguyễn Minh Anh, P01, 14:00–16:00, …).
- The OTP is always `123456`. Addresses containing `fail-email` simulate a failed confirmation email (the OTP send itself succeeds).
- Requests have a 250 ms artificial delay and honor abort signals. Guest and staff pages share the store within one tab.
- The store takes an injected clock, so tests never read the real time.

## Decisions and deviations

- BH08's page title follows Figma ("Lịch phòng học"); the planning notes said "Lịch phòng".
- KH09's phone label has an asterisk; the design shows the field without one. The phone requirement conflicts with that design.
- BH10 adds a "Người đặt" row (name · phone), and the list detail dialog adds guest count and channel so staff can call the guest. BL-057 adds "Nhận phòng" and "Tiền món" and compacts BH10: the room line is the content title, disabled reasons sit in one caption line above the buttons, and with all three actions the buttons take two rows (decision D16 in [study-room-check-in-out.md](study-room-check-in-out.md)).
- Detail rows (`.detailRow`, shared by BH10 and the list detail dialog) use `padding-block: var(--mantine-spacing-xs)` instead of `min-height: 3rem` since BL-057, about 41px per row.
- The guest count in KH09/BH09 is an editable number field (1…room capacity) starting from the grid filter; the design shows it as text.
- "Đặt phòng hộ" on the list page links to the schedule, because a booking needs a slot selected on the grid.
- The room filter on the list uses the rooms returned by the schedule request until a room list endpoint is agreed.
- Staff grid cells stretch to fill wide screens (minimum 24px); block positions are percentages of the day so they stay aligned.
- The date field is the native date input, so its display format follows the browser locale.
- Guest pages have no language or color-scheme switcher (none in the design); they follow the locale cookie and the stored color scheme.
- The existing `public/brand/cafeinn-mark.svg` has an opaque light background, so in Dark mode the top-bar mark shows as a light tile (rounded). A transparent export of the mark would fix this.
- Menu, events and contact items in the customer top bar are inactive placeholders ("Sắp ra mắt").

## Backend gaps

The frontend runs on the temporary values below. Each needs confirmation or a replacement from the backend team.

| # | Topic | Temporary frontend value | Needed from the backend |
| --- | --- | --- | --- |
| 1 | Guest cancellation deadline (AD08 "Hạn hủy trước giờ bắt đầu") | Online cancellation until 6 hours before start; staff can cancel any `HELD` booking | Confirm the value and its configuration key; return eligibility per booking in `allowedActions`. |
| 2 | Hold expiry | Unchecked `HELD` becomes `NO_SHOW` 45 minutes after start | Confirm the grace period, its key, that a scheduled job sets `NO_SHOW` (the enum has no expired value), and whether the rest of the interval is freed. |
| 3 | Booking horizon | Today through today + 6 | Confirm the value and key, reject dates outside it on create, and return `bookingWindow` in day responses (a frontend proposal). Say whether a dedicated error code is wanted; the fixture reports `INVALID_TIME_RANGE`. |
| 4 | Same-guest overlap (UC-031) | Same phone **or** same email | Confirm the rule and the `GUEST_OVERLAP` code. |
| 5 | Phone for online booking | Required; 10 digits starting with 0 | Confirm requirement and format; tell the designer (KH09 has no asterisk). |
| 6 | Minimum duration | 60 minutes for every room | `study_rooms.minimum_duration_minutes` exists but the room API and the BL-054 form do not expose it. |
| 7 | Booking code | `DP` + zero-padded id (`DP001`) | No code column exists; confirm the format or return `code`. |
| 8 | OTP | 6 digits, 10 minutes, 5 wrong attempts, resend replaces the code | Confirm values and keys, resend rate limit and its error code, and that `OTP_INVALID` returns `remainingAttempts`. |
| 9 | Lookup token | 15 minutes, used only for cancellation | Confirm lifetime and transport (header or body); `LOOKUP_EXPIRED` when expired. Lookup returns bookings made with that email only, so staff bookings without email are not found. |
| 10 | Atomic create | Verify code + re-check + hold in one transaction | Confirm; a failed confirmation email must not undo the booking (`confirmationEmailSent: false`). |
| 11 | `hourlyRate` on bookings | Returned with each booking for BH10 | Not in the original DTO proposal; confirm or provide another source. |
| 12 | Rental blocks in the staff schedule | `IN_USE` and `AWAITING_READY` blocks from rental data | Agree on how BL-057 rental data is returned with bookings. Continued as G15 in [study-room-check-in-out.md](study-room-check-in-out.md#backend-gaps). |
| 13 | Checked-out state | No value; the design sample shows "Đã trả phòng" | `RoomBookingStatus` has no checked-out value. Derive it from the rental's `checkedOutAt` or add a status. Continued as G3 in [study-room-check-in-out.md](study-room-check-in-out.md#backend-gaps). |
| 14 | Room list for staff filters | Taken from the schedule response | Provide a room list endpoint or confirm reuse. |
| 15 | Idempotency | Mutations do not retry | Add idempotency keys if the client should retry create, cancel or no-show after network errors. |
| 16 | Privacy | Guest availability has busy intervals only | Confirm the public endpoint never returns codes, names, phones or emails. |

## Verification

- `npm run lint`, `npm run typecheck`, `npm test` (70 tests, including `tests/room-schedule.test.ts`, `tests/room-booking-schema.test.ts`, `tests/room-booking-store.test.ts`, `tests/room-booking-api.test.ts`) and `npm run build` pass. The scheduling tests run with `TZ=America/Los_Angeles` to catch local-time mistakes.
- Browser checks (headless Edge, dev server, a temporary local mock of `GET /auth/session` for the portal):
  - Guest at 390×844: KH07 selection by tap and keyboard; KH08; KH09 validation; KH05 wrong code with remaining attempts, exhausted code, resend; success toast and card; email-failure warning; `GUEST_OVERLAP` conflict back to KH07 with contact kept; KH06 lookup, cancel and cancelled state.
  - Staff at 1280×800: BH08 grid and contacts; assisted booking without email; BH10 cancel with confirmation; mark no-show; list status filter, search empty state and detail dialog.
  - Vietnamese and English, Light and Dark, and BL-054 `/portal/study-rooms` still renders after the shared moves.
  - No console errors other than the pre-existing missing `favicon.ico`.
- Not checked: OTP expiry after 10 minutes and lookup token expiry in the browser (covered by store tests), list sort and pagination in the browser (covered by list tests), and the staff screens on phone widths.
