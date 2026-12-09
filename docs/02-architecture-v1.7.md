# Eventora — Architecture (MVP v1.7, Final)

Status: FINAL MVP baseline. All decisions of v1.6 are approved (section 20). Only the JazzCash behaviors listed in section 20 still have to be verified against the official documentation and the sandbox, and each has a defined fallback. · Project: Eventora (Secure Event Ticketing & QR-Based Verification System) · Stack: React + NestJS + PostgreSQL + TypeORM · Payment: JazzCash Sandbox · Style: Modular Monolith

## 1. How to use this document

- `01-requirements.md` is the source of truth for product behavior. This file is the source of truth for technical structure and rules. The AI agent reads both, together with AGENTS.md, before every task.
- If something is not written in either document, it is not decided. Ask; do not invent it.
- If the two documents disagree, stop and ask.
- Each rule lives in exactly one place. State transitions live only in section 7. Integrity, locking and payment rules live only in section 8.
- Database design (03-database.md), API design (04-api.md) and the page list (05-ui-pages.md) are derived from this document and must not contradict it.
- Behaviors that depend on JazzCash facts are listed in section 20 (V1 to V8). Until a fact is verified, use the fallback written there. Do not guess the provider's behavior.
- `03-database.md` and `03-database.sql` implement sections 7 and 8 in PostgreSQL (constraints, triggers, indexes). If they ever disagree with this document, stop and ask.

## 2. Product summary

Eventora is a web platform where organizations (for example university societies) create events and sell tickets. Students buy tickets through the JazzCash sandbox, and every ticket gets a signed QR code. Assigned scanners verify tickets at the gate from a mobile browser, duplicate entry is rejected, and organizers see attendance.

## 3. Tech stack

| Layer | Choice |
|---|---|
| Frontend | React + Vite + TypeScript, plain CSS (CSS Modules), React Router, TanStack Query, Axios, react-hook-form + zod, html5-qrcode (scanner), qrcode library (ticket QR image) |
| Backend | Node.js (LTS) + NestJS + TypeScript, class-validator DTOs, Swagger, Jest + Supertest |
| Database | PostgreSQL + TypeORM with migrations |
| Auth | JWT access token + refresh token in HttpOnly cookie, bcrypt, email OTP for verification and password reset |
| Email | Nodemailer over SMTP (Mailtrap or a Gmail app password in development) |
| Payment | PaymentProvider interface with MockProvider and JazzCashProvider |
| Tools | Git/GitHub, Postman/Swagger |

## 4. Architecture style and rules

One NestJS application (modular monolith) plus one React application. No microservices.

1. Layers: Controller → Service → Repository. Controllers handle HTTP only. Services hold business rules. Only the owning module's service writes to its tables (section 5 lists the tables each module owns). The reports module and the recipient lookups of the notifications module are the only exceptions: they run read-only queries across tables.
2. A module uses another module only through that module's exported service.
3. Dependencies are one-way (section 5). No circular imports, and never use forwardRef to hide one.
4. The backend enforces every rule. The frontend is for user experience only: hidden buttons and route guards are not security.
5. Prices and totals are always calculated on the server from database values.
6. Every status change goes through the allowed transitions in section 7. Anything else returns 409.
7. Multi-write operations run in one database transaction. A transaction is never held open during an external HTTP call. When one workflow writes tables of several modules, the orchestrating service opens the transaction and passes its EntityManager to the other modules' services (section 8.5).
8. TypeORM relations are declared only toward modules the declaring module depends on. There are no inverse OneToMany relations across modules, because they create circular imports. Cross-module reads go through services.
9. Every transaction that locks rows follows the lock order and lock modes in 8.9.
10. Notification creation happens after the main transaction commits and never decides whether the main operation succeeds (F12).

## 5. Backend modules

Phase 1 (required for the demo):

| Module | Responsibility | Depends on |
|---|---|---|
| common | guards, decorators, exception filter, pagination, config, health check | none |
| mail | sends emails (OTP codes) and nothing else | common |
| users | profile, account status | common |
| auth | register, email OTP verification, login, refresh, logout, forgot and reset password | users, mail |
| organizations | organization CRUD, organization admins (memberships), public organization page | users |
| notifications | in-app notifications: store, list, unread count, mark read, recipient helpers | organizations, users |
| events | events, ticket types, ticket inventory counters (sold), publish, edit, public search, the event status change to CANCELLED | organizations, notifications |
| orders | checkout, orders, order items, attendee names | events, notifications |
| tickets | ticket issuance, QR credential, my tickets, event cancellation workflow (calls the events service and voids tickets in one transaction) | orders, events, notifications |
| payments | payments, PaymentProvider adapters, callbacks, verification, reconciliation job, payment start (`POST /orders/:id/pay`), resolution of REVIEW_REQUIRED orders | orders, tickets, events, notifications |
| checkin | scanner assignments, scan, attendance | tickets, events, organizations, users, notifications |
| support | customer to organization chat with statuses, shows the linked order and payment info | organizations, orders, payments, users |
| admin | Super Admin: list, suspend and reactivate organizations | organizations, users |
| reports | read-only sales, buyers and attendance stats (build late) | events, orders, tickets |

Allowed direction (arrow means depends on). Nothing may point backwards:

```
auth → users, mail
organizations → users
notifications → organizations, users
events → organizations, notifications
orders → events, notifications
tickets → orders, events, notifications
payments → orders, tickets, events, notifications
checkin → tickets, events, organizations, users, notifications
support → organizations, orders, payments, users
admin → organizations, users
reports → events, orders, tickets
```

Table ownership. Table names are indicative; the final names and columns are decided in `03-database.md`. Only the owning module writes to a table.

| Module | Owns |
|---|---|
| users | users |
| auth | refresh sessions, OTP codes |
| organizations | organizations, organization memberships |
| notifications | notifications |
| events | events, ticket types (including the sold counter) |
| orders | orders, order items, order attendees |
| tickets | tickets |
| payments | payments, order refunds |
| checkin | scanner assignments |
| support | conversations, messages |

Phase 2 (only after Phase 1 is fully tested): email copies of notifications, push and real-time notifications, scanner invitation emails, Super Admin pages for users and events, audit log, full CSRF tokens, image upload, real-time chat and chat attachments, a transactional outbox for notifications.

## 6. Roles and access

One account per person. Roles are contextual, not separate account types.

| Role | How it is obtained | Scope |
|---|---|---|
| CUSTOMER | every registered account | own orders and tickets |
| ORG_ADMIN | creating an organization (automatic), or added by an existing admin of that organization | that organization only |
| SCANNER | assigned by an ORG_ADMIN to a specific event | that event only |
| SUPER_ADMIN | users.is_super_admin flag, set by a seed script, never by public registration | platform |

Permissions:

| Action | Customer | Org Admin | Scanner | Super Admin |
|---|---|---|---|---|
| Browse published events | Yes | Yes | Yes | Yes |
| Buy tickets, view own orders and tickets | Yes | Yes | Yes | Yes |
| Create an organization | Yes | Yes | Yes | Yes |
| Manage own organization, events, ticket types | No | Yes | No | No |
| Cancel own organization's event | No | Yes | No | No |
| Assign scanners, view org stats and buyers | No | Yes | No | No |
| Resolve a REVIEW_REQUIRED order of own organization (re-check payment, issue tickets, refund tracking) | No | Yes | No | No |
| Scan tickets of an assigned event | No | No | Yes | No |
| Start a support conversation as a customer | Yes | Yes (using customer capability) | Yes (using customer capability) | Yes (using customer capability) |
| Read and answer own organization's support inbox | No | Yes | No | No |
| Read and mark own notifications | Yes | Yes | Yes | Yes |
| List, suspend and reactivate organizations | No | No | No | Yes |

Access check order for every protected endpoint:

1. Authenticated
2. Account ACTIVE
3. Required role or membership
4. Resource belongs to that organization or user
5. Current state allows the action

Isolation rules:

- Never trust an organizationId from the client by itself. Verify the membership, then filter every query by that organization.
- Customer queries always filter by the user id taken from the JWT, never from the URL or body.
- A resource that belongs to someone else returns 404, so its existence is not revealed.
- A scanner assigned to Event A cannot scan Event B.
- A suspended organization cannot publish events, sell tickets, or edit events and ticket types. It can still cancel its own events, read its data and answer support chats, and its scanners can still check people in. Issued tickets are never voided automatically, and customers keep access to their orders and tickets.

Access failure responses (one rule for every endpoint):

- 401: missing, invalid or expired token.
- 403: the account is not ACTIVE, or the endpoint needs a platform role (SUPER_ADMIN) the caller does not have.
- 404: the resource does not exist, or it is outside the caller's scope (another customer's order, ticket, conversation or notification, an organization where the caller has no membership, an event the scanner is not assigned to for management endpoints).
- 409: the request is valid but the current state does not allow it. 400 or 422: invalid input.
- Scan outcomes are returned as result codes (F6), not as access errors.

## 7. State machines

This section is the single source of state transitions. Any transition not listed here is rejected with 409. Each transition names the module that performs it.

### 7.1 Simple entities

| Entity | States and allowed transitions |
|---|---|
| User | PENDING_VERIFICATION → ACTIVE (email OTP verified). ACTIVE ↔ SUSPENDED. |
| Organization | ACTIVE ↔ SUSPENDED |
| Event | DRAFT → PUBLISHED → CANCELLED. Ended is derived from end_time, not stored. A PUBLISHED event never returns to DRAFT. |
| Ticket | ISSUED → CHECKED_IN. ISSUED → VOIDED (event cancelled). CHECKED_IN never reverts. |
| Scanner assignment | ACTIVE → REVOKED. Assigning the same user again inserts a new ACTIVE row; the REVOKED row stays as history. |
| Support conversation | OPEN → IN_PROGRESS or RESOLVED. IN_PROGRESS → RESOLVED. RESOLVED → OPEN (the customer replies, see F9). |

### 7.2 Order

Order states: PENDING_PAYMENT, PAID, EXPIRED, REVIEW_REQUIRED, REFUND_PENDING, REFUNDED. There is no separate FAILED order state: EXPIRED means the order was closed without a successful payment, and the payment status FAILED or EXPIRED records why.

| # | From → To | Trigger | Module | Guard |
|---|---|---|---|---|
| O1 | (new) → PENDING_PAYMENT | checkout | orders | event PUBLISHED, organization ACTIVE, sales window open, stock available, no unresolved payment block (F4) |
| O2 | PENDING_PAYMENT → PAID | verified success that is on time | payments | event PUBLISHED, atomic inventory update succeeds, tickets created in the same transaction (8.3) |
| O3 | PENDING_PAYMENT → EXPIRED | provider definitively reports FAILED, EXPIRED or no payment found (no payment found counts only after expires_at); or payment start failed; or no payment exists after expires_at | payments | the payment is moved to FAILED or EXPIRED in the same transaction |
| O4 | PENDING_PAYMENT → REVIEW_REQUIRED | verified success that is late, out of stock, for a cancelled event or has an amount mismatch; or the payment is still unresolved 60 minutes after expires_at | payments | review_reason is recorded |
| O5 | EXPIRED → REVIEW_REQUIRED | verified success arrives for an order that was already closed | payments | review_reason LATE_PAYMENT |
| O6 | REVIEW_REQUIRED → PAID | (a) system: a verified on-time success is discovered later; (b) organizer action ISSUE_TICKETS | payments | same guards as O2; for (b) the payment is already SUCCESSFUL |
| O7 | REVIEW_REQUIRED → EXPIRED | provider definitively reports FAILED, EXPIRED or no payment found for a payment that never succeeded | payments | the payment is not SUCCESSFUL |
| O8 | REVIEW_REQUIRED → REFUND_PENDING | organizer action START_REFUND | payments | the payment is SUCCESSFUL |
| O9 | REFUND_PENDING → REFUNDED | organizer action MARK_REFUNDED | payments | refund reference required |

PAID, EXPIRED (apart from O5) and REFUNDED are final. Review reasons (stored on the order, shown to the organizer): LATE_PAYMENT, OUT_OF_STOCK, EVENT_CANCELLED, PENDING_TIMEOUT, AMOUNT_MISMATCH. When new information arrives while the order is in REVIEW_REQUIRED, the reason is updated.

REVIEW_REQUIRED means an order needs a human decision or more provider information. The customer sees that the order is under review and can open a support chat about it. The organizer sees the order in a needs-review list and resolves it with the actions in 8.8. Except for O6(a), the system never issues tickets for such an order by itself. A REVIEW_REQUIRED order whose payment is INITIATED or PENDING keeps blocking a new checkout by that customer for the same event until the provider returns a final status.

### 7.3 Payment

Payment states: INITIATED, PENDING, SUCCESSFUL, FAILED, EXPIRED.

| # | From → To | Trigger | Guard |
|---|---|---|---|
| P1 | (new) → INITIATED | payment start for an order (one payment per order) | order PENDING_PAYMENT, not expired, event PUBLISHED |
| P2 | INITIATED → PENDING | provider reports PENDING | |
| P3 | INITIATED or PENDING → SUCCESSFUL | verified success | signature valid, order reference, amount and currency match |
| P4 | INITIATED or PENDING → FAILED | provider definitively reports FAILED, or payment start failed | |
| P5 | INITIATED or PENDING → EXPIRED | provider reports EXPIRED or no payment found | only when now is on or after the order's expires_at |
| P6 | FAILED or EXPIRED → SUCCESSFUL | verified success contradicting an earlier final status | the order then goes to REVIEW_REQUIRED (O5) and tickets are never issued automatically |

SUCCESSFUL is final. Refunds are tracked on the order (O8, O9), not on the payment. A provider-reported PENDING is stored as PENDING and is never treated as a failure.

## 8. Critical integrity rules (single source)

8.1 Money. Stored as integer paisa, currency PKR. Order items store a price snapshot. Total = sum of unit price snapshot × quantity. Later price changes never affect existing orders.

8.2 Inventory. ticket_types has quantity and sold. There are no temporary reservations.

- Only the events module changes `sold`, through one atomic statement: `UPDATE ticket_types SET sold = sold + :q WHERE id = :id AND sold + :q <= quantity`. Zero updated rows means no stock. It runs only inside the confirmation transaction (8.3) or ISSUE_TICKETS (8.8).
- At checkout: reject early if quantity − sold is less than the requested amount. This early check is advisory only.
- A ticket type quantity is reduced only with `UPDATE ticket_types SET quantity = :q WHERE id = :id AND sold <= :q`. Zero updated rows means the quantity cannot go below sold.
- The sum of ticket type quantities must not exceed event capacity. Creating or editing ticket types, and changing capacity, takes the event row `FOR UPDATE` (8.9) and checks the sum, so two parallel edits cannot break the rule.
- The database also keeps the checks `sold >= 0` and `sold <= quantity` as a last line of defense.

8.3 Payment result processing and idempotency. Every provider result, whatever its source, goes through one function owned by the payments module: `applyProviderResult(paymentId, result, source)`. The sources are the provider callback or browser-return route, the throttled status check triggered by order polling, the reconciliation job, and the organizer's RECHECK_PAYMENT.

1. Outside any transaction: verify the result (signature with a timing-safe comparison first, then order reference, amount and currency) and, where the provider offers it, ask for the current status (8.6). An invalid signature is rejected and changes nothing.
2. Open one transaction and take the locks in the order of 8.9: event row (shared), then payment row, then order row. Re-read all statuses after locking.
3. If the payment is already SUCCESSFUL, or the order is PAID, REFUND_PENDING or REFUNDED, return the stored outcome with no side effects (duplicate delivery).
4. Otherwise apply the first matching row of the table below, commit, then create notifications (F12).

