# Eventora — Core Transaction & Ticket Integrity Audit (Checkpoint 6)

**Audit Date:** 2026-12-13  
**Scope:** End-to-end backend transaction, security, concurrency, and failure-recovery audit across:  
**Order Creation -> Payment -> Payment Verification -> Ticket Generation -> QR Validation -> Check-in**  
**Mode:** Read-only code, database constraint, and targeted test audit (zero source/schema/migration modifications; `eventora` untouched; `eventora_test` used for PostgreSQL E2E verification; zero live JazzCash transactions).

---

## Executive Summary

Eventora's core ticketing pipeline implements a strong defense-in-depth architecture built around PostgreSQL row/advisory locks (`FOR SHARE`, `FOR UPDATE`, `FOR UPDATE OF p SKIP LOCKED`, `pg_advisory_xact_lock`), database check/foreign-key/transition-trigger invariants (`M01`, `M05`, `M06`, `M07`, `M08`), atomic single-statement inventory & check-in updates, and keyed HMAC-SHA256 QR credentials with zero PII in QR strings.

Across the audited lifecycle, **36/36 targeted unit tests** and **12/12 targeted PostgreSQL E2E tests** passed against `eventora_test`. However, the audit identified **1 High/Critical production-configuration gap**, **1 High logic/reconciliation dead-end**, **1 Medium unverified external gateway risk**, and **4 Low hardening/testing gaps** that should be addressed prior to production launch.

---

## 1. Lifecycle Architecture & Data Flow

```text
[Customer]
  │ 1. POST /orders { eventId, ticketTypeId, quantity, attendees[] }
  ▼
[OrdersService.createCheckoutOrder]
  ├─ pg_advisory_xact_lock('checkout:' || userId || ':' || eventId)
  ├─ EventsService.lockAndReadCheckoutContext (SELECT ... FOR SHARE OF e)
  ├─ Eligibility check: PUBLISHED event, ACTIVE org, open sales window, available >= quantity (no hold)
  ├─ Block check: unresolved payment (PENDING, or INITIATED past expires_at) -> 409 PAYMENT_STILL_PENDING
  ├─ Reuse check: active unexpired PENDING_PAYMENT for same (user, event, ticketType) -> 200 reused:true
  └─ Server pricing: unit_price_paisa * quantity -> INSERT orders (15m expiry), order_items, order_attendees
  │
  │ 2. POST /orders/:orderId/pay
  ▼
[PaymentsService.startPayment]
  ├─ Tx 1: SELECT orders FOR UPDATE -> assert PENDING_PAYMENT, not expired, PUBLISHED event, no prior payment
  │        INSERT payments (INITIATED, merchant_ref, amount_paisa, currency='PKR') -> COMMIT
  ├─ External call outside Tx: paymentProvider.initiate() -> returns redirect payload
  └─ On initiate() failure: Tx marks payment=FAILED, order=EXPIRED -> 503 PAYMENT_PROVIDER_UNAVAILABLE
  │
  │ 3. Ingress (outside DB Tx)
  ├─ Mock: POST /payments/mock/callback -> MockPaymentProvider.verifyCallback (HMAC timingSafeEqual)
  ├─ JazzCash IPN/Return: POST /payments/jazzcash/ipn | /return -> verifyJazzCashSecureHash (timingSafeEqual)
  ├─ Polling: GET /orders/:orderId (15s atomic lease via last_checked_at) -> paymentProvider.getStatus()
  ├─ Reconciliation: 60s cron (20/run batch, 1m <=60m, 5m >60m) -> paymentProvider.getStatus()
  └─ Organizer Recheck: POST /organizations/:orgId/orders/:orderId/recheck-payment -> getStatus()
  │
  ▼
[PaymentsService.applyProviderResult]  (Strict lock order: event FOR SHARE -> payment FOR UPDATE -> order FOR UPDATE)
  ├─ Short-circuit idempotency: payment=SUCCESSFUL or order in (PAID, REFUND_PENDING, REFUNDED) -> no-op
  ├─ Mismatch (merchantRef / amountPaisa / currency): payment unchanged, order -> REVIEW_REQUIRED (AMOUNT_MISMATCH)
  ├─ SUCCESSFUL on-time & event PUBLISHED:
  │    ├─ EventsService.allocateTicketInventory (UPDATE ticket_types SET sold=sold+$1 WHERE sold+$1<=quantity)
  │    │    ├─ 0 rows -> payment=SUCCESSFUL, order -> REVIEW_REQUIRED (OUT_OF_STOCK)
  │    │    └─ 1 row  -> TicketsService.issueTicketsForOrder (ON CONFLICT (order_item_id, seq_no) DO NOTHING)
  │    │                 payment=SUCCESSFUL, order=PAID -> COMMIT -> post-commit notifications
  │    ├─ Late (closed/expired prior state OR effectivePaidMs > expires_at) -> order -> REVIEW_REQUIRED (LATE_PAYMENT)
  │    └─ Event not PUBLISHED -> order -> REVIEW_REQUIRED (EVENT_CANCELLED)
  └─ FAILED / EXPIRED / NOT_FOUND (past expires_at) -> payment=FAILED|EXPIRED, order=EXPIRED
  │
  │ 4. QR Presentation & Gate Check-in
  ├─ GET /tickets, GET /orders/:orderId -> QrCredentialService.signTicketId ONLY when ticket.status='ISSUED'
  │    Token = "<ticket_uuid_v4>.<base64url(HMAC-SHA256(ticketId, QR_SECRET))>"
  └─ POST /checkin/scan { eventId, qrValue }
       ├─ Check active scanner_assignments -> NOT_ASSIGNED (if none)
       ├─ QrCredentialService.verifyQrValue (HMAC timingSafeEqual before ticket DB read) -> INVALID
       ├─ TicketsService.tryAtomicCheckIn (single conditional UPDATE ... FROM events WHERE ISSUED & PUBLISHED & [start-2h, end])
       └─ 1 row -> VALID | 0 rows -> single read maps WRONG_EVENT / ALREADY_USED / NOT_ELIGIBLE / INVALID
```

