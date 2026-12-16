# Cancellation, refunds and cashier shifts (BL-062, BL-063)

Status: **BL-063 (shifts) is implemented and verified on the fixture adapter; see [Verification (BL-063)](#verification-bl-063), [Deviations (BL-063)](#deviations-bl-063) and [Review follow-up (PR #23)](#review-follow-up-pr-23). BL-062 (cancellation and refunds) is planned and not implemented. Specification approved by the owner on 2026-12-16; the [implementation plan](#implementation-plan) was approved the same day with three adjustments (the fixture reads the session by itself, two pull requests, and a verification commit for BL-063).** The owner accepted the proposed answers to all sixteen questions with additions; they are now rules and decisions D17–D32. As in BL-055–061, the UI runs on a fixture-backed adapter with no HTTP calls. Values marked *fixture* are temporary frontend values that the backend must confirm (see [Backend gaps](#backend-gaps)).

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
| S13 | Without an open shift nothing can be collected, refunded (F9) or ordered. A checkout or room transfer is refused only when it must create a new order; the message has the "Mở ca" link. Preparation, cancellation, refund requests, approvals and receipts still work. | US-049; BL-058 R2; `DON_HANG` creating shift; C13 |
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

## API and DTO (proposal)

| Method and path | Purpose | Permission |
| --- | --- | --- |
| `POST /orders/:id/items/:itemId/cancellations` | Cancel units (X1–X5) → `Order` | `sales.manage` |
| `POST /orders/:id/cancellation` | Cancel the order (X6) → `Order` | `sales.manage` |
| `GET /orders/:id/refund-sources` | Refundable sources of a paid order (F2, F5) | `refunds.request` |
| `GET /payments?status=NEEDS_RECONCILIATION&page=&pageSize=` | Unresolved collections, with or without an order; paginated | `sales.manage` |
| `GET /refund-requests?status=&search=&page=&pageSize=` | Paginated list `{ items, pagination }` | `refunds.approve` or `sales.manage` |
| `GET /refund-requests/:id` | Detail | same |
| `POST /refund-requests` | Create and hold (F1–F5, F20) | `refunds.request` |
| `POST /refund-requests/:id/approval` | Approve (F6, F7) | `refunds.approve` |
| `POST /refund-requests/:id/rejection` | Reject or withdraw (F7, F18) | `refunds.approve` |
| `POST /refund-requests/:id/execution` | Pay cash or start a transfer (F9–F11) | `sales.manage` |
| `POST /refund-requests/:id/result` | Record a transfer result (F12) | `sales.manage` |
| `GET /cashier-shifts/current` | Existing (BL-058 G1); gains fields | `sales.manage` |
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
| 400 | `VALIDATION_ERROR` | Missing reason or basis, invalid quantity, amount or counted cash |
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
| D28 | "Thu chi hợp lệ" | Not supported; treated as 0. The explanation covers the difference. |
| D29 | Drawer limit | A cash refund above the expected cash is refused; the message suggests a transfer (F21). |
| D30 | Cancelling without a shift | Allowed; no money moves. |
| D31 | Checkout without a shift | Refused only when a new order must be created; the message has the "Mở ca" link. |
| D32 | Sales-side refund list | Its own route, `/portal/sales/refunds`. |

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

## Open questions

None. The owner answered all sixteen questions on 2026-12-16; the answers are D17–D32 and the rules they name.

## Implementation plan

Status: **approved by the owner on 2026-12-16**, with the adjustments in items 4 and 5 below.

Baseline before any change, on `feat/refunds-and-shifts` at `c66a57c` with only documents changed: `npm test` runs 397 tests, 397 pass.

### Confirmed choices

1. **The old line change is removed, not kept beside the cancellation** (X7). `changeOrderItem`, its `PATCH` contract and the action `CHANGE_ITEMS` have no use left. Commit 9 replaces their tests.
2. **New DTO fields are required**, and the affected tests change in the same commit, as decided for BL-060. The only defaults are the counts read by the live preparation API (`refundHeldQuantity`, `refundedQuantity`, `refundHeldUnits`), because that API already exists and does not send them.
3. **An order whose remaining units are all on hold stays in "Chờ làm"**, last and without a prepare action, so the kitchen sees why its work disappeared (F19).
4. **The fixture reads the signed-in account by itself.** API functions and hooks have no actor parameter, so their signatures are the ones the HTTP version will have. The application has no fixture for `GET /auth/session`: the portal loads that session and keeps it in the query cache. The fixture backend reads this cached session each time it records an actor (who opened a shift, requested or decided a refund). It sends no request of its own. Without a session, which happens only in tests, it uses a fixed demo employee.
5. **Two pull requests.** The first holds commits 1–7 and a BL-063 verification commit on `feat/refunds-and-shifts`. The second holds commits 8–15 on `feat/refunds`, which starts at the last commit of the first. It targets `feat/refunds-and-shifts` until the first one is merged.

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
| `useRejectRefund` (also withdraws) | Request detail | As `useCreateRefund`: the hold and the queue units are released | As `useApproveRefund` |
| `useExecuteRefund`, `useRecordRefundResult` | Request detail | As `useCreateRefund`; `shiftKeys.all` also updates the drawer | `SHIFT_NOT_OPEN` → `shiftKeys.all`; `INSUFFICIENT_DRAWER_CASH` → closing preview; `REFUND_IN_PROGRESS`, `REFUND_ALREADY_COMPLETED`, `REFUND_STATE_CHANGED` → request detail and lists |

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

**Pull request 2, BL-062, branch `feat/refunds`**

8. `feat(orders): cancel unprepared items and unpaid orders in the order store (BL-062)`: rules and DTO, beside the old line change.
9. `feat(pos): cancel sent items with a reason instead of reducing them (BL-062)`: dialogs, `changeOrderItem` and `CHANGE_ITEMS` removed, existing tests replaced.
10. `feat(refunds): request, approve and execute refunds in the refund store (BL-062)`: schemas, state, store, seed, payment DTO fields, drawer and backlog inputs.
11. `feat(preparation): hold units that wait for a refund (BL-062)`
12. `feat(refunds): add refund API functions, query keys and hooks (BL-062)`
13. `feat(refunds): request refunds from receipts, orders and reconciliation (BL-062)`: BH07; both adjustment buttons enabled.
14. `feat(refunds): add the approval page and the sales refund list (BL-062)`: AD05, execution, *Cần đối soát* tab, routes.
15. `docs(refunds): record status, verification and cross-references (BL-062, BL-063)`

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

**Existing tests that must change.** Line numbers are those of `c66a57c`. Every other existing test is expected to pass unchanged.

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

Conflicts that need a second person at the same moment (another person opens the shift, totals change while counting, the kitchen prepares a unit while the cancel dialog is open, two approvers) cannot be staged with a state that lives in one tab. Unit tests cover them, like the collections without an order.

`npm run build` runs after the last commit and must list the three routes.

### Verification (BL-063)

Commits 1–7 of the plan, checked on 2026-12-16. BL-062 (commits 8–15) has not started.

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
- Refund execution without a shift (rest of check 18), refunds in expected cash, and refund requests in the backlog: they come with BL-062.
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

### Risks and limits (implementation)

- **Wide test change.** Removing the old line change touches six existing test files in commit 9. The replay and amount checks are moved, not dropped.
- **More resolver slots.** They keep orders and payments free of refund imports, but a missing installation would silently report "no refund". `tests/shift-gates.test.ts` and `tests/refund-preparation.test.ts` run on the composed backend for this reason.
- **Import cycles.** Shifts and refunds read orders and payments, while those screens open shift and refund controls. If a cycle appears, the control is passed in from the page.
- **The remainder has one definition.** Preparation, readiness and release all use `remainingOf`. A mistake in F19 would affect all three; each has a test.
- **Live preparation.** With the live flag on, cancellations and holds do not reach BH04 (see [Risks and limits](#risks-and-limits)).
- **Fixture identity.** F6 uses the signed-in account from the query cache. It shows the rule and is not a security check.
- **Order caches at logout.** Orders and room bookings are still not removed at logout, a known gap since BL-060. This plan removes only the new refund and shift entries.
- **Stacked pull requests.** The second depends on the first. Review changes to the first must be carried into `feat/refunds` before it is merged.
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
