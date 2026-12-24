# POS ordering and preparation queue (BL-058, BL-059)

Status: **implemented on the fixture adapter (2026-12-07); review follow-up of PR #13 applied (2026-12-09, see [Review follow-up](#review-follow-up-pr-13)).** The specification was approved by the owner on 2026-12-07 with the answers to Q1–Q11, and the [implementation plan](#implementation-plan) was approved the same day with four adjustments (a separate room-rentals commit, the R8a lock while a line change is in flight, the commit pattern sentence, and no browser-test dependency). See [Verification](#verification) and [Deviations](#deviations). POS and BH04 use local fixture data by default. Set `NEXT_PUBLIC_LIVE_ORDERS=true` to serve the shift gate, menu, contexts and order entry from the API (see [Live order entry](#live-order-entry-bl-058)). Set `NEXT_PUBLIC_LIVE_PREPARATION=true` and configure `NEXT_PUBLIC_API_BASE_URL` to connect BH04 to the live preparation API for integration testing. Values marked *fixture* are temporary frontend values that the backend must confirm (see [Backend gaps](#backend-gaps)).

## Scope

| Backlog | Use cases | Acceptance criteria (backlog) |
| --- | --- | --- |
| BL-058 · POS and context-based add-on ordering (US/UC-037, 038, 039, 041, 036, 040; forms BM22, BM23, BM24; rules QD46–QD53) | UC-037 enter an order at the counter by service type; UC-038 add to or edit an unpaid order | "No duplicate open order; adding items after payment creates a new order." |
| BL-059 · Preparation queue and wait warning (US/UC-039, 040; form BM23; rules QD49, QD50) | UC-039 track and complete preparation; UC-040 track and warn about long waits | "No negative numbers, no 'Delivered'; payment does not complete preparation." |

BL-058 also lists UC-041 (cash payment) and UC-036 (checkout). This spec covers only their order-side boundary: the amounts an order carries and its read-only payment state. Payment belongs to BL-060, and checkout was delivered in BL-057.

In scope:

1. **POS screen** at `/portal/sales`. Staff choose the service type: at a table (pick a table), study room (pick a rental in use), or takeaway (no table or room; always a separate order). They add menu items with quantities and notes, then confirm.
2. **Find or create the open order.** A table or rental has at most one unpaid order. Confirming adds lines to it, or creates one if none exists. Takeaway always creates a new order.
3. **Price snapshot per line** at confirmation. Adding items later keeps old lines at their old prices and snapshots new lines at the current price. Out-of-stock and discontinued items cannot be ordered.
4. **Add-on after payment** creates a new order for the same context (UC-038 A05–A06).
4a. **Reduce or remove the unprepared part** of a sent line while the order is unpaid (UC-038, R8a). An increase is always a new line. *BL-062 replaced this with a cancellation that needs a reason (implemented 2026-12-19); see [Cancellation, refunds and cashier shifts](refunds-and-shifts.md), rule X7.*
5. **Order display** of item amount, event surcharges, room charge, total and paid state (read-only; BL-060 collects).
6. **Shift gate.** Confirming requires the permission, an open cashier shift, and the required context. When something is missing, the UI shows why and does not confirm (UC-037 A07–A08). A "no open shift" state can be shown with the fixture.
7. **Preparation queue** at `/portal/preparation`. Orders that still have lines to prepare are listed with location, counts and wait time. Each line shows ordered / prepared / cancelled / remaining. Staff complete a line, part of a line, or "all remaining" of the selected order. Repeated operations do not change the counts (R15). An order leaves the queue when nothing remains to prepare.
8. **Wait warning** from a configured threshold (`NGUONG_CHO_MON_PHUT`).
9. **BH10 integration** (BL-057). "Gọi món cho phòng" in the in-use rental dialog becomes active and opens the POS with that rental as context. The rental's order is the same order that BL-057 uses for the room charge (CL-30). The order uses the same in-memory fixture state as the rental store.

Out of scope:

- Payment, receipts, the customer-facing screen and reconciliation (BL-060, BL-061). "Thanh toán" and "Xem thanh toán" stay disabled with "Sắp ra mắt". *Since BL-060 they are enabled; see [Payment, receipts and customer display](payment-and-receipts.md).*
- Changes to lines already prepared or already paid: adjustment, item cancellation and refunds (BL-062, UC-045–047). The cancelled count is displayed read-only and is never written by BL-058 (D13). *BL-062 writes it (implemented 2026-12-19); see [Cancellation, refunds and cashier shifts](refunds-and-shifts.md).*
- Event surcharge creation and event check-in from the POS ("Check-in · 2 khách", "Thêm phụ thu", "Sửa phụ thu"; BH03CheckIn). Surcharges already assigned to an order are displayed.
- Menu, area and table management (BL-044, BL-045), the table board with "Kết thúc phục vụ" (BH02, UC-011; D15), and opening and closing shifts (BL-063, BH01, BH11).
- Configuration screens (BL-040, paused), authentication (BL-042, paused) and the real backend.

## Sources