---

## 2. Existing Protection Mechanisms & Verification Matrix

### 2.1 Order & Inventory Integrity
| Control / Requirement | Enforcement Mechanism (Code & PostgreSQL) | Evidence & Status |
| --- | --- | --- |
| **Server-side pricing & snapshot immutability** | `CreateOrderDto` accepts only IDs/quantity/attendees; price computed from locked `ticket_types.price_paisa`. DB constraints: `ck_order_items_line_total`, `fk_order_items_order_total`, `fk_payments_order_amount`, `ck_orders_total` (`1..1e9`). | **VERIFIED** (`orders.service.ts`, `M06`, `M07`, `orders.e2e-spec.ts` price-edit snapshot test) |
| **Quantity & attendee validation** | DTO `@Min(1) @Max(10)`, `@Length(2, 100)`, `dto.attendees.length === dto.quantity` (`400`), `ck_order_items_quantity`, `ck_order_attendees_seq`, `ck_order_attendees_name`, deferred constraint triggers `trg_order_items_attendees_complete` / `trg_order_attendees_complete`. | **VERIFIED** (`create-order.dto.ts`, `orders.service.ts`, `M06`, `orders.service.spec.ts`, `orders.e2e-spec.ts`) |
| **Capacity & availability checks** | Triggers `fn_ticket_types_capacity_guard` (`FOR NO KEY UPDATE` on event) and `fn_events_capacity_guard`, `ck_ticket_types_sold` (`0 <= sold <= quantity`), checkout early check `(quantity - sold) >= qty` with zero temporary stock holds. | **VERIFIED** (`M05`, `events.service.ts`, `orders.service.ts`, `orders.e2e-spec.ts`) |
| **Concurrent checkout & oversell prevention** | Double-clicks serialized via `pg_advisory_xact_lock(hashtextextended('checkout:'||userId||':'||eventId, 0))`; inventory updated solely via atomic `UPDATE ticket_types SET sold = sold + $1 WHERE id = $2 AND sold + $1 <= quantity` under `event FOR SHARE`. | **VERIFIED** (`orders.e2e-spec.ts` `Promise.all` double-click; `payments-tickets.e2e-spec.ts` last-ticket race -> 1 `PAID` + 1 `REVIEW_REQUIRED`) |
| **Expired, pending & reused order rules** | 15m DB `expires_at`; `startPayment` rejects expired/non-pending (`409`); checkout blocks unresolved `PENDING` or past-expiry `INITIATED` payments (`409 PAYMENT_STILL_PENDING`); reuses active `PENDING_PAYMENT` order for same `(user, event, ticketType)` keeping original quantity/attendees per API v1.2. | **VERIFIED** (`orders.service.ts`, `payments.service.ts`, `payments-tickets.e2e-spec.ts`, `reconciliation-reports.e2e-spec.ts`) |

