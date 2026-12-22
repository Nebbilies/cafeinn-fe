# Study room management (BL-054)

Status: UI implemented with local fixture data on 2026-11-23. *Since 2026-12-19 the screen calls the backend behind `NEXT_PUBLIC_LIVE_ROOMS` (default off, fixture): server pagination and search, a room code and minimum duration, delete reasons and the enter-maintenance flow with a resolution for each held booking. See [Cancellation, refunds and cashier shifts](refunds-and-shifts.md), L1–L9. With the switch off, no API calls are made and changes reset on reload. The live checks were not run (see its verification).*

## Scope

- Route `/portal/study-rooms` (Admin): "Phòng học và bảng giá", covering UC-028 (rooms, rates) and the UI side of UC-029 (maintenance notice).
- Feature code lives in `src/features/study-rooms/`. The static route takes precedence over `/portal/[section]` for this destination only.
- Out of scope: API integration, permission checks, affected-booking handling and email for UC-029, and a control for putting a room into maintenance (the design does not define one yet).

## Design references

Figma file: https://www.figma.com/design/uFGpsRjt8VmGoUInMn4XNA (page "Cafe · Prototype · Quản trị").

| Screen | Node | Implemented as |
| --- | --- | --- |
| AD04 · Phòng học và bảng giá | `8691:7290` | List with sort menu, filter popover, search, table, pagination |
| AD04 · Dialog · Thêm phòng | `8691:7550` | `StudyRoomFormModal` (create) |
| AD04Edit · Dialog · Sửa phòng học | `8691:7419` | `StudyRoomFormModal` (edit) |
| AD04Maintenance · Dialog · Phòng tạm ngừng hoạt động | `8691:7768` | `StudyRoomMaintenanceModal`, opened from "Chi tiết" on a room under maintenance |
| AD04 · Dialog · detail / delete | `8762:150330`, `8762:150412` | `StudyRoomDetailModal`, `StudyRoomDeleteModal` |
| Dữ liệu mẫu · AD04 · 25 bản ghi | `8900:999` | `fixtures/study-rooms.fixture.ts` |
| CompactBrowser/AD04 views | `8762:154825` | Filter, sort, empty and page-size states |

## Decisions where the design or backend is incomplete

- Form fields follow the design: name, capacity, rate per hour, amenities. `amenities` has no backend column; `minimumDurationMinutes` exists in the backend but has no field in the design. These are known contract gaps to settle with the backend team.
- The room code is generated (`P01`, `P02`, …) because the add dialog has no code field.
- Delete is enabled only for rooms without usage history (`hasUsageHistory`), matching the disabled delete buttons in the design. The backend must confirm delete eligibility.
- Create and edit share the newer `Cafe/DialogLayout` geometry (640px, md controls). The older add dialog used 560px and sm buttons.
- The design's sort and filter buttons open prototype placeholders. Sorting offers code, name, capacity and rate; filtering offers capacity and status, consistent with the older DataBrowser views.
- Form validation mirrors backend column limits (name ≤ 50 characters, capacity 1–255, non-negative whole rate). Amenities are capped at 200 characters as a UI-only limit.

## Assets

`public/icons/*.svg` are the `Cafe/Icon/*` components (Eye `8756:3500`, Pencil `8756:3504`, Trash `8747:3507`, Plus `8614:1116`, ChevronLeft/Right/Down `8614:1132`/`8614:1134`/`8614:1138`, ChevronsLeft/Right `8995:10226`/`8995:10229`, Info `8862:4519`). They were reconstructed from the vector geometry of a local `.fig` export because Figma MCP export was unavailable, and verified visually against the design. `CafeIcon` (`src/shared/ui/cafe-icon.tsx`) tints them with the current text color through CSS masks.

## Live API integration (BL-054)