- The backlog rows BL-058 and BL-059, and the related rows BL-040, BL-042, BL-044, BL-045, BL-057, BL-060, BL-062 and BL-063. The backlog cites forms BM22–BM24 and rules QD46–QD53, but their texts are not part of the available material. This specification cites UC, ERD and class-diagram statements instead.
- UC-037 activity (A01–A19) and sequence diagrams, both citing QD48 and QD49.
- UC-038 activity (A01–A15) and sequence diagrams, citing QD48–QD50.
- UC-039 activity (A01–A16) and sequence diagrams, citing QD49 and QD50.
- UC-041 activity (A01–A17) and sequence diagrams, read for the payment boundary: three revenue sources per order, and payment that leaves preparation and table or room usage unchanged.
- UC-036 activity and sequence diagrams, read for the room-charge boundary (see [study-room-check-in-out.md](study-room-check-in-out.md)).
- The POS use case diagram, which lists four use cases for the actor NVBH: "Nhập đơn tại quầy theo hình thức phục vụ" (UC-037), "Gọi thêm và chỉnh sửa đơn chưa thanh toán" (UC-038), "Theo dõi và hoàn tất chế biến" (UC-039) and "Theo dõi và cảnh báo món chờ lâu" (UC-040). UC-040 has no sequence or activity diagram; its behavior comes from this diagram, the backlog and the ERD configuration key.
- The area and table use case diagram: "Quản lý khu vực", "Quản lý danh sách bàn" (Admin) and "Kết thúc sử dụng bàn" (NVBH).
- ERD v4: tables `DON_HANG`, `CHI_TIET_DON`, `MON`, `DANH_MUC`, `BAN`, `KHU_VUC`, `LUOT_THUE_PHONG`, `KHOAN_PHU_THU`, `CA_QUAY`, `NHAT_KY` and `CAU_HINH_HE_THONG`; design notes 5–7; change log CL-24, CL-25 and CL-30; audit actions `ORDER_CREATED`, `ORDER_ITEMS_CHANGED`, `ITEM_PREPARED`, `ITEM_CANCELLED`, `TABLE_RELEASED`, `SURCHARGE_ASSIGNED`.
- Class diagram v3: `DonHang.themMon(mon, sl)`, `ganPhuThu(k)`, `ganTienPhong(l)`, `tinhTong()`; `ChiTietDon.soCon()`, `danhDauDaLam(sl)`, `thoiGianCho()`; enumerations `HinhThucPhucVu {TaiBan, PhongHoc, MangDi}`, `TrangThaiDon {Mo, DaThu, DaHuy}`, `TrangThaiMon {DangBan, HetHang, NgungBan}`, `TinhTrangBan {Trong, DangPhucVu}`.
- Backend data model names, for English field names and enums: `Order`, `OrderItem`, `MenuItem`, `MenuCategory`, `DiningTable`, `ServiceArea`, `CashierShift`, `EventSurcharge`, `SystemSetting`.
- The Figma prototype (see [Design references](#design-references)).
- [Study room check-in, extension, transfer and checkout](study-room-check-in-out.md) (BL-057): the shared rental and order fixture, decision D8, rule R8, R16 and gaps G5 and G12.
- Owner decisions of 2026-12-07: approval of the scope and the answers to Q1–Q11 (now under [Decisions](#decisions)).

### Data model facts that shape this spec

- `DON_HANG`: `ma_ca` (the shift the order was created in), `hinh_thuc_phuc_vu` `TaiBan | PhongHoc | MangDi`, `ma_ban` NULL, `ma_luot_thue` NULL, `trang_thai` `Mo | DaThu | DaHuy`, `tong_tien`, `ngay_tao`. A CHECK requires exactly the table for `TaiBan`, exactly the rental for `PhongHoc`, and neither for `MangDi`. There is **no** guest count, order note or takeaway tag column.
- `CHI_TIET_DON`: `so_luong`, `so_da_lam`, `so_huy`, `don_gia` (price snapshot, note 6), `ghi_chu`, `ngay_tao`. CHECK `so_da_lam + so_huy <= so_luong`, so remaining = `so_luong − so_da_lam − so_huy` is never negative. There is no line status column; status is derived.
- CL-24: an order may have no lines, because an order with only a surcharge or a room charge is valid (UC-037 note).
- CL-25: a rental can have several orders (D1, D2). The source order of a revenue item is `COALESCE(PHAN_BO_THU.ma_don, KHOAN_PHU_THU.ma_don, LUOT_THUE_PHONG.ma_don_tien_phong)` (note 7).
- CL-30: after a transfer, one order carries the room charges of several rentals.
- `KHOAN_PHU_THU`: `ma_dot` UNIQUE NOT NULL (one event check-in), `ma_don` NULL, `don_gia`, `thanh_tien`. A surcharge always comes from an event check-in (`SURCHARGE_ASSIGNED`).
- `MON.trang_thai` `DangBan | HetHang | NgungBan`; `BAN.trang_thai` `HoatDong | NgungSuDung` and `tinh_trang` `Trong | DangPhucVu`; `KHU_VUC.loai` `Thuong | Acoustic`.
- `CAU_HINH_HE_THONG` key `NGUONG_CHO_MON_PHUT`, default **15**: "Ngưỡng cảnh báo món chờ lâu".
- Audit payloads: `ORDER_CREATED { hinh_thuc_phuc_vu }`; `ORDER_ITEMS_CHANGED { thay_doi: [{ ma_chi_tiet, truoc, sau }] }`; `ITEM_PREPARED { so_luong }` per line; `ITEM_CANCELLED` refers to `YEU_CAU_HUY` (a cancellation request, BL-062).

## Routes and permission

| Route | Who | Screens |
| --- | --- | --- |
| `/portal/sales` | Staff, `sales.manage` | BH03Context (service type and context), BH03 (menu and order), BH03Options (item options) |
| `/portal/sales?rental=<id>` | Staff, `sales.manage` | BH03 for a study room rental, opened from BH10 ("Gọi món cho phòng") |
| `/portal/preparation` | Staff, `sales.manage` | BH04 queue and detail |

The navigation already lists both destinations with `sales.manage`. Static routes replace the `/portal/[section]` placeholders. The context lives in the URL (`?table=<id>`, `?rental=<id>`, `?order=<id>` for a takeaway order after creation; *proposal*), so a reload or Back restores it. Takeaway has no URL context until its order exists.

The UC-039 actor is "Nhân viên bán hàng thực hiện pha chế": the preparation queue uses the same role and permission as the POS (gap G15).

## Design references

Figma file: https://www.figma.com/design/uFGpsRjt8VmGoUInMn4XNA, page "Cafe · Prototype · Bán hàng & Phòng học", and the page "Cafe · Components · Bán hàng & Phòng học". Texts were read from an export of the file; screenshots were not checked.

| Screen | Node | Content read | Planned component |
| --- | --- | --- | --- |
| BH03Context · Nhập đơn tại quầy (640px dialog) | `9356:5475` | "Hình thức phục vụ": Tại bàn / Phòng học / Mang đi. Table picker "Bàn B01…B36"; rental picker "Chọn lượt thuê đang sử dụng" with "DP001 · Phòng Mộc" rows (non-usable rows disabled); "Mang đi · Thanh toán ngay tại quầy". Footer: Đóng, "Tiếp tục đơn tại bàn" / "Tiếp tục đơn phòng" (disabled until chosen) / "Tạo đơn mang đi" | `ServiceContextDialog` |
| BH03 · Màn chính · 4 trạng thái | `8683:2492` | Page header "Nhập đơn tại quầy" with context ("DH001 · 2 khách · Chưa thanh toán"). Left: `MenuBrowser`. Right, 320px cart: title "Đơn tại bàn · B01", "DH001 · 3 phần", lines with name, amount, note, −/qty/+, edit and remove; surcharge buttons; totals "Tiền món", "Acoustic · 2 × 30.000", "Tổng phải trả"; button "Xác nhận gọi món"; caption "Phụ thu Acoustic theo lượt check-in." | `PosPage`, `OrderPanel`, `OrderLineEditor`, `OrderTotals` |
| State/BH03Counter (takeaway) | `8813:309615` | "Đơn mang đi", "DH128 · 2 phần", "Chưa gửi: 2", "Tổng phải trả", "Xác nhận đơn" (default and Disabled variants) | `OrderPanel` takeaway state |
| State/BH10Order, State/BH10OrderExtended | `8813:423806`, `8813:433476` | Header "Nhập đơn tại quầy · DP001 · Đơn phòng DH003" (and "Đã gia hạn"); "Đơn phòng · Mộc"; "Tiền món"; "Xác nhận gọi món"; "Quay lại lượt thuê" | `OrderPanel` room state, back link to BH10 |
| Cafe/POS/MenuBrowser, View=Popular and View=C0…C11 | `8732:10311` | Category rail "DANH MỤC": Hay gọi, Cà phê, Trà trái cây, Trà sữa, Matcha & cacao, Nước ép, Sinh tố, Đá xay, Soda & nước, Bánh ngọt, Bánh mì & mặn, Ăn nhẹ, Món chính. Search field. Group title "Hay gọi · 12 món · Cuộn xem thêm". Product grid | `MenuBrowser` |
| Cafe/POS/ProductCard, Availability=Available / SoldOut | `8731:10152`, `8731:10158` | Name, price, "+"; sold-out variant shows "Hết hàng" instead of "+" | `ProductCard` |
| BH03Options · Tùy chọn món (640px) | `9411:142` | "Tùy chọn món · Cà phê sữa"; TextArea "Ghi chú chế biến"; ice chips "Ít đá", "Không đá", "Bình thường"; "Áp dụng" | `ItemOptionsDialog` (writes the line note) |
| BH04 · Theo dõi chế biến · Danh sách và chi tiết | `8683:2616` | Header "Theo dõi chế biến". Queue (344px): tabs "Chưa làm" / "Đã làm (12)", search, "Tất cả vị trí", "Cũ nhất trước"; cards; empty state "Không có đơn phù hợp · Đổi tab hoặc xóa điều kiện tìm kiếm. · Xóa bộ lọc"; "Đang tải đơn…"; error "Không tải được danh sách đơn · Kiểm tra kết nối rồi thử lại. Đơn đang chọn được giữ nguyên. · Thử lại"; "Chọn đơn để xem chi tiết" | `PreparationPage`, `PreparationQueue` |
| Cafe/POS/PreparationOrder (card, 342×84) | `8920:3230` | "DH001", "Bàn B01", "1 chưa làm · 2 đã làm", clock icon "Deadline 20:50 · Quá hạn"; other instances "Chờ lâu nhất 05:20"; selected marker | `PreparationOrderCard` |
| Cafe/POS/PreparationDetail/DH001 (648px) | `8929:141322` | "DH001 · Bàn B01", "Xem đơn"; "Gửi lúc 20:42:00 · Deadline 20:50 · Quá hạn"; order note; table "Món / SL / Trạng thái / Thao tác"; "Kết quả xử lý: Đã làm xong phần còn lại. Chọn đơn tiếp hoặc xem đã làm."; "Cập nhật từng món hoặc phần còn lại của đơn."; "Xem đã làm"; "Pha xong 1 món" | `PreparationDetail` |
| Cafe/POS/PreparationItem (600px row) | `8920:3206` | Name, note "Ít đá · Không đường", "Đợt gọi 20:42", progress "2/2 đã làm"; quantity; status "Chưa làm" / "Đã làm"; "Làm xong" and a small quantity button | `PreparationLine` |
| Earlier BH04 variant (hidden frames "Chi tiết DH127") | `9369:790` | Progress boxes "Tổng SL / Chưa làm / Đã làm"; "Làm xong 1 phần", "Làm xong tất cả", "Xem thanh toán" | Wording reference only |
| BH04Detail · Thông tin đơn | `8703:7256` | Dialog "Thông tin đơn" (layout only) | "Xem đơn" opens the shared order detail dialog |
| BH02Orders · Dialog · detail | `8763:228176` | Rows Mã đơn, Vị trí, Tạo lúc, Tổng tiền, Thanh toán ("Chưa thu"), Chế biến ("Chưa làm") | `OrderDetailDialog` rows |
| BH10 · Dialog · 5 trạng thái | `8685:2919` | "Gọi món cho phòng" in the in-use state | BL-057 `RoomRentalDialog` (button enabled) |
| BH02 table board, "Mở đơn tại bàn" (guest count), "Bàn được chọn", "Tìm bàn", BH02Order "Các đơn phục vụ" with "Kết thúc phục vụ" | `8683:2381`, `8974:7446`, `8974:7486`, `8974:7502`, `9373:1001` | Table list (Bàn, Khu vực, Số chỗ, Trạng thái "Trống", Đơn hiện tại, Xem đơn, Kết thúc phục vụ); area tabs "Tất cả", "Khu thường", "Khu acoustic" | Not planned (D15) |
| SAMPLE_pos · Tình huống mẫu | `8885:981` | Demo cases: "24 đơn đang phục vụ", "Đơn 18 dòng món", "Lỗi tải · Thử lại", "Đang tải danh sách" | Fixture seed and browser checks |

### Figma findings

- **Leftover delivery wording.** BH04 has hidden tab labels "Chờ giao (12)" and "Cần pha (20)" next to the visible "Chưa làm" / "Đã làm". UC-039 says there is no "Chờ giao / Đã giao". Only "Chưa làm" and "Đã làm" are used.
- **No cancelled count.** BH04 rows and the earlier progress boxes show ordered and prepared only. UC-039 requires ordered / prepared / cancelled / remaining (D9).
- **Threshold.** Every BH04 sample sends at 20:42 with a deadline of 20:50 (8 minutes). The ERD default for `NGUONG_CHO_MON_PHUT` is 15 (D16).
- **Fields without storage.** "Thẻ 08" (a takeaway location label), the order note "Mang đủ ống hút giấy…", and the guest count ("DH001 · 2 khách"; BH02 "Mở đơn tại bàn · Số khách") have no ERD column (D17).
- **Manual fee.** The hidden "Sửa phụ thu" state adds "Phục vụ bánh ngoài 20.000 ₫". `KHOAN_PHU_THU` requires one event check-in (`ma_dot` UNIQUE NOT NULL), so a free-form fee has no storage. Out of scope.
- **Popular category.** "Hay gọi" has no data source in the ERD or the menu API (D18).
- **Cart editing of sent lines.** BH03 shows −/+, edit and remove on lines of an existing order (DH001). After the owner decision on Q3, − and remove now match: on an unpaid order they reduce or remove the unprepared part of a sent line (R8a). On a sent line, + and edit are not offered: an increase is a new draft line (R6), and the note of a sent line cannot be changed.
- **Sample codes.** Takeaway DH128 and room DH003 come from different samples; the fixture uses one sequence.

## Domain model

### Service context

| Type (`serviceType`) | Context | Open order rule |
| --- | --- | --- |
| `DINE_IN` (Tại bàn) | An `ACTIVE` table | At most one `OPEN` order per table |
| `STUDY_ROOM` (Phòng học) | An `IN_USE` rental | At most one `OPEN` order per rental chain (the rental and the rentals it moved from share the order, CL-30) |
| `TAKEAWAY` (Mang đi) | None | Every confirmation from the context dialog creates a new order |

### Line state (derived, never stored)

`remaining = quantity − preparedQuantity − cancelledQuantity` (never negative, ERD CHECK).

| Line status | Condition | Label |
| --- | --- | --- |
| `PENDING` | `remaining > 0` | Chưa làm |
| `PREPARED` | `remaining = 0` and `preparedQuantity > 0` | Đã làm |
| `CANCELLED` | `cancelledQuantity = quantity` | Đã hủy |

There is no "waiting for delivery" or "delivered" state. A partly prepared line stays `PENDING` and shows its progress ("1/2 đã làm").

### Order payment state

`OrderStatus` `OPEN | PAID | CANCELLED` (Mo, DaThu, DaHuy). BL-060 handles payments. The live preparation queue includes `OPEN` and `PAID` orders with outstanding work. Payment never changes preparation (UC-041 A15, UC-039 note).

## Business rules

| # | Rule | Source |
| --- | --- | --- |
| R1 | **Service types.** Exactly three: table, study room, takeaway. A table order needs a table, a room order needs a rental in use, and takeaway needs neither. | UC-037 A02–A05; ERD CHECK on `DON_HANG` |
| R2 | **Confirmation gate.** Confirming an order or an add-on requires `sales.manage`, an open cashier shift, and the required context (table `ACTIVE`, rental `IN_USE`). Otherwise the server rejects with the reason (`FORBIDDEN`, `SHIFT_NOT_OPEN`, `TABLE_UNAVAILABLE`, `RENTAL_NOT_IN_USE`), nothing is written, and the UI shows it. The UI also disables "Xác nhận" with the reason when the shift query says no shift is open, but the server decides. | UC-037 A07–A08; UC-038 A03–A04 |
| R3 | **One open order per context.** In one transaction, the server locks the context, looks up its `OPEN` order, and reuses it; otherwise it creates one. Two concurrent confirmations never produce two open orders. Takeaway always creates its own order. | UC-037 A09–A11 and note; backlog BL-058 |
| R4 | **Lines need an orderable item.** Each new line needs a menu item with status `AVAILABLE` and a quantity of 1–99 (*fixture* upper bound). An `OUT_OF_STOCK` or `DISCONTINUED` item is rejected (`MENU_ITEM_UNAVAILABLE`), and the whole confirmation is rolled back (A13). | UC-037 A12–A13; backlog BL-044 "Món hết/ngừng không gọi mới" |
| R5 | **Price snapshot.** Each new line stores the item's current price at confirmation time (`unitPrice`). Existing lines keep their stored price; a later menu price change never changes them. | UC-037 A14; UC-038 A11; ERD note 6; backlog BL-044 |
| R6 | **New lines only.** An add-on always creates new lines, even for an item already on the order, so each line keeps its own price, note and send time ("Đợt gọi"). Prepared and cancelled counts of existing lines never change (UC-038 A12, note "Không đặt lại trạng thái món đã làm"). | UC-038 A11–A13; ERD `CHI_TIET_DON.ngay_tao`; Figma "Đợt gọi" |
| R7 | **Add-on after payment.** If the context's latest order is `PAID`, an add-on does not touch it. Confirming through the context creates a new order (R3 finds no open order). Adding to a specific paid order (`POST /orders/:id/items`) is rejected with `ORDER_ALREADY_PAID`, and the UI offers "Gọi thêm bằng đơn mới" for the same context. | UC-038 A05–A06; backlog BL-058; ERD CL-25 |
| R8 | **No direct change to prepared or paid parts.** A change that would affect prepared units, cancelled units, or a paid order is rejected with `ORDER_CHANGE_NOT_ALLOWED` and points to the adjustment, cancellation and refund flow (BL-062). | UC-038 A07–A08 |
| R8a | **Reduce or remove the unprepared part of a sent line.** *Changed by BL-062 (owner, 2026-12-16; implemented 2026-12-19): a sent line decreases only through a cancellation with a reason, which raises `cancelledQuantity`; a line cancelled to zero stays as "Đã hủy" and is never deleted; no open shift is needed. See [Cancellation, refunds and cashier shifts](refunds-and-shifts.md), rules X1–X7. The text below describes BL-058 as delivered.* On an `OPEN` order, staff set a sent line's `quantity` to a lower value `q` with `q ≥ preparedQuantity + cancelledQuantity`. `cancelledQuantity` is not changed; cancellation counts belong to BL-062. If `q = 0` and the line has no prepared and no cancelled units, the line is deleted. The server rejects with `ORDER_CHANGE_NOT_ALLOWED` when `q < preparedQuantity + cancelledQuantity`, when `q` is not lower than the current quantity, or when the order is not `OPEN`. The gate of R2 applies (permission and open shift). The change is one `ORDER_ITEMS_CHANGED` audit entry with before and after. The line note cannot be changed. The request carries a `requestId`, and a repeated request returns the stored result. An order whose lines were all removed stays `OPEN` (CL-24). | Owner decision on Q3 (2026-12-07); UC-038 A07, A11–A13; `ORDER_ITEMS_CHANGED { thay_doi: [{ ma_chi_tiet, truoc, sau }] }` |
| R9 | **Totals come from the server.** `itemsAmount = Σ (quantity − cancelledQuantity) × unitPrice`; `surchargeAmount = Σ` event surcharges assigned to the order; `roomCharge = Σ` amounts of rentals whose charge is on this order; `total = itemsAmount + surchargeAmount + roomCharge`; `due = total − paidAmount`. The UI shows these values and never sums money itself. The draft lines' estimate before confirmation is the only client-side amount, labeled as an estimate. | UC-041 A04 (three sources); ERD note 5; backend seed formula; data-fetching guideline |
| R10 | **Order with no lines is valid.** An order may carry only a surcharge or a room charge (for example, one created by BL-057 at checkout). The POS shows it with zero items. | CL-24; UC-037 note |
| R11 | **Confirming is not payment.** Table and room orders may be paid later; takeaway is paid at the counter right away (UC-037 A18–A19), which BL-060 implements. Until then, every order shows its payment state read-only. | UC-037 A18–A19 and sequence note |
| R12 | **Queue membership.** The preparation queue lists every order (any payment state, except `CANCELLED`) with at least one line where `remaining > 0`. When the last remaining unit is prepared, the order leaves the queue. | UC-039 A01, A12–A13 |
| R13 | **Prepare by line.** Staff mark `n` units of a line as prepared, with `1 ≤ n ≤ remaining`. Otherwise the server rejects with `PREPARE_QUANTITY_INVALID` and nothing changes. | UC-039 A09–A10; `ChiTietDon.danhDauDaLam(sl)` |
| R14 | **Prepare all of one order.** "Làm xong tất cả" marks the remaining units of the selected order through the highest line ID from the displayed detail. An add-on round entered after that detail was read stays pending. It never touches cancelled units, other orders, or other orders of the same table or rental. | UC-039 A08; sequence "không tác động đơn khác" |
| R15 | **Idempotent operations.** Every prepare request carries a client-generated `operationId`. The live API acknowledges an identical committed operation with `409 PREPARATION_ALREADY_PROCESSED`. The fixture returns its stored result with `alreadyProcessed: true`. Both apply the operation once. | UC-039 A04, A06; sequence "định danh thao tác" |
| R16 | **Payment is independent of preparation.** Paying never marks lines prepared, and preparing never changes payment. A paid order with remaining lines stays in the queue. | UC-039 note; UC-041 A15; backlog BL-059 |
| R17 | **Wait time.** A line waits from its `createdAt` (send time) while `remaining > 0`. An order's wait is that of its oldest pending line. The order is overdue when that wait reaches the threshold `NGUONG_CHO_MON_PHUT`. The fixture uses 15 minutes. The live API reads the system setting and defaults to 15 minutes when it is absent. The server returns the deadline (`oldestPendingAt + threshold`), so the threshold stays a server value. The UI updates the elapsed time and the overdue mark locally once per second. | UC-039 A11 ("tính lại phần còn và thời gian chờ"); UC-040; `ChiTietDon.thoiGianCho()`; ERD config; BL-040 |
| R18 | **Queue order.** Oldest first by `oldestPendingAt` ("Cũ nhất trước"). | Figma BH04 |
| R19 | **Room orders follow the rental chain.** The open order of an in-use rental is the order BL-057 links to it (`rental.order`). If that order is `PAID` or missing, the next confirmation creates a new `STUDY_ROOM` order and links the rental to it. Checkout and transfer then record the room charge on that open order (D14). | CL-25, CL-30; BL-057 R8 |
| R20 | **Readiness after BL-058.** BL-057 `readyBlockers` become real: `ITEMS_PENDING` while any order of the rental has a line with `remaining > 0`, and `ORDER_UNPAID` while any order of the rental has `due > 0`. | BL-057 R16; UC-036 A11–A14 |
| R21 | **Table occupancy.** Creating the first open order of a table sets its occupancy to `OCCUPIED` (*fixture*). Releasing the table is out of scope (UC-011, BL-045), and payment never releases it. | Backlog BL-045 "Không tự giải phóng bàn vì đã thu"; UC-041 A15 |

## Behavior

POS (`/portal/sales`):

1. **Entry.** Sales opens the table board by default. Staff open the context picker from the POS or enter a cart directly using a service context in the URL. The three service types are segmented buttons. "Tại bàn" shows a table picker. Each option shows the code and area, plus the open order ("B04 · DH004") if one exists; inactive tables are disabled. "Phòng học" lists rentals in use as "DP001 · Phòng Mộc" (walk-in: "Nhận phòng trực tiếp · Phòng Mộc · <name>"); other rooms are not listed. "Mang đi" shows "Mang đi · Thanh toán ngay tại quầy". The footer button follows the type ("Tiếp tục đơn tại bàn", "Tiếp tục đơn phòng", "Tạo đơn mang đi") and stays disabled until a context is chosen. "Tạo đơn mang đi" only opens an empty takeaway cart; the order is created on confirmation. "Đóng" without a context leaves the POS with no cart and a button "Chọn hình thức phục vụ".
2. **Shift banner.** If no shift is open, a warning above the cart reads "Chưa mở ca quầy. Mở ca trước khi xác nhận đơn." and the confirm button is disabled with that reason. Browsing the menu and preparing a draft still work.
3. **Menu.** The category rail and product grid follow `MenuBrowser`. Search matches item names without diacritics across all categories. Out-of-stock items show "Hết hàng" and cannot be added; discontinued items are hidden (D18). Tapping a product adds one unit to the draft, or increments the draft line for that item if it has no note.
4. **Cart.** The header shows the context ("Đơn tại bàn · B01", "Đơn phòng · Mộc", "Đơn mang đi") and the order line ("DH001 · 3 phần · Chưa thanh toán"). Lines already sent are listed with their status ("Chưa làm", "1/2 đã làm", "Đã làm", "Đã hủy") and their snapshot amount. On an unpaid order, a sent line with unprepared units has − (lowers the quantity by one, R8a) and remove (sets it to the lowest allowed value: deletes the line when nothing was prepared or cancelled, otherwise keeps only the prepared and cancelled units). Each such change is sent at once and shows the toast "Đã cập nhật DHxxx". Because the request carries the absolute quantity, − and remove of that line are disabled while its request is in flight, and the returned order is written to the cart's open-order and detail caches before they are enabled again, so a fast second click cannot be lost or computed from a stale quantity. − is disabled at the lowest allowed value, and both are hidden on paid orders. Draft lines ("Chưa gửi: 2") have −/+, edit (BH03Options) and remove. Totals show "Tiền món" from the server, then surcharge and room-charge lines when present, "Tổng phải trả", and "Đã thu" when something was paid. The estimate of draft lines is shown separately as "Món mới (tạm tính)".
5. **Confirm.** "Xác nhận gọi món" (table and room) or "Xác nhận đơn" (takeaway) sends the draft lines. While the request runs, the menu, the draft line buttons, item options and "Đổi" are locked and the button shows its loading state. On success, the lines sent (a snapshot taken at the click) leave the draft, the toast reads "Đã gửi N món · DHxxx", and the sent lines appear. For a new takeaway order, the URL gets `?order=<id>`, but only if the page still shows the takeaway cart it was sent from (the order cache is updated either way). On a rejected line (R4), the draft is kept, the line is marked with the reason, and nothing is saved. When the server reports `ORDER_ALREADY_PAID`, the panel says "Đơn DHxxx đã thu. Món mới sẽ vào đơn mới." and the next confirmation goes through the context (R7).
6. **Room context from BH10.** "Gọi món cho phòng" navigates to `/portal/sales?rental=<id>`. The header context reads "DP001 · Đơn phòng DH003" (or "Nhận phòng trực tiếp" for a walk-in). "Quay lại lượt thuê" returns to the BH08 schedule with BH10 open on that rental (needs a small BL-057 change: BH08 reads `?date&rental` from the URL). If the rental is no longer in use, the POS shows "Lượt thuê đã kết thúc" and offers the context dialog.
7. **Change context.** A "Đổi" action in the header reopens BH03Context. The draft is bound to the context of its first line (a table, a rental, or a takeaway order or cart) and unbound when it is empty. When the context on screen changes by any means ("Đổi", Back/Forward, a link) while the draft holds items of another context, nothing moves on its own: the dialog "Món chưa gửi thuộc chỗ khác" offers "Chuyển sang <new context>", "Bỏ các món" and "Quay lại <draft's context>", and "Xác nhận" stays disabled with the reason "Các món chưa gửi thuộc chỗ khác" until the user chooses. With no context on screen there is nothing to confirm, so the draft simply waits. (Review follow-up: this replaces the earlier "Giữ các món chưa gửi?" prompt, which covered "Đổi" only.)
8. **Payment.** "Thanh toán" is shown disabled with "Sắp ra mắt" (BL-060), as in BL-057 D8. *Since BL-060 the cart's "Thanh toán" follows the server's `PAY` and opens BH05; see [Payment, receipts and customer display](payment-and-receipts.md).*

Preparation (`/portal/preparation`):

1. **Queue.** Tabs "Chưa làm (N)" and "Đã làm (N)" (D19), search by order code or location, a location filter ("Tất cả vị trí", "Tại bàn", "Phòng học", "Mang đi"), and fixed ordering by tab. Pending orders are oldest first by the oldest pending line. Prepared orders are newest first by order creation time. Card: order code, location ("Bàn B01", "Phòng Mộc", "Mang đi"), "1 chưa làm · 2 đã làm" (units), and either "Chờ lâu nhất mm:ss" or "Deadline HH:mm · Quá hạn" in the warning color once overdue. Selecting a card keeps the selection in `?order=<id>`.
2. **Detail.** The header shows the order code and location, plus the send time and deadline for pending orders. The table shows each item, its note, quantity, preparation status and available actions. In fixture mode, "Xem đơn" opens the order dialog with all four line counts (D9). In live mode, the counts "Gọi 3 · Đã làm 1 · Hủy 0 · Còn 2" appear directly on each line. Pending lines have "Làm xong" (all remaining of the line) and a small "Chọn số lượng" button that opens a 1…remaining picker. Footer: "Cập nhật từng món hoặc phần còn lại của đơn." and "Làm xong tất cả (N)" for the order.
3. **Result.** After a successful operation, the counts update from the response and the toast names the order. Staff may select another order while an operation runs; its toast still appears, and its error shows in the panel only while its order is selected (otherwise as a toast with the order code). When the order is finished, the line "Đã làm xong phần còn lại. Chọn đơn tiếp hoặc xem đã làm." replaces the actions, and the card leaves the "Chưa làm" tab after the next refresh. After a live duplicate acknowledgment, the UI shows that the operation was already processed and reloads the queue and order detail.
4. **Freshness.** The queue and selected order refetch every 10 seconds while the page is visible. A successful prepare or duplicate acknowledgment also triggers a refresh. While a new tab, search, location or page loads, the previous cards stay dimmed and marked busy with "Đang tải đơn…". They retain their criteria label and the original server clock reference. Loading, empty ("Không có đơn phù hợp"), and error states ("Không tải được danh sách đơn", "Thử lại") follow Figma. On an error, the selected order stays displayed.

All UI text exists in Vietnamese and English.

## API and DTO (proposal)

The BH04 routes use the configured API base URL and require a staff session with `sales.manage`. Every non-null live BH04 instant (`serverTime`, `oldestPendingAt`, `deadlineAt`, and order or item `createdAt`) must be an ISO 8601 datetime with a `Z` suffix or a numeric UTC offset (`±HH:MM`). The backend emits UTC, for example `2026-12-14T05:00:00Z`. The client also accepts `2026-12-14T12:00:00+07:00` for the same instant and rejects datetimes without a time zone.

The POS rows describe proposed backend endpoints for the fixture adapter. POS fixtures use ISO timestamps. Both adapters parse responses with Zod and represent money in whole đồng.

| Method and path | Body | Response | Purpose | Owner later |
| --- | --- | --- | --- | --- |
| `GET /cashier-shifts/current` | — | `{ shift: { id, openedAt, employeeName } \| null }` | Shift gate (R2) | BL-063 |
| `GET /pos/menu` | — | `{ categories: MenuCategory[], items: MenuItem[] }` | MenuBrowser | BL-044 (may become `GET /menu-categories` + `GET /menu-items`) |
| `GET /pos/service-contexts` | — | `{ tables: PosTable[], rentals: PosRental[] }` | BH03Context | BL-045 / BL-057 |
| `GET /orders/:id` | — | `Order` | Cart, order detail | BL-058 |
| `GET /orders/open?tableId \| rentalId` | — | `Order \| null` | Cart for a context before the first confirmation | BL-058 |
| `POST /orders` | `{ context, lines, requestId }` | `{ order: Order, created: boolean }` | Find or create the open order and add lines (R3) | BL-058 |
| `POST /orders/:id/items` | `{ lines, requestId }` | `Order` | Add-on to a known order; `ORDER_ALREADY_PAID` when paid (R7) | BL-058 |
| `PATCH /orders/:id/items/:itemId` | `{ quantity, requestId }` (new absolute quantity, lower than the current one; 0 deletes) | `Order` | Reduce or remove the unprepared part of a sent line (R8a). *Removed by BL-062 in favor of the cancellation endpoints (implemented 2026-12-19); see [Cancellation, refunds and cashier shifts](refunds-and-shifts.md).* | BL-058 |
| `GET /preparation-queue?tab&search&serviceType&page&pageSize` | — | `{ items: PreparationOrderSummary[], pagination: { page, pageSize, totalItems, totalPages }, counts: { pending, prepared }, serverTime }` | `tab=pending` selects "Chưa làm" (default when omitted). `tab=prepared` selects "Đã làm". These are the only accepted values. | BL-059 |
| `GET /preparation-queue/:orderId` | — | `LivePreparationOrder` | BH04 detail | BL-059 |
| `POST /preparation-queue/:orderId/prepare` | `{ operationId, lines: [{ orderItemId, quantity }] } \| { operationId, all: true }` | `200 { order: LivePreparationOrder, alreadyProcessed: false }` or `409 {"error":{"code":"PREPARATION_ALREADY_PROCESSED","message":"PREPARATION_ALREADY_PROCESSED"}}` for an identical committed retry | R13–R15 | BL-059 |

The live bulk action sends the remaining quantities for the lines visible in the detail. Lines added after that read stay pending. The API accepts up to 100 explicit lines per request. Above that limit, the detail prompts the employee to finish individual items first.

The live BH04 list applies `search` (up to 100 characters after trimming) and `serviceType` (`DINE_IN`, `STUDY_ROOM`, or `TAKEAWAY`) to both tab counts. Pagination applies to the selected tab. The list uses one-based pagination with defaults of page 1 and page size 10, and a maximum page size of 50. The live API always returns `pagination`, including on empty pages. The fixture adapter keeps its unpaged response. The live detail response includes `serverTime` on the returned order. On a successful prepare response, BH04 uses `order.serverTime`. The live `operationId` is an order ID followed by a colon and a UUID v4. On an identical committed retry, the frontend reads `error.code` from the `409` response, shows the already-processed toast, and refetches the list and detail. The fresh detail GET supplies the next `serverTime`.

```ts
MenuCategory = { id: number; name: string };
MenuItem = { id: number; categoryId: number; name: string; unitPrice: number; status: 'AVAILABLE' | 'OUT_OF_STOCK' | 'DISCONTINUED' };

PosTable = { id: number; code: string; seats: number; area: { id: number; name: string; kind: 'REGULAR' | 'ACOUSTIC' };
             status: 'ACTIVE' | 'INACTIVE'; occupancy: 'VACANT' | 'OCCUPIED'; openOrder: { id: number; code: string } | null };
PosRental = { id: number; room: { id: number; code: string; name: string }; booking: { id: number; code: string } | null;
              contactName: string; openOrder: { id: number; code: string } | null };

OrderContext = { serviceType: 'DINE_IN'; tableId: number } | { serviceType: 'STUDY_ROOM'; rentalId: number } | { serviceType: 'TAKEAWAY' };
NewOrderLine = { menuItemId: number; quantity: number; notes: string | null };

Order = {
  id: number; code: string;                         // 'DH001' (fixture format, BL-057 G12)
  serviceType: 'DINE_IN' | 'STUDY_ROOM' | 'TAKEAWAY';
  table: { id: number; code: string; areaName: string } | null;
  rental: { id: number; room: { id: number; code: string; name: string }; booking: { id: number; code: string } | null } | null;
  status: 'OPEN' | 'PAID' | 'CANCELLED';
  paymentState: 'UNPAID' | 'AWAITING_BANK' | 'NEEDS_RECONCILIATION' | 'PAID' | 'CANCELLED';
  createdAt: string; shiftId: number | null;
  items: OrderItem[];
  surcharges: { id: number; label: string; unitPrice: number; quantity: number; amount: number }[];
  amounts: { items: number; surcharges: number; roomCharge: number; total: number; paid: number; due: number };
  preparation: { pendingUnits: number; preparedUnits: number; cancelledUnits: number };
  allowedActions: Array<'ADD_ITEMS' | 'CHANGE_ITEMS' | 'PAY'>;
};
OrderItem = {
  id: number; menuItem: { id: number; name: string };
  quantity: number; preparedQuantity: number; cancelledQuantity: number; remainingQuantity: number;
  minQuantity: number;                              // lowest quantity R8a allows: preparedQuantity + cancelledQuantity
  unitPrice: number; amount: number; notes: string | null; createdAt: string;
  status: 'PENDING' | 'PREPARED' | 'CANCELLED';
};

PreparationOrderSummary = {
  orderId: number; code: string; serviceType: Order['serviceType']; location: string | null;  // 'B01', 'P01 · Phòng Mộc', null for takeaway
  status: Order['status'];  // OPEN or PAID in live responses
  pendingUnits: number; preparedUnits: number;
  oldestPendingAt: string | null; deadlineAt: string | null;                           // R17; null when nothing is pending
};
PreparationOrder = PreparationOrderSummary & { createdAt: string; items: OrderItem[]; waitThresholdMinutes: number };
LivePreparationOrder = PreparationOrder & { serverTime: string };
```

Additive change to the BL-057 rental DTO: `RoomRental.order` keeps its shape (`itemsAmount` now comes from real lines), and `readyBlockers` follows R20.

### Live order entry (BL-058)

Set `NEXT_PUBLIC_LIVE_ORDERS=true` (default `false`) **together with** `NEXT_PUBLIC_LIVE_PREPARATION=true` to serve the shift gate, POS menu, service contexts, order reads and order entry from the backend. Live order entry takes effect only when both flags are `true`, so an order created in the backend always reaches the backend preparation queue; `liveOrdersEnabled` in `env.ts` is the combined value. With either flag off, every function and test uses the fixture as before. `getTableOrders`, `releaseTable`, `cancelOrderItem`, `cancelOrder` and all payment, refund and preparation functions are not affected by the flag.

| Frontend function | Live request | Notes |
| --- | --- | --- |
| `getCurrentShift` | `GET /shifts/current` | `409 SHIFT_NOT_OPEN` becomes `{ shift: null }`. `code` is `CA<id>`, `employeeName` is empty, `openingCash` is `shift.openingBalance`. |
| `getPosMenu` | `GET /public/menu/categories` and `GET /public/menu/items?page&pageSize=50` (all pages, `credentials: 'omit'`) | The staff `/menu/items` route needs a `menu.*` permission that a sales employee lacks, so the public catalog is used. `category.id` becomes `categoryId`. |
| `getServiceContexts` | `GET /tables?pageSize=50` and `GET /rooms/availability?date=<today, Asia/Ho_Chi_Minh>&guestCount=1&pageSize=50` (all pages) | Every `busyIntervals` entry with `status === 'IN_USE'` and a `rentalId` is a rental. Inactive tables are listed too; the context dialog and the board lock them through `tableAvailable`. Neither list says which context has an open order, so each `OCCUPIED` table and each rental is then asked with `GET /orders/open?tableId=` or `?rentalId=` in parallel, sharing the request signal, and its `openOrder` is `{ id, code }` when the answer has an order. A failed lookup leaves only that entry's `openOrder` as `null`. Tables carry `visitId` and `latestPaidOrder` as `null` and `hasOrderHistory` as `false`. On the table board the order code links to `/portal/sales?table=<id>` (with the board filters) while live, because the per-table order page still runs on the fixture. |
| `getOrder` | `GET /orders/:id` | Response is the order itself, not wrapped. |
| `getOpenOrder` | `GET /orders/open?tableId=` or `?rentalId=` | Exactly one parameter; `{ order: null }` when none. Takeaway makes no request. |
| `placeOrder` | `POST /orders` | `201` when created, `200` for a reuse or replay. Body is strict per service type (below). |
| `addOrderItems` | `POST /orders/:id/items` | At least one line. `201`, or `200` for a replay. |

Bodies of `POST /orders` (extra fields are rejected with `400`, so the context object is never sent):

```ts
{ serviceType: 'DINE_IN'; diningTableId: number; lines: Line[]; requestId: string }
{ serviceType: 'STUDY_ROOM'; roomRentalId: number; lines: Line[]; requestId: string }
{ serviceType: 'TAKEAWAY'; lines: Line[]; requestId: string }
Line = { menuItemId: number; quantity: number; notes: string | null }
```

Mapping of the live order to `Order` (`orders.adapter.ts`, pure functions): `shiftId` is `createdInShiftId`; `amounts` come from `itemsAmount`, `surchargeAmount`, `roomCharge`, `totalAmount`, `paidAmount`, `dueAmount` and `refundedAmount`; `table` and `rental` are matched from the loaded table and rental lists (an unknown table shows `Bàn #<id>` with no area, an unknown rental is `null`); each surcharge is one line labelled "Phụ thu sự kiện" with quantity 1; `preparation` sums the line counts; `paymentState` is `CANCELLED`, `PAID` or `UNPAID` by order status; a line's `minQuantity` is `preparedQuantity + cancelledQuantity` and `refundHeldQuantity` and `refundedQuantity` are 0. The table and rental lists used for naming are shared by order reads for 30 seconds.

Before BL-060, `allowedActions` was `['ADD_ITEMS']` for an open live order and `[]` for a paid or cancelled one. BL-060 adds the payment entry for open live orders with an outstanding balance. See [Live API integration (BL-060)](payment-and-receipts.md#live-api-integration-bl-060).

A list with more pages than the client reads (40) is an error, not a shortened list. After `POST /orders` and `POST /orders/:id/items` the returned order is shown at once: it is named from the table and rental lists if they are already loaded, otherwise by id (`Bàn #<id>`), and the lists load in the background for the next read. `GET /orders/:id` and `GET /orders/open` still wait for them.

Entries hidden while live, because the screens behind them still run on the fixture and cannot take a real order, shift or rental id:

| Hidden | Reason |
| --- | --- |
| "Mở ca" link and the close-shift prompt (POS panel and table board), replaced by a note that shifts are opened on the system | The shift screen (BL-063) is fixture-backed. Until BL-063 connects it, open a shift with `POST /api/v1/shifts/open`. |
| "Quay lại lượt thuê" in the POS | Hidden unless the rental and the POS read the same source: shown again when `NEXT_PUBLIC_LIVE_ROOMS` is also on (BL-057, 2026-12-22), because BH10 then reads the same backend rental. |
| "Xem biên lai" and "Yêu cầu hoàn" in the order panel and order detail | Receipts and refunds (BL-060, BL-062) are fixture-backed. |
| "Yêu cầu hoàn" list on the table board | The refund list is fixture data keyed to fixture orders. |
| The per-table order page (`/portal/sales/tables/<id>/orders`) | It reads `getTableOrders` from the fixture. Visiting it redirects to the table board and keeps the board filters. |

Turning the flag off does not cancel or move orders already sent to the backend: they stay there and are not visible to the fixture.

A request ID belongs to the confirmed snapshot (context and lines). Confirming an unchanged draft after a transport failure, HTTP 408, 429, or 5xx reuses the same ID so the backend can replay a committed write. A changed draft, a success, or another 4xx response starts a new ID. The client leaves confirmation retries to the cashier. If a takeaway add-on returns `ORDER_ALREADY_PAID`, the next confirmation uses `POST /orders` to create a new takeaway order.

### Error codes

Codes added by BL-058: `ORDER_NOT_OPEN`, `ORDER_REQUEST_CONFLICT` (a request id reused with different content), `AREA_UNAVAILABLE` (`422`, like `TABLE_UNAVAILABLE`), `TABLE_NOT_FOUND` and `RENTAL_NOT_FOUND`. Codes that name a stale table, area or rental refresh the service contexts and the order; `ORDER_NOT_OPEN` refreshes the order.

New codes: `SHIFT_NOT_OPEN`, `TABLE_UNAVAILABLE`, `MENU_ITEM_UNAVAILABLE` (with `menuItemId`), `ORDER_NOT_FOUND`, `ORDER_ITEM_NOT_FOUND`, `ORDER_ALREADY_PAID`, `ORDER_CHANGE_NOT_ALLOWED` (with `minQuantity` when the quantity is too low), `PREPARE_QUANTITY_INVALID` (with `orderItemId` and `remainingQuantity`), `PREPARATION_ORDER_NOT_FOUND`.

The live BH04 API returns errors in `{ error: { code, message } }`. It uses `INVALID_INPUT` for malformed input, `SESSION_REQUIRED` for a missing or expired session, and `FORBIDDEN` for a session without `sales.manage`. The fixture uses `VALIDATION_ERROR` for malformed input. The client shows a generic message for unrecognized codes.

Prepare and sent-line quantity changes retry once after a failure that is not an `ApiError`. This covers transport failures, invalid JSON in a successful HTTP response, and response schema validation errors. The retry keeps the original `operationId` or `requestId`. If a live prepare committed before the client failed to parse its response, the retry can receive `409` with `error.code` set to `PREPARATION_ALREADY_PROCESSED`. BH04 shows the already-processed toast and refreshes the queue and detail. Confirming an order or adding items has no automatic retry.

## Fixture adapter

- One in-memory state per browser tab, shared with the BL-055–057 room fixture. Order lines, tables, menu items and the shift live next to the existing rentals and orders, so BH10 "Tiền món", `ITEMS_PENDING` and the POS read the same data. The existing `FixtureOrder` keeps `itemsAmount` and `pendingItems` as a summary that the order store rewrites after every line change, so the BL-057 rental store and its tests keep working unchanged (see the [implementation plan](#shared-fixture-state)).
- Menu: the Figma categories and products with their prices (Cà phê sữa 35.000 ₫, Cà phê đen 30.000 ₫, Trà đào 45.000 ₫, …), at least one `OUT_OF_STOCK` and one `DISCONTINUED` item.
- Tables: B01–B36 in three areas ("Khu thường", "Khu acoustic", "Khu ngoài trời"), with at least one inactive table.
- Shift: open by default. When the fixture backend is created, it reads `sessionStorage["cafeinn.fixture.shift"]`. The value `"closed"` starts the tab with no open shift. The read is wrapped in try/catch, and any failure (no `window`, storage blocked, an exception) means the shift is open. There is no UI toggle; see [Verification](#verification).
- Seed around the current time, following "SAMPLE_pos": several open table orders with pending lines (one overdue, one with 18 lines), a paid table order with pending lines (R16), a room order on the seeded in-use rental, a takeaway order, and an event surcharge on one table order.
- A repeated `requestId` or `operationId` returns a copy of the response stored the first time (R15, G5), not the order as it is now.
- Requests have a 250 ms delay and honor abort signals. The store takes an injected clock; tests never read the real time. Every response is parsed with zod.

## Decisions

Source "owner" means the owner decisions of 2026-12-07.

| # | Topic | Decision | Source |
| --- | --- | --- | --- |
| D1 | Scope boundary | BL-058 covers the order side only. Payment (UC-041) is BL-060; checkout (UC-036) was delivered in BL-057. "Thanh toán" and "Xem thanh toán" render disabled with "Sắp ra mắt". Superseded by BL-060 ([Payment, receipts and customer display](payment-and-receipts.md)). | Owner brief; BL-060 |
| D2 | Wait warning placement | UC-040 is listed by both items. The warning is delivered with the preparation queue (BL-059 commit); BL-058 only stores the send time. | Backlog |
| D3 | Draft versus sent lines | Draft lines are edited freely (−/+, options, remove) and sent together on confirmation. Sent lines of an unpaid order offer only − and remove for their unprepared part (R8a), each sent at once. Increases and note changes on sent lines are not offered: the user adds a new draft line instead. | Owner (Q3); UC-038 A07; Figma "Chưa gửi" |
| D4 | Item options | BH03Options writes the line note: the ice chip text plus the free note, joined with " · " (max 255, `ghi_chu`). There is no separate option model. | ERD `CHI_TIET_DON.ghi_chu`; Figma |
| D5 | Same item twice | A draft line without a note merges taps of the same item; a sent line never merges (R6). | R6 |
| D6 | Money | The UI renders server amounts. The only client value is the draft estimate, labeled "tạm tính". | Data-fetching guideline; R9 |
| D7 | Context in the URL | `?table`, `?rental`, `?order` keep the POS context across reloads and Back. | Data-fetching guideline |
| D8 | BH10 button | "Gọi món cho phòng" is enabled for `IN_USE` rentals and navigates to `/portal/sales?rental=<id>`. Other BL-057 behavior is unchanged. | Owner brief; BL-057 D8 |
| D9 | Cancelled count | The four counts "Gọi · Đã làm · Hủy · Còn" of every line are shown in "Xem đơn" (the order detail dialog), even though Figma has no cancelled column. The queue row keeps the name, the preparation note and the progress ("1/2 đã làm"). Changed after review of PR #13: the row showed the four counts and the send batch, which the reviewer found too dense. | UC-039 A02; deviation from Figma; PR #13 review |
| D10 | Labels | Only the UC-039 states "Chưa làm", "Đã làm", "Đã hủy". UC-041's "Chờ làm / Đang làm" is read as "preparation unchanged by payment". Leftover Figma labels "Chờ giao" and "Cần pha" are not used. | Owner (Q2); UC-039 note |
| D11 | Preparation without shift | The queue works without an open shift; UC-039 checks only permission, scope and duplicates. | UC-039 A04 |
| D12 | Operation id | The client creates one `operationId` (prepare) or `requestId` (order writes) per user action and reuses it for retries of that action. | R8a, R15 |
| D13 | Cancelled count untouched | BL-058 never writes `cancelledQuantity`; reducing a sent line lowers `quantity` only. *BL-062 changes this (implemented 2026-12-19); see R8a and [Cancellation, refunds and cashier shifts](refunds-and-shifts.md).* | Owner (Q3) |
| D14 | Room charge after a paid order | Checkout and transfer record the room charge on the rental's **open** order, creating a new one when the linked order is paid or cancelled. | Owner (Q1) |
| D15 | Sales entry | `/portal/sales` opens BH03 with BH03Context. Its table picker shows each table's open order. BH02 (table board, "Kết thúc phục vụ") comes with BL-045. | Owner (Q4) |
| D16 | Wait threshold | The fixture uses 15 minutes. The live API reads `NGUONG_CHO_MON_PHUT` and defaults to 15 minutes when the setting is absent. | Owner (Q5) |
| D17 | Unstored Figma fields | No guest count, order note or takeaway tag; takeaway shows "Mang đi". | Owner (Q6); gap G13 |
| D18 | Menu display | No "Hay gọi" category; the menu opens on the first category, and search covers all categories. Out-of-stock items show "Hết hàng" and are disabled; discontinued items are hidden. | Owner (Q7) |
| D19 | "Đã làm" tab | Today's orders (Vietnam date) with nothing remaining and at least one prepared unit, newest first, read-only. | Owner (Q8) |
| D20 | No-shift demo | The `sessionStorage` flag described under [Fixture adapter](#fixture-adapter). | Owner (Q9) |
| D21 | After a takeaway confirmation | The order stays shown with "Thanh toán · Sắp ra mắt" and a button "Đơn mang đi mới"; the order stays open and in the queue. Since BL-060 "Thanh toán" is enabled ([Payment, receipts and customer display](payment-and-receipts.md)). | Owner (Q10) |
| D22 | Feature folder | One feature, `src/features/orders`, with `components/pos/` and `components/preparation/`. | Owner (Q11) |

## Backend gaps

| # | Topic | Temporary frontend value | Needed from the backend |
| --- | --- | --- | --- |
| G1 | Current shift (BL-063) | `GET /cashier-shifts/current`; fixture shift open | Endpoint, `SHIFT_NOT_OPEN` on order writes, and whether a shift belongs to the counter or to one employee. |
| G2 | POS menu (BL-044) | `GET /pos/menu` with `MenuItem` fields from the backend schema | Endpoint shape, whether discontinued items are returned, and a source for "Hay gọi" if wanted. |
| G3 | Tables and contexts (BL-045, BL-057) | `GET /pos/service-contexts` | Tables with area, status, occupancy and open order; in-use rentals with their open order. |
| G4 | Order endpoints | As proposed above | Confirm paths, the `Order` DTO with the three-source `amounts`, `allowedActions`, and the order code format (BL-057 G12). |
| G5 | Find-or-create concurrency | Single-threaded fixture | Lock per table or rental in the confirmation transaction (A09); a `requestId` idempotency key so a retried confirmation does not add lines twice. |
| G6 | Price snapshot | Price at the moment the fixture processes the request | Confirm snapshot timing; say whether the client should send the price it showed (to reject silent changes). |
| G7 | Prepare idempotency | `operationId` stored in the fixture, keyed by the id alone (the fixture does not check the order of a replayed id) | The live API binds the ID to its order and records it in the preparation audit. An identical committed retry returns `PREPARATION_ALREADY_PROCESSED`, as described above. |
| G8 | Wait threshold | 15 minutes (`NGUONG_CHO_MON_PHUT`) | The live API returns `deadlineAt` and `serverTime`. It reads the configured threshold and defaults to 15 minutes. |
| G9 | Queue definition | Tabs and filters as proposed (D19) | The live queue implements these tabs and filters with the pagination contract above. |
| G10 | Room charge after a paid order | The rental's open order, created if needed (D14) | Where checkout records the room charge when the rental's order is already paid; `DON_HANG.ma_luot_thue` versus several rentals (BL-057 G5). |
| G11 | Line status | Derived from the counts | The live API derives `PENDING`, `PREPARED`, and `CANCELLED` from the quantities. |
| G12 | Audit | — | `ORDER_CREATED`, `ORDER_ITEMS_CHANGED` (one entry per add-on, lines in `thay_doi`), `ITEM_PREPARED` (one per line with its quantity). |
| G13 | Unstored Figma fields | Not shown | Guest count, order note and takeaway tag (D17). |
| G14 | Table occupancy | Set to `OCCUPIED` on the first open order | Confirm when `DangPhucVu` is set; release belongs to BL-045. |
| G15 | Preparation permission | `sales.manage` | The live API requires `sales.manage` for list, detail and prepare requests. |
| G16 | Surcharge labels | "Acoustic · 2 × 30.000" from fixture data | A label or program name with each surcharge in the order DTO. |
| G17 | Prepare on a cancelled order (BL-062) | The fixture rejects a `CANCELLED` order with `PREPARATION_ORDER_NOT_FOUND`; the queue never lists one (R12) | The live queue excludes cancelled orders. A new prepare request for a cancelled order returns `404 PREPARATION_ORDER_NOT_FOUND`. |
| G18 | Live order entry (BL-058) | Flag `NEXT_PUBLIC_LIVE_ORDERS`; see [Live order entry](#live-order-entry-bl-058) | Open: (a) the table board gets open orders with one `GET /orders/open` call per occupied table and rental; proposal: add `openOrder: { id, code } \| null` to `GET /tables` (and the rental source) so one request is enough. Table release ("Kết thúc phục vụ"), the visit id and a table's order history stay with BL-045; (b) the table directory has no area kind; (c) `MENU_ITEM_UNAVAILABLE` carries no `menuItemId`, so the rejected line is not highlighted (the whole batch is refused and the draft stays); (d) no endpoint lists a rental's booking and contact apart from the availability calendar; (e) no shift employee name; (f) an order has no event-surcharge label (G16). |

## Open questions

The owner answered Q1–Q11 on 2026-12-07; the answers are decisions D10 and D13–D22 and rule R8a. No question is open.

## Implementation plan

This section records the fixture implementation plan approved on 2026-12-07, with a baseline of 145 tests. The live BH04 contract is described above.

### Feature layout

One feature, `src/features/orders` (D22). POS and preparation share the order DTO, the line counts, the fixture state and the error codes, and both render the same order lines. Two features would need a third place for that shared part, or one would import the other's internals.

| File | Responsibility | Commit |
| --- | --- | --- |
| `schemas/order.schema.ts` | zod schemas and inferred types: `MenuCategory`, `MenuItem`, `PosMenu`, `PosTable`, `PosRental`, `ServiceContexts`, `CurrentShift`, `OrderContext`, `NewOrderLine`, `OrderItem` (refined: `preparedQuantity + cancelledQuantity ≤ quantity`, `remainingQuantity` consistent), `Order`, `PlaceOrderResult` | 1 |
| `schemas/preparation.schema.ts` | `PreparationOrderSummary`, `PreparationQueue`, `PreparationOrder`, `PrepareResult` | 5 |
| `fixtures/pos.fixture.ts` | `posFixturePolicy` (wait threshold 15, quantity limit 99, takeaway-free), Figma menu and categories, tables B01–B36 in three areas, `createPosSeed(now, roomState)` | 1 |
| `api/pos-fixture-state.ts` | `createPosFixtureState(roomState, seed, { shiftOpen })`: menu, tables, lines, surcharges, shift, processed request and operation ids; `syncOrderSummary(order)` rewrites `FixtureOrder.itemsAmount` / `pendingItems`; `readFixtureShiftFlag(getStorage)` with try/catch | 1 |
| `api/order-store.ts` | `createOrderStore(roomState, posState)`: menu, contexts, shift, get order, open order by context, place order (R2–R7, R21), add lines, change line (R8a), order DTO (R9) | 1 |
| `api/preparation-store.ts` | `createPreparationStore(roomState, posState)`: queue (R12, R17, R18, D19), detail, prepare by line or all (R13–R16) | 5 |
| `api/order-error.ts` | `OrderError extends ApiError` with `menuItemId`, `minQuantity`, `orderItemId`, `remainingQuantity` | 1 |
| `fixture.ts` | Public fixture surface used only by the room-bookings fixture composition (see [Shared fixture state](#shared-fixture-state)) | 1 |
| `api/orders.api.ts` | `getCurrentShift`, `getPosMenu`, `getServiceContexts`, `getOrder`, `getOpenOrder`, `placeOrder`, `addOrderItems`, `changeOrderItem`; each parses with zod and passes `signal` | 2 |
| `api/orders.queries.ts` | `orderKeys`, query options, `orderErrorKey`, `orderDataErrorCodes` | 2 |
| `api/preparation.api.ts`, `api/preparation.queries.ts` | `getPreparationQueue`, `getPreparationOrder`, `prepareItems`; `preparationKeys` | 5 |
| `hooks/use-pos-menu.ts`, `use-service-contexts.ts`, `use-current-shift.ts`, `use-order.ts`, `use-open-order.ts`, `use-order-mutations.ts` | Query and mutation hooks for the POS | 2 |
| `hooks/use-preparation-queue.ts`, `use-preparation-order.ts`, `use-prepare-items.ts` | Query and mutation hooks for the queue | 5 |
| `hooks/use-ticking-now.ts` | `useTickingNow(1000)` for the wait label only (a 1-second variant; the room-bookings `useNow` stays where it is) | 6 |
| `pos-view.ts` | Pure: `parsePosContext(params)`, `posContextSearch(context)`, draft reducer (`addProduct`, `increment`, `decrement`, `setOptions`, `remove`, `clear`), `draftEstimate`, `sentLineActions(order, item, pending)`, `confirmState({ shift, context, draft, order })`, `buildItemNote(ice, note)`, `lineStatusKey`, `orderContextLabel` | 3 |
| `preparation-view.ts` | Pure: `waitView({ oldestPendingAt, deadlineAt, now })` → `{ elapsed: 'mm:ss', deadline: 'HH:mm', overdue }`, `lineProgress(item)` → the four counts, `prepareQuantityOptions(item)`, queue criteria parsing | 6 |
| `components/pos/pos-page.tsx` | Composition: URL context, shift banner, `MenuBrowser`, `OrderPanel`, toast | 3 |
| `components/pos/service-context-dialog.tsx` | BH03Context | 3 |
| `components/pos/menu-browser.tsx`, `product-card.tsx` | Category rail, search, product grid | 3 |
| `components/pos/order-panel.tsx`, `order-line.tsx`, `order-totals.tsx`, `item-options-dialog.tsx` | Cart (sent and draft lines), totals, BH03Options | 3 |
| `components/order-detail-dialog.tsx` | "Xem đơn" (BH02Orders detail rows), used by POS and preparation | 3 |
| `components/preparation/preparation-page.tsx`, `preparation-queue.tsx`, `preparation-order-card.tsx`, `preparation-detail.tsx`, `preparation-line.tsx`, `wait-label.tsx` | BH04 | 6 |
| `components/orders.module.css` | Scoped layout for both screens | 3, 6 |
| `src/app/portal/sales/page.tsx`, `src/app/portal/preparation/page.tsx` | Static routes that replace the `[section]` placeholders; `useSearchParams` consumers sit in a `Suspense` boundary, as required by the installed Next.js (checked in `node_modules/next/dist/docs/` before coding) | 3, 6 |

### Shared fixture state

- The composition root stays `src/features/room-bookings/api/fixture-backend.ts`, so `resetFixtureBackend` keeps its path for the existing tests. It creates the room state as today, then `createPosFixtureState`, `createPosSeed`, `createOrderStore` and `createPreparationStore` from `src/features/orders/fixture.ts`. `simulateRequest` gets the combined backend.
- `FixtureOrder` gains **optional** fields: `serviceType`, `tableId`, `serviceRentalId`, `createdAt`, `shiftId`. An order without `serviceType` is a study-room order created by BL-057, whose service rental is its first rental. The existing test seeds, which only set `id, rentalIds, status, itemsAmount, pendingItems, paidAmount`, still type-check.
- Order lines live in the POS state, not in `FixtureOrder`. After every line change, the order store rewrites `itemsAmount` (Σ `(quantity − cancelledQuantity) × unitPrice`) and `pendingItems` (Σ remaining units) on the `FixtureOrder`. The BL-057 rental store keeps reading those two fields, so its logic and the tests that set them directly keep working.
- `createFixtureSeed` (rooms) does not change. The POS seed runs only inside the composition root. It adds table, takeaway and paid orders, and one open room order on the seeded in-use P02 rental, by setting that rental's `orderId`.
- Dependencies, temporarily in both directions **between fixture files only**: room-bookings `api/fixture-backend.ts` → `orders/fixture.ts`; orders store files → a new public surface `src/features/room-bookings/fixture.ts` that exports `FixtureState`, `FixtureOrder`, `FixtureRental`, `rentalStatus`, `orderCode` and `bookingCode`. The orders API files → `simulateRequest` through the same surface. Hooks → a new `src/features/room-bookings/index.ts` that exports `roomRentalKeys` (invalidation). There is no file-level import cycle: the store files import state helpers only, never `fixture-backend.ts`. All of this goes away when the `*.api.ts` bodies become HTTP calls. Alternative considered: a separate `src/features/fixture-backend` composition feature. It has the same two-way relationship and moves the existing composition root, so it is not chosen.

### Changes outside `src/features/orders`

| File | Change | Why |
| --- | --- | --- |
| `room-bookings/fixtures/room-bookings.fixture.ts` | Optional `FixtureOrder` fields above | Shared order entity |
| `room-bookings/api/room-rental-store.ts` | `attachToOrder` uses the rental's order only while it is `OPEN`; otherwise it creates a new `STUDY_ROOM` order and relinks the rental (D14). `readyBlockers` look at every order of the rental (linked order, room-charge orders and service orders): `ORDER_UNPAID` when any has `paidAmount < total`, `ITEMS_PENDING` when any has `pendingItems > 0` (R20). With one order, both behave as before. `checkoutPreview` adds the linked order's items and earlier room charges only when checkout will reuse it (`OPEN`), so the preview equals the checked-out order's total. | Q1, R20 |
| `room-bookings/api/fixture-backend.ts` | Composes the order and preparation stores; reads the shift flag | Shared state |
| `room-bookings/fixture.ts`, `room-bookings/index.ts` | New public surfaces (above) | Dependency rule |
| `room-bookings/rental-view.ts` | `orderItems` is enabled for `IN_USE` rentals (D8) | BH10 integration |
| `room-bookings/components/staff/room-rental-dialog.tsx` | "Gọi món cho phòng" navigates to `/portal/sales?rental=<id>` | BH10 integration |
| `src/shared/utils/url-id.ts` | `parsePositiveId`: a URL id is any positive safe integer (POS, preparation and BH08) | Review follow-up |
| `room-bookings/components/staff/room-schedule-page.tsx`, `src/app/portal/study-room-bookings/page.tsx` | Read an optional `?rental=<id>` once to open BH10 on today's schedule (target of "Quay lại lượt thuê"), then remove it from the URL with `router.replace`; `Suspense` around the page body | Back link |
| `src/shared/i18n/locales/{vi,en}/common.json` | New `orders` namespace; no `roomBookings` key changes | i18n |
| `docs/study-room-check-in-out.md` | D8 and R8 point to this document (button enabled, room charge on the open order) | Doc consistency |

No dependency is added. DTO names follow the backend schema.

### Query keys, hooks and invalidation

| Key | Value | Cache |
| --- | --- | --- |
| `orderKeys.all` | `['private', 'orders']` | — |
| `orderKeys.menu` | `['private', 'orders', 'pos-menu']` | `staleTime` 60 s |
| `orderKeys.contexts` | `['private', 'orders', 'service-contexts']` | `staleTime` 0; fetched while BH03Context is open |
| `orderKeys.shift` | `['private', 'cashier-shifts', 'current']` | `staleTime` 30 s, refetch every 60 s |
| `orderKeys.detail(id)` | `['private', 'orders', 'detail', id]` | `staleTime` 5 s, refetch every 15 s (preparation progress in the cart) |
| `orderKeys.open(context)` | `['private', 'orders', 'open', serviceType, tableId \| rentalId]` | Same as detail |
| `preparationKeys.list(criteria)` | `['private', 'preparation-queue', 'list', criteria]` | The key includes tab, search, service type, page and page size when provided. Refetches every 10 s while visible. Retained cards keep their original clock reference. |
| `preparationKeys.detail(orderId)` | `['private', 'preparation-queue', 'detail', orderId]` | Refetch every 10 s |

Mutations (no optimistic updates):

| Hook | On success | On error |
| --- | --- | --- |
| `usePlaceOrder` (context), `useAddOrderItems` (order id) | Put the order into `detail(id)`; invalidate `open`, `contexts`, `preparationKeys.all`, `roomRentalKeys.all` (BH10 "Tiền món", `ITEMS_PENDING`) | `SHIFT_NOT_OPEN` → `shift`; `MENU_ITEM_UNAVAILABLE` → `menu`; `ORDER_ALREADY_PAID` → `detail` and `open`; `TABLE_UNAVAILABLE`, `RENTAL_NOT_IN_USE` → `contexts`. No retry. |
| `useChangeOrderItem` (R8a) | Same as above; the input carries the cart's context, so the returned order is written to `open(context)` too (`orderCacheEntries`). The order panel tracks the line ids with a request in flight and passes them to `sentLineActions`. | `ORDER_CHANGE_NOT_ALLOWED`, `ORDER_ITEM_NOT_FOUND` → `detail`; retry once after a non-`ApiError` with the same `requestId` |
| `usePrepareItems` (mutation key, so the page reads the orders in flight from the mutation cache) | Cache the returned detail and invalidate preparation detail and lists, POS order data, and room rental data | Duplicate acknowledgments and stale quantity errors refresh preparation detail and lists. Retry once after a non-`ApiError` with the same `operationId`. |

Refetches are started and not awaited, as in BL-057 (D21 there), so a mutation settles when the server answers. BH10 → POS is a navigation, and the POS reads fresh data. POS → BH10 works through `roomRentalKeys.all`.

### Rendering the wait clock (R17)

`WaitLabel` owns the one-second display timer. It renders the elapsed time, deadline and overdue indicator from `oldestPendingAt` and `deadlineAt`. For server responses it advances the response's `serverTime` by the elapsed device time since receipt. The queue cache keeps that receipt timestamp alongside each response so retained cards keep the same clock while filters load. The timer is cleared on unmount.

### Commits

Matching PRs #8, #9 and #12. Each commit keeps lint, typecheck and the existing tests green.

1. `feat(orders): add order DTOs, POS fixture and order store (BL-058)`. This includes the shared-state wiring and the new room-bookings public surfaces.
2. `feat(room-rentals): record room charge on the open order and check every order for readiness (BL-058)`. This holds the `attachToOrder` and `readyBlockers` changes in `room-rental-store.ts`, with `tests/room-rental-order-link.test.ts`.
3. `feat(orders): add order API functions, query keys and hooks (BL-058)`
4. `feat(pos): add POS screen with service context, menu and order panel (BL-058)`
5. `feat(room-bookings): open the POS from the rental dialog (BL-058)`. This includes the `rental-view.test.ts` update listed below.
6. `feat(preparation): add preparation store, API functions and hooks (BL-059)`
7. `feat(preparation): add preparation queue screen and wait warning (BL-059)`
8. `chore(i18n): add POS and preparation translations (BL-058, BL-059)`
9. `test(orders): add order, preparation, view-model, API and i18n tests (BL-058, BL-059)`
10. `fix(orders): drop repeated clicks while an order or preparation request is in flight (BL-058, BL-059)`. Added during the browser checks; see [Deviations](#deviations).
11. `docs(orders): record POS and preparation status and verification (BL-058, BL-059)`, plus the cross-reference in `study-room-check-in-out.md`

Tests are written before the code they cover (TDD). Apart from the test in commit 2, they are committed together in commit 9, following the pattern of PRs #8 and #9.

### Unit tests (`node --test tests/*.test.ts`)

Store tests use an injected clock and `TZ=America/Los_Angeles`, like the BL-057 store tests.

| File | Cases |
| --- | --- |
| `tests/order-store.test.ts` | **No duplicate open order:** two confirmations for B01 return the same order; B01 and B02 get different orders. **Takeaway** always creates a new order. **Room context:** the in-use rental's open order is reused; after a transfer, the new rental reuses the same order. **Price snapshot:** a price change between two add-ons leaves the old line at the old price and snapshots the new line; amounts per R9. **Add-on after payment:** adding to a `PAID` order → `ORDER_ALREADY_PAID`, and the paid order is byte-identical; confirming through the context creates a new order. **No open shift** → `SHIFT_NOT_OPEN` for place, add and change, with the state unchanged (JSON dump compared before and after). **Unavailable items** (`OUT_OF_STOCK`, `DISCONTINUED`, unknown) → `MENU_ITEM_UNAVAILABLE`; the whole request is rolled back. **Context errors:** inactive table, rental not in use. **R8a:** reduce keeps `cancelledQuantity`; a quantity below `prepared + cancelled` is rejected; 0 on an untouched line deletes it; remove on a partly prepared line keeps the prepared units; an increase is rejected; a paid order is rejected; a repeated `requestId` returns the stored result without a second change. **Idempotent place** by `requestId`. **Occupancy** `OCCUPIED` on the first table order. **Summary sync:** `FixtureOrder.itemsAmount` / `pendingItems` follow line changes. |
| `tests/room-rental-order-link.test.ts` (new file, existing files untouched) | **`attachToOrder` skips a paid order:** checkout of a rental whose order is `PAID` records the charge on a new open order, and the paid order's `paidAmount`, `total` and room charge are unchanged. The same holds for a transfer. **Ready blockers over every order:** a paid order with pending items → `ITEMS_PENDING`; an unpaid second order → `ORDER_UNPAID`. **BH10 "Tiền món"** follows the lines placed through the order store. |
| `tests/preparation-store.test.ts` | **Remaining never negative:** remaining = ordered − prepared − cancelled; quantities 0, negative, fractional or above remaining → `PREPARE_QUANTITY_INVALID` with nothing written. **Prepare all** touches only the selected order: another order of the same table, other orders, and cancelled units are unchanged. **Idempotent:** the same `operationId` twice (line and all) → `alreadyProcessed: true` and the counts move once. **Leaves the queue** when nothing remains and appears in "Đã làm" (today only). **Payment independent:** a `PAID` order with remaining lines stays in the queue; preparing never changes `status` or `paidAmount`; setting `PAID` never changes prepared counts. **Wait:** `deadlineAt = oldest pending createdAt + 15 min`; it moves to the next pending line after preparing; it is null when nothing is pending; the queue sorts oldest first. **Filters:** search by code and location without diacritics, service type, counts. **Line status** `PENDING` / `PREPARED` / `CANCELLED`. **Queue without shift** works. |
| `tests/preparation-view.test.ts` | `waitView`: elapsed `mm:ss` (and `h:mm:ss` past an hour); overdue exactly at the deadline and not one second before; deadline in Vietnam time with the device in UTC−8. `lineProgress` returns the four counts. `prepareQuantityOptions` returns 1…remaining. |
| `tests/pos-view.test.ts` | Draft reducer: same item without a note merges; with a note it gets a separate line; −/+/remove; options rebuild the note. `parsePosContext`: valid and invalid params, only one context. `sentLineActions`: − disabled at `minQuantity`, both hidden without `CHANGE_ITEMS`, both disabled while a change of that line is pending (other lines stay enabled). `confirmState`: disabled with a reason for no shift, no context, empty draft, paid order. `draftEstimate`. |
| `tests/order-schema.test.ts` | DTOs parse; a line with `prepared + cancelled > quantity` or a negative count fails; contract drift fails. |
| `tests/order-api.test.ts` | API functions through `resetFixtureBackend` honor `AbortSignal`; query keys include every input and are private; error codes map to `orders.apiErrors.*`; `readFixtureShiftOpen`: `"closed"` → closed, missing → open, a throwing storage → open. |
| `tests/orders-i18n.test.ts` | vi/en parity for `orders`; every literal `orders.*` key used in the feature components exists. |

**Existing tests.** All room-bookings and room-rentals tests must pass unchanged, with one exception that the plan requires:

- `tests/rental-view.test.ts`, lines 39 and 41, assert `['orderItems', true, comingSoonKey]` ("Gọi món cho phòng" disabled with "Sắp ra mắt", BL-057 D8). BL-058 enables the button (D8 here), so these two expectations become `['orderItems', false, null]`. Line 124 (button rows) is unchanged. The alternative, an option flag on `rentalDialogButtons` that defaults to the old behavior, would keep the old test green while leaving a code path that the app never uses, so it is not proposed.

### Browser checks

Dev server, automated browser (no dependency added), 1280×800, with the clock installed as in BL-057 and `GET /auth/session` answered by `page.route`:

1. Table: B01 → add items with options → confirm → B01 again reuses DH… (no second order); − and remove on an unprepared sent line; an out-of-stock item cannot be added.
2. Study room: BH10 on P02 → "Gọi món cho phòng" → room order → "Quay lại lượt thuê" → BH10 shows "Tiền món".
3. Takeaway: confirm → "Đơn mang đi mới" → a second takeaway order.
4. Add-on after payment on the seeded paid table order → a new order.
5. Preparation: complete one line, a partial quantity, then "Làm xong tất cả"; double-click does not count twice; the order leaves "Chưa làm" and appears in "Đã làm".
6. Wait warning: move the clock past the deadline → "Quá hạn" without a reload; a profiler check that only the labels re-render each second.
7. No open shift: set the flag, reload → banner, confirm disabled; the queue still works.
8. Vietnamese and English, Light and Dark; no console errors other than the pre-existing missing `favicon.ico`; BL-055–057 regression (BH08, BH10, list).

### Risks and limits

- The two-way fixture dependency between `room-bookings` and `orders` breaks the feature dependency rule for fixture files only. It is documented here and disappears with the HTTP adapters.
- POS HTTP endpoints in this plan remain proposals while POS uses fixture data. Live BH04 follows the preparation API contract above.
- The fixture is single-threaded, so concurrent confirmations (A09 locking) and lost responses cannot be reproduced. Idempotency is tested by repeating ids, not by network failures.
- Live BH04 uses the server clock for wait alerts, including while retained list data is displayed during a filter change.
- There is no DOM test environment. UI behavior is covered by pure view functions and browser checks.
- No Figma screenshots were available, so visual fidelity is checked against node texts and sizes only.

## Verification

Historical results for the original fixture implementation:

- `npm run lint`: passes with no warnings.
- `npm run typecheck`: passes.
- `npm test`: 200 tests, 200 pass (baseline 145). The new files are `tests/order-store.test.ts`, `tests/preparation-store.test.ts`, `tests/pos-view.test.ts`, `tests/preparation-view.test.ts`, `tests/order-schema.test.ts`, `tests/order-api.test.ts`, `tests/orders-i18n.test.ts` and `tests/room-rental-order-link.test.ts`. The only existing test that changed is `tests/rental-view.test.ts` (see [Unit tests](#unit-tests-node---test-teststestts)).
- `npm run build`: passes; `/portal/sales` and `/portal/preparation` are listed.
- Each commit was also checked on its own: lint and typecheck pass on every commit, and `npm test` passes 145, 151 (after the room-rentals commit), then 200 (after the test commit).

Browser checks: dev server, automated browser (no dependency added), 1280×800. The clock is installed at 10:10 Asia/Ho_Chi_Minh with timers running, and `GET /auth/session` is answered by `page.route` with `sales.manage` (plus `rooms.manage` for `/portal/study-rooms`). No application code was changed for the checks.

| # | Scenario | Result |
| --- | --- | --- |
| 1 | Table: B01 opens DH003 (4 units, "1/2 đã làm", Acoustic surcharge). Matcha latte (out of stock) is disabled and Cold brew (discontinued) is hidden. A draft with options "Ít đá · Không đường" is confirmed with "Đã gửi 3 món · DH003"; choosing B01 again keeps DH003. | Pass |
| 2 | Table: − on a sent line is disabled while its request runs and a double click lowers the quantity once; remove on a partly prepared line keeps the prepared unit; remove on an untouched line deletes it. | Pass |
| 3 | Study room: BH08 block "DP015 · Đang dùng" → BH10 → "Gọi món cho phòng" → `/portal/sales?rental=1`, header "DP015 · Đơn phòng DH008"; confirm; "Quay lại lượt thuê" reopens BH10, removes `?rental` from the URL and shows "Tiền món" 153.000 ₫. | Pass |
| 4 | Takeaway: confirm sets `?order=10`; "Đơn mang đi mới" then confirm gives a different order (`?order=11`). | Pass |
| 5 | Add-on after payment: the seeded paid B20 order shows "Đơn mới"; confirming creates DH012 and leaves the paid order alone. The inactive B36 cannot be chosen. | Pass |
| 6 | Preparation: complete one line, then 1 of 2 units through the quantity menu, then "Làm xong tất cả"; the order leaves "Chưa làm" and appears in "Đã làm". A paid order with pending lines stays in the queue. "Xem đơn" opens the order detail. | Pass |
| 7 | Double click on "Làm xong tất cả", on remove of a sent line and on "Xác nhận gọi món": one request each, no error. | Pass after fix (commit 10) |
| 8 | Wait warning: the overdue B01 card shows "Deadline 10:03 · Quá hạn". B04 (6 minutes) turns "Deadline 10:19 · Quá hạn" in the card and the detail after the clock moves 10 minutes, without a reload. After 3 seconds of ticking, the React props of the list and of every card are unchanged and only the 6 wait labels re-rendered. | Pass |
| 9 | No open shift (flag below): the cart shows "Chưa mở ca quầy. Mở ca trước khi xác nhận đơn.", confirm is disabled, and the preparation queue still completes lines. | Pass |
| 10 | BH10 checkout of P02 with pending room items: "Tiền món" 123.000 ₫ in the preview; after checkout "Xác nhận phòng sẵn sàng" is disabled. | Pass |
| 11 | English (POS, queue) and Dark (POS, queue): no overflow, overdue color readable. | Pass |
| 12 | BL-054–057 regression: `/portal/study-room-bookings` (grid and BH10), `/portal/study-room-bookings/list`, `/portal/study-rooms`, guest `/rooms` and `/bookings` render; `?rental=<id>` opens BH10 and is removed from the URL; an unknown id shows BH10's "Không tìm thấy lượt thuê." | Pass |
| 13 | No console errors in any run. | Pass |

Not checked in the browser:

- The `ITEMS_PENDING` reason itself: BH10 shows only the first blocker ("Chưa thu tiền") while BL-060 is pending, so `ITEMS_PENDING` over every order is covered by `tests/room-rental-order-link.test.ts` only.
- Network failures, the single retry with the same `requestId` / `operationId`, and concurrent confirmations from two devices (the fixture cannot produce them; idempotency is covered by store tests that repeat ids).
- Real touch input, 390px widths (the staff screens target 1280px), and visual fidelity against Figma screenshots (none were available; node texts and sizes only).

To demonstrate the "no open shift" state (D20): in the browser console of the portal tab, run `sessionStorage.setItem('cafeinn.fixture.shift', 'closed')` and reload. To open the shift again, run `sessionStorage.removeItem('cafeinn.fixture.shift')` and reload. The flag is read once, when the tab's fixture backend is created. Any storage error is treated as an open shift.

## Deviations

Differences between the approved plan and the code:

1. `Order.shiftId` is `number | null`, not `number`: orders created by BL-057 at checkout or transfer carry no shift in the fixture.
2. `PreparationOrderSummary` carries an extra `status` (the order status; the store tests use it to check that a paid order stays in the queue, and no screen shows it yet), and `PreparationOrder` adds `createdAt`.
3. The seed is `seedPosOrders(pos)` in `fixtures/pos.fixture.ts`, called after the stores are created, instead of `createPosSeed(now, roomState)` passed into `createPosFixtureState`. The shift flag reader is `readFixtureShiftOpen`, not `readFixtureShiftFlag`.
4. `simulateRequest` and `roomRentalKeys` reach the orders feature through `src/features/room-bookings/index.ts`.
5. `searchText` (diacritic-free search) lives in `pos-view.ts`, and the preparation store reuses it.
6. `tests/rental-view.test.ts`: besides lines 39 and 41, the test title changed from "(coming soon)" to "(BL-058)".
7. "− disabled at `minQuantity`" cannot happen: `sentLineActions` returns no actions once the quantity reaches `minQuantity` (nothing left to reduce), so the buttons are hidden instead of disabled. The test asserts that.
8. Table and room confirmations always call `POST /orders` (find or create the open order, R3); `POST /orders/:id/items` is used only for a takeaway order already in the URL (`?order=`).
9. The room-rental store's `orderTotal` (BH10 "Tiền món") ignores surcharges, as before.
10. "Gửi lúc" in the preparation detail shows the oldest pending send time of the order.
11. Commit 10 (`fix(orders)`) was added after the browser checks. A fast double click reached the mutation twice before the pending state rendered: removing a sent line twice showed "Dòng món không còn trong đơn", and "Làm xong tất cả" twice showed "Số lượng vượt phần còn phải làm" (the data stayed correct). The POS page now guards confirm and per-line changes, and the preparation page guards prepare, with a synchronous ref; line changes use `mutateAsync` so every call releases its lock. The confirm guard is defensive: a double click on confirm did not duplicate lines before the fix.

## Review follow-up (PR #13)

Changes after the review of 2026-12-09. Every commit passes lint, typecheck and the unit tests.

| Review point | Change | Commit |
| --- | --- | --- |
| A line change re-enabled − before the cart's open order was refetched, so a quick second − sent a stale quantity | The change input carries the cart's context; the returned order is written to `open(context)` and `detail(id)` before the mutation settles (`orderCacheEntries`) | `fix(orders): write confirmed line changes to the open-order cache` |
| A product added while a confirmation ran was wiped on success; a takeaway order created after the user moved on replaced the URL | Menu, draft buttons, options and "Đổi" are locked while confirming; a success removes only the lines in the click snapshot (`draftSnapshot`, `sent`); the page follows a new takeaway order only if it still shows the cart it came from (`followsCreatedOrder`) | `fix(pos): keep the draft and context safe while an order is confirming` |
| Back after B01 → B04 sent B04's draft into B01's order without asking | The draft is bound to its context; any context change with a foreign draft opens the move / discard / go back dialog and blocks confirmation (Behavior 7) | `fix(pos): bind the draft to its service context` |
| Selecting another order during a prepare operation left the in-flight guard set (`reset()` dropped the `onSettled` callback) | The guard is per order and released in `mutateAsync().finally()`; busy state comes from the mutation cache; results reach their toast, errors stay with their order | `fix(preparation): release the in-flight guard when the operation settles` |
| The queue row was too dense | Name and preparation note only; the four counts are in "Xem đơn" (D9) | `fix(preparation): show only the preparation note under the item name` |
| Retained queue results were labeled with the new tab | Placeholder data keeps its own label, is dimmed, `aria-busy`, with "Đang tải đơn…" | `fix(preparation): mark retained queue results while new criteria load` |
| A replay returned the current order instead of the stored result; URL ids were limited to nine digits | The fixture stores a copy of each response and returns it (R15, G5); `parsePositiveId` accepts any positive safe integer (POS, preparation, BH08) | `fix(orders): replay stored results and accept any safe integer id` |
| The checkout preview added a paid order's items although checkout starts a new order | The preview adds them only when checkout reuses the order (`OPEN`); the dialog's "Lượt này" split subtracts earlier room charges only from an open order, so it cannot go negative | `fix(room-rentals): match the checkout preview to the order checkout will use`, `fix(room-rentals): count earlier room charges only from an open order in the checkout preview` |
| Ice chips had no common radio name | One `useId()` name for the group | `fix(pos): group the ice choices for keyboard navigation` |
| "Total due" in English for a total that stays positive after payment | English "Total"; Vietnamese "Tổng phải trả" kept from Figma | `fix(i18n): label the order total as Total in English` |
| `location` typed `string` in this document | `string \| null`, as the zod schema already was | this documentation commit |

Commands on the final commit: `npm run lint` passes with no warnings; `npm run typecheck` passes; `npm test`: 209 tests, 209 pass (200 before the follow-up); `npm run build` passes and lists `/portal/sales` and `/portal/preparation`.

Browser checks with the same setup as [Verification](#verification), each scenario run on the code before and after its fix:

| # | Scenario | Before | After |
| --- | --- | --- | --- |
| R1 | B02: add Cà phê sữa, confirm, then click Bạc xỉu while the request runs | Bạc xỉu was added and then lost when the draft cleared | The menu is disabled during the request; afterwards Bạc xỉu can be added and stays in the draft |
| R2 | Takeaway cart, confirm, then Back to B01 while the request runs | The URL was replaced with `?order=10` | "Đổi" is disabled during the request; after Back the page stays on B01, and DH010 exists |
| R3 | B01 → B04 ("Đổi"), add Cà phê muối, Back | The item was confirmed into DH003 (B01) without a prompt | The dialog appears, confirm is disabled, DH003 is unchanged; "Chuyển sang Bàn B01" sends it to DH003, "Quay lại Bàn B04" returns to B04 and sends it there, "Bỏ các món" empties the draft |
| R4 | "Đổi" from B01 with a draft to "Mang đi" | (Previous prompt) | The same dialog; after "Chuyển sang Mang đi", confirming creates the takeaway order and the URL gets `?order=10` |
| R5 | Preparation: "Làm xong" on a DH003 line, select DH004 at once, then "Làm xong tất cả" | DH004 stayed "3 chưa làm"; no toast for DH003 | DH004 finishes; toasts "Đã cập nhật chế biến · DH003" and "· DH004" |
| R6 | B02: confirm 4 × Cà phê sữa, then − twice as fast as the button allows | Quantity 3 and the error "Không giảm được phần món đã làm…" | Quantity 2, no error |
| R7 | Switch the queue to "Đã làm" | — | During loading the old list keeps "Chưa làm (6)", is dimmed and busy with "Đang tải đơn…"; then "Đã làm (1)" |
| R8 | BH04 row and "Xem đơn" for DH003 | — | Rows show name, note, quantity, status ("1/2 đã làm"); "Xem đơn" shows "Gọi 2 · Đã làm 1 · Hủy 0 · Còn 1" per line |
| R9 | Ice options with the keyboard | — | Arrow Left from "Bình thường" moves to and checks "Không đá"; all three inputs share one name |
| R10 | Main flows again: table B01 with options; P02 from BH10 and back ("Tiền món" 162.000 ₫); two takeaway orders (`?order=10`, `?order=11`); preparation by line, by quantity and all, then "Đã làm"; English POS ("Total", the new dialog) | — | Pass, no console errors |

Not checked in the browser: an error of a prepare operation whose order is no longer selected (the toast path; the fixture cannot fail a valid operation on demand), and an error of a confirmation after the page moved to another context.