| Verified provider result | State found under the locks | Outcome |
|---|---|---|
| SUCCESSFUL, on time | event PUBLISHED, stock allocated; order PENDING_PAYMENT or REVIEW_REQUIRED | payment SUCCESSFUL, tickets issued, order PAID (O2, O6a) |
| SUCCESSFUL, on time | event PUBLISHED, no stock | payment SUCCESSFUL, no tickets, order REVIEW_REQUIRED, reason OUT_OF_STOCK |
| SUCCESSFUL, on time | event CANCELLED | payment SUCCESSFUL, no tickets, order REVIEW_REQUIRED, reason EVENT_CANCELLED |
| SUCCESSFUL, not on time | any open order | payment SUCCESSFUL, no tickets, order REVIEW_REQUIRED, reason LATE_PAYMENT |
| SUCCESSFUL | payment FAILED or EXPIRED, or order EXPIRED | payment SUCCESSFUL (P6), no tickets, order REVIEW_REQUIRED, reason LATE_PAYMENT (O5) |
| SUCCESSFUL with valid signature but amount, currency or order reference does not match | order not PAID | payment unchanged, order REVIEW_REQUIRED, reason AMOUNT_MISMATCH, security event logged |
| PENDING | payment INITIATED or PENDING | payment PENDING, nothing else changes |
| FAILED | payment INITIATED or PENDING | payment FAILED, order EXPIRED (O3, O7) |
| EXPIRED, or no payment found while now ≥ expires_at | payment INITIATED or PENDING | payment EXPIRED, order EXPIRED (O3, O7) |
| provider unreachable or unknown answer | any | nothing changes, try again on the next run |
| (job rule) payment still INITIATED or PENDING 60 minutes after expires_at | order PENDING_PAYMENT | order REVIEW_REQUIRED, reason PENDING_TIMEOUT, payment unchanged (O4) |

On time. A verified success is on time when its payment time is on or before the order's expires_at. The payment time is `provider_paid_at`, the provider's own timestamp, when the provider supplies one that is covered by the verified signature or the status inquiry. Otherwise it is `verified_at`, the moment Eventora verified the result. So a success learned after expires_at is still on time if its trusted provider timestamp is on or before expires_at. A success without a trusted provider timestamp that Eventora verifies after expires_at is not on time. This is the rule of FR-PAY-07 and FR-PAY-11 in `01-requirements.md` v1.1. MockProvider always supplies a timestamp. If the JazzCash sandbox supplies a trusted timestamp it is always used; the `verified_at` fallback applies only when it does not (V3 in section 20).