### 2.2 Payment Integrity
| Control / Requirement | Enforcement Mechanism (Code & PostgreSQL) | Evidence & Status |
| --- | --- | --- |
| **Browser redirect cannot self-confirm** | `POST /payments/jazzcash/return` verifies payload server-side via `handleJazzCashIngress(..., 'BROWSER_RETURN')`; invalid/tampered payloads redirect to `/orders?payment=unverified` without DB writes. Mock redirect `/mock-pay` never confirms orders without signed callback. | **VERIFIED** (`payments.controller.ts`, `jazzcash.e2e-spec.ts`, `payments-tickets.e2e-spec.ts`) |
| **Provider signature & amount/currency/ref checks** | `MockPaymentProvider` signs `${merchantRef}:${amountPaisa}:${currency}` (timing-safe). `JazzCashProvider` checks `pp_MerchantID`, verifies sorted `pp_` HMAC-SHA256 (`timingSafeEqual`). `handleSuccessfulResult` validates `merchantReference`, `amountPaisa`, `currency` under `payment FOR UPDATE`. | **VERIFIED** (mocked/E2E in `jazzcash.provider.spec.ts`, `jazzcash.e2e-spec.ts`, `payments.service.spec.ts`) / **NOT TESTED** against live JazzCash Sandbox |
| **Production provider guard (`PAYMENT_PROVIDER=mock`)** | `validateEnvironment()` rejects `PAYMENT_PROVIDER=mock` (explicit or omitted default) in `NODE_ENV=production`; `PaymentsModule` & `MockPaymentProvider` also fail closed in production. | **VERIFIED — Remediated in Checkpoint 7** (`env.validation.ts`, `payments.module.ts`, `mock-payment.provider.ts`, `env.validation.spec.ts`) |
| **Callback idempotency & status transitions** | `uq_payments_order` (`1` payment per order), `payment FOR UPDATE` lock, `applyProviderResult` short-circuit if `payment=SUCCESSFUL` or `order IN (PAID, REFUND_PENDING, REFUNDED)`, and DB trigger `fn_guard_status_transition()`. | **VERIFIED — Remediated in Checkpoint 7** (sequential + parallel `Promise.all` identical-payment callback E2E in `payments-tickets.e2e-spec.ts` & `jazzcash.e2e-spec.ts`) |
| **Failed, expired, pending & REVIEW_REQUIRED flows** | `PENDING` leaves order payable/blocked without failing; `FAILED`/`EXPIRED` transitions order to `EXPIRED`; late/out-of-stock/cancelled `SUCCESSFUL` routes to `REVIEW_REQUIRED` (`LATE_PAYMENT`, `OUT_OF_STOCK`, `EVENT_CANCELLED`) with `ISSUE_TICKETS` / `START_REFUND` / `MARK_REFUNDED` guards. | **VERIFIED** (`payments.service.ts`, `payments-tickets.e2e-spec.ts`, `reconciliation-reports.e2e-spec.ts`) |
| **AMOUNT_MISMATCH resolution & reconciliation loop** | Persists sanitized mismatch evidence (`last_provider_payload`, `provider_message`, `last_checked_at`) without marking `payment=SUCCESSFUL`; suppresses duplicate `ORDER_REVIEW_REQUIRED` notifications on retries/reconciliation; keeps `issueTickets` blocked (`409`); enables verified `startManualRefund` -> `markRefunded` using strict lock order; scopes `findUnresolvedPaymentOrderId` to open statuses so closed/refunded orders unblock future checkout. | **VERIFIED — Remediated in Checkpoint 7** (`payments.service.ts`, `orders.service.ts`, `payments.service.spec.ts`, `payments-tickets.e2e-spec.ts`) |
| **Reconciliation safety & cadence** | `PaymentsReconciliationService` prevents overlapping cycles (`isRunning`); `runReconciliationPass` leases max 20 rows (`FOR UPDATE OF p SKIP LOCKED`), polls outside DB Tx (`1m` first 60m, `5m` after), expires unpaid orders past 1m margin, escalates >60m unresolved to `PENDING_TIMEOUT`. | **VERIFIED** (`payments-reconciliation.service.spec.ts`, `reconciliation-reports.e2e-spec.ts`) |