Status: **approved by the owner on 2026-12-22.** The HTTP branch of `study-rooms.api.ts` already follows L1–L9 of [Cancellation, refunds and cashier shifts](refunds-and-shifts.md#bl-054--study-rooms). This section records only what was checked again against the backend's `main` branch at commit `97b1afc`, and what closes BL-054 together with [BL-057](study-room-check-in-out.md#live-api-integration-bl-057). It does not change the screen. *Implemented on 2026-12-22; fixture checks pass, live checks not run; see [Verification (BL-054 and BL-057 integration)](study-room-check-in-out.md#verification-bl-054-and-bl-057-integration).*

| Item | Backend `97b1afc` | Frontend | Action |
| --- | --- | --- | --- |
| List query (L1) | `page`, `pageSize`, `search` (≤ 50), `status`, `sort` | Same | None |
| Create and edit (L2–L4) | Strict bodies: `code` ≤ 10 upper-cased, `name` ≤ 50, `capacity`, `hourlyRate` ≥ 0, `minimumDurationMinutes`, `amenities` ≤ 200 or `null`; create may send `status` | Same fields; status never sent | None |
| Amenities (G26) | Added by the backend pull request that named the missing BL-054 item | Read and written since 2026-12-19 | **G26 closed** |
| Delete reasons (L5) | `ROOM_IN_USE` (rental in use only), `ROOM_HAS_FUTURE_BOOKING`, `ROOM_HAS_OUTSTANDING_CHARGE`, `ROOM_HAS_RENTAL_HISTORY` | Mapped | None |
| Maintenance impact (L6) | Held bookings and rentals **in use**; a rental's name falls back to the booking contact | Same schema | None; see the note on unready rentals |
| Enter maintenance (L7) | `ROOM_IN_USE` with a rental in use or a checked-in booking without a rental; `ROOM_ALREADY_IN_MAINTENANCE`; `ROOM_MAINTENANCE_PLAN_CHANGED`; `BOOKING_SLOT_TAKEN`, `ROOM_CAPACITY_EXCEEDED`, `422 ROOM_UNAVAILABLE`; `400 INVALID_INPUT` for a transfer to the same room | Mapped | None |
| Exit maintenance (L9) | `204`; `ROOM_NOT_IN_MAINTENANCE` | Mapped | None |
| `500 ROOM_POLICY_INVALID` | Possible on room writes that read the pricing policy | Mapped since 2026-12-22 (`studyRooms.apiErrors.ROOM_POLICY_INVALID`) | **Done** |

**Unready rentals and maintenance.** A room whose rental waits for "Xác nhận sẵn sàng" can enter maintenance; the impact preview does not list that rental, and the fixture behaves the same. The rental can still be confirmed ready afterwards. UC-029 step 2 lists affected stays, so the owner decided not to change the UI (D26) and recorded backend gap G17 in [Study room check-in, extension, transfer and checkout](study-room-check-in-out.md#gap-status-2026-12-22).

**Acceptance criteria to prove** (backlog: "Phòng bảo trì không nhận mới; lịch sử và giá chốt được giữ"), live and fixture:

1. A room in maintenance takes no new booking (`ROOM_UNAVAILABLE` on guest and staff booking), no check-in or walk-in (`ROOM_UNAVAILABLE`) and no transfer (move option disabled with `ROOM_UNAVAILABLE`).
2. Changing the rate or minimum of a room with a rental in use changes neither that rental's `snapshot`, its `estimatedAmount` basis nor its checkout amount (E10); a new check-in uses the new values.
3. A room with any rental history cannot be deleted (`ROOM_HAS_RENTAL_HISTORY`); the earlier reasons take precedence in the order above.

The step size for rounding (UC-028 step 2) belongs to the operating-policy screen (BL-040, paused) and stays out of scope.

## Verification

- `npm run lint`, `npm run typecheck`, `npm test` (list, fixture and form validation tests in `tests/study-room-list.test.ts`), and `npm run build` pass.
- Browser checks (headless Edge, 1280×800 and 390×844): list, detail, edit from detail, maintenance reopen, create with validation errors, new room on the last page, delete confirmation, filter, sort, search, empty state, page size, Vietnamese/English and Light/Dark. No console errors other than the pre-existing missing `favicon.ico`.
