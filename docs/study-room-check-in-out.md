# Study room check-in, extension, transfer and checkout (BL-057)

Status: **UI implemented with a fixture-backed adapter on 2026-12-05; live API integration coded on 2026-12-22, live checks not run.** The owner approved the scope and answered the open questions on 2026-12-05, and approved the [Live API integration (BL-057)](#live-api-integration-bl-057) (D22–D29) and its [implementation plan](#implementation-plan-bl-054-and-bl-057-integration) on 2026-12-22. With `NEXT_PUBLIC_LIVE_ROOMS` off (the default), no HTTP calls are made for rentals: the rental store shares the in-memory fixture state of BL-056 in the browser and resets on reload. Results are under [Verification](#verification) and [Verification (BL-054 and BL-057 integration)](#verification-bl-054-and-bl-057-integration). Values marked *fixture* are temporary frontend values that the backend must confirm (see [Backend gaps](#backend-gaps)).

**Live integration (2026-12-22).** `NEXT_PUBLIC_LIVE_ROOMS` enables the room directory, availability, bookings and rentals API integration on backend `main` at `97b1afc`, with migration `202612200001_room_rental_ready_confirmed`. With the switch off, those flows use the fixture, including the approved changes D22, D23 and the capacity code. See [Verification (BL-054 and BL-057 integration)](#verification-bl-054-and-bl-057-integration) for fixture and live check status. [BL-060](payment-and-receipts.md#live-api-integration-bl-060) restores payment for a checked-out rental with backend-confirmed due and returns to the same rental for the readiness check.

## Scope

| Backlog | Use cases | Acceptance criteria (backlog) |
| --- | --- | --- |
| BL-057 · Check-in and checkout (US-034, US-035, US-036; forms BM22, BM23; rules QD44, QD46, QD47, QD48) | UC-034 check in and snapshot the price, UC-035 extend or transfer, UC-036 check out and record the room charge | "Repeated checkout adds no money; a new price does not change the snapshot; the room does not become ready by itself after payment." |

In scope:

1. **Check-in of a `HELD` booking.** Staff enter the actual guest count (required). Check-in snapshots `hourlyRate`, `minimumDurationMinutes` and `roundingBlockMinutes` (configuration key `KHOI_LAM_TRON_PHUT`, default 15). The booking becomes `CHECKED_IN`, and a rental is created with status `IN_USE`.
2. **Walk-in check-in** (no booking). Staff select cells on BH08 and confirm in a dialog that reuses BH09. Name and phone are required, plus the actual guest count. The button reads "Nhận phòng".
3. **Extension.** Staff change the expected checkout time in 30-minute steps. The new interval must not overlap another booking or rental of the room.
4. **Room transfer.** The current rental ends at the transfer time and keeps its own checkout time and charge. A new rental starts in the new room on the **same order** and the same booking (ERD CL-30, CL-31), with the **same price snapshot**. The old room becomes "Chờ sẵn sàng".
5. **Checkout** (UC-036). The checkout time comes from the server; the client never sends it. The charge comes from the check-in snapshot and is recorded on the source order **exactly once**. If no order exists, one is created. The rental becomes `CHECKED_OUT` ("Chờ sẵn sàng"). A repeated checkout returns the first result.
6. **Room ready confirmation.** A separate staff action that never happens automatically after checkout or payment. The backend decides whether it is allowed. When it is not, the button is disabled and shows the reason. After confirmation the room accepts the next check-in.
7. **BH08 rental blocks** ("Đang dùng", "Chờ sẵn sàng") come from real rental data and open BH10 in the matching state. This resolves BL-056 backend gaps #12 and #13 on the frontend side.

### Exclusions

- **Live payments and receipts.** BH05 and BH06 remain fixture-backed. BH10 hides payment and receipt entries for live rentals (N5), and a live checked-out rental with an unpaid charge waits for payment before staff can confirm readiness (N14). Before BL-060 added fixture payments, checkout only recorded the room charge (D5). See [Payment, receipts and customer display](payment-and-receipts.md).
- **POS ordering and preparation** belong to BL-058 and BL-059. BH10 links to POS ordering when rooms and effective orders use the same source. "Tiền món" and "Đã thu" come from the order DTO.
- **A held booking whose room is occupied or not ready** (Q18). The previous guest may be overstaying (`IN_USE`), or the room may be checked out but not confirmed ready (`CHECKED_OUT`). Such a booking cannot be checked in. It cannot be transferred either, because only rentals can be transferred. BL-057 offers no way to check in to another room or to move the booking. BH10 shows the server's reason (`checkInBlocker`, R4a); the UI never infers it. See gap G16.
- Refunds and the operating-policy screen (BL-040).

## Sources

- The backlog row BL-057 and the related rows BL-040, BL-054, BL-056, BL-058 and BL-060. The backlog references QD44, QD46, QD47, QD48 and the forms BM22 and BM23, but their texts are not part of the available material. This specification cites the UC and ERD statements instead.
- The UC-036 activity and sequence diagrams (steps A01–A18). They cite QD46 and QD47.
- The room check-in/checkout use case diagram, with the use cases "Nhận phòng và chốt giá", "Gia hạn hoặc chuyển phòng" and "Trả phòng và ghi tiền thuê" (actor NVBH). UC-034 and UC-035 have no sequence or activity diagrams.
- ERD v4 (09/11/2026): tables `LUOT_THUE_PHONG`, `DAT_PHONG`, `DON_HANG`, `PHONG_HOC`, `CAU_HINH_HE_THONG`; change log CL-25, CL-30, CL-31; design notes 5–7; audit actions `ROOM_CHECKED_IN`, `ROOM_EXTENDED`, `ROOM_MOVED`, `ROOM_CHECKED_OUT`.
- Class diagram v3: `LuotThuePhong.nhanPhong()`, `giaHan(den)`, `chuyenPhong(p): LuotThuePhong`, `traPhong()`, `tinhTienThue()`, `hinhThuc(): HinhThucNhanPhong {DatTruoc, TrucTiep}`; `DonHang.ganTienPhong(l)`; change log CD-06 and CD-07.
- The Figma prototype, including its variables and actions (see [Design references](#design-references)).
- [Study room booking](study-room-booking.md) (BL-055/056): rules, decisions, and backend gaps #2, #6, #12, #13 and #15.
- Owner decisions of 2026-12-05: the scope, and the answers to Q1–Q17 and Q-API.

### Data model facts that shape this spec

- `LUOT_THUE_PHONG` (rental) has these columns: `ma_dat_phong` NULL, `ma_phong`, `ma_don_tien_phong` NULL, `ten_lien_he` NULL, `sdt` NULL, `so_nguoi`, `gio_nhan`, `gio_tra` NULL, `don_gia_gio`, `thoi_luong_toi_thieu_phut`, `khoi_lam_tron_phut`, `thanh_tien` NULL. A CHECK requires `gio_tra > gio_nhan`, and either a booking or both a name and a phone.
- The rental has **no status column, no expected-checkout column and no readiness column**. Status must be derived (`gio_tra` NULL means in use). Extension and readiness need storage (gaps G1, G2).
- `DAT_PHONG.trang_thai` is one of `GiuCho`, `DaNhan`, `DaHuy`, `KhongDen`. There is no checked-out value (BL-056 gap #13).
- `DON_HANG` has `hinh_thuc_phuc_vu` `PhongHoc` with `ma_luot_thue` NOT NULL, `trang_thai` (`Mo`, `DaThu`, `DaHuy`) and `tong_tien`. After CL-30, one order can carry the room charge of several rentals. Its room charge is the sum of their `thanh_tien`.
- Note 5: money is whole đồng without VAT, and "the application rounds the room charge before saving". Note 6: price snapshot columns replace a price history.
- Audit payloads: `ROOM_CHECKED_IN { hinh_thuc: DatTruoc|TrucTiep, so_nguoi, don_gia_gio, thoi_luong_toi_thieu_phut, khoi_lam_tron_phut }`, `ROOM_EXTENDED { gio_tra_cu, gio_tra_moi }`, `ROOM_MOVED { tu_luot, den_luot, tu_phong, den_phong, ma_don }`, `ROOM_CHECKED_OUT { thanh_tien, ma_don }`. There is no action for the ready confirmation (G2).

## Routes and permission

There are no new routes. Everything happens on the existing staff routes, which require `sales.manage`:

| Route | Change |
| --- | --- |
| `/portal/study-room-bookings` (BH08) | Rental blocks are clickable and open BH10. A new page action "Nhận phòng" (walk-in) sits next to "Đặt phòng hộ". |
| `/portal/study-room-bookings/list` (BH08Bookings) | "Chi tiết" on a `CHECKED_IN` booking opens BH10 for its current rental. The status shows "Đã trả phòng" once the rental is checked out. |

Guest routes do not change. Guest availability still returns busy intervals only; rental time is included in those intervals.

## Design references

Figma file: https://www.figma.com/design/uFGpsRjt8VmGoUInMn4XNA, page "Cafe · Prototype · Bán hàng & Phòng học". The Figma MCP refuses this file because the account has a view-only seat. Node texts, prototype variables and prototype actions were read from a local `.fig` export instead, so screenshots were not checked. The BH10 layout (D16) follows the node structure and the owner's review of browser screenshots.

| Screen | Node | Content read | Used for |
| --- | --- | --- | --- |
| BH10 · Dialog · 5 trạng thái, "Chi tiết lượt thuê" (560px) | `8685:2919`, content `9078:964` | Rows: room line, Ngày, Khung giờ, Mã đặt, Trạng thái, Đơn giá, Tiền phòng dự kiến, Tiền món. Buttons shown per state: Nhận phòng, Gọi món cho phòng, Gia hạn, Trả phòng và thanh toán, Thanh toán, Xác nhận phòng sẵn sàng (default and Disabled), Hủy đặt phòng, Đánh dấu không đến | `RoomRentalDialog` (in use, checked out) and `BookingActionsDialog` (held), sharing `DialogRoomTitle`, `DetailRows` and `DialogActions` from `rental-dialog-parts.tsx` |
| State variables `BH10`, `BH10InUse`, `BH10InUseWithOrder`, `BH10InUseExtended`, `BH10InUseExtendedOrder` | `8877:3616`…`8877:3800` | Boolean prototype switches. Texts come from shared variables (`ctx/*` in "Cafe · Room grid · 3 rooms") | State mapping below |
| BH10Extend · Dialog · 2 trạng thái, "Gia hạn phòng" (480px) | `8685:3089`, content `9078:1168` | Phòng, Giờ kết thúc mới, −30 phút, +30 phút, Xác nhận gia hạn, message line | `ExtendRentalDialog`; pattern for `MoveRentalDialog` and `CheckInDialog` |
| BH10Checkout · Dialog · 4 trạng thái, "Trả phòng" (480px) | `8685:3214`, content `9078:1363` | Phòng, Giờ trả thực tế with −5 phút / +5 phút, "Tiền phòng · Làm tròn 15 phút", Tổng cộng, Xác nhận trả và thanh toán, message line | `CheckoutDialog` (with deviations) |
| BH10Paid · Dialog · 4 trạng thái, "Biên lai phòng học" (560px) | `8706:9281`, content `9078:1557` | Room line, Ngày, Khung giờ, Lượt đặt, Đơn hàng (DH003), Tiền phòng, Tiền món, Đã thu, Xác nhận phòng sẵn sàng (Disabled variant `9409:241`), "Về lịch · Phòng chưa sẵn sàng" | Checked-out state of `RoomRentalDialog` |
| BH08 · Lịch phòng | `8685:2488` | Per booking strip: `showReserved` "DP001", `showUse` "DP001 · Đang dùng", `showLock` "Chờ sẵn sàng"; legend "Đang dùng", "Chờ sẵn sàng" | Rental blocks drawn by `RoomGrid` on `RoomSchedulePage` |
| Flow "Thuê phòng học" in "Cafe · Luồng nghiệp vụ hiện hành · Phase 2" | `9388:30421` | Chọn ô 30 phút → Nhận phòng → Gia hạn / Trả phòng → Tính tiền theo chính sách → Xác nhận sẵn sàng riêng | Overall flow |

### Prototype logic

The prototype keeps one phase number per booking:

| Phase | Status text (`ctx/status`) | Buttons shown |
| --- | --- | --- |
| 1 | Đã đặt | Nhận phòng, Hủy đặt phòng, Đánh dấu không đến |
| 2 | Đang sử dụng | Gọi món cho phòng, Gia hạn, Trả phòng và thanh toán |
| 3 | Đã trả · Chờ thanh toán | Thanh toán |
| 4 | Đã thu · Chờ sẵn sàng | Xác nhận phòng sẵn sàng |
| 5 | Hoàn tất | none |
| 6 / 7 | Đã hủy / Không đến | none |

Other prototype behavior:

- **Check-in** is blocked while another rental of the same room is in phase 2–4, or while the room is in maintenance. The rental start is set to the booked start.
- **Extension** opens at the current end + 60 minutes and moves in 30-minute steps within 07:00–23:00. If the new end overlaps another booking or falls outside opening hours, the message line shows "Không thể gia hạn: khung giờ bị trùng hoặc ngoài giờ mở cửa." and the dialog stays open.
- **Checkout** starts with the checkout time set to the expected end, and staff can adjust it in 5-minute steps. Quarters = ceil((checkout − start) / 15) and fee = quarters / 4 × rate, with no minimum. Total = fee + food. Confirming requires checkout ≥ start and navigates to BH05 (payment).
- **Ready confirmation** is accepted only in phase 4, after payment, and only when every ordered item has been prepared.
- **Blocks.** An in-use block grows to the current time when the guest overstays. Phase 3/4 blocks extend to the end of the day.

### Figma findings

- **Leftover text.** BH10Extend and BH10Checkout both show "Chọn ô bắt đầu và ô cuối trên cùng một phòng.". This text node is bound to the prototype variable `message` (`9075:60`), which the room grid also uses for its selection hint, and the hint is the variable's default value. BH10Extend overwrites it on failure; BH10Checkout never sets it. Decision D9 applies.
- BH10Checkout lets staff adjust the actual checkout time. This conflicts with UC-036 A04 and with the owner decision; resolved by D4.
- The prototype fee ignores the minimum duration and uses floating-point money. Both conflict with UC-036 A06 and ERD note 5.
- BH10Paid is a receipt ("Biên lai phòng học") shown after payment. Resolved by D6.
- No screen exists for walk-in check-in, room transfer, or entering the actual guest count.

## Decisions and deviations

Source "owner" means the owner decision of 2026-12-05.

| # | Topic | Decision | Source |
| --- | --- | --- | --- |
| D1 | Check-in guest count | "Nhận phòng" in BH10 opens a 480px dialog "Nhận phòng" in the BH10Extend pattern. It shows the room line and booking code, a NumberInput "Số người thực tế" (1…capacity; starts at the booked count, which may be exceeded up to capacity), the server line "Đơn giá chốt 80.000 ₫ / giờ · Tối thiểu 60 phút · Làm tròn 15 phút", and the button "Xác nhận nhận phòng". Deviation: Figma has no input. | Owner (scope); Q14 |
| D2 | Walk-in | The BH08 action "Nhận phòng" is enabled for a valid walk-in selection (R6). It opens BH09 titled "Nhận phòng trực tiếp", with name and phone required, the email field hidden, and "Số người thực tế". The button reads "Nhận phòng". Deviation: no Figma screen. | Owner (scope); Q9 |
| D3 | Transfer dialog | "Chuyển phòng" (480px, BH10Extend pattern) shows: Phòng hiện tại; a Select "Phòng mới" listing the backend's move options, with unavailable rooms disabled and their reason; "Tiền phòng hiện tại (tạm tính)" from the server; the message line; and "Xác nhận chuyển phòng". There is no rate row, because the rate does not change (R12). BH10 adds a "Chuyển phòng" button (default variant) next to "Gia hạn" in the in-use state. Deviation: no Figma screen. | Owner (scope, Q5, Q19) |
| D4 | Checkout time | The −5 / +5 phút controls are removed. "Giờ trả thực tế" shows the server time from the preview and cannot be edited. | Owner; Q10 |
| D5 | Checkout labels | Until BL-060, the BH10 button "Trả phòng và thanh toán" reads **"Trả phòng"**, and the checkout dialog's confirm button reads **"Xác nhận trả phòng"**. After success the dialog shows the checked-out BH10; it does not navigate to BH05. Deviation from the Figma labels. Ended by BL-060 D24: the Figma labels are back and the dialog offers "Thanh toán ngay" ([Payment, receipts and customer display](payment-and-receipts.md)). | Owner; Q16 |
| D6 | Checked-out state | Uses the BH10Paid content layout (Lượt đặt, Đơn hàng, Tiền phòng, Tiền món, Đã thu, ready button, "Về lịch · Phòng chưa sẵn sàng") inside the "Chi tiết lượt thuê" dialog. The receipt title is not used until BL-060. | Spec review |
| D7 | Status texts | BH10 rental statuses follow the prototype: "Đang sử dụng"; "Đã trả · Chờ thanh toán" (`CHECKED_OUT`, order not paid); "Đã thu · Chờ sẵn sàng" (`CHECKED_OUT`, order paid); "Hoàn tất" (`COMPLETED`). Grid blocks keep the BH08 labels "DPxxx · Đang dùng" and "Chờ sẵn sàng". | Prototype |
| D8 | Out-of-scope buttons | "Gọi món cho phòng" and "Thanh toán" render disabled in their Figma positions, with the hint "Sắp ra mắt", regardless of `allowedActions`. Since BL-058, "Gọi món cho phòng" is enabled and opens the POS for the rental ([POS ordering and preparation queue](pos-and-preparation.md), D8 there); "Thanh toán" waits for BL-060. Since BL-060, "Thanh toán" follows the server's `PAY` and opens BH05 ([Payment, receipts and customer display](payment-and-receipts.md)). | Owner |
| D9 | Feedback line | The message line in the sub-dialogs is empty by default and shows API errors. | Figma finding |
| D10 | Billing source | The UI never computes billing. Amounts come from the server (the fixture store). The fixture billing function stands in for the backend and is never imported by components. | Data-fetching guideline |
| D11 | Preview versus result | The checkout dialog shows the preview (`GET …/checkout-preview`) before confirmation. After confirmation it shows **only** the `checkedOutAt` and `billing.amount` returned by the checkout call, never the preview numbers. The two may differ: time passes between the calls and can cross a 15-minute block boundary. Example (check-in 14:00:00): preview at 15:15:50 shows 75 minutes, 100,000 ₫; confirmation reaches the server at 15:16:10 and records 90 minutes, 120,000 ₫. The result is the truth. | Owner (step 2); UC-036 A04 |
| D12 | Grid current cell | On the staff grid only, the cell that contains the current time can start a walk-in selection. "Đặt phòng hộ" still requires a future start. | Owner; Q9 |
| D13 | Moved-from rental status | A `CHECKED_OUT` rental with `endReason: MOVED` reads **"Đã chuyển phòng · Chờ sẵn sàng"**; with the D7 labels it would read "Đã thu" while its order is unpaid. It shows only the ready button (R16a), no payment button. | Owner (stop 2) |
| D14 | Walk-in estimate | "Giá dự kiến" in the walk-in dialog and the selection panel uses `max(selected cells, room minimum)` at the room rate (`walkInEstimateMinutes`). The selection always starts at the current cell, so the time row reads now–end while the estimate covers the selected cells. The minutes left until the end gave odd, too-low amounts (49 minutes → 81,667 ₫ at 100,000 ₫/h). | Owner (step 12) |
| D15 | Focus | Buttons that write data are never autofocused, so Enter right after opening cannot confirm (checkout and extension; inputs may take focus, as in check-in and transfer). Escape in a sub-dialog closes only that dialog; BH10 reopens with focus on the button that opened it. The checkout preview refetches every 30 seconds while its dialog is open and not confirmed. | Owner (step 12) |
| D16 | Compact BH10 | BH10 (rental and held booking) fits 1280×800 without scrolling: the room line is the content title and the "Phòng" row is gone; detail rows are about 41px (`padding-block: var(--mantine-spacing-xs)`, shared with the read-only booking detail); the reasons of disabled buttons form one caption line above the buttons ("Thanh toán: Sắp ra mắt · Xác nhận phòng sẵn sàng: Chưa thu tiền"), each part referenced by its button's `aria-describedby`; buttons are right-aligned and end with "Đóng" / "Về lịch". Up to two actions share the close row; with three or more, the secondary actions get a row above and the primary action (check-in, checkout, ready) stays with the close button (`splitDialogButtons`). "Phòng chưa sẵn sàng" (D6) becomes a badge next to the status instead of a line under the buttons. | Owner (step 12 review) |
| D17 | Short blocks | Grid blocks keep the BH08 labels and truncate with an ellipsis when the interval is short ("Ch…"); the full text ("Chờ sẵn sàng · Trần Quốc Bảo · 09:30–10:30") is the block's tooltip and accessible name. | Owner (step 12) |
| D18 | Room charge after a transfer | On a checked-out rental, "Tiền phòng" shows the order's room charge, so the rows add up to "Tổng cộng"; when the order also holds earlier rentals the line below reads "Lượt này 15.000 ₫ · 15 phút tính tiền · thực tế 0 phút". The checkout preview uses the same line; its part is the preview's `roomCharge` minus the open order's `roomCharge`, both server values (`checkoutPreviewChargeView`). One rental keeps the short line. | Owner (step 12) |
| D19 | Check-in dialog as built | D1 is built without the snapshot line and without an upper bound: the booking DTO has no room capacity, so the server answers `CAPACITY_EXCEEDED`, and the dialog shows the booking's rate. The full snapshot line appears in BH10 after check-in. A walk-in rental's "Lượt đặt" row reads "Nhận phòng trực tiếp". | Owner (stop 2) |
| D20 | After an action | Check-in, walk-in and transfer open BH10 on the new rental with a toast. Checkout returns to the checked-out BH10; there is no separate result screen (D5, D11). Button helpers return visible buttons only. "Đã thu" versus "Chờ thanh toán" is read from `order.paidAmount >= order.total`. A started cell that is busy stays `past` and cannot be selected. | Owner (stop 2) |
| D21 | Implementation choices | The walk-in relaxation (no minimum, `walkInOnly`) lives in the pure `selectCell` behind the `allowCurrentCell` option; the default grid behavior is unchanged. Move options and the checkout preview use `gcTime: 0`, so a closed dialog keeps no stale data. Rental mutations do not wait for invalidation; the BL-056 booking hooks are unchanged. `resetFixtureBackend(now?)` exists as a test seam. | Owner (stop 2) |
| D22 | Shift for check-in and walk-in (Q20) | Both modes refuse check-in and walk-in with `409 SHIFT_NOT_OPEN` while no shift is open, as the backend does. `CHECK_IN` stays in `allowedActions`; the error appears after the click, and the dialog keeps what was entered (guest count, name, phone). S13 of [Cancellation, refunds and cashier shifts](refunds-and-shifts.md) gains check-in and walk-in. | Owner, 2026-12-22; UC-034 precondition |
| D23 | Reason for extension and transfer (Q21) | An optional "Lý do" in both dialogs and both modes: at most 255 characters after trimming; an empty reason is not sent. The fixture accepts and ignores it. No Figma frame. | Owner, 2026-12-22; UC-035 step 4 |
| D24 | No ready bypass (Q22) | Without backend payments a rental ended by checkout keeps `ORDER_UNPAID`; nothing works around it. | Owner, 2026-12-22 |
| D25 | Current cell in live mode (Q23) | With `NEXT_PUBLIC_LIVE_ROOMS=true` a selection that starts in the current cell enables both "Nhận phòng" and "Đặt phòng hộ", and the note "chỉ nhận khách trực tiếp" (`roomBookings.rental.walkIn.onlyWalkIn`) is not shown. With the switch off D12 is unchanged. | Owner, 2026-12-22; B6 |
| D26 | Unready rentals and maintenance (Q24) | No UI change; recorded as backend gap G17. | Owner, 2026-12-22 |
| D27 | Unknown outcome (Q25) | N12 covers a network error, a 2xx answer that fails parsing, and a 5xx answer other than `ROOM_POLICY_INVALID` and `BOOKING_POLICY_INVALID`: refresh, never resend by itself. | Owner, 2026-12-22 |
| D28 | Ready retry | "Xác nhận phòng sẵn sàng" retries once after a network error, like checkout: backend and fixture both return the `COMPLETED` rental on a repeat (N11). | Owner, 2026-12-22 |
| D29 | Checkout labels in live mode | With `NEXT_PUBLIC_LIVE_ROOMS=true` there is no payment step, so BH10 reads **"Trả phòng"** and the checkout dialog **"Xác nhận trả phòng"** (the D5 labels). With the switch off the BL-060 D24 labels stay. Links that fixture screens build to BH10 (`/portal/study-room-bookings?rental=<id>` in `payment-view.ts` and `shift-view.ts`) are disabled while the switch is on (N16). | Owner, 2026-12-22 |

## Lifecycle

### Booking status (`RoomBookingStatus`, values unchanged)

| From | Event | To | Who |
| --- | --- | --- | --- |
| `HELD` | Check-in (R2) | `CHECKED_IN` | Staff |
| `HELD` | Cancel, no-show, hold expiry (BL-056) | `CANCELLED`, `NO_SHOW` | Staff, guest, system |
| `CHECKED_IN` | none; no action is available (Q15) | — | — |

"Đã trả phòng" is **not** a booking status. It is displayed when `booking.rental.status` is `CHECKED_OUT` or `COMPLETED` (G3).

### Rental status (`RoomRentalStatus`, new; derived by the backend)

| Status | Meaning | Derived from (ERD) |
| --- | --- | --- |
| `IN_USE` | Guests are in the room | `gio_tra IS NULL` |
| `CHECKED_OUT` | Checked out or transferred; the room is not yet confirmed ready | `gio_tra` set, readiness not confirmed (G2) |
| `COMPLETED` | The room was confirmed ready after this rental | Readiness confirmed (G2) |

| From | Event | To | Side effects |
| --- | --- | --- | --- |
| — | Check-in of a booking, or walk-in | `IN_USE` | Snapshot; booking → `CHECKED_IN`; audit `ROOM_CHECKED_IN` |
| `IN_USE` | Extend | `IN_USE` | Expected checkout changes; audit `ROOM_EXTENDED` |
| `IN_USE` | Transfer | `CHECKED_OUT` (`endReason: MOVED`) | Charge without minimum recorded on the order; new `IN_USE` rental with the same snapshot, order and booking; audit `ROOM_MOVED` |
| `IN_USE` | Checkout | `CHECKED_OUT` (`endReason: CHECKED_OUT`) | Charge recorded once on the order (created if missing); audit `ROOM_CHECKED_OUT` |
| `CHECKED_OUT` | Checkout again | `CHECKED_OUT` | None: the stored result is returned (UC-036 A03) |
| `CHECKED_OUT` | Confirm ready (allowed; always for a moved-from rental, R16a) | `COMPLETED` | The room accepts the next check-in |
| `CHECKED_OUT` | Confirm ready (not allowed) | `CHECKED_OUT` | Error `ROOM_NOT_READY_TO_CONFIRM` with blockers (UC-036 A15) |

### `allowedActions` and blockers

The backend returns the actions and the blocker reasons. The UI renders exactly what it receives and never computes eligibility.

| Object · status | `allowedActions` (when conditions hold) | Conditions (server side) |
| --- | --- | --- |
| Booking `HELD` | `CHECK_IN`, `CANCEL`, `MARK_NO_SHOW` | `CHECK_IN` requires R3 and R4. When `CHECK_IN` is missing because of R3/R4, `checkInBlocker` carries the reason (R4a). `CANCEL` and `MARK_NO_SHOW` work as in BL-056. |
| Booking `CHECKED_IN`, `CANCELLED`, `NO_SHOW` | none | — |
| Rental `IN_USE` | `EXTEND`, `MOVE`, `CHECK_OUT` | `EXTEND`: a valid 30-minute target exists (R9). `MOVE`: at least one candidate room and a new end no later than closing (R11). `CHECK_OUT`: always. |
| Rental `CHECKED_OUT` | Ended by checkout: `CHECK_OUT` (returns the stored result), `CONFIRM_READY`. Ended by transfer (`endReason: MOVED`): `CONFIRM_READY` only | `CONFIRM_READY` only when `readyBlockers` is empty (R16). A rental that ended by transfer never has blockers, so `CONFIRM_READY` is allowed right after the transfer (R16a); it never offers `CHECK_OUT`, because checkout belongs to the rental it moved to, and a checkout call on it returns the stored result without writing anything (owner, 2026-12-05). The UI shows no checkout button in this state; for a rental that ended by checkout the action stays allowed so that retries are safe. |
| Rental `COMPLETED` | none | — |

- `checkInBlocker` (booking, `HELD` only, otherwise null): `ROOM_OCCUPIED` (previous rental still `IN_USE`), `ROOM_NOT_READY` (previous rental `CHECKED_OUT`), `ROOM_UNAVAILABLE` (maintenance), `SLOT_CONFLICT`, `TOO_EARLY` (before the check-in window). A booking past the window is already `NO_SHOW`. When several reasons apply, the server reports the first in this order: `TOO_EARLY`, then the room state (`ROOM_UNAVAILABLE`, `ROOM_OCCUPIED`, `ROOM_NOT_READY`), then `SLOT_CONFLICT`. The window comes first so that a booking for a later day never reports the room's current state (owner, 2026-12-05). Guest responses always carry `null`.
- `readyBlockers` (rental): `ORDER_UNPAID`, `ITEMS_PENDING`, plus `ORDER_CANCELLATION_PENDING`, reserved for BL-062. *BL-062 (implemented 2026-12-19) did not use it: held refund units keep a room from being ready through the remaining units (`remainingOf`); see [Cancellation, refunds and cashier shifts](refunds-and-shifts.md).*
- "Xác nhận phòng sẵn sàng" is enabled when the action is allowed. It is disabled, showing the blocker reason, when the rental is `CHECKED_OUT` with blockers, and hidden otherwise. "Nhận phòng" works the same way: enabled with `CHECK_IN`, disabled with the `checkInBlocker` reason, hidden when neither is present.

## Business rules

Times are in `Asia/Ho_Chi_Minh`, and all time math uses the existing helpers, independent of the device time zone. Money is whole đồng.

| # | Rule | Source |
| --- | --- | --- |
| R1 | **Snapshot at check-in.** The rental stores `hourlyRate` and `minimumDurationMinutes` from the room, and `roundingBlockMinutes` from `KHOI_LAM_TRON_PHUT` (15). Later changes to the room (BL-054) or the configuration (BL-040) never change an existing rental. | Backlog BL-057, BL-040, BL-054; ERD note 6; `ROOM_CHECKED_IN`; owner |
| R2 | **Booking check-in** requires status `HELD`, a guest count of 1…room capacity (it may exceed the booked count), and R3/R4. In one transaction: create the rental (`gio_nhan` = server time, contact from the booking, snapshot), set the booking to `CHECKED_IN`, write the audit entry. | UC diagram; `nhanPhong()`; owner (Q14) |
| R3 | **Check-in window** *fixture*: from `checkInEarlyMinutes` = 15 before the booked start until hold expiry (start + 45, BL-056 rule 14). After that the booking is `NO_SHOW`, and staff use walk-in instead. | Owner (Q1); gap G7 |
| R4 | **Target room must be free and ready.** Check-in, walk-in and transfer into a room are rejected while the room has an `IN_USE` rental (`ROOM_OCCUPIED`) or a `CHECKED_OUT` rental (`ROOM_NOT_READY`), while the room is in maintenance (`ROOM_UNAVAILABLE`), or when `[now, expectedCheckout)` overlaps another `HELD` booking of the room (`SLOT_CONFLICT`). | UC-036 A14–A17; prototype; BL-056 rule 3 |
| R4a | **Blocked held booking.** If R3/R4 block a `HELD` booking, the booking DTO omits `CHECK_IN` and carries `checkInBlocker`. BH10 shows the reason with "Nhận phòng" disabled. BL-057 provides no alternative (out of scope, G16). | Owner (step 2, Q18) |
| R5 | **Billing starts at the actual check-in time** (`gio_nhan`), also for early or late arrival. A booked rental's expected checkout starts as the booking end. | Owner (Q2); ERD; UC-036 |
| R6 | **Walk-in** creates an `IN_USE` rental without a booking. Name and phone are required (phone format as in BL-056 rule 7); guest count is 1…capacity; `expectedCheckoutAt` is the end of the selected range. The selection must start in the cell that contains the current time (D12). R4 applies. The minimum duration is not enforced on the selection; billing applies it. There is no email field. | Owner (Q9); ERD CHECK; `TrucTiep` |
| R7 | **No guest-overlap check for walk-ins** (BL-056 rule 4 covers bookings only). | Owner (Q17) |
| R8 | **Order creation.** No order is created at check-in. The first transfer or checkout creates the order, unless BL-058 already created it for items. The order code is `DH` + zero-padded id (*fixture*). BL-058 records the room charge only on an open order and checks readiness over every order of the stay ([POS ordering and preparation queue](pos-and-preparation.md)). | Owner (Q11); ERD |
| R9 | **Extension** sets a new absolute `expectedCheckoutAt` in 30-minute steps from the current value. The target must be later than the current time, on the 30-minute grid, and no later than closing (23:00 on the check-in date); at 14:10, 14:30 is valid. It must not overlap `HELD` bookings or other rentals of the room (`SLOT_CONFLICT`); step or hour violations return `INVALID_EXTENSION`. Shortening with −30 is allowed within the same limits. The dialog opens at the current end + 60 minutes. Extension changes no money before checkout. | Owner (scope, Q4); prototype; `ROOM_EXTENDED` |
| R10 | **No forced extension over a held booking.** | Owner (Q4) |
| R11 | **Transfer.** The new rental's expected checkout is `max(expectedCheckoutAt, the next 30-minute grid point after t)`, so an overstaying guest can still move (owner, 2026-12-07); if that point is after closing time the transfer is refused with `INVALID_TIME_RANGE`. The target room must be `ACTIVE`, different from the current room, with capacity ≥ guest count, and R4 must hold for `[t, new expected checkout)`. All checks run before any write; a rejected transfer changes nothing. In one transaction at server time `t`, read once: end the old rental (`gio_tra = t`, charge per R13/R14 for `endReason: MOVED`); attach it to the order, creating the order if missing; create a new `IN_USE` rental with the same booking, contact, guest count, order and snapshot (R12), the new expected checkout, and `gio_nhan = t`; write `ROOM_MOVED { tu_luot, den_luot, tu_phong, den_phong, ma_don }`. The old room becomes "Chờ sẵn sàng". | ERD CL-30, CL-31; `chuyenPhong(p)`; owner |
| R12 | **Transfer keeps the rate and carries the remaining minimum.** The new rental copies `hourlyRate` and `roundingBlockMinutes` from the rental it replaces, which in turn came from the first check-in; the new room's current rate is not used. Its `minimumDurationMinutes` is the minimum still owed: `max(0, first rental's minimum − sum of billableMinutes of every earlier rental in the transfer chain)`, which equals `max(0, replaced rental's minimum − replaced rental's billableMinutes)`. The server computes it at transfer time and stores it in the new rental's snapshot, so checkout needs no special logic. | Owner (Q5; Q19, 2026-12-05), backlog "chốt giá/quy tắc lúc nhận" |
| R13 | **Billable duration.** `actual` = checkout − check-in, in whole minutes with seconds dropped. For a rental that ends by checkout (`endReason: CHECKED_OUT`): `billable = ceilToBlock(max(actual, minimumDurationMinutes), roundingBlockMinutes)`. For a rental that ends by transfer (`endReason: MOVED`): `billable = ceilToBlock(actual, roundingBlockMinutes)`, with **no minimum**. The 30-minute grid cell is not a billing unit. | UC-036 A06; owner (scope, Q5, Q7) |
| R14 | **Charge** = `round(hourlyRate × billable / 60)`, rounded once on the total, half up, to whole đồng. | Owner (Q8); ERD note 5 |
| R15 | **Checkout** (UC-036). The server takes its own time; the client sends none. In one transaction: an already checked-out rental returns the stored result and nothing is written (A03): the stored `gio_tra`/`thanh_tien` is the result returned on retry, never a recomputation (owner, 2026-12-05); a rental that is not `IN_USE`, or a time that is not later than check-in, is rejected (A05); otherwise the server computes R13/R14, sets `gio_tra` and `thanh_tien`, attaches the rental to the source order (creating a `PhongHoc` order if needed) and sets `CHECKED_OUT` (A08). A failed write keeps nothing (A09). Recording the charge is not payment. | UC-036; owner |
| R16 | **Ready confirmation** is separate and manual. It is allowed only for a `CHECKED_OUT` rental whose source order has no amount due and no pending items. Otherwise the server returns `ROOM_NOT_READY_TO_CONFIRM` with `readyBlockers`. Neither checkout nor payment ever sets it. Pressing the button means staff have physically checked the room. Afterwards the rental is `COMPLETED` and the room accepts the next check-in. | Backlog; UC-036 A11–A18; prototype; owner (Q6) |
| R16a | **Ready after a transfer.** A rental that ended by transfer (`endReason: MOVED`) has no order-based blockers: its `readyBlockers` is always empty, so `CONFIRM_READY` is allowed right after the transfer, and staff confirm once they have checked the room. The order stays open and is attached to the rental now in use in the new room, so the amount is not lost; items in preparation are served in the new room. A rental that ends by checkout still follows R16 (`ORDER_UNPAID`, `ITEMS_PENDING`). | Owner (2026-12-05); UC-036 A11–A14 apply to checkout |
| R17 | **Early checkout** is billed by R13; the minimum applies. The unused remainder of the planned interval becomes free for **new bookings** at once (R18), but check-in into the room still requires the ready confirmation (R4). **Overstay** is billed by actual time, with no automatic surcharge; BH10 shows "Quá giờ dự kiến". | Owner (Q3) |
| R18 | **Schedule blocks** and occupied time for availability and conflicts: an `IN_USE` rental occupies `[checkedInAt, max(expectedCheckoutAt, now))`, labeled "DPxxx · Đang dùng" (walk-in: "Đang dùng"); a `CHECKED_OUT` rental occupies `[checkedInAt, max(checkedOutAt, end of the current 30-minute cell))`, labeled "Chờ sẵn sàng"; a `COMPLETED` rental draws no block. | Owner (Q12); BH08; prototype |
| R19 | **Privacy** is unchanged: guest availability contains intervals only. Booking DTOs returned to guests (lookup, online booking) always carry `rental: null` and `checkInBlocker: null`, and never `CHECK_IN`; these fields are staff data. | BL-055; owner (2026-12-05) |
| R20 | **Concurrency.** Every mutation re-reads and locks the rental and the room on the server (UC-036 A02). A stale `allowedActions` in the UI leads only to an error and a refresh. | UC-036; data-fetching guideline |

### Billing examples

Defaults unless stated: rate 80,000 ₫/h, minimum 60, block 15, check-in at 14:00:00, ending by checkout.

| # | Case | Actual | Minimum applied | Billable | Charge | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| E1 | Below the minimum, out at 14:40 | 40 | 60 | 60 | 80,000 | Minimum applies |
| E2 | 61 minutes, out at 15:01 | 61 | 61 | 75 | 100,000 | Rounded up to the next block |
| E3 | Exact block, out at 15:30 | 90 | 90 | 90 | 120,000 | No rounding |
| E4 | Booked 2 h, out at 16:00 | 120 | 120 | 120 | 160,000 | Matches the Figma sample (8 quarters) |
| E5 | Seconds, out at 15:00:40 | 60 (seconds dropped) | 60 | 60 | 80,000 | — |
| E6 | Minimum not a block multiple: minimum 50, out at 14:30 | 30 | 50 | 60 | 80,000 | Rounding after the maximum |
| E7 | Rate not divisible by 4: 33,333 ₫/h, out at 15:15 | 75 | 75 | 75 | 41,666 | 41,666.25 → 41,666 (half up, once) |
| E8 | Same rate, out at 15:45 | 105 | 105 | 105 | 58,333 | 58,332.75 → 58,333; rounding each block (8,333 × 7 = 58,331) is not used |
| E9 | Repeated checkout: first at 16:00, retry at 16:20 | — | — | 120 | 160,000 | The retry returns `checkedOutAt` 16:00 and 160,000; the order's room charge stays 160,000 |
| E10 | BL-054 changes the rate from 80,000 to 100,000 at 15:00; out at 16:00 | 120 | 120 | 120 | 160,000 | Snapshot, not 200,000. New bookings estimate at 100,000 |
| E11 | Transfer: P01 at 14:00 → P02 (current rate 60,000) at 14:20; out at 16:10 | A: 20, B: 110 | A: none (moved), B: 30 (60 − 30) | A: 30, B: 120 | A: 40,000, B: 160,000 | Both rentals at the 80,000 snapshot, on one order (e.g. DH003); room charge 200,000. Rounding happens twice: staying in one room for 130 minutes would bill 135 minutes, 180,000. |
| E12 | Transfer shortly before leaving: P01 at 14:00 → P02 at 15:50; out at 16:00 | A: 110, B: 10 | A: none, B: 0 (60 − 120, floored at 0) | A: 120, B: 15 | A: 160,000, B: 20,000 | Total 180,000, versus 160,000 for 120 minutes in one room. The 20,000 difference comes from rounding twice (A and B are each rounded up to a block) and is accepted by the owner. |
| E13 | Two transfers: P01 at 14:00 → P02 at 14:20 → P03 at 14:40; out at 15:30 | A: 20, B: 20, C: 50 | A: none, B: none (snapshot minimum 30), C: 0 (snapshot minimum 60 − 30 − 30) | A: 30, B: 30, C: 60 | A: 40,000, B: 40,000, C: 80,000 | The remaining minimum falls 60 → 30 → 0 along the chain. Total 160,000, versus 120,000 for 90 minutes in one room (rounding three times). |

## API and DTO

All endpoints require `sales.manage`. Instants are ISO strings, and money is integer đồng. Responses are parsed with zod at the API boundary.

| Method and path | Body | Response | Purpose |
| --- | --- | --- | --- |
| `GET /room-rentals/:id` | — | `RoomRental` | BH10 for a rental |
| `POST /room-bookings/:id/check-in` | `{ guestCount }` | `RoomRental` | R2 |
| `POST /room-rentals` | `{ roomId, expectedCheckoutAt, contactName, phone, guestCount }` | `RoomRental` | Walk-in (R6) |
| `POST /room-rentals/:id/extend` | `{ expectedCheckoutAt }` (absolute target) | `RoomRental` | R9 |
| `GET /room-rentals/:id/move-options` | — | `{ rooms: [{ id, code, name, capacity, available, reason }], currentCharge }` | Transfer dialog |
| `POST /room-rentals/:id/move` | `{ roomId }` | `{ from: RoomRental, to: RoomRental }` | R11 |
| `GET /room-rentals/:id/checkout-preview` | — | `{ at, actualMinutes, billableMinutes, roomCharge, itemsAmount, total }` | Checkout dialog; informative only (D11). `actualMinutes` and `billableMinutes` are for this rental; `roomCharge` also includes the charges of earlier rentals on the same order (transfers), so `total = roomCharge + itemsAmount` |
| `POST /room-rentals/:id/check-out` | none | `RoomRental` with `billing` | R15; idempotent |
| `POST /room-rentals/:id/ready` | none | `RoomRental` | R16 |

`RoomRental`:

```ts
{
  id: number;
  room: { id: number; code: string; name: string };
  booking: { id: number; code: string } | null;      // null for walk-in
  checkInType: 'BOOKED' | 'WALK_IN';                  // HinhThucNhanPhong
  contactName: string; phone: string; guestCount: number;
  checkedInAt: string; expectedCheckoutAt: string; checkedOutAt: string | null;
  snapshot: { hourlyRate: number; minimumDurationMinutes: number; roundingBlockMinutes: number };
  status: 'IN_USE' | 'CHECKED_OUT' | 'COMPLETED';
  endReason: 'CHECKED_OUT' | 'MOVED' | null;
  movedFromRentalId: number | null; movedToRentalId: number | null;
  overstay: boolean;                                  // IN_USE and now > expectedCheckoutAt
  estimatedAmount: number;                            // IN_USE: charge if checked out at max(expectedCheckoutAt, now)
  billing: { actualMinutes: number; billableMinutes: number; amount: number } | null;
  order: { id: number; code: string; status: 'OPEN' | 'PAID' | 'CANCELLED';
           roomCharge: number; itemsAmount: number; paidAmount: number; total: number } | null;
  readyBlockers: Array<'ORDER_UNPAID' | 'ITEMS_PENDING' | 'ORDER_CANCELLATION_PENDING'>;
  allowedActions: Array<'EXTEND' | 'MOVE' | 'CHECK_OUT' | 'CONFIRM_READY'>;
}
```

Additive changes to the BL-056 DTOs:

- `RoomBooking.allowedActions` gains `CHECK_IN`.
- `RoomBooking.checkInBlocker: 'ROOM_OCCUPIED' | 'ROOM_NOT_READY' | 'ROOM_UNAVAILABLE' | 'SLOT_CONFLICT' | 'TOO_EARLY' | null` (R4a).
- `RoomBooking.rental: { id: number; status: RoomRentalStatus } | null` is the booking's current (latest) rental.
- `RoomScheduleBlock` gains `rentalId: number | null`. `status` keeps `HELD | IN_USE | AWAITING_READY`, where `AWAITING_READY` means a `CHECKED_OUT` rental. Contact fields are filled for walk-in rentals.
- BH10 shows "Tiền phòng dự kiến" from `estimatedAmount` (in use) and "Đơn giá" from `snapshot.hourlyRate`, so a later price change does not appear.

### Error codes

New codes: `CHECK_IN_NOT_ALLOWED` (wrong status or outside the window), `ROOM_OCCUPIED`, `ROOM_NOT_READY`, `RENTAL_NOT_FOUND`, `RENTAL_NOT_IN_USE`, `INVALID_EXTENSION` (outside opening hours, not a 30-minute step, or before now), `MOVE_TARGET_UNAVAILABLE` (with `reason`), `ROOM_NOT_READY_TO_CONFIRM` (with `readyBlockers`), `CHECKOUT_FAILED` (UC-036 A05: the checkout or transfer time is not later than check-in; A09: the write failed; owner, 2026-12-05).

Reused codes: `SLOT_CONFLICT` (also for extension overlap; owner, Q-API), `ROOM_UNAVAILABLE`, `CAPACITY_EXCEEDED`, `VALIDATION_ERROR`, `BOOKING_NOT_FOUND`. Unknown codes show the generic message.

Walk-in reuses `INVALID_TIME_RANGE` (BL-056) when `expectedCheckoutAt` is not on the 30-minute grid, not after now, after closing time, or when the current time is outside opening hours (owner, 2026-12-05).

### Cache and invalidation

- Query keys: `roomRentalKeys.detail(id)` = `['private', 'room-rentals', 'detail', id]`, `moveOptions(id)` and `checkoutPreview(id)`. The preview and move options use `staleTime: 0` and `gcTime: 0` and are fetched only while their dialog is open. The preview also refetches every 30 seconds (D15) and stops once confirmation starts. The rental detail refetches every 30 seconds while BH10 shows an `IN_USE` rental, so the server's `overstay` badge appears without user action; the UI never computes it. After confirmation the preview is discarded (D11).
- On success of check-in, walk-in, extension, transfer, checkout or ready, cancel in-flight reads for the exact returned detail keys and store the returned rental or both rentals for a transfer. Cache side effects require the issuing staff account and session generation, checked again after cancellation. Dependent refetches start without delaying mutation settlement.
- Errors that mean the data changed underneath (`SLOT_CONFLICT`, `ROOM_OCCUPIED`, `ROOM_NOT_READY`, `RENTAL_NOT_IN_USE`, `MOVE_TARGET_UNAVAILABLE`, `CHECK_IN_NOT_ALLOWED`) also invalidate the rental detail and the schedule.
- Retries: checkout (R15) and the ready confirmation (D28) are replay-safe, so each may retry once after a network error. Every other mutation does not retry until idempotency keys exist (BL-056 gap #15, G13).

## Fixture limitations and demo seed

Before BL-060 there is no payment, so a rental checked out during the session stays "Chờ sẵn sàng" (`ORDER_UNPAID`) and blocks check-in into its room until the page is reloaded. The store resets on reload. The seed is generated around the current time, so the whole flow can be demonstrated today without BL-060:

| Seed item | Purpose |
| --- | --- |
| A `HELD` booking that starts in the current 30-minute cell, inside the check-in window (the existing "just started" booking, P07) | Check-in |
| An `IN_USE` rental from a booking (the existing P02 rental), with free cells after its expected end and a free target room | Extend, transfer, checkout |
| A `CHECKED_OUT` walk-in rental with an unpaid order (the existing P04 block) | Ready disabled with `ORDER_UNPAID` |
| A `CHECKED_OUT` walk-in rental with a paid order (new, P05) | Ready confirmation |
| Free `ACTIVE` rooms today (for example P08) | Walk-in and transfer target |

The live items are only created when the current time leaves room inside opening hours, as the BL-056 seed already requires (from 07:30 to 21:30). Outside that window the demo shows bookings only. The two new walk-in rentals add no bookings, so the list totals of BL-056 stay the same.

## Impact on the BL-055/056 code

| Area | Change | Protection |
| --- | --- | --- |
| `schemas/room-booking.schema.ts` | Additive fields above; new `schemas/room-rental.schema.ts` | Existing schema tests unchanged; new parse tests |
| `fixtures/room-bookings.fixture.ts` | `FixtureRental` becomes a full rental (snapshot, times, status, end reason, order id); fixture orders; policy adds `checkInEarlyMinutes: 15` and `roundingBlockMinutes: 15`; seed per the table above | The existing seed test keeps its assertions |
| `api/room-booking-store.ts` (285 lines) | Shared mutable state moves to a fixture state module used by both the booking store and a new rental store; billing is a pure fixture function; blocks and conflicts follow R4/R18 | All BL-056 store tests pass unchanged |
| `BookingActionsDialog` (held) | Adds "Nhận phòng" (from `CHECK_IN`, or disabled with `checkInBlocker`) and the "Tiền món 0 ₫" row; compact layout of D16 (room title, two button rows when all three actions apply); focus returns to "Hủy đặt phòng" after its confirmation is dismissed | Cancel and no-show behavior unchanged; browser regression |
| `room-booking.module.css` `.detailRow` | Rows use `padding-block: var(--mantine-spacing-xs)` instead of `min-height: 3rem` (about 41px instead of 48px); this also tightens the read-only `BookingDetailDialog` of the list | Browser regression |
| New dialogs | `RoomRentalDialog`, `CheckInDialog`, `ExtendRentalDialog`, `MoveRentalDialog`, `CheckoutDialog` | View-model tests and browser checks |
| `RoomSchedulePage` / `RoomGrid` | Rental blocks open `RoomRentalDialog`; walk-in action; current cell selectable for walk-in on the staff grid (D12) | Guest grid unchanged |
| `RoomBookingsListPage` | "Chi tiết" on `CHECKED_IN` opens `RoomRentalDialog`; status "Đã trả phòng" from `rental.status`; the status filter is unchanged (G3) | `bookingStatusKey` tests; browser checks |
| i18n (vi/en) | Keys for statuses, dialogs, errors, blockers, "Sắp ra mắt" | A key-parity test for `roomBookings`, and a test that every literal `roomBookings` key used in the feature components resolves to a text |
| `docs/study-room-booking.md` | The out-of-scope note points here; gaps #12 and #13 reference this spec | — |

## Tests

The repository runs `node --test tests/*.test.ts`. There is no DOM test environment, and BL-057 adds no test library. UI behavior is therefore covered by pure functions with their own tests, plus browser checks as in BL-056.

Store and fixture tests (injected clock; `TZ=America/Los_Angeles` as in the scheduling tests):

- **Billing:** E1–E8 and E11–E13 as a table-driven test of the fixture billing function. Also 0 versus 59 seconds, and the `MOVED` versus `CHECKED_OUT` minimum.
- **Check-in:** the snapshot equals the room values at check-in; the booking becomes `CHECKED_IN`; guest count bounds; window edges (15 minutes early allowed, 16 minutes early → `TOO_EARLY`, start + 44 allowed, start + 45 → `NO_SHOW`); `checkInBlocker` for `ROOM_OCCUPIED`, `ROOM_NOT_READY` and `ROOM_UNAVAILABLE`.
- **Snapshot** (E10), **idempotency** (E9: two checkouts at different clock times return the same time and amount, and the order's room charge is unchanged).
- **Extension:** +30 and −30; non-30 step, past 23:00 and before now → `INVALID_EXTENSION`; overlap with the next `HELD` booking → `SLOT_CONFLICT`; touching boundaries allowed (half-open intervals); no money change.
- **Transfer** (E11): two rentals on one order; the old rental is `CHECKED_OUT` with `endReason: MOVED` and no minimum; the new rental copies the rate and block and carries the remaining minimum (E11–E13); occupied, not ready, maintenance or too small targets are rejected; the old room blocks check-in until ready; an overstaying guest moves with the new end at the next 30-minute mark, refused with `INVALID_TIME_RANGE` past closing and with `SLOT_CONFLICT` when a target booking overlaps the new end, both without any write.
- **Walk-in:** required name and phone; no booking; selection from the current cell; conflicts.
- **Ready:** blocked with `ORDER_UNPAID` or `ITEMS_PENDING`; allowed for a paid order; allowed right after a transfer for the moved-from rental while the order is unpaid (R16a); never set by checkout; `COMPLETED` frees the room.
- **Blocks:** intervals and labels per R18; overstay grows to now; `COMPLETED` draws nothing; guest availability has no contacts; a cell after an early checkout becomes bookable.
- **Seed:** every item of the demo table exists when the clock is inside the live window.
- **Time zones:** a check-in near 23:00 Vietnam time with the device in UTC−8.

Pure view-model tests (`rental-view.ts` and the booking-dialog helpers): `allowedActions` and blockers map to visible, enabled and disabled buttons with reason keys; status labels (D7, including "Đã trả phòng" for bookings); out-of-scope buttons always disabled with "Sắp ra mắt"; the checkout result view uses the result, never the preview (D11).

API and schema tests: every endpoint function parses with zod and honors `AbortSignal`; contract drift fails parsing; error codes map to translation keys.

Browser checks, as in BL-056: the demo seed scenario end to end; Vietnamese and English; Light and Dark; 1280×800; BL-055/056 regression (guest grid, assisted booking, list).

## Open questions

All questions answered by the owner on 2026-12-05 have moved into the decisions and rules above. The remaining items need the backend or a later backlog item:

| # | Question | Current behavior |
| --- | --- | --- |
| Q18 | How should a held booking be served when its room is occupied or not ready: check in to another room, or move the booking? | Out of scope; `checkInBlocker` explains why (R4a, G16) |

Values marked *fixture* are listed under Backend gaps for confirmation.

## Backend gaps

New gaps, continuing BL-056 gaps #1–#16. Their state on the backend of 2026-12-22 is in [Gap status](#gap-status-2026-12-22).

| # | Topic | Temporary frontend value | Needed from the backend |
| --- | --- | --- | --- |
| G1 | Expected checkout of a rental | `expectedCheckoutAt` on the fixture rental | `LUOT_THUE_PHONG` has no `gio_tra_du_kien`, although `ROOM_EXTENDED` logs old and new values and walk-ins have no booking. Add the column or define where extension is stored. |
| G2 | Readiness storage and audit | Fixture status `COMPLETED` | No column, status or audit action exists for "room ready". Add one, for example `xac_nhan_san_sang` DATETIME and `ROOM_READY_CONFIRMED`. |
| G3 | Checked-out booking display (#13) | `booking.rental.status` drives "Đã trả phòng" | Return the current rental summary on bookings; decide whether the list can filter by rental state. |
| G4 | Rental status | Derived `IN_USE` / `CHECKED_OUT` / `COMPLETED` | Confirm the derivation and the enum. |
| G5 | Order link after transfer | The order keeps its first rental | Resolve `DON_HANG.ma_luot_thue` (one rental) against several rentals per order (CL-30). |
| G6 | Ready conditions | `ORDER_UNPAID`, `ITEMS_PENDING` | Confirm the conditions and the blocker codes. |
| G7 | Check-in window | From 15 minutes early until hold expiry | Confirm the value and its configuration key. |
| G8 | Billing rounding | Whole minutes; half up, once on the total | Confirm. |
| G9 | Transfer pricing | The new rental copies the first rate and block and gets the remaining minimum; a moved-from rental has no minimum (R12, R13) | Implement the copy, the remaining minimum (`max(0, minimum − billable)` stored at transfer time) and the `MOVED` rule. Decided by the owner on 2026-12-05 (Q19): only the missing part of the minimum carries over. |
| G10 | Checkout preview | `GET …/checkout-preview` at server time | Provide it, or return the preview with the rental detail. |
| G11 | Move options | `GET …/move-options` | Provide it, so the UI does not compute availability. |
| G12 | Order DTO fields | `code`, `status`, `roomCharge`, `itemsAmount`, `paidAmount`, `total` | Confirm the fields and the order code format (`DH003`). |
| G13 | Idempotency | Checkout is idempotent by rule; the others do not retry | Idempotency keys for check-in, walk-in, extension, transfer and ready (extends #15). |
| G14 | Minimum duration source | 60 for every room (#6) | Still needed for the snapshot. |
| G15 | Rental schedule blocks (#12) | Blocks per R18 with `rentalId` | Confirm the intervals and fields. |
| G16 | Held booking blocked by its room | `checkInBlocker` on the booking DTO; no remedy | Return `checkInBlocker`, and decide how to serve such guests (Q18). |

## Live API integration (BL-057)

Status: **approved by the owner on 2026-12-22** (D22–D29); **coded on 2026-12-22, live checks not run** (see [Verification (BL-054 and BL-057 integration)](#verification-bl-054-and-bl-057-integration)). It moves check-in, walk-in, extension, transfer, checkout and the ready confirmation to HTTP, and closes BL-054 (see [Study room management](study-room-management.md#live-api-integration-bl-054)). It does not change any rule R1–R20 or decision D1–D21: where the backend differs only in a path, a field or an error code, the frontend follows the backend; where it differs in behavior, the owner decided it (D22–D29).

Sources: the backend's `main` branch at commit `97b1afc` (BL-057 merged): rental routes, request schemas, services, presenter, billing and constants; the room, rental and booking OpenAPI descriptions; the booking staff and customer presenters; the room calendar, maintenance and delete services; the order module's room-charge order. The unmerged backend payment branch (BL-060) was read for direction only; nothing below depends on it. Backlog rows BL-054 and BL-057 and the texts of UC-028, UC-029, UC-034, UC-035 and UC-036 with US-028, US-029, US-034, US-035 and US-036 (sheet of 2026-12-22).

### Switch

| # | Rule |
| --- | --- |
| N1 | **`NEXT_PUBLIC_LIVE_ROOMS` keeps one meaning: rooms, availability, bookings and now rentals (BL-054 to BL-057).** A second switch would let a live booking be checked in on the fixture, or a fixture rental appear on the live calendar: the booking DTO carries `rental.id` and the calendar carries `rentalId`, so both must come from the same backend. M3 and D41 of [Cancellation, refunds and cashier shifts](refunds-and-shifts.md) end; `withoutRentalControls` and the "check-in is not available yet" note are removed. The fixture stays the default; with the switch off nothing changes. |
| N2 | Links that select a rental require matching data sources. Fixture payment screens can still be reached through the Shift Backlog as described in N16. See [Buttons per switch combination](#buttons-per-switch-combination). |

### Endpoints

All need `sales.manage` and a staff session (`requestStaffJson`). Bodies are strict on the backend: an extra field answers `400 INVALID_INPUT`, so the API layer sends exactly the fields below.

| Frontend function | Live request | Status | Notes |
| --- | --- | --- | --- |
| `getRoomRental` | `GET /room-rentals/:id` | 200 | N4 |
| `checkInRoomBooking` | `POST /bookings/:id/check-in { guestCount }` | 201 | Path is `/bookings`, not `/room-bookings` (the comment in the API file is wrong). Needs an open shift (D22). |
| `walkInRoomRental` | `POST /room-rentals { roomId, expectedCheckoutAt, contactName, phone, guestCount }` | 201 | Needs an open shift (D22). The backend normalizes the phone; the form keeps its own check. |
| `extendRoomRental` | `POST /room-rentals/:id/extend { expectedCheckoutAt, reason? }` | 200 | `reason` 1–255 characters after trimming, sent only when filled (D23). |
| `getMoveOptions` | `GET /room-rentals/:id/move-options` | 200 | Every non-deleted room except the current one, maintenance rooms included with `ROOM_UNAVAILABLE`. |
| `moveRoomRental` | `POST /room-rentals/:id/move { roomId, reason? }` | 200 | `{ from, to }`; `reason` as for extension (D23). |
| `getCheckoutPreview` | `GET /room-rentals/:id/checkout-preview` | 200 | `409 RENTAL_NOT_IN_USE` once the rental has ended. |
| `checkOutRoomRental` | `POST /room-rentals/:id/check-out` (no body) | 200 | Replay-safe: an ended rental returns its stored result. |
| `confirmRoomReady` | `POST /room-rentals/:id/ready` (no body) | 200 | Replay-safe: a `COMPLETED` rental returns `200` without a second audit entry. |

Calls with no body send no `Content-Type` and no body (`requestStaffJson(url, 'POST')`), as `markRoomBookingNoShow` does.

### DTO mapping

| # | Rule |
| --- | --- |
| N3 | **One schema for both modes.** `roomRentalSchema`, `moveOptionsSchema`, `checkoutPreviewSchema` and `moveResultSchema` stay as they are. The backend sends a subset of the frontend enums (`readyBlockers` without `ORDER_CANCELLATION_PENDING`, `allowedActions` without `PAY`), which parses. Instants arrive with `Z`, which `z.iso.datetime({ offset: true })` accepts. |
| N4 | **`order.paymentState` is derived in the API layer** before parsing, as BL-058 does for live orders: `OPEN` → `UNPAID`, `PAID` → `PAID`, `CANCELLED` → `CANCELLED`. The backend's order has `status` only. The function is pure, lives in the rental API module and is applied to `GET`, check-in, walk-in, extension, transfer (both rentals), checkout and ready. A `paymentState` already present is kept, so the backend payment work (BL-060) can send its own later without a frontend change. |
| N5 | **No `PAY` from the backend.** The BH10 "Thanh toán", the checkout result's "Thanh toán ngay" and "Xem biên lai" stay hidden in live mode (N2), whatever the order says, because BH05 and BH06 run on the fixture. |
| N6 | **Staff booking fields.** The backend now sends `checkInBlocker`, `rental` and `CHECK_IN` on staff bookings (list, detail, create, cancel, no-show) with the fixture's values and priority (`TOO_EARLY`, `ROOM_UNAVAILABLE`, `ROOM_OCCUPIED`, `ROOM_NOT_READY`, `SLOT_CONFLICT`). The schema keeps the fields; the comments that say they exist only in the fixture are corrected. A held booking past its hold grace that is not yet `NO_SHOW` has neither `CHECK_IN` nor a blocker, so "Nhận phòng" is hidden (R4a's "hidden when neither"). |
| N7 | **Guest bookings (fixes a BL-056 regression, first code change).** Guest lookup, guest cancel and online booking responses now carry `checkInBlocker: null` and `rental: null`. `guestBookingSchema` and `onlineBookingSchema` are strict, so live parsing fails today. Both accept the two fields **only as `null` and optional** (the fixture omits them), and stay strict otherwise, so contact details, `allowedActions` or a non-null blocker or rental still fail (R19). |
| N8 | **Staff calendar.** `busyIntervals` now has `status: AWAITING_READY` with `rentalId`, and `IN_USE` rentals carry `rentalId`; `bookingId`/`bookingCode` are omitted, not null, for walk-ins. The fixture-only comment on `busyIntervalSchema` is corrected; V5 ends. A `CHECKED_IN` booking that never opened a rental appears as `kind: BOOKING, status: IN_USE` without `rentalId` and is not clickable, as today. |
| N9 | **Error details.** Live errors keep the backend's `error` object in `ApiError.details`, so `MOVE_TARGET_UNAVAILABLE` carries `details.reason` and `ROOM_NOT_READY_TO_CONFIRM` carries `details.readyBlockers`. `errorMoveReason` and `errorReadyBlockers` read `details`. The fixture's `RoomBookingError` passes the same object as `details` to `ApiError`, so both modes take one path; its own `reason` and `readyBlockers` properties are dropped if nothing else reads them. |

### Error codes (live)

`knownErrorCodes` and both locales gain the new codes. Codes the frontend already maps keep their texts.

| Code (status) | From | Frontend behavior |
| --- | --- | --- |
| `ROOM_CAPACITY_EXCEEDED` (409) | Check-in, walk-in | Was `CAPACITY_EXCEEDED` (400) in the fixture. The fixture changes to the backend code (B8 applies to rentals too). The transfer reason `CAPACITY_EXCEEDED` in move options and in `MOVE_TARGET_UNAVAILABLE` does not change. |
| `SHIFT_NOT_OPEN` (409) | Check-in, walk-in (always); transfer and checkout (only when a new order is needed, S13) | Message in the dialog's feedback line. The action next to it follows N2: the fixture "Mở ca" link, or in live mode the POS text that shifts are opened on the system. Refreshes the shift queries, as today. Check-in and walk-in: D22; the dialog keeps what was entered. |
| `RENTAL_TRANSFER_CHANGED` (409) | Any rental write while a transfer moved the stay | New. "Lượt thuê vừa thay đổi, hãy xem lại." Added to `rentalDataErrorCodes` (refresh rental, calendar and bookings). |
| `ROOM_UNAVAILABLE` (422 on check-in and walk-in) | Maintenance or deleted room | Existing text; status 422 instead of the fixture's 409 needs no change. |
| `ROOM_OCCUPIED`, `ROOM_NOT_READY`, `SLOT_CONFLICT`, `CHECK_IN_NOT_ALLOWED`, `RENTAL_NOT_IN_USE`, `MOVE_TARGET_UNAVAILABLE` (409) | As in the fixture | Unchanged (R20 refresh). |
| `INVALID_TIME_RANGE` (400) | Walk-in end not on the grid, past, after closing, or the cafe closed; transfer end after closing | Unchanged. |
| `INVALID_EXTENSION` (400), `CHECKOUT_FAILED` (409), `ROOM_NOT_READY_TO_CONFIRM` (409) | As in the fixture | Unchanged; blockers per N9. |
| `INVALID_INPUT` (400) | Body validation; transfer to the current room; a checkout or transfer charge above the storage limit | Existing generic input text. |
| `BOOKING_NOT_FOUND`, `RENTAL_NOT_FOUND`, `ROOM_NOT_FOUND` (404) | — | Unchanged. |
| `ROOM_POLICY_INVALID`, `BOOKING_POLICY_INVALID` (500) | Pricing or booking policy misconfigured | Added to the room-booking codes with the configuration message of M5. |

### Writes, retries and refresh

| # | Rule |
| --- | --- |
| N10 | **Single flight.** A synchronous guard blocks duplicate check-in, walk-in, extension, transfer, checkout and ready actions. The submit controls combine the mutation's pending state with reactive single-flight state, so reopening a dialog can clear stale errors while an outstanding action still shows as busy. The API contract has no new request ID (G13). |
| N11 | **Retries.** Checkout keeps one retry after a network error. Ready gets the same single retry (D28): backend and fixture both return the `COMPLETED` rental on a repeat. Check-in, walk-in, extension and transfer never retry. |
| N12 | **Unknown outcome** (D27). A final network error, an unparseable 2xx response or a 5xx response other than `ROOM_POLICY_INVALID` and `BOOKING_POLICY_INVALID` requests a refresh of the calendar, availability and bookings, plus the affected rental detail and transfer options when applicable. The dialog reports that a refresh was requested and asks staff to check the current state before retrying. Checkout and ready retain their single network-error retry (N11). In checkout, the write warning remains visible if the preview refresh fails, and another submission requires a valid preview. |
| N13 | **POS data.** When rooms and effective orders are live, a successful or unknown-outcome check-in, walk-in, transfer, checkout or ready requests a refresh via `orderKeys.all` (service contexts, open orders and order details). Extension refreshes rental-side data. Cache updates and invalidations apply to the issuing staff session. `orderKeys.contexts` has `staleTime: 0`. The 30-second naming cache in `orders.api.ts` can still display a just-moved rental by id until the next read. |
| N14 | **Ready after a dead end** (D24). While the backend has no payment (BL-060 unmerged), a rental ended by checkout keeps `ORDER_UNPAID` and its room stays "Chờ sẵn sàng" with no time limit: the backend blocks the room for every rental whose `readyConfirmedAt` is null, whatever the date. The calendar still accepts future bookings, but their check-in fails with `ROOM_NOT_READY` when the time comes. |
| N15 | **Checkout labels** (D29). `liveRooms` chooses the BH10 checkout label and the checkout dialog's confirm label: "Trả phòng" / "Xác nhận trả phòng" when on, "Trả phòng và thanh toán" / "Xác nhận trả và thanh toán" when off. |
| N16 | **Fixture payment and backlog links** (D29). Back and receipt completion in BH05 share `returnPath`. With effective live orders, a fixture study-room payment returns to `/portal/sales` with applicable board filters and no order or rental selection. With fixture orders it can return to fixture BH10 or to the fixture POS. When rooms alone are live it returns to the fixture POS. A fixture Shift Backlog order or payment can still open BH05 even when live-order POS payment entries are hidden. The backlog's `RENTAL` entry is plain text when rooms are live. |

### Buttons per switch combination

`liveOrders` is `liveOrdersEnabled` (BL-058). Fx = fixture. "Shown" means shown as the server's `allowedActions` decide.

| Entry | Rooms Fx · orders Fx | Rooms Fx · orders live | Rooms live · orders Fx | Rooms live · orders live |
| --- | --- | --- | --- | --- |
| BH10 rental: "Gọi món cho phòng" | Shown | Hidden (PR #31) | **Hidden** (new: a live rental cannot be ordered in the fixture POS) | Shown (opens the live POS) |
| BH10 rental: "Gia hạn", "Chuyển phòng", "Trả phòng" | Shown | Shown | Shown | Shown |
| BH10 rental: "Xác nhận phòng sẵn sàng" | Shown | Shown | Shown (disabled with `ORDER_UNPAID` until payments are live, N14) | Same |
| BH10 rental: "Thanh toán", "Thanh toán ngay", "Xem biên lai" | Shown | Shown | Hidden (N5) | Hidden (N5) |
| Shift action under `SHIFT_NOT_OPEN` (check-in, walk-in, transfer, checkout; D22) | "Mở ca" link | "Mở ca" link | Text: shifts are opened on the system | Same |
| BH10 held booking: "Nhận phòng" | Shown | Shown | Shown (new) | Shown (new) |
| BH10 held booking: "Hủy đặt phòng", "Đánh dấu không đến" | Shown | Shown | Shown | Shown |
| BH08: rental block opens BH10 | Yes | Yes | Yes (live rental) | Yes |
| BH08: "Nhận phòng" (walk-in) | Current cell only | Current cell only | Current cell (new; D25) | Same |
| BH08: "Đặt phòng hộ" | Future start | Future start | Current or future start (B6; D25) | Same |
| BH08: note "chỉ nhận khách trực tiếp" | Current-cell selection | Current-cell selection | Never (D25) | Never |
| BH10 and checkout dialog labels | "Trả phòng và thanh toán" / "Xác nhận trả và thanh toán" | Same | "Trả phòng" / "Xác nhận trả phòng" (D29) | Same |
| BH05 Back or receipt completion for a checked-out fixture room order opened from the Shift Backlog | Fixture BH10 | Sales with no selection (N16) | Fixture POS `?rental=` (N16) | Sales with no selection (N16) |
| Shift backlog `RENTAL` entry link | BH10 | BH10 | No link (N16) | No link |
| BH08Bookings: "Chi tiết" on `CHECKED_IN` opens BH10 | Yes | Yes | Yes (new; B5 ends) | Yes |
| POS: "Quay lại lượt thuê" | Shown | Hidden | Hidden (fixture rental in the POS) | **Shown** (new) |

Room ordering and "Quay lại lượt thuê" require `liveRooms === liveOrders`. Returning to BH10 from a fixture payment requires both to be off. BH10 payment and receipt entries, the fixture backlog rental link and the "Mở ca" link require fixture rooms. The POS Back to rental action uses the shared draft-discard confirmation when unsent items are present.

### Fixture versus backend

| Topic | Fixture today | Backend `97b1afc` | Kind | Resolution |
| --- | --- | --- | --- | --- |
| Check-in path | `/room-bookings/:id/check-in` (comment) | `/bookings/:id/check-in` | Path | Follow backend |
| Order `paymentState` | Present | Absent; `status` only | Field | N4 |
| `PAY` action | On checked-out rentals with due | Never | Field | N5 |
| `ORDER_CANCELLATION_PENDING` | In the enum, never sent | Not in the enum | Field | Nothing |
| Error details | Properties on the error | `details.reason`, `details.readyBlockers` | Shape | N9 |
| Capacity on check-in and walk-in | `400 CAPACITY_EXCEEDED` | `409 ROOM_CAPACITY_EXCEEDED` | Code | Fixture follows backend |
| Transfer chain race | — | `409 RENTAL_TRANSFER_CHANGED` | Code | New text, refresh |
| Policy misconfigured | — | `500 ROOM_POLICY_INVALID`, `BOOKING_POLICY_INVALID` | Code | M5 message |
| Charge above storage limit | — | `400 INVALID_INPUT` on checkout and transfer | Code | Generic text |
| Maintenance room on check-in | `409 ROOM_UNAVAILABLE` | `422 ROOM_UNAVAILABLE` | Status | Nothing |
| Guest booking DTOs | No `checkInBlocker`, `rental` | Both, always `null` | Field | N7 |
| Calendar `AWAITING_READY`, `rentalId` | Fixture only (comment) | Served | Field | N8 |
| Shift for check-in and walk-in | Not required | Required (`409 SHIFT_NOT_OPEN`) | **Behavior** | D22: follow the backend in both modes |
| Reason for extension and transfer | No field | Optional, ≤ 255 | **Behavior** | D23: optional field in both modes |
| Ready after checkout | Payments in the fixture let it pass | No payment on `main`: `ORDER_UNPAID` stays | **Behavior** | D24: no bypass |
| Current cell on BH08 in live mode | Walk-in only (D12) | Both walk-in and assisted booking accepted (B6) | **Behavior** | D25 |
| Unready rental at maintenance (UC-029) | Not listed, does not block | Same | **Behavior** (both differ from UC-029 step 2) | D26: no UI change, G17 |
| Idempotent ready | Returns the `COMPLETED` rental | Same | — | N11 |
| Check-in without an order (UC-034 step 4) | No order at check-in (R8) | Same | — | Nothing |

### Open questions (live)

None. The owner answered Q20–Q25 on 2026-12-22 (D22–D27) and added D28 and D29. Q18 (a held booking whose room is occupied or not ready) stays open and out of scope.

### Gap status (2026-12-22)

| # | State | Note |
| --- | --- | --- |
| G1 | Closed | `expectedCheckoutAt` is stored. |
| G2 | Closed | `readyConfirmedAt`, audit `ROOM_READY_CONFIRMED`. |
| G3 | Partly | Bookings carry `rental`; the list still cannot filter by rental state. |
| G4 | Closed | Same enum, derived. |
| G5 | Closed | One order per transfer chain. |
| G6 | Closed | `ORDER_UNPAID` (no active order, or any due) and `ITEMS_PENDING`; no `ORDER_CANCELLATION_PENDING`. |
| G7 | Closed | 15 minutes early (a constant) until the hold grace or the booked end. |
| G8 | Closed | Seconds dropped; half up once on the total. |
| G9 | Closed | Rate and block copied; remaining minimum carried. |
| G10, G11 | Closed | Served. |
| G12 | Partly | Fields served; `paymentState` absent (N4). |
| G13 | Open | No requestId for check-in, walk-in, extension or transfer; checkout and ready are replay-safe. |
| G14 | Closed | Room `minimumDurationMinutes` (BL-054). |
| G15 | Closed | `AWAITING_READY` with `rentalId`. |
| G16 | Open | Blocker served; how to serve such guests is still Q18. |
| New G17 | Open | The maintenance impact preview does not list rentals awaiting the ready confirmation (D26). |
| G18 of [refunds](refunds-and-shifts.md#backend-gaps) | Closed | Checkout and transfer answer `SHIFT_NOT_OPEN` only when a new order is needed; the refused checkout is rolled back, so no departure time is kept. |

### Missing design

Figma has no frame for: the reason field in extension and transfer (D23); the live shift text in the check-in, walk-in, transfer and checkout dialogs; the unknown-outcome message (N12). They reuse the existing dialog parts (feedback line, Mantine inputs). Nothing else is designed in this change.

### Impact on the code

See the [file budget](#file-budget) of the implementation plan.

### Tests and checks (live)

- Schema: guest and online bookings with `checkInBlocker: null, rental: null` parse; with a non-null value, a contact field or `allowedActions` they fail; without the fields they parse (fixture).
- API with a stubbed `fetch` (as `room-live-api.test.ts`): every function's method, path and exact body; `reason` absent when empty; no body on checkout and ready; `paymentState` derived for each status and kept when present; `ApiError.details` read for move reasons and ready blockers in both modes.
- View: the table above as a test over `visibleRentalDialogButtons` (four combinations) and the POS link rule; the PR #31 test is extended, not replaced.
- Store: capacity code; `SHIFT_NOT_OPEN` on check-in and walk-in (D22); ready replay.
- Browser, live (local backend from `main` at `97b1afc` or later, a seeded database, a shift opened through the API, with the owner's consent): check-in of a held booking, walk-in, extension with and without a reason, transfer, checkout, ready of the moved-from room, `ORDER_UNPAID` on the checked-out room, `SHIFT_NOT_OPEN` with the shift closed, guest lookup and online booking (N7). Fixture regression with both switches off.
- BL-054 criteria (see [Study room management](study-room-management.md#live-api-integration-bl-054)).

### Risks

- Live rooms on `main` today: guest lookup, guest cancel and online booking fail to parse (N7), and a rental block on BH08 opens a fixture rental with a live id. Both end with this change.
- Live rentals ended by checkout stay "Chờ sẵn sàng" until backend payments exist (N14): the room is blocked indefinitely, across days, and future bookings in it cannot be checked in (`ROOM_NOT_READY`). Use a test room priced at 0 ₫ for the ready path.
- Mixed switch combinations hide ordering or payment entries (table above).
- An unknown outcome on check-in or transfer can leave staff unsure; N12 depends on the refetch reaching the server.
- Browser checks need a running backend and a shared or local database; opening a shift there is real data.

## Implementation plan (BL-054 and BL-057 integration)

Status: **approved by the owner on 2026-12-22**, with five corrections (FORBIDDEN code, step 24, unknown outcome of checkout and ready, the live shift text, the `orderKeys` import). **Carried out on 2026-12-22; the live steps are not checked** (see [Verification (BL-054 and BL-057 integration)](#verification-bl-054-and-bl-057-integration)). One branch (`feat/bl-054-057-live-rentals`) and one pull request. Baseline before any change: `npm test` on the branch at `origin/main` `7a11b0d` runs **636 tests, 636 pass, 0 fail**.

### Feature layout

| File | Responsibility | Commit |
| --- | --- | --- |
| `room-bookings/schemas/room-booking.schema.ts` | Guest and online bookings accept `checkInBlocker` and `rental` as optional `null` only (N7); comments of N6 and N8 corrected | a, b |
| `room-bookings/schemas/room-rental.schema.ts` | Comments only: the backend now serves the contract; `PAY` and `ORDER_CANCELLATION_PENDING` are fixture-only values | b |
| `room-bookings/api/room-rentals.adapter.ts` (new) | Pure `fromLiveRental` and `fromLiveMoveResult`: derive `order.paymentState` from `status`, keep one already present (N4). No imports from React, the fixture or `env.ts` | b |
| `room-bookings/api/room-bookings.queries.ts` | `errorMoveReason` and `errorReadyBlockers` read `ApiError.details` (N9); new codes `RENTAL_TRANSFER_CHANGED`, `ROOM_POLICY_INVALID`, `BOOKING_POLICY_INVALID` and `FORBIDDEN` (M5: a 403 shows the permission text, not the generic one); `RENTAL_TRANSFER_CHANGED` joins `rentalDataErrorCodes`; pure `isUnknownOutcome(error)` (N12, D27) | b, d |
| `room-bookings/api/room-booking-store.ts` | `RoomBookingError` passes `{ reason, readyBlockers }` as `details` to `ApiError` and drops its own properties | b |
| `room-bookings/api/room-rental-store.ts` | Fixture: `SHIFT_NOT_OPEN` on check-in and walk-in (D22); `409 ROOM_CAPACITY_EXCEEDED` on check-in and walk-in; extension and transfer accept an optional `reason` and ignore it (D23) | c |
| `room-bookings/api/staff-room-rentals.api.ts` | Body types gain `reason?`; every function branches on `liveRoomsEnabled` like `staff-room-bookings.api.ts`: `requestStaffJson` with the paths and bodies of [Endpoints](#endpoints), then the adapter, then the existing schema. Empty reason is never sent | c, e |
| `room-bookings/hooks/use-room-rental-mutations.ts` | Pass `reason`; ready retries once after a network error (D28); unknown outcome refreshes rental, calendar, bookings and move options (N12); with both switches on, invalidate `orderKeys.all` (N13), imported from the orders feature's public entry `@/features/orders`: neither feature's public entry imports this hook, so the import adds no runtime cycle (orders already imports `@/features/room-bookings`); `npm test` and `npm run build` prove it | c, d, e |
| `room-bookings/rental-view.ts` | `withoutRentalControls` removed; `visibleRentalDialogButtons(rental, liveRooms, liveOrders)` applies the table of [Buttons per switch combination](#buttons-per-switch-combination); pure `checkoutLabelKeys(liveRooms)` (D29) and `walkInSelectionButtons` (D25) | e |
| `room-bookings/components/staff/rental-dialog-parts.tsx` | `ShiftClosedAction`: the fixture `OpenShiftLink`, or, when `liveRoomsEnabled`, a new `roomBookings` text that tells staff to open a shift at the counter. The POS text is not reused: it names a backlog item (D22) | c |
| `room-bookings/components/staff/check-in-dialog.tsx` | `ShiftClosedAction` under `SHIFT_NOT_OPEN`; `useSingleFlight`; unknown-outcome text | c, d |
| `room-bookings/components/staff/extend-rental-dialog.tsx`, `move-rental-dialog.tsx` | "Lý do" Textarea (D23); `useSingleFlight`; unknown-outcome text; move uses `ShiftClosedAction` | c, d |
| `room-bookings/components/staff/checkout-dialog.tsx` | `ShiftClosedAction`; `useSingleFlight`; live confirm label (D29) | d, e |
| `room-bookings/components/staff/room-rental-dialog.tsx` | Ready through `useSingleFlight`; "Xem biên lai" hidden when `liveRoomsEnabled` (N5); live checkout label | d, e |
| `room-bookings/components/staff/booking-actions-dialog.tsx` | Uses the booking buttons directly; the "not available yet" note goes | e |
| `room-bookings/components/staff/assisted-booking-dialog.tsx`, `components/booking-contact-form.tsx` | An optional `errorAction` slot next to the error line, used by the walk-in for `ShiftClosedAction` | c |
| `room-bookings/components/staff/room-schedule-page.tsx` | Walk-in passes `ShiftClosedAction` and goes through `useSingleFlight`; live: walk-in from the current cell, no `onlyWalkIn` note (D25) | c, d, e |
| `study-rooms/api/study-rooms.queries.ts` | `ROOM_POLICY_INVALID` in the room error codes | f |
| `orders/components/pos/pos-page.tsx` | "Quay lại lượt thuê" shown when `liveRoomsEnabled === liveOrdersEnabled` | g |
| `payments/payment-view.ts`, `shifts/shift-view.ts` | `returnPath` and `entryHref` take `liveRooms = liveRoomsEnabled` (N16) | g |
| `shared/config/env.ts`, `.env.example` | Comments: the switch covers BL-054 to BL-057 | e |
| `shared/i18n/locales/{vi,en}/common.json` | New error codes, reason label, unknown-outcome text, live shift text, live checkout labels | b–f |

Components and hooks do not know where data comes from; the only flag reads in components are the approved visibility and label rules (`room-rental-dialog.tsx`, `checkout-dialog.tsx`, `room-schedule-page.tsx`, `rental-dialog-parts.tsx`, `pos-page.tsx`), each delegating to a pure function where a test needs it.

### File budget

| Commit | Files changed (A = added) | New in this commit |
| --- | --- | --- |
| a · `fix(room-bookings): accept null staff fields on guest bookings (BL-056)` | `room-booking.schema.ts`, `tests/room-booking-schema.test.ts` | 2 |
| b · `feat(room-bookings): map live rental DTOs and read error details (BL-057)` | `room-rental.schema.ts`, `room-rentals.adapter.ts` (A), `room-bookings.queries.ts`, `room-booking-store.ts`, `room-booking.schema.ts`, `vi/common.json`, `en/common.json`, `tests/room-rental-api.test.ts` | 7 |
| c · `feat(room-bookings): require a shift for check-in and record move reasons (BL-057)` | `room-rental-store.ts`, `staff-room-rentals.api.ts`, `use-room-rental-mutations.ts`, `rental-dialog-parts.tsx`, `check-in-dialog.tsx`, `extend-rental-dialog.tsx`, `move-rental-dialog.tsx`, `assisted-booking-dialog.tsx`, `booking-contact-form.tsx`, `room-schedule-page.tsx`, both locales, `tests/room-rental-store.test.ts`, `tests/shift-gates.test.ts` | 12 |
| d · `fix(room-bookings): guard rental writes and refresh unknown outcomes (BL-057)` | `room-bookings.queries.ts`, `use-room-rental-mutations.ts`, `check-in-dialog.tsx`, `extend-rental-dialog.tsx`, `move-rental-dialog.tsx`, `checkout-dialog.tsx`, `room-rental-dialog.tsx`, `room-schedule-page.tsx`, both locales, `tests/room-rental-api.test.ts` | 2 |
| e · `feat(room-bookings): serve rentals from the API behind NEXT_PUBLIC_LIVE_ROOMS (BL-057)` | `staff-room-rentals.api.ts`, `use-room-rental-mutations.ts`, `rental-view.ts`, `room-rental-dialog.tsx`, `checkout-dialog.tsx`, `booking-actions-dialog.tsx`, `room-schedule-page.tsx`, `env.ts`, `.env.example`, both locales, `tests/room-rental-live-api.test.ts` (A), `tests/rental-view.test.ts`, `tests/room-booking-i18n.test.ts` (if a key list changes) | 7 |
| f · `feat(study-rooms): map the room policy error (BL-054)` | `study-rooms.queries.ts`, both locales, `tests/study-rooms-api.test.ts` (if the code list is asserted) | 2 |
| g · `feat(room-bookings): link live POS and BH10 and close fixture links (BL-057)` | `pos-page.tsx`, `payment-view.ts`, `shift-view.ts`, `tests/payment-view.test.ts`, `tests/shift-view.test.ts` | 5 |
| h · `docs(room-bookings): record the live rental integration and verification (BL-057)` | `docs/study-room-check-in-out.md`, `docs/study-room-management.md`, `docs/refunds-and-shifts.md`, `docs/pos-and-preparation.md` (the "Quay lại lượt thuê" row of the hidden-entries table) | 4 |

Distinct files against `origin/main`: **41** (27 source and configuration files, 10 test files, 4 docs), of which `room-booking-i18n.test.ts` and `study-rooms-api.test.ts` only if their assertions need it. Two files are added, none deleted. The budget is 60; nothing has to be cut. If review fixes push it near 60, the first to drop are the optional test edits and the `pos-and-preparation.md` row (a pointer from this file instead).

### Query keys and invalidation

| Key | Read by | Invalidated by |
| --- | --- | --- |
| `['private', 'room-rentals', 'detail', id]` | BH10 (30 s refetch while `IN_USE`) | Set from the answer of every rental write (both rentals on transfer); other rental details invalidated; refreshed on `rentalDataErrorCodes` and unknown outcomes |
| `['private', 'room-rentals', 'move-options' \| 'checkout-preview', id]` | Their dialogs, `staleTime 0`, `gcTime 0` | Transfer errors and unknown outcomes (move options); checkout success removes the preview |
| `['private', 'room-schedule', …]`, `['public', 'room-availability', …]` | BH08, KH08, assisted booking | Every rental write; data errors; unknown outcomes |
| `['private', 'room-bookings', …]` | List and detail | Every rental write; data errors; unknown outcomes |
| `['private', 'study-rooms', id, 'maintenance-impact']` | Maintenance dialog | Every rental write (`invalidateMaintenanceImpacts`, as today) |
| `shiftKeys.all` | Shift screen and backlog | Every rental write; `SHIFT_NOT_OPEN` |
| `orderKeys.all` (`['private', 'orders']`) | POS contexts, open orders, order details | Successful and unknown-outcome check-in, walk-in, transfer, checkout and ready when rooms and effective orders are live (N13) |

No optimistic update. Only checkout and the ready confirmation retry, once, after a network error (not after an `ApiError`). Mutations do not await refetches, as today.

### Commits

Each commit passes `npm run lint`, `npm run typecheck` and `npm test`; commit (a) stands alone so it can become a separate urgent pull request if needed. With the switch off, every commit keeps the fixture working; only (c) changes fixture behavior, and only by D22, D23 and the capacity code.

1. **(a)** Guest schemas (N7), tests for both shapes.
2. **(b)** Adapter, error details, new codes and texts; nothing is wired to HTTP yet.
3. **(c)** Fixture behavior approved by the owner: shift gate on check-in and walk-in with the shift action in the check-in dialog and the walk-in form; reason fields; capacity code.
4. **(d)** `useSingleFlight` on check-in, walk-in, extension, transfer, checkout and ready; unknown-outcome handling; ready retry.
5. **(e)** HTTP branch of the rental API; visibility and labels per switch; `withoutRentalControls` and the live check-in note removed; D25 on BH08; comments in `env.ts` and `.env.example`.
6. **(f)** BL-054 error code.
7. **(g)** POS back link; fixture links into BH10 closed in live mode.
8. **(h)** Docs: this plan's results under Verification, deviations, the hidden-entries row in `pos-and-preparation.md`.

### Unit tests (`node --test tests/*.test.ts`)

Injected clock and `TZ=America/Los_Angeles` where time matters, as the existing store tests.

New or extended:

- `room-rental-live-api.test.ts` (new; flag set before imports, `fetch` stubbed as in `room-live-api.test.ts`): for each of the nine functions the method, URL, `credentials: 'include'`, exact JSON body (no `reason` when empty, no body for checkout and ready) and the signal on reads; answers in the backend's shape (no `paymentState`; `order: null`; a `MOVED` rental; `CHECKED_OUT` with an `OPEN` order; `COMPLETED`; instants with `Z`) parse into `RoomRental`; `409 MOVE_TARGET_UNAVAILABLE` with `reason` and `409 ROOM_NOT_READY_TO_CONFIRM` with `readyBlockers` come back through `errorMoveReason` and `errorReadyBlockers`; a 2xx answer that fails parsing throws a `ZodError` that `isUnknownOutcome` recognises.
- `room-rental-api.test.ts`: adapter table (`OPEN`/`PAID`/`CANCELLED`, present `paymentState` kept, `order: null`); `isUnknownOutcome` for `TypeError`, `ZodError`, `ApiError(500)`, `ApiError(503)`, but not `ApiError(500, 'ROOM_POLICY_INVALID')`, `ApiError(500, 'BOOKING_POLICY_INVALID')` or any 4xx; every new code has a key; the unknown-outcome refresh plan (keys to invalidate) as a pure function, asserting nothing is resent; checkout and ready retry once only after a network error, never after an `ApiError`, and still refresh when the retry also fails, when a 2xx answer fails parsing, or on a 5xx; every code of `knownErrorCodes`, `FORBIDDEN` included, has a text.
- `room-booking-schema.test.ts`: guest and online bookings parse without the two fields and with both `null`; they fail with a non-null blocker or rental, with `contactName`, `phone`, `email`, `id` (guest) or `allowedActions`.
- `rental-view.test.ts`: buttons, checkout labels, current-cell walk-in buttons and the POS link rule for all four switch combinations.
- `room-rental-store.test.ts`: check-in and walk-in refused with `SHIFT_NOT_OPEN` and nothing written; capacity code; reason accepted and ignored; ready replay returns the `COMPLETED` rental.
- `shift-gates.test.ts`: S13 extended to check-in and walk-in.
- `payment-view.test.ts`, `shift-view.test.ts`: `liveRooms: true` gives the POS path and `null`.

Existing tests that change:

| File and lines | Change | Reason |
| --- | --- | --- |
| `tests/rental-view.test.ts:149–154` ("while the backend serves rooms, the BL-057 buttons are hidden …") | Removed; replaced by the four-combination test | `withoutRentalControls` is removed (N1) |
| `tests/rental-view.test.ts:166–169` (`visibleRentalDialogButtons(inUse, true, true)` → `[]`) | Expects `['orderItems', 'extend', 'move', 'checkOut']`; a case `(true, false)` expects no `orderItems` | Live rentals with live orders keep every action |
| `tests/room-rental-store.test.ts:87`, `:164` | `CAPACITY_EXCEEDED` → `ROOM_CAPACITY_EXCEEDED` | Fixture follows the backend code |
| `tests/room-rental-api.test.ts:86` (`rentalDataErrorCodes` list) | Adds `RENTAL_TRANSFER_CHANGED` | New data-changed code |
| `tests/room-rental-api.test.ts:87–88` | Unchanged assertions, now through `details` | N9 |

Unchanged on purpose: `room-rental-store.test.ts:318–320` (the transfer reason stays `CAPACITY_EXCEEDED`); `payment-view.test.ts:93–96` and `shift-view.test.ts:91` (switch off).

### Browser checks

Headless Edge through Playwright installed outside the repository, 1280×800 (390×844 for guest pages), Vietnamese first. Screenshots go to the local screenshot folder.

Fixture (switch off):

1. Scenarios 1–16 of [Verification](#verification) again.
2. `/portal/study-rooms`: list, create, edit, delete reasons, maintenance enter and exit.
3. With the shift closed (demo flag), check-in and walk-in show `SHIFT_NOT_OPEN` with "Mở ca", and the dialog keeps its values (D22).
4. Extension and transfer with and without "Lý do" (D23).

Live (`NEXT_PUBLIC_LIVE_ROOMS=true`; steps 21 and 22 also with `NEXT_PUBLIC_LIVE_ORDERS=true` and `NEXT_PUBLIC_LIVE_PREPARATION=true`):

5. Add a room; edit it; duplicate code → `ROOM_CODE_EXISTS` under the field.
6. Maintenance with held bookings: one transferred, one cancelled; manual contacts listed.
7. Maintenance refused with a guest in the room (`ROOM_IN_USE`); exit maintenance ("Mở lại").
8. Check-in of a held booking on time; BH10 shows the snapshot.
9. Check-in too early → "Nhận phòng" disabled with `TOO_EARLY`.
10. Check-in with no open shift → `SHIFT_NOT_OPEN` and the live shift text; guest count kept.
11. Check-in above capacity → `ROOM_CAPACITY_EXCEEDED`.
12. Walk-in from the current cell: both buttons enabled, no "chỉ nhận khách trực tiếp" note (D25); walk-in succeeds.
13. Extension accepted (with a reason); extension into a held booking → `SLOT_CONFLICT`.
14. Transfer to another room; then "Xác nhận phòng sẵn sàng" on the moved-from rental succeeds.
15. Change the room rate while a rental is in use, then check out: the amount uses the snapshot (E10).
16. Checkout; checkout again from a second tab → same time and amount (E9). Labels "Trả phòng" / "Xác nhận trả phòng" (D29).
17. Checked-out room with charge → ready disabled with "Chưa thu tiền" (`ORDER_UNPAID`); no "Thanh toán" or "Xem biên lai".
18. Ready after checkout on a test room priced at 0 ₫ (no due) succeeds; the block disappears.
19. A room in maintenance: no booking, no check-in, no walk-in, and disabled in move options.
20. With effective live orders, open a fixture room payment from the Shift Backlog. Back and receipt completion return to sales without selecting a rental or order. With fixture orders and live rooms, the same payment returns to fixture POS. With both on fixtures, a checked-out rental can return to BH10 (N16).
21. Both order switches on: "Gọi món cho phòng" opens the live POS for the rental; "Quay lại lượt thuê" returns to BH10 on the same rental.
22. Both order switches on: after transfer the POS lists the new room's rental.
23. Guest pages: online booking with the code, lookup, cancel (N7).
24. An account with `rooms.manage` but without `sales.manage`: `/portal/study-room-bookings` is refused by the portal's navigation permission (as for any `sales.manage` page); `/portal/study-rooms` still works; a rental request sent with that session (for example `GET /room-rentals/:id`) answers `403 FORBIDDEN`, which the room-booking error mapper turns into the permission text.
25. English; Dark scheme for BH08, BH10 and the sub-dialogs; no console errors besides `favicon.ico`.

### Data and environment for the live checks

The owner prepares (the backend repository is not touched by the agent):

- A backend built from `main` at `97b1afc` or later, with migrations applied up to `202612200001_room_rental_ready_confirmed` (adds `room_rentals.ready_confirmed_at`), on a local or test database, not a shared production one.
- An email setup on the backend that delivers codes (or a way to read them) for step 23.
- Accounts: one with `sales.manage` and one with `rooms.manage` only (one account may hold both, but step 24 needs one without `sales.manage`).
- One open cashier shift (opened through the API with the owner's consent), and a way to close it for step 10.
- At least three active rooms: one test room priced at 0 ₫ (step 18), one with capacity for the over-capacity check, one free as a transfer target; a held booking whose start is within 15 minutes for step 8 and one starting later for step 9.
- The frontend `.env.local` with `NEXT_PUBLIC_API_BASE_URL` and the switches; the same-origin proxy of `.env.example` if the backend's `CORS_ORIGIN` does not allow the dev server.

### Risks and limits (plan)

- Without backend payments the live ready path works only for moved-from rentals and zero-due stays (N14); rooms used in steps 16–17 stay blocked indefinitely on that database.
- Step 10 and step 24 need shift and account changes on the backend database; they are real data.
- `isUnknownOutcome` treats a 2xx parse failure as unknown; if the backend shape drifts, every rental write shows the unknown-outcome text until the schema is fixed. The unit tests pin the current shape.
- The 30-second naming cache of live orders (N13) may show a just-moved rental by id for up to 30 seconds.
- Mixed switch combinations are supported but lose entries; the browser checks cover both-off, rooms-only and all-on, not rooms-off with live orders beyond the existing PR #31 check.
- No DOM test environment: component behavior (single flight, kept form values, focus) is verified in the browser only.

## Verification

- `npm run lint`, `npm run typecheck`, `npm test` (138 tests; BL-057 adds `tests/room-rental-schema.test.ts`, `tests/room-rental-billing.test.ts`, `tests/room-rental-store.test.ts`, `tests/room-rental-api.test.ts`, `tests/rental-view.test.ts` and `tests/room-booking-i18n.test.ts`, and extends `tests/room-schedule.test.ts` and `tests/room-booking-store.test.ts`) and `npm run build` pass. The store and scheduling tests run with `TZ=America/Los_Angeles`.
- Browser checks: dev server, headless Edge driven by Playwright, 1280×800 for staff and 390×844 for guests. The clock is fixed with Playwright `page.clock.install` at 10:10 Asia/Ho_Chi_Minh, with timers running, so the live demo seed exists whatever the real time is; `page.clock.setSystemTime` moves it for the time-dependent cases. `GET /auth/session` is answered by `page.route`. No application code was changed for the checks.

| # | Scenario | Result |
| --- | --- | --- |
| 1 | BH08: P02 "DP015 · Đang dùng", P04 and P05 "Chờ sẵn sàng", P07 held, P08 free with the current-cell marker | Pass |
| 2 | P07 BH10 → "Nhận phòng" → 5 guests → BH10 in use; grid "DP016 · Đang dùng"; list "Đã nhận phòng" | Pass |
| 3 | P02 extension to 12:30 into a held booking → `SLOT_CONFLICT` in the feedback line; −30 and confirm → block ends 12:00 | Pass |
| 4 | P02 transfer to P08: P02 "Chờ sẵn sàng", P08 in use; the P02 rental reads "Đã chuyển phòng · Chờ sẵn sàng" on order DH003 and can be confirmed ready at once although the order is unpaid (R16a); its block disappears | Pass |
| 5 | P08 checkout: preview with "Lượt này 15.000 ₫ …", confirmation → checked-out BH10 with the order's room charge 60,000 ₫ and ready disabled "Chưa thu tiền" | Pass after fixes (D18) |
| 6 | P05 ready → block disappears; P04 stays disabled | Pass |
| 7 | Walk-in on P09 from the current cell: "Đặt phòng hộ" disabled, "Nhận phòng" enabled, BH09 without email, estimate 100,000 ₫ → "Đang dùng" | Pass after fixes (D14, D19) |
| 8 | A held booking at 12:00 in P04 (not ready), clock at 11:50 → "Nhận phòng" disabled with "Phòng chưa được xác nhận sẵn sàng." | Pass |
| 9 | Enter right after the checkout dialog opens does not check out; Escape in the check-in, extension, checkout and cancel dialogs keeps BH10 and returns focus to the opening button | Pass after fixes (D15) |
| 10 | Preview "Giờ trả thực tế" moves from 10:10 to 10:11 after 30 seconds | Pass |
| 11 | P02 after its expected end (clock 11:40) → "Quá giờ dự kiến" | Pass |
| 12 | English: nothing overflows the 480px check-in, extension, transfer and checkout dialogs or the 560px BH10; Dark scheme for BH08 and BH10 | Pass |
| 13 | BH10 (rental in use, checked out, moved, held booking) fits 1280×800 without scrolling (D16) | Pass |
| 14 | BL-055/056 regression: guest grid at 390×844 without current cells or horizontal overflow; online booking with OTP; assisted booking with email; cancel; no-show; list status filter, search and detail | Pass |
| 15 | BL-054 `/portal/study-rooms` renders | Pass |
| 16 | No console errors other than the pre-existing missing `favicon.ico` | Pass |

- Not checked: the checkout retry after a network error (the fixture cannot produce one, and the checked-out BH10 has no checkout button; the stored-result rule R15 is covered by store tests); the "Quá giờ dự kiến" badge color in Dark (checked in Light only); real touch and drag input on the grid (clicks only).

## Verification (BL-054 and BL-057 integration)

Run on 2026-12-22 on `feat/bl-054-057-live-rentals`, after commit (g); brought up to date after the review fixes (the late-result fix and the full fixture regression below).

### Commands

| Command | Result |
| --- | --- |
| `npm run lint` | Pass (after every commit) |
| `npm run typecheck` | Pass (after every commit) |
| `npm test` | **657 tests, 657 pass, 0 fail** (baseline 636; +21) |
| `npm run build`, `NEXT_PUBLIC_LIVE_ROOMS=false` | Pass; lists `/portal/study-rooms`, `/portal/study-room-bookings`, `/rooms`, `/bookings` |
| `npm run build`, `NEXT_PUBLIC_LIVE_ROOMS=true` | Pass; same routes |
| `npm run build`, rooms, orders and preparation switches all `true` | Pass (again after the review fixes, as was the build with the rooms switch off); same routes. The `@/features/orders` import in the rental mutations adds no runtime cycle: neither feature's public entry imports that hook, and the build and tests load it |

New or changed tests: `room-booking-schema.test.ts` (N7), `room-rental-api.test.ts` (adapter, error details, new codes, D23 trimming, unknown outcome, retry rule, refresh keys), `room-rental-live-api.test.ts` (new: the nine live calls, bodies, signal, backend shapes, error details, parse failure), `room-rental-store.test.ts` (capacity code, D23, D28 replay; error details read from `details`), `shift-gates.test.ts` (D22), `rental-view.test.ts` (four switch combinations, D29 labels, D25), `room-booking-i18n.test.ts` (live texts; the removed note), `rental-view.test.ts` again (the result gate of late write results), `study-rooms-api.test.ts` (`ROOM_POLICY_INVALID`), `payment-view.test.ts` and `shift-view.test.ts` (N16).

### Browser checks, fixture (switch off)

Dev server, headless Edge through Playwright installed outside the repository, 1280×800 (guest pages 390×844). Clock installed at 10:10 Asia/Ho_Chi_Minh on 2026-12-22; `GET /auth/session` answered by `page.route`; the shift demo flag set in session storage. No application code was changed for the checks.

| # | Scenario | Result |
| --- | --- | --- |
| F1 | BH08 demo seed; current cell of P09: "Nhận phòng" enabled, "Đặt phòng hộ" disabled, the walk-in-only note shown (fixture keeps D25's old behavior) | Pass |
| F2 | DP016 check-in with 5 guests, confirm double-clicked → one rental, BH10 in use, toast "Đã nhận phòng · P07" (N10) | Pass |
| F3a | Shift closed: check-in → "Chưa mở ca quầy…" with the "Mở ca" link; the guest count (3) is kept (D22) | Pass |
| F3b | Shift closed: walk-in from the current cell → same message and link next to the form error; name and phone kept (D22) | Pass |
| F4a | Extension with a reason ("Lý do (không bắt buộc)") accepted (D23) | Pass |
| F4b | Transfer without a reason: P08 listed as "Không đủ chỗ" for 5 guests; P09 accepted (D23) | Pass |
| F5 | Fixture labels "Trả phòng và thanh toán" / "Xác nhận trả và thanh toán"; after checkout "Thanh toán ngay" (D29, fixture unchanged) | Pass |
| F6 | English and Dark: the extension dialog with the reason field fits 480px | Pass |
| F7 | `/portal/study-rooms` renders the room list | Pass |
| F8 | Guest `/rooms` and `/bookings` at 390×844 without horizontal overflow | Pass |
| — | Console errors besides `favicon.ico` | None |

### Late write results (review fix)

Commit (d) moved the rental forms from `mutate(…, { onSuccess })` to `mutateAsync(…).then(onDone)`, so a result that came back after its dialog closed still ran that dialog's callback. A result gate (`createResultGate` in `rental-view.ts`, `useResultGate` in `rental-dialog-parts.tsx`) now drops the dialog's own callbacks once what sent the write is closed or shows another rental; the mutation's cache refresh still runs, and the click guard is unchanged (commit `fix(room-bookings): ignore late rental results after the dialog closes (BL-057)`; the comment and status tidy-up after review is a separate `chore` commit). Reproduced in the browser with a paused clock (the fixture answers after 250 ms):

| Case | Before the fix | After the fix |
| --- | --- | --- |
| Checkout of P02 confirmed, dialogs closed, DP016 opened before the answer | BH10 of P02 reopened on top of DP016 | DP016 stays; P02 shows "Chờ sẵn sàng" |
| Extension of P02 sent, dialogs closed, DP016 opened | BH10 of P02 reopened on top of DP016 | DP016 stays; the P02 block ends at 13:00 |
| Ready of P05 sent, BH10 closed, P04 opened | The dialog switched to P05 | P04 stays; the P05 block is gone |
| Walk-in on P09 sent, form closed, P11 selected | Selection cleared and BH10 of P09 opened | The P11 selection stays, no dialog; the walk-in block appears |

### Fixture regression (review)

Same setup as above (switch off, 1280×800 unless stated). The steps cover scenarios 1–16 of [Browser checks](#browser-checks) that the changed code touches, and step 2 of the plan (`/portal/study-rooms`). Each check starts from a fresh fixture. No application bug was found; the whole set passed twice in a row.

| # | Scenario | Result |
| --- | --- | --- |
| R1 | Extension of P02 into a booking held at 12:00 → "Khung giờ vừa có người đặt. Chọn khung giờ khác." (`SLOT_CONFLICT`); back to 12:00 → accepted | Pass |
| R2 | Ready: P04 (unpaid) disabled with "Xác nhận phòng sẵn sàng: Chưa thu tiền"; P05 confirmed, its block disappears | Pass |
| R3 | Transfer P02 → P08; the old rental reads "Đã chuyển phòng · Chờ sẵn sàng" and is confirmed ready | Pass |
| R4 | Transfer, then checkout of P08 ten minutes later: the "Lượt này" part, BH10 "Đã trả · Chờ thanh toán" with ready disabled; the preview's checkout time moves (10:20 → 10:21) | Pass |
| R5 | Walk-in from the current cell of P09: no email field, estimate 100.000 ₫, block "Đang dùng" | Pass |
| R6 | Clock at 11:40: P02 shows "Quá giờ dự kiến" | Pass |
| R7 | Enter right after the checkout dialog opens does not check out; Escape closes only the sub-dialog of checkout, extension and transfer (after typing a reason and pressing Enter in it) and returns focus to the button that opened it; BH10 stays open | Pass |
| R8 | BH10 fits 1280×800 without scrolling: in use, checked out, moved, held booking | Pass |
| R9 | English and Dark: the transfer dialog with the reason field is 480px wide, nothing overflows | Pass |
| R10 | Assisted booking on P08 (14:00–15:00, with email), then "Hủy đặt phòng" with the reason "Khách báo hủy" | Pass |
| R11 | "Đánh dấu không đến" on DP016 once its 45-minute hold has run out (10:45, before the sweep) | Pass |
| R12 | Booking list: search "DP015", "Chi tiết" opens BH10 of the checked-in booking | Pass |
| R13 | Guest at 390×844: online booking of P09 tomorrow 15:00 with OTP, lookup by email, cancellation; no horizontal overflow | Pass |
| R14 | `/portal/study-rooms`: add T99, duplicate code refused, edit, delete of P01 refused ("Phòng còn lịch đặt chưa diễn ra nên không thể xóa."), delete of T99, maintenance of P01 with its three held bookings cancelled, then back in service | Pass |
| — | Console errors besides `favicon.ico` | None |

Notes on the fixture, not bugs: a guest whose phone number already holds a booking at that time gets `CUSTOMER_BOOKING_CONFLICT`; a same-day booking at 15:00 is past the online cancellation deadline at 10:10; one verification code per email per minute; a reload resets the fixture.

### Browser checks, live

**Not checked.** `GET http://localhost:4000/api/v1/health` did not answer (connection refused), so steps 5–25 of [Browser checks](#browser-checks) were not run, and no backend was started or simulated in their place. The live paths are covered by `room-rental-live-api.test.ts` (paths, methods, bodies, answers in the backend's shape, error details) and by the switch-combination tests. Before any live write, the owner must say which database is used (a shared database stays read-only).

Also not checked: the network-error retry of checkout and ready in a browser (the fixture cannot fail a request; the rule is unit-tested); step 24 (an account with `rooms.manage` only) needs a live session. The health check was tried again after the review fixes and still did not answer.

### PR #32 review verification

- `npm run lint`, `npm run typecheck` and `npm test` passed. The test suite ran 667 tests with no failures. The production build passed with the default flags and again with rooms, orders and preparation enabled.
- `node tests/e2e/bl-057-review.e2e.mjs` runs against the default production build using Edge, a stubbed staff session and the browser fixture. It covers busy indicators across dialog resets for walk-in, assisted booking and BH10 ready. It also checks the POS back action with an empty draft, an unsent draft and an in-flight submission. Set `BL057_BROWSER_CHANNEL=chrome` to use an installed Chrome.
- Headless Edge with all three live flags and stubbed responses confirmed that a checkout write returning 503 keeps its warning when the next preview returns `RENTAL_NOT_IN_USE`. Retry reads the preview without another write. In the same build, payment Back for a checked-out fixture rental, receipt completion, and Back from an in-use payment opened via the fixture Shift Backlog all return to neutral sales.
- The local backend health endpoint did not respond. Real-backend smoke testing remains pending.

### Deviations (BL-054 and BL-057 integration)

| Item | Plan | Done | Reason |
| --- | --- | --- | --- |
| Commit (c) message | `feat(room-bookings): require a shift for check-in and record move reasons (BL-057)` | `feat(room-bookings): gate check-in on the shift and add change reasons (BL-057)` | Same content; the reason covers extension as well as transfer. Not rewritten, to avoid a history rewrite |
| `tests/room-rental-store.test.ts` in (b) | Planned in (c) | Also in (b) | Its `rejectsWith` helper read `error.reason`; it reads `error.details` since `RoomBookingError` passes them (N9). No new file |
| `tests/room-rental-api.test.ts` in (c) | Planned in (b) and (d) | Also in (c) | Test of `withOptionalReason` (D23). No new file |
| Adapter location (N4) | N4 says "the rental API module" | `room-rentals.adapter.ts`, as the [Feature layout](#feature-layout) names it | The layout is the later, approved text; the adapter stays pure and testable |
| Live shift text (table "Error codes (live)") | "the POS text that shifts are opened on the system" | New `roomBookings.rental.shiftClosedLive` | Owner's correction 4: the POS text names a backlog item |
| POS link rule test | `rental-view.test.ts` | Covered by the `orderItems` rule of the four-combination test (`liveRooms === liveOrders`); `pos-page.tsx` applies the same comparison inline | A component-only rule; a separate helper would need an export from the room-bookings public entry (one more file) |
| Unknown outcome (N12) | — | Any non-API error other than an abort counts (network `TypeError`, `ZodError`, `SyntaxError` of a non-JSON 2xx); retry only after a `TypeError` | Matches D27 and correction 3; an `ApiError` is never retried |
| `ROOM_POLICY_INVALID` and `BOOKING_POLICY_INVALID` texts | — | Room-booking texts end "Báo cho quản trị viên hệ thống.", like the existing study-room text | Consistent wording |

No backend difference in paths, fields or codes was found against `97b1afc`; nothing was changed in the backend.

### Remaining gaps

- **BL-060 (backend payments).** A checked-out rental with a charge keeps `ORDER_UNPAID`; its room stays "Chờ sẵn sàng" and a later check-in there fails with `ROOM_NOT_READY` (N14). Payment and receipt entries stay hidden in live mode (N5).
- **BL-063 shift screen** still runs on the fixture: in live mode `SHIFT_NOT_OPEN` shows a text, not the "Mở ca" link; shifts are opened through the API.
- **G17** (unready rentals at maintenance, D26), **Q18** and **BL-040** stay open as recorded above.
- The live browser checks (steps 5–25) are still to be run against a local backend with the owner's database choice.