### 2.3 Ticket Generation
| Control / Requirement | Enforcement Mechanism (Code & PostgreSQL) | Evidence & Status |
| --- | --- | --- |
| **Issued only after verified success** | `issueTicketsForOrder` called solely after signature, amount/ref/currency, timeliness, event status, and atomic `allocateTicketInventory`. Organizer `issueTicketsForReviewOrder` requires `payment.status = 'SUCCESSFUL'`. | **VERIFIED** (`payments.service.ts`, `tickets.service.ts`, `payments-tickets.e2e-spec.ts`) |
| **Count, attendee mapping & unique ID** | `INSERT INTO public.tickets SELECT ... FROM order_attendees` with `PRIMARY KEY DEFAULT gen_random_uuid()`, `fk_tickets_attendee`, `uq_tickets_item_seq UNIQUE (order_item_id, seq_no)`, `ON CONFLICT DO NOTHING`. | **VERIFIED** (`M07`, `tickets.service.ts`, `payments-tickets.e2e-spec.ts`) |
| **QR HMAC & zero PII** | `<ticket_uuid_v4>.<base64url(HMAC-SHA256(ticketId, QR_SECRET))>`, `QR_SECRET` backend-only (`>= 32` chars), `qrValue` returned only when `status = 'ISSUED'` (`null` when `CHECKED_IN` or `VOIDED`). | **VERIFIED** (`qr-credential.service.ts`, `qr-credential.service.spec.ts`, `payments-tickets.e2e-spec.ts`) |
| **Least-privilege DB protection** | Application DB role `eventora_app` lacks `DELETE` on `orders`, `order_items`, `order_attendees`, `payments`, `tickets`, `order_refunds`. | **VERIFIED** (`orders.e2e-spec.ts`, `payments-tickets.e2e-spec.ts` fail with SQLSTATE `42501`) |

### 2.4 Scanner & Check-in Security
| Control / Requirement | Enforcement Mechanism (Code & PostgreSQL) | Evidence & Status |
| --- | --- | --- |
| **Active assignment & user status** | `JwtAuthGuard` reloads user and blocks non-`ACTIVE` users (`403`); `scanQr` checks `scanner_assignments` (`ACTIVE`) first -> `NOT_ASSIGNED`. | **VERIFIED** (`jwt-auth.guard.ts`, `checkin.service.ts`, `checkin.e2e-spec.ts`) |
| **QR signature verification before ticket lookup** | `QrCredentialService.verifyQrValue` runs UUIDv4 regex + `crypto.timingSafeEqual` before `tryAtomicCheckIn` or diagnostic query. | **VERIFIED** (`checkin.service.spec.ts`, `checkin.e2e-spec.ts`) |
| **Time window & event binding** | Single SQL statement checks `t.event_id = $2`, `e.status = 'PUBLISHED'`, `now() >= e.start_time - interval '2 hours' AND now() <= e.end_time`. | **VERIFIED** (`tickets.service.ts`, `checkin.e2e-spec.ts`) |
| **Concurrent / duplicate scans** | Atomic `UPDATE public.tickets t SET status = 'CHECKED_IN' ... WHERE ... AND t.status = 'ISSUED'`. | **VERIFIED** (`checkin.e2e-spec.ts` `Promise.all` concurrent scan -> 1 `VALID`, 1 `ALREADY_USED`) |
| **Event cancellation & voided tickets** | `cancelEventWithVoiding` locks `event FOR UPDATE`, sets `CANCELLED`, updates `WHERE status = 'ISSUED'` to `VOIDED` while preserving `CHECKED_IN`; DB trigger blocks `CHECKED_IN -> VOIDED`; post-cancel scan returns `NOT_ELIGIBLE`. | **VERIFIED** (`tickets.service.ts`, `M01`, `payments-tickets.e2e-spec.ts`, `checkin.e2e-spec.ts`) |