Uniqueness that backs these rules: payments.merchant_ref (our reference, sent to the provider) and payments.provider_ref (the provider's reference, once known) are unique; there is one payment per order (unique order id); tickets are unique per (order_item_id, seq_no). The merchant reference of a payment is never overwritten, because a late callback for an overwritten reference could not be matched to any payment. Double-click protection at checkout uses the advisory lock described in F4.

8.4 Check-in atomicity. One statement only, with every eligibility rule inside it: `UPDATE tickets t SET status = 'CHECKED_IN', checked_in_at = now(), checked_in_by = :scannerId FROM events e WHERE t.id = :id AND t.event_id = :eventId AND t.status = 'ISSUED' AND e.id = t.event_id AND e.status = 'PUBLISHED' AND now() >= e.start_time - interval '2 hours' AND now() <= e.end_time`. One affected row means success. Zero rows means already used or not eligible; read the ticket afterwards only to choose the result code (INVALID, WRONG_EVENT, ALREADY_USED or NOT_ELIGIBLE). Never read first and then write. Putting the window and the event inside the statement removes the gap between a separate check and the update, and it also covers a scan that races with an event cancellation.

8.5 Transactions. These are each one transaction:

- Create organization plus its admin membership.
- Create order plus order items (orders module).
- Payment start: create the payment row in its own short transaction; the provider call happens after it commits.
- Payment confirmation (8.3): payment, inventory, order and tickets.
- ISSUE_TICKETS (8.8): inventory, order and tickets.
- Event cancellation (F7): event CANCELLED plus all ISSUED tickets VOIDED.
- Creating or editing ticket types and capacity.

Cross-module transactions. The orchestrating service opens one transaction and passes its EntityManager to the other modules' services. Each module still changes only its own tables, through its own service.

- Every method that can run inside a transaction takes `manager?: EntityManager` as its last parameter and uses `(manager ?? this.dataSource).getRepository(Entity)`.
- Only the orchestrator starts a transaction. No nested transactions.
- Nothing inside a transaction waits for the network.
- A decision such as "no stock" or "event cancelled" is a normal result that is committed (order REVIEW_REQUIRED). It is never signalled by throwing, because throwing would roll back the payment record.

Payment confirmation sequence. PaymentsService is the orchestrator and the only code that opens this transaction. Each step is a call to the owning service:

1. EventsService locks the event row in shared mode and returns its status.
2. PaymentsService locks the payment row (it owns payments).
3. OrdersService locks the order row and returns it.
4. PaymentsService applies the decision table of 8.3.
5. If tickets are to be issued: EventsService allocates inventory with the atomic statement of 8.2. If it reports no stock, steps 6 and 7a are skipped and 7b records REVIEW_REQUIRED.
6. TicketsService creates the tickets with their QR credentials.
7. OrdersService marks the order PAID (7a) or REVIEW_REQUIRED with a reason (7b). PaymentsService writes its own payment row (status, provider_paid_at, verified_at, last_checked_at).

8.6 External calls. Save the pending payment first and call the provider outside any transaction and without holding any lock. When a result arrives, verification happens before any transaction opens and has two parts: (1) a local check of the signature (timing-safe comparison), the order reference, the amount and the currency; (2) where the provider offers it, a status inquiry over HTTP. Only after both succeed does the confirmation transaction start. Inside it the statuses are re-read under the locks.

8.7 Event edits and ticket types. Price changes apply to future orders only. A DRAFT event can be edited freely. A PUBLISHED event allows date, time and venue changes (requirement FR-EVENT-07); such a change notifies purchasers with tickets in ISSUED or CHECKED_IN status, plus the organization's other admins except the editor (F12). Edits take the event row `FOR UPDATE` and are rejected with 409 if the event is not DRAFT or PUBLISHED. Ticket types and capacity: the name, price and sales window of a ticket type can be edited while the event is DRAFT or PUBLISHED; new ticket types can be added; a quantity can be raised (the sum must stay within capacity) or lowered (never below sold); capacity can be raised, and lowered only down to the sum of the ticket type quantities. A ticket type with sold = 0 that no order refers to can be deleted while the event is not CANCELLED, except the last ticket type of a PUBLISHED event. A DRAFT event can be deleted after its ticket types. A PUBLISHED or CANCELLED event is never deleted. No other business data is ever deleted.

8.8 Review-required orders. Only an ORG_ADMIN of the order's organization can resolve one, and only through these actions:

- RECHECK_PAYMENT: asks the provider for the status outside any transaction, then runs `applyProviderResult` with source ORGANIZER_RECHECK (8.3). The outcome is whatever the decision table gives: for example payment SUCCESSFUL, order EXPIRED, or the order completed when the result is a verified on-time success and stock and event allow it.
- ISSUE_TICKETS: allowed only if the order is REVIEW_REQUIRED, the payment is SUCCESSFUL (a status only provider verification can set) and the event is PUBLISHED. It runs one transaction with the lock order of 8.9 (event shared, payment, order): the atomic inventory statement of 8.2 must update one row, then the tickets are created and the order becomes PAID. If the stock statement updates 0 rows, the request fails with 409 OUT_OF_STOCK, nothing changes and the order stays REVIEW_REQUIRED. Tickets are never created twice (8.3).
- START_REFUND: REVIEW_REQUIRED → REFUND_PENDING, only when the payment is SUCCESSFUL. The refund itself is made manually outside Eventora, through JazzCash or the applicable payment channel.
- MARK_REFUNDED: REFUND_PENDING → REFUNDED. It requires a refund reference and an optional note, and records who resolved it and when.

An organizer can never mark a payment successful, change an amount, or bypass the stock check. If the provider reports PENDING, no ticket issuance or refund is allowed yet. If the provider definitively reports FAILED, EXPIRED or no payment found for a payment that never succeeded, the order becomes EXPIRED and no refund is required. Refund tracking covers REVIEW_REQUIRED orders only; refunds for cancelled events stay manual and untracked in Phase 1.

8.9 Locking protocol and race rules.

Lock order. Every transaction that locks several rows takes them in this order and never in reverse: (1) the event row, (2) the payment row, (3) the order row, (4) ticket type rows (through the atomic statements of 8.2), (5) ticket rows. A transaction never locks an event row after it has locked a payment, order or ticket row. All of this works at the default READ COMMITTED isolation level. SERIALIZABLE is not needed.

Lock modes on the event row (PostgreSQL row locks):

- `FOR SHARE`: payment confirmation, ISSUE_TICKETS and order creation at checkout. Many of them can run at the same time.
- `FOR UPDATE`: event cancellation, publishing, event edits, ticket type and capacity edits. These wait for the running confirmations and block new ones until they commit.
- After taking the event lock, the transaction re-reads the event status. It never relies on a status read before the lock.
- The database triggers that guard ticket type and capacity edits also lock the event row (`FOR NO KEY UPDATE`). Application code takes the event lock first, as above, so those triggers never wait in the wrong order.
- A confirmation does not know the event before it reads the payment. It first reads the payment, order and event ids without locking (they never change), then takes the locks in the order above and re-reads every status.

Race matrix:

| Concurrent operations | Protection | Result |
|---|---|---|
| Payment confirmation and event cancellation | confirmation takes the event shared lock, cancellation takes the exclusive lock | Confirmation first: tickets are issued, then the cancellation voids them with the others. Cancellation first: the confirmation sees CANCELLED and records REVIEW_REQUIRED with reason EVENT_CANCELLED. No ticket is ever issued for a cancelled event |
| ISSUE_TICKETS and event cancellation | same locks | same two outcomes |
| Checkout and event cancellation | order creation takes the event shared lock and re-checks PUBLISHED | no order is created after the cancellation commits |
| Payment start and event cancellation | payment start re-checks that the event is PUBLISHED | refused with 409 for a cancelled event. A customer who already paid at the provider goes to REVIEW_REQUIRED and the refund path |
| Two confirmations for the same payment | payment row lock, then state re-check | the second is a no-op |
| Confirmations when one ticket is left | atomic inventory statement | one gets the ticket, the other goes to REVIEW_REQUIRED (OUT_OF_STOCK) |
| Reconciliation job and a callback | payment row lock | the first wins, the other re-reads the new state |
| Ticket quantity edit and a confirmation | atomic statements `sold + :q <= quantity` and `sold <= :q` | no oversell, no quantity below sold |
| Two ticket type or capacity edits | event exclusive lock | the capacity sum rule holds |
| Scan and event cancellation | atomic check-in statement (8.4) and the cancellation's `WHERE status = 'ISSUED'` | a ticket is either CHECKED_IN or VOIDED, never both |
| Two scans of one ticket | atomic check-in statement | exactly one VALID |
| Scan and scanner revocation | the assignment is checked a few milliseconds before the atomic update | accepted: a scan already in progress may still succeed |
| Double-click on checkout | advisory transaction lock on (user, event), then the reuse and block checks | one order |
| Two reconciliation runs overlapping | the job never starts a second run while one is active; every result is applied under the locks | no duplicate effects |

## 9. Core flows

### F1. Register and login

1. Register with name, email, password and optional roll number. The account is created as PENDING_VERIFICATION and a 6-digit OTP is emailed.
2. The user submits the OTP. On success the account becomes ACTIVE. Login checks the password first and only then the account status, so a response never reveals whether an email is registered: a wrong password and an unknown email give the same generic error. After a correct password on a PENDING_VERIFICATION account, login is refused with EMAIL_NOT_VERIFIED and the user can request a new OTP.
3. Login returns an access token (15 minutes, kept in memory by the frontend) and sets a refresh token (7 days) as an HttpOnly cookie.
4. The refresh token is stored hashed in the database, one row per login session (several devices are allowed), and rotated on every refresh. The previous token stays acceptable for 10 seconds (it returns a new access token without rotating again), so two browser tabs refreshing at the same moment do not log the user out. Presenting an already rotated token after that window revokes the whole session (possible theft). Logout deletes only that session.
5. Forgot password: the user enters an email and receives an OTP. The response is the same whether or not the email exists. The user then submits email, OTP and the new password. On success all refresh sessions of that user are revoked.
6. OTP rules (verification and password reset): 6 random digits, stored as a keyed hash (HMAC with a server secret, because a plain hash of 6 digits is easy to brute-force if the database leaks), valid for 10 minutes, single use, at most 5 wrong attempts, 60 seconds between resend requests. A newer OTP of the same purpose invalidates the older one.
7. If the email cannot be sent, registration still succeeds and the user can use resend. Emails are sent outside any database transaction.
8. Register, login, OTP and forgot-password endpoints are rate limited.

### F2. Create organization

Any logged-in user submits name and slug. The organization and the creator's ORG_ADMIN membership are created in one transaction. Slug is unique. An ORG_ADMIN can add another registered user as ORG_ADMIN by email.

### F3. Create and publish an event

1. ORG_ADMIN creates an event as DRAFT: title, category, description, venue, start, end, capacity, cover image URL. Categories: Technology, Seminar, Sports, Concert, Competition.
2. ORG_ADMIN adds ticket types: name, price, quantity, optional sales start and end.
3. Publish succeeds only if the organization is ACTIVE, at least one ticket type exists, the start time is in the future, and ticket quantities fit the capacity.

### F4. Checkout and payment

1. The customer chooses an event, a ticket type, a quantity from 1 to 10 and an attendee name for every ticket.
2. `POST` checkout (orders module). One transaction: take an advisory transaction lock on (user, event), lock the event row `FOR SHARE` (8.9), then check that the event is PUBLISHED, the organization is ACTIVE, the sales window is open, stock is enough (early check only) and no unresolved payment blocks this user for this event (rule below). If the same user already has an unexpired PENDING_PAYMENT order for the same event and ticket type, return that order. Otherwise calculate the total on the server and create the order (PENDING_PAYMENT, expires_at = now + 15 minutes) with its items.
3. `POST /orders/:id/pay` (payments module). The caller must own the order (404 otherwise). It is refused with 409 if the order is not PENDING_PAYMENT, is past expires_at, its event is no longer PUBLISHED, or a payment already exists (one payment per order). It creates the payment (INITIATED) in its own short transaction, then calls provider.initiate() outside any transaction, then returns the redirect data. If initiate() fails, the payment becomes FAILED and the order EXPIRED in one transaction, so the customer can check out again.
4. The customer pays on the provider page.
5. The result reaches the backend through the route the provider supports: a server-to-server callback, a browser return, or both (confirm in the official documentation). The backend verifies it and runs `applyProviderResult` (8.3). A browser-return route verifies the result and then redirects the browser to the frontend result page. The browser return is never proof of payment.
6. The result page polls `GET /orders/:id` until the status is final. While the payment is INITIATED or PENDING, this request may trigger one throttled provider status check per payment (at most one every 15 seconds).
7. If the customer leaves the provider page without paying, nothing re-opens the payment. The order expires after 15 minutes and the customer starts a new checkout.

One order contains one ticket type (1 to 10 tickets). If the order expires, the customer simply starts a new checkout and the old order is kept.

Checkout block. A new checkout for an event is refused with 409 PAYMENT_STILL_PENDING while the same user has, for that event, an order with an unresolved payment: payment INITIATED on an order that is past expires_at, or payment PENDING on any order, including one already in REVIEW_REQUIRED. INITIATED past expiry is included, otherwise a customer could pay twice in the gap before the first reconciliation. The block ends when the provider returns a final status. A REVIEW_REQUIRED order whose payment is SUCCESSFUL does not block checkout; its resolution continues separately. Double clicks are serialized by the advisory lock of step 2, so the reuse and block checks are race-free.

### F5. Ticket issuance

Inside the confirmation transaction, TicketsService (the owner of the tickets table) creates one ticket per purchased unit, with its attendee name and QR credential (section 11), when the orchestrator calls it (8.5). Issuance happens only after verified payment.

### F6. Scan and check-in

1. The scanner opens an assigned event and the camera scans the QR.
2. The frontend sends POST /api/v1/checkin/scan with eventId and the QR string.
3. The backend checks the scanner is authenticated and ACTIVE, has an ACTIVE assignment for that event, and the QR signature is valid.
4. The backend finds the ticket and checks it belongs to that event.
5. The event must be PUBLISHED and the time must be between 2 hours before start and the event end.
6. The atomic update from 8.4 runs.

Result codes: VALID, ALREADY_USED, INVALID, WRONG_EVENT, NOT_ELIGIBLE, NOT_ASSIGNED.

- VALID returns the attendee name, ticket type, and the purchaser roll number if present, so staff can match the student card.
- ALREADY_USED returns the check-in time and the scanner name.
- A QR proves the ticket is real, not who is holding it. Identity is checked by staff against the student card.

### F7. Cancel an event

ORG_ADMIN cancels a PUBLISHED event. No Super Admin approval is needed. The workflow is hosted in the tickets module, because it needs both events and tickets and the events module must not depend on tickets.

1. Authorize: the caller is an ORG_ADMIN of the event's organization (a suspended organization may still cancel).
2. One transaction: lock the event row `FOR UPDATE` and re-read its status; if it is not PUBLISHED, fail with 409.
3. Still inside the transaction, after the lock, capture the distinct purchaser user ids of the event's tickets in ISSUED or CHECKED_IN status. The lock guarantees that no payment confirmation can add a ticket after this capture, so no purchaser is missed. Capturing before the transaction would miss tickets issued in between.
4. EventsService sets the event to CANCELLED. TicketsService sets all ISSUED tickets to VOIDED. CHECKED_IN tickets are not changed.
5. After the commit, notify the captured purchasers and the organization's other admins except the admin who cancelled (F12).

Consequences. Sales stop, check-in is blocked, and payment start refuses the event. Orders in PENDING_PAYMENT are left alone: if their customer still pays at the provider, the payment goes to REVIEW_REQUIRED with reason EVENT_CANCELLED and the refund path of 8.8. Refunds for cancelled events are handled manually by the organizer outside the system. Cancellation is allowed even when the organization is suspended. Cancelling a single ticket is not supported.

### F8. Assign scanners

ORG_ADMIN assigns an existing registered user by email to an event. Many scanners per event and many events per scanner are allowed. Revoking sets the assignment to REVOKED and stops future scans. Assigning the same user again inserts a new ACTIVE assignment row, and the old REVOKED row stays as history. No invitation emails in Phase 1. The scanner gets an in-app notification (F12). A scan that is already being processed when the assignment is revoked may still succeed, because the assignment is checked a few milliseconds before the atomic update (accepted).

### F9. Support chat

1. A customer starts a conversation from an event page, an organization page or an order page. A conversation started from an order is linked to that order. There is at most one conversation that is not RESOLVED per customer, organization and order (or per customer and organization when no order is linked).
2. The customer and the ORG_ADMINs of that organization exchange plain-text messages up to 1000 characters. A message from the organization shows which admin wrote it.
3. The organization dashboard has a Support Inbox with all conversations, an unread marker, the latest activity and a status filter.
4. A new conversation is OPEN. An ORG_ADMIN can set it to IN_PROGRESS or RESOLVED. When the customer replies to a RESOLVED conversation, it becomes OPEN again.
5. For a linked order the organizer sees the order id, order status, payment status, amount and payment reference next to the chat, with a shortcut to the actions in 8.8. The customer sees the order status.
6. Only the customer who owns the conversation and the ORG_ADMINs of the linked organization can read or write it. Scanner and Super Admin accounts may start a conversation only through their ordinary customer capability; those platform/event roles grant no extra access to another user's conversation. Organization membership alone does not let an admin read a conversation belonging to a different organization. Anyone outside the permitted participants gets 404.
7. Phase 1 has no WebSockets, attachments or typing indicators: the page loads messages when opened and polls every 10 seconds. Messages are rate limited.
8. Chat keeps working when the organization is suspended.
9. An order in REVIEW_REQUIRED shows a Contact organizer button that opens (or continues) the conversation with that order attached.

Conversation details:

- A customer reply to a RESOLVED conversation reopens it only if no other unresolved conversation exists for the same customer, organization and order (or no order). Otherwise the reply is refused with 409 CONVERSATION_ALREADY_ACTIVE and the customer is sent to the unresolved one. This keeps the uniqueness rule of item 1 true at all times and is backed by partial unique indexes in the database.
- Unread markers are kept per side (customer side and organization side), not per admin. Any admin opening a conversation marks the organization side as read.
- Every message write re-checks that the sender is still the owning customer or a current ORG_ADMIN of that organization.
- Polling of messages (GET) and posting messages are rate limited separately (section 12).

### F10. Super Admin (minimal)

SUPER_ADMIN logs in through the normal login (the first one is created by a seed script). One page lists all organizations with name, slug, status, number of events and created date, with Suspend and Reactivate buttons. These change only the organization status (ACTIVE ↔ SUSPENDED). They never delete or void anything.

### F11. Discovery and organization views

- The public events list shows only PUBLISHED events. It supports title search, a category filter and a date-range filter, is sorted by start date (soonest first) and is paginated.
- The organization public page /o/:slug shows the organization name, description and its published events.
- Buyers list: an ORG_ADMIN sees, per event, a read-only list of attendee name, ticket type, purchaser name and check-in status.

### F12. In-app notifications

Notifications are rows in a notifications table, shown by a bell with an unread count in the header. The frontend polls the unread count every 30 seconds. A user can open the list (paginated), mark one notification as read, or mark all as read, and can only read their own notifications.

| Event | Customer (purchaser) | Organization admins | Scanner |
|---|---|---|---|
| Ticket purchase successful | Yes | Yes | No |
| Payment failed or expired | Yes | No | No |
| Event date, time or venue changed | Yes (purchasers of ISSUED or CHECKED_IN tickets) | Yes (all except the editor) | No |
| Event cancelled | Yes (purchasers captured inside the cancellation transaction, F7) | Yes (all except the one who cancelled) | No |
| Scanner assigned to an event | No | No | The assigned scanner |
| Order needs review (any REVIEW_REQUIRED cause) | Yes | Yes | No |
| Review resolved (tickets issued, refund started, refund completed) | Yes | No | No |

Rules:

- Notifications are created after the main transaction commits. A failure to create one is logged and never rolls back a payment, ticket or event change.
- A notification can be lost if the server stops between the commit and the insert. This is accepted for the MVP. The information is not lost for the important case: an order that needs review also appears in the organizer's needs-review list and in the customer's order page. A transactional outbox is a Phase 2 option.
- Recipients are distinct user ids (one notification per purchaser even if the purchaser has several orders). For event changes they come from one bulk query on the event's tickets. For cancellation they are captured inside the cancellation transaction (F7). Large recipient lists are inserted in chunks of 1000.
- Attendees are names, not accounts, so only purchasers are notified.
- Each notification has a type, a short title and text, and a link to the order, event or conversation it is about.
- Only OTP emails are sent in Phase 1. Email copies of notifications, push and real-time delivery are Phase 2.

### F13. Resolve a review-required order

1. The organizer opens the needs-review list (or the linked support conversation) and sees the order, the review reason, the payment status, the amount and the payment reference.
2. The organizer may re-check the payment with the provider (RECHECK_PAYMENT). The result goes through `applyProviderResult` (8.3). If it is a verified on-time success and stock and event allow it, the order is completed automatically (O6a). Otherwise the order stays in review with the updated payment status.
3. If the payment is SUCCESSFUL and tickets are still available, the organizer issues the tickets (ISSUE_TICKETS).
4. If the payment is SUCCESSFUL but tickets are unavailable or the event is cancelled, the organizer starts a manual refund, makes it outside Eventora, and records the refund reference (START_REFUND, MARK_REFUNDED).
5. If the provider still reports PENDING or cannot be reached, the order remains under review and no ticket issuance or refund is allowed yet.
6. If the provider definitively reports FAILED, EXPIRED or no payment found for a payment that never succeeded, the order becomes EXPIRED and no refund is required.
7. The customer is notified at each resolution step and sees the order status. All rules are in 8.8.

## 10. Payment design

- PaymentProvider interface: `initiate(order, payment)` returns the redirect data. `verify(payload)` checks a result that reached the backend. `getStatus(payment)` asks the provider for the current status. Every result has: status (SUCCESSFUL, PENDING, FAILED, EXPIRED, NOT_FOUND or UNKNOWN when the provider cannot be reached), provider reference, order reference, amount, currency and, only when the provider supplies one that is covered by the signature or the inquiry, the provider's payment time.
- Two adapters: MockProvider (default for development and tests; a fake hosted page with Success and Fail buttons that calls the same backend route with a signed payload, and that can also simulate a pending, a late and an un-timestamped payment) and JazzCashProvider (sandbox). Selected by the PAYMENT_PROVIDER environment variable (mock or jazzcash).
- Both adapters feed the same function, `applyProviderResult` (8.3). Only the adapters differ. A slow sandbox never blocks development, and tests run offline.
- Things that must be confirmed in the official JazzCash documentation and the sandbox before the JazzCash adapter is built. Nothing here is assumed: how the result reaches the backend (server callback, browser return or both), the signature fields and hash construction, whether a status inquiry exists and its rate limits, whether and in which time zone a payment timestamp is returned, whether a transaction expiry time can be sent, whether the same transaction reference can be submitted twice, and which test accounts the sandbox provides.
- Orders expire 15 minutes after creation (expires_at). Where the provider supports a transaction expiry time, set it equal to expires_at, so a customer cannot pay after the order has expired.
- One payment per order in Phase 1. A payment is created by `POST /orders/:id/pay`. It is never re-initiated, and its merchant reference is never overwritten. A FAILED payment, or a failed payment start, ends the order (O3) and the customer starts a new checkout. A later improvement, once the sandbox confirms that the same reference can be re-submitted (V6), is re-posting the stored request while the payment is INITIATED.
- Entry points for results, all calling `applyProviderResult`: the provider callback or browser-return route (public, signature-protected, small request size limit, rate limited, never trusting the browser); the throttled status check triggered by `GET /orders/:id`; the reconciliation job; and RECHECK_PAYMENT.

Reconciliation job. It runs every minute and is the only place where time decides a payment's fate.

1. It never starts while a previous run is still active, and it handles a limited batch per run (for example 20 payments) so provider rate limits are respected.
2. It selects candidates without locks: (a) payments in INITIATED or PENDING whose order is PENDING_PAYMENT and past expires_at, or whose order is REVIEW_REQUIRED; (b) orders in PENDING_PAYMENT past expires_at that have no payment row at all.
3. A payment is due when it was last checked more than 1 minute ago during the first 60 minutes after expires_at, and more than 5 minutes ago after that. The check time is stored in `last_checked_at`.
4. For each due payment it calls `getStatus` outside any transaction, then runs `applyProviderResult` under the locks of 8.9. For an order without a payment, it sets the order to EXPIRED with a conditional update (`WHERE id = :id AND status = 'PENDING_PAYMENT'`).
5. A PENDING or INITIATED answer is not a failure. The order stays PENDING_PAYMENT and a new checkout for that event stays blocked (F4). When the payment is still INITIATED or PENDING 60 minutes after expires_at, the order moves to REVIEW_REQUIRED with reason PENDING_TIMEOUT. The payment stays as it is and the job keeps checking every 5 minutes until the provider returns a final status.
6. An unreachable provider is not a final answer. Nothing changes and the next run tries again.

Outcomes in plain words:

- Paid on time: tickets are issued and the order is PAID.
- Not paid: the provider confirms it, and the order is EXPIRED. The customer can check out again.
- Still pending: the order waits, checkout for that event is blocked, and after 60 minutes it goes to review.
- Paid late, out of stock, event cancelled, or amount mismatch: the order goes to REVIEW_REQUIRED and the organizer resolves it (8.8).

## 11. QR credential

- QR text = ticketId + '.' + signature, where signature = base64url(HMAC-SHA256(ticketId, QR_SECRET)).
- It contains no personal data. QR_SECRET exists only in the backend environment.
- Scan verification checks the signature first (forged codes are rejected without a database hit), then looks up the ticket by id.
- The QR image is generated in the frontend from this string. No image files are stored.
- The scan endpoint checks that the event id and the ticket id are well-formed UUIDs before any database lookup, so malformed input never reaches the database.

## 12. Security baseline (MVP)

- bcrypt for passwords. OTP codes and refresh tokens are stored hashed (OTP as a keyed HMAC, refresh tokens as a SHA-256 hash of a long random value). Helmet enabled. CORS allowlist for the frontend origin, with credentials.
- Refresh cookie: HttpOnly, Secure in production, SameSite=Lax, path limited to /api/v1/auth. Only /auth/refresh and /auth/logout use the cookie, and both reject requests whose Origin header is missing or not in the allowlist. Frontend and backend must be same-origin (Vite proxy in development, one domain or a rewrite in deployment), because cross-site hosting breaks the cookie. Full CSRF tokens come in Phase 2.
- Refresh token rotation with a 10-second grace window and reuse detection (F1).
- Every protected request loads the user's current account status and checks it is ACTIVE. An access token alone is not trusted for the account status.
- Login checks the password before the account status, and error messages never reveal whether an email exists. Registration of an existing email is rejected; rate limits limit enumeration.
- DTO validation with whitelist and forbidNonWhitelisted on every endpoint. Descriptions and chat messages are plain text. The frontend never renders them as HTML.
- Rate limits (@nestjs/throttler): auth, OTP and forgot-password 10 per minute per IP; checkout 10 per minute per user; scan 60 per minute per user; chat messages (POST) 20 per minute per user; chat message polling and notification polling 60 per minute per user each. The application runs behind a proxy in deployment, so the proxy setting must be configured for the real client IP.
- The payment callback and return routes are public. They are protected by the provider signature, a small request size limit, rate limiting and idempotent processing. Signature failures and amount mismatches are logged as security events without secrets.
- QR signatures are compared with crypto.timingSafeEqual after a length check.
- Pagination: default 20, maximum 100. Image URLs: https only, maximum 500 characters.
- Swagger enabled only in development.
- Secrets only in .env, never committed. .env.example is committed.
- Errors never expose stack traces or database details. Logs never contain passwords, OTPs, tokens or payment secrets.

## 13. Conventions

| Topic | Rule |
|---|---|
| IDs | UUID v4 |
| Naming | database snake_case plural tables, code camelCase, enums UPPER_SNAKE |
| Time | timestamptz in UTC, shown in PKT in the UI |
| Money | integer paisa, currency PKR |
| API prefix | /api/v1 |
| Success body | { data, meta? } |
| Error body | { statusCode, error, message, details? } |
| Pagination | ?page=1&limit=20 (maximum 100) and meta { page, limit, total } |
| Schema changes | TypeORM migrations only. synchronize is always false. |

Environment variables: DATABASE_URL, JWT_ACCESS_SECRET, JWT_REFRESH_SECRET, QR_SECRET, PAYMENT_PROVIDER, OTP_SECRET, JAZZCASH_MERCHANT_ID, JAZZCASH_PASSWORD, JAZZCASH_INTEGRITY_SALT, JAZZCASH_RETURN_URL, FRONTEND_URL, SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM.

Error codes the API must use (the body field `error`): EMAIL_NOT_VERIFIED, PAYMENT_STILL_PENDING, OUT_OF_STOCK, CONVERSATION_ALREADY_ACTIVE, INVALID_TRANSITION, EVENT_NOT_AVAILABLE (event not published or cancelled), PAYMENT_ALREADY_STARTED, ORDER_EXPIRED. Other codes are decided in `04-api.md`.

## 14. Project structure

```
eventora/
  AGENTS.md
  README.md
  docs/
    01-requirements.md  02-architecture.md  03-database.md
    04-api.md  05-ui-pages.md  PROGRESS.md
  backend/
    src/
      common/
      mail/  users/  auth/  organizations/  notifications/
      events/  orders/  tickets/  payments/  checkin/
      support/  admin/  reports/
      database/migrations/
    test/
  frontend/
    src/
      api/            axios instance + per-feature api files
      features/       auth, events, checkout, orders, org-dashboard,
                      scanner, support, notifications, admin
      components/     shared UI
      routes/         route config and guards
```

Each backend module folder contains its entity, DTOs, service, controller and module file.

## 15. Frontend

Pages:

- Public: events list (search and filters), event detail, organization page, login, register, verify email (OTP), forgot and reset password.
- Every logged-in user: notification bell with unread count, and a notifications page.
- Customer: checkout, payment result (pending, success, failed, under review), my orders, my tickets (with QR), support chat.
- Org admin: create organization, dashboard, event form, ticket types, event orders and buyers, needs-review orders with resolve actions, scanners, event stats, support inbox with status filter.
- Scanner: assigned events, scan page with a large green or red result card.
- Super Admin: organizations list with suspend and reactivate.

Rules:

- The Axios interceptor refreshes the access token on a 401 and retries the request. Refresh is single-flight: when several requests fail together, one refresh request runs and the others wait for its result.
- Route guards are for user experience only.
- Every page handles loading, empty, error and permission-denied states. The payment result page handles pending, success, failed and under review. The scan page handles camera denied and duplicate scan.
- The order and payment result pages show pending, paid, closed without payment (expired or failed) and under review. While the payment is INITIATED or PENDING, the order page polls `GET /orders/:id`. If the customer left the provider page, the page says that the order expires after 15 minutes and a new checkout is possible then.

## 16. Testing baseline

Unit tests: state transitions (every row of 7.2 and 7.3, and rejection of every other transition), the decision table of 8.3, the on-time rule, total calculation, QR sign and verify.

Must-have end-to-end tests (Supertest, separate test database):

1. Organization isolation: admin of A cannot read or edit organization B.
2. Role guards: customer cannot create events, scanner cannot manage events.
3. Oversell: parallel confirmations when one ticket is left, exactly one succeeds and the other order goes to REVIEW_REQUIRED (OUT_OF_STOCK).
4. Duplicate callback: tickets are created once.
5. Tampered amount or invalid signature: an invalid signature is rejected and changes nothing; a valid signature with a wrong amount, currency or reference sends the order to REVIEW_REQUIRED (AMOUNT_MISMATCH) and never issues tickets.
6. Simultaneous scans of one ticket: exactly one VALID, the other ALREADY_USED.
7. Unassigned or revoked scanner is rejected.
8. Event cancellation voids tickets and blocks check-in.
9. OTP: wrong, expired, reused and too many attempts are rejected; a password reset revokes all sessions.
10. Reconciliation job and a late callback at the same moment leave one consistent state and never issue tickets for an order that is not on time.
11. Support chat isolation: a customer cannot read another customer's conversation, and an admin of organization B cannot read organization A's inbox.
12. Suspended organization: cannot publish or sell, but can cancel an event and its scanners can still check people in.
13. Payment timing outcomes: a success verified before expiry issues tickets; a success first learned after expiry whose trusted provider time is on or before expires_at issues tickets, from PENDING_PAYMENT and also from REVIEW_REQUIRED (PENDING_TIMEOUT); a success first learned after expiry with a later or missing provider time gives REVIEW_REQUIRED (LATE_PAYMENT) without tickets; a PENDING status is stored as PENDING, keeps reconciling and blocks a new checkout.
14. ISSUE_TICKETS works only when the payment is SUCCESSFUL and the event is PUBLISHED; when the last ticket is gone it returns 409 OUT_OF_STOCK and changes nothing; two simultaneous requests create tickets once.
15. An organizer cannot mark a payment successful or resolve another organization's order.
16. Support chat statuses: a customer reply to a RESOLVED conversation reopens it, unless another unresolved conversation exists (409 CONVERSATION_ALREADY_ACTIVE).
17. Notifications: a user cannot read another user's notifications; a notification failure does not roll back a payment or a cancellation.
18. Checkout block: a new checkout for the same event is refused while a payment is INITIATED past expiry or PENDING (also after the order is REVIEW_REQUIRED), and is allowed again after a final provider status.
19. Reconciliation: the job finishes a PENDING payment of a REVIEW_REQUIRED order (a verified on-time success completes it, a late success keeps it in review, FAILED or EXPIRED moves it to EXPIRED); an order with no payment row is expired after expires_at.
20. Cancellation race: run payment confirmations and an event cancellation in parallel many times. Afterwards no ticket exists in ISSUED status for the cancelled event, every confirmation ended as PAID (tickets then VOIDED) or REVIEW_REQUIRED (EVENT_CANCELLED), and no payment was lost.
21. Lock order: parallel confirmations, ISSUE_TICKETS, cancellation, event edits and ticket type edits finish without deadlocks.
22. Cancellation notifications: every purchaser of ISSUED or CHECKED_IN tickets is notified once, including a purchaser whose ticket was issued just before the cancellation.
23. Checkout: a double-click creates one order; an expired order with an unresolved payment blocks checkout.
24. Payment start failure: when the provider call fails, the payment is FAILED, the order is EXPIRED and a new checkout works.
25. Refresh token: two parallel refreshes with the same token both succeed within the grace window; a rotated token reused after the window revokes the session.
26. Capacity: parallel creation of ticket types cannot exceed event capacity, and a quantity cannot be reduced below sold.
27. Review actions: START_REFUND needs a SUCCESSFUL payment; MARK_REFUNDED needs a refund reference.
28. A success arriving for a payment already marked FAILED is recorded as SUCCESSFUL and sends the order to REVIEW_REQUIRED (P6); it is never lost.
29. Check-in window and event are enforced inside the single UPDATE: a scan 2 hours and 1 minute before start, after the end, or for another event changes nothing.
30. Deletion rules (8.7): a DRAFT event and an unsold, unreferenced ticket type can be deleted; a published event, a sold ticket type, and any order, payment, ticket or notification cannot.
31. The merchant reference of a payment cannot be changed after creation.

After every module: a manual Swagger or Postman checklist with success, invalid input, missing login, wrong role and wrong owner.

## 17. Decisions

All decisions below are approved. The ones numbered D1 to D12 come from the v1.6 review; section 20 lists them with their final answers.

| Decision | Baseline |
|---|---|
| Event cancellation | Organization admin cancels without Super Admin approval, even when the organization is suspended |
| Single ticket cancellation | Not supported |
| Refunds | Money moves manually outside Eventora. Status is tracked only for REVIEW_REQUIRED orders (REFUND_PENDING, REFUNDED) |
| Check-in window | 2 hours before start until event end, enforced inside the check-in statement (8.4) |
| Order expiry | 15 minutes. The customer creates a new order after an expiry |
| Payment still pending after expiry | Stored as PENDING, reconciliation continues, new checkout for that event is blocked, after 60 minutes the order goes to REVIEW_REQUIRED |
| Late payment resolution | REVIEW_REQUIRED. The organizer re-checks, issues tickets only for a verified SUCCESSFUL payment with stock, or refunds manually. PENDING stays under review. Definitive FAILED or EXPIRED closes the order without refund |
| On-time rule (D1) | Provider timestamp when trusted, otherwise the time Eventora verified the result (8.3) |
| Checkout block (D2) | Includes a payment still INITIATED on an order past expiry (F4) |
| Order states (D3) | No FAILED order state. EXPIRED is the only unpaid final state |
| Payments per order (D4) | One payment per order, never re-initiated, merchant reference never overwritten |
| Late discovery (D5) | The system completes a REVIEW_REQUIRED order when a verified on-time success is discovered later, if stock and event allow it |
| Cancellation and payment race (D6) | Event row lock protocol and recipients captured inside the transaction (8.9, F7) |
| Ticket type and capacity edits (D7) | Rules in 8.7, including deletion of unsold ticket types and of DRAFT events |
| Scanner re-assignment (D8) | A new assignment row is inserted; the REVOKED row stays as history |
| Refresh tokens (D9) | Rotation with a 10-second grace window and reuse detection |
| Amount mismatch (D10) | Order to REVIEW_REQUIRED (AMOUNT_MISMATCH), payment not marked SUCCESSFUL |
| Reconciliation cadence (D11) | Every minute during the first 60 minutes after expiry, every 5 minutes after that, 20 payments per run |
| Organization suspension | Blocks publishing, selling and editing. Cancel, chat and check-in keep working. Issued tickets stay valid |
| Super Admin in Phase 1 | Organizations list, suspend and reactivate |
| Email | OTP only (verification and password recovery) |
| Email verification | 6-digit OTP at registration. Login blocked until verified |
| Notifications | In-app notification centre, polling every 30 seconds. Email copies, push and real-time are Phase 2 |
| Support chat | OPEN, IN_PROGRESS, RESOLVED. A customer reply reopens a resolved chat. 10-second polling. Attachments and WebSockets are Phase 2 |
| Scanner access | Direct assignment by email. No invitation emails |
| Order composition | One ticket type per order, 1 to 10 tickets |
| Ticket price | Greater than zero. There are no free tickets in the MVP |
| Event capacity | Maximum 5000 |
| Event images | Image URL field. Upload in Phase 2 |
| QR | Signed credential, online verification only |
| Check-in data | Stored on the ticket row (checked_in_at, checked_in_by) |

## 18. MVP scope

Included: everything in sections 5 to 11 marked Phase 1, plus email OTP verification, password recovery, in-app notifications, the support chat, review-required order resolution, the Super Admin organizations page, and the attendance and sales stats.

Excluded (the agent must never add these on its own): automated refunds, refund tracking for orders other than REVIEW_REQUIRED, live payments, offline scan, CNIC collection, customer ticket cancellation or transfer, commissions, coupons, waitlist, SMS or WhatsApp, mobile apps, fraud detection, temporary inventory reservation, file upload storage, microservices, audit log, invitation emails, email copies of notifications, push and real-time notifications, real-time chat, chat attachments, full CSRF tokens, single-ticket cancellation.

Notifications: Phase 1 has an in-app notification centre (F12). The only emails sent are OTP codes. Email copies of notifications, push and real-time delivery are Phase 2.

### 18.1 Requirement coverage

| Requirement | Modules | Main screens |
|---|---|---|
| Register, email OTP verification, login, logout | auth, users, mail | register, verify email, login |
| Password recovery | auth, mail | forgot password, reset password |
| Create and manage an organization, add org admins | organizations | create organization, dashboard |
| Organization public page | organizations, events | /o/:slug |
| Create, edit and publish events, ticket types | events | event form, ticket types |
| Event search and filters | events | events list |
| Cancel an event | tickets, events | org event page |
| Buy tickets (one ticket type, attendee names) | orders | checkout |
| Pay with JazzCash sandbox, 15-minute expiry | payments, orders | payment result |
| Late, pending or failed payment handling | payments, orders | my orders, payment result |
| Resolve review-required orders (re-check, issue tickets, refund tracking) | payments, support | needs-review list, support inbox |
| Digital tickets with QR | tickets | my tickets |
| Scanner assignment | checkin | scanners page |
| QR scan and attendance | checkin | scan page |
| Sales, buyers and attendance stats | reports | event stats, buyers list |
| In-app notifications | notifications | notification bell, notifications page |
| Support chat with statuses, customer to organizer | support | chat, support inbox |
| Super Admin: list, suspend, reactivate organizations | admin | admin organizations page |

## 19. Build order

Every step follows the same loop: plan, code, run, test, commit. The frontend for a module is built right after that backend module passes its tests.

1. Repository, docs folder, AGENTS.md, branch workflow.
2. Backend foundation: config, database connection, migrations, common module, health check, Swagger.
3. mail + users + auth (register, OTP verification, login, refresh, password reset).
4. organizations.
5. notifications (table, list, unread count, mark read, bell).
6. events + ticket types, public search.
7. orders (checkout without payment).
8. payments with MockProvider (payment start, applyProviderResult, decision table, lock order and race tests), tickets issuance, QR, event cancellation.
9. checkin: scanner assignment, scan, attendance.
10. reports (stats and buyers list).
11. JazzCashProvider adapter.
12. Reconciliation job (provider status checks, 60-minute review rule) and the REVIEW_REQUIRED resolution actions.
13. admin: organizations list, suspend and reactivate.
14. support chat with statuses and the linked order panel.
15. Polish: seed data, README, demo script, optional deployment.

If time is short, simplify in this order: support chat (plain message list with a refresh button), the review-resolution screens (keep the backend rules), reports.

A feature is done only when requirements are met, authorization is verified, success and rejection cases are tested, the frontend works, and the verified change is committed.

## 20. Approved decisions and verification items

### 20.1 Approved decisions of the v1.6 review

| ID | Final answer |
|---|---|
| D1 | A success is on time when its trusted provider timestamp is on or before expires_at. Without a trusted timestamp, the time Eventora verified the result is used (8.3). |
| D2 | The checkout block also covers a payment still INITIATED on an order past expiry (F4). |
| D3 | The FAILED order state is removed. EXPIRED is the only unpaid final state, and the payment status records the cause (7.2). |
| D4 | One payment per order, never re-initiated. The merchant reference is never overwritten (8.3, 10). |
| D5 | The system completes a REVIEW_REQUIRED order itself when a verified on-time success is discovered later and stock and event allow it (O6a). |
| D6 | Event row lock protocol and recipient capture inside the cancellation transaction (8.9, F7). |
| D7 | Ticket type, capacity and deletion rules of 8.7. |
| D8 | Scanner re-assignment inserts a new row. REVOKED never returns to ACTIVE. |
| D9 | Refresh token rotation with a 10-second grace window and reuse detection (F1). |
| D10 | Valid signature with a wrong amount, currency or reference: order REVIEW_REQUIRED (AMOUNT_MISMATCH), payment unchanged, investigation outside the system. |
| D11 | Reconciliation: every minute for 60 minutes after expiry, then every 5 minutes, 20 payments per run. |
| D12 | Deferred beyond Phase 1: removing or leaving an organization admin, notifying assigned scanners on cancellation, unread markers per admin. |

### 20.2 JazzCash verification items

Nothing below is assumed. Each item must be confirmed in the official JazzCash documentation and the sandbox before the JazzCash adapter is finished. Development continues meanwhile with MockProvider, which behaves as the fallback describes.

| ID | What to verify | Fallback if the answer is unfavorable |
|---|---|---|
| V1 | How the result reaches the backend: server-to-server callback, browser return, or both | The same `applyProviderResult` handles any route. A browser-only return needs the reconciliation job (and the throttled status check) to cover customers who close the tab. |
| V2 | Signature fields and hash construction | Defined by the provider. The adapter is the only place that changes. |
| V3 | Whether a payment timestamp is returned, covered by the signature, and in which time zone | The `verified_at` fallback of the on-time rule applies (8.3). Payments verified inside the window are still on time. |
| V4 | Whether a status inquiry exists and its rate limits | If no inquiry exists, a payment whose result never reached the backend cannot be resolved by the system. In that case this architecture must be revisited and the change approved. |
| V5 | Whether a transaction expiry time can be sent | Without it, a customer may pay after the order expired. Such a success goes to REVIEW_REQUIRED (LATE_PAYMENT) and the organizer resolves it. |
| V6 | Whether the same transaction reference may be submitted twice | Only the later improvement of re-posting a stored request depends on it. Phase 1 never re-initiates a payment. |
| V7 | Whether a FAILED result is final or the customer can retry on the same reference | The schema and 8.3 already handle a success after FAILED (P6): the order goes to REVIEW_REQUIRED. |
| V8 | Sandbox accounts, test cards and available result codes | Needed to write the JazzCash adapter tests. MockProvider covers every outcome until then. |
