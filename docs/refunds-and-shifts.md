# Cancellation, refunds and cashier shifts (BL-062, BL-063)

Status: **BL-063 (shifts) is implemented and verified on the fixture adapter; see [Verification (BL-063)](#verification-bl-063), [Deviations (BL-063)](#deviations-bl-063) and [Review follow-up (PR #23)](#review-follow-up-pr-23). BL-062 (cancellation and refunds) and the integration of BL-054–056 are implemented and verified on 2026-12-19; see [Verification (BL-062 and integration)](#verification-bl-062-and-integration) and [Deviations (BL-062 and integration)](#deviations-bl-062-and-integration). The checks against the live backend (22–30) were not run because the backend could not start on the verifying machine. Specification approved by the owner on 2026-12-16; the [implementation plan](#implementation-plan) was approved the same day with three adjustments (the fixture reads the session by itself, two pull requests, and a verification commit for BL-063).** The owner accepted the proposed answers to all sixteen questions with additions; they are now rules and decisions D17–D32. As in BL-055–061, BL-062 runs on a fixture-backed adapter with no HTTP calls; BL-054–056 call the backend behind `NEXT_PUBLIC_LIVE_ROOMS`. Values marked *fixture* are temporary frontend values that the backend must confirm (see [Backend gaps](#backend-gaps)).

**Revision of 2026-12-19, approved by the owner the same day:** the BL-062 pull request also integrates the live backend for BL-054–056. See [Revision for the BL-062 pull request](#revision-for-the-bl-062-pull-request-2026-12-19) and [Live API integration](#live-api-integration-bl-054-bl-055-bl-056); the answers are decisions D33–D48. The business rules X, F and S are unchanged. The [implementation plan](#implementation-plan) was updated the same day for one pull request and the integration (commits 16–22) and was approved the same day.

Rule prefixes: **X** cancellation, **F** refund, **S** shift. Identifiers of other specifications are written with their backlog item, for example "BL-060 P6" or "BL-058 R9".

## Scope

| Backlog | Use cases | Acceptance criteria (backlog) |
| --- | --- | --- |
| BL-062 · Cancellation, refund approval and refund execution (US/UC-045, 046, 047; form BM25; rules QD54–QD57) | UC-045 cancel items or an unpaid order; UC-046 create and approve a refund or adjustment request; UC-047 execute and reconcile a refund | "No over-refund and no double refund; an unclear result stays *Chờ xử lý*." |
| BL-063 · Open and close the shift, hand over the backlog (US/UC-048, 049; form BM26; rules QD58–QD60) | UC-048 open the counter shift and accept the handover; UC-049 close, reconcile and hand over | "One open shift; collected money keeps its original shift; a failed close leaves the shift open." |

In scope:

1. **Cancel (UC-045).** Cancel unprepared units of a sent line, or a whole unpaid order, with a mandatory reason. This is the only writer of `cancelledQuantity`, which BL-058 D13 left to BL-062, and of the `CANCELLED` order state.
2. **Request a refund (UC-046).** From a paid order: choose one source (items, one event surcharge, one room charge), the amount and the reason. The server checks the refundable amount and holds the requested amount in the same transaction.
3. **Approve or reject (UC-046).** The approver's list and detail (AD05), with a recorded basis.
4. **Execute and reconcile (UC-047).** Pay an approved refund in cash, or by a transfer whose result is recorded separately. An unclear or refused result keeps the held amount.
5. **Collections in *Cần đối soát* that BL-060 could not settle** (BL-060 D20, D22: `LATE_PAYMENT`, `AMOUNT_MISMATCH`, `REFERENCE_MISMATCH`, `SOURCE_INVALID`), including those without an order.
6. **Open a shift (UC-048).** Previous counted cash, top-up, opening cash and the handed-over backlog.
7. **Close a shift (UC-049).** Expected cash, counted cash, difference, explanation and the backlog list.
8. **One shift source.** A shift store replaces BL-058's fixture shift flag. Every shift gate reads it: POS, payment, refund execution, and checkout (see C13).
9. **Re-enabled controls.** "Đề nghị điều chỉnh" in BH05Reconcile and BH06, and "Mở ca" wherever the closed-shift message appears.
10. **Live API for BL-054–056** (added 2026-12-19): study rooms, availability and bookings call the backend behind `NEXT_PUBLIC_LIVE_ROOMS`; see [Live API integration](#live-api-integration-bl-054-bl-055-bl-056).

Out of scope:

- The real backend, a real payment provider and real bank transfers.
- Changing the reports and audit pages of BL-064/065; [Impact](#impact-on-existing-features) lists what they will receive.
- Ending table use (BL-045) and operating configuration (BL-040).
- Waiving or reducing an **unpaid** surcharge or room charge (UC-046 4a): no storage (C5, D24).
- Cash movements other than collections and refunds (C4, D28).
- Partial payment of an order; BL-060 collects the full amount due.
- A printed refund slip. No source defines one.
- A shift history list; closed shifts are reported by BL-064.

## Sources

- Backlog rows BL-062 and BL-063, and related rows BL-045, BL-057, BL-058, BL-060, BL-064 and BL-071. The texts of forms BM25, BM26 and rules QD54–QD60 are not part of the available material, so this document cites UC, ERD and class-diagram statements instead.
- Use case specifications and user stories UC/US-045 to 049, as maintained on 2026-12-16.
- UC-049 activity (A01–A14) and sequence diagrams. **UC-045, UC-046, UC-047 and UC-048 have no sequence or activity diagram**; their behavior comes from the use case text only.
- UC-038 activity A08 and sequence ("điều chỉnh / hủy / hoàn theo nội dung và quyền tương ứng"), and UC-041/042 as already specified in BL-060.
- Use case diagrams "Hủy và hoàn tiền" (NVBH cancels, requests, executes; **Admin approves**; the payment service takes part in "Kiểm tra") and "Ca quầy và đối soát" (NVBH opens and closes).
- ERD v4: `YEU_CAU_HUY`, `YEU_CAU_HOAN`, `GIAO_DICH`, `PHAN_BO_THU`, `CHI_TIET_DON`, `DON_HANG`, `CA_QUAY`, `NHAT_KY`, `CAU_HINH_HE_THONG`; change log CL-04, CL-15, CL-20, CL-21, CL-23, CL-24, CL-25, CL-30.
- Class diagram v3: `YeuCauHuy`, `YeuCauHoan`, `PhanBoThu`, `CaQuay` and their associations.
- The backend schema: models, enumerations, permission grants, seed data and the refund and shift reporting contract.
- The Figma prototype (see [Design references](#design-references)).
- [POS ordering and preparation queue](pos-and-preparation.md), [Payment, receipts and customer display](payment-and-receipts.md), [Study room check-in, extension, transfer and checkout](study-room-check-in-out.md), [Reports and audit](reports-and-audit.md).

### Data model facts that shape this spec

- `YEU_CAU_HUY` holds `ma_chi_tiet`, `so_luong`, `ly_do` VARCHAR(255) and `ngay_tao`. It has **no status and no approver**, and it belongs to one order line. Nothing stores the reason for cancelling an order as such. `CHI_TIET_DON` keeps ordered, prepared and cancelled quantities, with prepared + cancelled ≤ ordered.
- CL-20: items are cancelled only while the order is unpaid; after payment the refund flow applies.
- `YEU_CAU_HOAN` holds `ma_phan_bo` (exactly one allocation), `so_tien`, `ly_do`, `trang_thai` `ChoDuyet | DaDuyet | TuChoi | HoanTat | Loi`, `ma_nv_duyet` NULL, `can_cu` NULL, `ngay_duyet` NULL and `ma_giao_dich_hoan` UNIQUE NULL. The requester is only in the audit log (CL-04). It has no method, no returned items and no "processing" state. The backend schema uses the same five states: `PENDING_APPROVAL`, `APPROVED`, `REJECTED`, `COMPLETED`, `FAILED`.
- An allocation belongs to one collection and one source: an order's items **as a whole**, one surcharge, or one rental. It does not name individual items.
- A refund is a `GIAO_DICH` with `loai = Hoan`. Its status is `ChoXacNhan | ThanhCong | CanDoiSoat`; there is no failed or cancelled status. `ma_ca` is NOT NULL.
- A collection in *Cần đối soát* has **no allocation** (BL-060 G14), so `YEU_CAU_HOAN` cannot point to it.
- The backend reports a refund only when the request is `COMPLETED`, its refund transaction is `SUCCEEDED` with the same amount, the original collection is `SUCCEEDED`, and exactly one `REFUND_COMPLETED` audit entry exists. The entry carries the transaction, `returnedItems [{ orderItemId, quantity }]` (empty for a pure money adjustment) and the revenue impact (`DEDUCTION` or `EXCLUDED`).
- `CA_QUAY` holds `ma_nv` (who opened), `ma_ca_truoc` UNIQUE NULL, `ngay_mo`, `ngay_dong` NULL, `tien_bo_sung`, `tien_thuc_dem` NULL and `giai_trinh` VARCHAR(255) NULL. Opening cash, expected cash, difference and status are derived (CL-23). The closing values are also in the `SHIFT_CLOSED` audit entry.
- No table stores a handover list, other cash in or out, or a waiver. The only stored link between two shifts is `ma_ca_truoc`. `KHOAN_CHI_PHI` is an accounting expense, not a drawer movement.
- No database constraint allows only one open shift; the application must enforce it.
- Audit actions available: `ITEM_CANCELLED`, `REFUND_REQUESTED`, `REFUND_APPROVED`, `REFUND_REJECTED`, `REFUND_COMPLETED`, `SHIFT_OPENED`, `SHIFT_CLOSED`. There is none for an order cancellation, a failed or unclear refund, accepting a handover, or resolving a *Cần đối soát* collection.
- Permission keys: `sales.manage` and `refunds.request` (default: sales staff), `refunds.approve` (default: Admin). **Admin does not hold `sales.manage` or `refunds.request` by default.** No key exists for cancelling, executing a refund, or opening and closing a shift.

### Source conflicts

| # | Conflict | Sources | Resolution in this draft |
| --- | --- | --- | --- |
| C1 | No table stores the handover list that the next shift accepts | UC-048 step 4, UC-049 step 3 vs ERD, backend schema | Derived by the server and kept as a snapshot in the fixture (S7, S11, G1) |
| C2 | A shift with unfinished work cannot close ("Chưa thể đóng ca"), or is handed to a shift that is **already open** | Figma BH11Pending, BH11Handover vs UC-049 3a ("Không yêu cầu ca nhận đang mở trước"), US-049 and the one-open-shift rule | Follow UC-049: close with a listed backlog. BH11Handover is not built (D12) |
| C3 | The checkbox says "Đã xử lý hết tồn đọng" although the backlog may remain | Figma BH11 vs UC-049 step 3 | Relabelled as a confirmation of the list (S8, D12) |
| C4 | Expected cash includes "thu chi hợp lệ", which has no table and no flow. A Figma layer is named "Hoàn / Chi / Nộp" | UC-049 step 1, Figma BH11 vs ERD, backend schema | Not shown; treated as 0 and documented as a gap (S5, G3, D28) |
| C5 | "Miễn/giảm phụ thu hoặc điều chỉnh phòng" needs an approver, but no reduction can be stored | UC-046 4a vs ERD (see BL-060 C5, G11) | Only a **collected** surcharge or room charge can be adjusted, through a refund (F3, D24) |
| C6 | Refused or unclear results stay *Chờ xử lý*, but no such request state exists, and `Loi`/`FAILED` sounds final | UC-047 3a vs ERD, backend schema | *Chờ xử lý* is derived and covers both cases; both keep the hold (F11–F13, D20) |
| C7 | Admin may create requests, and BM25 covers both roles, but Admin has no `refunds.request` grant | UC-046, US-046 vs permission grants | Follow the keys, which an Admin can grant (F1) |
| C8 | The cash refund button is on the Admin screen, while NVBH executes refunds and Admin has no `sales.manage` | Figma AD05Approved vs UC-047, use case diagram, permission grants | Execution moves to the sales side (D6, D19) |
| C9 | The change log names UC-057 as "Duyệt yêu cầu hoàn"; the use case text puts approval in UC-046 | ERD CL-21 vs UC-046 | Follow UC-046 |
| C10 | Approval needs a recorded basis, but the approval dialog has no input and the column is nullable | UC-046 step 4, US-046 vs Figma AD05Detail, ERD | The basis is required for both decisions (F7) |
| C11 | Top-up is "không âm", but the backend schema has a signed opening adjustment | UC-048 step 2, ERD vs backend schema | The client only sends values ≥ 0 (S3, G4) |
| C12 | The handover sample includes a held booking ("DP001 · Phòng Mộc · Đã đặt"), and BH11Pending shows the same code as in use | Figma BH01, BH12 vs UC-049 step 3 ("đơn/lượt thuê") | Orders and running rentals only; future bookings stay in the schedule (S7) |
| C13 | Creating an order needs an open shift, but **checkout has no shift gate**: neither the BL-057 specification nor the code checks the shift, although a checkout can create an order and `DON_HANG` needs a creating shift | ERD, BL-058 R2 vs BL-057 | Add a narrow gate (S13, D31) |
| C14 | BL-058 R8a lets staff reduce or delete a sent line without a reason; UC-045 requires a reason for every cancellation and US-045 forbids losing history | UC-038, BL-058 R8a vs UC-045, US-045 | Reducing a sent line becomes a cancellation (X7, D17) |
| C15 | UC-045 2b allows "chuyển người duyệt", but a cancellation has no status or approver | UC-045 vs ERD | Refuse (X1) |
| C16 | The ERD check requires cash tendered ≥ amount for every cash transaction, which would block a cash refund | ERD vs backend schema (no tender for a refund) | Follow the backend schema |
| C17 | BL-060 plans a disabled "Mở ca" link marked "Sắp ra mắt"; the code shows only the sentence "Chưa mở ca quầy. Mở ca trước khi…" | BL-060 scope note vs code | The sentences gain a working link (S14) |

## Routes and permission

| Route | Who | Screens |
| --- | --- | --- |
| `/portal/shifts` | `sales.manage` (existing navigation entry) | BH11 while a shift is open; BH12 of the latest closed shift otherwise; BH01 dialog |
| `/portal/sales/refunds` | `sales.manage` | Refund requests to follow and execute; second tab with collections in *Cần đối soát* |
| `/portal/adjustments` | `refunds.approve` (existing navigation entry) | AD05 list and dialogs |

`/portal/sales/refunds?request=<id>` and `/portal/adjustments?request=<id>` open one request, so a reload keeps it. `/portal/sales/refunds` belongs to the `sales` section and adds no menu entry. It is reached from a "Yêu cầu hoàn" button on the table board, from "Xem yêu cầu đã gửi" in BH07, and from the backlog in BH11. No new route replaces BH05 or BH06: BH07 and the cancellation dialogs open over the current screen.

| Action | Permission | Open shift |
| --- | --- | --- |
| Cancel items or an order | `sales.manage` | No (X2) |
| Create a refund request | `refunds.request` | No (F1) |
| Approve or reject | `refunds.approve`, and not the requester | No |
| Execute a refund, record its result | `sales.manage` | Execute: yes. Record a result: no (F14) |
| Open or close a shift | `sales.manage` | – |

The client hides or disables controls from the server's `allowedActions`. The server makes the decision.

## Design references

Figma file: https://www.figma.com/design/uFGpsRjt8VmGoUInMn4XNA, pages "Cafe · Prototype · Bán hàng & Phòng học" (BH) and "Cafe · Prototype · Quản trị" (AD). Dialog bodies and footers are slot frames on the page "Internal Only Canvas". Texts were read from an export of the file; screenshots were not checked.

| Screen | Node | Content read | Planned component |
| --- | --- | --- | --- |
| BH01 · Dialog · Mở ca | `8683:2330` (body `9346:3502`) | "Mở ca thu ngân"; "Ca 01 · Minh · Đã chốt lúc 22:00"; "Tiền bàn giao 675.000 ₫"; "Tiền bổ sung (VND)" 0 with "0 ₫", "100.000 ₫", "500.000 ₫"; "Tiền đầu ca 675.000 ₫"; scrolling "Công việc bàn giao" (`9370:313`): "DH001 · Bàn B01 · Chưa thu", "DP001 · Phòng Mộc · Đã đặt"; "Đóng", "Xác nhận mở ca" | `OpenShiftDialog` |
| BH11 · Màn chính · 4 trạng thái, State/BH11 | `8683:2904`, `8813:309541` | "Đóng ca", "Ca 01 · Minh"; "Kiểm tra cuối ca": "Đơn phục vụ còn mở", "Phòng đang sử dụng", "Giao dịch chờ xử lý"; checkbox "Đã xử lý hết tồn đọng"; "Tiền đầu ca", "Thu tiền mặt trong ca", "Hoàn tiền mặt trong ca", "Tiền mặt kỳ vọng"; "Tiền mặt thực đếm (VND)", "Chênh lệch", "Giải trình nếu chênh lệch"; "Xác nhận đóng ca"; "Công việc chưa hoàn tất sẽ chờ ca sau nhận khi mở ca." | `ShiftPage`, `CloseShiftForm` |
| State/BH11Fee, State/BH11Counter | `8813:431666`, `8813:431740` | Same layout with other sample values | – |
| State/BH11Pending | `8813:431814` | "Chưa thể đóng ca"; "Tồn đọng": "Phòng Mộc · DP001 Đang sử dụng", "DH001 Chưa thanh toán"; "Về xử lý đơn"; "Bàn giao sang ca đang mở" (`8703:9186`) | Its list is reused as `BacklogList`; the block is not built (C2) |
| BH11Handover · Dialog · Bàn giao tồn đọng | `8703:9192`; body `8871:316124`, footer `8871:316131` | "Chỉ chọn ca nhận đang mở và có quyền nhận."; "Ca / Nhân viên nhận: Ca 02 · Hà · Đang mở"; "Nội dung: DH001 và lượt thuê DP001"; "Xác nhận bàn giao", "Hủy" | Not built (C2) |
| BH11Difference · Dialog · Giải trình chênh lệch | `8703:9335`; body `8871:316161`, footer `8871:316176` | "Kỳ vọng 675.000 ₫", "Thực đếm 670.000 ₫", "Chênh lệch −5.000 ₫"; required "Giải trình"; "Lưu giải trình và đóng ca", "Kiểm đếm lại" | `ShiftDifferenceDialog` |
| BH12 · Màn chính · 4 trạng thái, State/BH12 | `8683:3003`, `9371:346` | "Ca đã chốt", "Thông tin chỉ đọc"; "Kết quả đối soát tiền mặt": "Tiền đầu ca 500.000", "Thu tiền mặt 175.000", "Thu chuyển khoản 0", "Tiền mặt kỳ vọng 675.000", "Tiền thực đếm / bàn giao", "Chênh lệch", "Số khoản thu trong ca 1"; "Chờ ca sau nhận" list (`9371:378`); "Mở ca mới" (`9371:381` → BH01), "Đăng xuất" | `ClosedShiftSummary` |
| BH07 · Dialog · Điều chỉnh và hoàn tiền (640px) | `8685:2335`; body `8871:315287`, footer `8871:315302` | "DH001 · Chọn đúng khoản cần xử lý."; "Đơn đã thanh toán · Biên lai BL001"; "Đã thu 175.000 ₫"; "Khoản đề nghị hoàn: Trà đào × 1 · 45.000 đ"; required "Lý do"; "Xử lý có phê duyệt · Đơn đã thu giữ nguyên lịch sử. Chỉ hoàn sau khi yêu cầu được duyệt."; "Gửi yêu cầu hoàn 45.000 đ", "Xem yêu cầu đã gửi", "Về biên lai" | `RefundRequestDialog` |
| AD05 · Duyệt điều chỉnh và hoàn tiền | `8692:6471` | Table "Yêu cầu / Đơn", "Nội dung", "Số tiền", "Người gửi", "Trạng thái", "Thao tác"; samples YC001 "Chờ duyệt", YC002 "Đã duyệt", YC003 "Đã hoàn", YC004 "Từ chối" | `RefundRequestTable` |
| AD05Detail · 3 trạng thái: State/AD05Detail | `8692:6581`, `8865:315140`; body `8865:315149`, footer `8865:315161` | "DH001 · Người gửi: Minh"; "Căn cứ xử lý": "Đã thu 175.000 ₫", "Đề nghị hoàn 45.000 ₫", "Lý do: … Không vượt số tiền còn được hoàn."; "Duyệt yêu cầu", "Từ chối", "Quay lại" | `RefundRequestDetail` |
| State/AD05Approved | `8871:316962`; body `8871:316971`, footer `8871:316976` | "Yêu cầu đã duyệt"; badge "Cần xử lý"; "YC001 được duyệt 45.000 đ. Phê duyệt chưa đồng nghĩa đã hoàn tiền."; "Xác nhận hoàn tiền mặt" | `RefundExecutionDialog` on the sales side (C8) |
| State/AD05History | `8871:316991`; body `8871:317000`, footer `8871:317014` | "Kết quả điều chỉnh"; "Đã hoàn thành · Đã hoàn tiền"; "Thu ban đầu 175.000 ₫", "Đã hoàn 45.000 ₫", "Thu ròng 130.000 ₫"; "Về danh sách" | `RefundRequestDetail`, completed state |
| AD05Reject · Dialog · Từ chối yêu cầu (560px) | `8692:6957`; body `8871:317042`, footer `8871:317048` | "YC001"; "Lý do bắt buộc"; "Xác nhận từ chối", "Hủy" | `RefundDecisionDialog` |
| AD05 · Dialog · detail | `8762:155810` | Generated detail of a table row | – |
| AD01 · State/AD01Permissions (hidden) | rows `8691:5550`, `8691:5555`, `8691:5558` | Sales staff: "Mở / đóng ca" Được phép; "Đề nghị hoàn tiền" Được phép; **"Tự duyệt hoàn tiền" Không được phép** | Source for F6 |
| BH04Detail · Thông tin đơn | `8703:7256` | Hidden "Đề nghị điều chỉnh" | `OrderDetailDialog` action |
| BH05Reconcile, BH06 | see [Payment, receipts and customer display](payment-and-receipts.md#design-references) | "Đề nghị điều chỉnh" in the BH06 footer. BH05Reconcile has no such button in Figma; BL-060 added it | Existing dialogs |

### Figma findings

- **Closing with a backlog.** BH11 and BH12 say unfinished work waits for the next shift; BH11Pending and BH11Handover say the opposite. The first pair matches UC-049 (C2).
- **No approval input.** AD05Detail shows facts under "Căn cứ xử lý" but does not collect a basis (C10).
- **Only cash refunds.** "Xác nhận hoàn tiền mặt" is the only execution button. No frame shows a refund for a transfer.
- **BH07 shows one item with a fixed amount.** There is no control for choosing a source, quantity or amount.
- **BH12 has no refund row**, so its sample adds up only because nothing was refunded. A row is added (S12).
- **Backlog wording.** The list shows booking code DP001 both as in use and as booked (C12).
- **Legacy wireframes** POS02 "Mở ca" (`8645:985`) and POS08 "Đóng ca" are superseded and were not used.
- **Missing states.** No Figma frame exists for the screens below:

  | Screen | Missing |
  | --- | --- |
  | Cancel item dialog (POS cart, order detail) | Whole dialog: quantity, quick reasons, reason, new total, conflict with the kitchen, blocked because prepared |
  | Cancel order dialog | Whole dialog, blocked reasons, cancelled order result |
  | BH07 request dialog | Choosing the source, item quantities, "Số tiền khác", over the limit, nothing left to refund, sent result |
  | BH07 from BH05Reconcile | Refund of a collection in *Cần đối soát* |
  | `/portal/sales/refunds` | Whole page: refund list, *Cần đối soát* tab, empty, loading and error states |
  | Execution dialog | Method choice, transfer start, recording a result, *Chờ xử lý*, refused by the bank, no open shift, not enough drawer cash |
  | AD05 dialogs | Basis for approval, withdrawal, own request, already decided by someone else |
  | Preparation queue | Label "Đang chờ hoàn" and an order whose remaining units are all on hold |
  | `/portal/shifts` | No open shift, first shift, loading and error states |
  | BH01 | No previous shift, another person opened first, handover changed |
  | BH11, BH12 | Failed close, totals changed while counting, *Cần đối soát* cash row, refund row, empty backlog |

  These states use existing portal patterns (Mantine dialogs, `Alert`, the shared table and pagination). The owner decided on 2026-12-16 to build them this way without new frames. The PR description repeats this list.

## Domain model

### Refund request states

| `status` | ERD | Extra condition | Label | Amount held |
| --- | --- | --- | --- | --- |
| `PENDING_APPROVAL` | `ChoDuyet` | – | Chờ duyệt | Yes |
| `APPROVED` | `DaDuyet` | No refund transaction | Đã duyệt | Yes |
| `APPROVED` | `DaDuyet` | Refund transaction `PENDING` | Chờ xử lý | Yes |
| `FAILED` | `Loi` | The last attempt was refused | Chờ xử lý (note "Lần hoàn gần nhất bị từ chối") | Yes |
| `COMPLETED` | `HoanTat` | Refund transaction `SUCCEEDED` | Đã hoàn | No; counted as refunded |
| `REJECTED` | `TuChoi` | – | Từ chối | No |

```text
PENDING_APPROVAL ── approve ──> APPROVED ── execute cash ─────────────> COMPLETED
       │                           │                                        ^
       │                           └─ execute transfer ─> APPROVED + PENDING┤ result: succeeded
       │                                  ^                    │            │
     reject                               │ execute again      └─ refused ─> FAILED
       v                                  └────────────────────────────────────┘
    REJECTED <── withdraw (approver, no pending transaction) ── APPROVED, FAILED
```

*Chờ xử lý* covers exactly two cases: an approved request with a refund waiting for its result, and a refund refused by the bank (`FAILED`), which keeps its own note. A request rejected by an approver is *Từ chối*, never *Chờ xử lý*. None of the held states is shown as refunded. `COMPLETED` and `REJECTED` are final.

### What a request points to

| Target | When | Amount |
| --- | --- | --- |
| `ALLOCATION` | Confirmed collection; one allocation from items, one surcharge or one room charge | 1 … refundable |
| `COLLECTION` | Collection in *Cần đối soát* whose reason cannot be rechecked | Exactly the amount received |

### Order and line states

| State | Set by | Effect |
| --- | --- | --- |
| Line: `cancelledQuantity` > 0 | X5 | Line stays; amount uses ordered − cancelled (BL-058 R9) |
| Line: fully cancelled | X5 | Label "Đã hủy" (BL-058 R13) |
| Order `CANCELLED` | X6 | Read-only; no payment, no items, no queue entry |
| Order `PAID` with refunds | F16 | Stays `PAID`; `refundedAmount` is shown next to it |

### Shift

| Value | Definition |
| --- | --- |
| State | Open while `closedAt` is empty |
| Opening cash | Previous shift's counted cash (0 for the first) + top-up |
| Expected cash | Opening cash + cash received in the shift − cash refunds completed in the shift |
| Difference | Counted − expected; negative means cash is missing |
| Handover cash | The counted cash |

## Business rules

### Cancellation (UC-045)

| # | Rule | Source |
| --- | --- | --- |
| X1 | Cancelling needs `sales.manage`; without it the server refuses. Forwarding to an approver is not offered (C15). | UC-045 step 2, 2b; ERD |
| X2 | A reason of 1–255 characters after trimming is mandatory. The dialogs offer the quick reasons "Khách đổi ý" and "Nhập nhầm", which fill the field and can be edited. No open shift is needed, because no money moves and UC-045 does not ask for one. | UC-045 step 1, preconditions; `YEU_CAU_HUY.ly_do` |
| X3 | Only an `OPEN` order with no confirmed collection can be changed. An order locked by a pending QR or a *Cần đối soát* collection is refused with the reason; staff resolve the payment first. | UC-045 title; CL-20; BL-060 P17 |
| X4 | The cancelled quantity is a whole number from 1 to the line's remaining quantity (ordered − prepared − cancelled). **Prepared units cannot be cancelled**: in a partly prepared line, only the unprepared part can. When this blocks staff, the message says what to do instead: collect the payment, then request a refund. | UC-045 steps 2–3; ERD quantity check; D18 |
| X5 | One transaction increases `cancelledQuantity`, recomputes the order amounts, removes the units from the queue, and stores the line, quantity, reason, actor and time. The line and its original quantity are never deleted. | UC-045 steps 3–4; US-045 |
| X6 | Cancelling an order cancels every remaining unit and sets the order to `CANCELLED`, with one reason. It is refused if any unit is prepared, or if the order carries an event surcharge or a room charge. Staff can then still cancel individual items; the other charges stay due. An order with nothing left on it can be cancelled this way. | UC-045 title, step 3, 3a; CL-24 |
| X7 | **This replaces BL-058 R8a.** A sent line decreases only through a cancellation with a reason. The cart's − and remove controls on sent lines open the cancellation dialog (− starts at 1, remove at the whole remaining quantity). A line cancelled down to zero is never deleted; it stays with the label "Đã hủy". The old quantity change (`PATCH /orders/:id/items/:itemId`) has no other use and is removed: BL-058 already adds units as a new line and never edits the note of a sent line. Unsent draft lines do not change. | Owner (D17); US-045 "lịch sử không bị xóa"; C14 |
| X8 | Cancelling never ends table use, a rental or a reservation. A cancelled order no longer blocks releasing the table. | UC-045 3a; BL-045; BL-058 R21 |
| X9 | A paid part goes to the refund flow; the original transaction stays. | UC-045 2a; CL-20 |

### Refund (UC-046, UC-047)

| # | Rule | Source |
| --- | --- | --- |
| F1 | Creating a request needs `refunds.request`, an original collection and a reason of 1–255 characters. It needs no open shift. | UC-046 preconditions, step 1; permission grants |
| F2 | Refundable amount of an allocation = allocated amount − completed refunds − held amounts. Held means every request in `PENDING_APPROVAL`, `APPROVED` or `FAILED`. | UC-046 step 2; `PhanBoThu.soConHoanDuoc()` |
| F3 | One request points to one allocation, with a whole amount from 1 to the refundable amount. Refunding two sources takes two requests. A refund of a collected surcharge or room charge is the only supported form of adjustment (C5). | UC-046 steps 1, 2a, 4a; `YEU_CAU_HOAN.ma_phan_bo` |
| F4 | The check and the hold happen in one transaction. Of two simultaneous requests, the second sees the first one's hold. | UC-046 step 3, 3a; BL-062 |
| F5 | For the items source, staff choose either lines and quantities (the amount is the sum of unit prices and cannot be edited), or "Số tiền khác" without items. Units already in a held or completed request cannot be chosen again. Cancelled units cannot be chosen. | UC-046 step 1; backend schema `returnedItems`; Figma BH07; D25 |
| F6 | Approving or rejecting needs `refunds.approve`. **The requester can never decide their own request**, even if they hold both keys. | UC-046 step 4; use case diagram; Figma AD01 "Tự duyệt hoàn tiền: Không được phép"; D19 |
| F7 | Both decisions need a basis of 1–255 characters, stored with the approver and time. Rejecting releases the hold. | UC-046 step 4; US-046 |
| F8 | Approval moves no money and changes no amount, report or drawer. | Figma AD05Approved; UC-047 |
| F9 | Execution needs an `APPROVED` or `FAILED` request with no pending refund transaction, and an open shift, for cash and transfer alike. The refund belongs to the shift open at execution; the collection keeps its own shift. | UC-047 preconditions, step 4; US-049 |
| F10 | **Cash**, for a collection made by either method (D21): the confirmation records a `SUCCEEDED` refund and completes the request. Staff hand over the cash after the confirmation succeeds. | UC-047 steps 2–4 |
| F11 | **Manual transfer**, for a collection made by either method (D21): staff start the refund, which records a `PENDING` refund and shows *Chờ xử lý*. They send the money in the bank's own application, then record the result. The method is stored on the refund transaction. The customer's bank account is never stored or asked for. | UC-047 steps 2–3, 3a |
| F12 | Recording a result: "Đã chuyển thành công" needs the bank reference (1–50 characters, unique) and completes the request; "Ngân hàng từ chối" sets `FAILED`; "Chưa rõ" changes nothing. | UC-047 steps 3–4, 3a; `GIAO_DICH.ma_tham_chieu_ngan_hang` |
| F13 | A pending or refused refund keeps the hold and never reduces revenue. A refused refund can be executed again. | UC-047 3a; US-047; C6 |
| F14 | Recording the result of a transfer does not need an open shift: the shift was set at execution and the drawer is not affected. | UC-049 1a; D21 |
| F15 | A request is refunded at most once. While a refund is pending, or after completion, another execution is refused, whatever its `requestId`. A repeated result with the same content is ignored. | UC-047 4a; BL-062; BL-071 |
| F16 | A refund never changes the order status, the order total, the original collection or the receipt, and never allows collecting the order again. | UC-046, UC-047; BL-060 R2 |
| F17 | A surcharge refund frees no seat. A room refund keeps the rental and its billing. No refund releases a table or room. | UC-047 4b |
| F18 | An approver can withdraw an `APPROVED` or `FAILED` request that has no pending refund. It becomes `REJECTED` with a basis and releases the hold. Without this, an amount could stay held forever. | Owner (D20); derived from UC-047 step 4 |
| F19 | Units chosen in F5 that are not prepared yet leave the work to prepare while the request is held; the queue and the order detail show them with the label "Đang chờ hoàn" and no prepare action. They return if the request is rejected or withdrawn, and stay out with the label "Đã hoàn" once it is completed. An order stays in the "Chờ làm" tab, after the orders with work, while its only open units are on hold. `cancelledQuantity` does not change, because the order is paid (CL-20). | Owner (D23); UC-045 step 3, 2a; CL-20 |
| F20 | A collection with reason `LATE_PAYMENT`, `AMOUNT_MISMATCH`, `REFERENCE_MISMATCH` or `SOURCE_INVALID` can only be refunded **in full**, for the amount actually received, through the same request, approval and execution steps as any other refund. Completing it resolves the collection, unlocks its order and has no effect on revenue. `ORDER_UPDATE_FAILED` and `NO_OPEN_SHIFT` keep "Kiểm tra lại giao dịch" and cannot be refunded before they are settled. | Owner (D22); BL-060 D20, D22; backend schema (`EXCLUDED`) |
| F21 | A cash refund larger than the expected cash in the open shift is refused, with the available amount and the suggestion to refund by transfer. | Owner (D29) |

### Shift (UC-048, UC-049)

| # | Rule | Source |
| --- | --- | --- |
| S1 | At most one shift is open at the counter. It belongs to the counter, not to a login; the person who opened it is recorded as responsible. Every user with `sales.manage` works in it and may close it. | Owner (D26); UC-048 postcondition; BL-063 |
| S2 | Signing in never opens a shift. Opening copies no orders and no collected money. | UC-048 4b |
| S3 | Opening cash = counted cash of the latest closed shift + top-up. The top-up is a whole number ≥ 0, default 0. Without a previous shift, the handover is 0. | UC-048 steps 2–3, 1a |
| S4 | Opening and accepting the handover are one transaction. If someone else opened first, or the latest closed shift is no longer the one shown, opening is refused and the dialog shows the current situation. | UC-048 step 4, 4a |
| S5 | Expected cash = opening cash + cash received in this shift − cash refunds completed in this shift. Transfers are shown but never counted in the drawer. The top-up is not revenue. | UC-049 step 1, 1a; `CaQuay.tienKyVong()` |
| S6 | Cash received includes cash collections in *Cần đối soát* (`ORDER_UPDATE_FAILED`), because the money is in the drawer. They appear on their own row. Settling one later changes neither its shift nor the expected cash. | BL-060 P7, P13; UC-049 4b; D27 |
| S7 | The server derives the backlog (see [Backlog entries](#backlog-entries)). | UC-049 step 3 |
| S8 | Closing needs a counted amount (whole number ≥ 0) and a confirmation that the listed backlog was checked. If an unfinished item is missing from the confirmed list, the server refuses and returns the new list. | UC-049 steps 2–3, A12–A13 |
| S9 | If the difference is not 0, an explanation of 1–255 characters is mandatory. | UC-049 step 2, US-049; `giai_trinh` |
| S10 | If expected cash changed since the form was loaded, closing is refused until the user confirms the new amount, whether the form's own refetch or the server reports it. The old and the new amount are shown; the counted amount and the explanation stay in the form. | Derived from UC-049 A14 (lock and recompute) |
| S11 | Closing is one transaction: it stores the counted cash, explanation, time and backlog. Any failure leaves the shift open with nothing stored, and staff can retry. No receiving shift is needed. | UC-049 step 4, 3a, 4a, A14 |
| S12 | A closed shift is read-only. Collections and refunds keep their shift; later ones belong to the shift open when they are confirmed or executed. | UC-049 4b; BL-063; BL-060 P13 |
| S13 | Without an open shift nothing can be collected, refunded (F9) or ordered, and no guest can be checked in or start a walk-in rental (BL-057 D22, 2026-12-22). A checkout or room transfer is refused only when it must create a new order; the message has the "Mở ca" link. Preparation, cancellation, refund requests, approvals and receipts still work. | US-049; BL-058 R2; `DON_HANG` creating shift; C13 |
| S14 | Every closed-shift message offers "Mở ca", which opens `/portal/shifts`. | UC-048; BL-060 scope |
| S15 | A pending QR, a *Cần đối soát* collection and a pending refund do not block closing; they are part of the backlog. | Owner (D27); UC-049 step 3, 4b; BL-060 P10, P13 |

### Backlog entries

| Kind | Included when | Shows |
| --- | --- | --- |
| `ORDER` | Order is open, or paid with unprepared items | Code, table/room/takeaway, paid, due, units to prepare |
| `RENTAL` | Rental is in use, or checked out and not confirmed ready | Booking code, room, status, linked order |
| `PAYMENT` | Pending QR, or unresolved *Cần đối soát* | Transaction code, amount, reason |
| `REFUND` | Request neither completed nor rejected | Request code, amount, status |

Entries link to the screen that resolves them. Held bookings are not included (C12).

### Every write

W1. Each write carries a client `requestId`. A repeated `requestId` for the same target returns the stored result and records nothing again; the same id for another target is refused. A failed attempt is not stored. (BL-060 P6; UC-047 4a)

W2. Each write is atomic: checks come first, and a failure changes nothing. (UC-045 to UC-049, failure postconditions)

W3. The client sends one request at a time, reuses the `requestId` after a lost response, and applies no optimistic update. (BL-060)

## Behavior

### Cancelling (no Figma frame)

1. **Entry.** In the POS cart and the order detail dialog, a sent line with remaining units offers "Hủy món"; an eligible order offers "Hủy đơn". If the order cannot be cancelled as a whole, the disabled button states why (prepared items, other charges, payment in progress). For prepared items, the text adds: "Thu tiền rồi lập yêu cầu hoàn."
2. **Item dialog.** It shows the item, the four counts, a quantity stepper (default 1, maximum the remaining quantity), the quick reasons "Khách đổi ý" and "Nhập nhầm", the mandatory reason and the new order total. Buttons: "Quay lại", "Xác nhận hủy".
3. **Order dialog.** It lists what will be cancelled and asks for one reason, with the same quick reasons. It states that the table or room stays in use.
4. **Conflict.** If the kitchen prepared units meanwhile, the dialog stays open with the new maximum and the typed reason.
5. After success, the cart, order lists, table board and queue refresh. Unsent draft lines are kept.

### Requesting a refund (BH07)

1. **Entry.** "Đề nghị điều chỉnh" in BH06, in the order detail dialog of a paid order, and in BH05Reconcile for reasons that cannot be rechecked. Without `refunds.request` it is disabled with the reason.
2. Each source row shows collected, refunded, held and refundable amounts. A source with nothing left is disabled.
3. For items, staff choose lines and quantities. Prepared and unprepared units have separate steppers, so it is clear which units leave the queue (F19). "Số tiền khác" replaces the steppers with an amount field.
4. The submit button repeats the amount ("Gửi yêu cầu hoàn 45.000 ₫").
5. On success the dialog shows the request code with "Chờ duyệt" and "Xem yêu cầu đã gửi". On `REFUND_AMOUNT_EXCEEDED` it reloads the amounts and keeps the reason.
6. From BH05Reconcile, the dialog shows the collection, its reason and the fixed full amount.

### Approving (AD05)

1. The list shows newest first, with a status filter (default "Chờ duyệt"), search by request or order code, and pagination.
2. The detail shows the source, collected, refunded and held amounts, items, reason, requester and time. A basis field is added above "Duyệt yêu cầu" and "Từ chối".
3. For the approver's own request, both buttons are disabled with "Người gửi không được tự duyệt".
4. If another approver decided first, the dialog shows that decision.

### Executing (sales side)

1. The refund list on `/portal/sales/refunds` has the same columns and puts requests that need action first.
2. "Hoàn tiền" on an approved request opens the execution dialog: amount, original method, and method choice. Both methods are always offered; the default follows the original method. No customer account field exists.
3. **Cash:** "Xác nhận hoàn tiền mặt". After success: "Đã ghi nhận. Đưa 45.000 ₫ cho khách."
4. **Transfer:** "Bắt đầu hoàn chuyển khoản", then "Ghi kết quả" with the three outcomes of F12. The dialog can be closed and resumed later.
5. Without an open shift, the dialog shows the message and "Mở ca". If the drawer does not hold enough cash, it shows the available amount and suggests a transfer (F21).
6. A completed request shows "Thu ban đầu", "Đã hoàn", "Thu ròng" and the refund's shift and time.
7. The tab "Cần đối soát" lists unresolved collections, including those without an order, with "Đề nghị hoàn" or a link to BH05.

### Opening a shift (BH01)

1. With no open shift, `/portal/shifts` shows the latest closed shift (BH12) and "Mở ca". For the first shift it shows an empty state with "Mở ca".
2. The dialog shows the previous shift, handover cash, top-up with quick amounts, opening cash and the backlog as it is **now**. Confirming accepts that backlog.
3. If a shift was opened meanwhile, the dialog closes and the page shows it, with who opened it and when.

### Closing a shift (BH11, BH12)

1. The page shows the backlog by kind with counts, the cash rows and the counting form.
2. The checkbox reads "Đã kiểm tra danh sách tồn để bàn giao ca sau". With an empty backlog it is replaced by "Không còn việc tồn".
3. The difference updates while typing. "Xác nhận đóng ca" with a difference of 0 closes at once; otherwise BH11Difference asks for the explanation or a recount.
4. If expected cash changes meanwhile, BH11Difference closes and the form shows the old and the new amount. "Dùng số mới" confirms the new one; until then closing is disabled (S10).
5. On a failed save: "Chưa lưu được. Ca vẫn đang mở." with a retry; all inputs stay.
6. On success the page shows BH12 with an added row "Hoàn tiền mặt" and, if present, "Trong đó cần đối soát".
7. The "Đăng xuất" button in BH12 uses the existing sign-out.

### Impact on existing features

| Area | Change |
| --- | --- |
| Cart and line changes (BL-058 R8a) | Replaced by X7. [POS ordering and preparation queue](pos-and-preparation.md) points here. |
| Order amounts (BL-058 R9) | The formula stays; `cancelledQuantity` becomes non-zero for the first time. Items = Σ (ordered − cancelled) × unit price. Refunds change neither total nor paid amount; `refundedAmount` is separate. |
| Preparation queue | Cancelled units and cancelled orders disappear. Units held for a refund cannot be prepared and show "Đang chờ hoàn" (F19). With `NEXT_PUBLIC_LIVE_PREPARATION=true` the queue comes from the live API and shows none of this (see [Risks and limits](#risks-and-limits)). A prepare action that is too late gets the existing quantity or not-found error. Room readiness and table release ignore these units. |
| BH05 | A cancelled order shows a read-only state without payment. Amounts exclude cancelled units. After an F20 refund completes, the order can be paid or cancelled again. |
| BH05Reconcile | "Đề nghị điều chỉnh" is active. With a request open, the dialog shows its code and status instead. |
| BH06, receipts | "Đề nghị điều chỉnh" is active. Receipt content, reprints and the email stay as first issued (BL-060 R2). Completed refunds appear on screen below the receipt and are not printed. |
| Customer display | No refund, hold or shift data is shown (BL-060 CD3). A cancelled order returns the display to idle. Cancelled units are not listed; this already works. |
| Shift gates | POS, payment and checkout read the shift store. The bank simulator's "close shift" and "reopen shift" events go through it and no longer write the shift directly. |
| Expected cash | Cash collections (BL-060) add to the shift that received them; cash refunds subtract from the shift that paid them, even if the collection belongs to an older shift. |
| Reports and audit (BL-064/065) | No change. They read backend data and will receive the actions listed above. |

## Revision for the BL-062 pull request (2026-12-19)

Status: **approved by the owner on 2026-12-19** (decisions D33–D38). The rules X1–X9, F1–F21, W1–W3 and decisions D17–D32 stay as approved on 2026-12-16. What changes is the contract proposal, the branch and the pull request's scope.

### What the backend serves on 2026-12-19

- **Nothing for BL-062.** There is no endpoint for orders, order lines, cancellations, payments, refund requests or refund transactions. BL-062 therefore stays on the fixture adapter, like BL-058 and BL-060/061.
- **The data model is unchanged** since this specification was approved: `ItemCancellationRequest`, `RefundRequest` (`PENDING_APPROVAL`, `APPROVED`, `REJECTED`, `COMPLETED`, `FAILED`), `PaymentTransaction` (`COLLECTION`/`REFUND`, `PENDING`/`SUCCEEDED`/`RECONCILIATION_REQUIRED`), `PaymentAllocation`. Gaps G7–G13 still hold.
- **The open backend shift pull request (BL-063) agrees with BL-062** on three points: a cash refund subtracts from the expected cash of the shift that executed it (F9, S5); the held refund states are `PENDING_APPROVAL`, `APPROVED` and `FAILED` (F2); shift actions need `sales.manage` (D19). It also adds drawer movements (`CASH_IN`, `CASH_OUT`), which reopens D28 when BL-063 is integrated. It is not merged, so the shift store stays on the fixture (see [Shift contract preview](#shift-contract-preview-bl-063)).
- **Conventions** the backend uses everywhere: action sub-paths with a verb (`POST /bookings/:id/cancel`, `POST /shifts/:id/close`, `POST /rooms/:id/enter-maintenance`), the error envelope `{ error: { code, message } }` with `INVALID_INPUT` for validation and `SESSION_REQUIRED` for a missing session, and pages `{ items, pagination: { page, pageSize, totalItems, totalPages } }` with `pageSize` ≤ 50.

### Contract changes (proposal)

The table in [API and DTO](#api-and-dto-proposal) now uses the backend conventions. Request and response bodies are unchanged.

| Before | Now |
| --- | --- |
| `POST /orders/:id/items/:itemId/cancellations` | `POST /orders/:id/items/:itemId/cancel` |
| `POST /orders/:id/cancellation` | `POST /orders/:id/cancel` |
| `POST /refund-requests/:id/approval` | `POST /refund-requests/:id/approve` |
| `POST /refund-requests/:id/rejection` (reject or withdraw) | `POST /refund-requests/:id/reject` and `POST /refund-requests/:id/withdraw` (D34) |
| `POST /refund-requests/:id/execution` | `POST /refund-requests/:id/execute` |
| `POST /refund-requests/:id/result` | unchanged |
| `400 VALIDATION_ERROR` | `400 INVALID_INPUT` |

The fixture returns the new codes, and each API function names its path in a comment, so replacing a fixture body with `staffRequest` needs no change in hooks or components.

### Answers of 2026-12-19

D33–D38 in [Decisions](#decisions) record the answers: BL-062 stays on the fixture and does not wait for a backend API; withdrawing is its own action; refunds read the fixture shift store; the work continues on `feat/refunds-and-shifts`; the proposed contract goes to the backend team; the plan is updated next.

## Live API integration (BL-054, BL-055, BL-056)

Status: **approved by the owner on 2026-12-19** (decisions D39–D48). This part of the pull request replaces the fixture adapters of BL-054, BL-055 and BL-056 with HTTP calls wherever the backend serves an endpoint. The backend team decided not to change its paths or response shapes, so every mismatch below is resolved on the frontend.

| Backlog | Backend on 2026-12-19 | In this pull request |
| --- | --- | --- |
| BL-054 · Rooms, rates and maintenance (UC-028, UC-029) | Room directory, create, edit, soft delete, maintenance impact, enter and exit maintenance | Integrate (L1–L9) |
| BL-055 · Room availability (UC-030) | Guest and staff availability calendars | Integrate (V1–V10) |
| BL-056 · Online booking, assisted booking, cancellation, no-show (UC-031–033, UC-036) | Staff list, detail, create, cancel, no-show; guest verification, create, management token, lookup, cancel | Integrate (B1–B14, K1–K9) |
| BL-057 · Check-in, extension, transfer, checkout | **Served** (backend merged 2026-12-21) | Live behind `NEXT_PUBLIC_LIVE_ROOMS` since 2026-12-22 ([Live API integration (BL-057)](study-room-check-in-out.md#live-api-integration-bl-057)) |
| BL-058, BL-060, BL-061, BL-062 | **Not served** | Stay on the fixture |
| BL-063 · Cashier shifts | **Open backend pull request, not merged** | Not integrated (M6); see [Shift contract preview](#shift-contract-preview-bl-063) |
| BL-059 · Preparation queue | Served; already behind `NEXT_PUBLIC_LIVE_PREPARATION` | No change |

Out of scope: guest amenity and sort filters (D46), a date range on the staff booking list (D47), any backend change, and the real check-in flow.

Sources: backlog rows BL-054 to BL-057 and BL-063; the backend's OpenAPI descriptions and request schemas for rooms, room availability and bookings as merged on 2026-12-18, and the open cashier-shift pull request (read only); the backend team's note of 2026-12-19 (availability paths `/public/rooms/availability` and `/rooms/availability`, pages `{ items, pagination: { page, pageSize, totalItems, totalPages } }`, other mismatches adapted on the frontend); [Study room management](study-room-management.md), [Study room booking](study-room-booking.md), [Study room check-in, extension, transfer and checkout](study-room-check-in-out.md); `.agents/data-fetching.md` and the live integrations of tables, events and the preparation queue.

### Common rules

| # | Rule |
| --- | --- |
| M1 | Staff calls use `staffRequest` (cookie session); guest calls use `requestJson`. The base address is `NEXT_PUBLIC_API_BASE_URL`. Every response is parsed with zod at the API boundary; hooks and components keep their signatures where the shape allows it. |
| M2 | Errors arrive as `{ error: { code, message } }` and become `ApiError(status, code)`. Users see the frontend translation for the code, never `message`. |
| M3 | **One switch, `NEXT_PUBLIC_LIVE_ROOMS`** (default `false`), moves BL-054, BL-055 and BL-056 to HTTP together, because they share rooms and bookings. With the switch on, the BL-057 actions (check-in, walk-in, extension, transfer, checkout, ready) are hidden and the booking detail says that check-in is not available yet. With it off, everything stays on the fixture as today. *Ended (2026-12-22): the same switch also serves BL-057, and the rental actions are back in live mode; see [Live API integration (BL-057)](study-room-check-in-out.md#live-api-integration-bl-057), N1.* |
| M4 | Paginated responses use the shared `paginationSchema` (`page`, `pageSize` ≤ 50, `totalItems`, `totalPages`). The booking list's `total`/`pageCount` are renamed in the fixture too, so one schema serves both modes. |
| M5 | `401 SESSION_REQUIRED` follows the existing portal behavior. `403 FORBIDDEN` shows the existing permission message. `429 RATE_LIMITED` shows "Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút" and does not retry by itself. `500 BOOKING_POLICY_INVALID` and `ROOM_POLICY_INVALID` show a configuration error. |
| M6 | BL-063 stays on the fixture shift store until the backend shift pull request is merged; it is integrated in one follow-up change, as the backend team asked (D42). |
| M7 | No optimistic updates. Writes invalidate the keys listed in [Query keys (integration)](#query-keys-integration). |
| M8 | Times are sent as an Asia/Ho_Chi_Minh `date` with `HH:MM` boundaries where the backend asks for them, and read from `startsAt`/`endsAt` instants. The client never builds an instant without the fixed `+07:00` offset. |

### BL-054 · Study rooms

| Frontend today (fixture) | Backend | Change |
| --- | --- | --- |
| Whole list in React state; filter, sort and page on the client | `GET /rooms?page&pageSize&search&status&sort` | Server pagination and search (L1) |
| Sorts `code`, `name`, `capacity`, `rate` | `id.asc`, `code.asc/desc`, `name.asc/desc`, `hourlyRate.asc/desc` | Capacity sort hidden in live mode (D44) |
| Filters capacity and status | Status only | Capacity filter hidden in live mode (D44) |
| Code generated `P01…` on the client | `code` required, unique, ≤ 10 characters, upper-cased | Code field in the dialogs (L2, D43) |
| No minimum duration field | `minimumDurationMinutes` required | Field added (L3, D43) |
| `amenities: string`, required | `string \| null`, optional, ≤ 200 | Empty text sent as `null` |
| `hasUsageHistory` decides delete | Delete answers 409 with the reason | Delete always offered; 409 explains (L5) |
| Maintenance: notice and "reopen" only | Impact preview, enter with one resolution per held booking, exit | Enter-maintenance flow (L6–L8, D48) |

- **L1.** The list sends `page`, `pageSize`, `search`, `status` and `sort` in the request and the query key, resets to page 1 when criteria change, and recovers to the last valid page when totals shrink.
- **L2.** The code is pre-filled with the next `P..` code and can be edited; it is trimmed and upper-cased. `409 ROOM_CODE_EXISTS` keeps the dialog open with the error under the field. Soft-deleted rooms keep their codes.
- **L3.** Minimum duration is entered in minutes and shown as hours and minutes; default 60 for a new room.
- **L4.** Editing sends only changed fields (`PATCH`). Status is never sent; it changes only through the maintenance actions.
- **L5.** Delete shows the backend reason: `ROOM_IN_USE`, `ROOM_HAS_FUTURE_BOOKING`, `ROOM_HAS_OUTSTANDING_CHARGE`, `ROOM_HAS_RENTAL_HISTORY`.
- **L6.** "Tạm ngừng hoạt động" on an active room loads `GET /rooms/:id/maintenance-impact`: held bookings and active rentals. With an active rental the action is blocked and the rental is listed.
- **L7.** For each held booking the Admin chooses "Chuyển phòng" (a target room) or "Hủy" (a reason of 1–255 characters). `POST /rooms/:id/enter-maintenance` sends every resolution. `409 ROOM_MAINTENANCE_PLAN_CHANGED` reloads the preview and keeps the choices that still apply; `BOOKING_SLOT_TAKEN`, `ROOM_CAPACITY_EXCEEDED` and `422 ROOM_UNAVAILABLE` mark the failing booking. The dialog uses existing portal patterns; Figma has no frame for it.
- **L8.** The answer's `manualContacts` (bookings without an email) are shown with name and phone so staff can call the guests.
- **L9.** "Mở lại" calls `POST /rooms/:id/exit-maintenance`; `409 ROOM_NOT_IN_MAINTENANCE` refreshes the row.

Writes need `rooms.manage`; reading needs a staff session. The page keeps its navigation permission.

### BL-055 · Availability

| Frontend today | Backend | Change |
| --- | --- | --- |
| `GET /public/room-availability?date&guestCount` | `GET /public/rooms/availability?date&guestCount&page&pageSize[&startTime&endTime&amenities&sort]` | Path and query (V1) |
| `GET /room-schedule?date&guestCount` | `GET /rooms/availability?…` (`rooms.manage` or `sales.manage`) | Path and query (V1) |
| `{ date, opensAt, closesAt, slotMinutes, bookingWindow, rooms }` | `{ items, pagination, date, timeZone, opensAt, closesAt, slotMinutes, bookingWindow, window, advisoryNote, emptyMessage }` | Rooms move to `items`, paginated (V2) |
| Guest room: `busy: { start, end }[]` | `slots`: 32 half-hour cells `{ startTime, endTime, startsAt, endsAt, available }`, plus `roundingMinutes`, `amenities`, `estimate` | Grid reads cells (V3) |
| Staff room: `blocks[]` with `AWAITING_READY` | `busyIntervals[]`: `kind`, `status` `HELD` \| `IN_USE`, optional `bookingId`, `bookingCode`, `rentalId`, `startsAt`, `endsAt`, `contactName`, `phone` | Blocks read intervals (V5) |
| `contacts[]` beside the grid | Not returned | Built from the intervals (V6) |

- **V1.** The guest page calls the public calendar; the staff schedule and the assisted-booking dialog call the staff calendar. Past dates are allowed only for staff.
- **V2.** Both pages request `pageSize=50` and show page controls under the grid when `totalPages > 1`. Changing date, guest count or time range returns to page 1.
- **V3.** A cell can be selected only when `available` is true. A selection is a run of consecutive available cells in one room; the existing selection rules stay.
- **V4.** When the user has picked a time range, the request adds `startTime` and `endTime`; rooms then carry `estimate` and the summary shows it. Without a range the summary keeps the client preview, labelled as an estimate.
- **V5.** The staff grid shows `HELD` and `IN_USE`. Rentals waiting for "Xác nhận sẵn sàng" exist only in the fixture. *The backend now serves `AWAITING_READY` with `rentalId` (N8 in [Live API integration (BL-057)](study-room-check-in-out.md#live-api-integration-bl-057)).*
- **V6.** The staff contacts panel lists intervals with `contactName` and `phone`, ordered by start, with `bookingCode` when present.
- **V7.** `advisoryNote` (English server text) is not shown; the existing Vietnamese note stays. `emptyMessage` is replaced by the existing empty state.
- **V8.** `bookingWindow` limits the guest date picker, as today.
- **V9.** Availability is advisory; a booking that loses the slot gets `409 BOOKING_SLOT_TAKEN` (B8).
- **V10.** `429 RATE_LIMITED` keeps the last grid on screen with the message of M5.

### BL-056 · Staff bookings

| Frontend today | Backend | Change |
| --- | --- | --- |
| `/room-bookings…` | `/bookings…` | Paths (B1) |
| `code` | `bookingCode` (`DP007`) | Renamed (B2) |
| `room: { id, code, name }` | `roomId`, `roomCode`, `roomName` | Flat fields (B2) |
| `estimatedAmount`, `hourlyRate` on every booking | Only on create: `estimate`, `estimateNote` | No amount in the detail in live mode (B4) |
| `allowedActions` with `CHECK_IN`; `checkInBlocker`, `rental` | `allowedActions`: `CANCEL`, `MARK_NO_SHOW` | Check-in hidden (M3, B5) |
| Create `{ roomId, start, end, guestCount, contactName, phone, email }` | `{ roomId, date, startTime, endTime, guestCount, contactName, phone, email? }` | Converted in the API layer (B6) |
| Cancel without a reason | `{ reason }`, 1–255 | Reason field (B7) |
| Criteria: page, size, search, status, room, sort | Same plus `fromDate`, `toDate` | Date range not used (D47) |

- **B1.** `GET /bookings`, `GET /bookings/:id`, `POST /bookings`, `POST /bookings/:id/cancel`, `POST /bookings/:id/no-show`; permission `rooms.manage` or `sales.manage`.
- **B2.** One `RoomBooking` model for both modes: `bookingCode`, flat room fields, `createdAt`. The fixture produces the same shape.
- **B3.** Buttons follow `allowedActions`; the client never derives eligibility.
- **B4.** The create result shows `estimate.amount` with the note that the price is locked at check-in.
- **B5.** In live mode a `CHECKED_IN` booking shows its status only, without a rental link. *Ended (2026-12-22): the backend returns `rental` and "Chi tiết" opens the live BH10; see [Live API integration (BL-057)](study-room-check-in-out.md#live-api-integration-bl-057).*
- **B6.** The interval is sent as the Vietnam date and the `HH:MM` boundaries of the selection; staff may record an interval that already started.
- **B7.** Cancel asks for a mandatory reason, with quick reasons "Khách báo hủy" and "Đặt nhầm", in both modes.
- **B8.** Error codes follow the backend in both modes: `BOOKING_SLOT_TAKEN` (was `SLOT_CONFLICT`), `ROOM_CAPACITY_EXCEEDED` (was `CAPACITY_EXCEEDED`), `CUSTOMER_BOOKING_CONFLICT` (was `GUEST_OVERLAP`), `ROOM_UNAVAILABLE`, `ROOM_NOT_FOUND`, `BOOKING_NOT_FOUND`, `BOOKING_NOT_CANCELLABLE`, `INVALID_INPUT` (was `VALIDATION_ERROR`, `INVALID_TIME_RANGE`).
- **B9.** `409 BOOKING_CONFLICT` (writes still busy after the server's retries) keeps the dialog open with "Hệ thống đang bận, thử lại"; the user retries by hand.
- **B10.** A booking shorter than the room minimum is allowed, as on the backend; the dialog warns that billing uses the minimum (D45). The fixture no longer returns `BELOW_MINIMUM_DURATION` for bookings.
- **B11.** `MARK_NO_SHOW` appears only after the hold grace, as the server decides.
- **B12.** After create, cancel or no-show, the staff calendar and the booking list refresh.
- **B13.** The client always sends `sort`; the screen's default stays `start-desc`, while the backend default is `start-asc`.
- **B14.** Search sends the trimmed text (≤ 100 characters). Phone search needs at least three digits on the server.

### BL-056 · Guest booking and lookup

| Frontend today | Backend | Change |
| --- | --- | --- |
| `POST /public/email-verifications { email, purpose }` → `{ maskedEmail, expiresAt }` | `POST /public/room-bookings/verification { email }` → `202 { challenge, expiresAt, conditions: { holdGraceMinutes, cancellationDeadlineMinutes } }` | One verification for both purposes (K1) |
| `POST /public/room-bookings { …, verificationCode }` → `{ booking, confirmationEmailSent }` | `POST /public/room-bookings { …, date, startTime, endTime, email, challenge, code }` → `201 { booking, deliveryStatus: SENT \| FAILED }` | Body and result (K2, K3) |
| `POST /public/booking-lookups { email, verificationCode }` → `{ token, expiresAt, bookings }` | `POST /public/room-bookings/management { email, challenge, code }` → `{ accessToken, expiresAt }`, then `POST /public/room-bookings/lookup` (Bearer) → `{ email, bookings }` | Two calls (K4) |
| `POST /public/room-bookings/:id/cancel` with the lookup token | `POST /public/room-bookings/cancel { bookingCode }` (Bearer) | Body and auth (K5) |
| Guest bookings use the staff `RoomBooking` | `bookingCode`, room, `guestCount`, `status`, stay, `cancellationDeadlineAt`, `createdAt`; no id, contact or actions | Own guest schema (K6) |

- **K1.** The code has six digits, is valid 10 minutes and allows 5 wrong attempts. `challenge` lives in component state only, never in storage or the URL. "Gửi lại mã" is offered after one minute; `429 RATE_LIMITED` shows the cooldown.
- **K2.** Creating consumes the code; after `VERIFICATION_INVALID` or `VERIFICATION_EXPIRED` the guest requests a new code. A refused booking leaves nothing behind.
- **K3.** `deliveryStatus: FAILED` shows the booking as created with "Chưa gửi được email xác nhận, hãy lưu mã đặt phòng".
- **K4.** The management token lives in memory for its 15 minutes. When it expires (`401 BOOKING_ACCESS_REQUIRED`) the lookup page asks for a new code.
- **K5.** Cancel is offered while `cancellationDeadlineAt` is in the future; the server decides, and `BOOKING_NOT_CANCELLABLE` refreshes the list.
- **K6.** Guest cards use the guest schema; no guest response carries contact details.
- **K7.** `conditions` replaces the fixture's hold and cancellation values in the booking notice.
- **K8.** `403 ORIGIN_REJECTED`, `503 ROOM_BOOKING_VERIFICATION_UNAVAILABLE` and `503 EMAIL_SEND_FAILED` show "Chưa thể gửi mã lúc này".
- **K9.** Public routes must be called from an allowed origin: the backend's `CORS_ORIGIN`, or the same-origin proxy described in `.env.example`.

### Shift contract preview (BL-063)

Recorded for the follow-up change; nothing here is built in this pull request.

| Frontend fixture contract | Backend pull request |
| --- | --- |
| `GET /cashier-shifts/current` | `GET /shifts/current` (`409 SHIFT_NOT_OPEN` without a shift) |
| `GET /cashier-shifts/opening-preview` | `GET /shifts/handover-preview` |
| `POST /cashier-shifts` | `POST /shifts/open` |
| `GET /cashier-shifts/current/closing-preview` | Part of `GET /shifts/current` (live expected cash) |
| `POST /cashier-shifts/:id/closure` | `POST /shifts/:id/close` |
| `GET /cashier-shifts/latest-closed` | `GET /shifts/:id`, `GET /shifts?status=CLOSED` (history, `reports.read`) |
| No drawer movements (D28) | `POST /shifts/current/cash-movements` (`CASH_IN`, `CASH_OUT`, reason, `requestId`), counted in expected cash |

Expected cash on the backend = opening + cash collections (including `RECONCILIATION_REQUIRED`) − cash refunds + cash in − cash out. This matches S5 and F21 except for the drawer movements, which reopen D28.

### Query keys (integration)

| Key | Used by | Invalidated by |
| --- | --- | --- |
| `['private', 'study-rooms', criteria]` | Room list | Create, edit, delete, enter and exit maintenance |
| `['private', 'study-rooms', id, 'maintenance-impact']` | Maintenance dialog | Enter maintenance, any booking write |
| `['public', 'room-availability', …]` (kept) | Guest grid | Guest create and cancel |
| `['private', 'room-schedule', …]` (kept) | Staff grid, assisted booking | Every booking write, maintenance |
| `['private', 'room-bookings', …]` (kept) | List and detail | Every booking write, maintenance |

### Fixture changes

The fixture stays the default and works without a backend. It changes only where the shared schema changes: booking code and room fields (B2), pagination keys (M4), cancel reason (B7), error codes (B8, B10), the availability envelope and cells (V2–V5), room code and minimum duration (L2, L3), and the guest verification steps (K1–K6). It keeps `AWAITING_READY` and the BL-057 actions. *Since 2026-12-22 live mode serves them too; only payment and receipt entries stay hidden (BL-057 N5).*

### Risks and limits (integration)

- Live mode mixes live rooms and bookings with fixture POS, rentals and shifts. Room orders created in POS refer to fixture rentals, not to live bookings.
- The guest flow needs a working email server on the backend; without it, live guest booking cannot be tested end to end.
- Browser checks against a live backend depend on the backend team's deployment. Checks that cannot reach it run against a local backend started from the merged main branch, and the report says which.

## API and DTO (proposal)

| Method and path | Purpose | Permission |
| --- | --- | --- |
| `POST /orders/:id/items/:itemId/cancel` | Cancel units (X1–X5) → `Order` | `sales.manage` |
| `POST /orders/:id/cancel` | Cancel the order (X6) → `Order` | `sales.manage` |
| `GET /orders/:id/refund-sources` | Refundable sources of a paid order (F2, F5) | `refunds.request` |
| `GET /payments?status=NEEDS_RECONCILIATION&page=&pageSize=` | Unresolved collections, with or without an order; paginated | `sales.manage` |
| `GET /refund-requests?status=&search=&page=&pageSize=` | Paginated list `{ items, pagination }` | `refunds.approve` or `sales.manage` |
| `GET /refund-requests/:id` | Detail | same |
| `POST /refund-requests` | Create and hold (F1–F5, F20) | `refunds.request` |
| `POST /refund-requests/:id/approve` | Approve (F6, F7) | `refunds.approve` |
| `POST /refund-requests/:id/reject` | Reject (F7) | `refunds.approve` |
| `POST /refund-requests/:id/withdraw` | Withdraw an approved or refused request (F18, D34). Only the approver may call it, and never the requester of that request (F6) | `refunds.approve` |
| `POST /refund-requests/:id/execute` | Pay cash or start a transfer (F9–F11) | `sales.manage` |
| `POST /refund-requests/:id/result` | Record a transfer result (F12) | `sales.manage` |
| `GET /cashier-shifts/current` | Existing (BL-058 G1); gains fields. Fixture paths for BL-063; the backend pull request uses `/shifts/…` ([preview](#shift-contract-preview-bl-063)) | `sales.manage` |
| `GET /cashier-shifts/opening-preview` | Previous shift, handover cash, current backlog | `sales.manage` |
| `POST /cashier-shifts` | Open (S3, S4) | `sales.manage` |
| `GET /cashier-shifts/current/closing-preview` | Cash rows and backlog (S5–S7) | `sales.manage` |
| `POST /cashier-shifts/:id/closure` | Close (S8–S11) | `sales.manage` |
| `GET /cashier-shifts/latest-closed` | BH12 | `sales.manage` |

```ts
type CancelItemInput = { quantity: number; reason: string; requestId: string };
type CancelOrderInput = { reason: string; requestId: string };

type RefundSource = {
  allocationId: number;
  paymentId: number;
  kind: 'ITEMS' | 'SURCHARGE' | 'ROOM_CHARGE';
  label: string;
  collected: number;
  refunded: number;
  held: number;
  refundable: number;
  /** ITEMS only. */
  items: { orderItemId: number; name: string; unitPrice: number; preparedAvailable: number; unpreparedAvailable: number }[];
};

type RefundItem = { orderItemId: number; preparedQuantity: number; unpreparedQuantity: number };

type CreateRefundInput = {
  target: { kind: 'ALLOCATION'; allocationId: number } | { kind: 'COLLECTION'; paymentId: number };
  amount: number;
  /** Empty for a money-only adjustment and for a COLLECTION target. */
  items: RefundItem[];
  reason: string;
  requestId: string;
};

type RefundRequest = {
  id: number;
  code: string; // "YC001"
  status: 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'COMPLETED' | 'FAILED';
  processing: boolean; // derived "Chờ xử lý": pending refund, or FAILED
  order: { id: number; code: string } | null; // null for a collection without an order
  payment: { id: number; code: string; method: PaymentMethod; amount: number; shift: ShiftRef };
  source: { kind: RefundSource['kind'] | 'COLLECTION'; label: string };
  /** The source's amounts, so AD05 needs no call to the sources endpoint (it needs `refunds.request`). */
  sourceAmounts: { collected: number; refunded: number; held: number; refundable: number };
  amount: number;
  items: (RefundItem & { name: string })[];
  reason: string;
  requestedBy: { id: number; name: string };
  requestedAt: string;
  decision: { by: { id: number; name: string }; basis: string; at: string } | null;
  refund: {
    id: number; code: string; method: PaymentMethod; status: 'PENDING' | 'SUCCEEDED';
    shift: ShiftRef; startedAt: string; completedAt: string | null; bankReference: string | null;
  } | null;
  allowedActions: ('APPROVE' | 'REJECT' | 'WITHDRAW' | 'EXECUTE' | 'RECORD_RESULT')[];
};

type DecideRefundInput = { basis: string; requestId: string };
type ExecuteRefundInput = { method: PaymentMethod; requestId: string };
type RefundResultInput = { requestId: string } & (
  | { outcome: 'SUCCEEDED'; bankReference: string }
  | { outcome: 'REFUSED' }
  | { outcome: 'UNKNOWN' }
);

type ShiftRef = { id: number; code: string }; // "Ca 01"
type BacklogEntry = {
  key: string; // "ORDER:12"
  kind: 'ORDER' | 'RENTAL' | 'PAYMENT' | 'REFUND';
  code: string;
  location: string | null;
  order: { id: number; code: string } | null; // the linked order
  paid: number;
  due: number;
  pendingUnits: number;
  state: string; // enumeration value of the entry's own kind
  targetId: number;
};
type ShiftCash = {
  opening: number; cashCollected: number; cashInReconciliation: number; cashRefunded: number;
  expected: number; transferCollected: number; transferRefunded: number; collectionCount: number;
};
type OpenShiftInput = { previousShiftId: number | null; topUp: number; requestId: string };
type CloseShiftInput = {
  countedCash: number;
  explanation: string | null;
  expectedCash: number; // what the user confirmed (S10)
  backlogKeys: string[]; // what the user confirmed (S8)
  requestId: string;
};
type ClosedShift = ShiftRef & {
  employeeName: string; openedAt: string; closedAt: string; cash: ShiftCash;
  countedCash: number; difference: number; explanation: string | null; backlog: BacklogEntry[];
};
```

`cashCollected` already includes `cashInReconciliation`. `previousShiftId`, `expectedCash` and `backlogKeys` are used only to detect stale data; the server computes every amount itself.

### Additive changes to existing DTOs

- `Order`: `allowedActions` gains `CANCEL_ITEMS`, `CANCEL_ORDER`, `REQUEST_REFUND` and loses `CHANGE_ITEMS`; `cancelBlockers: ('ITEMS_PREPARED' | 'OTHER_CHARGES' | 'PAYMENT_IN_PROGRESS')[]`; `amounts.refunded`.
- `OrderItem`: `refundHeldQuantity` and `refundedQuantity`, the unprepared units on hold and refunded (F19). `remainingQuantity` excludes both. `status` gains `REFUND_HELD` and `REFUNDED` for a line with nothing left to prepare and no prepared unit. Both counts default to 0 when parsed, because the live preparation API does not send them.
- `PreparationOrderSummary`: `refundHeldUnits`, default 0 for the same reason.
- `PaymentSummary`: `refunds: RefundRequest[]`.
- `Payment`: `refundRequest: { id, code, status } | null` and `resolvedAt: string | null`. `unresolvedPayments` excludes resolved ones.
- `GET /cashier-shifts/current`: `shift` gains `code` and `openingCash`.
- `PATCH /orders/:id/items/:itemId` is removed (X7).

### Error codes

| HTTP | Code | Meaning |
| --- | --- | --- |
| 400 | `INVALID_INPUT` | Missing reason or basis, invalid quantity, amount or counted cash |
| 400 | `EXPLANATION_REQUIRED` | Difference without explanation (S9) |
| 403 | `FORBIDDEN` | Missing permission |
| 403 | `SELF_APPROVAL_NOT_ALLOWED` | F6 |
| 404 | `ORDER_NOT_FOUND`, `ORDER_ITEM_NOT_FOUND`, `PAYMENT_NOT_FOUND`, `REFUND_REQUEST_NOT_FOUND` | Unknown target |
| 409 | `CANCEL_QUANTITY_EXCEEDED` | More than remains; returns the remaining quantity (X4) |
| 409 | `ORDER_NOT_CANCELLABLE` | X6; returns `cancelBlockers` |
| 409 | `ORDER_CHANGE_NOT_ALLOWED`, `ORDER_ALREADY_PAID`, `ORDER_CANCELLED`, `PAYMENT_PENDING`, `PAYMENT_NEEDS_RECONCILIATION` | X3; existing codes of BL-058 and BL-060 |
| 409 | `REFUND_NOT_ALLOWED` | Collection not confirmed, or a reason that can still be rechecked |
| 409 | `REFUND_AMOUNT_EXCEEDED` | F2; returns the refundable amount |
| 409 | `REFUND_ITEMS_UNAVAILABLE` | Units already cancelled, held or refunded (F5) |
| 409 | `REFUND_STATE_CHANGED` | Already decided, or not in a state for this action |
| 409 | `REFUND_IN_PROGRESS`, `REFUND_ALREADY_COMPLETED` | F15 |
| 409 | `BANK_REFERENCE_USED` | F12 |
| 409 | `INSUFFICIENT_DRAWER_CASH` | F21; returns the available amount |
| 409 | `SHIFT_NOT_OPEN` | F9, S13 |
| 409 | `SHIFT_ALREADY_OPEN`, `SHIFT_HANDOVER_CHANGED` | S4; returns the current shift or preview |
| 409 | `SHIFT_ALREADY_CLOSED` | Closed by someone else |
| 409 | `SHIFT_TOTALS_CHANGED`, `BACKLOG_NOT_CONFIRMED` | S10, S8; returns the new preview |
| 500 | `SHIFT_CLOSE_FAILED` | S11; the shift stays open |

## Fixture adapter

- **Shift store.** One store owns all shifts, open and closed. It is the only writer. `getCurrentShift`, `assertShiftOpen`, the payment store, refund execution, checkout and the bank simulator use it.
- **Seed** *(fixture)*: shift 1 is closed with a 500.000 ₫ top-up, no movements and 500.000 ₫ counted. Shift 2 is open and receives the existing seeded orders and collections, so every total follows from stored data.
- **Refund store.** It reads allocations and collections from the payment state and owns requests, holds and refund transactions. Seed *(fixture)*: one request in each of *Chờ duyệt*, *Đã duyệt*, *Chờ xử lý*, *Đã hoàn* and *Từ chối*, from two seeded employees. A request created by the signed-in user shows F6.
- **Cancellation** is part of the order store. No order seed is cancelled by hand.
- **Idempotency** uses the existing `replay` mechanism (W1).
- **Demo flags.** The existing session key `cafeinn.fixture.shift` keeps `closed` (start without an open shift) and gains `none` (first shift: no shift, order or collection is seeded) and `fail-close` (the next close fails once, S11). With `closed`, shift 2 is closed through the normal closing step after seeding.
- **Actors and permissions.** The fixture reads the current session from the query cache, where the portal keeps the answer of `GET /auth/session`, and uses its account for `requestedBy`, the approver and the responsible person. No API function takes an actor. It does not enforce `FORBIDDEN`; the UI gates by permission as in BL-060.
- Writes are synchronous after the simulated delay, so simultaneous requests are processed in order. This shows the rules but does not prove database concurrency.
- State lives in one browser tab and resets on reload, as in BL-055–061. An approver in another tab does not see requests from this tab. Signing out and in again in the same tab keeps the state, so one tab can show both roles.

## Decisions

Decisions D17–D32 are the owner's answers of 2026-12-16.

| # | Topic | Decision |
| --- | --- | --- |
| D1 | One specification | Both items share this document because refunds need the shift and the shift totals need refunds. |
| D2 | Feature boundaries | Cancellation extends `orders`. Refunds and shifts become their own features with public entry points. `app/` composes them. |
| D3 | Cancelled history | Lines and orders are never deleted; counts and labels show what was cancelled. |
| D4 | Empty orders | An order whose items are all cancelled stays open until staff use "Hủy đơn". Closing it automatically could cancel an order the guest is about to refill. |
| D5 | Refund amount for items | Computed from unit price × quantity. Free amounts are a separate choice. |
| D6 | Where refunds are executed | On the sales side, not in AD05 (C8). |
| D7 | Request detail | One detail component serves both lists; buttons depend on `allowedActions`. |
| D8 | *Chờ xử lý* | One label for pending and refused refunds, with a note for the cause (C6). |
| D9 | Transfer refunds | Recorded in two steps by staff; no provider integration. This does not weaken BL-060 D3, which concerns incoming money. |
| D10 | Refunds and receipts | The receipt is unchanged; refunds are shown beside it. |
| D11 | Shift page | One route shows the open shift or the latest closed one; no tabs. |
| D12 | Closing with a backlog | Allowed after confirming the list; BH11Pending's block and BH11Handover are not built (C2, C3). |
| D13 | Backlog at opening | Computed at opening time. Preparation and cancellation continue without a shift, so the closing snapshot may be outdated. The snapshot stays visible in the closed shift. |
| D14 | Expected cash is visible while counting | As in Figma. Blind counting is not requested by any source. |
| D15 | Labels | "Đề nghị điều chỉnh", "Yêu cầu hoàn", "Chờ duyệt", "Đã duyệt", "Chờ xử lý", "Đã hoàn", "Từ chối"; amounts use "₫" everywhere. |
| D16 | Dependencies | None added. |
| D17 | Reducing a sent line | Always a cancellation with a reason (X7); replaces BL-058 R8a. Quick reasons "Khách đổi ý" and "Nhập nhầm". A line reduced to zero stays as "Đã hủy". A second way to remove a sent item would let staff avoid the reason. |
| D18 | Prepared items on an unpaid order | Cannot be cancelled. The message says to collect the payment and then request a refund, because a prepared item has a cost that an approver should judge. |
| D19 | Roles | Create: `refunds.request`. Approve: `refunds.approve`, never the requester. Execute: `sales.manage`. |
| D20 | Meaning of *Chờ xử lý* | `APPROVED` with a refund in progress, and `FAILED` (refused by the bank) with its own note; never `REJECTED`. The hold stays and a retry is allowed. Withdrawing (F18) requires a basis. |
| D21 | Refund method | Cash or manual transfer for every refund, whatever the original method. Stored on the refund transaction. No customer bank account is stored. No provider API. |
| D22 | Collections in *Cần đối soát* | Only a full refund, through request, approval and execution. The order can then be collected again. A transfer is never assigned to another order by hand. |
| D23 | Paid, unprepared units | Leave the work to prepare from the request on, labelled "Đang chờ hoàn"; they return if it is rejected or withdrawn. |
| D24 | Unpaid surcharge or room charge | No waiver or reduction until the backend can store it. |
| D25 | Free refund amount | Allowed for the items source as "Số tiền khác", without items. |
| D26 | Shift ownership | One shift for the counter. Anyone with `sales.manage` may close it; the audit log names them. |
| D27 | Closing with money in progress | Allowed with a pending QR, *Cần đối soát* or a pending refund; they are listed. A QR confirmed later belongs to the next shift, or becomes `NO_OPEN_SHIFT`. |
| D28 | Legitimate drawer movements | Fixture behavior treats drawer movements as zero. Live BL-063 supports authorized non-sales CASH_IN and CASH_OUT using server totals. See the live drawer recovery contract below. |
| D29 | Drawer limit | A cash refund above the expected cash is refused; the message suggests a transfer (F21). |
| D30 | Cancelling without a shift | Allowed; no money moves. |
| D31 | Checkout without a shift | Refused only when a new order must be created; the message has the "Mở ca" link. |
| D32 | Sales-side refund list | Its own route, `/portal/sales/refunds`. |
| D33 | BL-062 backend | Stays on the fixture adapter; it does not wait for a backend API (2026-12-19). |
| D34 | Withdraw | `POST /refund-requests/:id/withdraw` is separate from `reject`, so a withdrawal after approval can be told from a rejection (F18). Body `{ basis, requestId }`. |
| D35 | Shift source for refunds | Refund execution reads the fixture shift store until BL-063 is integrated. |
| D36 | Branch | The work continues on `feat/refunds-and-shifts` (owner, 2026-12-19). Pull request #23 was squash-merged, so `origin/main` is merged into the branch before the first code commit; otherwise the new pull request would show the BL-063 commits again. |
| D37 | Contract for the backend | The BL-062 contract in [API and DTO](#api-and-dto-proposal) is sent to the backend team now. |
| D38 | Plan | The implementation plan is updated after this revision: integration commits added, stacking removed. |
| D39 | Live switch | One `NEXT_PUBLIC_LIVE_ROOMS` flag, default off, for BL-054–056 together (M3). |
| D40 | Adapting to the backend | The frontend follows the backend's paths, names, error codes and pagination; the fixture produces the same shapes. |
| D41 | Check-in in live mode | Hidden until BL-057 has an API, so a live booking never reaches a fixture rental. *Ended: the backend API was merged on 2026-12-21 and check-in is live since 2026-12-22; see [Live API integration (BL-057)](study-room-check-in-out.md#live-api-integration-bl-057).* |
| D42 | Shifts | Not integrated in this pull request; one follow-up change once the backend pull request is merged (M6). |
| D43 | Room code and minimum duration | Both fields are added to the room dialogs although Figma AD04 has neither; the code is pre-filled with the next `P..` code (L2, L3). |
| D44 | Capacity filter and sort | Hidden in live mode, kept in fixture mode; the backend has neither (G24). |
| D45 | Short bookings | Allowed, as on the backend, with a warning that billing uses the room minimum (B10). |
| D46 | Guest filters | No amenity or sort filter on the guest page in this pull request. |
| D47 | Staff booking list | No date range filter. |
| D48 | Missing BL-054 item and maintenance flow | The pull request does not wait for the BL-054 item the backend team mentioned (G26). The enter-maintenance flow (L6–L8) is built with existing dialog patterns, without a Figma frame. |

## Backend gaps

| # | Gap | Needed from the backend |
| --- | --- | --- |
| G1 | No storage for the handover list or its acceptance | A table or a stored snapshot for each closed shift, and who accepted it |
| G2 | No endpoint for any action in this document | Confirm or change the proposed contract |
| G3 | "Thu chi hợp lệ" has no table | Confirm it is 0, or define drawer movements |
| G4 | Opening adjustment is signed | Reject negative values, or tell the owner why they are allowed |
| G5 | No constraint for one open shift | Transactional check, ideally backed by the database |
| G6 | Only the opener is stored for a shift | Record the closer; the audit actor is enough if that is confirmed |
| G7 | A refund request must reference an allocation, but a *Cần đối soát* collection has none | A direct link to the collection, and a way to mark it resolved. Today reports also require the original collection to be `SUCCEEDED` |
| G8 | Request does not store items, prepared/unprepared split or method | Store the items at creation; needed for holds, the queue and the later audit `returnedItems` |
| G9 | No state for a refund in progress; `FAILED` is undefined | Confirm the mapping in [Refund request states](#refund-request-states) |
| G10 | A refused attempt has no transaction status | Say whether a refused refund transaction is kept, and how; `refundTransactionId` is unique and can hold only one |
| G11 | Requester only in the audit log | Return it in the DTO and enforce F6 from it |
| G12 | Order cancellation has no reason field or audit action | An action such as `ORDER_CANCELLED`, or one `ITEM_CANCELLED` per line |
| G13 | No audit action for a failed or pending refund, a withdrawal or a resolved collection | Add them, or accept that they are not audited |
| G14 | No permission keys for cancelling, executing refunds or running a shift | Confirm `sales.manage` |
| G15 | Queue and readiness do not know units held by a refund | Exclude them (F19), or confirm another rule |
| G16 | A transfer refund may complete after its shift closed | Reports use the completion time and the refund's shift; confirm that combination |
| G17 | No storage for a waiver of an unpaid charge | Needed for UC-046 4a |
| G18 | Checkout without a shift | Confirm S13 and return `SHIFT_NOT_OPEN` from checkout and transfer. Also decide whether a refused checkout keeps the departure time of the first attempt (PR #23 review). |
| G19 | Live preparation queue | With `NEXT_PUBLIC_LIVE_PREPARATION=true` the queue and the prepare action use the live API, which does not know cancellations (X5) or refund holds (F19) made in the fixture. It needs both before the flag can be used together with BL-062 |
| G20 | Drawer limit | Check F21 in the same transaction as the refund |
| G21 | No API for check-in, rentals, extension, transfer, checkout or readiness (BL-057) | Needed before live mode can run a stay. *Closed on the backend (merged 2026-12-21); see [Live API integration (BL-057)](study-room-check-in-out.md#live-api-integration-bl-057).* |
| G22 | No API for orders, payments, receipts, cancellations or refunds (BL-058, BL-060–062) | The contract proposed in this document |
| G23 | The staff calendar has no "waiting for ready" state | Needed by BL-057. *Closed: `AWAITING_READY` with `rentalId`.* |
| G24 | The room directory has no capacity filter or sort | Add them, or confirm that AD04 drops them |
| G25 | Booking list and detail carry no price estimate | Return the estimate, or confirm it is shown only at creation |
| G26 | The backend team mentioned one missing BL-054 item in a new pull request; it was not found in the open pull requests | Name the item. *Closed: it was the room amenities, already read and written by the frontend; see [Study room management](study-room-management.md#live-api-integration-bl-054).* |
| G27 | There is no availability for a single room; KH08 reads page 1 with 50 rooms and picks the room from it | A calendar for one room, or confirm that the guest page may rely on 50 rooms |

## Open questions

None. The owner answered all sixteen questions on 2026-12-16 (D17–D32) and accepted every proposed answer of the 2026-12-19 revision (D33–D48).

## Implementation plan

Status: **approved by the owner on 2026-12-16**, with the adjustments in items 4 and 5 below. **Updated and approved by the owner on 2026-12-19:** one pull request instead of two (item 5), the BL-062 contract revision (items 6–7) and the live integration of BL-054–056 (items 8–11, commits 16–22).

Baseline before any change, on `feat/refunds-and-shifts` at `c66a57c` with only documents changed: `npm test` runs 397 tests, 397 pass. Baseline for BL-062 and the integration, at `eea6b6b` (BL-063 done, documents changed): 454 of 454 pass. It is measured again after `origin/main` is merged (step 0), because `main` brings the BL-049 tests.

### Confirmed choices

1. **The old line change is removed, not kept beside the cancellation** (X7). `changeOrderItem`, its `PATCH` contract and the action `CHANGE_ITEMS` have no use left. Commit 9 replaces their tests.
2. **New DTO fields are required**, and the affected tests change in the same commit, as decided for BL-060. The only defaults are the counts read by the live preparation API (`refundHeldQuantity`, `refundedQuantity`, `refundHeldUnits`), because that API already exists and does not send them.
3. **An order whose remaining units are all on hold stays in "Chờ làm"**, last and without a prepare action, so the kitchen sees why its work disappeared (F19).
4. **The fixture reads the signed-in account by itself.** API functions and hooks have no actor parameter, so their signatures are the ones the HTTP version will have. The application has no fixture for `GET /auth/session`: the portal loads that session and keeps it in the query cache. The fixture backend reads this cached session each time it records an actor (who opened a shift, requested or decided a refund). It sends no request of its own. Without a session, which happens only in tests, it uses a fixed demo employee.
5. **Two pull requests, the second one updated on 2026-12-19.** The first (#23: commits 1–7 and the BL-063 verification) is merged into `main` by squash. The second continues on `feat/refunds-and-shifts` (D36), not on a new branch. **Step 0** merges `origin/main` into it before any code commit, so the pull request shows only the new work and has the BL-049 changes of `main`. It holds commits 8–22.
6. **BL-062 endpoint names follow the backend** (D34, revision). The fixture API functions name the new paths in their comments. Withdrawing gets its own function, store method and hook (`withdrawRefund`, `useWithdrawRefund`); `rejectRefund` only rejects.
7. **Validation code.** New BL-062 code first uses `VALIDATION_ERROR`, like the stores it extends. Commit 16 then renames it to the backend's `INVALID_INPUT` in every fixture store, query mapping, translation and test in one step, so no store mixes the two.
8. **One switch for the live API** (D39): `NEXT_PUBLIC_LIVE_ROOMS`, read once in `src/shared/config/env.ts` beside the API address. Each API function of BL-054–056 branches on it, as `preparation.api.ts` does for `NEXT_PUBLIC_LIVE_PREPARATION`. Hooks and components do not read it, except the BL-057 controls (D41), which read one exported constant `liveRoomsEnabled`.
9. **The fixture adopts the backend shapes first, the HTTP calls come last.** Commits 17–21 change schemas, fixture and screens with the switch off, so every existing test and screen keeps running on the fixture. Commit 22 adds the HTTP branches only; switching the flag changes no shape.
10. **Study rooms move into the fixture backend.** The BL-054 page keeps its rooms in React state today, separate from the rooms that bookings use. Commit 17 makes the room state of `fixture-backend.ts` the only owner, with a study-room store, so the page, the availability grid and bookings see the same rooms in both modes, and the page pages and filters through the API like the live one.
11. **BL-057 stays on the fixture and is hidden in live mode** (D41). Its code is not changed except for the renamed booking fields.

### Next.js checks

Read in `node_modules/next/dist/docs/` (Next.js 16.4.6) before planning routes and layouts:

- `01-app/03-api-reference/04-functions/use-search-params.md`: in a production build, a static page whose Client Component calls `useSearchParams` fails without a `Suspense` boundary, while development appears to work. `/portal/sales/refunds` and `/portal/adjustments` read `?request`, filters and page, so both `page.tsx` files wrap their page in `Suspense`, as `sales/payment/page.tsx` does. `/portal/shifts` reads no search parameter and needs none.
- `01-app/03-api-reference/03-file-conventions/layout.md`: layouts do not rerender on navigation and cannot read search parameters. The three routes use the existing portal layout. `PortalShell` is a Client Component that reads `usePathname`, so its permission check follows navigation. No new layout is needed.
- `01-app/03-api-reference/03-file-conventions/page.md`: reading the `searchParams` prop opts a page into dynamic rendering. The pages keep the hook inside `Suspense`, like the other list pages.
- `01-app/01-getting-started/03-layouts-and-pages.md` and `01-app/03-api-reference/03-file-conventions/dynamic-routes.md`: a folder with `page.tsx` makes a route, and a segment is either static (matched exactly) or dynamic. The new static folders `shifts` and `adjustments` sit beside `[section]`, which now serves them as placeholders. The pages read do not state which one wins; the existing `sales` and `menu` folders already rely on the static one. The build output and browser check 1 verify it.

Each page exports a static `metadata` title, like the existing portal pages; the portal layout's template adds the suffix.

### Feature layout

Two new features. `shifts` and `refunds` have their own screens, permissions and cache, and `payments` is already large. Cancellation stays in `orders`, because it changes order lines and shares the order store, its errors and its cache updates.

| File | Responsibility | Commit |
| --- | --- | --- |
| **`src/features/shifts`** | | |
| `api/shift-fixture-state.ts` | `createShiftFixtureState({ nowIso })`: every shift, read-only `current`, `latestClosed`, `latest`, and the only two writers `open` and `close` (S1, S12) | 2 |
| `fixture.ts` | Public fixture surface for the composition root, orders and payments | 2 |
| `schemas/shift.schema.ts` | `ShiftCash`, `BacklogEntry`, opening and closing previews, `ClosedShift` | 3 |
| `api/shift-error.ts` | `ShiftError extends ApiError` with the current shift or new preview | 3 |
| `api/shift-cash.ts` | Pure over the fixture state: `shiftCashOf(state, shiftId)` (S5, S6); also used by F21 | 3 |
| `api/shift-backlog.ts` | Pure over the fixture state: `shiftBacklog(state)` (S7) | 3 |
| `api/shift-store.ts` | `createShiftStore(payments)`: opening preview, open, closing preview, close, latest closed (S1–S12) | 3 |
| `fixtures/shift.fixture.ts` | `readFixtureShiftMode(getStorage)` (`open`, `closed`, `none`), the one-shot `fail-close` flag, `seedShifts` | 2, 3 |
| `api/shifts.api.ts`, `api/shifts.queries.ts` | API functions parsed with zod; `shiftKeys`, query options, error keys, stale data | 4 |
| `hooks/use-opening-preview.ts`, `use-closing-preview.ts`, `use-latest-closed-shift.ts`, `use-shift-mutations.ts` | Query hooks; `useOpenShift`, `useCloseShift` | 4 |
| `shift-view.ts` | Pure: opening cash preview, difference and its sign, `closeState(...)` → `{ disabled, reasonKey }`, backlog groups, entry links, quick top-up amounts | 5 |
| `components/shift-page.tsx`, `close-shift-form.tsx`, `shift-difference-dialog.tsx`, `open-shift-dialog.tsx`, `closed-shift-summary.tsx`, `backlog-list.tsx`, `shifts.module.css` | BH11, BH11Difference, BH01, BH12 and the shared list | 5 |
| `components/open-shift-link.tsx`, `index.ts` | "Mở ca" link for every closed-shift message; public surface | 5 |
| `src/app/portal/shifts/page.tsx` | Route and `metadata` | 5 |
| **`src/features/orders`** (cancellation) | | |
| `api/order-store.ts` | `cancelOrderItem`, `cancelOrder` (X1–X8) | 8 |
| `components/cancel-item-dialog.tsx`, `cancel-order-dialog.tsx`, `cancel-reason-field.tsx` | Dialogs with quick reasons | 9 |
| **`src/features/refunds`** | | |
| `schemas/refund.schema.ts` | `RefundSource`, `RefundRequest`, inputs, paginated lists, refund actions | 10 |
| `api/refund-error.ts` | `RefundError extends ApiError` with refundable, available amount or current request | 10 |
| `api/refund-fixture-state.ts` | `createRefundFixtureState(payments)`: requests, refund transactions, holds; installs the refund resolvers (see [Shared fixture state](#shared-fixture-state)) | 10 |
| `api/refund-store.ts` | `createRefundStore(refunds)`: sources, unresolved collections, list, detail, create, approve, reject or withdraw, execute, record result (F1–F21) | 10 |
| `fixtures/refund.fixture.ts`, `fixture.ts` | `seedRefunds`; public fixture surface | 10 |
| `api/refunds.api.ts`, `api/refunds.queries.ts` | API functions; `refundKeys`, query options, error keys, stale data | 12 |
| `hooks/use-refund-sources.ts`, `use-refund-requests.ts`, `use-refund-request.ts`, `use-unresolved-collections.ts`, `use-refund-mutations.ts` | Query and mutation hooks | 12 |
| `refund-view.ts` | Pure: URL filters, amount from chosen items, `requestState(...)`, status label and note, execution choices, net amount | 13 |
| `components/refund-request-dialog.tsx`, `refund-source-picker.tsx`, `refund-item-picker.tsx`, `index.ts` | BH07 for an order source and for a *Cần đối soát* collection; public surface | 13 |
| `components/refund-request-table.tsx`, `refund-request-detail.tsx`, `refund-decision-dialog.tsx`, `adjustments-page.tsx`, `refunds.module.css` | AD05 | 14 |
| `components/refund-execution-dialog.tsx`, `refund-result-form.tsx`, `unresolved-collections-table.tsx`, `sales-refunds-page.tsx` | Sales-side list, execution and *Cần đối soát* tab | 14 |
| `src/app/portal/adjustments/page.tsx`, `src/app/portal/sales/refunds/page.tsx` | Routes, `Suspense`, `metadata` | 14 |
| **`src/features/study-rooms`** (integration) | | |
| `schemas/study-room.schema.ts` | Backend room DTO (`code`, `minimumDurationMinutes`, `amenities` nullable, `createdAt`, `updatedAt`), paginated page, maintenance impact and result; the form schema gains code and minimum duration | 17, 18 |
| `api/study-room-store.ts` | Fixture over the shared room state: list with search, status, sort and pages; create, edit, delete with the backend's 409 reasons; impact, enter and exit maintenance | 17, 18 |
| `api/study-rooms.api.ts`, `api/study-rooms.queries.ts` | API functions (`GET/POST /rooms`, `GET/PATCH/DELETE /rooms/:id`, `GET /rooms/:id/maintenance-impact`, `POST /rooms/:id/enter-maintenance`, `POST /rooms/:id/exit-maintenance`); `studyRoomKeys`, error keys | 17, 18, 22 |
| `hooks/use-study-rooms.ts`, `use-study-room-mutations.ts`, `use-maintenance-impact.ts` | Query and mutation hooks | 17, 18 |
| `study-room-list.ts` | Becomes URL-free criteria and sort options per mode; client filtering removed | 17 |
| `components/study-rooms-page.tsx`, `study-room-form-modal.tsx`, `study-room-dialogs.tsx`, `study-room-toolbar.tsx` | Server list, code and minimum duration fields, delete reasons, capacity controls hidden in live mode | 17 |
| `components/enter-maintenance-dialog.tsx` | Impact list, one resolution per held booking, manual contacts (L6–L8) | 18 |
| **`src/features/room-bookings`** (integration) | | |
| `schemas/room-booking.schema.ts` | Availability envelope with `items`, `pagination`, cells and `busyIntervals`; `RoomBooking` with `bookingCode`, flat room fields, `createdAt`; guest schemas for verification, receipt, management token, lookup and guest booking; shared `paginationSchema` | 19, 20, 21 |
| `api/public-room-bookings.api.ts`, `api/staff-room-bookings.api.ts` | Backend paths and bodies; HTTP branch | 19–22 |
| `api/room-booking-store.ts`, `api/room-fixture-state.ts`, `fixtures/room-bookings.fixture.ts` | Fixture answers the backend shapes and codes; cancel reason; challenge and management token | 19, 20, 21 |
| `room-schedule.ts`, `hooks/use-grid-selection.ts`, `components/room-grid.tsx` | Selection from available cells; date and `HH:MM` of a selection | 19 |
| `components/staff/room-schedule-page.tsx`, `contacts-panel.tsx`, `room-bookings-list-page.tsx`, `booking-detail-dialog.tsx`, `booking-actions-dialog.tsx`, `cancel-booking-dialog.tsx`, `assisted-booking-dialog.tsx` | Pages of rooms, contacts from intervals, cancel reason, renamed fields, BL-057 controls hidden in live mode | 19, 20, 22 |
| `components/guest/*` | Challenge flow, receipt with `deliveryStatus`, lookup with token, cancel by code, guest booking card | 21 |

### Shared fixture state

- **Composition root.** It stays `src/features/room-bookings/api/fixture-backend.ts`. New order: room state → `createShiftFixtureState` and `seedShifts` → POS state (receives the shift state) and its seed → payment state and its seed → `createRefundFixtureState` and `seedRefunds` → all stores. `resetFixtureBackend` keeps its `now` parameter and gains an optional account for tests. The room state carries `account()`, which the composition root connects to the cached session; every store reads the actor from it. With the mode `closed`, the root closes shift 2 through the shift store after seeding; with `none`, it seeds no shift, order or collection.
- **Shift state replaces the BL-058 flag.** `createPosFixtureState(room, { shift })` keeps the name `pos.shift`, but the object is now the shift state and `current` is read-only, so a direct write no longer compiles. Without the option it creates its own state with one open shift 1, or none for `shiftOpen: false`; existing tests therefore keep shift ids 1 and 2.
- **Readers of one source.** `assertShiftOpen`, `getCurrentShift`, `createOrder`, the payment blockers, `currentShiftId`, `lastShiftId` and the bank simulator all read `pos.shift`. The simulator's "close shift" event closes with counted = expected cash and the current backlog; "reopen shift" opens the next one. Both use the same writers as the store.
- **Checkout gate.** The room state gains a resolver slot `shift: { isOpen, currentId }`, like the existing payment slot. Its default is "open", so the room store still works alone. The POS state installs the real one. `checkOut` and `moveRental` test it before their first write, only when `attachToOrder` would create an order, and the new order stores the shift.
- **Cancellation.** `cancelOrderItem` raises the line's `cancelledQuantity`; `cancelOrder` does so for every remaining unit and sets `status = 'CANCELLED'`. Both then call the existing `syncOrderSummary`, which recomputes `itemsAmount` and `pendingItems` as BL-058 R9 and R12 describe, so the rental store, table release and queue follow without further changes. The fixture stores each cancellation with line, quantity, reason, actor and time. `deleteLine` is removed.
- **Refund resolvers.** Orders, payments and shifts must not import refunds, so two slots with neutral defaults are filled by the refund state:
  - on the POS state, `refundUnits(lineId)` → `{ held, refunded }` unprepared units. `remainingOf` subtracts both, which takes them out of preparation, room readiness and table release in one place (F19);
  - on the payment state, `refunds` → amounts held and completed per collection, resolved collections, cash and transfer refunds per shift, and open requests for the backlog.
- **Atomic hold.** The hold is not stored separately. It is the sum of the requests in `PENDING_APPROVAL`, `APPROVED` and `FAILED`, so a hold and its request cannot disagree. Creating a request checks the refundable amount and adds the request in one synchronous step, with every check before the first write.
- **Refund transaction.** Execution stores a separate record of kind `REFUND` (the ERD's `loai = Hoan`) with method, amount, the shift open at that moment, status and bank reference. It takes its number from the same `GD` sequence as collections but is not added to the collection list, so payment summaries, receipts and "one confirmed collection per order" stay as they are. Completing it, completing the request, resolving an F20 collection and recomputing the order summary are one step.
- **Order amounts.** `paidAmount` stays the collected amount. `amounts.refunded` is derived from completed requests, so `due` never becomes positive again (F16).
- **Resolved collections.** An F20 collection keeps `NEEDS_RECONCILIATION` and gains `resolvedAt`. The payment state's lock, `activePayment` and `unresolvedPayments` ignore resolved ones, which unlocks the order.
- **Idempotency.** Shift and refund writes use the same `processed` map with the prefixes `shift:` and `refund:`, check the target, and return a copy of the stored response (W1). The payment state's `replay` is generalized with a prefix and error factory instead of being copied. Cancellations use the order store's `replay`, extended to check the target.
- Delay, abort and clock follow `simulateRequest` and the injected `now`.
- **Study rooms (integration).** The room state's rooms are seeded from the BL-054 fixture as today and become writable through the study-room store only (commit 17). Codes, minimum duration and amenities are stored; a deleted room keeps its code and leaves every list. Entering maintenance cancels or transfers the held bookings in the same step as the status change, with every check first (L7).
- **Guest verification (integration).** The fixture issues a challenge string per request, keeps code, expiry and attempts per challenge, and issues a management token bound to the email. It keeps the demo code it shows today, so the demo stays usable without email.

### Changes outside the new features

Paths are under `src/features` unless they start with `src` or `docs`.

| File | Change | Why | Commit |
| --- | --- | --- | --- |
| `room-bookings/api/fixture-backend.ts` | Composition above; reads the shift mode, the flags and the cached session | One state per tab; actors without an API parameter | 2, 3, 10 |
| `room-bookings/api/room-fixture-state.ts`, `fixture.ts` | Shift resolver slot and its type; `account()` | Gate without a reverse import; one source for actors | 2 |
| `room-bookings/api/room-rental-store.ts`, `room-rentals.queries.ts` | `SHIFT_NOT_OPEN` when a new order is needed; `shiftId` on that order; stale-data mapping | S13, D31 | 6 |
| `room-bookings/components/staff/checkout-dialog.tsx`, `move-rental-dialog.tsx` | Error text with the "Mở ca" link | S14, D31 | 6 |
| `orders/api/pos-fixture-state.ts` | `shift` from the shift state; `refundUnits` slot; `remainingOf`; cancellation records; no `deleteLine` | One source; X5; F19 | 2, 8, 9, 11 |
| `orders/fixtures/pos.fixture.ts` | `readFixtureShiftOpen` moves to the shift fixture | One owner of the flag | 2 |
| `orders/schemas/order.schema.ts` | `cancelBlockers`, new actions, `amounts.refunded`, item counts and statuses, current shift `code` and `openingCash` | DTO changes above | 3, 8, 9, 10, 11 |
| `orders/api/order-store.ts`, `order-error.ts`, `orders.api.ts` | Cancellation functions; `changeOrderItem` removed; `CANCEL_*` and `REQUEST_REFUND` actions | X1–X8 | 8, 9, 10 |
| `orders/api/orders.queries.ts` | New error codes and their stale data; `orderKeys.shift` keeps its value `['private', 'cashier-shifts', 'current']` | Invalidation below | 4, 8 |
| `orders/hooks/use-current-shift.ts` | No logic change; its query options are exported from `orders/index.ts` for the shift page | One query for the current shift | 4 |
| `orders/hooks/use-order-mutations.ts` | `useCancelOrderItem`, `useCancelOrder`; `useChangeOrderItem` and `usePendingOrderItemIds` removed | X7; the dialog blocks repeated clicks | 9 |
| `orders/pos-view.ts` | `sentLineActions` returns cancel quantities; `cancelOrderState`; `lineStatusView` for held and refunded lines | X6, X7, F19 | 9, 11 |
| `orders/components/pos/pos-page.tsx` | Opens the dialogs; "Mở ca" asks before unsent lines are lost, through the existing `leaving` dialog | X7, S14 | 7, 9 |
| `orders/components/pos/order-panel.tsx`, `order-line.tsx` | Closed-shift link; − and remove open the dialog; "Hủy đơn" | S14, X6, X7 | 7, 9 |
| `orders/components/order-detail-dialog.tsx` | "Hủy món", "Hủy đơn", "Đề nghị điều chỉnh", refunded amount | Behavior | 9, 13 |
| `orders/components/table-board.tsx` | Closed-shift link; "Yêu cầu hoàn" button | S14; entry to the refund list | 7, 14 |
| `orders/components/order-line-preparation.tsx`, `components/preparation/preparation-line.tsx`, `preparation-order-card.tsx`, `preparation-detail.tsx` | Label "Đang chờ hoàn" or "Đã hoàn"; no prepare action for those units | F19 | 11 |
| `orders/api/preparation-store.ts`, `schemas/preparation.schema.ts` | Queue keeps orders with only held units, last; `refundHeldUnits` | F19 | 11 |
| `payments/api/payment-fixture-state.ts`, `payment-store.ts`, `bank-simulator.ts` | Shift source; `refunds` slot; resolved collections; shared `replay` | S13, F20 | 2, 3, 10 |
| `payments/schemas/payment.schema.ts` | `amounts.refunded`, `refunds`, `refundRequest`, `resolvedAt` | DTO changes above | 10 |
| `payments/hooks/use-payment-mutations.ts`, `orders/hooks/use-order-mutations.ts` | Existing mutations also refresh the shift entries | Drawer and backlog change | 4 |
| `payments/components/payment-page.tsx` | "Mở ca" link in the closed-shift alert; opens BH07 from the reconciliation | S14, F20 | 7, 13 |
| `payments/components/reconcile-dialog.tsx`, `receipt-dialog.tsx` | "Đề nghị điều chỉnh" enabled by permission; open request shown; completed refunds below the receipt, outside the print copy | F16, F20, D10 | 13 |
| `payments/index.ts` | Also exports `paymentKeys` and `sessionScopedMutation` | Reuse instead of a copy | 4 |
| `portal/components/portal-shell.tsx` | Logout removes `['private', 'refunds']` and `['private', 'cashier-shifts']`; an ended session or lost permission removes refund entries, like the table orders | Private cache | 4, 12 |
| `portal/portal-navigation.ts` | None: `shifts`, `adjustments` and `sales` already have their permissions | – | – |
| `src/app/portal/[section]/page.tsx` | None: it keeps serving the remaining placeholders | – | – |
| `src/shared/i18n/create-instance.ts`, new `locales/{vi,en}/shifts.json` and `refunds.json` | Two namespaces, registered like `payments` | i18n | 5, 13 |
| `src/shared/i18n/locales/{vi,en}/common.json`, `payments.json`, `tables.json` | Cancellation texts, statuses and error codes; "· Sắp ra mắt" removed from both adjustment buttons; unused sent-line keys removed | i18n | 6, 7, 9, 11, 13, 14 |
| `docs/pos-and-preparation.md`, `docs/payment-and-receipts.md`, `docs/study-room-check-in-out.md` | Cross-references for R8a, the enabled buttons and the checkout gate | Doc consistency | 1, 15 |
| Every fixture store, `*.queries.ts` error mapping and translation that uses `VALIDATION_ERROR` (orders, payments, receipts, preparation, room bookings, rentals, shifts, refunds) | Renamed to `INVALID_INPUT` | Backend code (D40) | 16 |
| `src/shared/config/env.ts`, `.env.example` | `NEXT_PUBLIC_LIVE_ROOMS` with a comment, default `false` | D39 | 22 |
| `src/shared/i18n/locales/{vi,en}/common.json` (study rooms, room bookings) | Code, minimum duration, delete and maintenance reasons, cancel reason, backend error codes, rate limit, "check-in not available yet" | Integration | 17–22 |
| `room-bookings/components/staff/room-rental-dialog.tsx`, `check-in-dialog.tsx`, `rental-dialog-parts.tsx` | Renamed booking fields only; hidden in live mode | D41 | 20, 22 |
| `docs/study-room-management.md`, `docs/study-room-booking.md` | Status and a pointer to [Live API integration](#live-api-integration-bl-054-bl-055-bl-056) | Doc consistency | 15 |

No dependency is added. Allowed imports: refunds → payments, orders and shifts; shifts → payments and orders; orders, payments and room bookings → the public shift link and, for BH07, the public refund dialog. Each goes through `index.ts`, or `fixture.ts` for fixture state. Where a screen would close an import cycle at module load, the page in `src/app` passes the link or dialog in instead.

### Query keys, hooks and invalidation

| Key | Value | Cache |
| --- | --- | --- |
| `orderKeys.shift` (existing) | `['private', 'cashier-shifts', 'current']` | `staleTime` 30 s, refetch 60 s; unchanged |
| `shiftKeys.all` | `['private', 'cashier-shifts']` | Prefix of every shift entry, including the current shift |
| `shiftKeys.openingPreview` | `[...all, 'opening-preview']` | `staleTime` 0; loaded when BH01 opens |
| `shiftKeys.closingPreview(shiftId)` | `[...all, 'closing-preview', shiftId]` | `staleTime` 0; refetch every 15 s while visible; typed values stay in the form |
| `shiftKeys.latestClosed` | `[...all, 'latest-closed']` | `staleTime` 60 s |
| `refundKeys.all` | `['private', 'refunds']` | Prefix of every refund entry |
| `refundKeys.list(generation, scope, criteria)` | `[...all, generation, 'list', scope, criteria]` | `staleTime` 5 s, refetch 15 s, previous page kept; `scope` is `approve` or `sales`; `criteria` holds status, search, page and page size |
| `refundKeys.detail(generation, id)` | `[...all, generation, 'detail', id]` | `staleTime` 0 |
| `refundKeys.sources(generation, orderId)` | `[...all, generation, 'sources', orderId]` | `staleTime` 0; loaded when BH07 opens |
| `refundKeys.unresolved(generation, criteria)` | `[...all, generation, 'unresolved', criteria]` | `staleTime` 5 s |

The session generation is part of every refund key, because `allowedActions` depends on the signed-in person.

Mutations use no optimistic update. Each user action has one `requestId`, kept for its retry and dropped after an answer from the server. All go through `sessionScopedMutation`, so a late answer never refills the cache after logout. "Invalidates" means started, not awaited.

| Hook | Writes from the response | Invalidates on success | On error |
| --- | --- | --- | --- |
| `useOpenShift`, `useCloseShift` | – | `shiftKeys.all` (current shift, previews, latest closed), `paymentKeys.all` (blockers and shift in the summary), `refundKeys.all` | `SHIFT_ALREADY_OPEN`, `SHIFT_HANDOVER_CHANGED`, `SHIFT_ALREADY_CLOSED` → `shiftKeys.all`; `SHIFT_TOTALS_CHANGED`, `BACKLOG_NOT_CONFIRMED` → write the returned preview; `SHIFT_CLOSE_FAILED` → nothing, the form stays |
| `useCancelOrderItem`, `useCancelOrder` | Order detail and the context's open order (existing `orderCacheEntries`) | Open orders, contexts and table orders; `preparationKeys.all`; `paymentKeys.summary(orderId)`; `roomRentalKeys.all`; `shiftKeys.all` (backlog) | `CANCEL_QUANTITY_EXCEEDED`, `ORDER_NOT_CANCELLABLE`, `ORDER_CHANGE_NOT_ALLOWED`, payment locks → order detail and open orders |
| `useCreateRefund` | Request detail | `refundKeys.all`; `orderKeys.all`; `paymentKeys.all`; `preparationKeys.all` (F19); `roomRentalKeys.all`; `shiftKeys.all` | `REFUND_AMOUNT_EXCEEDED`, `REFUND_ITEMS_UNAVAILABLE`, `REFUND_NOT_ALLOWED` → sources and payment summary |
| `useApproveRefund` | Request detail | `refundKeys.all`; `paymentKeys.all`; `shiftKeys.all` | `REFUND_STATE_CHANGED`, `SELF_APPROVAL_NOT_ALLOWED` → request detail and lists |
| `useRejectRefund`, `useWithdrawRefund` | Request detail | As `useCreateRefund`: the hold and the queue units are released | As `useApproveRefund` |
| `useExecuteRefund`, `useRecordRefundResult` | Request detail | As `useCreateRefund`; `shiftKeys.all` also updates the drawer | `SHIFT_NOT_OPEN` → `shiftKeys.all`; `INSUFFICIENT_DRAWER_CASH` → closing preview; `REFUND_IN_PROGRESS`, `REFUND_ALREADY_COMPLETED`, `REFUND_STATE_CHANGED` → request detail and lists |

Integration keys and their invalidation are listed in [Query keys (integration)](#query-keys-integration); `studyRoomKeys.all` is `['private', 'study-rooms']`, and every study-room write also invalidates the availability, schedule and booking entries.

Existing payment, order, preparation and bank-demo mutations additionally invalidate `shiftKeys.all`, because they change the drawer or the backlog. No mutation that moves money or changes a shift retries automatically. Buttons use the synchronous ref guard of BL-060, so a double click sends one request.

### Commits

BL-063 comes first: the shift store is the base for every shift gate and for cash refunds. Each commit keeps `npm run lint`, `npm run typecheck` and `npm test` green. Tests are written before the code they cover and go in the same commit. Translations go with the commit that uses them.

**Pull request 1, BL-063, branch `feat/refunds-and-shifts`**

1. `docs(refunds): add cancellation, refund and shift specification and plan (BL-062, BL-063)`: this document and the R8a note in the POS document.
2. `feat(shifts): make one shift state the source of every shift gate (BL-063)`: shift state, POS and room wiring, bank simulator, flag reader.
3. `feat(shifts): open and close shifts with expected cash and backlog (BL-063)`: schemas, error, cash, backlog, store, seed.
4. `feat(shifts): add shift API functions, query keys and hooks (BL-063)`
5. `feat(shifts): add the shift page with opening, closing and handover (BL-063)`: BH01, BH11, BH11Difference, BH12, route, translations.
6. `feat(room-bookings): require an open shift when checkout or transfer creates an order (BL-063)`
7. `feat(shifts): link closed-shift messages to the shift page (BL-063)`: POS cart, table board, BH05.

It ends with `docs(shifts): record BL-063 verification`: status, verification and deviations of BL-063, with browser checks 1–6 and the shift part of 18. This commit has no number, so the commit numbers in the tables stay valid.

**Pull request 2, BL-062 and the BL-054–056 integration, branch `feat/refunds-and-shifts`** (updated 2026-12-19)

0. Merge `origin/main` into the branch (a merge commit, no rebase, since the branch is pushed). Run lint, typecheck and tests and record the new baseline.

BL-062, as planned on 2026-12-16, with the endpoint names of the revision:

8. `feat(orders): cancel unprepared items and unpaid orders in the order store (BL-062)`: rules and DTO, beside the old line change.
9. `feat(pos): cancel sent items with a reason instead of reducing them (BL-062)`: dialogs, `changeOrderItem` and `CHANGE_ITEMS` removed, existing tests replaced.
10. `feat(refunds): request, approve and execute refunds in the refund store (BL-062)`: schemas, state, store with separate reject and withdraw, seed, payment DTO fields, drawer and backlog inputs.
11. `feat(preparation): hold units that wait for a refund (BL-062)`
12. `feat(refunds): add refund API functions, query keys and hooks (BL-062)`
13. `feat(refunds): request refunds from receipts, orders and reconciliation (BL-062)`: BH07; both adjustment buttons enabled.
14. `feat(refunds): add the approval page and the sales refund list (BL-062)`: AD05, execution, *Cần đối soát* tab, routes.

Integration (BL-054–056), all with the switch off until commit 22:

16. `refactor(api): use the backend's INVALID_INPUT validation code (BL-062)`
17. `feat(study-rooms): list and edit study rooms through the API layer (BL-054)`: shared room state, study-room store, schemas, hooks, server pagination, code and minimum duration, delete reasons, mode-dependent capacity controls.
18. `feat(study-rooms): put rooms into maintenance with resolutions for held bookings (BL-054)`
19. `refactor(room-bookings): read availability as paged rooms with half-hour cells (BL-055)`: envelope, cells, busy intervals, contacts from intervals, pages under the grid, estimate with a time range.
20. `refactor(room-bookings): align staff bookings with the backend contract (BL-056)`: `bookingCode`, flat room, pagination keys, interval as date and `HH:MM`, cancel reason, backend error codes, shorter bookings allowed with a warning.
21. `feat(room-bookings): verify guests with a challenge and a management token (BL-056)`
22. `feat(rooms): call the backend for rooms, availability and bookings behind NEXT_PUBLIC_LIVE_ROOMS (BL-054, BL-055, BL-056)`: HTTP branches, environment, BL-057 controls hidden.

Last:

15. `docs(refunds): record status, verification and cross-references (BL-062, BL-054–056)`

Execution order: 0, 8–14, 16–22, 15. Commit numbers are labels: the tables of this plan keep 8–15 as approved, and 15 stays the closing documentation commit.

### Unit tests (`node --test tests/*.test.ts`)

Store tests use an injected clock, `resetFixtureBackend(now)` or the store factories, and `TZ=America/Los_Angeles`, like the existing store tests. "Unchanged" means a JSON dump of the fixture state is equal before and after. "Simultaneous" means two requests prepared from the same data and sent one after the other; the fixture cannot show real database concurrency.

| File | Cases | Commit |
| --- | --- | --- |
| `tests/shift-store.test.ts` | **S1/S4:** two simultaneous openings → one open shift, the second gets `SHIFT_ALREADY_OPEN` with it; a stale `previousShiftId` → `SHIFT_HANDOVER_CHANGED`, unchanged. **S2:** no read opens a shift; opening copies no order or collection. **S3:** counted + top-up; first shift → 0 + top-up; negative or fractional top-up → `VALIDATION_ERROR`. **S5/S6:** opening + cash, transfers excluded, 4a cash included on its own row, a later recheck changes neither shift nor expected cash. **S7:** every backlog kind with paid, due and units; booked rooms and finished orders absent. **S8:** a missing key → `BACKLOG_NOT_CONFIRMED` with the new list; counted 0 allowed, negative refused. **S9:** difference −5.000 and +5.000 without explanation → `EXPLANATION_REQUIRED`; difference 0 needs none; 256 characters refused. **S10:** a collection between preview and close → `SHIFT_TOTALS_CHANGED`. **S11:** `fail-close` → `SHIFT_CLOSE_FAILED`, shift still open, unchanged; the retry closes it. **S12:** a collection keeps its first shift after the next opens; a closed shift cannot be closed again. **S15:** closing with a pending QR works. **W1:** a repeated `requestId` returns the stored result; another target is refused. | 3 |
| `tests/shift-gates.test.ts` | **S13:** one closed shift blocks POS, cash, QR and a checkout or transfer that needs a new order, all through the same state; a checkout onto an open order works; the bank events "close" and "reopen" go through it; preparation, cancellation, receipts and refund requests still work. | 2, 3, 6, 8, 10 |
| `tests/order-cancellation.test.ts` | **X2:** empty, blank and 256-character reasons refused; works without a shift. **X3:** paid order, pending QR and *Cần đối soát* → their codes, unchanged. **X4:** 0, negative, fractional and above the remainder → refused with the remainder; a partly prepared line cancels only its unprepared part; a line prepared meanwhile → `CANCEL_QUANTITY_EXCEEDED`. **X5:** counts, item amount, total, `itemsAmount`, `pendingItems`, queue and stored reason; price unchanged. **X6:** whole order; refused for prepared units, surcharge or room charge with `cancelBlockers`; an order with nothing left can be cancelled; the order disappears from queue and release blockers. **X7:** a line cancelled to zero stays as `CANCELLED`. **X8:** table and rental stay in use. **W1** for both actions. | 8 |
| `tests/refund-store.test.ts` | **F2/F3:** refundable per source after completed and held amounts; 0, negative, fractional and above → refused, unchanged. **F4:** two simultaneous requests for the full amount → the second gets `REFUND_AMOUNT_EXCEEDED`. **F5:** units already held, refunded or cancelled refused; amount differing from the chosen items refused; free amount without items. **F6:** own request refused with both permissions. **F7/F18:** missing basis refused for approval, rejection and withdrawal; rejection releases the hold; withdrawal refused while a refund is pending; two approvers → one decision. **F8:** approval changes no amount. **F9:** execution before approval or without a shift refused; the refund belongs to the open shift and the collection keeps its own. **F10:** cash completes and lowers expected cash. **F11–F13:** a transfer stays *Chờ xử lý* with its hold; "unknown" changes nothing; "refused" → `FAILED`, hold kept, retry works; success needs an unused bank reference. **F14:** a result recorded after the shift closed. **F15:** a second execution with a new `requestId` → `REFUND_IN_PROGRESS` or `REFUND_ALREADY_COMPLETED`; one refund transaction only. **F16:** order, receipt and collection unchanged; no new collection possible. **F17:** table, rental and billing unchanged. **F20:** each of the four reasons, with and without an order; full amount only; completion resolves the collection and unlocks the order; recheckable reasons refused. **F21:** one đồng above the drawer refused with the available amount, the exact amount accepted, a transfer not limited. **W1** for every action. | 10 |
| `tests/refund-preparation.test.ts` | **F19:** held units cannot be prepared and do not block room readiness or table release; they return after rejection and withdrawal; after completion they stay out; mixed prepared and unprepared choices; an order with only held units is last in "Chờ làm". A live API answer without the new counts still parses. | 11 |
| `tests/shift-view.test.ts`, `tests/refund-view.test.ts` | Difference text and sign, close-button reasons, quick amounts, backlog links; URL filters, amount from items, request-button reasons, *Chờ xử lý* for pending and `FAILED` but not `REJECTED`, net amount. | 5, 13 |
| `tests/shift-api.test.ts`, `tests/refund-api.test.ts` | Every function parses, honors `AbortSignal` and rejects contract drift; keys are private and contain every input; error codes map to existing texts; a late answer after logout writes nothing; `readFixtureShiftMode` for each value, missing value and failing storage. | 4, 12 |
| `tests/shifts-i18n.test.ts`, `tests/refunds-i18n.test.ts` | vi/en parity, every literal key, every status, reason, blocker and error code. | 5, 13, 14 |
| `tests/refund-store.test.ts` (addition) | **D34:** `withdraw` needs an approved or refused request without a pending refund and a basis; `reject` refuses an approved request; both release the hold. | 10 |
| `tests/validation-code.test.ts` | No fixture store, query mapping or translation still names `VALIDATION_ERROR`; `INVALID_INPUT` has a text in every namespace that had the old code. | 16 |
| `tests/study-room-store.test.ts` | **L1:** search by code or name, status filter, each backend sort, pages and totals, a page past the end. **L2:** duplicate code (also of a deleted room) → `ROOM_CODE_EXISTS`; code upper-cased. **L4:** `PATCH` with no field refused; status not accepted. **L5:** each delete reason; a deleted room leaves list, grid and bookings. **L6–L7:** impact lists held bookings and rentals; a rental blocks; a missing or extra resolution → `ROOM_MAINTENANCE_PLAN_CHANGED`, unchanged; transfer to a busy or small room → its code, unchanged; success cancels and moves bookings in one step. **L8:** bookings without email in `manualContacts`. **L9:** exit refused when active. | 17, 18 |
| `tests/study-rooms-api.test.ts` | Each function parses the backend sample, honors `AbortSignal`, rejects drift; in live mode builds the exact path, query and body (fetch stubbed); keys contain every criterion. | 17, 18, 22 |
| `tests/room-schedule.test.ts`, `tests/room-booking-schema.test.ts`, `tests/room-booking-store.test.ts`, `tests/room-booking-api.test.ts` (changes and additions) | **V2–V6:** 32 cells per room, unavailable cells for held and in-use stays, past cells for staff only, pages of rooms, contacts from intervals, estimate only with a range. **B2, B6–B10, B13:** backend booking shape, date and `HH:MM` body, reason required, backend codes, short booking allowed, `sort` always sent. **M4:** `totalItems` and `totalPages`. **K1–K6:** challenge, wrong and expired code, attempts, one-minute resend, token expiry, cancel by code, receipt with `deliveryStatus`. Live mode: exact paths, bodies, Bearer header for lookup and cancel, `ApiError` codes. | 19–22 |
| `tests/room-booking-i18n.test.ts` | Every new code and label in vi and en. | 17–22 |

**Existing tests that must change.** Line numbers are those of `c66a57c`. Every other existing test is expected to pass unchanged, except for the integration: commits 16–21 change the tests that read the renamed fields, codes and shapes (`study-room-list`, `room-booking-*`, `room-rental-*`, `room-schedule`, and every test that expects `VALIDATION_ERROR`). Their exact lines are listed in the PR description, because they depend on the merge of step 0.

| File and lines | Change | Why | Commit |
| --- | --- | --- | --- |
| `tests/support/payment-fixture.ts:56` | `openShift` closes the open shift and opens the next through the shift state | `current` is read-only | 2 |
| `tests/order-store.test.ts:129`, `tests/payment-store.test.ts:14`, `tests/preparation-store.test.ts:174, 176` | Direct writes to `pos.shift.current` become `open` and `close` calls | Same | 2 |
| `tests/order-api.test.ts:131–140` (and its import) | `readFixtureShiftOpen` → `readFixtureShiftMode`, with the value `none` | The flag has three modes and a new owner | 2 |
| `tests/order-store.test.ts:118` | A paid order refuses a cancellation | `changeOrderItem` is removed | 9 |
| `tests/order-store.test.ts:126, 133` | "Change" leaves the no-shift test; cancelling without a shift is covered by the new file | D30 | 9 |
| `tests/order-store.test.ts:167–188` (R8a, reduce) | Replaced by X4, X5 and X7 in the new file | BL-058 R8a is replaced | 9 |
| `tests/order-store.test.ts:190–196` (R8a, removed to nothing) | The line remains, with status `CANCELLED`, total 0 and the order `OPEN` | D17: a line is never deleted | 9 |
| `tests/order-store.test.ts:210–212, 223–228, 233` (replay) | The same replay checks use `cancelOrderItem` | `changeOrderItem` is removed | 9 |
| `tests/order-store.test.ts:243` | Cancels the line; expected `itemsAmount` and `pendingItems` stay the same | Same | 9 |
| `tests/order-api.test.ts:9, 43–44` | `cancelOrderItem`; two lines remain, one `CANCELLED` | Same | 9 |
| `tests/payment-store.test.ts:34` | Empties the order by cancelling | Same | 9 |
| `tests/payment-order-link.test.ts:58, 66` | Lock check uses `cancelOrderItem`; actions are `ADD_ITEMS`, `CANCEL_ITEMS`, `CANCEL_ORDER`, `PAY` | Action list changes | 8, 9 |
| `tests/order-schema.test.ts:14–18` | Sample order gains `cancelBlockers` and `amounts.refunded`; `CANCEL_ITEMS` replaces `CHANGE_ITEMS` | Required fields | 8, 9, 10 |
| `tests/pos-view.test.ts:120–132, 136` | `sentLineActions` returns cancel quantities; no in-flight state, since the dialog blocks repeated clicks | X7 | 9 |
| `tests/order-store.test.ts:105`, `tests/payment-store.test.ts:67`, `tests/room-rental-order-link.test.ts:115` | Expected amounts gain `refunded: 0` | Required field | 10 |
| `tests/payment-schema.test.ts:8–21` | Samples gain `amounts.refunded`, `refunds`, `refundRequest` and `resolvedAt` | Required fields | 10 |
| `tests/orders-i18n.test.ts:52–60` | Held and refunded lines need counts for their label; the new error codes join the list | New statuses and codes | 8, 11 |

### Browser checks

Development server, an automated browser at 1280×800, the clock set to 10:10 Vietnam time, and the session answered by the test with the permissions of each role. No test dependency is added to the repository. `NEXT_PUBLIC_LIVE_PREPARATION` is `false`. A page reload resets the fixture, so each scenario moves inside the application.

1. **First shift.** Mode `none` → `/portal/shifts` shows the empty state, not the placeholder → "Mở ca" → handover 0, top-up 500.000 → opening cash 500.000 ₫.
2. **Open with a handover.** Mode `closed` → BH12 → "Mở ca mới" → previous counted cash, quick amounts, backlog → the new shift is open; a double click opens one.
3. **Close, no difference.** Expected cash = opening + cash − cash refunds, transfers separate → the checkbox is required → BH12.
4. **Close with a difference.** 5.000 ₫ less → explanation required → "Kiểm đếm lại" keeps the values → saved explanation in BH12.
5. **Close with a pending QR.** It is listed; after closing, the transfer arrives → `NO_OPEN_SHIFT`; after opening the next shift, the recheck settles it there.
6. **Failed close.** `fail-close` → "Ca vẫn đang mở", inputs kept → the retry closes it.
7. **Cancel unprepared units.** − on a sent line → dialog, quick reason "Nhập nhầm" → amounts, queue and BH05 follow; cancelling the last unit leaves the line as "Đã hủy".
8. **Cancel in a partly prepared line.** Only the unprepared part can be chosen. A fully prepared line explains "Thu tiền rồi lập yêu cầu hoàn."
9. **Cancel an unpaid order.** The order is read-only, leaves the queue and no longer blocks the table, which stays in use. With a surcharge or prepared item, the button is disabled with the reason.
10. **Item on a paid order.** No cancel control; "Đề nghị điều chỉnh" → BH07 → the unprepared unit shows "Đang chờ hoàn" in the queue.
11. **Request and approve.** Sales staff request; the approver sees it after signing in in the same tab; approval needs a basis and moves no money. The requester with both permissions cannot decide.
12. **Reject.** The basis is required; the amount and the unit return, and the unit can be prepared again.
13. **Over the limit.** A second request for more than the remainder is refused and shows the refundable amount.
14. **Cash refund.** Approved → "Hoàn tiền" → cash → "Đã hoàn", net amount, receipt unchanged, expected cash lower by the amount; a double click refunds once. More than the drawer holds → refused, transfer suggested.
15. **Unclear refund.** Transfer → *Chờ xử lý* → "Chưa rõ" keeps it → leave the list, open it again → "Đã chuyển thành công" with a reference → "Đã hoàn". With "Ngân hàng từ chối", the note appears and a retry works; withdrawing needs a basis.
16. **`LATE_PAYMENT`.** Pay in cash, deliver a late transfer → BH05Reconcile → "Đề nghị điều chỉnh" with the full fixed amount → approve → execute → the collection leaves the *Cần đối soát* list and the paid order is unchanged.
17. **Wrong amount.** `AMOUNT_MISMATCH` refunded → the order can be paid again.
18. **No open shift.** POS, BH05, table board, refund execution and a checkout that needs a new order show the message with a working "Mở ca"; unsent POS lines ask before leaving. Checkout onto an existing open order still works.
19. **Permissions.** Sales only: no `/portal/adjustments`. Admin only: no shift or sales pages, and no execute button. Without `refunds.request`: the request button is disabled with the reason. After logout, no refund or shift data stays in the cache.
20. **Language and theme.** Vietnamese and English, light and dark, for every new screen and dialog; no overflow, no console errors; keyboard focus enters and leaves each dialog, and no writing button has the initial focus.
21. **Regression.** POS add-on, cash and QR payment, receipt print and email, customer display (no refund or shift data), room checkout and ready, preparation, table release.

Integration, first with the switch off (fixture), then with `NEXT_PUBLIC_LIVE_ROOMS=true` against the backend's `main` (local, or the team's server if it is up; the report says which). Live checks use real sessions of seeded accounts instead of an answered session:

22. **Study rooms.** Search, status filter, sorts, pages; create with a duplicate code; edit; delete refused with each reason that the data allows; capacity controls present in fixture mode only.
23. **Maintenance.** A room with held bookings: transfer one, cancel one with a reason → room in maintenance, bookings moved or cancelled, manual contacts listed; reopen.
24. **Guest availability.** Date limits, guest count, pages of rooms, unavailable cells not selectable, estimate after choosing a range, rate limit message (live, by repeated reloads).
25. **Guest booking.** Request a code, wrong code, expired code (fixture), create, receipt with the booking code; in live mode the email arrives or `FAILED` is shown.
26. **Guest lookup and cancel.** Code → list → cancel before the deadline; after the token expires (fixture clock) a new code is asked.
27. **Staff schedule and assisted booking.** Held and in-use stays, contacts panel, assisted booking of a slot that already started, slot taken by another tab (live) → `BOOKING_SLOT_TAKEN`.
28. **Staff list and actions.** Search by code, room, name and phone; status filter; sorts; cancel with a reason; no-show only after the hold grace.
29. **Live mode limits.** No check-in, walk-in, extension, transfer, checkout or ready control; the booking detail says check-in is not available yet; POS and shifts still work on the fixture.
30. **Language, theme, permissions.** vi/en, light/dark for every changed screen; Admin only, sales only and a session without `rooms.manage`.

Conflicts that need a second person at the same moment (another person opens the shift, totals change while counting, the kitchen prepares a unit while the cancel dialog is open, two approvers) cannot be staged with a state that lives in one tab. Unit tests cover them, like the collections without an order.

`npm run build` runs after the last commit and must list the three routes, once with the switch off and once with it on.

### Verification (BL-063)

Commits 1–7 of the plan, checked on 2026-12-16. BL-062 and the integration are recorded in [Verification (BL-062 and integration)](#verification-bl-062-and-integration).

| Command | Result |
| --- | --- |
| `npm run lint`, `npm run typecheck` | Pass after each commit |
| `npm test` | 448 of 448 pass (397 before the first code commit) |
| `npm run build` | Pass; lists `/portal/shifts` |

Browser checks ran on the development server after commit 7, in an automated Edge at 1280×800 with the environment described in [Browser checks](#browser-checks).

| # | Result | What was seen |
| --- | --- | --- |
| 1 | Pass | Empty state, handover 0 ₫, opening cash 500.000 ₫; the shift names the signed-in account. The guest who is in a room stays in the backlog |
| 2 | Pass | Handover 785.000 ₫ (the counted cash), top-up 100.000 ₫, opening cash 885.000 ₫; a double click opened only Ca 03 |
| 3 | Pass | Expected 785.000 ₫ = 500.000 ₫ + 285.000 ₫; closing needs the confirmation; BH12 has no explanation row |
| 4 | Pass | −5.000 ₫; an empty explanation is refused; "Kiểm đếm lại" keeps all values; the next handover is 780.000 ₫ |
| 5 | Pass | The pending QR is listed and not in the drawer; the late transfer becomes `NO_OPEN_SHIFT`; the recheck settles it in Ca 03 without changing expected cash |
| 6 | Pass | "Chưa lưu được. Ca vẫn đang mở."; the inputs stay and the retry closes the shift |
| 18, shift part | Pass | The "Mở ca" links of the POS cart, table board, BH05, BH05Reconcile and checkout dialog were followed; the one in the transfer dialog was only seen. Unsent POS lines ask first. Checkout onto an open order works; checkout and transfer that need a new order are refused |
| 19, shift part | Pass | Without `sales.manage` the shift page is not reachable; "Đăng xuất" in BH12 signs out. After signing out from the shift page, BH12, the POS, the table board and BH05, no shift entry is left in the query cache |
| 20, shift screens | Pass | Vietnamese and English, light and dark, for BH01, BH11, BH11Difference and BH12: no overflow, no untranslated key, no console error; focus returns to the button that opened BH01. BH11 also fits a width of 390 px |
| 21 | Pass | An item added to the order of B01; cash with change; receipt printed (one print dialog, only the receipt on paper) and emailed (a failed address is kept); a QR payment on B04; the customer display follows cash, QR, paid and idle without shift data; partial and full preparation; B01 released only after its items were prepared; a room checked out, paid and confirmed ready. Expected cash rose by the cash payment only, and the finished room left the backlog. No console error |

Not checked:

- Conflicts with a second person (another opening, changed totals, a changed backlog, a shift closed elsewhere) in a browser. Unit tests cover them.
- A lost network response in a browser; the fixture sends no request. Unit tests cover the repeated `requestId`.
- Refund execution without a shift (rest of check 18), refunds in expected cash, and refund requests in the backlog: checked later with BL-062.
- Printing on paper and real email. The print view was checked with print emulation.
- Check 21 in English or in the dark theme.
- Accessibility with a screen reader or an audit tool.

### Deviations (BL-063)

| Change from the plan | Reason |
| --- | --- |
| `BacklogEntry` has `order: { id, code } \| null` | [Backlog entries](#backlog-entries) asks for the linked order and a link, and the proposed DTO had no field for either |
| The answer of opening or closing is written to the current and latest closed shift; the previews are only marked stale | The page changes at once, and the preview that no longer applies is not requested again |
| Backlog entries without a screen yet (a collection without an order, a refund request) is shown without a link | Their screen is `/portal/sales/refunds`, part of BL-062 |
| The rental group is titled "Phòng đang sử dụng hoặc chờ dọn" instead of "Phòng đang sử dụng" | S7 also lists rooms that were checked out and not confirmed ready |
| BH05Reconcile also has the "Mở ca" link when a recheck is refused | S14 covers every closed-shift message; the plan named only the alert behind this dialog |
| Rental changes also refresh the shift entries; the mapping is in `use-room-rental-mutations.ts`, not in `room-rentals.queries.ts` | Rentals are part of the backlog; the existing stale-data handling is in that hook |
| Additional files `components/amount-input.tsx` and `cash-rows.tsx`; `payments/index.ts` also exports the amount parsing of BH05 | Shared by BH01, BH11 and BH12; pasted fractions are refused as in BH05 |
| Sign-out moved from `portal-shell.tsx` to `portal/hooks/use-sign-out.ts` | BH12 uses the same sign-out |
| `tests/room-booking-i18n.test.ts` and `tests/room-rental-api.test.ts` also check `SHIFT_NOT_OPEN` | New error code of checkout and transfer |

### Verification (BL-062 and integration)

Checked on 2026-12-19 on the branch `feat/refunds-and-shifts`.

| Command | Result |
| --- | --- |
| `npm run lint`, `npm run typecheck` | Pass after every commit |
| `npm test` | 588 of 588 pass. Baseline after merging `main` (step 0): 456 |
| `npm run build` | Pass with `NEXT_PUBLIC_LIVE_ROOMS` unset and with it `true`; both list `/portal/adjustments`, `/portal/sales/refunds`, `/portal/shifts`, `/portal/study-rooms`, `/portal/study-room-bookings`, `/rooms` |

Browser checks ran on the development server in an automated Edge at 1280×800, with the clock set to 10:10 Vietnam time on 2026-12-19, the session answered by the test (`GET /auth/session`), and the dialog texts compared with the "Content read" column of [Design references](#design-references) (Figma was not opened). No dependency was added to the repository. One server ran with the switch off (checks 7–28, 30) and one with it on (check 29).

**Live part (22–30 against the backend): not checked.** The backend repository on this machine has no `.env` and no installed dependencies, so it cannot start, and nothing was simulated in its place. Every row below is therefore a fixture result. With the switch on and no backend reachable, the room directory, the staff schedule and the guest schedule show "Không tải được …" with a retry button and no crash, the capacity filter, the capacity sorts and the "Nhận phòng" button are hidden; that is all the live mode could be shown to do alone.

| # | Mode | Result | What was seen |
| --- | --- | --- | --- |
| 7 | Fixture | Pass | Cancelling the last unit of "Trà đào" with the quick reason "Nhập nhầm": the line reads "Đã hủy", the total falls from 210.000 ₫ to 165.000 ₫, the queue and BH05 show the new amounts |
| 8 | Fixture | Pass | A line with 1 of 2 units prepared offers at most 1 ("Đã làm 1, Còn hủy được 1"); a fully prepared line has no control and the order says "Thu tiền rồi lập yêu cầu hoàn" |
| 9 | Fixture | Pass | DH004 cancelled: no line left to change, gone from the queue, B04 still "Đang phục vụ" with "Kết thúc bàn". DH003 and the 764.000 ₫ order keep "Hủy đơn" disabled with the reason |
| 10 | Fixture | Pass | A paid order has no cancel control; BH07 opened from the receipt and from the order history; the held unit reads "Đang chờ hoàn" in the queue (DH004 "Còn 2 phần") |
| 11 | Fixture | Pass | The approver signs in in the same tab; an empty basis is refused; "Đã duyệt YC006" moved no money; the requester who also has `refunds.approve` sees "Người gửi không được tự duyệt" with both decision buttons disabled |
| 12 | Fixture | Pass | Rejection needs a basis; DH004 returns to "Còn 3 phần" and the unit can be prepared again |
| 13 | Fixture | Pass, different path | With 100.000 ₫ held on a 129.000 ₫ source, BH07 shows "Còn hoàn được 29.000 ₫" and the amount field is capped, so the form sends 29.000 ₫ instead of being refused. The refusal with the refundable amount needs stale data from a second tab; the unit tests cover it |
| 14 | Fixture | Pass | Cash refund "Đã hoàn", "Thu ròng 90.000 ₫"; a double click refunded once; expected cash 894.000 ₫ → 855.000 ₫. With 1.000 ₫ left in the drawer the dialog says "Két chỉ còn 1.000 ₫. Hãy hoàn bằng chuyển khoản" |
| 15 | Fixture | Pass | Transfer → "Chưa rõ" keeps "Chờ xử lý" through leaving and reopening; "Đã chuyển thành công" needs a reference and ends "Đã hoàn"; after "Ngân hàng từ chối" the note shows and a retry completes; "Rút yêu cầu" needs a basis, is not offered to sales staff, and returns the unit to the queue |
| 16 | Fixture | Pass | A QR cancelled, cash taken, then a late transfer: `LATE_PAYMENT` in *Cần đối soát*; the full 129.000 ₫ request, approval and execution remove it from the list; B04 stays "Đã thu" |
| 17 | Fixture | Pass | A transfer of 119.000 ₫ for 129.000 ₫: BH07 asks for 119.000 ₫; after the refund the order can be paid again |
| 18 | Fixture | Pass, partly | With no open shift the table board, the POS, and the refund execution dialog show "Chưa mở ca" with a working "Mở ca"; unsent POS lines ask before leaving. BH05, BH05Reconcile and checkout were not run again; their code is unchanged since BL-063 |
| 19 | Fixture | Pass | Sales only is sent away from `/portal/adjustments`; admin only has no sales or shift entries (the URLs lead to the menu) and no execute button on an approved request; without `refunds.request` the button is disabled with "Bạn chưa có quyền lập yêu cầu hoàn"; after "Đăng xuất" none of the five refund and shift cache keys remained |
| 20 | Fixture | Pass | Vietnamese and English, light and dark, for the refund screens (cancel order, BH07 and its result, the sales list and its detail, *Cần đối soát*, the queue with a held unit, the shift page with the refund row, AD05 list, detail and missing basis, execution, result form, bank refusal, completed request): no overflow, no raw key, no console error. Focus enters each dialog on its close button and returns to the trigger |
| 21 | Fixture | Pass | Add-on to DH003, cash with change (300.000 ₫ for 240.000 ₫), one print call, receipt email (a `@fail.test` address fails, a retry works), a QR payment, the customer display (QR, then "Cảm ơn quý khách", no refund or shift data), partial and full preparation, B01 released only after its items were prepared, room checkout, payment and "Xác nhận phòng sẵn sàng" |
| 22 | Fixture | Pass | Search, status filter, two sorts, page 2 of 24 rooms; the capacity filter and sorts are present; a duplicate code keeps the dialog open ("Mã phòng đã được dùng, kể cả bởi phòng đã xóa"); edit; delete refused as in use, future booking and unpaid charge |
| 23 | Fixture | Pass, one defect fixed | P05 with two bookings without email: confirm stays disabled until each has a resolution; one moved and one cancelled with "Phòng hỏng"; both guests are listed with name and phone; the room reads "Bảo trì"; "Đánh dấu hoạt động lại" reopens it. The moved guest was told "phòng số 1"; it now names "P01 · Phòng Mộc" |
| 24 | Fixture | Pass, one defect fixed | The date field is limited to 19–25 December; 7 guests leave 6 of 20 rooms; a past cell cannot be selected. 30 minutes in a 60-minute room now reads "30 phút · Giá dự kiến 80.000 ₫ · Tính tiền theo tối thiểu 1 giờ" (it was 40.000 ₫ before the fix). The rate-limit message is live only |
| 25 | Fixture | Pass | A wrong code and an expired code (11 minutes later) keep the dialog open with their own messages; "Gửi lại mã", then the receipt with the booking code DP017. The email or `FAILED` outcome is live only |
| 26 | Fixture | Pass | A second code within a minute is refused; the lookup lists the booking; cancelling ends "Đã hủy"; 16 minutes after the token the next cancel asks for a new code |
| 27 | Fixture | Pass, rest not checked | The staff grid shows held, in-use and awaiting-ready stays and the contacts panel; assisted booking of 09:00–10:00, a slot that already started, ends "Tạm tính 80.000 ₫, giá chốt khi nhận phòng". A slot taken from another tab (`BOOKING_SLOT_TAKEN`) is live only |
| 28 | Fixture | Pass | Search by code, room, name and phone (with and without spaces), the status filter, four sorts; a future booking offers no no-show; cancelling asks for a reason with two quick reasons; with the clock at 19:50, past the hold grace of a 19:00 booking, the fixture sweep had already marked it "Không đến" |
| 29 | Live | Not checked | Needs the backend; see above for what the live mode shows by itself |
| 30 | Fixture | Pass, two defects fixed | Vietnamese and English, light and dark, for every changed integration screen (rooms list, filter, create, duplicate code, delete refusal, maintenance dialogs; guest grid, selection, booking summary, forms, verification, receipt, lookup; staff schedule, assisted dialog, booking list, detail, cancel dialog). Sales only, admin only and a session without `rooms.manage` reach only their own screens. The create dialog lost its focus once the code suggestion arrived, and the guest cancel dialog opened with focus on "Xác nhận hủy"; both are fixed |

Not checked:

- Everything that needs the live backend (check 29, the live column of checks 22–28, the rate limit, a real email, a slot taken from another tab).
- Conflicts with a second person in a browser: a request decided by someone else, two approvers, a drawer that empties meanwhile, the kitchen preparing a unit while the cancel dialog is open. Unit tests cover them.
- The receipt after a refund was not opened again, so "receipt unchanged" rests on the unit tests.
- Refunds and cancellation with the live preparation switch (`NEXT_PUBLIC_LIVE_PREPARATION=true`), see [Risks and limits](#risks-and-limits).
- Printing on paper, a screen reader and an accessibility audit.

### Deviations (BL-062 and integration)

| Change from the plan | Reason |
| --- | --- |
| Invalid cancel quantities (0, negative, fractional) answer `INVALID_INPUT`; only a quantity above the unprepared remainder answers `CANCEL_QUANTITY_EXCEEDED` with the remainder | The error table lists invalid quantities under `INVALID_INPUT` |
| The order store replays a cancellation by its `requestId`; the same id for another line or order answers `409 INVALID_INPUT` | Like the payment state's replay |
| `PaymentSummary.refunds` uses a compact `PaymentRefund` shape instead of the full `RefundRequest` | Payments must not import refunds; the full schema would create a module cycle |
| The room state's payment resolvers also gained `refundsOf(orderId)` | The order store reads `room.payment`, not the payment state, for `amounts.refunded` and `REQUEST_REFUND` |
| The *Cần đối soát* list returns `{ payment, order, reason, refundable }` per item; its criteria are `{ scope, status, search, page, pageSize }` | The specification named the endpoint, not the item |
| `WITHDRAW` follows F6: the requester cannot withdraw their own request, and "Rút yêu cầu" is offered only on the approval side (owner, 2026-12-19) | A request is decided by someone other than the requester, whatever the decision |
| `EXECUTE` is offered whatever the shift; the shift is checked at execution | No refund field depends on the shift, so opening or closing one invalidates no refund query |
| A refund request on a collection must equal the amount received (`reportedAmount` when the bank's amount differs); a second request while one holds it answers `REFUND_AMOUNT_EXCEEDED` with 0 | F20 |
| `RefundRequest.sourceAmounts { collected, refunded, held, refundable }` was added to the contract | AD05 shows the source's amounts without calling the sources endpoint, which needs `refunds.request` (owner, 2026-12-19) |
| "Thu ban đầu / Đã hoàn / Thu ròng" on a completed request use the collection's amount and this request's amount | Not every refund of the order |
| The seeded requests are money-only adjustments | The seeded preparation queue stays as it was |
| `pos.refunds.unitsOf(lineId)` is the preparation slot (planned as `refundUnits`); `lineStatusView` takes `{ status, preparedQuantity, remainingQuantity }` | The refund state fills it after every change of a request with items |
| `refunds.queries.ts` imports `shiftKeys` from the shift API file, not from the shift index | The index also exports components that `node --test` cannot load |
| `createRefundMutation` takes `orderId` (null for a collection without an order) | A refusal refetches that order's sources and its BH05 summary |
| One `RequestRefundButton` and `CollectionRefundAction` open BH07; the old `payments` adjustment keys were removed | `payment-page.tsx` needed no change |
| Without `refunds.request` the button is disabled and the reason is text beside it, not a tooltip | Touch screens |
| Each AD05 decision button has its own request id and one synchronous guard covers all three | Switching from approve to reject starts a new action |
| The sales list defaults to "Tất cả" and AD05 to "Chờ duyệt"; URL parameters `status`, `search`, `page`, `request`, `tab` | Deep links from "Xem yêu cầu đã gửi" |
| **Backend differs from the specification (BL-054):** `maintenance-impact` returns `bookings[]` with `manualContactPhone` and `rentals[]`; `enter-maintenance` also answers `ROOM_ALREADY_IN_MAINTENANCE`, `BOOKING_NOT_RESOLVABLE` and `ROOM_IN_USE`; its error carries no booking id; delete and exit answer 204 | L7 "mark the failing booking" became one message on the dialog; the choices stay |
| **Backend differs from the specification (BL-055):** no single-room availability endpoint | KH08 reads page 1 with 50 rooms (G27) |
| **Backend differs from the specification (BL-056):** staff bookings carry instants (`expectedCheckinAt`, `expectedCheckoutAt`), no price on the list or detail, and `MARK_NO_SHOW` only after the hold grace of 45 minutes; the fixture releases the hold 30 s later, as the backend's poll does | B11; seeds no longer show `MARK_NO_SHOW` at 10:10 |
| **Backend differs from the specification (guest flow):** no masked email, no attempts-left hint, the OTP_* codes are gone; a used-up code answers `VERIFICATION_INVALID` | The dialog shows the address the guest typed |
| The next-code suggestion (L2) is a query over page 1 and the last page of the directory | The backend has no "next code" endpoint; it is a suggestion, the server enforces uniqueness |
| Delete reasons are checked in the order `ROOM_IN_USE`, `ROOM_HAS_FUTURE_BOOKING`, `ROOM_HAS_OUTSTANDING_CHARGE`, `ROOM_HAS_RENTAL_HISTORY` | The order of the backend's description |
| Maintenance targets are the first 50 active rooms by code, without a search | The server checks capacity and the slot |
| Public calls send `credentials: 'omit'`; the management token goes as `Authorization: Bearer`; the lookup sends an empty JSON body | K4, K9 |
| Room availability sends no `sort` and no `amenities` | No UI for either (D46) |
| Test-first order was not strictly kept in commits 13, 14, 19 and 20: their tests were written after, or together with, the code | The four fixes that followed the browser checks each started with a failing test |
| `data-autofocus` was removed from the guest cancel confirm button; the dialog opens on its first control | Found in check 30 (see below) |

Defects found by the browser checks, each fixed in its own commit with a test that failed first:

| Check | Defect | Fix |
| --- | --- | --- |
| Step 1 (user report) | The selection summary of the guest and staff grids showed the price of the selected minutes, ignoring the room minimum | `estimateSelection` in `room-schedule.ts`, used by all three summaries; the summary says "Tính tiền theo tối thiểu {{duration}}" below the minimum |
| 23 | A guest moved out of a room in maintenance was told "phòng số 1" | `targetRoomLabel` names the room from the target list |
| 30 | The create-room dialog lost the focus and the typed text when the code suggestion arrived, because the form was keyed by the suggestion | The form is no longer remounted; `codeFieldValue` shows the suggestion until the user types |
| 30 | The guest cancel dialog opened with focus on the button that cancels | `cancelDialogInitialFocus`; focus starts on the dialog's first control |

### Risks and limits (implementation)

- **Wide test change.** Removing the old line change touches six existing test files in commit 9. The replay and amount checks are moved, not dropped.
- **More resolver slots.** They keep orders and payments free of refund imports, but a missing installation would silently report "no refund". `tests/shift-gates.test.ts` and `tests/refund-preparation.test.ts` run on the composed backend for this reason.
- **Import cycles.** Shifts and refunds read orders and payments, while those screens open shift and refund controls. If a cycle appears, the control is passed in from the page.
- **The remainder has one definition.** Preparation, readiness and release all use `remainingOf`. A mistake in F19 would affect all three; each has a test.
- **Live preparation.** With the live flag on, cancellations and holds do not reach BH04 (see [Risks and limits](#risks-and-limits)).
- **Fixture identity.** F6 uses the signed-in account from the query cache. It shows the rule and is not a security check.
- **Order caches at logout.** Orders and room bookings are still not removed at logout, a known gap since BL-060. This plan removes only the new refund and shift entries.
- **Merge of `main` (step 0).** `main` holds the squashed BL-063 and the BL-049 changes. Conflicts are expected only in documents and shared translations; if code conflicts appear, the code step stops and reports them.
- **Size of the pull request.** BL-062 and the integration together touch many files. The commits stay separate so they can be reviewed one by one.
- **Live backend for checks 22–30.** If neither a local backend nor the team's server can run, the live part is reported as not checked; the fixture part still runs.
- **Rename of the validation code (commit 16).** It touches every store; the dedicated test keeps a missed occurrence from slipping through.
## Review follow-up (PR #23)

Changes after the CodeRabbit review of PR #23, approved by the owner on 2026-12-16. Each point was reproduced first (a failing unit test, a browser check, or both). Every commit passes lint, typecheck and the unit tests.

| Review point | Change | Commit |
| --- | --- | --- |
| CodeRabbit (minor): the form refetches its totals every 15 s and sent the refetched expected cash, so the server saw no change (S10). An explanation written for −5.000 ₫ was stored with a difference of −134.000 ₫, and a surplus of 129.000 ₫ became 0 ₫ and closed without one | The form keeps the expected cash it loaded with. When it moves, through a refetch or a refusal, BH11 shows the old and the new amount, closes BH11Difference and disables closing until "Dùng số mới"; the count, the explanation and the confirmed list stay. The form starts from a fresh preview, so the user's own sales since the last visit are not reported as a change | `fix(shifts): close only with the expected cash the user confirmed (BL-063)` |
| CodeRabbit (minor, raised twice): the fixture read the session when the delayed request ran, so signing out right after "Xác nhận mở ca" recorded the demo employee (S1) | `simulateRequest` reads the account when the request is sent and keeps it for that request. API functions and hooks are unchanged | `fix(shifts): record the account that sent the opening request (BL-063)` |
| CodeRabbit (minor): a pasted amount was turned into a number before it was joined with the text, so "000" after "1" gave 10 | `pasteCashInput` in `payment-view.ts` joins the digits as they were copied, after the same format check | `fix(shifts): keep leading zeros when pasting into the shift cash fields (BL-063)` |
| The same defect in the cash field of BH05, which the review did not name | BH05 uses the same `pasteCashInput` | `fix(payments): keep leading zeros when pasting the cash received in BH05 (BL-060)` |
| CodeRabbit (minor): the demo event "Đóng ca rồi chuyển" on an order with an old QR closes a shift that has nothing to do with that QR | Not changed: the control exists only in fixture mode and does what its label says; it already ended the open shift without checking the QR before this pull request, and [Impact](#impact-on-existing-features) sends it through the shared shift state | — |
| CodeRabbit (minor): opening succeeds when the backlog grew after BH01 read it | Not changed: S4 refuses only a concurrent opening or another previous shift. Nothing is lost, because BH11 shows the live backlog; refusing on every new entry could keep a shift from opening during service | — |
| Refused checkout loses the departure time (architecture finding, second review) | Not changed; recorded under Risks and limits and G18 | this commit |

Commands on the code of the last fix: `npm run lint` and `npm run typecheck` pass; `npm test`: 453 tests, 453 pass (448 before the follow-up); `npm run build` passes and lists `/portal/shifts` and `/portal/sales/payment`.

Browser checks with the setup of [Verification (BL-063)](#verification-bl-063), before on `0fea5c7` and after on the code of the last fix. "Someone else" is a cash collection of 129.000 ₫ made in the same fixture while the form is open:

| # | Check | Before | After |
| --- | --- | --- | --- |
| 4 | −5.000 ₫ explained, then someone else collects cash and the form refetches | Closed with −134.000 ₫ and the old explanation | BH11Difference closes; "đã đổi từ 995.000 ₫ thành 1.124.000 ₫"; closing disabled; count and explanation kept; closed only after "Dùng số mới" and a recount |
| 4 | Surplus of 129.000 ₫ in the form, then the same collection | Closed with 0 ₫, no explanation | Not closed until the new amount is confirmed |
| 4 | The same collection, submitted before the refetch | Refused with a text without amounts | Refused; one notice with both amounts |
| 4 | Unchanged totals: empty explanation, recount, close, next handover | Pass | Pass |
| 4 | Leave BH11, collect cash, come back | Not run | No notice; expected cash 995.000 ₫ |
| 2 | Open with a handover and a top-up, double click | Pass | Pass |
| 2 | Open, close the dialog and sign out at once; another person signs in | "Ca 03 · Lê Thu Trang" (demo employee) | "Ca 03 · Trần Hà", who sent it |
| BH05 | "3", then paste "00.000"; collect cash for B01 | 30 | 300.000; change 90.000 ₫ on the receipt |

Checks 3, 5 and 6 of [Verification (BL-063)](#verification-bl-063) were run again on the code of the last fix, because they close a shift through the changed form. All pass, and none of them shows the new notice, since expected cash does not change:

| # | Result | What was seen |
| --- | --- | --- |
| 3 | Pass | Closed with a difference of 0 ₫ after the confirmation; BH12 has no explanation row |
| 5 | Pass | The pending QR is listed and not in the drawer; the late transfer becomes `NO_OPEN_SHIFT` and is settled in Ca 03 without changing expected cash |
| 6 | Pass | "Chưa lưu được. Ca vẫn đang mở."; the count and the explanation stay and the retry closes the shift |

The notice was also seen in English, in the dark theme and at a width of 390 px, without overflow. No console errors in any run.

Not checked:

- Checks 1 and 18–21 of [Verification (BL-063)](#verification-bl-063) were not run again after these fixes; they ran on `1884b95`.
- BH05's paste handler has no unit test of its own (no DOM test environment). The shared function is tested, and the browser check covers the field.

## Risks and limits

- **No proof of real concurrency.** The fixture processes requests in order. Holding amounts, one open shift and one refund per request must be proven by the backend.
- **Two-step transfer refunds rely on staff.** Nothing verifies the bank reference. Reports count a refund as soon as staff record success.
- **Adjacent behavior changes.** X7 changes BL-058's cart, S13 changes BL-057's checkout, and F19 changes BL-059's queue. Their documents and tests must be updated in the same branch.
- **Live preparation.** With `NEXT_PUBLIC_LIVE_PREPARATION=true`, BH04 reads real backend orders while POS, cancellation and refunds stay in the fixture. Cancelled units (X5) and held units (F19) are then not reflected in BH04, and BH04 cannot be used to check them. The default `false` shows them correctly.
- **Missing designs.** All cancellation dialogs and half of the refund and shift states have no Figma frame, so review may change them. They follow existing portal patterns (owner, 2026-12-16).
- **Missing rule texts.** QD54–QD60, BM25 and BM26 could contain limits not covered here, such as a refund deadline or an approval threshold.
- **Checkout refused without a shift.** When S13 refuses a checkout or transfer because a new order is needed and no shift is open, nothing is stored, including the departure time. The retry after opening a shift is billed up to the retry, so a guest who already left can be charged for one more billing increment if the delay crosses it. Open the shift before serving; the backend decides whether to keep the first departure time (G18).
- **KH08 reads 50 rooms.** The guest booking page (`/rooms/[roomId]`) has no single-room availability to call (G27), so it loads page 1 of the guest calendar with `pageSize=50` and finds its room in it. A directory of more than 50 active rooms would make a room beyond page 1 show as unavailable. The fixture has 24 rooms.

## Live cashier shift specification (BL-063)

All paths are relative to /api/v1. BE evidence: `src/app.ts:315`, `src/modules/shifts/shifts.routes.ts:15–34`, `shifts.controller.ts:20–60`, `shifts.schema.ts:20–79,188–285` and `shifts.service.ts:65–401` in that module.

| Surface | Contract and behavior |
| --- | --- |
| BH01 / current | GET /shifts/current requires sales.manage and returns shift, revision, expectedCash, cash and pendingHandover. Only SHIFT_NOT_OPEN means no open shift. Keep loading/unknown/forbidden separate and block unsafe operations. |
| BH01 / open | GET /shifts/handover-preview under sales.manage supplies previous counted cash/reconciliation, preserved and pending work, accepted handover and nullable revision. POST /shifts/open submits that revision and whole nonnegative openingCashAdjustment (default zero). The server rolls previous counted cash plus adjustment into the opening balance (first handover zero), enforces one open shift atomically and returns only the new shift DTO. Reread GET /shifts/handover-preview for acceptedHandover and match receivingShiftId to the newly opened shift before displaying it. Login does not open a shift. |
| BH11 / close | Confirm against current shift ID and current revision. POST /shifts/:id/close accepts whole nonnegative countedCash and optional explanation (up to 255 characters, required when cash differs). Display server opening, collection, refund, drawer and expected cash amounts. Bank totals remain separate from physical cash. Use the returned difference and saved totals in the result. Successful close stores one snapshot, leaves unresolved work for the next opening, and does not reassign collections. A rejected/rolled-back close leaves the shift open. |
| BH12 / saved result | Under sales.manage, prefer the close response, then previousReconciliation from GET /shifts/handover-preview if it belongs to the target shift. Show server custody, closing actor, expected/count/difference/explanation and handover. If neither verifies the target, use supported same-target close recovery or keep the result unverified. GET /shifts and GET /shifts/:id require reports.read. The history list belongs to BL-064. |
| Drawer movements | D28 applies to live: enable POST /shifts/current/cash-movements under sales.manage for legitimate non-sales CASH_IN/CASH_OUT. Bind shiftId and UUID requestId to a positive integer amount and required reason of at most 255 characters. Use identical replay only, and handle SHIFT_REQUEST_CONFLICT, SHIFT_TARGET_CHANGED and SHIFT_NOT_OPEN. Show movements in server drawer totals and refresh previews. Opening adjustment and drawer movements are separate from revenue and refund execution. Preserve the fixture scope. |

Use the server handover groups for orders, room rentals, refund requests, reconciliation transactions and pending QR transactions. Show supplied paid/due amounts and pending work per group. Keep historical preserved work distinct from current pending and accepted handover. Link only to authorized, source-compatible live records and display plain text for unsupported destinations.

Treat revision as opaque. For 409 SHIFT_PREVIEW_CHANGED parse `error.details.operation` and `preview`, retain counted cash, explanation or opening adjustment for the same action, show refreshed totals and handover, require deliberate confirmation, and ask for explanation if the new difference requires it. Never apply an old draft to a different shift. For SHIFT_WRITE_CONFLICT refresh before retry. After lost open response read current and handover before offering another open; another cashier may have opened the shift. After lost close response recover the target snapshot via authorized reads or the supported same-shift close replay with identical countedCash and normalized explanation. A different input after close gives SHIFT_ALREADY_CLOSED. Keep the outcome unknown until verified (BE service replay at lines 267–282). Never replay against a new current shift. For drawer recovery, retain the original requestId, payload (shiftId, kind, amount and reason) and actor identity. Offer deliberate replay of that exact request only to the same authorized employee. BE checks existing request identity before looking up the current shift (shifts.service.ts:108-128). A matching committed request returns the original movement even after that shift closes or a later one opens. A changed actor or payload yields SHIFT_REQUEST_CONFLICT. If no movement was committed and the original shift has closed, replay yields SHIFT_NOT_OPEN when no shift is open or SHIFT_TARGET_CHANGED when a different shift is open. Never automatically change the key, actor or target shift.

Cash uses its server receiving shift. A normal QR webhook uses the open shift at receipt/confirmation, even when QR creation was in an earlier shift. With no open shift the receipt remains under reconciliation. Manual reconcile uses the shift open at confirmation and preserves the collection history as defined in BL-060. Record-return has no ordinary refund execution shift. Sources: BE `payments.webhook.service.ts:216–262,310–376`, `payments.reconciliation.service.ts:78–88,270–344`; cash and QR creation use the service's shift checks. Never infer attribution from a client preview or move settled collections during handover.

## Implementation plan (BL-063 live integration)

Status: approved by the owner and implemented on the standalone BL-063 branch. The verification record below identifies the checks completed and pending.

| Decision | Approved scope |
| --- | --- |
| L63-1 | Deliver one independent FE PR for BH01, BH11, BH12, handover and legitimate non-sales drawer movements under D28. Shift history belongs to BL-064. |
| L63-2 | Default NEXT_PUBLIC_LIVE_SHIFTS to false. Live consumers share the backend current-shift source regardless of this flag. Keep fixture shift management and fixture consumers independent. |
| L63-3 | Implement on feat/bl-063-live-shifts from origin/main. |
| L63-4 | Use the opened shift DTO, then read accepted handover from preview and match its receiving ID. Use the close response or matching previousReconciliation for BH12. Recover drawer moves only under the original actor, request ID, shift and payload. |

### Baseline and boundaries

FE origin/main and remote main agree at `1d55c5496b3c87bf4028d9d0f43ef3be1c38edff` (BL-060 #33). BE origin/main and remote main agree at `146d5ae15f0b1ce51875991cb34762001ea44424`. The reviewed contract is in BE `src/modules/shifts/shifts.routes.ts:15`, `shifts.controller.ts:20`, `shifts.schema.ts:20` and `shifts.service.ts:67` in that module, including drawer replay at lines 108–128, preview at 165–201 and close replay at 268–282. BE is read-only. The Plan baseline ran the package's `npm test` script (`node --test tests/*.test.ts`) with **680 passed, 0 failed, 0 skipped**, exit 0.

Follow the workspace and FE AGENTS instructions and the architecture, data-fetching and React guides reviewed for this plan. Retain Next App Router page composition and feature client boundaries per the installed Next 16.4.6 server/client and fetching guides. Use existing Mantine, TanStack Query, Zod, i18next and staff transport. Keep the two existing spec edits in the workspace. In Code, stage only BL-063 documentation hunks in this file. If a mixed spec hunk cannot be staged cleanly, use a clean checkout from origin/main and carry over only its BL-063 content, preserving the original working changes. The payment and receipt spec stays outside the PR.

### Implementation sequence

For each commit, first add or update the regression test, reproduce the failing behavior, implement the change and run npm test, npm run lint and npm run typecheck before committing. Use the existing scripts and identify failures explicitly.

1. **`feat(shifts): share the backend current-shift source (BL-063)`**. Add the default-off management flag. Reuse `requestStaffJson`, `ApiError` and `readLiveCurrentShift`. Extend the shifts adapter to parse the full current DTO once and retain the narrow read for cash preflight/recovery. Expose a live query option/hook and public key in the shifts feature. Move live POS/table-board consumers to the shared query, keeping the existing order shift mapping where the UI requires it. Preserve the fixture current-shift adapter for fixture POS and the fixture shift page. Test the endpoint, null for exact 409 SHIFT_NOT_OPEN, rejected 401/403, network/malformed results, and separation of source and session keys.

2. **`feat(shifts): open and close live cashier shifts (BL-063)`**. Add live schemas and endpoint functions for handover preview, open and close, plus mutation and read hooks. Keep the fixture schemas/hooks and original ShiftPage behavior behind the fixture entry. Compose a live shift page at the existing route with the existing amount, backlog, cash rows, open, close and result components reused where their props can safely represent both modes. Keep BE DTOs separate from fixture-only values.

   - BH01 reads preview, binds its OPEN revision to the submission and sends only revision and openingCashAdjustment. Open returns a shift DTO. Reread preview and show acceptedHandover only for the response shift ID. If open response is lost, reread current and preview before allowing any action. If a shift is open, show the authoritative shift and verified handover for that ID, without claiming the user's request created it. If no shift exists, require a fresh preview and explicit confirmation before a new POST. On SHIFT_ALREADY_OPEN refresh both reads.
   - BH11 submits target ID, CLOSE revision, countedCash and optional explanation. Decode SHIFT_PREVIEW_CHANGED operation and preview from typed error details. Preserve the count and explanation for the same session and target, show the new server preview, revalidate the explanation requirement, and require explicit reconfirmation. On target change stop that draft from becoming a write to the new shift. On known failure maintain open state from server readback. On ambiguous close, reconcile using current and matching saved result. If necessary, offer deliberate exact close replay for the same target, revision, countedCash and normalized explanation. BE can return its stored result for matching close input. Handle SHIFT_ALREADY_CLOSED and SHIFT_WRITE_CONFLICT by rereading evidence and retaining unverified status where needed.
   - BH12 prefers the successful close response for the targeted ID. With sales.manage, use previousReconciliation only when its shift ID matches. A later shift can make that result unavailable via preview. Never substitute another shift's snapshot. Use server money and grouped handover values. Present orders, rentals, refund requests, reconciliation transactions and pending QR separately. Render links only for authorized live destinations with a validated source/entity association. Use plain text for other rows. No history or reports.read dependency.

3. **`feat(shifts): record and recover live drawer movements (BL-063)`**. Add a small drawer form to the live shift page with kind, positive whole amount, reason and synchronous submit guard. POST /shifts/current/cash-movements with original shiftId, generated requestId, kind, amount and normalized reason. Keep the exact pending request and actor/session association across an ambiguous reply and reload, isolated from duplicate tabs and other staff using the existing BL-060 coordination patterns where applicable. A deliberate replay uses the same credentials for the original employee, requestId and exact payload. Permit replay of an unresolved old-shift attempt even with no current shift or a new shift open, and distinguish it from a new movement. BE looks up requestId before checking the open shift. A committed match returns the original movement with no second write or audit. An uncommitted closed-shift attempt is rejected with SHIFT_NOT_OPEN or SHIFT_TARGET_CHANGED. A mismatched actor or payload gives SHIFT_REQUEST_CONFLICT. Never roll the old attempt into a new shift. Render the confirmation and drawer totals from BE.

4. **`fix(sales): route live shift blockers to cashier management (BL-063)`**. Apply source-aware links and cache coordination across live POS, BH05 and BH10. Preserve BH05 fresh BE reads immediately before cash collection and explicit cash recovery, with original receiving shift verification and identical payment request. Preserve QR state, reconciliation attribution and exact customer QR payload. Keep BH10 checkout and return context, payment on BE-confirmed due and explicit ready after server blockers clear, including ROOMS on with ORDERS off. Preserve fixture links when shift management is live by routing them to an explicit source-bound fixture view at the existing shift route. A fixture link must never activate a live shift mutation.

5. **`docs(shifts): record live integration verification (BL-063)`**. During Code, record the actual outcomes, deviations and checks still requiring an authorized environment. Stage only BL-063 hunks. Verify diff and scripts again.

### Query and navigation contract

Use `['private', 'cashier-shifts', source, sessionGeneration, 'current']` for current, and the same source/session prefix with `'handover-preview'` for preview. Fixture closing and result queries retain their fixture API with source/session keys where shared; target-specific derived data or saved BH12 state includes shift ID. Scope the live preview for open enablement and recovery and use the current DTO revision for close. A mode switch never shares cached data between sources. Enable private queries only for the active authorized session. Use existing session guard and private-cache cleanup: cancel and remove old scoped reads and detach obsolete mutation callbacks on logout or generation change, suppressing state changes and reuse of another actor's recovery. Keep same-actor reload recovery scoped and reauthorized.

After open, close or drawer success or verified replay, update only from validated BE results, invalidate current and handover for the live scope and reread for dependent eligibility. Clear obsolete previews/reload target evidence on shift conflicts or ambiguous responses. Invalidate on shift-sensitive payment success, observed webhook outcomes and exception resolution, preserving existing order/preparation/rental invalidation. A background refresh may preserve display content. Stale status cannot authorize a financial write. Error state and action eligibility distinguish loading, forbidden, failed and authoritative closed (409 SHIFT_NOT_OPEN). Only show the live Open Shift link for a source-valid live operation with confirmed no shift or explicit server shift refusal, sales.manage and live management enabled. With management off show the existing backend shift guidance. Fixture links require fixture context and confirmed fixture closure. Return via validated source-compatible navigation, with existing neutral sales fallback for invalid context. Switching off the management flag leaves existing backend records intact and live readers active. No fixture fallback for failed live reads or unresolved attempts.

### Verification during Code

- Extend `tests/shift-api.test.ts` or add `tests/shift-live-api.test.ts` for the exact path, method, body and DTO of every mounted endpoint used, including open without embedded handover and typed preview errors. Reject malformed or mismatched result data.
- Add `tests/shift-live-queries.test.ts` for source/generation isolation, conflict and success invalidation, session changes during mutation, revalidation after payment, and retained draft only for the original close target.
- Extend `tests/shift-gates.test.ts` and `tests/shift-view.test.ts` for permissions, fixture/live links, grouped handover, wrong receiving/result IDs, and failure states that never masquerade as closed.
- Add `tests/shift-live-recovery.test.ts` for exact drawer retry, changed actor/payload refusal, committed replay after close with and without a new shift, uncommitted rejection after close, and exact close replay. Assert no new target or key, and no duplicate UI completion.
- Extend `tests/payment-live-api.test.ts`, `tests/payment-live-queries.test.ts`, `tests/payment-recovery.test.ts`, `tests/payment-live-navigation.test.ts` and `tests/shifts-i18n.test.ts` where the corresponding seams change. Keep the original fixture store and API tests green. Cover fresh cash checks and original-shift replay, direct links, BH10 source validation and vi/en key parity.

#### Browser checklist

Exercise both flag builds with HTTP stubs using the existing Playwright setup. Only validated responses drive state. The stubs assert request shape and simulated recovery, with actual concurrency and ledger persistence verified separately.

1. Flag off, fixture orders/rooms: run fixture BH01/BH11/BH12 and verify no HTTP shift mutations and unchanged fixture behavior.
2. Flag off with live POS/BH05/BH10: assert BE current reads or server refusals, no live management link and no fixture custody or writes on live actions.
3. Flag on: open a first shift with zero handover and an optional top-up. Open after a prior close and inspect matched accepted groups. Return a different receiving ID and verify the accepted list stays hidden.
4. Simulate simultaneous opens and a lost open response. Refresh current and preview, showing the established shift while avoiding a duplicate open.
5. Close with exact count and with a discrepancy. Require explanation for a difference. Inspect BH12 from the response and from matching preview under sales.manage without reports.read. Reject a wrong-target snapshot.
6. Change preview while staff enters count and explanation. On SHIFT_PREVIEW_CHANGED retain the same target's inputs, show revised totals and require reconfirmation. Change target and confirm the old draft cannot submit.
7. Simulate close rollback and lost success reply. Verify the known failure leaves the shift open, lost success recovers via matching evidence or exact replay, and no action is retargeted.
8. Record cash in and cash out, then lose the response and advance the shift. Replay the original committed request with the same actor and verify one movement and server totals. Test absent original writes after close both without a next shift and with a new shift, and actor/payload conflicts.
9. Test direct routes and gating for sales.manage, missing authorization, pending reads, network errors and session switches mid-request. Verify translated vi/en controls, states and messages.
10. Recheck live POS, BH05 and BH10, including POS draft return, source collisions, cash preflight/recovery around a shift transition, QR display and reconciliation, rooms live with orders off, same-rental return and explicit ready. Verify live BH04 and fixture flows keep their existing payment entry behavior.

Authorized isolated BE verification during Code: use a dedicated test environment and disposable test data for concurrent opens, revision changes under writes, rollback on close, persisted and accepted handover across shifts, drawer replay and one audit write, original cash shift attribution and later QR/reconciliation attribution. For real bank/webhook checks use an authorized provider test path. BE stays read-only in the workspace. Use no shared DB. Record stub versus isolated verification separately and record any unavailable environment as pending.

### PR file budget

Estimate **34–48 unique paths**. The low forecast covers the required seams and focused tests. The upper allowlist below includes reuse-dependent component and regression test changes. Paths prefixed by a directory in the table are relative to that directory. Count each path once, including the doc amended by this plan.

| Paths | Purpose | Upper count |
| --- | --- | ---: |
| `docs/refunds-and-shifts.md`, `src/shared/config/env.ts`, `.env.example` | BL-063 documentation and default-off flag | 3 |
| `src/features/shifts/`: `index.ts`, `shift-keys.ts`, `shift-view.ts`, `api/current-shift-live.api.ts`, `api/shifts-live.api.ts`, `api/shifts-live.queries.ts`, `api/shift-live-recovery.ts`, `schemas/shift-live.schema.ts`, `hooks/use-live-current-shift.ts`, `hooks/use-live-shift-mutations.ts` | Public source, DTO, reads/writes, recovery and view formatting | 10 |
| `src/features/shifts/components/`: `shift-page.tsx`, `live-shift-page.tsx`, `open-shift-link.tsx`, `open-shift-dialog.tsx`, `close-shift-form.tsx`, `closed-shift-summary.tsx`, `backlog-list.tsx`, `cash-rows.tsx`, `drawer-movement-form.tsx`, `shift-difference-dialog.tsx`, `shifts.module.css`; `src/app/portal/shifts/page.tsx` | Existing route/mode boundary, open, close, saved result, handover and drawer | 12 |
| `src/features/`: `orders/api/orders.api.ts`, `orders/api/orders.queries.ts`, `orders/hooks/use-current-shift.ts`, `orders/components/table-board.tsx`, `orders/components/pos/pos-page.tsx`, `orders/components/pos/order-panel.tsx`, `payments/components/live-payment-page.tsx`, `payments/api/payments-live.queries.ts`, `room-bookings/components/staff/rental-dialog-parts.tsx`, `room-bookings/api/room-rental-mutations.queries.ts` | Shared lifecycle, source-safe links and invalidation | 10 |
| `src/shared/i18n/locales/{vi,en}/shifts.json` | Shared bilingual shift messages reused across entry points | 2 |
| `tests/`: `shift-api.test.ts`, `shift-live-api.test.ts`, `shift-live-queries.test.ts`, `shift-live-recovery.test.ts`, `shift-gates.test.ts`, `shift-view.test.ts`, `shifts-i18n.test.ts`, `payment-live-api.test.ts`, `payment-live-queries.test.ts`, `payment-live-navigation.test.ts`, `payment-recovery.test.ts` | Contract, query, recovery, fixture and payment regressions | 11 |
| **Upper total** | No manifest or lockfile change expected | **48** |

Before Code, recheck the scope if the actual baseline changes. Before opening the PR, compute `git merge-base HEAD origin/main` and count the paths from `git diff --name-only --no-renames <merge-base> HEAD`. Include all source, tests, docs, i18n, config, manifest and lockfile changes, including deletions and both sides of renames. Forecast with staged, unstaged and untracked paths deduplicated and verify unrelated workspace docs stay out. If the forecast exceeds **100**, obtain owner approval before Code for a split: shared shift read and BH01/BH11/BH12/handovers first, then drawer writes and recovery in an independent follow-up. Each PR independently obeys the same cap.

### Implementation verification (BL-063 live)

- The isolated FE branch is based on the reviewed FE main. The backend checkout remained read-only at the reviewed BE main. The owner workspace still holds both original, uncommitted specs.
- The final FE suite passed 685 tests, including five shift-specific tests added to this branch. ESLint and Next.js type generation/TypeScript passed.
- The BL-063 Edge HTTP-stub checklist passed with live management off, off with live POS, and on. It covered fixture open/close, source-aware POS navigation, committed and rejected drawer replays after shift turnover, exact and discrepant closes, stale revision acknowledgement, open conflict, lost open/close responses, matching evidence, and vi/en. The browser checks exercise the FE behavior. The HTTP stub simulates concurrency and persistence.
- The live production build and existing BL-060 Edge HTTP-stub regression passed. It covered customer display payload and isolation, cash replay and receiving-shift mismatch, reconciliation and BH10 checkout, payment, same-rental return and explicit readiness. The BH10 case also passed on a production build with live rooms enabled and live orders disabled.
- The live UI uses dedicated components over the shared Mantine controls and keeps handover rows as read-only grouped summaries. The live page has no shift history. Drawer recovery is saved in tab session storage and validated against the original employee and submitted payload. Backend idempotency protects duplicate copies of the same request. The browser harness is included in the PR.
- Real BE and provider checks remain pending in an authorized isolated environment: simultaneous persisted opens, transactional close failure, actual ledger and handover snapshots, drawer replay with one persisted movement and audit record, and receiving/confirmation shift assignment with real test webhooks. No shared database was used.

The standalone change contains 35 paths against the merge base, including this document and the browser test. The payment and receipt specification, dependency manifest and lockfile are outside this diff.

## Live API integration (BL-062)

**Status: Owner-approved for the limited integration.**

### Baseline and evidence

The verified frontend base is `66a7c2842f2c9d462cd36b053c31a9cbfa89821e` on local and remote main, including live BL-060 and BL-063. Backend source was read at main `3d941a0babfeb24990b1c42f221db36389738ea7`, including BL-061 `70cbc0c71768bb7b6bc35eac79d0690ac2edb19c`. [Project Backlog A72:S73](https://docs.google.com/spreadsheets/d/10zo6VnxdG0717c1-fFU2mubHBDwoNxcpugBJCsDYapo/edit?gid=952162677#gid=952162677&range=A72:S73), User Stories and Use Case Specification agree on US/UC-045 through 047 covering cancellation with audit, source-specific approval and reservation, and execution and reconciliation. The supplied story/use-case extract corroborates those flows. BM25 and QD54–QD57 were verified as references only. The earlier fixture decisions and deviations above are historical. BL-063 live shift behavior remains the basis for handover and drawer accounting.

### Mounted contract and frontend actions

Paths are relative to `/api/v1`. Backend `src/app.ts` mounts order cancellation under orders, refunds under refunds and adjustments under charge-adjustments. DTO and permission evidence is in `src/modules/refunds/refunds.routes.ts`, `refunds.schema.ts`, `refunds.constants.ts`, `refunds.service.ts`, `refunds.requests.service.ts`, `refunds.execution.service.ts`, `src/modules/payments/payments.refund-ledger.ts`, `src/modules/charge-adjustments/charge-adjustments.{routes,schema,service}.ts` and `src/config/{refunds,charge-adjustments,orders,shifts}-openapi.ts`. Relevant backend evidence includes `tests/refunds.routes.test.ts`, `tests/refunds.integration.ts`, `tests/refund-ledger.integration.ts`, `tests/orders.routes.test.ts` and `tests/shifts.integration.ts`.

| FE screen or action | Mounted endpoint and DTO | Permission and conditions | State, error or replay | FE behavior |
| --- | --- | --- | --- | --- |
| POS or preparation cancel quantity | POST `/orders/:orderId/items/:itemId/cancellations` with `{quantity,reason,requestKey}` → cancellation, updated item/order amounts, refund request summaries and replayed | `sales.manage`; order active, quantity at most ordered minus prepared and cancelled | 201 or 200 on replay. Stale quantity or conflicting key rejected. Backend may create one or more oldest-first requests for attributable excess | Show confirmed queue/order quantities and generated requests. Preserve prepared counts and history. Read queue/order/sources after success or conflict. No separate client refund creation for the same cancellation. |
| POS cancel whole order | POST `/orders/:orderId/cancel` with `{reason}` → orderId, CANCELLED, reason, cancelledAt | `sales.manage`, OPEN, no succeeded collection, no prepared items or positive attached charges | No request key. ORDER_CANCELLED, ORDER_NOT_OPEN, ORDER_HAS_COLLECTIONS, ORDER_HAS_NON_ITEM_CHARGES or ORDER_HAS_PREPARED_ITEMS | After timeout read the same order and refresh queue, board and order lists. Display observed cancellation without inferring authorship. Table release and rental continuation are separate. |
| BH07 create refund | POST `/refunds` with `{allocationId,amount,reason,returnedItems?,requestKey}` → request detail plus replayed | `refunds.request`, succeeded original COLLECTION allocation, eligible returned quantities and available balance, no shift needed | 201/200, PENDING_APPROVAL. Backend rejects excess, invalid evidence and key conflicts | Require verified allocation, source, method and server limit. Returned items use orderItemId and quantity and apply only where accepted. Keep reason and original target for retry. Refresh request list, allocation and source. |
| Sales refunds and AD05 list/detail | GET `/refunds` with pagination and optional status, allocationId, orderId, sourceKind, or GET `/refunds/:id` → paginated items or RefundRequestDto | Either `refunds.request` or `refunds.approve` | Detail shows original collection, source, returned items, balance, decision evidence and linked refund transaction ID. 403/404 as applicable | Render backend pagination and supported filters. Reset page on changes, recover when totals shrink. Hide unsupported fixture filters or search rather than filtering one page. Read detail before any action or recovery. |
| AD05 approve/reject | POST `/refunds/:id/approve` or `/reject` with `{approvalBasis}` → RefundRequestDto | `refunds.approve`, PENDING_APPROVAL; FAILED can be rejected to release its hold | Final or stale decision may conflict. No request key. Reject releases reservation | Refresh detail/list and source balance after decision. On response loss read decision, reviewer and basis. Keep unresolved if no matching outcome can be established. |
| Sales execute approved refund | POST `/refunds/:id/execute` with `{requestKey,transferContent?}` → RefundExecutionOutput including refundTransaction and replayed | Either `sales.manage` or `refunds.request`, approved request, open shift for new execution, original method | CASH becomes SUCCEEDED/COMPLETED. BANK_TRANSFER creates one PENDING transaction and request remains APPROVED. Same execution replays without another financial entry | Confirm the saved result and linked transaction before any external payout. PENDING confirms staging only. Assign one payout owner and require verification before anyone takes over. An existing linked transaction blocks a new payout. On loss read detail, then recover original execution with same key/payload where supported. |
| AD05 reconcile pending transfer from sales or Shift Backlog | POST `/refunds/:id/reconcile` with `{outcome:"SUCCEEDED",bankReference,reconciliationNote?}` or `{outcome:"FAILED",reason,bankReference?}` → RefundExecutionOutput | `refunds.approve`; linked pending transfer, verified evidence, unique reference and open shift for success | Exact finalized outcome can replay. Changed evidence/final outcome conflicts. Definitive failure records RETURNED/FAILED, with hold retained until rejection | Reconcile only on verified bank evidence. Success belongs to the open shift at reconciliation. Keep uncertain results in Chờ xử lý and release a verified failed hold only by rejection. Read detail and use the same evidence only after operator verification. No second transfer or automatic failure on timeout. |
| BH07 adjustment for an unpaid part, sales and AD05 review | POST `/charge-adjustments` with exactly one of eventSurchargeId/roomRentalId, reductionAmount, reason, requestKey. GET collection with pagination or GET `/:id`. POST `/:id/approve` or `/:id/reject` with approvalBasis. Returns ChargeAdjustmentOutput, paginated items or creation with replayed | Request/decision permissions as above, either permission for reads. Backend validates source and available uncollected amount with pending reservations | PENDING_APPROVAL → APPROVED or REJECTED. Key replay on create. NOT_PENDING, NOT_AVAILABLE, EXCEEDS_UNCOLLECTED and REQUEST_CONFLICT variants | Keep adjustment separate from payout. Re-read order/source/rental and adjustment data after decision. Resolve unknown decision by GET. No cash or bank transaction from the adjustment. |
| Live Shift Backlog | Existing BL-063 live handover and close-preview queries → refund request rows, plus GET `/refunds/:id` for the selected row | Existing shift permissions plus refund read/action permissions at destination | Handover row summarizes pending work, including unresolved bank execution | Link by refund request ID when BL-062 is on. Keep row informational otherwise. Resume in authorized sales/AD05 detail. Refresh live handover and preview after writes. Respect existing preview-change and close recovery. |

### Financial and operational rules

Live FE currently suppresses whole-order cancel in the POS panel and refund entry on paid order detail. The table-board shortcut is fixture-gated, sales refunds and AD05 use the fixture adapter, and live handover lists refunds without a resolution link. Preparation uses the order item identity from the queue and must re-read backend quantities after cancellation. Use live order IDs only where the originating POS/preparation data is live. A BH10 rental must carry live rental and linked order identity, independently of the POS flags. Cancelled items leave history, and a room or table stays occupied until the existing explicit action.

The BL-060 `GET /orders/:orderId/payment-sources` DTO exposes aggregate totals without collection history or allocation-level holds. A collection write can return allocation identities, which do not establish a current refundable balance or durable discovery across reload. Refund detail provides a balance for its recorded allocation after a request exists. Enable limited-release BH07 only with backend evidence of the original allocation and its current limit. Default to an unavailable explanation when that evidence is missing. Existing and automatic item-cancellation refund requests remain viewable. Approval and execution require evidence for the particular action. Where D23 applies, a generated request needs a verified cancellation link and proof that the affected quantity left preparation. Without durable evidence on reload, another session or Shift Backlog entry, keep it viewable and gate the dependent action. See the contract gaps below.

Reasons and decision bases are mandatory and trimmed (up to 255 characters). Use integer VND, backend field limits and server balance/eligibility. Keep completed and reserved money visible for the selected allocation. Reads can become stale before dispatch. The backend serializes money and quantity checks and creates the reservation in the same transaction. FE displays conflicts, refreshes current bounds and asks for explicit revision. No silent amount reduction or switch to another allocation. A transfer pending settlement remains reserved. A verified failure retains the hold until explicit rejection, while a timeout remains an unknown result. Cash reflects one completed outflow in the execution shift. Verified bank success belongs to the shift that records reconciliation, with no drawer cash change. Shift evidence comes from the linked refund transaction and live shift queries. Physical payout or bank transfer requires operator evidence, and the bank execution API stages a record without sending money.

### Preparation and D23

Backend `src/modules/preparation-queue/preparation-queue.schema.ts` and `src/modules/orders/orders.schema.ts` expose prepared, cancelled and remaining quantities but no per-item held or refunded preparation quantity. The queue presenter and preparation service use ordered minus prepared minus cancelled, including when checking how many units a mutation can prepare. `refunds.requests.service.ts` validates and stores returned item evidence and handles financial holds. Approving, rejecting or completing a refund does not change the preparation quantities or add a preparation guard. Thus a refund alone leaves an unprepared unit actionable wherever its order remains in the queue. Rejection does not return it to work because it never left, and completion does not remove it. Item cancellation independently increases cancelled quantity and removes that work immediately, even when it generates a financial request. Rejecting the financial request does not undo the cancellation.

D23's hold badge, preparation guard, requeue and removal on refund completion remain outside limited-release acceptance. Block manual selection of still-actionable unprepared units and block approval or execution when the refund depends on D23 removing work. Allow inspection and eligible rejection to release a hold. An automatically generated refund can proceed through review and execution after the backend confirms the corresponding cancellation and removal from preparation, including when returnedItems is populated. The item cancellation response links cancellation.id and affected item/quantity to generated refundRequests[].id. Cross-check that ID, source and item against the refund detail and verify cancelled/remaining quantities in the returned item and refreshed order/queue. A partial cancellation can leave other units actionable.

Refund detail returns targetSource, returnedItems and originalCollection, but no cancellation ID or explicit origin. Order detail and queue show aggregate quantities only. On reload, another tab or Shift Backlog navigation, require authoritative cancellation evidence linked to this request before treating it as exempt. If the link cannot be verified, show the request and known ledger state with an explanation and withhold actions that require resolving the preparation dependency. Allow proven money-only or prepared-item cases and eligible rejection. The presence of returnedItems, aggregate cancelled quantity and matching amounts cannot establish origin. Ask Long for a durable cancellation reference with affected item and quantity on detail or an authorized lookup.

### Live access by entry point

PortalShell resolves the active section by pathname via getPortalSection in portal-navigation.ts. The Sales prefix includes /portal/sales/refunds and currently inherits sales.manage. AD05 uses refunds.approve. Backend refund reads require either refund grant, while execution accepts either sales.manage or refunds.request. The limited-release spec proposes a narrow live-only exception at the exact /portal/sales/refunds pathname when LIVE_REFUNDS is enabled, using refund read grants. Provide an authorized Portal refund link independent of access to the Sales section and apply the same gate to direct URLs, including request deep links. A denied user sees the existing access-denied treatment with no refund fetch or mutation. The exception applies to the live refunds view only. Other Sales routes, the BL-060 collection reconciliation tab and fixture views retain their own existing gates. Opening a fixture context or the collection tab requires the applicable existing Sales access. Recheck route and action permissions on session change.

If exact-route isolation cannot be verified, restrict this release's Sales refunds entry to sales.manage plus either refund read grant and return to the owner for approval of that reduced access. AD05 access remains based on refunds.approve.

| Granted permissions | Sales refunds | AD05 | Live Shift Backlog |
| --- | --- | --- | --- |
| sales.manage only | Denied on the live refunds view and direct URL. No list/detail or execute UI. Execute endpoint alone would authorize | No entry | Informational refund rows. No link to unreadable detail |
| refunds.request only | Read and execute eligible requests. Create BH07 only if its data gates pass | No review entry. Backend read is available through Sales | No live shift entry |
| refunds.approve only | Enter the exact live refunds route as read-only via the scoped link or direct URL. No execute | Read, approve/reject and reconcile where allowed | No live shift entry |
| Multiple grants | Read with either refund grant. Execute if also authorized by sales.manage or refunds.request | Review actions only with refunds.approve | Require sales.manage to open and either refund grant to follow the refund link. Route to Sales or AD05 according to action and grants |

Keep the current refund handover summary visible to authorized shift users. A sales.manage-only user should see that an authorized colleague must resolve the request. Do not dispatch execute from the row or expose a write-only deep link. Existing grants suffice for the proposed UI. A backend policy change is needed only if sales.manage-only operators must independently inspect and execute refunds.

### Adjacent contracts

Keep BL-060 unresolved collection reconciliation and record-return in their own queue and endpoint family. A returned collection is distinct from a refund transaction or failed transfer refund. BL-063 open/close, cash movements and immutable closing snapshots retain their current contracts. BL-064 is included only for checking completed refund totals and ensuring pending amounts or adjustments do not appear as payouts.

### Shared flag and recovery matrix

Proposed flags are `NEXT_PUBLIC_LIVE_RECEIPTS` (BL-061 display and receipts) and `NEXT_PUBLIC_LIVE_REFUNDS` (BL-062 cancellation, refunds and adjustments), both off by default. Existing live orders require ORDERS and PREPARATION. ROOMS and SHIFTS remain independent. In the table, an entry is live only when its originating record has live provenance.

| New flags | Fixture POS or rental | Live POS/preparation | Live BH10 even with POS fixture | Sales, AD05 and live Shift Backlog |
| --- | --- | --- | --- | --- |
| Both off | Existing fixture actions | Existing BL-060 and BL-063; current live action gates | Existing live payment and ready | Preserve existing baseline and informational live rows |
| BL-061 only | Fixture receipts and existing fixture QR channel | Live receipts for verified transactions. BH05 and the guest display keep the BL-060 QR channel | Same limited live receipts and BL-060 QR, with verified rental/order and same-rental return | No live ordinary refund actions |
| BL-062 only | Local cancellations/refunds for fixture entries | Live cancel, BH07 when allocation is verified | Live linked-source adjustment and BH07 only with verified live source/allocation | Live refund and adjustment queues, detail and permitted decisions/execute/reconcile. Link live backlog to live detail |
| Both on | Existing fixture workflows and fixture QR channel | Both limited live action sets, independently permission-gated. BL-060 remains the guest QR channel | Both limited live action sets using rental provenance. BL-060 remains the guest QR channel and ready remains explicit | Live queues and links as above. Refund changes refresh source summaries without changing issued snapshots |

With either receipt flag setting, fixture QR comes from the existing fixture publisher and live QR comes from the existing BL-060 publisher. This matrix does not enable BL-061 display sessions or guest projection reads.

With BL-062 enabled, standalone sales and AD05 default to live queues and fixture workflows need an explicit fixture context. Never merge the two result lists or resolve a live handover link into a fixture shift or request. Open-shift requirements always use the backend's actual shift. With SHIFTS off, do not offer fixture shift opening as a recovery for live actions. With SHIFTS on, use the existing live shift navigation. A failed live query stays failed even if a fixture record shares its ID.

Include source, authorized session scope, IDs, relevant filters and pagination in query identity. Refresh order detail/list, table and preparation queue after cancellation. Refresh live refund list/detail, allocation balances, order payment sources and affected rental/room data after money changes. Refresh current shift workspace, expected cash, live handover and close preview when execution/reconciliation or changed pending work affects them. Preserve screenshots or snapshots of historical data only as existing contracts permit. Use server responses and refetches for displayed money. Clear private state on session change, check session generation at actual dispatch and before following up a response. Submit synchronously single-flight, coordinate equivalent operations across tabs where available, and rely on backend locks and durable replay for correctness. Keep operation/target/key/payload scoped to the initiating login for recoverable keyed writes. Reuse only exact inputs, and never replay another user's pending operation. For unkeyed actions read the authoritative resource first. Invalidate when an old response may have committed, without applying its private data to a new session. Automatic mutation retries and optimistic financial success are excluded.

### Approved decisions and conditional approval

1. **Q62-1 — Approved limited release.** Work existing refund requests and requests generated by item cancellation. Manual BH07 requires a verified original allocation and current backend limit. BH07 without that evidence stays outside acceptance.
2. **Q62-2 — Approved adjustment boundary.** Adjust only the eligible unpaid portion of an event surcharge or room rental charge. Use item cancellation for item reductions and apply the backend restrictions on whole-order cancellation.
3. **Q62-3 — Approved.** Apply the following operating sequence and ownership. D21 allowed choosing either method. The backend uses the original collection method. Compared with F9–F14, new execution needs APPROVED and an open shift, a successful bank transfer belongs to the open shift at reconciliation, and a definitive failure keeps its reservation until rejection. A FAILED request is not an execute retry.
   - **Cash.** Submit execute before handing over cash. Pay only after confirming the saved CASH/SUCCEEDED transaction and COMPLETED request. On lost response, read the exact request and verify its linked refund transaction before deciding what to do. Use existing exact replay for ledger evidence where appropriate. Reopening a completed request displays only the recorded result and never initiates handoff.
   - **Transfer.** Sales confirms the saved linked PENDING transaction before making one transfer in the bank application. PENDING establishes staging only. A reviewer with refunds.approve reconciles success using verified final bank evidence matching the amount and intended payout, a unique bank reference and an open shift. Success belongs to that reconciliation shift. Definitive failure requires evidence that the transfer was rejected or funds did not move, plus a reason and available reference. Failure retains the hold until rejection. Timeouts and inconclusive outcomes stay Chờ xử lý.
   - Assign one person to verify each physical payout or transfer. On a change of operator, tab or shift, the receiving operator checks the saved ledger and external payout evidence before any money moves. If the handoff or transfer cannot be verified, keep the operational result Chờ xử lý and route it for manual verification. A completed cash ledger still displays as recorded while physical delivery is unresolved. Ledger replay cannot authorize a second payout.
4. **Q62-4 — Approved source policy.** Live lists are the default for Sales and AD05 when BL-062 is enabled. Fixture contexts are explicit. Live errors and matching numeric IDs never switch the source.

### Backend follow-ups for Long

| Request | Minimum evidence or change | Acceptance dependency |
| --- | --- | --- |
| Authorized order-scoped collection and allocation read | Order linkage and confirmed COLLECTION status, transaction ID, displayable transaction code/time, allocation ID, original method and source linkage for order items, surcharge or rental. Return current refundable and reserved VND and remaining return quantity per item where applicable | Transaction identity and status enable historical BH06 installment selection. Allocation identity, source, method and live balance enable BH07 selection and prevent over-refund. Per-item limits are required for returned-item selection. Missing evidence blocks each affected entry, not the rest of the limited release. |
| Future display QR binding | Accept and enforce transactionId against the session order and method, or enforce and demonstrate at most one eligible intent per order over the session lifetime | Blocks migration of QR to guest projection only. BL-060 stays the channel in this release. |
| D23 preparation contract | Expose a durable cancellation link from refund detail or an authorized lookup that identifies the originating cancellation, item and quantity. Separately provide explicit per-item hold/refunded quantities or equivalent authoritative work state in queue and order detail. Enforce it at preparation dispatch, with atomic hold/release/complete behavior and explicit rejection/withdrawal semantics | Blocks D23-dependent actions in the limited release and D23 acceptance for full integration. Cancellation and linked automatic refunds remain supported when the backend evidence is available. |
| Read/execute permission asymmetry | Confirm current policy. If sales.manage alone must be operationally sufficient, provide an authorized detail/read policy or an equivalent scoped work contract | Current FE can gate with existing grants. Blocks sales.manage-only action UI, not execution by a reader with an execution grant. |
| Print and email deployment | Confirm whether receipt delivery dispatches through a backend printer or expects browser print, how operators verify a printer job or email acceptance, and name the owner and procedure for stranded original delivery claims | Required independently before activating and accepting each affected delivery channel. Receipt issue/read can be verified separately. |

### Acceptance evidence

- Fixture verification covers POS/preparation cancellation, BH07, sales refunds, AD05 and Shift Backlog using existing simulated flows, including fixture shift close. Exercise all four flag combinations, live rooms with fixture orders, and colliding identifiers.
- HTTP stubs assert link and direct URL behavior with each standalone grant, combined grants, no grant and LIVE_REFUNDS off. Exercise session changes. Verify the exception cannot open other Sales routes, the BL-060 reconciliation tab or fixture data. Assert unauthorized reads and writes are never dispatched.
- Verify D23 gates with an automatic refund containing returnedItems that completes approval and execution after verified cancellation, and a still-actionable unprepared unit that blocks the dependent approval or execution. Exercise a partially cancelled line and reload/Shift Backlog without a durable link. The unresolved case remains readable and shows why the action is unavailable.
- Verify response loss, reload, changing tabs and operator or shift handover for cash and transfer. Assert a single recorded refund across replay and concurrent attempts, and no instruction or action to pay again after handoff, including when a transfer still reads PENDING. Exercise manual verification when external evidence is inconclusive and continuation only after the incoming operator verifies it. In authorized smoke use operator, bank or drawer evidence to verify one actual payout as a separate assertion from one ledger entry.
- Authorized backend smoke uses approved isolated data. Compare pre/post order, preparation quantities and audit; validate one generated cancellation refund per applicable allocation and preserve history. Race two requests beyond one allocation's balance and two executions for the same request, including drop-after-commit and replay. Assert reserved plus completed never exceeds the eligible allocation and at most one settled refund transaction and one completion ledger event for the request. Verify adjustment reduces due without payout, cash reduces expected cash once in execution shift, pending/failed bank results do not book an outflow, and verified bank success records the reconciliation shift. Compare order/refund/report totals and shift rows using backend reads. External transfer confirmation requires approved evidence. Fixture and HTTP stubs cannot prove database concurrency or external settlement.

### CodeRabbit file budget for BL-061 and BL-062

Prefer one PR based on then-current verified main. The limited release removes token display integration and shared history implementation from the forecast. Estimated paths are disjoint across the rows below. Shared paths count once.

| Scope | Path groups and allowances | Total |
| --- | --- | ---: |
| BL-061 | Transaction-bound receipt feature files 16, payment locale files 2, focused tests 6 | 24 |
| BL-062 | Refund feature files 24, order/preparation entry points 6, refund/adjustment routes 3, refund locale files 2, focused tests 9 | 44 |
| Shared | Dual-use payment/source and entry integration 4, rental and shift integration 5, shared config/locale registration and environment sample 4, existing spec docs 2, package/lockfile contingency 2, cross-feature tests 3, scoped Portal access and navigation 3 | 23 |
| Total | Includes added and deleted paths and both names of any rename | 91 |

Before opening any PR, compare its verified base to its eventual head with `git diff --name-status --no-renames <base>...<head>`. Count the entire set of unique paths including docs, tests, locales, configuration, lockfile and both rename ends. If the forecast or actual count exceeds 100, split before opening. Merge BL-061 first against main, including shared provenance and existing BL-060 QR regression coverage. Verify transaction-bound receipts and mixed BH10. Base BL-062 on main after BL-061 merges. Verify eligible cancellation and refund workflows, charge adjustments, permissions and shift accounting. Recount each full PR independently. Historical installment discovery, BH07 without backend allocation evidence and D23 preparation holds remain outside limited-release acceptance.

## Implementation Plan (BL-062 and shared verification)

**Status:** Approved by the owner. **Goal:** Integrate the approved limited cancellation, refund and adjustment flows at the existing live entry points. The approved [BL-062 spec](#live-api-integration-bl-062) and [BL-061 plan](./payment-and-receipts.md#implementation-plan-bl-061-limited-live-integration) travel together. Use the installed App Router client boundary for pathname and search parameters. Keep page composition and existing Suspense boundaries. Use TanStack Query hooks, Zod boundary parsing, Mantine and vi/en resources. No new dependency is forecast.

### Baseline run during Plan

Frontend HEAD, origin/main and remote main were verified at `66a7c2842f2c9d462cd36b053c31a9cbfa89821e`. Backend HEAD/main read at `3d941a0babfeb24990b1c42f221db36389738ea7`. Backend working tree was clean. The active frontend branch is `feat/bl-061-062-live-receipts-refunds` with only the two spec documents modified. `npm test` ran the existing `node --test tests/*.test.ts` script on Node 26.13.1 and npm 11.20.0. Exit 0, **690 passed, 0 failed, 0 skipped, 0 cancelled**. No test errors. This was the frontend baseline, with no new implementation tests, browser checks or backend smoke run.

### Planned commits and path inventory

Write focused tests first, run them against the old behavior, implement the scoped change and rerun. Verify each planned Code commit with the existing `npm run lint`, `npm run typecheck` and `npm test`. Paths following a directory prefix are relative to that prefix. Repeated edits use the same paths.

| Step | Proposed commit and completion check | Paths |
| --- | --- | --- |
| 1a | **feat(config): define opt-in receipt and refund settings (BL-061, BL-062)**. Read public LIVE_RECEIPTS and LIVE_REFUNDS switches with default off. Model each receipt delivery channel as independently disabled by default, with explicit browser/backend print selection. Receipt issue/read uses the master switch alone. | `src/shared/config/env.ts`, `.env.example`, `tests/live-financial-flags.test.ts`. |
| 1b | **feat(refunds): isolate live refund access and preparation evidence (BL-062)**. Test just the exact refund route before wiring queues, then implement the scoped access predicate and preparation gate. Use the current session and pathname in PortalShell and keep exact-route links separate from the Sales section permission. Test the D23 evidence rules against the cancellation response and detail schemas. Check Long's F6 and F21 backend evidence and error contracts before enabling either affected action. These are early blocker checks before expanding UI. | `src/features/portal/` → `portal-navigation.ts`, `components/portal-shell.tsx`, `components/portal-navigation.tsx`. `src/app/portal/sales/refunds/page.tsx`, `src/features/refunds/refund-action-access.ts`, `src/features/refunds/refund-cancellation-evidence.ts`, `tests/portal-navigation.test.ts`, `tests/refund-preparation.test.ts`. |
| 2–3 | Receipt issue/read, then delivery gates. See BL-061 plan. | BL-061 inventory only. |
| 4 | **feat(refunds): connect live queues and refund actions (BL-062)**. Wire read-only list/detail first and keep every write guarded by state, permission, source and evidence. Then connect AD05 review, sales execute and AD05 reconcile with independent F6 and F21 activation gates. Keep live approve and reject disabled pending F6 verification, and keep live cash execution disabled pending F21 verification. These gates leave eligible bank execution and reconciliation for already approved requests, cancellation, request creation, charge adjustments and reads available under their existing conditions. Bind recovery to the original request and keep physical payout verification distinct from financial state. | `src/features/refunds/` → `schemas/refund-live.schema.ts`, `api/refunds-live.api.ts`, `api/refunds-live.queries.ts`, `api/refund-error.ts`, `hooks/use-live-refund-requests.ts`, `hooks/use-live-refund-actions.ts`, `components/sales-refunds-page.tsx`, `components/adjustments-page.tsx`, `components/refund-request-table.tsx`, `components/refund-request-detail.tsx`, `components/refund-decision-dialog.tsx`, `components/refund-execution-dialog.tsx`, `components/refund-result-form.tsx`, `components/use-refund-filters.ts`, `refund-view.ts`, `index.ts`. `src/app/portal/adjustments/page.tsx`. `src/shared/i18n/locales/` → `vi/refunds.json`, `en/refunds.json`. `tests/` → `refund-live-api.test.ts`, `refund-live-actions.test.ts`, `refunds-i18n.test.ts`. |
| 5 | **feat(refunds): connect cancellation and source entry points (BL-062)**. Unlock eligible POS and preparation cancellation, link generated requests from the accepted response, and gate BH07 and charge adjustments by validated source evidence. Connect live Shift Backlog using the request ID and permission. Keep BL-060 unresolved collections routing under its own gates. | `src/features/orders/` → `api/orders.api.ts`, `api/preparation.queries.ts`, `components/pos/pos-page.tsx`, `components/pos/order-panel.tsx`, `components/preparation/preparation-detail.tsx`, `components/order-detail-dialog.tsx`, `components/table-board.tsx`. `src/features/refunds/components/` → `request-refund-button.tsx`, `refund-request-dialog.tsx`, `refund-source-picker.tsx`, `refund-item-picker.tsx`, `refund-requests-link.tsx`. `src/features/room-bookings/components/staff/rental-dialog-parts.tsx`, `src/features/shifts/components/live-handover.tsx`, `src/features/refunds/hooks/use-live-cancellation.ts`. `tests/` → `refund-live-cancellation.test.ts`, `e2e/bl-062.e2e.mjs`. |
| 6 | Record verification and deviations with the BL-061 verification commit. | `docs/refunds-and-shifts.md`. |

### Early authorization and evidence checks

- Authorize the exact live page when the flag is on and either refund read grant is held. Render the link even if Sales is absent from the role's navigation. Gate direct URL and deep links before fetch or mutation. A denial uses Portal's existing forbidden/redirect behavior without requesting refund data. Keep order/room/other Sales/fixture gates and BL-060 reconciliation independent, including crafted tab/query parameters. Approve-only can read Sales refunds but acts through AD05 for decisions and reconciliation. Request-only can read/execute eligible requests. Sales-only cannot fetch or render live refund detail or execute UI. Combined grants use the corresponding rules. If the exact-route exception cannot be isolated, stop this route work and bring the restricted sales.manage-plus-refund-read option back for approval.
- For D23, fast-track only evidence returned by the backend. Carry the current session's validated cancellation ID, item/quantity and generated refund request ID from the cancellation response into detail. Check it against the request source and updated order/queue work. A reopened record with no durable trusted link stays readable, and approval/execute stay gated if the action depends on D23. Rejection remains available where the contract allows it. Never derive the link from numeric coincidence, aggregate cancelled quantities or returnedItems. The request can still proceed when proven independent of preparation removal. Test a generated request with returnedItems where cancellation removed only some units, and an unresolved link after reload or handover. Treat authoritative long-lived linkage as a backend prerequisite for those resumed actions.

### F6 and F21 activation gates

Backend evidence was read at `3d941a0babfeb24990b1c42f221db36389738ea7`. Both historical rules remain required.

- **F6 — Separate requester and reviewer.** The approve and reject routes in `src/modules/refunds/refunds.routes.ts` converge on `decideRefundRequest` in `refunds.requests.service.ts`. It authorizes refunds.approve, locks the allocation and refund request, checks eligibility/finality, then writes the decision and audit. `lockRefundRequestRow` in `src/modules/payments/payments.refund-ledger.repository.ts` does not select requester identity, and the decision service does not compare actor ID with requester ID before the write. A holder of both grants is not excluded by that path. The existing finality/hold-release integration case does not establish F6. Long must confirm an enforcing backend revision or add the requester check on the authoritative locked request for both endpoints, with rejection before any decision, release or decision audit. Require a documented typed denial and authorized direct/repeated API verification before enabling either live decision. The FE compares the authenticated employee ID with the backend requester's ID from detail to hide or disable own-request actions where identity is trustworthy. For unknown attribution, do not infer eligibility from a display name or assumption; require the agreed backend behavior. Map the backend denial, changed permission and stale-state errors into localized feedback and refresh detail and balance. FE visibility is supplementary; direct and repeated self-decisions must be rejected by the backend.
- **F21 — Available cash at the write.** `src/modules/refunds/refunds.execution.service.ts` calls `createRefundTransactionForRequest` in `src/modules/payments/payments.refund-ledger.ts`. It takes a shared lock on the open shift through `payments.locks.ts` and `src/modules/shifts/shifts.repository.ts`, locks the allocation/request, handles linked replay, and checks open shift, APPROVED, positive amount, confirmed collection and allocation balance before writing CASH/SUCCEEDED. That check does not compare the requested amount to available cash. `src/modules/shifts/shifts.expected-cash.ts` computes open-shift expected cash from opening balance plus succeeded and reconciliation-required cash collections, less succeeded cash refunds, plus cash in and less cash out. The refund tests demonstrate cash ledger updates and replay, not the pre-write drawer limit. The shared shift lock alone does not serialize two cash refunds on separate allocations against a common budget. Long must verify or implement the authoritative availability read and refusal within the same transaction immediately before creating/linking a new cash refund, with serialization against competing cash refunds and other writes that can reduce the same drawer. Require a typed insufficient-cash response with the authoritative available VND amount and boundary/concurrency evidence before enabling live cash execute. The FE may display BE-provided amounts and errors and refresh the authorized shift read. Cached figures, frontend arithmetic and manual drawer counts cannot authorize the write. Do not offer a method switch that violates the original-collection method rule.

### API, views and cache

- Apply the F6 and F21 gates at both rendering and dispatch. Use the mounted item and whole-order cancellation, refunds and charge-adjustments contracts in the approved mapping. Keep live Zod DTOs separate from fixture projections. Parse cancellation IDs, returned item quantities, source IDs, strict VND amounts, list pagination, request balance and linked transaction evidence. Map typed permission, status, stale quantity, balance, shift, reference conflict and idempotency errors to vi/en. Keep mandatory reasons/basis and supported list filters. Whole-order cancellation and no-cash adjustment never execute a refund. For unsupported BH07 evidence show its unavailable state, and never put fixture allocation data into a live form. Show supported adjustment review separately from payout.
- Live lists use `['refunds-live', generation, 'list', {page,pageSize,status,allocationId,orderId,sourceKind}]` and `['charge-adjustments-live', generation, 'list', {page,pageSize}]`; details use the corresponding prefix plus `'detail', id`. Include supported backend criteria only. Reset on filter changes and use backend pagination to recover after totals shrink. Fixture queries keep existing keys and stores. Use staff transport, TanStack Query and AbortSignal. No ID-only shared cache or live-to-fixture fallback. Reuse existing feature query-key factories for related resources.
- After confirmed item/order cancellation, refresh order detail/list, POS totals, table board and preparation queue/detail. Refresh refund lists/details for generated IDs, payment sources/cash/QR views when source amounts changed, and affected rental/room workspace where applicable. After request creation, decision, execution or reconciliation refresh the live refunds detail/list and relevant allocation or payment sources. After charge adjustment refresh adjustment detail/list and affected payment/order/rental sources. On changes to pending work or ledger totals invalidate the current live shift workspace, handover, cash and close preview via existing shift keys. Leave closed-shift snapshots intact. Reuse the live shift navigation only when its flag and grant permit it.
- Use the existing session-generation checks at actual dispatch, including after acquiring any tab lock, and on response. A late result does not update another session's cache or cause navigation or external payout. Restart authorized reads to observe current backend state where needed. Use synchronous single-flight, with same-origin coordination where the existing BL-060 pattern applies. Persist a minimal login-scope operation/target/key/payload recovery record where replay is supported. Reuse the original requestKey and payload for item cancellation, refund creation, adjustment creation and execution only on explicit recovery. For whole-order cancel and decisions read back the exact resource on loss. For reconciliation recover by detail first, then use exact evidence only where the contract supports replay. Avoid automatic mutation retries and optimistic financial success.
- Confirm a stored CASH/SUCCEEDED or transfer PENDING record before the responsible operator acts externally. Reusing execute is ledger recovery only. Reopening or taking over a request requires verification of the actual payout from the prior operator, bank or drawer. Unknown physical outcome stays Chờ xử lý for manual verification even if ledger state is known. Show only saved ledger evidence on reopened completed cash. Reconcile transfers with the approved evidence and permissions. Successful transfer records the reconciliation shift. Definitive failure keeps the hold until rejection.

### Tests and numbered browser checks

Focused tests from the inventory assert access by exact URL, DTO validation/errors, request-key reuse versus mismatch, D23 trusted linkage versus unsupported inference, asynchronous session replacement, double dispatch, stale server limits and vi/en parity. Extend existing fixture tests only where the new entry points share the code. For browser runs reuse the existing HTTP stub structure and headless Edge convention at 1280×800. Carry the BL-061 checklist into the combined run.

1. **Fixture.** Both flags off. Exercise existing cancellation, preparation, BH07, sales, AD05 and shift workflow. Assert no live refund or receipt call. With explicit fixture context in mixed modes, ensure the legacy permission gate and fixture data remain in use.
2. **HTTP stub.** Test each feature on alone and both on. Include live rooms with fixture POS and colliding order, request and rental IDs. Fail a live fetch and assert no fixture fallback. Verify BH10 returns to the same rental, and verify standalone and combined permission cases by Portal link and direct URL, including refused route, BL-060 tab and fixture attempts.
3. **HTTP stub.** Cancel with stale quantities and replay a lost successful cancellation. Prove an automatically generated request with returnedItems can be approved/executed after paired backend cancellation evidence. Prove the request with still-actionable unprepared units is gated. Deep-link from Shift Backlog and reload without a verified link, and prove read-only behavior for the dependent action. Cover eligible rejection and both surcharge/rental adjustments.
4. **HTTP stub.** Race submits, change session before dispatch and after response, drop the cash or transfer write response and reopen in another tab. Confirm exact request readback and keyed replay. Simulate an operator/shift handover with unclear external payout. The new operator verifies evidence before paying, and a settled ledger or PENDING record never triggers a second real payout. Verify rejected and failed holds, reconciliation permission, bank-reference conflict and current shift requirements.
5. **HTTP stub.** Regress BL-060 cash replay with original shift protection, QR payload in both views, collection reconciliation/record-return, and BL-063 open/close, changed preview recovery and live handover. Verify query refresh and no retroactive changes to closed shift snapshots.
6. **Authorized smoke.** Use an approved isolated backend, dataset, staff grants and shifts. Capture redacted item-cancellation and request IDs, order/queue deltas, audit and refund balances. Race requests competing for a refundable allocation and race repeated execute, including a lost response. Confirm aggregate holds plus completed allocations remain within limits, and only one ledger refund/completion is recorded. Evidence for manual BH07 is required only for cases where the original allocation and current limit are genuinely available.
7. **Authorized smoke.** With approved drawer/bank test procedures, record ledger IDs and external evidence separately. Show one actual cash handoff and correct execution-shift cash delta. Stage a transfer, hand it over without resending and reconcile success in a different approved open shift, with no cash delta. Verify unknown stays pending and verified failure keeps its hold through rejection. Verify non-cash adjustments, source totals and report/shift figures. Without an authorized external payout or environment, report the corresponding smoke as unverified.

8. **HTTP stub — F6/F21.** With the respective gate closed, assert zero approve/reject or cash execute calls. With a verified contract stub, assert both own-request actions are disabled for a user with both grants, a different reviewer can act, and backend denial after a permission/state change is mapped and followed by readback. Assert insufficient-cash feedback shows the exact available amount from the backend response, with no success state or retry and no local substitution. These checks establish frontend behavior only.
9. **Authorized backend smoke — F6.** Use one account holding refunds.request and refunds.approve to submit a request. Directly POST both approve and reject for that request with valid basis, including repeated attempts. Each must be denied. Compare request status, held amount and decision audit before and after and prove they are unchanged. A different authorized reviewer must be able to decide. Use separate eligible requests to verify both valid approval and valid rejection.
10. **Authorized backend smoke — F21.** On an isolated shift with a known positive available amount and independently eligible approved requests, submit a CASH refund for one VND above availability. Verify the typed rejection and exact available amount, no transaction/link or completion audit, and no reduction in expected cash. An exact-limit refund must be accepted and recorded once. Reset the scenario and concurrently execute two distinct approved cash requests on separate allocations, each individually affordable and jointly above the limit. Verify at most the affordable execution commits, the other returns current availability, and ledger and drawer totals never reflect spending beyond the available amount. This smoke checks the transactional ledger and shared drawer constraint independently of physical payout or HTTP stubs.

### Backend dependencies and PR budget

Long's order-scoped confirmed history and allocation evidence are needed for full historical receipt selection and manual BH07 without available allocation data. Durable cancellation linkage is needed for action eligibility after reopening a D23-dependent generated request. Full D23 needs preparation state plus backend dispatch enforcement. Print mode, email verification and the original-claim owner are channel activation conditions, independent of receipt issue/read. Transaction binding for guest projection belongs to a later rollout. F6 confirmation or enforcement blocks live approve/reject. F21 confirmation or enforcement blocks live cash execution. Record the verified backend revision, typed denial/amount contract and authorized smoke evidence before enabling either action. Keep D23, scoped Sales access, operator handoff and reconciliation conditions in force.

| Inventory | Unique paths |
| --- | ---: |
| BL-061 steps 2–3 plus its documentation | 17 |
| BL-062 steps 1b, 4–5 plus its documentation | 48 |
| Shared step 1a | 3 |
| Total union | 68 |

Current base comparison with `git diff --name-status --no-renames origin/main` shows the two modified docs. Both are already included. F6/F21 reuse the listed refund access, error, action test and browser files, so the total forecast stays at 68. Forecast includes new files and locales, with no package, lockfile, rename or delete forecast. Count the entire actual PR diff using `git diff --name-status --no-renames <verified-base>...<candidate-head>` at Code, plus outstanding tracked and intended untracked paths until committed. Deduplicate paths and count both rename endpoints. Include every doc, test, locale, config and lockfile in scope. Use one PR at 68 projected paths. If forecast or actual total exceeds 100, split before opening. BL-061 first targets main and carries its document plus the shared config/test paths limited to receipt settings (**20 estimated**); it verifies receipt-only and fixture behavior, QR and BH10 independently. BL-062 targets main after BL-061 merges and includes its document, Portal/evidence gates and refund workflows, extending the same three config/test paths for refund settings (**51 estimated**). Re-run the combined flag regression on the second PR and recount both actual diffs independently.

### Limited implementation verification (BL-062)

The live Sales refund route is gated independently by the existing refund read grants. Fixture deep links carry explicit source context and remain Sales-gated. Exact-path permission tests and browser coverage exercise request-only, approve-only and Sales-only accounts. The BL-060 collections view remains under its existing permission rules. Refund approval/rejection and cash execute remain gated because F6 and F21 are unverified on the backend revision in the Plan. The FE exposes pending transfer recording and reconciliation for eligible requests, with explicit operator verification before external payout or reconciliation.

Live POS and preparation call the cancellation endpoints. The cancellation response is usable as in-session evidence linking a generated refund and the removed preparation work. A returned-item refund without trusted linkage is viewable and retains the D23 action guard. The FE displays a manual BH07 prerequisite when the original allocation and current refundable limit cannot be established. Charge reductions use a separate live request and review flow for eligible unpaid surcharge or room rental sources.

- **Repository checks.** Lint, typecheck and npm test passed. The suite has 695 passing tests, 0 failures and 0 skips. Added tests cover exact-route permission boundaries, trusted cancellation evidence and same-key recovery with cancellation DTO validation.
- **Fixture browser.** Default flags retained the existing Sales refund page with zero live refund reads. The existing BL-063 fixture scenario passed opening, closing and reopening the saved result without backend shift writes.
- **HTTP-stub browser.** Verified Sales refund list/detail, direct access with standalone grants, isolation from fixture and other Sales routes, closed cash execution, requester self-decision UI denial, AD05 charge-adjustment approval, and item cancellation from preparation with a double-click, response loss and explicit same-key recovery. The live BL-063 regression passed open/readback, stale preview, close and drawer recovery.
- **Not exercised.** Whole-order cancellation was covered by HTTP contract tests, with no separate POS browser run for that action. Bank refund staging/reconciliation and manual physical-payout handover were not run end to end. Full flag and permission permutations and repeated duplicate-tab/reload combinations were omitted in favor of focused checks. Backend F6 direct/repeated self-decision, F21 drawer boundaries and concurrent payouts, durable D23 linkage, and actual settlement were not smoke-tested. No data was written to a shared backend.

The branch uses the verified main base `66a7c2842f2c9d462cd36b053c31a9cbfa89821e`. The combined diff has 39 unique paths, within the 100-path cap. The final count uses the complete name-status diff with rename detection disabled, includes the two specs, and excludes ignored local browser evidence and the PR draft. Dependency files are unchanged.

### PR #35 review follow-up (BL-062)

The owner approved separating bank refund execution from recording the outcome of an already linked bank refund. New execution and refund decisions retain their D23 gate. AD05 confirms the exact request and linked transaction through a fresh detail read. On backend `3d941a0`, an approved request with a linked refund transaction created from an original bank-transfer collection identifies its pending refund. Backend reconciliation checks the linked transaction and reviewer permission, and atomically updates the outcome and audit. AD05 requires operator-verified bank evidence and calls reconcile only. Successful reconciliation still needs the backend's open-shift check. An uncertain result stays pending for verification. Definitive failure retains the reservation until rejection. F6 and F21 gates are unchanged.

Keyed cancellation and charge-adjustment recovery retain one validated attempted payload per login and target. Zero remaining quantity or due hides new writes while leaving exact recovery available. Legacy markers without their payload require manual verification. Whole-order cancellation keeps independent readback by order, including successive orders at one table. Recovered cancelled-item evidence comes from the original backend response. Bank execute recovery retains its original request/key/payload and rechecks the request before any write. Replaying a linked transaction is ledger recovery. Verify external payout separately.

Scoped mutation refresh runs independently of write completion. Session ownership is checked before the result is returned and before caller side effects.