### 2.5 Failure & Recovery Scenarios
| Scenario | System Behavior | Evidence & Status |
| --- | --- | --- |
| **Payment succeeds, callback delayed** | Before `expires_at` (with on-time `provider_paid_at`): issues tickets & sets `PAID`. After `expires_at` / on closed order: marks payment `SUCCESSFUL` and routes order to `REVIEW_REQUIRED` (`LATE_PAYMENT`). | **VERIFIED** (`payments-tickets.e2e-spec.ts`, `reconciliation-reports.e2e-spec.ts`) |
| **Repeated duplicate callbacks** | Row locked `FOR UPDATE`; `payment=SUCCESSFUL` short-circuits cleanly with zero duplicate inventory decrement, zero duplicate tickets, zero duplicate notifications. | **VERIFIED** (sequential + parallel `Promise.all` identical `paymentId` E2E in `payments-tickets.e2e-spec.ts`, `jazzcash.e2e-spec.ts`, `payments.service.spec.ts`) |
| **Simultaneous last-ticket confirmations / scans** | Confirmation race -> 1 `PAID`, 1 `REVIEW_REQUIRED` (`OUT_OF_STOCK`). Concurrent ticket scan race -> 1 `VALID`, 1 `ALREADY_USED`. | **VERIFIED** (`payments-tickets.e2e-spec.ts`, `checkin.e2e-spec.ts`) |
| **DB failure midway through transaction** | Multi-table confirmation (`payments`, `ticket_types`, `tickets`, `orders`), checkout, and cancellation run inside single PostgreSQL transactions; simulated failure inside `issueTicketsForOrder` rolls back inventory, payment, order, and tickets atomically, and retry succeeds cleanly. | **VERIFIED** (`payments.service.spec.ts`, `payments-tickets.e2e-spec.ts` fault-injection rollback + recovery test) |
| **Reconciliation retry on unresolved payment** | Leases `last_checked_at`; transient provider errors/unreachable responses (`UNKNOWN`) keep `INITIATED`/`PENDING` safely for next `1m`/`5m` run; moves to `PENDING_TIMEOUT` >60m past expiry while continuing checks. | **VERIFIED** (`payments-reconciliation.service.spec.ts`, `payments-tickets.e2e-spec.ts`, `reconciliation-reports.e2e-spec.ts`) |
| **Already checked-in or voided ticket** | Atomic `WHERE t.status = 'ISSUED'` matches `0` rows; diagnostic read maps `CHECKED_IN` -> `ALREADY_USED` (with timestamp & scanner name) and `VOIDED`/cancelled event -> `NOT_ELIGIBLE`. | **VERIFIED** (`checkin.e2e-spec.ts`) |

---

## 3. Targeted Test Coverage & Actual Execution Results (`eventora_test`)

Executed safely against `eventora_test` on 2026-12-13 without modifying source files, migrations, or `eventora`:

- **Targeted Backend Unit Suites (`vitest run`):** **7/7 files passed, 36/36 tests passed**:
  - `src/config/env.validation.spec.ts` (`14/14`)
  - `src/tickets/qr-credential.service.spec.ts` (`1/1`)
  - `src/payments/providers/jazzcash.provider.spec.ts` (`6/6`)
  - `src/orders/orders.service.spec.ts` (`3/3`)
  - `src/payments/payments-reconciliation.service.spec.ts` (`2/2`)
  - `src/checkin/checkin.service.spec.ts` (`7/7`)
  - `src/payments/payments.service.spec.ts` (`3/3`)
- **Targeted Backend PostgreSQL E2E Suites (`vitest run --config ./vitest.config.e2e.ts` on `eventora_test`):** **5/5 files passed, 12/12 tests passed**:
  - `test/orders.e2e-spec.ts` (`3/3`)
  - `test/payments-tickets.e2e-spec.ts` (`3/3`)
  - `test/reconciliation-reports.e2e-spec.ts` (`2/2`)
  - `test/jazzcash.e2e-spec.ts` (`2/2`)
  - `test/checkin.e2e-spec.ts` (`2/2`)

*(All `eventora_test` E2E specs use isolated `emailPrefix` cleanup; QA/demo seed records remain intact.)*

---

## 4. Identified Vulnerabilities, Reliability Gaps & Unverified Areas

