# Payment, receipts and customer display (BL-060, BL-061)

Status: **specification and implementation plan approved by the owner on 2026-12-10; implemented on `feat/payment-receipts` (not merged). Verified as recorded under [Verification](#verification); differences from the plan are under [Deviations](#deviations). Review follow-up of PR #15 applied (2026-12-10, see [Review follow-up](#review-follow-up-pr-15)).** The owner accepted the proposed answers to Q1–Q3 and Q5–Q20, changed Q4 (polling continues while the tab is in the background), approved Q5, Q17, Q18 and Q19 together as one policy ("no money goes untraced"), and asked that Q18 be recorded as a deliberate deviation from UC-042 A09. The answers are now decisions and rules (see [Decisions](#decisions)). As in BL-055–059, the UI runs on a fixture-backed adapter with no HTTP calls. Values marked *fixture* are temporary frontend values that the backend must confirm (see [Backend gaps](#backend-gaps)). Conflicts between the source documents are listed under [Source conflicts](#source-conflicts).

## Scope

| Backlog | Use cases | Acceptance criteria (backlog) |
| --- | --- | --- |
| BL-060 · Cash payment, QR transfer and webhook reconciliation (US/UC-042, 047, 041, 046, 044, 043; forms BM24, BM25; rules QD51–QD57) | UC-041 cash payment; UC-042 QR transfer and webhook | "An error after collection keeps *Cần đối soát*; the transaction is bound to the shift that actually received it." |
| BL-061 · Customer-facing screen and receipts (US/UC-043, 044; form BM24; rules QD51, QD53) | UC-043 read-only customer display; UC-044 issue and reprint receipts | "The customer does not confirm payment; a reprint creates no new collection." |

BL-060 also lists UC-046 and UC-047 (refund request and refund execution) and asks to settle "the provider and the refund method". Refunds belong to BL-062. This spec covers only the payment-side boundary: a confirmed collection and its allocations are what a refund later points to (`YEU_CAU_HOAN.ma_phan_bo`), and nothing here changes a confirmed collection. The provider stays generic until the backend chooses one (D27, G1); the refund method is decided in BL-062 (D1).

In scope:

1. **Payment screen (BH05)** for one order: the three revenue sources (items, event surcharges, room charges), the amount already paid and the amount due. Opened from the POS cart, from a takeaway order right after confirmation, and from BH10 for a checked-out rental.
2. **Cash (UC-041).** Staff enter the cash handed over; the screen previews the change; "Xác nhận thu tiền" records one confirmed cash collection for the full amount due, bound to the current shift, and the order becomes paid.
3. **QR transfer (UC-042).** Staff request a VietQR for the amount due. The screen and the customer display show the QR and "Chờ ngân hàng xác nhận". Only the server's verified webhook result settles the order. Staff cannot confirm a transfer by hand.
4. **Reconciliation (*Cần đối soát*).** A collection recorded while the order or its sources could not be updated (4a), or a webhook with a wrong source, reference or amount (3a), leaves the collection in *Cần đối soát*. No new collection is accepted for that order. BH05Reconcile shows the collection and offers "Kiểm tra lại giao dịch".
5. **Receipt (BH06, UC-044).** For a confirmed collection: the internal receipt with the three sources, amount received, change, method and shift. Channels: on-screen view, print and email. The first issue creates the receipt; every later issue reuses it (reprint) and never creates a collection.
6. **Customer display (BH05Customer, UC-043).** A read-only full-screen page for a second monitor at the counter: order lines, sources, total, and either "Thanh toán tại quầy" (cash) or the QR with amount and transfer content. It has no actions.
7. **Integration.** POS "Thanh toán" becomes active; BH10 "Thanh toán" on a checked-out unpaid rental opens BH05 for its order; the order detail dialog gets "Thanh toán" and "Xem biên lai"; after payment BH10 shows the paid state, and "Xác nhận phòng sẵn sàng" still depends only on the server's blockers (BL-057 R16).

Out of scope:

- Refund requests, approval and execution, adjustments and item cancellation (BL-062; BH07 "Đề nghị điều chỉnh"). The button rendered disabled with "Sắp ra mắt" in this specification. *BL-062 is implemented (2026-12-19) and enables it; see [Cancellation, refunds and cashier shifts](refunds-and-shifts.md).*
- Ending table use after payment ("Khách đã rời · Kết thúc bàn", UC-011, BL-045). Payment never releases a table or a room (UC-041 A15, UC-042 A16; BL-045 "Không tự giải phóng bàn vì đã thu"). The button renders disabled with "Sắp ra mắt".
- Opening and closing shifts, shift totals and handover (BL-063, BH01, BH11, BH12). BL-060 only reads the current shift. A "Mở ca" link, where shown, was disabled with "Sắp ra mắt". *BL-063 enabled it; see [Cancellation, refunds and cashier shifts](refunds-and-shifts.md).*
- Revenue reports (BL-064, done) and the receipt view from the audit log (AD09Receipt).
- Free-form fees such as "Phục vụ bánh ngoài" / "Phụ thu phát sinh" (BH05Fee, BH05QRFee, BH06Fee, BH06QRFee, hidden BH05Customer row): no storage (BL-058 finding "Manual fee").
- Discounts ("miễn/giảm", UC-044 A05 and sequence note 2): no storage and no Figma field (G11).
- Electronic tax invoices. The receipt is an internal document (UC-044 2a, ERD CL-12).
- The real backend, the real bank or payment provider, a real printer and real email delivery.

## Sources

- The backlog rows BL-060 and BL-061, and the related rows BL-045, BL-057, BL-058, BL-062 and BL-063. The backlog cites forms BM24, BM25 and rules QD51–QD57, but their texts are not part of the available material. This specification cites UC, ERD and class-diagram statements instead.
- UC-041 activity (A01–A17) and sequence diagrams (notes 1–3: no partial payment; row locks and a `requestId` against double collection).
- UC-042 activity (A01–A18) and sequence diagrams (notes 2–3: the QR request ends once the QR is shown; the webhook is an independent HTTP POST, deduplicated by row lock and unique `bankTxnId`; webhook fields `signature, bankTxnId, maThamChieuQR, maDon, soTienNhan, thoiDiem`).
- UC-044 activity (A01–A17) and sequence diagrams (notes 2–3: the receipt is always bound to a confirmed collection, splits the three sources plus "miễn/giảm", and a reprint never creates a collection).
- The payment use case diagram "Thanh toán và biên lai": NVBH → "Thanh toán tiền mặt", "Thanh toán chuyển khoản QR" (includes "Tạo QR thanh toán" → external actor "Dịch vụ thanh toán"), "Phát hành và in lại biên lai" (extensions "In" → "Máy in" and "Gửi email" → "Dịch vụ email"); "Khách hàng" → "Hiển thị màn hướng khách chỉ đọc". UC-043 has no sequence or activity diagram; its behavior comes from this diagram, the UC-042 reference ("đồng bộ hiển thị mã VietQR khớp đơn và trạng thái Chờ xác nhận chỉ đọc cho khách"), the backlog ("Đồng bộ đơn chỉ đọc, QR theo phương thức") and Figma.
- ERD v4: tables `GIAO_DICH`, `PHAN_BO_THU`, `BIEN_LAI`, `DON_HANG`, `CHI_TIET_DON`, `KHOAN_PHU_THU`, `LUOT_THUE_PHONG`, `CA_QUAY`, `YEU_CAU_HOAN`, `NHAT_KY`, `CAU_HINH_HE_THONG`; conventions page ("Đơn gốc", "Ánh xạ kế thừa"); design notes 1, 2, 5 and 7; change log CL-04, CL-12, CL-15, CL-22, CL-23, CL-25 and CL-30; audit actions `PAYMENT_CONFIRMED`, `PAYMENT_MISMATCH`, `RECEIPT_ISSUED`, `RECEIPT_REPRINTED`.
- Class diagram v3: abstract `GiaoDich` (`xacNhan()`, `phatHanhBienLai(kenh): BienLai`), `ThanhToanTienMat` (`tienKhachDua`, `tienThoi()`), `ThanhToanChuyenKhoan` (`noiDung`, `maThamChieuNganHang`, `taoYeuCauChuyenKhoan()`, `xacNhanGiaoDich(ketQua)`), `PhanBoThu` (`soTien`, `donGoc()`), abstract `NguonThu` (`soTienCanThu()`, `daThu()`), `BienLai` (`inLai()`, `guiEmail(email)`), associations "phân bổ" (GiaoDich 1 — 1..* PhanBoThu), "phát hành (tùy chọn)" (GiaoDich 1 — 0..1 BienLai) and "thực nhận" (GiaoDich * — 1 CaQuay); external interfaces `ICongThanhToan` (`taoQR(soTien, noiDung)`, `xacMinhGiaoDich(duLieu)`), `IMayIn` (`in(taiLieu): bool`), `IDichVuEmail` (`gui(den, tieuDe, noiDung): bool`); enumerations `LoaiGiaoDich {Thu, Hoan}`, `TrangThaiGiaoDich {ChoXacNhan, ThanhCong, CanDoiSoat}`, `TrangThaiDon {Mo, DaThu, DaHuy}`.
- The Figma prototype (see [Design references](#design-references)).
- [POS ordering and preparation queue](pos-and-preparation.md) (BL-058/059): the `Order` DTO and its `amounts`, rules R7, R9, R11, R16, R20, decisions D1, D6, D21, D22, and the shared fixture state.
- [Study room check-in, extension, transfer and checkout](study-room-check-in-out.md) (BL-057): decisions D5 (interim checkout labels), D6 (checked-out layout), D7 (status texts), D8 (disabled "Thanh toán") and the readiness rule R16.

### Data model facts that shape this spec

- `GIAO_DICH`: `ma_ca` **NOT NULL** (the receiving shift), `loai` `Thu | Hoan`, `phuong_thuc` `TienMat | ChuyenKhoan`, `so_tien`, `trang_thai` `ChoXacNhan | ThanhCong | CanDoiSoat`, `tien_khach_dua` NULL, `noi_dung` NULL (transfer content containing the order code, CL-22), `ma_tham_chieu_ngan_hang` VARCHAR(50) UNIQUE NULL (`bankTxnId`), `ngay_tao`. CHECK: cash has `tien_khach_dua >= so_tien`; a transfer has `tien_khach_dua IS NULL`. Change is not stored (CL-23): change = `tien_khach_dua − so_tien`. There is no employee column (CL-04): the actor is in the audit log. There is **no cancelled state** and **no confirmation time** column.
- `GIAO_DICH` has **no order column**. A collection reaches what it pays only through `PHAN_BO_THU` rows: `so_tien` and exactly one of `ma_don` (the order's items), `ma_phu_thu` (one event surcharge) or `ma_luot_thue` (one rental's room charge). The source order of a row is `COALESCE(PHAN_BO_THU.ma_don, KHOAN_PHU_THU.ma_don, LUOT_THUE_PHONG.ma_don_tien_phong)` (note 7). "Already paid" for a source means it has a `PHAN_BO_THU` row (CL-23). The class diagram requires at least one allocation per collection ("phân bổ" 1..*). Consequence: a pending QR or a 4a collection, whose allocations do not exist yet, has no stored link to its order (G14).
- `DON_HANG.trang_thai` is `Mo | DaThu | DaHuy`. There is **no** "Cần đối soát" order state, although UC-041 A13 and UC-042 A14 move "đơn & giao dịch" to *Cần đối soát* (G4).
- An order's room charge is the sum of `LUOT_THUE_PHONG.thanh_tien` of every rental whose `ma_don_tien_phong` is the order (CL-30); after a transfer one order carries several rentals.
- `BIEN_LAI`: `ma_giao_dich` UNIQUE, `ngay_tao`. One receipt per collection, created only when issued ("phát hành (tùy chọn)"). Print count and channel were removed (CL-04) and live in the audit log as `RECEIPT_ISSUED { kenh: "In" | "Email" | "XemDienTu" }` and `RECEIPT_REPRINTED { kenh }`. There is no column or audit action for a failed print or email (UC-044 A11, A15 "Lỗi in / Lỗi gửi email — Cho phép thực hiện lại").
- `CA_QUAY`: `ma_nv`, `ngay_mo`, `ngay_dong` NULL, no state column (CL-23). A shift is open while `ngay_dong` is NULL; BL-063 allows one open shift. There is no shift code; "Ca 01" is formatted from the key (CL-15).
- Money is whole đồng (`INT UNSIGNED`), no VAT (note 5, CL-12). Display codes such as `DH001`, `GD001`, `BL001` are formatted from primary keys (CL-15).
- `CAU_HINH_HE_THONG` has six keys and none for the bank, account, holder or provider (G2).
- Audit payloads: `PAYMENT_CONFIRMED { phuong_thuc, so_tien }` (actor NV, or NULL for a webhook); `PAYMENT_MISMATCH { so_tien_nhan, ly_do }` (actor NULL). There is no action for creating a QR request, for a 4a reconciliation, for a duplicate or late webhook (UC-042 A09 "ghi nhật ký chống trùng"), for a recheck, or for cancelling a QR request (G8).

### Source conflicts

| # | Conflict | Sources | Resolution in this draft |
| --- | --- | --- | --- |
| C1 | Staff confirm a transfer by hand ("Xác nhận đã thu", "Nhân viên xác nhận sau khi đã đối chiếu tiền nhận") | Figma BH05NewOrder vs UC-042 A06 and activity note 2 | Follow UC-042: webhook only (D3, P9) |
| C2 | The order moves to *Cần đối soát*, but `DON_HANG.trang_thai` is only `Mo \| DaThu \| DaHuy` | UC-041 A13, UC-042 A14 vs ERD | The server derives `paymentState = NEEDS_RECONCILIATION` from the order's collections (D6, G4) |
| C3 | A pending QR can be abandoned in the prototype ("Hủy và quay lại"), but `GIAO_DICH.trang_thai` has no cancelled value | Figma BH05QR vs ERD, class diagram | Cancel with a fixture `CANCELLED` state (D19, P12, G5) |
| C4 | UC-042 A02 checks a "cấu hình ngân hàng", but `CAU_HINH_HE_THONG` has no bank or provider key | UC-042 vs ERD | Error `PAYMENT_PROVIDER_NOT_CONFIGURED`; fixture account label (G2) |
| C5 | Receipts include "miễn/giảm", but no table or column stores a discount, and no Figma field shows one | UC-044 A05, sequence note 2 vs ERD, Figma | Not shown (G11) |
| C6 | A pending or 4a collection has no stored link to its order: `GIAO_DICH` has no order column and allocations exist only for settled collections ("đã thu = có PHAN_BO_THU") | ERD, CL-23, CL-25 vs UC-041 A13 "khóa thu lại trên đơn này", UC-042 A04 | G14 |
| C7 | `GIAO_DICH.ma_ca` is NOT NULL, so a pending QR already has a shift, while UC-042 A12 binds the collection to the shift open when the webhook arrives; nothing says what happens when no shift is open then | ERD vs UC-042 A12, backlog BL-060 | Rebind at confirmation (P13); no open shift → reconciliation `NO_OPEN_SHIFT` (P10, D19); G6 |
| C8 | A late webhook for an order that is already paid is ignored ("không tạo thêm khoản thu mới"), although the customer's money did arrive (for example after a cash payment while a QR was pending, or after the QR was cancelled) | UC-042 A09 (3b) vs the money actually received and BL-071 "Không thu/hoàn trùng" | **Deliberate deviation from UC-042 A09, approved by the owner on 2026-12-10 (D20).** Only the same `bankTxnId` is a duplicate and is ignored. A new transfer for a settled or cancelled request, or for an order that is already paid, goes to *Cần đối soát* (`LATE_PAYMENT`). Reason: money the customer has transferred must never be dropped from the records; ignoring it would either lose it or invite a second collection outside the system, which BL-071 forbids. The refund itself belongs to BL-062. |
| C9 | UC-041 checks the cash and computes change on the server before "Xác nhận nhận tiền" (A07–A09, sequence step 3); Figma computes it live on one screen | UC-041 vs Figma BH05 | Client preview, server check at confirmation (D4) |
| C10 | The printer is a server-side external system that reports success or failure (`IMayIn.in(): bool`, UC-044 A09–A11); a web frontend can only use the browser print dialog, which reports nothing | UC-044, class diagram vs the web stack | Browser print (D14) |
| C11 | Receipts are optional after payment (UC-041 "opt", class diagram "phát hành (tùy chọn)"), but the prototype opens the receipt "BL001" right after "Xác nhận thu tiền" | UC-041, class diagram vs Figma BH05 → BH06 | Issued as a `VIEW` when BH06 opens (D8) |
| C12 | The audit enumeration has 46 values (CL-02) but page 05 of the ERD lists 50 actions, and the class diagram says 50 | ERD CL-02 vs ERD page 05, class diagram | No effect here; reported for the backend |
| C13 | The webhook sender is "Dịch vụ thanh toán" in the use case diagram (linked only to "Tạo QR") and "Hệ thống xác nhận giao dịch ngân hàng" in UC-042 | Use case diagram vs UC-042 | One external provider (G1) |
| C14 | UC-042 generates a "maThamChieuQR", which has no column; CL-22 says `noi_dung` (transfer content with the order code) is what the webhook matches | UC-042 vs ERD CL-22 | `transferContent` is the QR reference (P8) |

## Live API integration (BL-060)

Status: **Implemented on the BL-060 frontend branch. Stub checks passed. Backend and SePay smoke pending.** Frontend main inspected at `fcf7198` (after PR #32). Backend main inspected at `146d5ae` (BL-060 merge). The fixture specification remains the reference for fixture mode.

### Evidence and scope

The [Project Backlog, BL-060, A71:S71](https://docs.google.com/spreadsheets/d/10zo6VnxdG0717c1-fFU2mubHBDwoNxcpugBJCsDYapo/edit?gid=952162677#gid=952162677&range=A71:S71) was verified directly in Google Sheets by the owner. Status is **Cần tích hợp**. Post-receipt errors must retain **Cần đối soát**, transactions must be attributed to the actual receiving shift, and the related payment flows require integration and smoke testing. The December 9 export corroborates the referenced IDs. Missing primary text remains listed below.

| Source | Evidence and limits |
| --- | --- |
| UC-041 / US-041 | Activity and sequence diagrams cover cash, open shift, actual receipt, and post-receipt exceptions. Full story text is unavailable. |
| UC-042 / US-042 | Activity and sequence diagrams cover QR, payment-provider confirmation and exceptions including reconciliation. Full story text is unavailable. |
| UC-044 / US-044 | Activity and sequence diagrams cover BM24 internal receipt, print/reprint/email and reuse of the original receipt. Full story text is unavailable. |
| UC-043 / US-043 | Backlog and existing customer-display specification support a read-only guest display. Full UC/US text is unavailable. |
| UC-046 / US-046 and UC-047 / US-047 | Available text extract covers approval and holding refundable funds by source, actual refund confirmation, unresolved refunds and duplicate prevention. These are separate from applying an unresolved collection to an order. |
| BM24, BM25 and QD51–QD57 | Form and rule identifiers are corroborated by the export, diagrams and UC extract. Full authoritative forms and rule texts were unavailable. No new amount thresholds or deadlines are inferred. |

FE evidence includes [POS and preparation](pos-and-preparation.md), [BH10 N5/N14/N16 and PR #32 verification](study-room-check-in-out.md#live-api-integration-bl-057), [refunds and shifts](refunds-and-shifts.md), the payment and customer-display routes, POS panel and detail dialog, preparation page, rental dialog, and Shift Backlog link builder. Backend evidence at the named commit is `src/app.ts`, `src/config/payments-openapi.ts`, the payment routes, schemas, service, repository, settlement, webhook and reconciliation services, plus `tests/payments.routes.test.ts` and `tests/payments.integration.ts`. These checks were static.

### Fixture to live contract

All paths below are under `/api/v1`. Staff calls use the authenticated staff session and existing trusted-origin policy for writes. Order payment operations require `sales.manage`. Unauthenticated or forbidden responses stay in the same source. Parse each DTO at the feature API boundary and map codes to Vietnamese and English messages.

| Fixture behavior | Shipped API | Proposed live behavior |
| --- | --- | --- |
| BH05 summary and per-payment polling | **GET /orders/{orderId}/payment-sources[?transactionId=...]**, 200. Order ID/code, service type, `OPEN/PAID/CANCELLED`, `totalAmount`, `collectedAmount`, `refundedAmount`, `dueAmount`, `sources.items/eventSurcharges/roomRentals`, nullable `qrIntent` and `reconciliationTransactions` (ID, method, amount). Every source has its own amount, collected/refunded/due and identity. | Use BE totals and each source's due. BE computes source due as amount less collected, floored at zero, with refunds reported separately. Without an ID BE returns the newest unexpired pending intent. With an ID it looks up that order's QR intent, including expired or settled intents. A missing, foreign, cash or returned transaction yields a null QR field on a valid order. Keep order-level exceptions visible independently of the watched intent. |
| Cash entry, change preview and fixture request replay | **POST /orders/{orderId}/payments/cash** with `{requestKey, amount, cashTendered, allocations}`. Each of 1–100 allocations targets exactly one of `orderId/eventSurchargeId/roomRentalId` with positive integer VND, and sum equal to amount. BE validates membership and aggregates repeated source identifiers against source due. 201 new, 200 replay. Returns `transactionId, transaction, change, order, replayed`. Transaction includes allocations, tender, change and `receivedInShiftId`. | Collect the full BE due with one allocation for every positive source due. Send the fresh reviewed snapshot; display the returned change and shift ID. On changed balances require review. Keep the existing cash change preview. |
| Illustrative QR, fixture bank simulator | **POST /orders/{orderId}/payments/qr-intents** with `{requestKey, amount?}`. Omitted amount uses BE due. 201 new, 200 replay. Returns `transactionId, orderId, orderCode, amount, status, transferContent, qrPayload, expiresAt`. **POST /webhooks/payments** is the BE provider callback. | Request the full due by omitting amount. Block creation during a known pending intent or uncertain write. Follow the BE state and show the real payload in both displays. |
| Cần đối soát in BH05 and fixture lists | **GET /payments/reconciliation?page=&pageSize=**, 200 paginated `items/pagination`, requires `refunds.approve` or `reports.read`. Item includes `transactionId, method, amount, bankReference, transferContent, receivedInShiftId, reconciliationNote, createdAt, updatedAt`. | Show a live queue reachable from payment, including cases without an order. Sales can see order-linked status and reference through payment-sources. Reporting-only access is read-only if exposed through an authorized surface. |
| Fixture checks, cancellation and refund handling | **POST /payments/{transactionId}/reconcile** requires `refunds.approve`, takes `{reconciliationNote, allocations}` with distinct sources, validated against actual receipt and current source dues. 200 includes `SUCCEEDED`, recorded shift, allocations and `fullyPaidOrderIds`. **POST /payments/{transactionId}/record-return** has the same permission, takes `{returnReference}`, and returns `transactionId, status: RETURNED, returnReference`. | Reconcile applies funds already received. Allocate to one order across its eligible sources. Keep cases requiring multiple orders visible and unresolved in the queue for handoff by transaction ID and bank reference. Record return only after an external full bank return for an unresolved, unallocated transfer with bank reference. It requires no open shift and sends no money. Both writes use a single-submit guard and reread before any further action. Queue disappearance alone does not identify the resolution after a lost response. |

**Errors.** Common responses include 400 `INVALID_INPUT`, 401 `SESSION_REQUIRED` for missing/invalid session, 403 `FORBIDDEN` or `ORIGIN_REJECTED` on writes, and 500. Order operations use 404 `ORDER_NOT_FOUND`. Insufficient tender is 400 `CASH_INSUFFICIENT`. Cash and QR use 409 `SHIFT_NOT_OPEN`, `ORDER_CANCELLED`, `ORDER_ALREADY_PAID`, `PAYMENT_RECONCILIATION_REQUIRED`, `PAYMENT_EXCEEDS_DUE`, and `PAYMENT_REQUEST_CONFLICT`. QR configuration failure is 503 `PAYMENT_QR_UNAVAILABLE`. Reconciliation writes use 404 `PAYMENT_TRANSACTION_NOT_FOUND` and 409 `PAYMENT_NOT_RECONCILABLE`; applying funds can also return shift, order status and due conflicts. Validation and definitive refusal remain visible without changing payment state locally.

**Unclear writes.** Use a unique trimmed `requestKey` (1–128 characters) per logical cash or QR write. Keep the same validated body and key for explicit recovery within the staff session across reload. Clear recovery data on resolution or session change. After a timeout, ambiguous failure or unreadable response, block a new collection and reread payment-sources. That read shows dues and cases but cannot identify a cash commit by key. Explicit recovery uses the identical key and body after readback. No automatic mutation retry or fresh key.

- **Cash committed in A, response lost.** `loadCashReplay` runs before the open-shift lock. The identical request returns the original transaction, change and `receivedInShiftId=A` with current order sources, even after A closes or B opens.
- **Cash received in A, write rolled back or never reached BE.** With no replay row, the same request can create a collection in open shift B if the order still qualifies, or return `SHIFT_NOT_OPEN` without an open shift. FE allows staff to explicitly resend the original key and body only after a fresh current-shift read verifies that original shift A is still open. If A is closed, has changed or cannot be verified, keep the recovery warning and block the resend. Cash POST carries no expected shift or revision, so a shift change between the read and the write can still attribute a previously uncommitted request to a new shift.
- **Cross-shift cash handoff (Q3).** The cashier in A verifies physical receipt before collecting again and explains a positive drawer difference when closing A. Backend requires an explanation for any nonzero difference. A's `countedCash` becomes the carried basis for B's `openingBalance` (plus any opening adjustment). Unpaid `OPEN` orders appear in `handover.orders`. Existing `RECONCILIATION_REQUIRED` cases remain visible in the reconciliation queue and in the applicable `reconciliationTransactions` handover data. Cash that never committed has no transaction or reconciliation case. The current API cannot create or backdate that record. Show staff a blocking warning to verify receipt and follow the drawer discrepancy and order handoff procedure before taking more money.
- **Other uncertain writes.** Recover QR by targeted read or identical replay. After an ambiguous reconciliation or return, reread queue and affected orders. Queue disappearance alone does not identify the outcome.

### BH05 and customer display

```mermaid
flowchart TD
  A[BH05 reads live payment sources] --> B{BE has pending intent}
  B -->|Yes| D[Resume by transactionId]
  B -->|No| C[Staff requests VietQR]
  C --> D
  D --> E[Render exact qrPayload in BH05 and guest display]
  D --> F[Read payment sources with transactionId]
  F -->|Pending| D
  F -->|Succeeded| G[Show collection result and refresh order and rental]
  F -->|Expired| H[Remove QR and reread before offering new intent]
  F -->|Requires reconciliation| I[Remove QR and show staff handoff]
  F -->|Network or ambiguous| J[Show stale or checking and retry read]
  J --> F
```

Open or reload with a validated live order and saved watched ID where available. Adopt the latest pending intent from the order read when there is no watched ID. Retain the watched ID across a pending-to-terminal transition so that a plain order refresh cannot hide the result. Keep polling the targeted read while pending, refetch on focus/reconnect and allow manual read-only refresh. Locally stop showing a scannable QR at `expiresAt` or when trusted status is lost beyond the display freshness window. Use the next BE read for the outcome, including any late receipt requiring reconciliation. Treat null on a targeted read as unavailable and refresh the order and exceptions. A local countdown cannot settle or cancel a transaction. A successful collection with remaining due shows the balance and never implies the order has been paid in full. BE handles SePay and decides confirmation, exceptions and shift attribution. The QR status DTO has no receiving-shift field.

**Concurrent use.** `createQrIntentInTransaction` and `collectCashInTransaction` lock the order and check payable sources. Pending QR reserves no allocation and does not block either write. Distinct keys can create multiple pending intents even though their writes serialize. Identical keys replay one intent. Cash can settle while QR remains pending. A later transfer for that settled order can enter reconciliation without another allocation to the paid order. If the webhook settles first, a new full-due cash write is refused. FE withholds cash and new QR controls while it knows an intent is pending and requires BE expiry readback before creating another. Local guards and rereads cannot enforce this atomically across devices. The approved counter procedure is one collecting terminal per order. If two real transfers reach BE from distinct QR intents, BE handles each receipt by its own reference. Verify a later transfer enters Cần đối soát after the first fully settles the order.

Both screens encode the exact `qrPayload` string. Show BE `amount`, `transferContent` and `expiresAt`. Use the existing authenticated, read-only `/customer-display` route and tab-scoped snapshot publisher. Publish a fresh, minimal snapshot for the active order and clear stale QR on expiry, terminal status, source/order change, lost publisher or logout. Show confirmation only after BE confirms; show a neutral ask-staff state for exceptions. Keep bank references, internal notes, shift data and mutating controls in staff UI. Apply the existing [foundations](foundations.md) tokens, text labels alongside semantic status color, an opaque high-contrast QR with quiet zone, and accessible status announcements. The current two panels consume a fixture image data URL. The manifest and lockfile have no QR encoder dependency. One stable local QR encoder shared by both panels is approved. Select the package and version during Plan after compatibility and patch review. Decode both rendered codes and compare exactly with the BE payload.

### Entry points and flags

P = `NEXT_PUBLIC_LIVE_PREPARATION`, O = effective live orders (raw `NEXT_PUBLIC_LIVE_ORDERS && P`), R = `NEXT_PUBLIC_LIVE_ROOMS`. With P off the raw orders flag makes no difference. Couple live payment availability to the originating live surface, with explicit source in generated links and source/session-scoped reads. In the following table F means fixture and L means live. An arrow indicates current to proposed behavior.

| P/O/R | POS and order detail | BH04 preparation | BH10 checkout and detail | Shift Backlog |
| --- | --- | --- | --- | --- |
| 0/0/0 | F payment and receipt | F detail can open BH05 | F pay, checkout pay-now and receipt | F order/payment and rental links |
| 0/0/1 | F; rental cross-link gated | F detail can open BH05 | Pay/pay-now/receipt hidden → L pay/pay-now | F order/payment; rental plain text |
| 1/0/0 | F payment and receipt | L queue, fixture payment dialog absent | F pay/pay-now and receipt | F order/payment; paid order link needs source check |
| 1/0/1 | F; rental cross-link gated | L queue, fixture payment dialog absent | Hidden → L pay/pay-now | F order/payment; rental plain text; paid order link needs source check |
| 1/1/0 | L POS, fixture payment actions unavailable → L pay; fixture table detail route redirects | L queue, no current payment entry | F payment and receipt; incompatible POS links gated | F order/payment; rental stays F; paid order link needs source check |
| 1/1/1 | L POS → L pay; live receipt unavailable | L queue, no current payment entry | Hidden → L pay/pay-now | F order/payment; rental plain text; paid order link needs source check |

| Entry inspected | Proposed routing, source guard and post-payment refresh |
| --- | --- |
| POS order panel and order detail | Preserve draft confirmation and board filters. Live entry reads BE order/payment sources. Back and completion share a source-compatible POS/table context or neutral filtered sales. Refresh order detail, active order/table board and preparation queue/detail where live. |
| BH04 preparation | Keep fixture order detail/payment with P off. Live BH04 currently has no payment entry. Keep it absent unless approved, and refresh its data after live settlement. A fixture paid backlog order must never select a live preparation ID. |
| BH10 | N5 hides actions because BH05 was fixture-only and BE rental DTO lacks PAY. Offer pay/pay-now after successful checkout when the linked live order has BE-confirmed due. Use checkout/readback data for the originating rental, carry validated rental context even with O off, then return to BH10 after collection. Refresh rental detail, booking/rental lists, room schedule and payment/order caches. N14 ends only when BE stops reporting ORDER_UNPAID. Confirm readiness separately via POST /room-rentals/{id}/ready using existing guards and remaining blockers. |
| Shift Backlog | Existing screen is fixture. Unpaid ORDER and linked PAYMENT can open fixture BH05 even with live orders. Preserve PR #32/N16 for Back and completion: fixture study-room payment with O on returns to filtered neutral sales, with O off/R on to fixture POS, and with both off may return to fixture BH10. RENTAL remains plain text when R is on. Live handoff is available via order exceptions and the proposed reconciliation queue. |
| Direct BH05 link | Existing `?order=&from=&receipt=&paymentId=` reads fixture. Support explicitly sourced live links including tracked QR ID. Treat legacy unmarked links as fixture only when unambiguous, otherwise offer a safe sales exit/entry choice. Never infer data source from a matching integer, a failure or an untrusted return destination. A wrong-source ID shows unavailable without fallback. A live receipt deep link shows the payment result or availability notice. |
| Customer display | Follow the staff publisher's selected source regardless of P/O/R. Fixture shows fixture QR; live shows BE QR. A direct display without a fresh authorized publisher snapshot is idle. The display never picks an order using an ID alone. |

Use feature-level TanStack Query with source, staff scope, order and optional transaction identity in the cache key. Refresh payment sources and exceptions after confirmed cash, observed webhook outcome or manual resolution. Invalidate affected order/rental/preparation reads and any live shift reads; keep fixture caches isolated. Validate trusted origin context before returning, with neutral sales as fallback. Never use fixture shift status to gate live collection.

### Deviations

| Fixture or business expectation | Backend difference and evidence |
| --- | --- |
| Summary and generic payment detail | Order-scoped payment-sources and targeted QR only; no cash lookup by ID or request key. `payments.routes.ts`, `payments.repository.ts`. |
| Cash received and fixture request ID | `cashTendered`, `requestKey`, explicit allocations, returned `change` and `receivedInShiftId`; cash POST returns base order sources without activity fields. `payments.schema.ts`, route replay tests. |
| Fixture `CONFIRMED/NEEDS_RECONCILIATION/CANCELLED`, QR image/account label | `SUCCEEDED/RECONCILIATION_REQUIRED`, read-time `EXPIRED`, raw `qrPayload`, no separate account label. No live cancel endpoint. GET is a status check; reconcile and record-return change the ledger. Routes, schemas and service. |
| Fixture errors and simulated failed collection | Use BE `INVALID_INPUT` for malformed requests, `PAYMENT_EXCEEDS_DUE` for amounts above current due, `PAYMENT_QR_UNAVAILABLE` for QR configuration and `PAYMENT_RECONCILIATION_REQUIRED` for unresolved collections. There is no one-to-one equivalent for the fixture pending/cancel/recheck errors. Cash creates a successful transaction atomically; the public cash API offers no operation to create a cash reconciliation case after physical receipt with no committed write. Reconciliation can list existing cash cases. Cash and reconciliation services. |
| Full payment/no second pending QR in fixture | BE accepts a smaller explicit amount and can create another intent under another key. FE collects the full due and blocks conflicting actions while a pending intent is known. The counter procedure uses one collecting terminal per order. Intent service and repository. |
| BH10 PAY in fixture | BE rental presenter has no PAY action. Use server due and post-checkout context as proposed, with backend authorization and settlement blockers. Rental presenter, rental routes, N5/N14. |
| Actual receipt shift versus bank reconciliation | For an unresolved bank case, BE can hold null or A. Successful reconciliation records B, the current open shift at confirmation, even when A was present. Trace the handler and time through `PAYMENT_CONFIRMED` audit. |
| Fixture can preserve cash exceptions directly | Live cash without a committed write has no ledger case. Cash retry is guarded by a fresh read proving A is open. Over-shift cases use verification, closing discrepancy and OPEN-order handoff. Cash POST cannot assert A atomically. |

### Adjacent backlog and approval questions

- **BL-061.** BL-060 ships live results and live QR on both displays. No mounted live receipt issuance, lookup, print history or email contract was found. Payment DTOs support a collection result but lack a persisted receipt identity. Live receipt, print/reprint and email buttons remain unavailable.
- **BL-062.** Reconciliation of an unresolved collection and recording a completed bank return are supported above. Collection-refund reporting routes provide reads, not operational refund request, approval, execution or cancellation. Hide fixture refund/cancel actions for live transactions. The ordinary paid-order refund flow waits for BL-062.
- **BL-063.** Current shift, handover preview, list/detail, open, current cash movements and close are mounted under `/shifts`. Live payment needs a BE open shift. A read-only current shift indicator can use `GET /shifts/current` under its BE permission, or show BE shift refusal. Opening/closing and a live Shift Backlog belong to BL-063. Smoke uses an authorized test environment with a pre-opened BE shift. Fixture shifts never satisfy the BE gate.

### Approved decisions and open questions

| Decision | Owner approval |
| --- | --- |
| Q1 | Shared stable local QR encoder. Package and version selection belongs to Plan. Decode both screens and compare with the exact BE payload. |
| Q2 | Full due, resume pending QR, wait for BE expiry and omit live Cancel QR. One collecting terminal per order. BE handles distinct transfers, including receipts after the order is fully paid. |
| Q5 | Source-aware routes, BH10 payment for BE-confirmed due, return to the originating rental, PR #32 fixture returns and current live BH04 scope. |
| Q6 | Live results, real QR on both screens and approved reconciliation scope. BL-061 owns receipts, BL-062 ordinary refunds and BL-063 shift management. Smoke with an authorized pre-opened BE shift. |
| Q7 | Use the owner-verified backlog row and retain supporting evidence gaps. |

**Q3 approved.** Read `GET /api/v1/shifts/current` using `sales.manage` and match the fresh `shift.id` to the original attempt. The response is 200 with `shift` and preview data when open, or 409 `SHIFT_NOT_OPEN`. Session, permission, transport and decoding failures cannot verify A. Check again before explicit replay. After a shift change or unverifiable shift, follow the verification and handoff procedure above. The race between shift read and cash write is a contract limitation.

**Q4 approved.** A null `receivedInShiftId` remains null while the bank case waits. On successful reconciliation in B, BE writes B even if the case held A. Label B as the shift recorded at reconciliation confirmation. `resolveReconciliationShiftId` preserves a non-null existing shift for cash only. Bank and null-shift cash require an open shift. Trace the processing employee and time using `employeeId` and `createdAt` of the backend `PAYMENT_CONFIRMED` audit record for the transaction. Use the existing audit surface under `audit.read`. The queue and payment responses do not supply that audit trail to cashiers. Allocate to one order across eligible sources. Leave cross-order cases visible and unresolved for handoff by transaction ID and bank reference. `record-return` records only a completed external bank return.

### Acceptance and smoke matrix

Acceptance requires cash and VietQR through every enabled live payment entry, byte-identical QR in both displays, backend-authoritative results, durable visibility of backend reconciliation cases, no duplicate collection on recovery, receiving-shift attribution for normal collections, the approved shift-at-confirmation rule for bank reconciliation, the Q3 recovery guard and the approved cash handoff, and successful BH10 checkout–payment–ready with all other ready blockers satisfied. Verify bilingual status/error labels, safe back/complete routes, and absence of fixture simulator and fixture writes on live surfaces. Backend-column cases require an authorized isolated test environment. Stub verification covers UI and request contracts only.

| Scenario | Stub or fixture check | Backend or provider check |
| --- | --- | --- |
| Cash by sources, tender/change, shift closed, stale due | Request and DTO, returned change, refusal behavior, refresh | Integer ledger allocations by source, shift actually credited, stale/concurrent rejection |
| Real QR on BH05 and guest display | Decode rendered QR on both screens and compare byte-for-byte with supplied payload. Verify amount, content, expiry and no simulator | Decode a real BE intent and verify bank app shows agreed amount/content in controlled environment |
| Confirmation and duplicates | Pending → succeeded, one result, balance and dependent refresh | Authorized test callback/SePay confirmation, repeated delivery and one collection; compare creation shift A to receiving shift B |
| Reopen and expire | Reload staff/display, resume exact ID; network outage, null and expiry remove QR safely | Default/targeted lookups, wrong-order transaction, late or mismatched receipt enters reconciliation |
| Error after receipt and cash handoff | Cases survive reload. Unknown cash outcome blocks new collection and directs staff to verify | For never-committed cash, verify discrepancy explanation at A close, counted cash carried into B and the OPEN order in handover. Verify existing reconciliation cases remain visible and no synthetic transaction appears for missing cash. |
| Unknown cash or QR write | Reread; permit explicit same-body/key cash recovery only when fresh read proves A remains open. Verify no POST on B, closed A, or read failure | Drop a response after commit in A and recover in A once. After change to B, verify FE stops. Separately prove direct BE replay preserves A and that an uncommitted request can be posted into B under the current contract. |
| Bank reconciliation shift | A-tagged and null-shift cases remain visible. Result uses B as the shift recorded at confirmation | Resolve A-tagged and null-shift bank cases in open B. Verify B and the audit employee/time, and verify null stays null before resolution. |
| Two QR receipts | Known pending QR blocks local new QR and cash controls | Create distinct QR intents for the same order in controlled test data. Send two real test receipts with distinct references, confirm first settlement and verify the later receipt stays in Cần đối soát. |
| BH10 and readiness | Checkout, BH05, result, return to the same live BH10, including R on with O off. Verify safe Back and remaining blockers | Checkout charged rental, pay, return to the originating rental, verify ORDER_UNPAID clears and explicitly confirm room ready when other blockers clear |
| Mixed flags, direct links, backlog, permissions | All matrix rows including numeric ID collision, fixture QR/simulator, neutral PR #32 returns and live buttons | Staff permission/origin checks and live query isolation; read actual shift handoff data |

### CodeRabbit scope

One BL-060 PR, estimated **52–77 changed files** across the entire diff against the PR base. Count unique added, modified, deleted and renamed paths conservatively, including tests, docs and package files. Keep at least **23 files** available for review at the upper estimate. This range assumes the existing read contracts, one-order allocation UI and queue handoff. Budget includes the verified-current-shift recovery guard and the approved one-order reconciliation flow.

| Group | Files |
| --- | ---: |
| Payment API, schemas, hooks and session/query handling | 9–13 |
| BH05, QR, customer display and styles | 9–13 |
| POS/order detail, BH10, preparation and navigation guards | 8–12 |
| Reconciliation and handoff UI | 7–10 |
| Shared configuration and translations | 5–8 |
| Contract, behavior and smoke tests | 11–16 |
| Documentation, manifest and lockfile | 3–5 |

Range risks are cross-order reconciliation, durable cash exception recording, live shift navigation and receipt/refund expansion. Reuse current panels and leave full receipt, refund and shift management with their owners. If the base diff approaches 100, propose a scope decision before expanding. A separate adjacent-backlog PR can deliver full operations, while BL-060 remains incomplete until all agreed live payment surfaces, including the customer display, use real QR and mandatory post-receipt and room flows pass.

### Implementation plan (BL-060)

Status: **Approved by the owner.** Base is FE main `fcf7198`. Read-only backend reference is main `146d5ae`. Baseline on December 23 with Node 26.13.1 and npm 11.20.0: `npm test` ran the configured `node --test tests/*.test.ts` suite, **667 passed, 0 failed, 0 skipped**. Backend and browser smoke were not run at Plan time.

#### Feature layout, steps and commits

Paths below are relative to `src/features/` unless qualified. File groups identify the planned touch points. New files have explicit names. Keep the fixture adapter and its existing contracts intact. After approval, write regression tests first within each implementation step. Run existing lint, typecheck and test scripts for each commit, then build for default flags and the live deployment combination before browser verification. Review the installed Next.js App Router guides before changing route composition.

| Step and proposed commit | Files and dependencies | Verification for the step |
| --- | --- | --- |
| 1. `feat(payments): read live payment sources and cashier shift (BL-060)` | Add `payments/api/payments-live.api.ts`, `payments/schemas/payment-live.schema.ts`, `payments/api/payments-live.queries.ts` and `payments/hooks/use-live-payment.ts`. Reuse the shared staff transport and extract the existing live shift read from `orders/api/orders.api.ts` and `orders/schemas/order-live.schema.ts` into a reusable shifts feature read if required. Export via `shifts/index.ts`. Add `tests/payment-live-api.test.ts` and `tests/payment-live-queries.test.ts`. | Strict payment DTOs, targeted/null QR, no-shift read, independent rooms-only live shift read, staff session and cache isolation, cancellation signal and typed errors. |
| 2. `feat(payments): collect live cash with shift-checked recovery (BL-060)` | Depends on 1. Extend live API/query/hook and add `payments/payment-recovery.ts` and `payments/components/live-payment-page.tsx`. Compose through existing `payment-page.tsx`, `cash-payment-form.tsx`, `payment-sources.tsx`, `payment-result-dialog.tsx`, `payment-error.ts` and payments vi/en resources. Add `tests/payment-recovery.test.ts`; extend live API and i18n tests. | Cash allocations and change, double-click, commit response lost, same-key replay in A, no write when A is closed, changed or unverifiable, blocked next collection and handoff text. |
| 3. `feat(payments): render live VietQR in both displays (BL-060)` | Depends on 1–2. Add the pinned package in `package.json` and `package-lock.json`, and shared feature component `payments/components/live-qr.tsx`. Extend `qr-payment-panel.tsx`, `live-payment-page.tsx`, `customer-display.ts`, its schema, publisher/subscriber hooks, `customer-display-page.tsx` and `payments.module.css`. Update payment and customer display tests. | Decode both rendered payloads, pending reload, watched ID and expiry, terminal and late cases, disconnection, snapshot cleanup, session change and fixture simulator. |
| 4. `feat(payments): resolve live collection cases (BL-060)` | Depends on 1–2. Add `payments/components/live-reconciliation-queue.tsx` and `live-reconciliation-dialog.tsx`. Extend live API/schemas/queries, vi/en and payment styles. Reuse the existing audit-log surface for authorized audit lookup. Add `tests/payment-live-reconciliation.test.ts`. | Permissions and paging, one order with multiple valid sources, current-shift confirmation, concurrent refusal, readback after ambiguous write, visible cross-order handoff and external-return reference. |
| 5. `feat(payments): connect live POS and room checkout entries (BL-060)` | Depends on 1–4. Update `payments/payment-view.ts`, `payments/index.ts`, `src/app/portal/sales/payment/page.tsx` as needed, `orders/pos-view.ts`, `orders/components/pos/pos-page.tsx`, `order-panel.tsx`, `order-detail-dialog.tsx`, `room-bookings/rental-view.ts`, `room-bookings/components/staff/room-rental-dialog.tsx`, checkout result UI and `shifts/shift-view.ts` only where the source guard requires it. Extend existing payment, rental, shift and navigation tests. | All flag rows, ID collisions, legacy links, draft guards and PR #32 fixture returns. Checkout, payment result, return to same rental and fresh readiness check. No new live BH04 pay action. |
| 6. `test(payments): verify live checkout and customer display (BL-060)` | Depends on 1–5. Add `tests/e2e/bl-060.e2e.mjs` and use existing stub/session patterns. Add only focused helpers required for decoding and stable assertions. | Run the numbered browser checks below. Record actual output, blocked checks and backend smoke evidence when authorized. |
| 7. `docs(payments): record integration verification (BL-060)` | Depends on 6. This document plus targeted cross-links/status updates in `docs/pos-and-preparation.md` and `docs/study-room-check-in-out.md` as applicable. | Check scope, deviations, exact PR file count and suite totals. |

The revised estimate remains **52–77 unique changed paths**. Existing API coverage avoids a new cash-case write, shift-management integration and separate audit UI. The shift read, replay guard, one-order form and handoff checks fit the original allocation. Allow at least 23 review paths at the upper estimate.

| Unique group across all commits | Estimated paths |
| --- | ---: |
| Payment data, shift read, query and recovery logic | 9–13 |
| BH05 and customer display | 9–13 |
| POS/BH10, routes and navigation | 8–12 |
| Reconciliation and handoff UI | 7–10 |
| Shared wiring and translations | 5–8 |
| Unit, contract and browser tests | 11–16 |
| Docs, manifest and lockfile | 3–5 |

Count against the actual PR merge base using `git diff --name-status --no-renames <base>...HEAD` after commits, including added, modified and deleted paths. Before committing also account for staged, unstaged and new paths. Count a rename as removal plus addition for a conservative budget. Never exceed 100. If the forecast grows past 77, remove incidental refactors and consolidate into existing components/tests first. Escalate substantive expansion before spending the review reserve. Keep receipt, refunds and shift management in their own backlog items. All enabled live payment surfaces, including the guest display, must use real QR for BL-060 completion.

#### Data and state

All backend paths below are relative to `/api/v1`. Use existing session and trusted-origin transport, typed error handling, Zod parsing, and abortable reads. Keep live and fixture query namespaces separate. Use the existing staff `sessionGeneration` and permission checks. Cancel and remove private live payment caches, local recovery records and published display state on logout or session change. Async callbacks must check session generation and order context before publishing results. Never fall back to fixture on a live transport or authorization failure.

| Contract | Query or mutation handling |
| --- | --- |
| `GET /orders/:orderId/payment-sources` and optional `transactionId` | `['live-payments', generation, 'sources', orderId, transactionId ?? null]`. Reread both order and watched intent after an ambiguous write or settlement. Preserve the watched ID while the default pending read changes. |
| `GET /shifts/current` | `['live-payments', generation, 'current-shift']`. Direct fresh read at cash submit and before explicit cash recovery, independent of O and R. Use `sales.manage`, treat 409 `SHIFT_NOT_OPEN` as closed, and block on failed verification. Avoid cached or shared fixture shift state for this decision. |
| `POST /orders/:orderId/payments/cash` and `POST /orders/:orderId/payments/qr-intents` | Synchronous single-flight guard. Keep exact body and key in session-scoped recovery state with original cash shift ID. Reread before offering intentional recovery. No automatic retries or optimistic settlement. Explicit cash replay requires fresh A. On mismatch or failure, show verification and handoff instructions and suppress new collection from the attempt. QR replay uses the identical body/key and the targeted intent read once identified. |
| `GET /payments/reconciliation` | `['live-payments', generation, 'reconciliation', page, pageSize]`. Respect BE list/read permissions and returned pagination. Reset or recover page as applicable. Use a verified live-order context for one-order allocation and current dues. Keep cross-order cases in the queue. |
| `POST /payments/:transactionId/reconcile` and `POST /payments/:transactionId/record-return` | Restrict writes to `refunds.approve` and revalidate with BE. Guard submit, reread after unclear outcomes and keep output distinct from a new collection. Show B as the shift recorded at confirmation. Use the existing `/audit-logs` surface for transaction trace when the actor has `audit.read`. |
| Existing live order and rental reads, `POST /room-rentals/:id/ready` | Reuse existing order and rental entry contexts and ready mutation. Restore BH10 pay/pay-now only from the verified checkout or rental read plus positive BE due. Keep a validated rental ID in the live return context, even with R on and O off. Fresh rental and blockers govern the separate ready action. |

After cash success or observed webhook terminal transition, invalidate live payment sources for the order, the reconciliation prefix and current shift. Refresh existing `orderKeys` detail/open/contexts, `preparationKeys` and `roomRentalKeys` plus schedule/booking queries where the source matches. Refresh any active live shift/preview and authorized audit reads after resolution if applicable. After reconcile use submitted order context and returned `fullyPaidOrderIds` for refresh. After record-return refresh the queue and any known affected sources. Fixture backlog and simulated payment state remain independent. Explicitly sourced links and allowlisted return contexts follow the flags table. A source mismatch or unverified rental/order relationship falls back to neutral filtered sales. Keep BH10 readiness blocked until the fresh live rental removes `ORDER_UNPAID`, then still enforce other ready blockers.

#### QR dependency and lifecycle

Pin **`qrcode.react@4.2.0`**. npm lists it as stable/latest with TypeScript declarations and zero package dependencies. Its release adds React 19 peer support, matching FE React 19.3.1. It has a bundled encoder and supports the existing bundler resolution. The published vulnerability listing showed no direct advisory for 4.2.0 at Plan time. Recheck the registry, advisory and lockfile audit when installing after approval. Use `QRCodeSVG` with the exact BE string, a four-module quiet zone, light opaque background and dark foreground. Do not add an image overlay, remote QR service or payload rewriting. [npm package](https://www.npmjs.com/package/qrcode.react), [release](https://github.com/zpao/qrcode.react/releases/tag/v4.2.0), [advisory listing](https://security.snyk.io/package/npm/qrcode.react%404.2.0).

While pending, poll the targeted query every 3 seconds, including while BH05 is backgrounded for the display. Refetch on focus/reconnect; failed reads show degraded status and continue with bounded backoff up to 15 seconds. Cache the watched transaction ID per live order and session across reload and revalidate with BE before drawing. Without an ID adopt BE's current pending intent. Local `expiresAt` removes the visible QR immediately. Keep checking until BE confirms expiry or another terminal result. Only then enable a new QR if applicable and fresh dues permit. A targeted null triggers an order and case reread and an unavailable state until resolved. After expiry keep order/exception refresh on focus and explicit refresh so a late receipt can appear. A stale or offline order cannot submit a conflicting new payment.

Use the existing tab-scoped display channel. Publish intent ID, amount, content, expiry, exact payload and freshness only for the current verified pending view. A 12-second freshness lease from the last successful BE read limits stale QR after a disconnected or suspended publisher. Revoke the QR on expiry, terminal state, order/source change, logout, or publisher teardown. The display also enforces the lease and expiry independently and stays idle until a fresh authorized snapshot arrives. Never show old QR during a session switch or after reload before readback.

#### Verification checklist

Contract and stub checks use existing scripts and headless Edge at 1280×800. Save browser evidence during Code. No backend startup, writes or provider action occur during Plan.

1. Steps 1–2. Run unit contract tests for allowed and refused routes, parsing, idempotency and permissions. Stub a dropped cash response in A, reread and retry only in A. Change to B, close A and fail the read in separate cases. Assert no resend and verify the staff warning.
2. Step 3. Decode both displayed SVGs using an independent scanner or an external test decoder. Compare the full text byte-for-byte with the stub BE payload. Reload pending BH05, reopen the display, expire and disconnect. Verify the old QR disappears and new creation waits for BE state.
3. Step 4. Stub pending bank cases tagged A and null, allocation to multiple sources of one order, resolution in B, conflict/refetch, external-return acknowledgement and visible cross-order handoff. Verify audit access stays permission-gated.
4. Step 5. Exercise flag combinations with POS, preparation, Shift Backlog, direct payment and display links. Check fixture simulator, no cross-source lookup on colliding integer IDs, preserved drafts and PR #32 returns. Verify live BH10 checkout, payment, result, return to originating rental, refreshed blockers and separate ready confirmation.
5. Steps 6–7. Check vi/en, theme modes and no stale private state after logout. Run the configured lint, typecheck, test and build scripts. Check the unique diff before reporting readiness.

Authorized backend or provider smoke, to be scheduled during Code:

1. Use an authorized test environment with a BE shift already open. Collect cash against multiple sources and verify ledger, change, actual shift and no duplicate after a lost response and same-body recovery in A. Repeat with A closed/B open and verify FE stops.
2. Demonstrate never-committed cash through the agreed operator procedure. Verify a positive drawer difference requires explanation, A's counted amount carries to B, the unpaid OPEN order remains in handover, and existing reconciliation rows remain visible. Observe the contract limit for a never-committed cash receipt.
3. Scan a real BE QR on both screens and compare decoded payload. Verify test webhook confirmation, same-reference deduplication and reload/expiry. Use controlled test data to create two intents/receipts with distinct references. First settles the order and the later receipt stays in Cần đối soát without applying a second allocation to the paid order.
4. Verify null bank receipt shift stays null while waiting. Resolve an A-tagged case and a null case in B, check B and audit `employeeId`/`createdAt`. For an externally completed test bank return, verify the recorded return reference. Exercise the queue permissions and handoff.
5. Checkout a charged test rental, pay from BH10, return to that rental, verify `ORDER_UNPAID` clears, then confirm ready once other blockers clear. Include a fixture regression and the rooms-live/orders-fixture combination.

Risks for acceptance are the non-atomic cash shift precheck, lack of a ledger record for never-committed cash, external coordination for authorized shift-close and SePay smoke, and the terminal procedure required because BE can accept overlapping intents. Report actual smoke evidence and any unchecked scenario before declaring BL-060 complete.

### Verification (BL-060)

Frontend work uses base `fcf7198`. Backend source and tests were read at `146d5ae`. The backend working tree remained clean. Plan baseline was 667 passing tests. Implementation checks passed `npm run lint`, `npm run typecheck`, `npm test` (676 passing, zero failed), and production builds with default flags and with rooms, orders and preparation live. The lockfile adds only the approved `qrcode.react@4.2.0` package. The installation audit listed seven moderate and one critical finding in existing development-tool dependencies, with none listed for `qrcode.react`.

| Verification surface | Result |
| --- | --- |
| Default build, Edge, `tests/e2e/bl-057-review.e2e.mjs` | Passed the existing five fixture regression checks for walk-in, assisted booking, room readiness and POS draft navigation. |
| Live build, Edge, `tests/e2e/bl-060.e2e.mjs` | For stub responses, decoded the QR pixels independently with jsQR/pngjs in both windows, including after reload. Compared all decoded bytes with the stub BE payload. Checked expiry, confirmation and late reconciliation display. |
| Cash, stub | Checked same-key/body replay in original A, no replay after a changed, closed or unverifiable shift, and display of the BE result in B with a verification warning when B wins the race. No additional cash request followed the mismatch. |
| Reconciliation, stub | Checked existing A and null shift cases both showing B after approval and checked one-order allocation behavior. |
| BH10, stub | Checked live checkout, pay-now, result, return to the original rental and the explicit ready write. Verified a fixture link still exposes Bank simulation while the live entry does not. |
| Backend/SePay | Not run. Requires an authorized isolated backend and provider test environment with a pre-opened shift. No test transfer, backend write or test shift action was performed. |

Backend smoke still needs ledger assertions for two distinct receipts for one order, replay across shift changes and the original shift race, real SePay callback behavior, reconciliation audit actor/time, drawer discrepancy and OPEN-order carryover. Complete the remaining mixed-mode real backend and permission checks before production sign-off. The bank simulator is fixture-only. English was used for automated browser checks; Vietnamese key parity was tested by the unit suite.

#### PR #33 review follow-up

Review base `fcf7198`, review head `f1af483`, backend reference `146d5ae`. The reviewed PR had 44 changed paths. The follow-up has 53 cumulative paths including tests and documentation. After the changes, lint, typecheck, `npm test` (678 passed), default build, all-live build and the whitespace check passed.

| Review | Local regression and result |
| --- | --- |
| r5021803349 | A paid order leaves the live queue reachable through normal portal navigation. The queue lists cases without loading an order. Unit checks cover independent `reports.read` and `refunds.approve` access. Allocation verifies an explicitly selected live order and requires `sales.manage` for that BE read. Return recording retains its separate permission and contract. |
| r5021803360 | Edge stub committed the original QR and lost its response. The pending intent remained visible, but default readback did not clear the saved key. Once BE reported expiry, explicit recovery replayed the same body and the first subsequent creation sent a fresh key. The recovery button waits while any known pending intent prevents a safe replay. |
| r5021803367 | Edge decoded the actual QR before settlement, then confirmed that both screens removed it for `PAID + PENDING` and `OPEN + zero due + PENDING`. The watched intent remained queryable. Expired or stale snapshots fail the visible QR check. |
| r5021803374 | Tender 20,000 for a 10,000 due showed the 10,000 preview before any POST. The success message uses BE change. |
| r5021803382 and r5021803394 | Edge stub switched the order allocation from items to surcharge, showed the refreshed split, and observed zero writes before review. A preflight GET failure left Apply retryable with zero POSTs. A dropped POST response showed the blocking uncertainty warning. |
| r5021803403 | Used Edge's native Duplicate tab command. The duplicate moved from QA943 to QA944, claimed a separate channel, and stayed open while the original tab reloaded. The original customer display continued to decode the QR for QA943. Web Locks provide document ownership in the tested browser. Where lock ownership is unavailable the channel stays isolated with a new ID and the display may need to be reopened after reload. |
| Rollback | New links use `/portal/sales/live-payment`. Default-build smoke rejected both live URL forms even when fixture order 3 existed. The all-live smoke accepted the legacy live URL as live, refused a fixture-source link on the new route, and verified BH10 checkout, new live payment link, return and ready confirmation. |

This follow-up used stub HTTP and local builds. No backend or SePay test action was performed.

The later review fixes pair the customer display directly with the cashier window that opened it. The display requests the latest snapshot again after a reload. Live cash submissions require a fresh read of the expected shift before dispatch and never queue for automatic replay on reconnect. After an unclear reconciliation response, the queue retains the warning for the collection even when its dialog closes. Staff must request a fresh queue read before trying either action again.

### Implementation deviations (BL-060)

| Item | Verified implementation and limit |
| --- | --- |
| Query namespace | Live queries use `['private', 'payments', 'live', generation, ...]` so the existing sign-out purge covers them automatically. The original fixture keys remain in use. |
| Live current shift | The existing POS projection is shared from the shifts feature and can be called even when only rooms are live. Its ID is checked immediately before recovery. The cash POST still lacks an expected receiving-shift field, so FE cannot close the read/write race. A mismatched successful result shows the returned transaction and shift plus the verification warning. |
| Unrecorded physical cash | The warning directs staff to verify receipt and use closing discrepancy and order handoff. The cash endpoint cannot synthesize a durable case for a rolled-back or absent write. |
| Reconciliation and audit | Use the authorized existing Audit Log and filter by `PAYMENT_CONFIRMED`, entity type `PaymentTransaction` and the transaction ID for actor/time. The payment page shows the shift returned from reconciliation. Cross-order cases remain in the queue. |
| Browser QR evidence | The decoder is installed outside the repository and is used only by the browser runner. The two screenshots are local workspace artifacts. The runtime manifest contains only the approved renderer as a new dependency. |
| PR size | 44 changed paths versus the 52–77 estimate. Reusing the existing fixture screens, query purge, order and rental data flows and rules kept the diff smaller. The count includes docs, tests, manifest, lockfile and configuration. |

**Rollback for issued links.** The merge-base build cannot serve the new nested live route as fixture payment. It can still misread an existing `/portal/sales/payment?source=live&order=…` URL because its fixture parser ignores source. After deploying live, roll back only to a build that rejects explicit `source=live` on the old route when live handling is unavailable. Disabling the live flags on the reviewed build rejects both live routes.

**Q3 across staff sessions (review point 8).** Sign-out and session change keep the replay cleanup. A new cashier can see a still-open order and the previous shift's closing discrepancy, but a physical receipt that never committed has no per-order verification flag or payment row. Existing reconciliation cases remain in the BE handoff. Follow the approved verbal and drawer handoff procedure before taking payment again. Any persistent order-specific flag needs a separately approved shared write/read and resolution contract.

**External bank return (review point 9).** `record-return` records a full return already completed at the bank. An operator can return funds externally while another operator allocates the still-unresolved receipt. A later BE refusal cannot undo the bank action. The case owner and escalation procedure for a completed bank return that cannot be recorded remain operating decisions. Proposed procedure is one accountable operator per case across the bank and ledger. Preserve the external reference and escalate the conflict for verification before any further payment or refund. A cross-terminal reservation would require a backend contract.

## Routes and permission

| Route | Who | Screens |
| --- | --- | --- |
| `/portal/sales/payment?order=<id>` | Staff, `sales.manage` | BH05 (cash, QR), BH05Reconcile, BH06 receipt dialog, BH06NewOrder (takeaway result) |
| `/portal/sales/payment?order=<id>&receipt=1` | Staff, `sales.manage` | BH06 opened directly for a paid order (reprint) |
| `/customer-display` | Staff session on the counter computer, `sales.manage` | BH05Customer, full screen |

Decided (D13, D7). The order id lives in the URL so that a reload or Back restores the screen. The portal navigation already maps the `sales` section to `sales.manage`; the payment route is a child of it and adds no menu entry. The customer display is **not** under `/portal`, because `src/app/portal/layout.tsx` wraps every page in `PortalShell` (header and navigation), which the customer must not see; it uses the same session and permission check without the shell. The header action "Màn khách" in BH05 opens it in a separate window.

Collecting (cash or QR) requires `sales.manage` and an open shift (UC-041 A02, UC-042 A02). Loading the summary and issuing receipts require `sales.manage` only; UC-044 A02 mentions a separate "quyền phát hành", which has no permission key yet (G9).

## Design references

Figma file: https://www.figma.com/design/uFGpsRjt8VmGoUInMn4XNA, page "Cafe · Prototype · Bán hàng & Phòng học"; dialog bodies and footers are slot frames on the page "Internal Only Canvas". The Figma MCP refused the file (view-only seat). Node texts, component properties, visibility and structure were read from a local `.fig` export, so screenshots were not checked.

| Screen | Node | Content read | Planned component |
| --- | --- | --- | --- |
| BH05 · Màn chính · 8 trạng thái, State/BH05 (1056px) | `8683:2710`, `8813:309391` | Page header "Thanh toán · Bàn B01", "DH001 · 2 khách", action "Màn khách" (`9366:229`). Left: "Chi tiết đơn hàng", table "Món / SL / Đơn giá / Thành tiền" (Cà phê sữa, note "Ít đá", 2, 35.000 ₫, 70.000 ₫; Trà đào 1, 45.000 ₫); "Tiền món 115.000 ₫", "Phụ thu acoustic · 2 khách 60.000 ₫", "Tổng cộng 175.000 ₫". Right: "Phải thanh toán 175.000 ₫"; segments "Tiền mặt" / "VietQR"; input "Tiền khách đưa (VND)"; "Tiền trả lại 25.000 ₫"; "Xác nhận thu tiền" (→ BH06) | `PaymentPage`, `PaymentSources`, `CashPaymentForm` |
| State/BH05QR | `8813:430664` | Header "Thanh toán VietQR"; "DH001 · Chờ ngân hàng xác nhận"; "Thông tin chuyển khoản": QR, "Nội dung CAFEINN DH001", "Số tiền 175.000 ₫"; note "Chưa hoàn tất đơn cho tới khi nhận kết quả xác nhận. Mã QR trong prototype chỉ minh họa."; "Xem kết quả thành công mẫu" (→ BH06QR), "Chưa đồng bộ kết quả" (→ BH05Reconcile), "Hủy và quay lại" (→ BH05) | `QrPaymentPanel` |
| State/BH10Payment | `8813:432951` | Header "Thanh toán phòng học"; "P01 · Phòng Mộc", Ngày 24/10/2026, Khung giờ 14:00–16:00, Lượt đặt DP001; "Tiền phòng 160.000 ₫", "Tiền món 0 ₫", "Tổng cộng 160.000 ₫", "Khách đưa 160.000 ₫", "Tiền thừa 0 ₫"; quick buttons "Đủ số tiền", "Khách đưa thêm 50.000 ₫"; confirm "Xác nhận thu tiền mặt" (hidden) | `PaymentPage`, room header |
| State/BH10PaymentWithOrder, BH10PaymentExtended, BH10PaymentExtendedOrder | `8813:423956`, `8813:433101`, `8813:433251` | Header "Thanh toán lượt thuê", "DP001 · DH003"; "Chi tiết phải thu": "Phòng Mộc · 2 giờ 160.000 ₫", "Cà phê sữa × 2 70.000 ₫" (extended: "Tiền phòng 240.000 ₫", "Tiền món"); "Tổng phải trả"; "Tiền khách đưa"; "Tiền trả lại"; "Xác nhận thu 230.000 đ" / "Xác nhận thu tiền" | `PaymentPage`, room header |
| State/BH05NewOrder (takeaway) | `9369:125` | Header "Thanh toán đơn hàng", "Đơn nhập tại quầy", action "Màn khách" (`9369:282`); "DH128", "Mang đi"; "Cà phê sữa · 35.000 ₫ / phần", SL 2, "Ít đá"; "Tổng phải trả 70.000 ₫"; segments "Tiền mặt" / "Chuyển khoản"; cash: "Tiền khách đưa (VND)", "Đủ tiền", "100.000 ₫", "200.000 ₫", "Tiền trả lại 30.000 ₫"; transfer (hidden frame): "Đối chiếu chuyển khoản · Mã QR và chi tiết được hiển thị trên màn khách. · Nhân viên xác nhận sau khi đã đối chiếu tiền nhận."; one "Xác nhận đã thu" button for both methods (disabled variant visible, enabled variant hidden) | `PaymentPage`, takeaway header |
| BH05Reconcile · Dialog · 2 trạng thái (640px) | `8683:3244`; body `8871:316018`, footer `8871:316042` | Title "Đối soát thanh toán"; badge "Cần đối soát" (layer "Cần đối soát · Không thu lại"); "Khoản chuyển tiền đã thành công"; "Mã giao dịch GD001", "Số tiền 175.000 ₫", "Trạng thái ngân hàng Thành công", "Trạng thái đơn Chưa đồng bộ"; "Đã nhận tiền. Không tạo giao dịch thu lại."; "Kiểm tra giao dịch · Ngân hàng đã xác nhận thành công. Kiểm tra và đồng bộ trạng thái đơn."; footer "Quay lại đơn" (→ BH05QR), "Kiểm tra lại giao dịch" (→ BH06QR) | `ReconcileDialog` |
| BH06 · Dialog · 4 trạng thái (640px): BH06, BH06QR | `8683:2824`; BH06 body `8871:315044`, footer `8871:315071`; BH06QR body `8871:315164`, footer `8871:315191` | Title "Biên lai" / "Biên lai chuyển khoản"; "Biên lai BL001"; "Đơn DH001 · Bàn B01 · Ca 01"; "Tiền món 115.000 ₫", "Phụ thu sự kiện 60.000 ₫", "Tổng phải trả 175.000 ₫"; cash "Tiền mặt khách đưa 200.000 ₫", "Tiền trả lại 25.000 ₫"; transfer "Chuyển khoản nhận 175.000 ₫", "Tiền thừa 0 ₫"; badge "Đã thanh toán 175.000 ₫"; warning "Bàn còn khách · Bàn B01 còn khách · Đã phục vụ đủ món. Kết thúc bàn khi khách rời."; footer "In biên lai", "Gửi email", "Khách đã rời · Kết thúc bàn", and on BH06 only "Đề nghị điều chỉnh" | `ReceiptDialog` |
| BH06NewOrder · Biên lai đơn mới (640px) | `9369:215` | "Đã ghi nhận thanh toán"; "DH128", "Mang đi", "70.000 ₫"; "Thanh toán không tự hoàn tất chế biến hoặc giải phóng bàn."; "Theo dõi chế biến", "Danh sách bàn" | `PaymentResultDialog` |
| BH04CounterReceipt · Biên lai đơn tại quầy (640px) | `8715:10636`; body `8871:315980`, footer `8871:315992` | Title "Biên lai đơn tại quầy"; "DH003 · Thẻ 08"; "Chi tiết đơn": "Cà phê sữa × 2 70.000 ₫"; "Đã thu tiền mặt 70.000 ₫"; "Đơn đã thu không được sửa hoặc thu tiền lại."; footer "Về phục vụ" | Paid state of `PaymentPage` (D16) |
| BH04Detail · Thông tin đơn (640px) | `8703:7256`; body `8871:315944` | "Chưa thanh toán · Theo dõi món đã xác nhận", "Tổng đơn 175.000 ₫"; actions "Gọi thêm món", "Thanh toán", "Xem biên lai" (hidden), "Đề nghị điều chỉnh" (hidden), "Danh sách đơn hàng" | Existing `OrderDetailDialog` gains "Thanh toán" / "Xem biên lai" |
| BH02Orders · Dialog · detail, row "Thanh toán" | `8763:228233` | "Chưa thu" | Existing `OrderDetailDialog` payment row |
| BH10Paid · Dialog · 4 trạng thái (560px) | `8706:9281`; body `9078:1557` | Title "Biên lai phòng học"; "P01 · Phòng Mộc", Ngày, Khung giờ, Lượt đặt DP001, Đơn hàng DH003, Tiền phòng, Tiền món, "Đã thu 160.000 ₫"; "Xác nhận phòng sẵn sàng" (enabled and disabled variants), "Về lịch · Phòng chưa sẵn sàng" | Existing BL-057 checked-out dialog (D6 there) gains "Xem biên lai" (D15) |
| BH05Customer · Màn khách đối chiếu đơn (1280×800) | `9366:61` | Logo header; "Chi tiết đơn hàng · Chờ thanh toán"; "DH001", "Bàn B01"; "Món / SL / Đơn giá / Thành tiền"; hidden room variant "Dịch vụ thuê phòng học · 1 · Theo thời gian · 160.000 ₫ · 14:00–16:00"; hidden takeaway variant "Đơn tại quầy"; "Phụ thu acoustic · 2 khách 60.000 ₫"; hidden "Phụ thu phát sinh 20.000 ₫"; "Tổng thanh toán 175.000 ₫". Right panel: cash "Thanh toán tại quầy · Vui lòng đối chiếu chi tiết đơn với nhân viên thu ngân."; transfer (hidden) "Quét mã chuyển khoản", QR, "175.000 ₫", "Nội dung DH001", "QR minh họa trong prototype." | `CustomerDisplayPage` |
| Cafe/Payment/DemoQR (220×220) | `9367:4191` | Two vectors (illustrative QR) | Fixture QR placeholder only |

### Figma findings

- **Manual transfer confirmation.** In BH05NewOrder, the transfer panel says "Nhân viên xác nhận sau khi đã đối chiếu tiền nhận." and the same "Xác nhận đã thu" button confirms either method. UC-042 A06 and activity note 2 forbid it: a QR or a screenshot is never payment, and only a verified webhook confirms. This spec follows UC-042 (D3).
- **Prototype-only buttons.** "Xem kết quả thành công mẫu" and "Chưa đồng bộ kết quả" in BH05QR are prototype navigation, not product actions (D9). The start page also says "OTP, email và QR thanh toán được mô phỏng; chưa có tích hợp thật."
- **"Hủy và quay lại"** only navigates back to BH05; Figma does not say what happens to the pending request (resolved by D19).
- **Method labels.** BH05 and BH05QR use "VietQR"; BH05NewOrder uses "Chuyển khoản". One label is used (D10).
- **Change wording.** "Tiền trả lại" (BH05, BH06 cash, BH05NewOrder, BH10PaymentWithOrder) and "Tiền thừa" (BH10Payment, BH06QR). One label (D10).
- **Confirm labels.** "Xác nhận thu tiền" (BH05), "Xác nhận đã thu" (BH05NewOrder), "Xác nhận thu tiền mặt" and "Xác nhận thu 230.000 đ" (BH10 states); UC-041 A10 says "Xác nhận nhận tiền". One label (D10).
- **Quick amounts.** BH05NewOrder has "Đủ tiền", "100.000 ₫", "200.000 ₫"; BH10Payment has "Đủ số tiền", "Khách đưa thêm 50.000 ₫"; BH05 has none. One rule for every order (D11).
- **Three layouts for one screen.** BH05 (table, left/right columns), BH05NewOrder (takeaway) and BH10Payment* (room, single column with "Chi tiết phải thu") differ in layout and wording. One layout serves all contexts (D2).
- **Free-form fee.** BH05Fee, BH05QRFee, BH06Fee, BH06QRFee and BH05Customer add "Phục vụ bánh ngoài" / "Phụ thu phát sinh 20.000 ₫", which has no storage. Not built.
- **Fields without storage.** Guest count ("DH001 · 2 khách", BL-058 D17) and the takeaway tag ("DH003 · Thẻ 08") are not shown.
- **Receipt content.** BH06 has no room-charge row, no method name, no bank reference, no issue time and no "internal receipt" line; UC-044 A05 and 2a require the three sources and the internal-receipt mark (R3).
- **Missing states.** No Figma frame exists for: no open shift on BH05, a rejected or insufficient cash amount, a QR request error, a mismatch reconciliation (only "bank success, order not synced"), the email address input, print or email results and their retry, the customer display while waiting for the bank or after payment, and the customer display idle state.
- **Reprint entry points.** BH04Detail has a hidden "Xem biên lai" next to "Thanh toán"; BH10Paid is titled "Biên lai phòng học" but is the checked-out rental view (BL-057 D6).
- **Takeaway result.** BH06NewOrder offers "Danh sách bàn", but the table board (BH02) does not exist yet (BL-045; BL-058 D15) (resolved by D26).
- **Transfer content.** BH05QR shows "CAFEINN DH001"; BH05Customer shows "DH001". The content comes from the server (`transferContent`).

## Domain model

### Collection (transaction) states

| `status` | ERD | Meaning |
| --- | --- | --- |
| `PENDING` | `ChoXacNhan` | A QR was issued; the bank has not confirmed. Counts as no money. |
| `CONFIRMED` | `ThanhCong` | Money received and allocated to the order's sources; bound to the receiving shift. |
| `NEEDS_RECONCILIATION` | `CanDoiSoat` | Money was or may have been received, but the order was not settled (4a), or the webhook did not match (3a). |
| `CANCELLED` | none (G5) | A pending QR that staff abandoned (D19). |

A cash collection is created directly as `CONFIRMED` (or `NEEDS_RECONCILIATION` in 4a). A QR collection starts as `PENDING`. A collection never returns to `PENDING`, and a `CONFIRMED` collection never changes in BL-060/061.

### Order payment state shown in the UI (derived by the server)

| `paymentState` | Condition | Label |
| --- | --- | --- |
| `UNPAID` | `status = OPEN`, no pending or reconciliation collection | Chưa thanh toán |
| `AWAITING_BANK` | `status = OPEN` and a `PENDING` QR collection | Chờ ngân hàng xác nhận |
| `NEEDS_RECONCILIATION` | `status = OPEN` and a `NEEDS_RECONCILIATION` collection | Cần đối soát |
| `PAID` | `status = PAID` | Đã thanh toán |
| `CANCELLED` | `status = CANCELLED` | Đã hủy |

The server returns `paymentState`; the UI only maps it to a label (D6, G4). UC-041/042 call the paid state "Đã thu đủ"; the UI keeps the existing BL-058 label "Đã thanh toán".

## Business rules

| # | Rule | Source |
| --- | --- | --- |
| P1 | **Payment gate.** Loading the payment summary needs `sales.manage`. Collecting (cash or QR) also needs an open shift and an order that is `OPEN` with `due > 0` and no `PENDING` or `NEEDS_RECONCILIATION` collection. Otherwise the server rejects with the reason (`SHIFT_NOT_OPEN`, `ORDER_ALREADY_PAID`, `ORDER_CANCELLED`, `NOTHING_TO_COLLECT`, `PAYMENT_PENDING`, `PAYMENT_NEEDS_RECONCILIATION`), writes nothing, and the UI shows the reason with the collect actions disabled. | UC-041 A02–A03; UC-042 A02–A03; `PAYMENT_PENDING`: D19 |
| P2 | **Three sources, counted once.** The summary lists the order's item lines (`(quantity − cancelledQuantity) × unitPrice`), its event surcharges, and the room charge of every rental billed to it, then `total`, `paid` and `due = total − paid`. A surcharge or room charge already allocated to a collection is not due again. The UI renders these values and never sums money itself, except the change preview (P5). | UC-041 A02, A04; ERD note 7, CL-25, CL-30; BL-058 R9 |
| P3 | **Full payment only.** One collection pays the whole `due`. There is no partial payment and no split between methods. | UC-041 A08, sequence note 2 |
| P4 | **Amount check at confirmation.** The client sends the `due` it displayed (`expectedAmount`). If the server's `due` differs (an item was added or cancelled meanwhile), it rejects with `AMOUNT_CHANGED` and the new summary, and writes nothing. | UC-041 A07 "kiểm tra tính toàn vẹn của tổng nguồn"; sequence `tongNguonDoiChieu` |
| P5 | **Cash.** `cashReceived` is a whole number of đồng with `cashReceived ≥ due`; otherwise `CASH_INSUFFICIENT` and nothing is written ("không thu một phần"). The screen previews change = `cashReceived − due` as soon as the amount is entered; the server returns the authoritative `change`, which the receipt shows. | UC-041 A06–A09; ERD CHECK, CL-23 |
| P6 | **Atomic cash collection.** Confirming locks the order and its sources, creates one `CONFIRMED` cash collection of `amount = due` with `cashReceived`, bound to the current shift, allocates it to every unpaid source of the order (one allocation for the items, one per surcharge, one per rental), and sets the order to `PAID`, in one database transaction, with audit `PAYMENT_CONFIRMED`. The request carries a `requestId`; a repeated `requestId` returns the stored result and collects nothing more. | UC-041 A11–A12, A15, sequence note 3 |
| P7 | **Error after collection (4a).** If the collection was recorded but the order or its sources could not be updated, the collection is kept with its shift, its status becomes `NEEDS_RECONCILIATION`, the order stays `OPEN` with `paymentState = NEEDS_RECONCILIATION`, and every new collection for the order is refused (`PAYMENT_NEEDS_RECONCILIATION`). The UI shows the collection code and the reconciliation state. | UC-041 A13–A14; UC-042 A14–A15; backlog BL-060 |
| P8 | **QR request.** Requesting a QR checks P1 and the bank configuration (`PAYMENT_PROVIDER_NOT_CONFIGURED`), then creates one `PENDING` transfer collection for exactly `due`, bound to the current shift (`ma_ca` is NOT NULL), with a server-generated transfer content that contains the order code (`noi_dung`, the QR reference), and returns the QR image, the content, the amount and the bank account label. A repeated request with the same `requestId` returns the same collection. | UC-042 A02–A05, sequence "lưu/cập nhật"; CL-22 |
| P9 | **No manual transfer confirmation.** A transfer is confirmed only by the server after a verified webhook. The UI has no button that confirms a transfer, and a QR or a screenshot never counts as payment. | UC-042 A06, activity note 2 |
| P10 | **Webhook outcomes (server-side; the UI shows the result).** The webhook is verified (signature) and processed under a row lock. Same `bankTxnId` already processed → nothing changes, acknowledged (A09). Valid source, matching content and exact amount on a `PENDING` collection → `CONFIRMED`, `bankTxnId` stored, bound to the shift open at that moment, sources allocated, order `PAID`, audit `PAYMENT_CONFIRMED` with no actor (A12–A13, A16). Wrong source, unknown content or a different amount → `NEEDS_RECONCILIATION` with the reason and audit `PAYMENT_MISMATCH`, order not paid (A10–A11). A new `bankTxnId` for a collection that is already settled or cancelled, or for an order that is already paid → `NEEDS_RECONCILIATION` with reason `LATE_PAYMENT` (deliberate deviation from A09, D20). A valid, matching webhook while no shift is open → `NEEDS_RECONCILIATION` with reason `NO_OPEN_SHIFT`, bound to the shift that created the request (D19). Recorded but order update failed → P7 (A14). | UC-042 A07–A17; D19, D20 |
| P11 | **Waiting for the bank.** While the collection is `PENDING` and BH05 is mounted, BH05 refreshes it every 3 seconds (*fixture*), **also while the tab is in the background**, and switches to the result without a reload. Polling stops when BH05 unmounts or the collection is no longer `PENDING`. Reason: the customer display gets its snapshots from the BH05 tab, so a paused tab would freeze the display on "Chờ ngân hàng xác nhận". Leaving the screen does not cancel the request; reopening BH05 for the order shows the pending QR again. | UC-042 sequence note 2, "đẩy kết quả"; D5 |
| P12 | **Cancel a pending QR.** "Hủy và quay lại" cancels the `PENDING` collection (`POST /payments/:id/cancel`) so that cash can be taken instead. The server refuses with `PAYMENT_ALREADY_SETTLED` when the webhook has already confirmed it or put it into reconciliation, and the UI shows that result. A transfer that arrives for a cancelled collection follows P10 ("late"): it is never lost and never settles the order twice. | Figma BH05QR; UC-042 A03 "kiểm tra đối soát trước khi thử thu lại"; D19, G5 |
| P13 | **Shift binding.** Every confirmed collection carries the shift that actually received the money: the shift open at the cash confirmation, or at the webhook. A pending QR created in one shift and confirmed in the next is rebound to the next. The receipt and the reconciliation dialog show it ("Ca 01"). The shift of a confirmed collection never changes, including when the shift is later closed (BL-063 "tiền đã thu giữ ca gốc"). | UC-041 A11; UC-042 A12; backlogs BL-060, BL-063; G6 |
| P14 | **Payment is independent of preparation and usage.** Paying never marks lines prepared, never releases a table, and never makes a room ready. A paid order with pending lines stays in the preparation queue. | UC-041 A15; UC-042 A16; BL-045; BL-058 R16; BL-057 R16 |
| P15 | **Reconciliation check.** "Kiểm tra lại giao dịch" asks the server to re-check a `NEEDS_RECONCILIATION` collection (`POST /payments/:id/recheck`). If the money was received with the exact amount and the order can now be settled, the server completes P6/P10 on the same collection (order `PAID`, collection `CONFIRMED`, shift per P13). Otherwise nothing changes and the reason is shown. It never creates a second collection. Only `ORDER_UPDATE_FAILED` and `NO_OPEN_SHIFT` collections can be rechecked (`PAYMENT_NOT_RECHECKABLE` otherwise); a mismatch that needs money back belongs to BL-062. An order can hold several collections in reconciliation (for example a 4a collection and a late transfer, or a late transfer next to a new pending QR): the summary lists all of them (`unresolvedPayments`), BH05Reconcile lets the user choose one, and a recheck acts on the chosen collection only (PR #15). | Figma BH05Reconcile; UC-042 A14 "kiểm tra trước khi thử thu lại"; D22, G13 |
| P16 | **After payment, add-ons create a new order.** A paid order accepts no new lines (BL-058 R7); the POS offers the next order for the same context. | BL-058 R7; backlog BL-058 |
| P17 | **Order locked while money is in flight.** While an order is `AWAITING_BANK` or `NEEDS_RECONCILIATION`, adding, reducing or removing lines is refused with `PAYMENT_PENDING` or `PAYMENT_NEEDS_RECONCILIATION` (including a confirmation through the context, which would reuse the order), and the POS shows the reason. This keeps the QR amount equal to `due`. | D21; G12 |
| R1 | **Receipt gate.** A receipt can be issued only for a `CONFIRMED` collection; otherwise `RECEIPT_NOT_ALLOWED` (pending, reconciliation, cancelled, or no collection) and nothing is written. | UC-044 A02–A03 |
| R2 | **One receipt per collection.** The first issue creates the receipt (`BL001`) for the collection (`RECEIPT_ISSUED`). Every later issue, on any channel, reuses the same receipt and code (`RECEIPT_REPRINTED`) and creates no collection and no allocation. The response says which one it was. The receipt's content is fixed when it is first issued: every later read or reprint shows the same order, location, lines and amounts, even if the order's rental moves afterwards (PR #15); the delivery history (each view, print and email) is kept separately. | UC-044 A04–A06, sequence note 3; ERD `BIEN_LAI.ma_giao_dich` UNIQUE; backlog BL-061 |
| R3 | **Receipt content.** Receipt code, order code and location, shift, issue time, item lines, surcharges and room charges, the three source subtotals, total, method, amount received (cash handed over, or transfer received), change, bank reference for a transfer, and the line "Biên lai nội bộ, không phải hóa đơn điện tử". No discount line (G11). | UC-044 A05, 2a; ERD note 5; Figma BH06 |
| R4 | **Channels.** On-screen view (`VIEW`), print (`PRINT`) and email (`EMAIL`). A print or email failure keeps the receipt and the collection unchanged and offers "Thực hiện lại" on the same receipt. | UC-044 A07–A16 |
| R5 | **Print.** "In biên lai" records the print request on the server and then opens the browser print dialog for the receipt only (print stylesheet, 80 mm width *proposal*). The stylesheet leaves the page size to the printer (`@page { size: auto }`, because CSS has no "80 mm wide, any length" page size) and lays the receipt out 72 mm wide, so the counter printer must be set to 80 mm roll paper. The browser cannot report whether paper came out, so the print counts as sent when the server accepts the request; a server error shows "Không ghi nhận được lần in" with "Thực hiện lại". | UC-044 A08–A11; C10, D14 |
| R6 | **Email.** "Gửi email" asks for the address (required, email format, at most 100 characters *fixture*), sends it to the server, and shows the result. A failure (`EMAIL_DELIVERY_FAILED`) keeps the receipt and the entered address and offers "Thực hiện lại". The address is not stored with the order (guests have no account). | UC-044 A12–A15; D17 |
| CD1 | **Customer display is read-only.** It shows the order, sources, total and either the cash message or the QR with amount and content, plus the state label. It has no controls, and nothing the customer does changes any data. | UC-043; backlog BL-061 "Khách không xác nhận thu" |
| CD2 | **Customer display follows BH05.** It shows the order that BH05 shows on the same computer, the method selected there, and the QR while one is pending. When no BH05 is open, it shows the idle screen. After payment it shows "Đã thanh toán" until BH05 shows another order or closes. | UC-042 A05 and sequence `ref UC-043`; backlog BL-061 "Đồng bộ đơn chỉ đọc, QR theo phương thức"; D7 |
| CD3 | **No staff-only data on the display.** No staff name, shift, collection or bank references, reconciliation reasons, or cash handed over and change. Item notes such as "Ít đá" are shown (they belong to the customer's order). A reconciliation state shows "Vui lòng chờ nhân viên kiểm tra" only. | UC-043 "chỉ đọc"; backlog BL-068 "không lộ liên hệ" |

## Behavior

### BH05 payment screen

1. **Entry.**
   - POS cart: "Thanh toán" (today disabled with "Sắp ra mắt", `order-panel.tsx`) is enabled when the order's `allowedActions` includes `PAY`; it navigates to `/portal/sales/payment?order=<id>`. If the cart holds unsent draft lines, it is disabled with "Gửi các món chưa gửi trước khi thanh toán" (*proposal*), because they are not part of `due`.
   - Takeaway: after "Xác nhận đơn", the same button (replacing "Thanh toán · Sắp ra mắt" of BL-058 D21) opens BH05 for the new order.
   - BH10: "Thanh toán" on a `CHECKED_OUT` rental whose order allows `PAY` opens BH05 for that order (replacing the disabled button of BL-057 D8). BL-057 D5's interim labels become the Figma labels again: "Trả phòng và thanh toán" and, after a successful checkout, the checkout dialog offers "Thanh toán ngay" (D24).
   - Order detail dialog: "Thanh toán" when `PAY` is allowed; "Xem biên lai" when the order is paid (Figma BH04Detail). From the POS, the dialog follows the cart's rule (`payAction`, PR #15): disabled with the same reason while the cart holds unsent lines, and "Mở màn thanh toán" for an order locked by a payment in flight.
   - Unsent lines on the way out: opening BH05 or BH06 from the POS (cart or order detail dialog) while the draft has lines asks "Còn N món chưa gửi" first (D29).
   - Preparation keeps no payment entry; payment does not change the queue (P14).
2. **Header.** Title by context: "Thanh toán · Bàn B01", "Thanh toán lượt thuê · P01 · Phòng Mộc", "Thanh toán đơn mang đi". Subtitle: order code and the payment state label. Action "Màn khách" opens the customer display. "Quay lại" returns to where BH05 was opened from: the POS with the same context (`?table`, `?rental`, `?order`), BH08 with BH10 open on the rental, or the previous page.
3. **Sources (left).** "Chi tiết đơn hàng": item lines "Món / SL / Đơn giá / Thành tiền" with the note under the name; SL is `quantity − cancelledQuantity`, with "Đã hủy n" under the name when units were cancelled (*proposal*); one row per surcharge with its label; one row per rental "Phòng Mộc · 2 giờ" with date and time range (CL-30); then "Tiền món", "Phụ thu sự kiện" and "Tiền phòng" when not zero, "Đã thu" when not zero, and "Tổng cộng".
4. **Collect (right).** "Phải thanh toán" shows `due`. Method: segmented "Tiền mặt" / "Chuyển khoản QR".
   - **Cash:** input "Tiền khách đưa (VND)" (digits only, thousands separators while typing), quick amounts (D11), the change preview "Tiền trả lại", and "Xác nhận thu tiền", disabled with the reason while the amount is empty or below `due`, while no shift is open, or while a request runs. On success BH06 opens with the receipt (D8), or BH06NewOrder for a takeaway order.
   - **QR:** "Tạo mã QR" creates the request (P8). The panel then shows the QR, "Nội dung", "Số tiền", the account label, "Chờ ngân hàng xác nhận" with the elapsed time, the note "Chưa hoàn tất đơn cho tới khi nhận kết quả xác nhận. Mã QR hoặc ảnh chụp chuyển khoản không thay cho xác nhận của ngân hàng.", and "Hủy và quay lại" (P12). On `CONFIRMED`, BH06 "Biên lai chuyển khoản" opens. On `NEEDS_RECONCILIATION`, BH05Reconcile opens. While a QR is pending, switching to "Tiền mặt" is disabled with "Hủy mã QR trước khi thu tiền mặt" (P1, D19).
5. **Rejected or stale.** Each rejection of P1, P4, P5 and P8 shows its message above the button. `AMOUNT_CHANGED` replaces the summary with the server's and keeps the entered cash amount, so the change preview updates. An order that is already paid when BH05 opens shows the paid state (D16): "Đơn DH001 đã thanh toán · Đơn đã thu không được sửa hoặc thu tiền lại.", the collected amount and method, and "Xem biên lai".
6. **No shift.** As in the POS: the warning "Chưa mở ca quầy. Mở ca trước khi thu tiền." and both collect actions disabled; the summary still loads.
7. **Repeated clicks.** The collect, QR, cancel and recheck buttons ignore a second click while their request runs (synchronous guard, as in BL-058). Each user action has one `requestId`, reused for a retry of that action (BL-058 D12).

### BH05Reconcile

Opened automatically when the order's state is `NEEDS_RECONCILIATION`, and from the state badge in the header. It shows the badge "Cần đối soát", a title by reason ("Khoản thu đã ghi nhận" for cash 4a; "Khoản chuyển tiền đã thành công" when the bank confirmed but the order was not settled; "Số tiền chuyển không khớp", "Giao dịch không khớp đơn" or "Chuyển khoản đến sau khi đơn đã xử lý" for P10 mismatches), the collection code ("GD001"), method, amount (and the amount the bank reported, for a mismatch), shift, bank state and order state ("Chưa đồng bộ"), and the fixed note "Đã nhận tiền. Không tạo giao dịch thu lại.". Footer: "Quay lại đơn" and, for `ORDER_UPDATE_FAILED` and `NO_OPEN_SHIFT` only, "Kiểm tra lại giao dịch" (P15, D22). When the order has more than one collection in reconciliation, a segmented control "Khoản cần đối soát" ("GD005 · Tiền mặt", "GD006 · Chuyển khoản QR") chooses the one shown; the dialog opens on the active collection when that one is in `NEEDS_RECONCILIATION`, and otherwise on the first collection of `unresolvedPayments` (a pending QR is the active collection but is not part of reconciliation), and BH05 shows "Xem đối soát" whenever any collection is unresolved, also next to a pending QR. For a mismatch, the footer shows "Cần quản lý xử lý điều chỉnh hoặc hoàn tiền" with a disabled "Đề nghị điều chỉnh · Sắp ra mắt" (BL-062) (D22).

### BH06 receipt

Content per R3 in the Figma layout; the receipt part is also the print layout. Footer: "In biên lai", "Gửi email", "Khách đã rời · Kết thúc bàn" (table orders only; disabled "Sắp ra mắt", BL-045), "Đề nghị điều chỉnh" (disabled "Sắp ra mắt" in BL-060; enabled by BL-062, see [Cancellation, refunds and cashier shifts](refunds-and-shifts.md)). The block "Bàn còn khách · Bàn B01 còn khách" is shown for table orders, without the "Đã phục vụ đủ món" line unless the order has no pending lines (P14). "Gửi email" opens an inline form (address, "Gửi", result line). Each channel shows a toast ("Đã ghi nhận lần in BL001", "Đã gửi biên lai tới …") or its error with "Thực hiện lại". Closing BH06 returns to the entry context.

Reprint entry points: the paid state of BH05, "Xem biên lai" in the POS cart of a paid order, the order detail dialog, and the BH10 checked-out dialog of a paid rental (D15). Opening BH06 from them is a `VIEW` reprint.

### BH06NewOrder (takeaway result)

"Đã ghi nhận thanh toán", order code, "Mang đi", amount, "Thanh toán không tự hoàn tất chế biến hoặc giải phóng bàn.", and the buttons "Xem biên lai" (BH06), "Theo dõi chế biến" (`/portal/preparation?order=<id>`) and "Đơn mang đi mới" (POS takeaway). Figma's "Danh sách bàn" is replaced until BH02 exists (D26).

### Customer display

"Màn khách" opens `/customer-display` in a named window. The page has the logo header and the BH05Customer layout. It renders the latest `CustomerDisplaySnapshot` from the BH05 tab selected by the cashier (D7) and requests a new snapshot when it connects:

- `IDLE`: logo and "Xin chào quý khách" (*proposal*, no Figma frame).
- `UNPAID`: "Chi tiết đơn hàng · Chờ thanh toán", order code and location ("Bàn B01", "Phòng Mộc · 14:00–16:00", "Mang đi"), lines, surcharges, room rows ("Dịch vụ thuê phòng học · Theo thời gian"), "Tổng thanh toán", and the right panel by method: "Thanh toán tại quầy · Vui lòng đối chiếu chi tiết đơn với nhân viên thu ngân." for cash, or nothing yet for transfer until the QR exists.
- `AWAITING_BANK`: the state "Chờ ngân hàng xác nhận" and "Quét mã chuyển khoản", the QR, the amount and "Nội dung …".
- `PAID`: "Đã thanh toán · Cảm ơn quý khách".
- `NEEDS_RECONCILIATION`: "Vui lòng chờ nhân viên kiểm tra" (CD3).

The display follows the locale stored in the browser like every page (D25). All staff UI text exists in Vietnamese and English.

## API and DTO (proposal)

All endpoints require `sales.manage`. The webhook is server-to-server and never called by the frontend. Instants are ISO strings; money is whole đồng. Responses are parsed with zod. Names follow the ERD in English, as in BL-058.

| Method and path | Body | Response | Purpose |
| --- | --- | --- | --- |
| `GET /orders/:id/payment` | — | `PaymentSummary` | BH05 summary (P1, P2) |
| `POST /orders/:id/payments/cash` | `{ expectedAmount, cashReceived, requestId }` | `{ payment: Payment, summary: PaymentSummary }` | Cash (P4–P7) |
| `POST /orders/:id/payments/qr` | `{ expectedAmount, requestId }` | `{ payment: Payment, qr: QrInstruction, summary: PaymentSummary }` | QR request (P8) |
| `GET /payments/:id` | — | `{ payment: Payment, qr: QrInstruction \| null, summary: PaymentSummary }` | Polling while pending (P11), reconciliation dialog |
| `POST /payments/:id/cancel` | `{ requestId }` | `{ payment: Payment, summary: PaymentSummary }` | Cancel a pending QR (P12) |
| `POST /payments/:id/recheck` | `{ requestId }` | `{ payment: Payment, summary: PaymentSummary }` | Reconciliation check (P15) |
| `POST /payments/:id/receipt` | `{ channel: 'VIEW' \| 'PRINT' \| 'EMAIL', email?: string, requestId }` | `{ receipt: Receipt, firstIssue: boolean }` | Issue or reprint (R1–R6); an email failure is the error `EMAIL_DELIVERY_FAILED` with the receipt id |
| `GET /orders/:id/receipt` | — | `Receipt \| null` | Reprint entry points; reading does not issue |

```ts
PaymentSummary = {
  order: {
    id: number; code: string;
    serviceType: 'DINE_IN' | 'STUDY_ROOM' | 'TAKEAWAY';
    status: 'OPEN' | 'PAID' | 'CANCELLED';
    table: { id: number; code: string } | null;
    rental: { id: number; room: { code: string; name: string }; booking: { code: string } | null } | null;
  };
  paymentState: 'UNPAID' | 'AWAITING_BANK' | 'NEEDS_RECONCILIATION' | 'PAID' | 'CANCELLED';
  items: { id: number; name: string; notes: string | null; quantity: number; cancelledQuantity: number; unitPrice: number; amount: number }[];
  surcharges: { id: number; label: string; unitPrice: number; quantity: number; amount: number }[];
  roomCharges: { rentalId: number; room: { code: string; name: string }; checkedInAt: string; checkedOutAt: string; billedMinutes: number; amount: number }[];
  amounts: { items: number; surcharges: number; roomCharge: number; total: number; paid: number; due: number };
  // The pending QR when there is one; else a collection in reconciliation that a recheck can settle
  // (ORDER_UPDATE_FAILED, NO_OPEN_SHIFT); else the latest one in reconciliation; else null (PR #15).
  activePayment: { id: number; code: string; status: 'PENDING' | 'NEEDS_RECONCILIATION' } | null;
  // Every collection of the order in NEEDS_RECONCILIATION, oldest first; a late transfer is a record of its own.
  unresolvedPayments: { id: number; code: string; method: 'CASH' | 'BANK_TRANSFER'; amount: number; reconciliationReason: Payment['reconciliationReason'] }[];
  lastPayment: { id: number; code: string; method: 'CASH' | 'BANK_TRANSFER'; amount: number; receiptId: number | null } | null; // when PAID
  shift: { id: number; code: string } | null;               // the open shift now; null = none (P1)
  allowedActions: Array<'PAY_CASH' | 'PAY_QR'>;
  blockers: Array<'SHIFT_NOT_OPEN' | 'ORDER_ALREADY_PAID' | 'ORDER_CANCELLED' | 'NOTHING_TO_COLLECT' | 'PAYMENT_PENDING' | 'PAYMENT_NEEDS_RECONCILIATION'>;
};

Payment = {
  id: number; code: string;                                 // 'GD001' (fixture format from the key, CL-15)
  method: 'CASH' | 'BANK_TRANSFER';
  status: 'PENDING' | 'CONFIRMED' | 'NEEDS_RECONCILIATION' | 'CANCELLED';   // CANCELLED: G5
  amount: number;
  cashReceived: number | null; change: number | null;      // cash only
  transferContent: string | null;                           // noi_dung, transfer only
  bankReference: string | null;                             // ma_tham_chieu_ngan_hang
  reconciliationReason: 'ORDER_UPDATE_FAILED' | 'AMOUNT_MISMATCH' | 'REFERENCE_MISMATCH' | 'SOURCE_INVALID' | 'LATE_PAYMENT' | 'NO_OPEN_SHIFT' | null;
  reportedAmount: number | null;                            // amount the bank reported, for a mismatch
  shift: { id: number; code: string };                      // creating shift while PENDING, receiving shift once settled (P13)
  createdAt: string;
};

QrInstruction = { imageDataUrl: string; transferContent: string; amount: number; accountLabel: string; expiresAt: string | null };

Receipt = {
  id: number; code: string;                                 // 'BL001'
  paymentId: number; issuedAt: string;
  order: PaymentSummary['order'];
  shift: { id: number; code: string };
  items: PaymentSummary['items']; surcharges: PaymentSummary['surcharges']; roomCharges: PaymentSummary['roomCharges'];
  amounts: { items: number; surcharges: number; roomCharge: number; total: number };
  method: Payment['method']; amountReceived: number; change: number; bankReference: string | null;
};

CustomerDisplaySnapshot = {                                 // browser message between windows, never sent to the server (D7)
  version: 1;
  state: 'IDLE' | 'UNPAID' | 'AWAITING_BANK' | 'NEEDS_RECONCILIATION' | 'PAID';
  order: { code: string; location: string } | null;
  lines: { name: string; notes: string | null; quantity: number; unitPrice: number; amount: number }[];
  extras: { label: string; detail: string | null; amount: number }[];   // surcharges and room rows
  total: number; method: 'CASH' | 'BANK_TRANSFER' | null;
  qr: { imageDataUrl: string; transferContent: string; amount: number } | null;
};
```

`unresolvedPayments` was added by the PR #15 review follow-up; like every field it is required.

Additive changes to existing DTOs (no field is removed or renamed):

- `Order` (BL-058, `order.schema.ts`): gains `paymentState`; `allowedActions` gains `PAY`. The cart and the order detail dialog show the `paymentState` label instead of the `status` label (`paymentStatusKey`).
- `RoomRental.order` (BL-057, `room-rental.schema.ts`): gains `paymentState`; the rental's `allowedActions` gains `PAY`. `rentalDialogButtons` enables "Thanh toán" from `PAY` instead of comparing `paidAmount` with `total` and showing `comingSoonKey`.

### Error codes

New: `ORDER_CANCELLED`, `NOTHING_TO_COLLECT`, `PAYMENT_PENDING`, `PAYMENT_NEEDS_RECONCILIATION`, `AMOUNT_CHANGED` (with the new summary), `CASH_INSUFFICIENT` (with `due`), `PAYMENT_PROVIDER_NOT_CONFIGURED`, `PAYMENT_NOT_FOUND`, `PAYMENT_ALREADY_SETTLED`, `PAYMENT_NOT_RECHECKABLE`, `RECEIPT_NOT_ALLOWED`, `RECEIPT_NOT_FOUND`, `PRINT_NOT_RECORDED`, `EMAIL_DELIVERY_FAILED` (with `receiptId`), `INVALID_EMAIL`. Reused: `SHIFT_NOT_OPEN`, `ORDER_NOT_FOUND`, `ORDER_ALREADY_PAID`, `VALIDATION_ERROR`, `FORBIDDEN`. Unknown codes show the generic message.

Every write carries a client-generated `requestId`; the server returns the stored result for a repeated id (P6, P8, P12, P15, R2). Only receipt channels retry automatically (once, after a network error), because a reprint is harmless (R2). Collections, cancel and recheck never retry automatically: after a lost response the user retries, and the stored result makes it safe.

## Fixture adapter

- Shared with the BL-055–059 fixture state of the same tab (`room-bookings/api/fixture-backend.ts` composes the stores). Payments, allocations and receipts are new collections next to the POS fixture state. Settling an order sets `FixtureOrder.status = 'PAID'` and `paidAmount = total`, so BH10, `ORDER_UNPAID`, the preparation queue and the existing order DTO keep working unchanged.
- Codes: `GD001…` for collections and `BL001…` for receipts, one sequence each; the shift code "Ca 01" is formatted from the fixture shift id. The fixture shift has no code today (`{ id, openedAt, employeeName }`).
- **Bank simulation (D9).** In fixture mode only, BH05's QR panel shows a "Mô phỏng ngân hàng" menu in a dashed frame labeled "Chỉ dùng khi demo", with "Chuyển đúng số tiền", "Chuyển sai số tiền", "Gửi lại webhook", "Chuyển khoản đến muộn" and "Ghi thu nhưng cập nhật đơn lỗi". Each calls the fixture's webhook handler, which applies P10 exactly as the server would. The menu is rendered only when the payments API module reports that it runs on the fixture (a new exported flag; nothing like it exists yet), so it disappears with the HTTP adapter.
- **Failure injection for cash 4a.** `sessionStorage["cafeinn.fixture.payment"] = "fail-after-collect"` makes the next cash confirmation take the 4a path (P7), then clears itself. Read with try/catch like the BL-058 shift flag (`readFixtureShiftOpen`).
- **Recheck.** A 4a collection settles on recheck; a mismatch stays in reconciliation.
- **Email.** An address ending in `@fail.test` returns `EMAIL_DELIVERY_FAILED` (*fixture*); anything else succeeds.
- **QR image.** A static illustrative SVG built in code and encoded as a data URL, captioned "QR minh họa" (Figma "QR minh họa trong prototype."). No QR library is added (D27).
- **Customer display.** The display window has its own fixture state (one per tab), so it never reads orders itself; it renders only the snapshots BH05 publishes (D7). This is also how the HTTP version works, so nothing changes later.
- Seed: an unpaid table order with an event surcharge (BH05 sample, 175.000 ₫), an unpaid takeaway order, the seeded checked-out unpaid rental of BL-057, a paid order with a receipt (reprint), and an order with a 4a collection in reconciliation (BH05Reconcile sample).
- Requests have a 250 ms delay, honor abort signals, use the injected clock, and every response is parsed with zod. A repeated `requestId` returns a copy of the stored response (BL-058 G5 pattern).

## Decisions

Source "owner" means the owner decisions of 2026-12-10 (answers to Q1–Q20 of the reviewed draft).

| # | Topic | Decision | Source |
| --- | --- | --- | --- |
| D1 | Scope boundary | BL-060/061 cover collection, reconciliation display and recheck, receipts and the customer display. Refunds and adjustments (BL-062, including the refund method), table release (BL-045) and shift open/close (BL-063) stay out; their buttons render disabled with "Sắp ra mắt". *Since then BL-045, BL-062 and BL-063 are implemented; see [Cancellation, refunds and cashier shifts](refunds-and-shifts.md).* | Backlog; BL-058 D1; owner (Q2) |
| D2 | One screen for every context | BH05 serves table, room and takeaway orders with the same sources and collect panel (the BH05 table layout); only the header and the source rows differ. BH05NewOrder and BH10Payment* are wording references. | Figma findings |
| D3 | Transfer confirmation | Follow UC-042: webhook only. BH05NewOrder's "Xác nhận đã thu" for transfers is not built. | UC-042 A06; C1 |
| D4 | Cash check in one request | The client previews change from the entered amount and the server's `due`; the server checks the amount and returns the authoritative `change` at confirmation, in one request instead of UC-041's separate check step. This is the only client-side money calculation besides BL-058's draft estimate. | UC-041 A07–A10; BL-058 D6; C9; owner (Q16) |
| D5 | Polling, not push | The stack has no push channel. While the collection is `PENDING` and BH05 is mounted, BH05 polls `GET /payments/:id` every 3 s (*fixture*) with `refetchIntervalInBackground: true`, because the customer display depends on the BH05 tab's snapshots. Polling stops when BH05 unmounts or the collection is no longer `PENDING`. | UC-042 "đẩy kết quả"; owner (Q4, changed) |
| D6 | Order payment state | The server returns `paymentState`; the UI never derives it from collections. | Data-fetching guideline; C2, G4 |
| D7 | Customer display transport | Same computer, second window: "Màn khách" opens the display with a window-specific URL fragment. The display requests a `CustomerDisplaySnapshot` from the BH05 window that opened it, and the windows exchange snapshots with `postMessage`. A reload of BH05 keeps the window relationship, and another cashier tab has its own display. | Owner (Q6), PR #15 and PR #33 follow-ups |
| D8 | Receipt after payment | Success opens BH06, which issues the receipt with channel `VIEW` (first issue). Later channels and openings are reprints. Closing BH06 before it loads issues nothing. | Figma BH05 → BH06; UC-044 A07; C11; owner (Q15) |
| D9 | Demo controls | Prototype buttons are not built. A fixture-only "Mô phỏng ngân hàng" menu and a `sessionStorage` flag let a demo reach each outcome. | Figma findings; owner (Q12) |
| D10 | Labels | Method "Chuyển khoản QR"; change "Tiền trả lại"; cash confirm "Xác nhận thu tiền"; pending "Chờ ngân hàng xác nhận"; reconciliation "Cần đối soát"; paid "Đã thanh toán". | Figma findings |
| D11 | Quick cash amounts | "Đủ tiền" (exactly `due`) plus the next two amounts above `due` among 50.000, 100.000, 200.000 and 500.000 ₫. | BH05NewOrder, BH10Payment |
| D12 | Feature folder | New feature `src/features/payments` (payment, reconciliation, receipt, customer display). It reads orders through the orders feature's public surface and shares the fixture state through the existing composition root. | BL-058 D22; owner (Q13) |
| D13 | Routes | `/portal/sales/payment?order=<id>` (static, under the sales section) and `/customer-display` outside the portal shell, with the same session and permission check. | Owner (Q3, Q6) |
| D14 | Print | Browser print of the receipt only, 80 mm layout, through a print stylesheet, after the server records the request. The paper size is chosen on the printer (80 mm roll); the stylesheet sets `size: auto` and a 72 mm receipt. | UC-044 A08; C10; owner (Q8) |
| D15 | Reprint entry points | BH05 paid state, the POS cart of a paid order, the order detail dialog ("Xem biên lai", Figma BH04Detail), and the BH10 checked-out dialog of a paid rental. For table and room orders the POS cart entry is limited by P16; see D28. | Figma BH04Detail, BH10Paid |
| D16 | Paid order on BH05 | A paid order opens the paid state (Figma BH04CounterReceipt wording) instead of the collect panel. | Figma BH04CounterReceipt |
| D17 | Email address | Asked on each send, not stored with the order. | UC-044 A12; owner (Q9) |
| D18 | Unstored Figma fields | No free-form fee, discount, guest count or takeaway tag. | BL-058 D17; C5 |
| D19 | **No money goes untraced** (one policy) | (a) "Hủy và quay lại" cancels the pending QR (`CANCELLED`, G5) so that cash can be taken. (b) Cash is refused with `PAYMENT_PENDING` while a QR is pending. (c) A valid transfer that arrives while no shift is open goes to reconciliation (`NO_OPEN_SHIFT`), bound to the creating shift until a recheck settles it on the shift open then. (d) A transfer that arrives late (D20) goes to reconciliation. Together: every transfer that reaches the bank ends either confirmed or in *Cần đối soát*, and an order is never collected twice. | Owner (Q5, Q17, Q18, Q19, approved together) |
| D20 | Late transfers: deliberate deviation from UC-042 A09 | Only the same `bankTxnId` is a duplicate and is ignored. A new transfer for a settled or cancelled request, or for a paid order, goes to *Cần đối soát* (`LATE_PAYMENT`) instead of being ignored as A09 says. Reason: money the customer transferred must stay on record, and BL-071 requires no double collection or refund; the refund is BL-062's. | Owner (Q18); C8 |
| D21 | Order locked while money is in flight | Order writes are refused while `AWAITING_BANK` or `NEEDS_RECONCILIATION` (P17). | Owner (Q20) |
| D22 | Reconciliation actions | "Kiểm tra lại giao dịch" only for `ORDER_UPDATE_FAILED` and `NO_OPEN_SHIFT`; mismatches show that BL-062 handles them. *BL-062 is implemented: a full refund request from *Cần đối soát*; see [Cancellation, refunds and cashier shifts](refunds-and-shifts.md).* | Owner (Q7) |
| D23 | Order writes in the POS while locked | The POS cart disables confirm and line changes with the reason "Đơn đang chờ thanh toán" / "Đơn cần đối soát" and links to BH05. | P17 |
| D24 | BH10 labels | The rental button "Trả phòng và thanh toán" and the checkout confirm "Xác nhận trả và thanh toán" return to the Figma BH10Checkout labels; after a successful checkout the dialog offers "Thanh toán ngay" (opens BH05). This ends BL-057 D5's interim labels. | Owner (Q10) |
| D25 | Customer display language | The stored browser locale, like every page; Vietnamese by default. | Owner (Q11) |
| D26 | Takeaway result | BH06NewOrder shows "Đơn mang đi mới" instead of "Danh sách bàn" until BH02 exists. | Owner (Q14) |
| D27 | QR image | The backend returns `imageDataUrl`; no frontend QR library. The provider stays generic until the backend team chooses one (G1). | Owner (Q1) |
| D28 | Reprint entry for a paid table order | After payment a table or room cart moves to the next order (P16), so D15's "POS cart of a paid order" applies to takeaway only. The reprint entry for a paid table order comes with the table board BH02 and the table's order list (BL-045). Until then, a table order with lines still to prepare is reached through "Xem đơn" in the preparation queue, and every order through `/portal/sales/payment?order=<id>&receipt=1`. No code change. | Owner (Q21, raised by the browser checks) |
| D29 | Leaving the POS with unsent lines | The draft lives only in the POS page (BL-058 D3) and is not kept anywhere above it. When the draft has lines and the user opens BH05 or BH06 from the POS (the cart's "Mở màn thanh toán" of a locked order or "Xem biên lai" of a paid takeaway order, or the same buttons in the order detail dialog opened from the POS), a dialog in the style of BL-058 Behavior 7 asks first: "Còn N món chưa gửi", "Ở lại" (closes the dialog, nothing changes; the order detail dialog is shown again) and "Bỏ các món và tiếp tục" (clears the draft, then opens the page). An empty draft leaves at once. A locked order still reaches BH05 (D23), only through this question; an unlocked order with unsent lines keeps "Thanh toán" disabled (BH05 entry). The decision is `posExit` in `pos-view.ts`. Only a plain left click in the same tab is held for the question; a Ctrl/Cmd/Shift/Alt or middle click on the dialog's links opens the page in a new tab or window without asking, and this POS keeps its draft (`isPlainLeftClick`, PR #15 R6). | Owner (PR #15 review) |

## Backend gaps

| # | Topic | Temporary frontend value | Needed from the backend |
| --- | --- | --- | --- |
| G1 | Payment provider | Generic VietQR + webhook; fixture image | Provider choice (backlog BL-060), webhook signature scheme, whether the API returns a QR image or a payload, whether a QR expires, and the provider's name in the diagrams (C13). |
| G2 | Bank configuration | `accountLabel` from the fixture ("MB Bank · 0123456789 · CAFEINN") | Configuration keys for bank, account, holder and provider credentials (none in `CAU_HINH_HE_THONG`), the `PAYMENT_PROVIDER_NOT_CONFIGURED` check, and who edits them (BL-040 is paused). |
| G3 | Endpoints and DTOs | As proposed above | Paths, `PaymentSummary`, `Payment`, `Receipt`; collection and receipt code formats; surcharge labels (BL-058 G16). |
| G4 | Order "Cần đối soát" | `paymentState` from the fixture | `DON_HANG.trang_thai` has no such value. Derive it from the order's collections (recommended) or add an order state (C2). |
| G5 | Cancelled QR request | Fixture status `CANCELLED` | `GIAO_DICH.trang_thai` has no cancelled value. Add `DaHuy`, or delete the pending row (then a late transfer has nothing to match and must go to reconciliation by content) (C3). |
| G6 | Shift binding | Pending keeps its creating shift; confirmation rebinds to the open shift | `ma_ca` is NOT NULL from creation; confirm the rebind and the `NO_OPEN_SHIFT` reconciliation (C7, D19). |
| G7 | Amount integrity and idempotency | `expectedAmount` check; `requestId` | Lock order and sources in one transaction; `AMOUNT_CHANGED`; storage for processed `requestId`s (no ERD column). |
| G8 | Audit actions | — | Actions for QR creation, cash 4a, duplicate or late webhooks (UC-042 A09), recheck and cancel; none of them is in the action list. Also reconcile the count (46 in CL-02, 50 listed) (C12). |
| G9 | Receipt permission | `sales.manage` | UC-044 A02 mentions a "quyền phát hành"; confirm that no separate permission exists. |
| G10 | Receipt delivery | Print recorded on request; email through the backend | `RECEIPT_ISSUED` / `RECEIPT_REPRINTED` with `kenh`; storage or audit for a failed print or email (UC-044 A11, A15); email sending, its failure code, and whether the address is logged. |
| G11 | Discounts on receipts | Not shown | UC-044 includes "miễn/giảm"; there is no storage and no rule (C5). |
| G12 | Order writes during a pending QR | Order writes are refused with `PAYMENT_PENDING` while `AWAITING_BANK` (*fixture*) | Confirm (P17, D21), so that the amount in the QR stays equal to `due`. |
| G13 | Recheck | `POST /payments/:id/recheck` | Whether it exists, what it checks against (provider query or stored webhook), and who may run it. |
| G14 | Link from a pending or 4a collection to its order | The fixture stores `orderId` on the collection | `GIAO_DICH` has no order column and allocations only exist once settled. Store planned allocations, add an order reference, or match by `noi_dung` (transfer only; cash 4a has no content) (C6). |
| G15 | Late or duplicate transfers | P10 as proposed | Confirm that a new `bankTxnId` after settlement or cancellation goes to reconciliation instead of being ignored (C8). |

## Open questions

None. The owner answered Q1–Q20 on 2026-12-10; the answers are decisions D1, D4, D5, D7–D9, D12–D14, D17 and D19–D27 and rules P1, P10–P12, P15 and P17. Q21, raised by the browser checks, was answered with D28.

## Implementation plan

Status: **approved by the owner on 2026-12-10; implemented in commits 1–12 plus three fixes (see [Commits](#commits)).** The owner also decided:

1. Checkout while the rental's order is locked (QR pending or reconciliation): the room charge goes to a new open order.
2. Commit 3 changes the DTOs and updates the affected existing tests in the same commit; no optional fields.
3. The payment resolver slot on the room fixture state is accepted.
4. Payment translations live in their own files, `src/shared/i18n/locales/{vi,en}/payments.json`, loaded in `create-instance.ts` like `reports.json`. The files are created by the first UI commit (6); each UI commit adds its own keys, so no checked-out commit shows raw keys. The separate i18n commit is dropped; `orders` and `roomBookings` keys go with the commit that uses them. The vi/en parity test for `payments` is part of the test commit.
5. Logout removes `['private', 'payments']` in `portal-shell.tsx`. The existing gap that orders and room-booking caches are not removed at logout is recorded under [Risks and limits](#risks-and-limits-implementation) and left out of this PR.
6. An `IN_USE` rental has no `PAY`; early payment goes through the POS with `?rental`.

Baseline before any change, on `feat/payment-receipts` at `350ac58` with only this document added: `npm test` runs 277 tests, 277 pass.

### Next.js checks

Read in `node_modules/next/dist/docs/` (Next.js 16.4.6) before planning routes and layouts:

- `01-app/03-api-reference/04-functions/use-search-params.md`: a Client Component that calls `useSearchParams` should sit inside a `Suspense` boundary; on a prerendered route the production build fails without one ("Missing Suspense boundary with useSearchParams"), while development appears to work without it. The payment page reads `?order`, `?receipt` and `?from`, so `src/app/portal/sales/payment/page.tsx` wraps `PaymentPage` in `Suspense`, as `src/app/portal/sales/page.tsx` does today.
- `01-app/03-api-reference/03-file-conventions/layout.md` and `route-groups.md`: a layout wraps every segment below it; the root layout renders `<html>` and `<body>`; several root layouts cause full page loads between them. `/customer-display` therefore lives at `src/app/customer-display/page.tsx`: it gets the root layout (`AppProviders`: Mantine, TanStack Query, i18n, locale cookie) but not `src/app/portal/layout.tsx` (`PortalShell`). No second root layout and no route group are needed, so navigation stays client-side.
- `01-app/02-guides/single-page-applications.md` ("Rendering components only in the browser") and the prerendering notes of `use-search-params.md`: browser-only APIs must not change the first render. The root layout awaits `getLocale()`, which reads `cookies()`, so every route renders at request time (`next.config.ts` has no `cacheComponents`). The customer display renders its idle state on the server and in the first browser render and starts window messaging inside an effect, so hydration matches and neither `use(browser())` nor `next/dynamic` with `ssr: false` is needed. `window.open` and `window.print` run only in click handlers.
- `01-app/03-api-reference/04-functions/generate-metadata.md` (static `metadata`): both new pages export a `metadata` title; the portal layout's title template applies to the payment page only.

### Feature layout

One new feature, `src/features/payments` (D12). It owns its DTOs, fixture state, stores, API functions, hooks, pure view models and pages, and only reads orders and rentals.

| File | Responsibility | Commit |
| --- | --- | --- |
| `schemas/payment.schema.ts` | zod schemas and inferred types: `PaymentState`, `PaymentSummary`, `Payment` (refined: cash has `cashReceived ≥ amount` and `change = cashReceived − amount`; a transfer has neither), `QrInstruction`, `Receipt`, `PaymentResult`, `QrResult`, `ReceiptResult` | 2 |
| `schemas/customer-display.schema.ts` | `CustomerDisplaySnapshot` and the channel messages `{ type: 'snapshot', snapshot } \| { type: 'request' }`, parsed on receipt because another window is an untrusted boundary | 8 |
| `fixtures/payment.fixture.ts` | `paymentFixturePolicy` (poll 3 000 ms, email max 100, failing domain `@fail.test`, quick-amount steps), account label, the illustrative QR as an SVG data URL built in code, `readFixturePaymentFlag(getStorage)` (try/catch, like `readFixtureShiftOpen`), `seedPayments(pos, payments)` | 2 |
| `api/payment-fixture-state.ts` | `createPaymentFixtureState(pos)`: collections, allocations, receipts, code sequences (`GD`, `BL`), the one-shot 4a flag; installs the payment resolvers on the room state (see [Shared fixture state](#shared-fixture-state)) | 2 |
| `api/payment-store.ts` | `createPaymentStore(pos, payments)`: `getPaymentSummary`, `payCash`, `requestQr`, `getPayment`, `cancelPayment`, `recheckPayment` (P1–P8, P11–P15); `settle()` writes allocations and the order fields in one step | 2 |
| `api/bank-simulator.ts` | Fixture webhook handler `receiveTransfer(...)` applying P10, D19 and D20, and `simulateBankEvent(paymentId, kind)` for the demo menu (D9) | 2 |
| `api/payment-error.ts` | `PaymentError extends ApiError` with `due`, `summary`, `receiptId` | 2 |
| `fixture.ts` | Public fixture surface for the composition root only | 2 |
| `api/receipt-store.ts` | `createReceiptStore(pos, payments)`: `issueReceipt`, `getOrderReceipt` (R1–R6) | 4 |
| `api/payments.api.ts` | `getPaymentSummary`, `payCash`, `requestQr`, `getPayment`, `cancelPayment`, `recheckPayment`, `issueReceipt`, `getOrderReceipt`, `simulateBankEvent`, and `paymentDemoEnabled` (true while the functions call the fixture); each parses with zod and passes `signal` | 5 |
| `api/payments.queries.ts` | `paymentKeys`, query options, `paymentPollInterval(payment)`, `paymentErrorKey`, `paymentDataErrorCodes` | 5 |
| `hooks/use-payment-summary.ts`, `use-payment.ts`, `use-order-receipt.ts` | Query hooks; `usePayment` polls per D5 | 5 |
| `hooks/use-payment-mutations.ts` | `usePayCash`, `useRequestQr`, `useCancelPayment`, `useRecheckPayment`, `useSimulateBankEvent` | 5 |
| `hooks/use-issue-receipt.ts` | `useIssueReceipt` (one retry after a network error with the same `requestId`) | 5 |
| `payment-view.ts` | Pure: `parsePaymentEntry(params)` (`order`, `receipt`, `from`), `paymentPath`, `returnPath(entry, summary)`, `quickCashAmounts(due)` (D11), `parseCashInput(text)`, `changePreview(due, cash)`, `collectState(...)` → `{ disabled, reasonKey }`, `paymentStateKey`, `reconcileView(payment)` (title and footer by reason, D22), `receiptRows(receipt)` (R3), `validateReceiptEmail(text)` (R6) | 6 |
| `index.ts` | Public surface for other features: `paymentPath` only | 6 |
| `components/payment-page.tsx` | Composition: entry from the URL, header with state badge and "Màn khách", sources, collect panel or paid state, dialogs, display publisher | 6 |
| `components/payment-sources.tsx` | "Chi tiết đơn hàng" with item, surcharge and room rows and subtotals (P2) | 6 |
| `components/cash-payment-form.tsx` | Amount input, quick amounts, change preview, "Xác nhận thu tiền" (P4–P6) | 6 |
| `components/qr-payment-panel.tsx`, `bank-simulator-menu.tsx` | QR, content, amount, account, elapsed time, cancel (P8, P11, P12); fixture-only demo menu (D9) | 6 |
| `components/reconcile-dialog.tsx` | BH05Reconcile (P7, P15, D22) | 6 |
| `components/paid-state.tsx`, `payment-result-dialog.tsx` | Paid state (D16); BH06NewOrder (D26) | 6 |
| `components/payments.module.css` | Layout | 6 |
| `src/app/portal/sales/payment/page.tsx` | Static route, `Suspense` around `PaymentPage`, `metadata` | 6 |
| `components/receipt-dialog.tsx`, `receipt-document.tsx`, `receipt-email-form.tsx`, `receipt-print.module.css` | BH06 with channels (R1–R6); the document is also the print layout, `@media print` shows only it at 80 mm (D14) | 7 |
| `customer-display.ts` | Pure: channel name, `buildSnapshot({ summary, method, payment, qr })` (CD1–CD3), `idleSnapshot`, `displayStateKey` | 8 |
| `hooks/use-customer-display-publisher.ts`, `use-customer-display-snapshot.ts` | Publish from BH05 and answer `request`; subscribe on the display; both open and close the channel in an effect | 8 |
| `components/customer-display-page.tsx`, `customer-display-gate.tsx` | BH05Customer (CD1–CD3); session and `sales.manage` check without the portal shell | 8 |
| `src/app/customer-display/page.tsx` | Route outside the portal shell, `metadata`; renders `CustomerDisplayGate` | 8 |

The `?from` parameter (`pos`, `rental`, `detail`) only chooses the "Quay lại" target. Without it, the target is derived from the order: table and takeaway → the POS with that context; study room → the POS with `?rental`, or BH08 with BH10 open when the rental is checked out. It adds no server state.

### Shared fixture state

- The composition root stays `src/features/room-bookings/api/fixture-backend.ts`. After `createPosFixtureState` and `seedPosOrders`, it calls `createPaymentFixtureState(pos)` and `seedPayments(pos, payments)` from `src/features/payments/fixture.ts`, and spreads `createPaymentStore`, `createReceiptStore` and the bank simulator into the backend that `simulateRequest` receives. `resetFixtureBackend` keeps its signature, so every existing test still builds a fresh backend.
- **Payment resolvers.** `createFixtureState` (room state) gains a small mutable slot `payment: { stateOf(order), lockOf(orderId) }`. Its defaults reproduce today's behavior from `FixtureOrder.status` alone (`PAID` → `PAID`, `CANCELLED` → `CANCELLED`, otherwise `UNPAID`; never locked). `createPaymentFixtureState` replaces both functions. The order store and the rental store read only the slot, so neither imports the payments feature.
- **Settling an order** (cash success, webhook success, successful recheck) writes, in one synchronous step: the collection (`CONFIRMED`, receiving shift), its allocations (one for the items when `amounts.items > 0`, one per surcharge, one per rental of `order.rentalIds` with billing), then `FixtureOrder.status = 'PAID'` and `FixtureOrder.paidAmount = amounts.total`, read from the order store's own DTO. BH10 (`orderOf`, `isPaid`), `ORDER_UNPAID` (`paidAmount < orderTotal`), the preparation queue (which ignores payment) and BL-058 R7 (add-on after payment) therefore keep working without further changes. `itemsAmount` and `pendingItems` are not touched.
- **4a** stores the collection with `orderId` (fixture only, G14), status `NEEDS_RECONCILIATION`, no allocations, and leaves the order `OPEN`.
- **Order lock (P17).** The order store calls `lockOf(orderId)` in `placeOrder` (when it would reuse the order), `addOrderItems` and `changeOrderItem`, and throws `PAYMENT_PENDING` or `PAYMENT_NEEDS_RECONCILIATION`; `allowedActions` loses `ADD_ITEMS` and `CHANGE_ITEMS` while locked.
- **Rental store.** `orderOf` adds `paymentState`; `allowedActions` adds `PAY` for a `CHECKED_OUT` rental ended by checkout whose order is `OPEN` with a positive due. `attachToOrder` and `checkoutPreviewChargeView` treat a locked order like a paid one and start a new open order (decision point 1 in the reply to the owner; recorded here as proposed).
- **Shift.** Collections use `pos.shift.current`; "Ca 01" is formatted from its id. The demo kind "no open shift" sets `pos.shift.current = null` before delivering the transfer, and the demo menu then offers "Mở lại ca (demo)", which restores it, so the recheck path can be shown in one tab.
- **Idempotency.** Payment writes reuse `pos.processed` with a `payment:` prefix and store a copy of each response (BL-058 G5 pattern). A replayed `requestId` sent for another order is rejected (BL-058 G7).
- Delay, abort and clock follow `simulateRequest` and the injected `now`.

### Changes outside `src/features/payments`

| File | Change | Why |
| --- | --- | --- |
| `room-bookings/api/room-fixture-state.ts` | Payment resolver slot with status-based defaults | Shared state without a reverse import |
| `room-bookings/api/fixture-backend.ts` | Compose the payment state, stores and bank simulator; read the 4a flag | Composition root |
| `room-bookings/api/room-rental-store.ts` | `orderOf` adds `paymentState`; `allowedActions` adds `PAY`; `attachToOrder` skips a locked order | P17, D24 |
| `room-bookings/schemas/room-rental.schema.ts` | `rentalOrderSchema.paymentState`; `rentalActionSchema` gains `PAY` | Additive DTO change |
| `room-bookings/rental-view.ts` | `pay` enabled from `PAY`, hidden otherwise; `isPaid` and `comingSoonKey` removed (no other user); `checkoutPreviewChargeView` reuses the linked order only when it is `OPEN` and not locked | D24; BL-057 D8 ends |
| `room-bookings/components/staff/room-rental-dialog.tsx` | "Thanh toán" navigates to `paymentPath(order.id, 'rental')`; after a checkout whose rental allows `PAY`, the result shows "Thanh toán ngay" as the primary button | D24 |
| `room-bookings/components/staff/checkout-dialog.tsx` | No logic change; the confirm label comes from the restored translation | D24 |
| `room-bookings/fixture.ts` | Export the resolver slot type | Public fixture surface |
| `orders/schemas/order.schema.ts` | `orderPaymentStateSchema`; `Order.paymentState`; `orderActionSchema` gains `PAY` | Additive DTO change |
| `orders/api/order-store.ts` | DTO fields; P17 lock checks | P17, D21 |
| `orders/pos-view.ts` | `paymentStatusKey` → `paymentStateKey(order)` (`orders.paymentState.*`); `confirmState` gets the locked reasons | D23 |
| `orders/components/pos/order-panel.tsx` | "Thanh toán" enabled from `PAY`, disabled with "Gửi các món chưa gửi trước khi thanh toán" while the draft has lines; "Xem biên lai" on a paid order | BH05 entry |
| `orders/components/pos/pos-page.tsx` | Navigation callbacks for pay and receipt | BH05 entry |
| `orders/components/order-detail-dialog.tsx` | Footer "Thanh toán" / "Xem biên lai" (Figma BH04Detail); the payment row uses `paymentState` | D15 |
| `orders/index.ts` (new) | Public surface: `orderKeys`, `preparationKeys` (invalidation from payments) | Dependency rule |
| `orders/fixture.ts` | Also export the `PosFixtureState` type the payment fixture needs | Composition |
| `portal/components/portal-shell.tsx` | Logout also removes `['private', 'payments']` | Data-fetching guideline (private cache) |
| `src/shared/i18n/locales/{vi,en}/payments.json` (new), `src/shared/i18n/create-instance.ts` | New `payments` namespace in its own files, registered like `reports` (owner decision 4) | i18n |
| `src/shared/i18n/locales/{vi,en}/common.json` | `orders.paymentState.*`, `orders.apiErrors.PAYMENT_*`, `orders.pos.confirm.paymentPending/needsReconciliation`; `roomBookings.rental.buttons.checkOut` "Trả phòng và thanh toán", `roomBookings.rental.checkout.confirm` "Xác nhận trả và thanh toán" (Figma BH10Checkout), `roomBookings.rental.payNow`; `roomBookings.rental.comingSoon` removed | i18n, D24 |
| `docs/pos-and-preparation.md`, `docs/study-room-check-in-out.md` | One-line cross-references: BL-058 D1, D21 and Behavior 8, BL-057 D5 and D8 now point here | Doc consistency |

The customer display gate uses the public `sessionQuery` (`features/auth/api/auth.api.ts`) and `canAccessSection(session, 'sales')` (`features/portal/portal-navigation.ts`): no session → `/login`; no `sales.manage` → the existing "FORBIDDEN" text; otherwise the page, without navigation chrome. Feature dependencies: payments → orders (`index.ts`), room-bookings (`roomRentalKeys`, `simulateRequest`), auth and portal (public functions); orders and room-bookings → payments `index.ts` (`paymentPath`) only. No dependency is added.

### Query keys, hooks and invalidation

| Key | Value | Cache |
| --- | --- | --- |
| `paymentKeys.all` | `['private', 'payments']` | — |
| `paymentKeys.summary(orderId)` | `['private', 'payments', 'summary', orderId]` | `staleTime` 0; refetch every 10 s while visible (items may change from another device) |
| `paymentKeys.payment(id)` | `['private', 'payments', 'detail', id]` | `refetchInterval: paymentPollInterval` → 3 000 ms while `status === 'PENDING'`, otherwise `false`; `refetchIntervalInBackground: true` (D5); polling ends when BH05 unmounts (no observer) |
| `paymentKeys.receipt(orderId)` | `['private', 'payments', 'receipt', orderId]` | `staleTime` 60 s; a receipt never changes after issue |

When a polled payment leaves `PENDING`, `PaymentPage` (an effect keyed on the status change) puts the returned `summary` into `summary(orderId)`, invalidates `orderKeys.all` and `roomRentalKeys.all`, and opens BH06 or BH05Reconcile.

Mutations (no optimistic updates; one `requestId` per user action, reused for its retry):

| Hook | On success | On error |
| --- | --- | --- |
| `usePayCash`, `useRequestQr`, `useCancelPayment`, `useRecheckPayment` | Put `summary` into `summary(orderId)` and the payment into `payment(id)`; invalidate `orderKeys.all` (cart, order detail, contexts), `roomRentalKeys.all` (BH10 `ORDER_UNPAID`, `PAY`), `paymentKeys.receipt(orderId)` | `AMOUNT_CHANGED` → put the error's summary into `summary(orderId)`; `SHIFT_NOT_OPEN` → invalidate `summary` and `orderKeys.shift`; `PAYMENT_PENDING`, `PAYMENT_NEEDS_RECONCILIATION`, `ORDER_ALREADY_PAID`, `PAYMENT_ALREADY_SETTLED`, `PAYMENT_NOT_RECHECKABLE` → invalidate `summary` and `payment`. No retry. |
| `useIssueReceipt` | Put the receipt into `receipt(orderId)` | `EMAIL_DELIVERY_FAILED` keeps the form and the address; retry once after a network error with the same `requestId` |
| `useSimulateBankEvent` (fixture only) | Invalidate `payment(id)` and `summary(orderId)` | Shown inside the demo frame |

The collect, QR, cancel and recheck buttons use a synchronous ref guard, so a double click sends one request (BL-058 commit 10 pattern). Refetches after mutations are started and not awaited.

### Commits

Each commit keeps `npm run lint`, `npm run typecheck` and `npm test` green; each is checked out in a temporary worktree before the PR, as in BL-058.

1. `docs(payments): add payment and receipts specification (BL-060, BL-061)`: this document (spec and plan).
2. `feat(payments): add payment DTOs, fixture state, payment store and bank simulator (BL-060)`: schemas, fixture policy and seed, payment state with resolvers, payment store, bank simulator, error class, composition-root wiring, and the room-state resolver slot (defaults only, so nothing else changes).
3. `feat(orders): expose payment state and lock orders while a payment is in flight (BL-060)`: `Order.paymentState`, `PAY` and P17 in the order store; `RoomRental.order.paymentState`, `PAY` and the `attachToOrder` lock in the rental store; the existing-test updates of this commit (table below).
4. `feat(payments): issue and reprint receipts in the payment store (BL-061)`
5. `feat(payments): add payment API functions, query keys and hooks (BL-060, BL-061)`
6. `feat(payments): add payment screen with cash, QR and reconciliation (BL-060)`: BH05, BH05Reconcile, paid state, BH06NewOrder, demo menu, route.
7. `feat(payments): add receipt dialog with print and email (BL-061)`
8. `feat(payments): add read-only customer display (BL-061)`
9. `feat(pos): open payment and receipts from the cart and the order detail (BL-060)`, with the `pos-view` and `orders-i18n` test updates.
10. `feat(room-bookings): pay a checked-out rental from BH10 (BL-060)`, with the `rental-view` and `room-booking-i18n` test updates.
11. `test(payments): add payment, webhook, receipt, view-model, display, API and i18n tests (BL-060, BL-061)`
12. `docs(payments): record payment status, verification and cross-references (BL-060, BL-061)`

The browser checks found three bugs, fixed before commit 12 in separate commits, each with a unit test: `fix(payments): keep watching a QR request after the summary drops it (BL-060)`, `fix(payments): title a transfer receipt "Biên lai chuyển khoản" (BL-061)` and `fix(payments): return the customer display to idle when the BH05 tab closes (BL-061)`.

Tests are written before the code they cover (TDD). Apart from the updates that a behavior change forces into commits 3, 9 and 10, they are committed together in commit 11, following PRs #8, #9 and #13. Translations go with the commit that uses them (owner decision 4): `payments.json` is created in commit 6 and extended in commits 7 and 8; `orders.*` and `roomBookings.*` keys go with commits 3, 9 and 10.

### Unit tests (`node --test tests/*.test.ts`)

Store tests use an injected clock, `resetFixtureBackend(now)` or the store factories directly, and `TZ=America/Los_Angeles`, like the BL-057/058 store tests. "Unchanged" means a JSON dump of the fixture state is equal before and after.

| File | Cases |
| --- | --- |
| `tests/payment-store.test.ts` | **P1:** no shift → `SHIFT_NOT_OPEN` for cash and QR, unchanged, while the summary still loads; paid → `ORDER_ALREADY_PAID`; cancelled → `ORDER_CANCELLED`; `due = 0` → `NOTHING_TO_COLLECT`; a pending QR blocks cash and a second QR (`PAYMENT_PENDING`); reconciliation blocks both (`PAYMENT_NEEDS_RECONCILIATION`). **P2:** items `(quantity − cancelled) × price`, surcharges, room charges of two rentals after a transfer (CL-30), `due = total − paid`. **P3/P5:** `cashReceived < due` → `CASH_INSUFFICIENT` with `due`, unchanged; non-integer or negative → `VALIDATION_ERROR`; `cashReceived = due` → change 0. **P4:** an item added after the summary → `AMOUNT_CHANGED` with the new summary, unchanged. **P6:** one `CONFIRMED` cash collection of `due`, `change = cashReceived − due`, current shift, allocations (items, each surcharge, each rental), order `PAID`, `paidAmount = total`; a repeated `requestId` returns the stored response and writes nothing; the same id for another order is rejected. **P7:** the 4a flag gives `NEEDS_RECONCILIATION` with the shift kept, no allocation, order `OPEN`, `paymentState = NEEDS_RECONCILIATION`; the flag is used once. **P8:** one `PENDING` collection of `due` with the creating shift, a content containing the order code and a QR image; the same `requestId` → the same collection. **P9:** the store exposes no operation that confirms a transfer; only the bank simulator does. **P12:** cancel → `CANCELLED`, then cash is allowed; cancel after confirmation or reconciliation → `PAYMENT_ALREADY_SETTLED`. **P15:** recheck of a 4a collection settles the order once, on the same collection; a second recheck or a recheck of a mismatch → `PAYMENT_NOT_RECHECKABLE`, unchanged; recheck of `NO_OPEN_SHIFT` without a shift → `SHIFT_NOT_OPEN`, with a shift → settles on it. |
| `tests/payment-webhook.test.ts` | **P10:** exact amount and content → `CONFIRMED`, `bankReference` stored, order `PAID`; the same `bankTxnId` again → nothing changes; a different amount → `AMOUNT_MISMATCH` with `reportedAmount`, order `OPEN`; unknown content → `REFERENCE_MISMATCH`; invalid signature → `SOURCE_INVALID`; order update fails → `ORDER_UPDATE_FAILED` (P7). **D19/D20:** a new transfer after cancel → `LATE_PAYMENT`, order unchanged; a new transfer after a cash payment → `LATE_PAYMENT`, order stays `PAID`, `paidAmount` unchanged; a valid transfer with no open shift → `NO_OPEN_SHIFT`, bound to the creating shift. **P13:** a QR created in shift 1 and confirmed after shift 2 opened is bound to shift 2; a confirmed collection's shift never changes afterwards. **Policy check:** after every scenario, each order has at most one `CONFIRMED` collection, and every simulated transfer ends `CONFIRMED` or `NEEDS_RECONCILIATION` ("no money goes untraced"). |
| `tests/receipt-store.test.ts` | **R1:** pending, reconciliation, cancelled or no collection → `RECEIPT_NOT_ALLOWED`, unchanged. **R2:** the first `VIEW` creates `BL001` with `firstIssue: true`; `PRINT`, `EMAIL` and another `VIEW` return the same receipt with `firstIssue: false`; collections, allocations, receipts and every amount are unchanged by a reprint ("a reprint creates no new collection"); a repeated `requestId` returns the stored response. **R3:** sources, subtotals, method, amount received, change (cash) or bank reference (transfer), shift and issue time. **R4/R6:** `@fail.test` → `EMAIL_DELIVERY_FAILED` with `receiptId`, the receipt kept; a retry with another address succeeds; an invalid or too long address → `INVALID_EMAIL`. **R5:** `PRINT` is recorded as a reprint channel. `getOrderReceipt` reads without issuing. |
| `tests/payment-order-link.test.ts` | **P14:** after paying a checked-out rental's order, `readyBlockers` lose `ORDER_UNPAID`, `CONFIRM_READY` appears only when no other blocker remains, and the rental is not ready by itself; a paid order with pending lines stays in the preparation queue, and preparing never changes payment. **P16:** an add-on after payment creates a new order. **P17:** while `AWAITING_BANK` or `NEEDS_RECONCILIATION`, place (reusing the order), add and change are refused with the payment code, unchanged; `allowedActions` loses `ADD_ITEMS` and `CHANGE_ITEMS`. **DTOs:** `Order.paymentState` per state; `PAY` only for `OPEN` with `due > 0`; `RoomRental.allowedActions` has `PAY` only for a checked-out, unpaid rental ended by checkout, never for a moved-from rental. **Checkout while locked:** the room charge goes to a new open order and the locked order's amounts are unchanged. |
| `tests/payment-view.test.ts` | `quickCashAmounts` (D11) for 70 000, 175 000, 230 000, 480 000 and a due above every step; `parseCashInput` (separators, empty, letters, leading zeros); `changePreview` (below due → null); `collectState` reasons (no shift, empty or short amount, pending QR, reconciliation, request running); `paymentStateKey` for every state; `reconcileView` title and footer per reason (recheck only for `ORDER_UPDATE_FAILED` and `NO_OPEN_SHIFT`, D22); `receiptRows` for cash and transfer, with the internal-receipt line and no discount line (R3); `validateReceiptEmail` (R6); `parsePaymentEntry` and `returnPath` for table, room in use, checked-out room, takeaway and each `from`; `paymentPollInterval` (3 000 while `PENDING`, `false` otherwise, D5). |
| `tests/customer-display.test.ts` | **CD2:** `buildSnapshot` for `IDLE`, `UNPAID` (cash), `UNPAID` (transfer before the QR), `AWAITING_BANK` (with QR), `PAID`, `NEEDS_RECONCILIATION`; room rows and surcharges become `extras`. **CD3:** no shift, staff, collection code, bank reference, reason, cash received or change at any depth of any snapshot. **CD1:** the snapshot is data only, with no action field. Message parsing rejects unknown types, wrong versions and malformed data. A display request receives the latest snapshot from its opener, including after a reload. |
| `tests/payment-schema.test.ts` | DTOs parse; cash with `cashReceived < amount` or a wrong `change` fails; a transfer with `cashReceived` fails; unknown status or reason fails; contract drift fails. |
| `tests/payment-api.test.ts` | API functions through `resetFixtureBackend` honor `AbortSignal`; query keys are private and include every input; the payment query uses `paymentPollInterval` with background polling on; error codes map to `payments.apiErrors.*`; `readFixturePaymentFlag`: `"fail-after-collect"` → on and cleared after use, missing → off, throwing storage → off. |
| `tests/payments-i18n.test.ts` | vi/en parity for `payments`; every literal `payments.*` key used in the feature exists; every payment state, reconcile reason, display state and API error key exists in both languages. |

**Existing tests that must change.** All other existing tests pass unchanged.

| File and lines | Change | Why | Commit |
| --- | --- | --- | --- |
| `tests/order-schema.test.ts:18` | The sample order gains `paymentState: 'UNPAID'` | `Order.paymentState` is required | 3 |
| `tests/room-rental-schema.test.ts:41` | The sample rental order gains `paymentState: 'UNPAID'` | `RoomRental.order.paymentState` is required | 3 |
| `tests/room-rental-schema.test.ts:76` | The unknown-action probe uses `'REFUND'` instead of `'PAY'` | `PAY` becomes a valid rental action | 3 |
| `tests/room-rental-store.test.ts:194, 239, 525` | `['CHECK_OUT']` → `['CHECK_OUT', 'PAY']` for checked-out unpaid rentals | The rental store adds `PAY` | 3 |
| `tests/rental-view.test.ts:20, 25, 142` | The order objects gain `paymentState` (`'UNPAID'`, `'PAID'`, `'PAID'`) | Typecheck of the `Rental` type | 3 |
| `tests/rental-view.test.ts:23` | `checkedOut.allowedActions` gains `'PAY'` | The store now sends it | 10 |
| `tests/rental-view.test.ts:5, 44–45` | Drop the `comingSoonKey` import; title "(coming soon)" → "(BL-060)"; `['pay', true, comingSoonKey]` → `['pay', false, null]` | "Thanh toán" is enabled (D24) | 10 |
| `tests/room-booking-i18n.test.ts:7, 45` | Drop `comingSoonKey` from the import and the key list | The key and its translation are removed | 10 |
| `tests/pos-view.test.ts:130, 139` | The orders passed to `confirmState` gain `paymentState` | New locked reasons (D23) | 9 |
| `tests/orders-i18n.test.ts:6, 51, 64–65` | `paymentStatusKey` → `paymentStateKey` over `orderPaymentStateSchema.options`; the `confirmState` orders gain `paymentState` | Label from `paymentState` | 9 |

The alternative, optional new fields that default to the old behavior, would keep these tests untouched but leave a DTO shape the backend would never send; it is not proposed (same reasoning as BL-058's `rental-view` change).

### Browser checks

Dev server, headless Edge driven by a temporary Playwright install outside the repository (not added to `package.json` or `package-lock.json`), 1280×800, clock installed as in BL-057/058, `GET /auth/session` answered by `page.route` with `sales.manage`. The customer display runs in a second page of the same browser context.

1. **Table, cash.** B01 (surcharge, 175.000 ₫) → "Thanh toán" → 200.000 → "Tiền trả lại 25.000 ₫" → "Xác nhận thu tiền" → BH06 "Biên lai BL001 · Ca 01"; the cart shows "Đã thanh toán"; a double click collects once.
2. **Cash rejected.** 150.000 → disabled with the reason; an item added from another tab between summary and confirm → the changed-amount message and the new due.
3. **QR success.** "Chuyển khoản QR" → "Tạo mã QR" → QR, content, amount, "Chờ ngân hàng xác nhận" → demo "Chuyển đúng số tiền" → BH06 "Biên lai chuyển khoản" within 3 s, without a reload.
4. **QR wrong amount.** → BH05Reconcile "Số tiền chuyển không khớp", no recheck button; the order stays unpaid and refuses cash and items.
5. **QR duplicate.** After a success, "Gửi lại webhook" → nothing changes (one collection, the same receipt).
6. **4a.** Cash with the 4a flag, and QR with "Ghi thu nhưng cập nhật đơn lỗi" → BH05Reconcile "Khoản thu đã ghi nhận" with "GD…" and the shift; cash and QR refused; "Kiểm tra lại giao dịch" → paid, still one collection.
7. **Late transfer.** Cancel a QR, pay cash, then "Chuyển khoản đến muộn" → the order stays paid; the reconciliation shows `LATE_PAYMENT`; the cash collection is unchanged.
8. **No shift at webhook.** "Đóng ca rồi chuyển" → reconciliation `NO_OPEN_SHIFT`; recheck refused; "Mở lại ca (demo)" → recheck settles on the open shift.
9. **Cancel QR.** "Hủy và quay lại" → back to the methods, cash works; cancel after a demo success → the already-settled message.
10. **Takeaway.** POS "Mang đi" → confirm → "Thanh toán" → cash → BH06NewOrder → "Theo dõi chế biến" still shows the order pending; "Đơn mang đi mới".
11. **BH10.** A checked-out unpaid rental → "Thanh toán" (and "Thanh toán ngay" right after a checkout) → BH05 with room rows → cash → back to BH08 with BH10 → "Đã thu · Chờ sẵn sàng" → "Xác nhận phòng sẵn sàng" only when no item is pending.
12. **Receipt channels.** View (first issue); "In biên lai" (print preview shows only the receipt); "Gửi email" to `a@fail.test` → error and "Thực hiện lại" with the address kept → another address → sent.
13. **Reprint.** "Xem biên lai" from the cart, the order detail and BH10 → the same `BL…`; the fixture's collection count is unchanged.
14. **Customer display.** "Màn khách" opens the window: idle → order lines with the cash message → QR with content while pending → "Đã thanh toán"; reconciliation shows only "Vui lòng chờ nhân viên kiểm tra"; no control, no shift or reference anywhere. With the BH05 page hidden (page in the background, `visibilityState` `hidden`), a demo success still reaches the display within the poll interval.
15. **No shift.** Shift flag "closed" → BH05 warning, both methods disabled, the summary loads; the display still follows BH05.
16. **Order lock.** While a QR is pending, the cart shows "Đơn đang chờ thanh toán" and confirm and line changes are disabled.
17. **Locale and theme.** Vietnamese and English, Light and Dark, for BH05, BH06, BH05Reconcile and the display; no overflow; no console errors besides the pre-existing missing `favicon.ico`; BL-055–059 regression (BH08, BH10, POS, preparation).

### Verification

Run on `feat/payment-receipts` on 2026-12-10.

**Commands.** `npm run lint`, `npm run typecheck` and `npm test` after every commit (the pre-commit hook also runs `npm run lint`; no hook was skipped). `npm run build` with no dev server running: it passes and lists `/portal/sales/payment` and `/customer-display` (both dynamic, like every route, because the root layout reads the locale cookie).

**Tests.** Baseline 277 (at `350ac58`). After the test commit: 334. After the three fixes found by the browser checks: 337, all passing (60 new tests).

**Every commit in a temporary worktree.** One worktree at a time, `node_modules` linked from the main checkout, removed before the next one:

| Commit | Lint | Typecheck | Tests |
| --- | --- | --- | --- |
| `769ee36` docs: specification | ok | ok | 277 / 277 |
| `dcb31f8` DTOs, fixture state, payment store, bank simulator | ok | ok | 277 / 277 |
| `7e1a815` orders: payment state and lock | ok | ok | 277 / 277 |
| `6953764` receipts in the store | ok | ok | 277 / 277 |
| `b2aa655` API, query keys, hooks | ok | ok | 277 / 277 |
| `2c8d167` BH05 | ok | ok | 277 / 277 |
| `10ebe5f` BH06 | ok | ok | 277 / 277 |
| `3729522` customer display | ok | ok | 277 / 277 |
| `8a58341` POS | ok | ok | 277 / 277 |
| `faf4dce` BH10 | ok | ok | 277 / 277 |
| `e700ba0` tests | ok | ok | 334 / 334 |
| `c4fb6d5` fix: keep watching a settled QR request | ok | ok | 335 / 335 |
| `100b7ab` fix: transfer receipt title | ok | ok | 336 / 336 |
| `4b9c409` fix: display idle when BH05 closes | ok | ok | 337 / 337 |

The new payment tests are committed in `e700ba0`, so commits 2–10 run the 277 existing tests (with the updates of commits 3, 9 and 10). Each new test file was run against the code it covers before that code was committed.

**Browser checks.** Dev server on port 3100, one headless Edge (Playwright installed temporarily outside the repository, not in `package.json` or `package-lock.json`), 1280×800, clock installed at 2026-12-10 10:10 (Vietnam), `GET /auth/session` answered by `page.route` with `sales.manage`. Each scenario runs in a fresh browser context, so it starts from the seeded fixture, and moves between pages by clicks and Back (a reload resets the per-tab fixture). Screenshots are in the local, uncommitted folder `.claude/screenshots/BL-060-061/`. The final run passed 17 of 17; the first runs found the three bugs fixed in `c4fb6d5`, `100b7ab` and `4b9c409` (see [Deviations](#deviations)).

| # | Scenario | Result | What was checked |
| --- | --- | --- | --- |
| 1 | Table, cash | Pass | B01 with the acoustic surcharge (the seed's B01 is 210.000 ₫, not the spec's 175.000 ₫); 250.000 → "Tiền trả lại 40.000 ₫"; a double click on "Xác nhận thu tiền" collects once, no error; BH06 "Biên lai BL002 · Ca 01" (BL001 is the seeded paid order's receipt); the reprint shows the same code and BH05 shows one collection of 210.000 ₫. The cart then offers the next order (P16), see Deviations. |
| 2 | Cash rejected | Pass, partly | 100.000 → confirm disabled with "Số tiền khách đưa chưa đủ."; "12ab" is flagged. The changed-amount case from another tab cannot be reproduced: each tab has its own fixture. `AMOUNT_CHANGED` is covered by the P4 unit test. |
| 3 | QR success | Pass | QR image, "CAFEINN DH004 GD…", amount; demo "Chuyển đúng số tiền" → BH06 "Biên lai chuyển khoản" with the bank reference within one poll (3 s), same URL, no reload. |
| 4 | QR wrong amount | Pass | BH05Reconcile "Số tiền chuyển không khớp" with "Ngân hàng báo", no recheck; BH05 offers no cash or QR action; the POS cart shows "Đơn cần đối soát" and confirm is disabled. |
| 5 | Duplicate webhook | Pass | After a success, "Gửi lại webhook" → still paid, no reconciliation, one collection of 129.000 ₫, the same receipt code. |
| 6 | 4a | Pass | Cash with the `fail-after-collect` flag → "Khoản thu đã ghi nhận" with GD…, "Ca 01", "Chưa đồng bộ"; cash and QR refused; recheck → BH06, one collection. QR with "Ghi thu nhưng cập nhật đơn lỗi" → "Khoản chuyển tiền đã thành công" → recheck → "Biên lai chuyển khoản". |
| 7 | Late transfer | Pass | Cancel QR, pay cash, "Chuyển khoản đến muộn" → "Chuyển khoản đến sau khi đơn đã xử lý" with no recheck; the order stays paid and the cash collection is unchanged. |
| 8 | No shift at the webhook | Pass | "Đóng ca rồi chuyển" → "Chuyển khoản đến khi chưa mở ca"; recheck refused with "Chưa mở ca quầy…"; "Mở lại ca (demo)" → recheck settles on "Ca 02". |
| 9 | Cancel QR | Pass | "Hủy và quay lại" → "Đã hủy mã QR GD…", "Tạo mã QR" offered again, cash works; a cancel sent right after a demo success → "Giao dịch đã được xử lý." |
| 10 | Takeaway | Pass | POS `?new=takeaway` → item → "Xác nhận đơn" → "Thanh toán" → cash → BH06NewOrder "Mang đi" → "Theo dõi chế biến" shows the order still pending; "Đơn mang đi mới" opens an empty takeaway cart without the context dialog. |
| 11 | BH10 | Pass | P04 (checked out, unpaid) → "Thanh toán" → BH05 with the room row → cash → back to BH08 with BH10 "Đã thu · Chờ sẵn sàng", ready enabled (no item pending). P02: "Trả phòng và thanh toán" → "Xác nhận trả và thanh toán" → "Thanh toán ngay" → paid; ready stays disabled because items are pending. |
| 12 | Receipt channels | Pass | First issue on opening; "In biên lai" → "Đã ghi nhận lần in BL…", then the browser print (stubbed, called once); print media shows only the receipt at 80 mm; email to `a@fail.test` → "Không gửi được email biên lai." with the address kept → another address → "Đã gửi biên lai tới …". |
| 13 | Reprint | Pass | B04: the order detail opened from the preparation queue → "Xem biên lai" → the same code; one collection. Takeaway: the cart of the paid order → the same code. BH10 of the paid P04 → "Xem biên lai" → the same code. The table cart is not an entry point after payment (P16, see Deviations). |
| 14 | Customer display | Pass | "Màn khách" opens the window; cash message → QR with content → with BH05 marked hidden (`visibilityState` `hidden`) a demo success reaches the display ("Cảm ơn quý khách") within one poll; no control, shift, reference, staff name or cash field; the 4a order shows only "Vui lòng chờ nhân viên kiểm tra"; closing BH05 returns the display to "Xin chào quý khách". |
| 15 | No shift | Pass | Shift flag `closed` → warning, summary loads, cash and "Tạo mã QR" disabled; the display shows the order. |
| 16 | Order lock | Pass | With a pending QR the cart shows "Đơn đang chờ thanh toán…", confirm stays disabled with a draft line, sent lines have no change controls, "Mở màn thanh toán" leads to BH05. |
| 17 | Locale and theme | Pass | vi/en × light/dark for BH05, the display, BH06 and BH05Reconcile: no horizontal overflow, no Vietnamese UI text on the English BH05Reconcile (only data such as item names and the shift code "Ca 01"); BL-055–059 regression: BH08, POS, preparation queue and BH10 render without overflow. No console errors in any scenario (the missing `favicon.ico` is ignored as before). |

**Not checked.**
- `AMOUNT_CHANGED` with a second tab (per-tab fixture; unit test only).
- Real printing: only print media emulation; `window.print` was stubbed in the headless browser.
- Long background periods: the hidden-tab check lasted a few seconds, so Chromium's timer throttling after minutes in the background (see Risks) was not exercised.
- Screen readers and keyboard-only use beyond the dialogs' autofocus; no accessibility audit tool was run.
- Real backend, bank, printer and email: everything runs on the fixture.
- The browser checks above ran on the code of `4b9c409` (recorded in `13d2aea`; `954b0b8` changed only an eslint comment); earlier commits were checked by lint, typecheck and tests only. Later runs are listed under [Review follow-up](#review-follow-up-pr-15).

### Deviations

Differences from this plan, with the reason.

**Plan details that did not match the code**
- Existing test lines: the sample order status of `tests/order-schema.test.ts` is on line 13, not 18; `tests/room-rental-store.test.ts` lines 195 and 238 also compare the whole rental order and gained `paymentState: 'UNPAID'` (commit 3).
- `simulateBankEvent` takes `(orderId, event)`, not `(paymentId, event)`: the demo "late transfer" must target a request that is already cancelled or settled, which the summary no longer exposes, so the fixture picks the order's latest QR request.
- `rentalStatusKey` keeps `isPaid`; the plan assumed it had no other user. Only the pay button follows `PAY`.
- `checkoutPreviewChargeView` changed in commit 3, with the store change it mirrors, not in commit 10.
- `src/features/orders/index.ts` (public `orderKeys`, `preparationKeys`, later `orderQueryOptions`) was added in commit 5, when payments first needed the keys.
- `?from` values are `pos`, `rental` and `preparation` instead of `pos`, `rental` and `detail`. The order detail dialog opens from the POS and from the preparation queue, and "Quay lại" must lead back to the one it came from; `detail` could not tell them apart. The dialog takes `from`.

**Implementation choices**
- BH05 success on a table or room order opens BH06 directly (D8), with no separate toast. Closing a BH06 opened by a collection or a `?receipt=1` link returns to the entry context; closing one opened from the paid state or BH06NewOrder only closes it.
- The BH06 `VIEW` issue runs as an abortable query, not a mutation, so that closing BH06 before it loads aborts the request and issues nothing (D8).
- Printing uses a separate, hidden copy of the receipt rendered through a portal. Mantine's modal content is transformed and its portals share one container, so the visible dialog copy could not be isolated for print.
- "Khách đã rời · Kết thúc bàn" and "Đề nghị điều chỉnh" carried "· Sắp ra mắt" in the label, as on BH05Reconcile, not in a tooltip. *Both are enabled now (BL-045, BL-062); see [Cancellation, refunds and cashier shifts](refunds-and-shifts.md).*
- BH06's "Bàn còn khách" block adds "Đã phục vụ đủ món…" from the order's `preparation.pendingUnits` (P14), read with the order query.
- The locked POS cart labels its button "Mở màn thanh toán" instead of "Thanh toán", so the link to BH05 (D23) reads as finishing the payment in flight.
- BH10 of a paid rental gets "Xem biên lai" (D15 lists it as a reprint entry point; the commit-10 file table named only "Thanh toán"). It is added in the dialog, not in `rentalDialogButtons`, so the existing view-model tests are unchanged.
- "Đơn mang đi mới" on BH06NewOrder links to `/portal/sales?new=takeaway`; the POS opens an empty takeaway draft for it (commit 9).
- With no shift and an order blocker at once, the summary lists the order blockers before `SHIFT_NOT_OPEN`; BH05 shows the first.
- The customer display's transfer content contains the collection code (`CAFEINN DH004 GD004`), as fixed by the transfer-content format of this plan; CD3 is checked on every other field.
- `orders.comingSoon` stays in `common.json` (no longer used by the POS); `roomBookings.rental.comingSoon` was removed as planned.
- Process: in commits 2–5 some store code was written before its test file; every test file was run against that code before the code was committed.

**Found by the browser checks and fixed in separate commits**
- `c4fb6d5` `fix(payments): keep watching a QR request after the summary drops it`. When the summary refreshed before the 3 s poll (the 10 s refresh or a demo event), BH05 stopped polling the request that had just settled, so neither BH06 nor BH05Reconcile opened (scenarios 3, 6, 8). BH05 now keeps the last watched collection (`watchedPaymentId`, unit test added).
- `100b7ab` `fix(payments): title a transfer receipt "Biên lai chuyển khoản"`. BH06 used "Biên lai" for every receipt; Figma BH06QR titles a transfer receipt "Biên lai chuyển khoản" (`receiptTitleKey`, unit test added).
- `4b9c409` `fix(payments): return the customer display to idle when the BH05 tab closes`. Closing the tab skips React cleanup, so the display kept the last order (CD2). The publisher, now `createDisplayPublisher` outside the hook, also sends idle on `pagehide` and republishes on `pageshow` (unit test added).

**Checks whose expected result differs from the rules**
- Scenario 1 expected the cart to show the paid order, and D15 names "the POS cart of a paid order" as a reprint entry. After payment, a table or room cart offers the next order (P16, BL-058 R7), so only a takeaway cart (`?order=`) still shows its paid order with "Xem biên lai". A paid table or room order is reached through BH05 (Back, or a `?receipt=1` link), the order detail from the preparation queue while it has pending lines, or BH10. A paid table order with every line prepared therefore has no entry point in the POS. The owner accepted this until BL-045 (D28); no code change.

### Risks and limits (implementation)

- A BH05 opened before a change of the order (for example before a checkout adds the room charge) shows the cached summary for a moment while it refetches; a collection sent in that moment is refused with `AMOUNT_CHANGED` and the new summary is shown (P4), so nothing wrong is collected.
- The shift code ("Ca 01") is server data and is not translated in English.
- Background polling is subject to browser timer throttling: Chromium runs timers in hidden tabs at most about once per second and, after several minutes hidden, about once per minute. The display can therefore lag by up to a minute when the BH05 tab has been in the background for a long time. Without a push channel this cannot be removed; the browser check covers a short hidden period only.
- A full reload gives the cashier tab a new display source. Click "Màn khách" again to reconnect the display.
- Existing gap since BL-058, out of scope: leaving the POS by the side menu (or any link outside the cart and the order detail dialog) still drops the unsent draft without asking. D29 covers only the ways into BH05 and BH06.
- Existing gap, out of scope: logout removes only employee, report, audit-log, menu and now payment queries; orders (`['private', 'orders']`, preparation) and room bookings/rentals stay in the cache until reload, so a second user on the same tab could briefly see the previous user's cached data. Fix in a separate PR.
- The display checks the session when it opens; a logout in the staff window does not close it (separate window, separate query cache). It shows only non-sensitive order data (CD3).
- The fixture keeps a pending or 4a collection's `orderId`, which the ERD cannot store (G14); the HTTP version depends on the backend's answer.
- The bank simulator runs in the BH05 tab's fixture, so real webhook timing, signatures and concurrency are not reproduced; idempotency is tested by repeating ids.
- Browser printing cannot report printer errors (R5); the print layout is checked in print preview only.
- There is no DOM test environment; UI behavior is covered by pure view functions and browser checks.
- No Figma screenshots were available; several states have no frame and use the spec's wording.
- The fixture-only two-way dependency between `room-bookings` (composition root) and the features it composes (`orders`, now `payments`) remains and disappears with the HTTP adapters.

## Review follow-up (PR #15)

Changes after the CodeRabbit review and the SonarQube quality gate of PR #15 (Reliability E), approved by the owner on 2026-12-10. Each point was checked on the code and reproduced first (a failing unit test, a browser check, or both). Every commit passes lint, typecheck and the unit tests.

| Review point | Change | Commit |
| --- | --- | --- |
| Sonar (Reliability, gate): `@page { size: 80mm auto }` is invalid; the browser dropped the declaration | `size: auto` with the receipt kept 72 mm wide; R5 and D14 say the printer must be set to 80 mm roll paper; a test checks the `@page` size against the CSS grammar | `fix(payments): use a valid @page size for the receipt print (BL-061)` |
| Sonar (Reliability, gate): the email regex `/^[^\s@]+@[^\s@]+\.[^\s@]+$/` was duplicated in `receipt-store.ts` and `payment-view.ts` and can backtrack | One `isEmailAddress` (`email-address.ts`) with string scans and the same rule; tests for valid and invalid addresses and 10,000-character inputs | `fix(payments): check receipt email addresses in linear time with one shared rule (BL-061)` |
| CodeRabbit (major): `summaryOf` took the newest pending or reconciliation record as the active collection. A late transfer after a 4a collection hid it (no recheck, order locked for good); a late transfer for a cancelled QR replaced a newer pending QR (BH05 lost the QR and "Hủy và quay lại") | A pending QR is always `activePayment`; otherwise a recheckable collection comes first. `PaymentSummary.unresolvedPayments` lists every collection in reconciliation; BH05Reconcile chooses one and rechecks that one (P15, [API and DTO](#api-and-dto-proposal)) | `fix(payments): keep the pending QR active and reach every collection in reconciliation (BL-060)` |
| CodeRabbit (major, B3 follow-up): `watchedPaymentId` always followed `summary.activePayment`. With QR B pending and a late transfer A in reconciliation, a summary refresh after B was confirmed but before B's poll named A, so BH05 switched to A, missed B's result and BH06 did not open | BH05 keeps a watch (since the next row, `{ id, pending, shown }`): a request last seen `PENDING` stays watched until its result (`CONFIRMED`, `NEEDS_RECONCILIATION` or `CANCELLED`) is shown (`followSummary`, `observePayment`); only then does BH05 follow the summary. The result is shown at render time and written to the cache in an effect | `fix(payments): keep watching a settling QR until its result is shown (BL-060)` |
| CodeRabbit (major, B3, third race): BH05 opened on a pending QR B before any detail of B was cached, so the watch did not know B was pending; a summary refresh naming A moved it to A, and even a first detail of B that was already `CONFIRMED` was not reported | One rule in `payment-view.ts`: a collection is pending as soon as any source reports it (`summary.activePayment` or a polled detail); a pending collection stays watched until a detail of its own reports a final status and that result is shown once; a collection never known to be pending is never reported, and a shown one is never reported again. Table tests for the event orders, and a test that runs 7,263 orders of the A/B events and checks both invariants | `fix(payments): treat a QR the summary reports pending as watched until its result shows (BL-060)` |
| CodeRabbit (major): the order detail's "Thanh toán" checked only `PAY`, so from the POS it opened BH05 while the cart held unsent lines | The cart and the dialog share `payAction`: the same reason "Gửi các món chưa gửi trước khi thanh toán", and "Mở màn thanh toán" for a locked order; the preparation queue has no draft | `fix(pos): block "Thanh toán" in the order detail while the cart has unsent lines (BL-060)` |
| CodeRabbit (minor): a receipt was rebuilt from the order's current summary, so moving the rental after payment changed a reprint | The receipt stores its content at the first issue; reads and reprints return it; the delivery history stays separate (R2) | `fix(payments): keep a receipt's content as first issued (BL-061)` |
| CodeRabbit (minor): closing BH06 while PRINT ran still called `window.print()` after the print copy unmounted | The print is recorded and reported, but the browser print opens only while BH06 is open | `fix(payments): do not open the browser print after BH06 closed (BL-061)` |
| CodeRabbit (minor): a payment or receipt request that returned after logout wrote `['private', 'payments']` again | `sessionScopedMutation` keeps the session generation of `auth.api.ts` (as reports and the audit log do); the four payment mutations, the receipt mutation and BH06's `VIEW` issue skip their cache writes once the session changed. The request itself is not cancelled | `fix(payments): drop payment cache writes of a session that ended (BL-060)` |
| CodeRabbit (minor): CD1 and CD2 left channels open when an assertion failed, so the test process hung | Channels and the publisher close in `finally` | `fix(payments): close display channels when a display test fails (BL-061)` |
| CodeRabbit (minor): unescaped `\|` inside a code span in the C2 row broke the table | Escaped; no other table in `docs/` has the problem | this documentation commit |
| CodeRabbit (major, second review, R1): leaving the POS for BH05 or BH06 dropped the unsent draft. `payAction` blocks only an unlocked order, so "Mở màn thanh toán" of a locked order (QR pending, reconciliation) and "Xem biên lai" of a paid takeaway order opened the other page and the lines were gone, from the cart and from the order detail dialog | D29: with draft lines the POS asks "Còn N món chưa gửi" ("Ở lại" / "Bỏ các món và tiếp tục"); an empty draft leaves at once; the draft is not kept above the page. `posExit` in `pos-view.ts` decides; the side menu still drops the draft (Risks) | `fix(pos): ask before leaving the POS with unsent lines (BL-060)` |
| CodeRabbit (minor, second review, R2): the 10,000-character email test asserted `performance.now() - started < 50` and could fail on a slow machine | The timing assertion is gone; every result assertion stays | `fix(payments): drop the wall-clock assertion from the long email test (BL-061)` |
| CodeRabbit (minor, second review, R3): BH05Reconcile said the dialog opens "on the active collection (below)", which is wrong while a QR is pending | The text states `reconcileTarget`'s rule: the active collection when it is in reconciliation, otherwise the first of `unresolvedPayments` | this documentation commit |
| CodeRabbit (minor, second review, R4): "Not checked" claimed the generated watch test covers "every order of the A/B events" | The text states the generator's actual range (one to five distinct events from a pool of seven, three final statuses, B's final detail never before its pending detail); the test's name says the same, its body is unchanged | this documentation commit |
| CodeRabbit (minor, third review, R5): "17/17" in the review follow-up read as a run on the final code, while scenarios 2, 5–9, 12, 14, 15 and 17 were not run again after R1 | Each browser run names the code it ran on: the full 17/17 runs on `4b9c409` and `6f57453`, scenarios 3–10, 14 and 16 on `efdc25c`, the POS set on `b07ca27` and `33e030f`; Verification's "ran on the final code" names `4b9c409` | this documentation commit |
| CodeRabbit (minor, third review, R6): the order detail dialog held Ctrl/Cmd/Shift/Alt-clicks on "Mở màn thanh toán" and "Xem biên lai" for the unsent-lines question instead of letting them open a new tab | `isPlainLeftClick` in `pos-view.ts`: only a plain left click in the same tab (no modifier, no `target="_blank"`) reaches `posExit`; any other click is left to the browser, asks nothing and keeps the draft. No other link in the PR holds clicks (the cart and BH10 use buttons with `router.push`) | `fix(pos): keep modified clicks on order links as new-tab navigation (BL-060)` |
| Sonar (maintainability): `.filter().at(-1)` | `findLast` in `payment-store.ts`, `receipt-store.ts` and `bank-simulator.ts` | `refactor(payments): address SonarQube findings (BL-060, BL-061)` |
| Sonar (maintainability): nested ternaries | `if`/`return` in BH05 (`collectPanel`), BH05Reconcile, BH06 (`place`), the display location, `formatCashInput` and the BH10 button style (`primaryButton`) | same commit |
| Sonar (maintainability): index keys on the customer display | `contentKeys`: the row's content, numbered when it repeats (display rows carry no id, CD3) | same commit |
| Sonar (maintainability): optional chains | `payment?.orderId == null` and `target?.orderId == null` in the collection lookups | same commit |
| Sonar (maintainability): `role="group"` on the quick cash amounts | A `<fieldset>` with the browser frame removed | same commit |
| Sonar (maintainability): Readonly props (S6759) and the catch variable name `caught` | Not changed: both are conventions of the whole repository (every component and every `.catch`); changing them here alone would make this feature differ from the rest | — |

Commands on the final commit: `npm run lint` passes with no warnings; `npm run typecheck` passes; `npm test`: 362 tests, 362 pass (361 before the third CodeRabbit review, 360 before the second, 337 before the follow-up, 277 before BL-060/061); `npm run build` passes, with no dev server running, and lists `/portal/sales/payment` and `/customer-display`.

Browser checks with the same setup as [Verification](#verification), each run on the code before its fix and on the code after it: A1–B7 after on `6f57453`, R1 on `b07ca27`, R6 on `33e030f`:

| # | Check | Before | After |
| --- | --- | --- | --- |
| A1 | BH06 of the paid B20 order: the `@page` rule as the browser parsed it, and the print copy | `size` dropped; the print copy 272 px (72 mm) | `size: auto`; the print copy 272 px |
| B3 | B04: QR, cancel, cash with the 4a flag, then "Chuyển khoản đến muộn" | BH05Reconcile showed only "Chuyển khoản đến sau khi đơn đã xử lý" with no recheck; the 4a collection was unreachable | Two collections to choose from ("GD005 · Tiền mặt", "GD006 · Chuyển khoản QR"); the late transfer has no recheck; the 4a collection is rechecked and BH06 opens |
| B4 | B01 with one unsent Cà phê sữa: the cart's and the order detail's "Thanh toán" | Cart disabled; dialog enabled, no reason | Both disabled, the dialog shows the reason |
| B6 | Paid order BH06: "In biên lai", then Escape at once | `window.print()` called once after BH06 closed | Not called |
| R1 | B04: QR, back to the POS, one unsent Cà phê sữa, then "Mở màn thanh toán" from the cart and from "Xem đơn"; a paid takeaway order with one unsent line, then "Xem biên lai"; B04 locked with an empty draft | All three opened the other page at once; Back showed an empty draft | "Còn 1 món chưa gửi" each time; "Ở lại" keeps the draft (and brings the order detail back); Escape does the same; "Bỏ các món và tiếp tục" opens BH05 or BH06 with the draft cleared; the empty draft leaves at once; B01 unlocked with a draft keeps "Thanh toán" disabled with its reason |
| B7 | BH05 of B04: confirm cash, then log out at once | The login page; no error (the cache write is not visible in the page) | The same; the dropped write is covered by `tests/payment-session.test.ts` |
| R6 | B04 locked by a QR, one unsent Cà phê sữa, "Xem đơn": Ctrl-click, Shift-click and middle click on "Mở màn thanh toán", then a plain click | Ctrl- and Shift-click asked "Còn 1 món chưa gửi" and opened no tab; middle click already opened a new tab (browsers send no `click` for it) | Ctrl-, Shift- and middle click open BH05 in a new tab, ask nothing, and the POS keeps its draft; a plain click still asks; the R1 check passes again |

Runs of the 17 scenarios of [Verification](#verification), each in fresh browser contexts with no console errors:

| Code | Scenarios | Result |
| --- | --- | --- |
| `4b9c409` (before the review) | All 17 | 17/17 pass ([Verification](#verification)) |
| `6f57453` (after the first review fixes, A1–C) | All 17 | 17/17 pass |
| `efdc25c` (B3 follow-up) | 3–10, 14, 16 and the B3 check | All pass |
| `b07ca27` (after R1) | The ones through the POS cart or the order detail dialog: 1, 3, 4, 10, 11, 13, 16 and a room order from the POS | All pass (details under Not checked) |
| `33e030f` (after R6) | The same POS set as `b07ca27` | All pass |

The last full 17/17 run is on `6f57453`; scenarios 2, 5–9, 12, 14, 15 and 17 have not been run on any later code.

Not checked:
- The second B3 case (a late transfer for a cancelled QR while a new QR is pending) in the browser: the demo menu always targets the latest QR request; it is covered by `tests/payment-webhook.test.ts`.
- B5 in the browser (pay an in-use rental, move it, reprint): covered by `tests/receipt-store.test.ts`; scenarios 12 and 13 show that reprints still return the same code.
- B6 has no unit test (no DOM test environment); the browser check covers it.
- The B3 follow-up race (B confirmed, the summary refreshed before B's poll, A in reconciliation) in the browser: the demo menu cannot create a late transfer for a cancelled QR while a newer QR is pending. `tests/payment-view.test.ts` covers the watch with the table cases and a generated run: every sequence of one to five distinct events drawn from a pool of seven (B's summary pending, A's summary in reconciliation, an empty summary, B's pending detail, two final details of B, A's detail), for each of B's three final statuses, leaving out the sequences where a final detail of B comes before its pending detail. Longer sequences and repeated events other than B's two final details are not generated. Scenarios 3–10, 14 and 16 and the B3 check pass on `efdc25c`.
- Real printing on an 80 mm printer.
- After the second CodeRabbit review only the scenarios that pass through the POS cart or the order detail dialog were run again, on `b07ca27` and again on `33e030f`: 1 (B01 cash from the cart; due 210.000 ₫, 300.000 → "Tiền trả lại 90.000 ₫", double click, BH06 with Ca 01), 3 (B04 QR success from the cart), 4 (wrong amount, back to the POS: the reconciliation reason, "Mở màn thanh toán" reopens BH05Reconcile), 10 and 13 (takeaway: confirm, pay, BH06NewOrder, the preparation queue still lists the order, "Xem biên lai" from the cart, the POS order detail and the preparation order detail give the same receipt, "Đơn mang đi mới"), 11 and 13 for BH10 (pay rental 2, reprint rental 3), 16 (QR pending: the cart's reason, confirm disabled, "Mở màn thanh toán" from the cart and the order detail, cancel, then items again) and a room order from the POS (confirm, order detail, "Quay lại lượt thuê"). With an empty draft every way into BH05 and BH06 leaves at once; all pass, no console errors. Scenarios 2, 5–9, 12, 14, 15 and 17 do not touch the POS and were not run again after `6f57453`; R2–R5 change a test and the documentation, and R6 changes only clicks on the order detail dialog's links.

## Risks and limits

Specification-level limits; implementation risks are listed under [Implementation plan](#risks-and-limits-implementation).

- Every endpoint and DTO is a proposal (G1–G15). The API functions are the replacement points.
- The fixture is single-threaded and per tab: concurrent payments from two devices and real webhook timing cannot be reproduced; idempotency is tested by repeating ids.
- The customer display requires the original cashier window and the same origin. Open it with "Màn khách" in BH05. A different device would need a server channel (D7).
- Browser printing cannot detect printer errors (R5, C10).
- No Figma screenshots were available; layouts follow node texts, sizes and visibility. Several states have no frame (see Figma findings) and use proposed wording.
- The rental store computes a room order's total from room charge and items only (`room-rental-store.ts`), without surcharges. Room orders have no surcharges in the fixture today; if one gets a surcharge, BH10 and BH05 would disagree until the rental DTO uses the order's `amounts`.

## Live API integration (BL-061)

**Status: Owner-approved for the limited integration.**

### Baseline and source coverage

Frontend `origin/main` and remote main were verified at `66a7c2842f2c9d462cd36b053c31a9cbfa89821e`, with BL-060 at `1d55c54` and BL-063 at `66a7c28`. Backend main was read at `3d941a0babfeb24990b1c42f221db36389738ea7`, including BL-061 at `70cbc0c71768bb7b6bc35eac79d0690ac2edb19c`. Backend paths below are relative to its root.

[Project Backlog A72:S73](https://docs.google.com/spreadsheets/d/10zo6VnxdG0717c1-fFU2mubHBDwoNxcpugBJCsDYapo/edit?gid=952162677#gid=952162677&range=A72:S73), User Stories and Use Case Specification were read. US/UC-043 requires the same selected order, transfer-only QR and read-only guest access. US/UC-044 requires an authorized confirmed collection, transaction identity, three source groups and reprints without another collection. BM24 and QD51/QD53 were verified as references only. The BL-060 approved decisions and deviations above govern collection and recovery.

### Contract and entry points

Paths below are relative to `/api/v1`. Backend `src/app.ts` mounts staff payments inside trusted writes and the public display outside staff authentication. Contract evidence is in `src/modules/payments/payments.routes.ts`, `payments.schema.ts`, `payments.display.service.ts`, `payments.receipt.service.ts`, `src/config/payments-openapi.ts` and `tests/payments.display-receipt.routes.test.ts` / `tests/payments.display-receipt.integration.ts`.

| FE screen or action | Mounted API and DTO | Permission and conditions | State, error or replay | FE behavior |
| --- | --- | --- | --- | --- |
| BH05 or BH10 open customer screen | Existing BL-060 opener and snapshot channel, with its verified live order and active attempt | Existing staff payment permissions and live-source gates | Existing BL-060 reload, disconnect and clearing behavior | Keep the BL-060 customer display when LIVE_RECEIPTS is on. Staff and guest encode the same backend payload for the same attempt. |
| Future read-only pairing and update | POST /payments/display-sessions with {orderId,method}, PATCH /payments/display-sessions/:sessionId with {orderId?,method?} → DisplaySessionOutputDto | sales.manage, valid order and active session on update | The session binds order and method. Create has no replay key or staff GET | Verified contract for future use. This release does not create or update display sessions. |
| Future pairing lifecycle | POST /payments/display-sessions/:sessionId/rotate or /close → session output or state | sales.manage | Old token stops resolving after rotation. Close and expiration end the guest view. Default TTL 900 seconds | Deferred with pairing. |
| Future guest read | GET /public/display/:token → DisplayProjectionDto | Read-only bearer token, rate-limited, no-store | 404/410 terminal, 429 throttled, writes return 405. Projection can contain QR | Deferred entirely in the limited release. Neither staff nor guest browser fetches this projection for presentation. |
| BH06 issue or reopen | POST or GET /payments/:transactionId/receipt → ReceiptDto | sales.manage. Issue requires a verified SUCCEEDED COLLECTION | POST commits receipt and RECEIPT_ISSUED together. GET has no write or audit. Duplicate issue returns RECEIPT_EXISTS | Reopen with GET. On explicit issue, use POST if the verified transaction has no receipt. After timeout/conflict GET that same transaction and confirm absence before retrying issue. |
| Backend copy-render action | POST /payments/:transactionId/receipt/reprint → COPY ReceiptDto | sales.manage, existing receipt | Every call writes RECEIPT_REPRINTED. It renders a copy and does not dispatch a print job | Keep this endpoint outside the proposed FE print flow. Combining it with deliver COPY would create two reprint audits for one action. |
| BH06 print or email, including copies (Q61-3) | One POST /payments/:transactionId/receipt/deliver with {channel: PRINT, copyKind?} or {channel: EMAIL, recipient, copyKind?} → ReceiptDeliveryResultDto | sales.manage, issued receipt, channel independently enabled after deployment verification, valid recipient for email | Default delivery claims the original when available and writes RECEIPT_DELIVERED after dispatch. Explicit COPY, or delivery after the original was delivered, writes RECEIPT_REPRINTED. PRINT returns READY_TO_PRINT, email DELIVERED | Use explicit COPY for reprint/resend. Honor the returned copy kind. In browser-print mode only, open the print dialog from the returned receipt. Use one dispatcher. On ambiguity keep Chưa xác nhận across reopen, reload or tab changes until verified. |

### Display, receipt and rental behavior

The customer display continues to use the same-origin opener request/snapshot channel in `customer-display.ts` and its publisher/subscriber hooks. Fixture contexts use the existing fixture channel and data. Eligible live contexts use the BL-060 channel and exact backend payload, with the existing cash, expiry and confirmed-payment clearing behavior. LIVE_RECEIPTS changes receipt actions only.

The deferred projection exposes order identity, service type, line items, surcharges, room charges, VND totals, method, status and an eligible QR. `payments.display.repository.ts` delegates to `findOrderQrIntent` in `payments.repository.ts`, which selects the highest-ID unexpired pending transfer collection with a QR for the order when no transaction ID is passed. Each guest read recalculates the projection. A newer intent, or a change in eligibility of the matched intent, can change the selected transaction after pairing. The service cutoff does not pin a transaction. A pairing-time check cannot prevent a later guest poll from showing another QR. Leaving the projection entirely unused ensures it cannot compete with BL-060 or introduce a second QR.

Use the exact transaction ID from confirmed cash or transfer result, including confirmed reconciliation when the original order is verified. A historical receipt link must carry a verified transaction ID or let staff choose from confirmed collections for that order. Never infer it from order ID, most recent payment or paid total. Display transaction code and time, payment details, backend snapshot groups and allocated totals for items, surcharge and rental, plus returned discounts and internal receipt disclaimer. Show transaction amount even when it differs from order total. Keep previous receipts stable after cancellation or refund. The fixture order-keyed receipt store, implicit issue on view and synthetic print/email outcomes do not describe the live contract. Live BH05 currently reports unavailable for receipt links. The current takeaway result and order/table context remain entry points, with table release kept explicit and tied to the current visit.

In BH10, preserve the checkout order and the exact rental ID from the live room action and validate that rental against payment sources. Closing BH06 or returning from BH05 uses the existing rental deep link `/portal/study-room-bookings?rental=<id>`. Reread rental detail/workspace, room state and payment sources. The existing explicit ready confirmation follows the backend's rental and settled-payment conditions. Issuing, printing or emailing a receipt does not confirm readiness. This applies even when POS orders are fixture-backed.

### Approved decisions and open question

1. **Q61-1 — Approved limited release.** Enable issue and reopen only with a verified confirmed transaction. Historical installment selection remains outside acceptance wherever that identifier is missing. Never infer it from order ID, amount, or paid total. The full history contract is listed in the BL-062 Draft.
2. **Q61-2 — Approved QR policy.** Keep the existing BL-060 QR channel with either flag setting. Future open question: if a token view is needed for non-QR data, approve a standalone QR-free view only after identifying how it coexists with BL-060 without stale or competing guest windows. The proposed limited release defers that view. Moving QR to the projection later requires Long to provide transaction binding or a backend-enforced and verified single-eligible-intent invariant.
3. **Q61-3 — Approved.** Reopen by GET. Every actual print or email action uses one POST /deliver, including copies. Do not accompany it with /reprint. Enable each live channel independently after Long confirms its configuration and verification procedure. Issue and read remain available while either channel is disabled. In browser mode, use the browser dialog only. In backend printer mode, the backend dispatches and the browser does not open a print dialog. READY_TO_PRINT certifies readiness only. For email, validate the deployment procedure for verifying provider or recipient evidence. Agree with Long who owns resolving a stranded original delivery claim before enabling the affected channel.

Dispatch precedes the saved delivery outcome, so a job or message can leave the system while its response or final write is lost. An ambiguous attempt stays Chưa xác nhận. Across reload or another tab, GET establishes receipt existence only. When delivery evidence cannot be recovered, show the delivery status as unconfirmed and require operator verification before an explicit resend. Never interpret GET, reopening or a new tab as permission to resend or send a COPY. Route stranded claims to the agreed owner without bypassing the claim.

### Acceptance evidence

- Fixture verification exercises present BH05/BH06 popup synchronization, takeaway/reprint, print styling and BH10 return with both new flags off.
- HTTP stubs separately verify issue/read with both delivery channels off, explicit issue and replay recovery, wrong transaction rejection and GET-only reopening. For each enabled channel, prove one deliver request, zero additional reprint calls, correct single print dispatcher and no automatic resend or COPY after response loss, reload or opening another tab. A pending original claim stays with its agreed owner. Assert zero display-session or projection requests and no new collection POST.
- Authorized issue/read smoke checks transaction identity and allocation totals, explicit issue, GET-only reopen and recovery after a lost issue response, independently of delivery channel activation.
- Authorized print smoke is a channel gate. Confirm one configured dispatcher and one job per deliberate action, audit for original and copy, and evidence of physical output when in scope. READY_TO_PRINT alone cannot satisfy this check. Verify lost response followed by reload or another tab leaves an unconfirmed result and does not dispatch again.
- Authorized email smoke is a separate channel gate. Confirm approved recipient/provider evidence, audit for original and copy, and recovery when the message may have been sent but persistence or the response is missing. Verify no automatic resend across reload or another tab and exercise the agreed escalation for a stranded claim.
- Authorized QR smoke compares decoded BH05 and BL-060 guest QR with the active backend payload with LIVE_RECEIPTS both off and on. Cover competing pending intents, method changes, expiry, confirmation, reload and disconnection. Token pairing and historical installment selection without transaction ID remain outside limited-release acceptance.
- Regress BL-060 cash replay and original shift protection, QR timeout/recovery, reconciliation and record-return. Regress BH10 checkout, payment, return to the same rental and explicit ready action with POS fixture and live.

## Implementation Plan (BL-061 limited live integration)

**Status:** Approved by the owner. **Goal:** Issue and reopen a receipt for a verified confirmed transaction, with independently gated delivery. The approved [BL-061 spec](#live-api-integration-bl-061) and the [shared plan](./refunds-and-shifts.md#implementation-plan-bl-062-and-shared-verification) define the scope. Use Next.js App Router, TanStack Query, Zod, Mantine and the existing i18n namespaces. Keep the interactive receipt in the payment client boundary and the page as route composition. Run tasks in order with a focused failing test, the smallest change, the focused test again and the existing lint/typecheck/test scripts before each proposed Code commit.

### Planned commits and path inventory

Paths following a directory prefix are relative to that prefix. The BL-061 inventory has **17 paths**, including this document. Shared configuration is counted in the companion plan.

| Step | Proposed commit and behavior | Paths |
| --- | --- | --- |
| 2 | **feat(payments): issue and read verified live receipts (BL-061)**. Extend the current live payment boundary and receipt document UI. Add View receipt for the backend-confirmed cash result and succeeded transfer intent. Use a reconciled result only when its transaction and original order relationship are verified. On an existing receipt entry without trusted transaction evidence, show the limited-release explanation. | `src/features/payments/` → `api/payments-live.api.ts`, `api/payments-live.queries.ts`, `schemas/receipt-live.schema.ts`, `hooks/use-live-receipt.ts`, `components/live-payment-page.tsx`, `components/live-receipt-dialog.tsx`, `components/receipt-document.tsx`, `components/live-reconciliation-queue.tsx`, `live-receipt-target.ts`. `tests/` → `receipt-live-api.test.ts`, `receipt-live-target.test.ts`. |
| 3 | **feat(payments): gate live receipt print and email (BL-061)**. Reuse Mantine form and print styling; keep fixture receipt submission separate. Connect each enabled channel to one deliver request. Add vi/en prompts for known failure, readiness and unconfirmed result. | `src/features/payments/components/` → `receipt-email-form.tsx`, `receipt-print.module.css`. `src/shared/i18n/locales/` → `vi/payments.json`, `en/payments.json`. `tests/e2e/bl-061.e2e.mjs`. Also edits the live dialog and focused API test from step 2. |
| 6 | **docs: record limited live integration verification (BL-061, BL-062)**. Record results and remaining deployment prerequisites. | `docs/payment-and-receipts.md`; companion document counted with BL-062. |

### API and recovery

- Parse backend ReceiptDto and ReceiptDeliveryResultDto at the staff transport boundary. Accept numeric positive transaction IDs, validate VND fields, snapshot groups, channel and status, and pass AbortSignal on reads. Use GET /payments/:transactionId/receipt for opening or reopening. For an explicit issue, POST to the same path only for a verified succeeded COLLECTION without a receipt. Map RECEIPT_EXISTS into GET recovery, RECEIPT_NOT_FOUND into the eligible issue state, and other permission, validation or transport errors into localized states. A lost issue response triggers GET before the operator may retry issue. Treat IDs supplied by URLs as unverified inputs.
- Use `[...livePaymentKeys.session(generation), 'receipt', transactionId]` and the authorized live target checked against the current order. A receipt response cannot be reused for another transaction or fixture. Seed/invalidate only its exact receipt query after a validated same-session write, and keep receipt snapshot totals distinct from live order totals. Reuse BL-060's return context on BH10. On return, use the exact rental deep link and existing room queries to read payment and ready eligibility. Keep the explicit ready action.
- Require sales.manage at the live component and immediately before dispatch. Reuse BL-060's session generation guards and synchronous single-flight pattern. Discard private response effects after a session change. Keep the target fixed for readback. Do not trigger a collection attempt, delivery, print or guest-display update from a receipt read. Leave the existing customer publisher and QR payload selection in place.
- Use a single POST /payments/:transactionId/receipt/deliver with channel PRINT or EMAIL, recipient for email and explicit COPY only for an intentional repeat after prior delivery has been resolved. No reprint call in this path. Enforce both master and channel flags. The print mode determines the sole dispatcher. A known failure may be retried explicitly once verified. Transport ambiguity, pending claim or missing final audit leaves delivery unconfirmed. Use scoped, minimal attempt state to preserve ambiguity across reload/tab when available, with no recipient data in cross-tab storage. Treat a reopened receipt with no trustworthy delivery evidence as unconfirmed when deciding whether an action is a repeat. A GET only proves existence. Do not bypass a pending claim or automatically resend. Long's operator verification procedure applies even when local recovery state is unavailable.

### Tests and numbered browser checks

Focused API/target tests cover strict backend shape and mapped errors, two installments, wrong/stale transaction, order provenance, receipt-only reads, duplicate issue and issue response loss. Reuse `payment-live-qr.test.ts`, `payment-live-navigation.test.ts`, `receipt-store.test.ts` and `receipt-print-css.test.ts` as regressions. The new browser harness follows existing `tests/e2e/bl-060*.e2e.mjs` patterns.

1. **Fixture.** Turn both feature flags off. Walk BH05 to BH06 and reopen, print/email against fixture, and run fixture BH10. Verify fixture receipt and publisher behavior and separate ready confirmation.
2. **HTTP stub.** Run receipt flag only and then both live flags. With both delivery channels off, issue, lose response, reopen and read the exact transaction. Prove no collection POST, guest projection request or implicit delivery. Exercise only-refunds mode for unchanged live payment behavior.
3. **HTTP stub.** Use live BH10 with POS fixture, and colliding order/rental IDs. Verify order/receipt identity, the same-rental deep link, source failure handling and separate ready confirmation. Verify historical receipt link without verified transaction stays gated.
4. **HTTP stub.** Compare decoded guest and BH05 QR against the exact BL-060 payload with receipts on and off, including competing attempt, expiry, confirmation and method switch. Reuse the existing guest display entry.
5. **HTTP stub.** Enable print and email independently. Assert one deliver call, no reprint call, only the configured print dispatcher and correct copy state. Drop response, reload and use another tab. A GET cannot resolve the delivery or auto-send. Exercise stranded claim, verification prompt, session change before dispatch and after response.
6. **Authorized smoke.** On an approved isolated backend, record redacted receipt ID, transaction ID and audit for issue/read, source amounts and reopen with channels off. Check same-rental return and compare permitted QR evidence. Receipt issue/read is independently acceptable.
7. **Authorized print smoke.** After Long confirms deployment print mode, verification procedure and claim owner, record one print dispatcher/job, original/copy audit, response-loss recovery and authorized physical output evidence where in scope. READY_TO_PRINT is readiness evidence only.
8. **Authorized email smoke.** After Long confirms deployment mail configuration, approved inbox/provider verification and claim owner, record redacted delivery evidence and original/copy audit. Exercise an ambiguous delivery and operator claim resolution with no automatic resend.

Historical installment selection without verified transaction ID remains outside acceptance until the order-scoped history contract exists. A future guest projection requires transaction binding or a backend-enforced and verified single-intent invariant. Neither delivery channel activation nor any backend smoke is part of the Plan run.

### Limited implementation verification (BL-061)

Implemented opt-in transaction-bound issue/read at the live payment result and after a verified in-context collection reconciliation. Reopen uses GET. A confirmed transaction retained from the same login and order can be read again after reload. A saved identifier alone does not allow issuance. Historical links without a verified transaction remain gated. QR and the customer screen continue through BL-060, including when LIVE_RECEIPTS is on. BH10 uses its existing rental return and explicit ready action.

The receipt delivery UI uses the single deliver route and public settings `NEXT_PUBLIC_LIVE_RECEIPT_PRINT` (off, browser or backend) and `NEXT_PUBLIC_LIVE_RECEIPT_EMAIL` (false by default), both subordinate to LIVE_RECEIPTS. The unresolved delivery marker blocks a second dispatch from the browser when the outcome or original claim is uncertain. The browser does not clear an uncertain delivery from a successful receipt GET. Claim resolution and each channel's activation remain deployment gates.

- **Repository checks.** Lint, typecheck and the existing npm test suite passed with the limited integration. The suite has 695 passing tests and no failures or skips. The receipt target test verifies transaction, order and rental identity. The flags test verifies the master flag and independent channel settings.
- **Fixture browser.** A default-flags production build passed the BL-060 routing check, including fixture payment and rejection of colliding live links.
- **HTTP-stub browser.** The BL-060 harness with BL-061 enabled verified a dropped issue response, GET readback and GET-only modal reopen with delivery off. No delivery writes occurred. The same run decoded exact QR bytes in BH05 and the guest display, exercised cash recovery and collection reconciliation, and checked BH10 checkout, return to the same rental and separate ready confirmation.
- **Not exercised.** Historical installment selection without a verified ID and guest projection remain outside scope. Per-channel browser dispatch, multi-tab delivery ambiguity, a separate mixed live-rental/fixture-POS browser build, and real printer/email smoke were not run. The browser and API test results do not establish actual receipt delivery.

### PR #35 review follow-up (BL-061)

Receipt selection now uses the confirmed collection action. A newer cash success replaces a previous reconciliation target. Reconciliation validates the returned allocation set against the reviewed order's freshly verified sources and the sent kind, source identifier and amount. Rental entry additionally requires the exact rental in that allocation set and in the rendered receipt. The receipt displays transaction and issue times plus the applicable payment details. The reopen check requires a new GET for the same transaction and a single issuance.

Pre-dispatch failures leave delivery retryable. A request that may have reached the delivery endpoint retains its unresolved marker. Pending delivery guards all modal close paths. A browser print uses the returned copy without another delivery request. Recipient length follows the backend limit of 100 characters. Recovery after an authorized claim owner resolves an ambiguous delivery remains deferred until Long provides a trusted outcome contract or procedure. The existing print and email activation gates remain in force.