### 4.1 [Critical / High — REMEDIATED in Checkpoint 7] `NODE_ENV=production` Allows `PAYMENT_PROVIDER=mock`
- **Resolution:** Updated [env.validation.ts](file:///c:/Users/raora/OneDrive/Desktop/Eventora-fulstack/backend/src/config/env.validation.ts#L156-L165), [payments.module.ts](file:///c:/Users/raora/OneDrive/Desktop/Eventora-fulstack/backend/src/payments/payments.module.ts#L31-L47), and [mock-payment.provider.ts](file:///c:/Users/raora/OneDrive/Desktop/Eventora-fulstack/backend/src/payments/providers/mock-payment.provider.ts#L64-L120) so `PAYMENT_PROVIDER=mock` (explicit or omitted default) is rejected at boot and disabled in DI/provider methods when `NODE_ENV=production`, while preserving `'development'` and `'test'`. Covered in [env.validation.spec.ts](file:///c:/Users/raora/OneDrive/Desktop/Eventora-fulstack/backend/src/config/env.validation.spec.ts).
- **Classification:** `VERIFIED` (previously `GAP`).

### 4.2 [High — REMEDIATED in Checkpoint 7] `AMOUNT_MISMATCH` Dead-End & Reconciliation Notification Loop
- **Resolution:** Updated [payments.service.ts](file:///c:/Users/raora/OneDrive/Desktop/Eventora-fulstack/backend/src/payments/payments.service.ts#L868-L934) and [orders.service.ts](file:///c:/Users/raora/OneDrive/Desktop/Eventora-fulstack/backend/src/orders/orders.service.ts#L443-L457):
  1. Persists sanitized mismatch evidence (`last_provider_payload.verifiedMismatch`, `provider_message`, `provider_ref`, `last_checked_at`) onto `public.payments` without marking `payments.status = 'SUCCESSFUL'`.
  2. Suppresses repeated `ORDER_REVIEW_REQUIRED` notifications when `order.status === 'REVIEW_REQUIRED' && order.review_reason === 'AMOUNT_MISMATCH'`.
  3. Keeps `issueTicketsForReviewOrder` strictly blocked (`409 PAYMENT_NOT_SUCCESSFUL`) while allowing `startManualRefund` (under strict `event -> payment -> order` lock order) when `order.review_reason === 'AMOUNT_MISMATCH'` has verified `last_provider_payload` mismatch evidence.
  4. Scopes `findUnresolvedPaymentOrderId` to `o.status IN ('PENDING_PAYMENT', 'REVIEW_REQUIRED')` so refunded/resolved mismatch orders unblock future checkouts for the same event.
- **Classification:** `VERIFIED` (previously `GAP` / `PARTIALLY VERIFIED`, verified in unit + PostgreSQL E2E tests).

### 4.3 [Medium — NOT TESTED] Live JazzCash Sandbox Protocol & Field Semantics (`V1`–`V8`)
- **Location:** [jazzcash.provider.ts](file:///c:/Users/raora/OneDrive/Desktop/Eventora-fulstack/backend/src/payments/providers/jazzcash.provider.ts#L250-L480), [payments.service.ts](file:///c:/Users/raora/OneDrive/Desktop/Eventora-fulstack/backend/src/payments/payments.service.ts#L1010-L1020)
- **Risk:**
  1. `JazzCashProvider.initiate()` includes `pp_Password` in `redirect.fields` returned to the customer's browser for Hosted Checkout HTML form submission. Confirm against official vendor docs (`V1`–`V8`) whether Hosted Checkout `DoTransaction` requires `pp_Password` client-side vs a server-side session token.
  2. `verifyCallback()` and `getStatus()` treat `pp_TxnDateTime` as `providerPaidAt` (`effectivePaidMs <= order.expires_at`). If the live JazzCash gateway echoes back the original request `pp_TxnDateTime` (checkout initiation timestamp) rather than actual customer settlement time, a late settlement while the order is still `PENDING_PAYMENT` could be misclassified as on-time.
  3. `JazzCashProvider` has only been verified with mocked HTTP/callback payloads, not live sandbox credentials.
- **Classification:** `NOT TESTED` (external vendor dependency).

### 4.4 [Low — Mostly REMEDIATED in Checkpoint 7] Minor Edge & Test Coverage Items
1. **Required `pp_MerchantID` in `JazzCashProvider.verifyCallback()` — REMEDIATED:** [jazzcash.provider.ts](file:///c:/Users/raora/OneDrive/Desktop/Eventora-fulstack/backend/src/payments/providers/jazzcash.provider.ts#L315-L322) now rejects missing or empty `pp_MerchantID` as well as mismatches; verified in `jazzcash.provider.spec.ts` and `jazzcash.e2e-spec.ts`. (`VERIFIED`)
2. **Parallel identical-payment callback race (`Promise.all`) & mid-confirmation rollback — REMEDIATED:** Verified in [payments-tickets.e2e-spec.ts](file:///c:/Users/raora/OneDrive/Desktop/Eventora-fulstack/backend/test/payments-tickets.e2e-spec.ts) (`Promise.all` of 3 concurrent callbacks for one `merchantRef` + `ticketsService.issueTicketsForOrder` fault injection rollback and retry recovery). (`VERIFIED`)
3. **Unexpired `INITIATED` order reuse edge (`orders.service.ts:461-490`):** Reusing an unexpired `PENDING_PAYMENT` order preserves its original quantity and attendees per API v1.2, while choosing a different tier creates a separate order until expiry. (`VERIFIED` against API v1.2)
4. **`scanQr` assignment-check outside check-in UPDATE:** Checking `scanner_assignments` precedes `tryAtomicCheckIn` by milliseconds (explicitly accepted in Architecture §8.9; a revocation strictly before scan returns `NOT_ASSIGNED`). (`VERIFIED`)

---

## 5. Checkpoint 7 Re-Verification Summary & Remaining Open Item

- **Backend Build (`nest build`):** Passed.
- **Backend Lint (`oxlint --type-aware src/ test/`):** `0` warnings, `0` errors across `187` files.
- **Full Backend Unit Suite (`vitest run`):** **25/25 files passed, 103/103 tests passed**.
- **Core Transaction PostgreSQL E2E Suites (`vitest run --config ./vitest.config.e2e.ts` against `eventora_test`):** **5/5 files passed, 14/14 tests passed** (`orders.e2e-spec.ts` `3/3`, `payments-tickets.e2e-spec.ts` `5/5`, `reconciliation-reports.e2e-spec.ts` `2/2`, `jazzcash.e2e-spec.ts` `2/2`, `checkin.e2e-spec.ts` `2/2`).
- **Remaining Unverified External Dependency:** Item **4.3 (`V1`–`V8` Live JazzCash Sandbox Protocol & Field Semantics)** remains `NOT TESTED` until sandbox merchant credentials are provisioned.
