# Eventora — Database Design (MVP)

**Document:** `03-database.md`  
**Version:** 1.1 — **FINAL (all decisions approved)**  
**Derived from:** `01-requirements.md` v1.1 and `02-architecture.md` v1.7  
**Stack:** PostgreSQL 14+ · TypeORM migrations only · `synchronize: false`  
**Companion file:** `03-database.sql` v1.1 — the complete reference DDL (section 15 says how to verify it)

> How to read this document: every statement is labelled **[CONFIRMED]** (stated in 01/02) or **[RECOMMENDED]** (a design choice made here and approved). Nothing here is implementation code; migrations and entities are written from sections 12 and 13.

---

## 1. Project understanding and consistency review

### 1.1 What the database must protect (confirmed)

| Area | Core promise |
|---|---|
| Money | Integer paisa, PKR, price snapshot per order, server-calculated totals |
| Inventory | `sold` counter changes only by one atomic statement, only after verified payment; never above `quantity`; sum of ticket-type quantities never above event capacity (max 5000) |
| Payments | One verified result creates tickets exactly once; browser return is never proof; provider `PENDING` stays `PENDING`; `REVIEW_REQUIRED` with payment still `PENDING` keeps blocking checkout for that event |
| Tickets | One ticket per purchased unit, signed QR, single-use check-in under concurrent scans, `CHECKED_IN` never reverts |
| Tenancy | Organizations never see each other's data; contextual roles (customer / org admin / event scanner / super admin) |
| Support / notifications | Owner-only access, at most one unresolved conversation per key, notification failure never rolls back business transactions |

The stack, module boundaries, state machines (02 §7), integrity rules (02 §8) and the exclusions (02 §18) are unchanged by this document.

### 1.2 Consistency review — findings

I found **no direct contradiction** between 01 and 02. I found gaps and ambiguities that the database cannot design around silently. Severity = risk if left unresolved.

| ID | Sev. | Where | Finding | My recommendation | Needs your approval |
|---|---|---|---|---|---|
| F-01 | Medium | 01 FR-ORDER-02, FR-TICKET-01; 02 §8.3 | Attendee names are required **per ticket**, but tickets exist only **after** payment. Neither document says where names live between checkout and issuance. | New table `order_attendees` (section 5.8). | D1 |
| F-02 | High | 02 §8.3 | Only `payments.provider_ref` is named (unique). A callback must find the payment by a key **we** control; the provider's own reference may not exist yet (or may be absent in some replies). | Two columns: `merchant_ref` (ours, unique, sent to the provider) and `provider_ref` (theirs, nullable, unique per provider). Exact JazzCash field mapping stays in the adapter after the official docs are verified (01 §10). | D2 |
| F-03 | High | 02 §8.5, F4, §10 outcome 1 vs §8.8 | The normal confirmation path never checks the **event status**; only `ISSUE_TICKETS` does. If an organizer cancels an event while a payment is in flight, automatic confirmation would create `ISSUED` tickets for a `CANCELLED` event and increment `sold`. | Confirmation locks the event row (`FOR SHARE`). If the event is not `PUBLISHED`, the payment is recorded `SUCCESSFUL`, **no tickets** are issued, order becomes `REVIEW_REQUIRED` with reason `EVENT_CANCELLED`; the organizer can only `START_REFUND`. Needs 02 §7/§8 wording update. | **D3** |
| F-04 | Low | 02 §8.4 vs F6 step 5 | The atomic check-in `UPDATE` does not include the time window or the scanned event; they are checked in separate steps (a time-of-check/time-of-use gap at the window edges). | Put both predicates **inside** the single `UPDATE` (section 8.J). Zero cost, tested. | — (small fix to 02 §8.4) |
| F-05 | Medium | 01 FR-EVENT-04 | Ticket price is not constrained. A price of `0` would create an order that JazzCash cannot process, and no free-ticket flow exists. | `CHECK (price_paisa > 0)`. If you want free events, that is a new requirement (flow that skips payment), not a schema tweak. | **D4** |
| F-06 | Low | 02 F1 | Registering with an email that exists as `PENDING_VERIFICATION` is undefined. A unique email means a stranger can squat someone's email address. | If the existing row is still `PENDING_VERIFICATION`: overwrite name and password hash, send a fresh OTP (cooldown applies). If `ACTIVE`: generic "cannot register" style response. | D9 |
| F-07 | Low | 01 FR-DISC-*, FR-ORDER-04 | Not stated: should the default listing hide ended events? Can tickets be bought after the event ended? | Default listing: `end_time >= now()` unless a date filter is given. Checkout rejects when `now() > end_time`. | D10 |
| F-08 | Medium | 01 FR-REPORT-03/04 | "Sales statistics" and "attendance statistics" are not defined. | Definitions in section 9.5 (revenue = sum of `PAID` orders; tickets sold = `sold` counters; attendance = `CHECKED_IN` / non-voided tickets). | D11 |
| F-09 | Low | 02 §10 outcome 2 vs §8.8 | Outcome 2 says the payment becomes `EXPIRED` even when the provider reports `FAILED`; §8.8 says the payment gets the **corresponding** final state. | Use the §8.8 rule everywhere: provider `FAILED` → payment `FAILED`; provider `EXPIRED` / no payment found → payment `EXPIRED`; order → `EXPIRED` in both cases. Matters because `EXPIRED → SUCCESSFUL` is allowed and `FAILED` is final. | **D5** |
| F-10 | Info | 01 FR-SUPPORT-02, 02 F9 | Resolving frees the unique key, so a **new** unresolved conversation may be started; then a customer reply to the **old** resolved one would reopen it and collide with the unique index. | Database refuses it (`23505`); service returns `409 CONVERSATION_ALREADY_ACTIVE` with the id of the active one. Tested. | — |
| F-11 | Info | 02 F12 | No notification exists for chat messages, so a customer only sees an admin reply while the chat page is open (10 s polling). Not a bug; a product gap. | Not adding (out of scope). Mention in the demo script. | — |
| F-12 | Info | 01 FR-AUTH-09 vs 02 F1.4 | "revokes" vs "deletes" a session on logout. | Delete the row. Same observable behaviour, smaller table. | — |

### 1.3 Decisions (all approved)

| ID | Decision | Status |
|---|---|---|
| D1 | Order composition: `orders` + `order_items` (exactly 1 row per order) + `order_attendees` (1 row per ticket) | Approved |
| D2 | `payments.merchant_ref` (ours) + `payments.provider_ref` (the provider's) | Approved |
| D3 | Event cancelled during payment (F-03): confirmation locks the event row `FOR SHARE`; the order becomes `REVIEW_REQUIRED` with reason `EVENT_CANCELLED` | Approved |
| D4 | `price_paisa > 0` (no free tickets in the MVP) | Approved |
| D5 | The payment mirrors the provider's final status (F-09) | Approved |
| D6 | Enums as `varchar` + `CHECK` | Approved |
| D7 | Database guards: status-transition trigger, capacity triggers, attendee-completeness trigger, and (v1.1) two deletion guards | Approved |
| D8 | Extra integrity through composite foreign keys | Approved |
| D9–D11 | Registration of a pending email, listing and sales-after-end rules, statistics definitions | Approved as recommended |
| D12 | Refresh sessions | **Replaced in v1.1** by architecture decision D9: rotation with a 10-second grace window and reuse detection (section 5.3, flow A.4) |
| D13 | `payments.last_provider_payload` (sanitized) for sandbox debugging | Approved |

The architecture decisions D1 to D12 of `02-architecture.md` section 20 are approved as well and are implemented here.

### 1.4 Changes made in v1.1 after the cross-document review

| ID | Class | Change |
|---|---|---|
| R-01 | REQUIRED | `merchant_ref` is never overwritten and a payment is never re-initiated (flow F). The old text regenerated the reference on retry, which would have made a late callback for the old reference unmatchable. |
| R-02 | REQUIRED | Payments may go `FAILED → SUCCESSFUL` (a provider may allow a retry on the same reference). Before, the trigger would have refused to record a real payment. |
| R-03 | REQUIRED | The order state `FAILED` is removed (architecture D3). `EXPIRED` is the only unpaid final state; the payment status records the cause. |
| R-04 | REQUIRED | One total lock order: event, payment, order, ticket type, ticket (section 8.0, flows G and I). The old order locked the event after payment and order. |
| R-05 | REQUIRED | A verified on-time success discovered later completes a `REVIEW_REQUIRED` order (architecture D5, flow G). |
| R-06 | REQUIRED | `NO_PAYMENT_TIMESTAMP` is removed. Without a trusted timestamp the verification time decides (architecture D1). |
| R-07 | REQUIRED | The checkout block also covers a payment still `INITIATED` on an order past expiry (architecture D2), and checkout locks the event row `FOR SHARE` (flow E). |
| R-08 | REQUIRED | Deletion rules (architecture D7): `DELETE` is granted on `events` and `ticket_types` with two guard triggers. Before, nothing could ever be deleted, not even a mistaken draft. |
| R-09 | RECOMMENDED | Reconciliation: 1 minute during the first 60 minutes after expiry, then 5 minutes, 20 payments per run, and orders that have no payment row are expired (flow H). |
| R-10 | RECOMMENDED | `refresh_sessions` gets `previous_token_hash` and `previous_valid_until` for the grace window and reuse detection. |
| R-11 | RECOMMENDED | OTP codes are stored as a keyed HMAC, not bcrypt (a keyed hash of 6 digits cannot be brute-forced from a stolen table alone). |
| R-12 | RECOMMENDED | New review reason `AMOUNT_MISMATCH` (architecture D10). |

---

## 2. Design principles and conventions

### 2.1 Conventions [CONFIRMED in 02 §13 unless marked]

| Topic | Rule |
|---|---|
| Table / column names | snake_case, plural tables; code camelCase; enum values `UPPER_SNAKE_CASE` |
| IDs | UUID v4, `DEFAULT gen_random_uuid()` (built into PostgreSQL 13+, no extension needed) |
| Time | `timestamptz`, stored in UTC, shown in PKT by the UI |
| Money | `integer` paisa (max about PKR 21 million per value; I cap a ticket price at PKR 1,000,000 and an order total at PKR 10,000,000 with `CHECK`s). `integer` instead of `bigint` because the Node driver returns `bigint` as a string, which causes silent bugs [RECOMMENDED] |
| Enums | `varchar(n)` + named `CHECK (... IN (...))` [RECOMMENDED]. Native `ENUM` types cannot drop a value, and altering them inside migrations is awkward. |
| Constraint names | explicit: `pk_`, `uq_`, `ck_`, `fk_`, `ix_`, `trg_` (stable names let the backend map errors, e.g. `uq_organizations_slug` → `409 SLUG_TAKEN`) [RECOMMENDED] |
| Email | stored lower-case and trimmed, enforced by `CHECK (email = lower(btrim(email)))` plus `UNIQUE` (no `citext` extension needed) [RECOMMENDED]. The DTO must normalize before insert. |
| Deletes | **Business data is not deleted**, with three narrow exceptions. Foreign keys use the default `NO ACTION` (restrict). `email_otps` and `refresh_sessions` are deleted freely (short-lived security data). A `DRAFT` event and a ticket type that has no sold tickets and no order can be deleted, guarded by two triggers (architecture 8.7). The application database role has `DELETE` only on those four tables (section 10). |
| `updated_at` | Maintained by a trigger, so it is correct even for raw SQL and atomic `UPDATE`s |

### 2.2 Five layers of defence (why not "just validate in the service")

Ahmad, yeh sabse important idea hai. Ek bug-free system mein har rule sirf ek jagah nahi hota:

1. **DTO validation** — friendly 400 errors.
2. **Service rules + conditional UPDATE** (`WHERE status = :expected`) — correct 409 behaviour, handles races.
3. **CHECK / UNIQUE / FOREIGN KEY** — impossible values simply cannot be stored, even if a bug or a future endpoint forgets a rule.
4. **Triggers** — only for rules that span rows or must never be bypassed (state machine, capacity sum, attendee completeness).
5. **Tests** — prove 1–4 work together (section 12).

A check in layer 2 can have a race; a constraint in layer 3 cannot. That is why the critical money, stock and check-in rules appear in layers 2 **and** 3.

### 2.3 Transaction isolation [RECOMMENDED]

PostgreSQL default `READ COMMITTED` everywhere. Correctness comes from **row locks and conditional single-statement updates**, not from `SERIALIZABLE` (which would need retry loops everywhere). Every critical path in section 8 is either one atomic statement or a transaction with a fixed lock order.

### 2.4 Why not PostgreSQL Row-Level Security for multi-tenancy

RLS would need the tenant id set per connection/transaction (`SET LOCAL`) for every request, which fights with pooled TypeORM connections and makes tests harder. The architecture (02 §6) already filters every query by membership in the service layer and returns 404 for foreign resources. I keep that, and use foreign keys + composite foreign keys so a row can never point across tenants by accident. RLS stays a possible Phase 2 hardening.

---

## 3. Conceptual model

### 3.1 ERD

```mermaid
erDiagram
    USERS ||--o{ EMAIL_OTPS : "verifies with"
    USERS ||--o{ REFRESH_SESSIONS : "logs in via"
    USERS ||--o{ ORGANIZATION_MEMBERS : "is admin through"
    ORGANIZATIONS ||--o{ ORGANIZATION_MEMBERS : "has admins"
    ORGANIZATIONS ||--o{ EVENTS : "owns"
    EVENTS ||--o{ TICKET_TYPES : "sells"
    USERS ||--o{ ORDERS : "places"
    EVENTS ||--o{ ORDERS : "receives"
    ORDERS ||--|| ORDER_ITEMS : "contains one line"
    TICKET_TYPES ||--o{ ORDER_ITEMS : "priced from"
    ORDER_ITEMS ||--|{ ORDER_ATTENDEES : "names"
    ORDERS ||--o| PAYMENTS : "paid by"
    ORDERS ||--o| ORDER_REFUNDS : "refund tracking"
    ORDER_ATTENDEES ||--o| TICKETS : "becomes"
    TICKET_TYPES ||--o{ TICKETS : "typed as"
    EVENTS ||--o{ TICKETS : "admits"
    USERS ||--o{ TICKETS : "purchased"
    EVENTS ||--o{ SCANNER_ASSIGNMENTS : "staffed by"
    USERS ||--o{ SCANNER_ASSIGNMENTS : "scans as"
    USERS ||--o{ NOTIFICATIONS : "receives"
    USERS ||--o{ SUPPORT_CONVERSATIONS : "starts"
    ORGANIZATIONS ||--o{ SUPPORT_CONVERSATIONS : "answers"
    ORDERS ||--o{ SUPPORT_CONVERSATIONS : "context of"
    SUPPORT_CONVERSATIONS ||--|{ SUPPORT_MESSAGES : "contains"

    USERS { uuid id PK
            string email UK
            string status
            boolean is_super_admin }
    ORGANIZATIONS { uuid id PK
                    string slug UK
                    string status }
    EVENTS { uuid id PK
             uuid organization_id FK
             string status
             int capacity }
    TICKET_TYPES { uuid id PK
                   uuid event_id FK
                   int quantity
                   int sold }
    ORDERS { uuid id PK
             uuid user_id FK
             uuid event_id FK
             string status
             int total_amount_paisa }
    PAYMENTS { uuid id PK
               uuid order_id FK
               string merchant_ref UK
               string status }
    TICKETS { uuid id PK
              uuid order_item_id FK
              int seq_no
              string status }
```

### 3.2 Tables at a glance (17)

| # | Table | Module (02 §5) | Purpose | Requirement anchors |
|---|---|---|---|---|
| 1 | `users` | users | Accounts, status, super-admin flag | FR-AUTH-01/02/05, FR-ADMIN-01 |
| 2 | `email_otps` | auth | Hashed OTPs for verification and reset | FR-AUTH-03/04/06/10 |
| 3 | `refresh_sessions` | auth | One row per login session (hashed token) | FR-AUTH-07/08/09/12 |
| 4 | `organizations` | organizations | Tenants, slug, status | FR-ORG-01/03/06, FR-ADMIN-02..06 |
| 5 | `organization_members` | organizations | Contextual `ORG_ADMIN` membership | FR-ORG-02/04/05 |
| 6 | `notifications` | notifications | In-app notifications | FR-NOT-* |
| 7 | `events` | events | Events and lifecycle | FR-EVENT-*, FR-DISC-* |
| 8 | `ticket_types` | events | Price, quantity, `sold` counter | FR-EVENT-04/06, BR 5–7 |
| 9 | `orders` | orders | Checkout order, expiry, review state | FR-ORDER-*, FR-PAY-08..14 |
| 10 | `order_items` | orders | The single price-snapshot line of an order | FR-ORDER-03/06, BR 2 |
| 11 | `order_attendees` | orders | Attendee name per future ticket | FR-ORDER-02 |
| 12 | `payments` | payments | Provider payment, verification, reconciliation | FR-PAY-* |
| 13 | `order_refunds` | payments | Manual refund tracking (review-required only) | FR-PAY-16 |
| 14 | `tickets` | tickets | One row per purchased unit, check-in state | FR-TICKET-*, FR-CHECK-08 |
| 15 | `scanner_assignments` | checkin | Event-scoped scanner access | FR-CHECK-01..05 |
| 16 | `support_conversations` | support | Customer ↔ organization threads | FR-SUPPORT-* |
| 17 | `support_messages` | support | Messages | FR-SUPPORT-05/10 |

### 3.3 Relationships and cardinalities

| Relationship | Cardinality | How it is enforced |
|---|---|---|
| user ↔ organization (admin) | many-to-many via `organization_members` | PK `(organization_id, user_id)` |
| organization → events | 1 : N | FK, never deleted |
| event → ticket types | 1 : N | FK; `UNIQUE(event_id, lower(name))`; capacity-sum trigger |
| order → order item | **1 : 1** | `UNIQUE(order_id)` on `order_items` — "one ticket type per order" becomes structural |
| order item → attendees | 1 : quantity (1–10) | PK `(order_item_id, seq_no)` + deferred completeness trigger |
| order → payment | 1 : 0..1 | `UNIQUE(order_id)` on `payments` (the architecture has no retry-on-same-order) |
| attendee → ticket | 1 : 0..1 | `UNIQUE(order_item_id, seq_no)` + composite FK to `order_attendees` |
| event ↔ scanner (user) | many-to-many via `scanner_assignments` | partial `UNIQUE(event_id,user_id) WHERE ACTIVE`; history kept |
| customer + organization (+ order) → unresolved conversation | 0..1 | two partial unique indexes |
| order → refund record | 0..1 | PK = `order_id` |

---

## 4. Requirements traceability (feature → data → protection)

| Requirement | Tables / columns | Database protection | Service-level rule still required |
|---|---|---|---|
| FR-AUTH-01/02/05 register, pending, login block | `users.status` | status `CHECK`, transition trigger | refuse login unless `ACTIVE` |
| FR-AUTH-06 OTP rules | `email_otps` | `UNIQUE(user_id,purpose)`, `attempts BETWEEN 0 AND 5` | atomic increment-before-compare (flow A) |
| FR-AUTH-07/08/09/12 sessions | `refresh_sessions` | `UNIQUE(token_hash)`, cascade from user | rotate in place; delete on logout/reset |
| FR-ORG-02/03 creator admin, unique slug | `organizations`, `organization_members` | `UNIQUE(slug)` + slug regex, PK on membership | one transaction (02 §8.5) |
| FR-ORG-05, BR 15/16 isolation | `events.organization_id` etc. | FKs; no cross-tenant composite paths | membership check, filter by org, 404 |
| FR-EVENT-02/03 event data | `events` | category `CHECK`, `end > start`, `capacity 1..5000`, HTTPS `CHECK` | publish validations |
| FR-EVENT-05 publish | `events.status/published_at` | status/timestamp consistency `CHECK` | org ACTIVE, ≥1 type, start in future (time-dependent: cannot be a `CHECK`) |
| FR-EVENT-06, BR 6/7 capacity and sold | `ticket_types.quantity/sold` | `sold <= quantity`, capacity-sum trigger | lock event row first (lock order) |
| FR-ORDER-02/03/06, BR 2 | `orders`, `order_items`, `order_attendees` | `quantity 1..10`, line total `CHECK`, order total FK | server-side price calculation |
| FR-ORDER-07 expiry | `orders.expires_at` | `expires_at > created_at`, partial expiry index | 15-minute value set by service |
| FR-ORDER-08/09 reuse / PAYMENT_STILL_PENDING | `orders`, `payments.status` | indexes only (cannot be a constraint) | advisory lock per (user,event) — flow E |
| FR-PAY-04..06, BR 8/9 verification and idempotency | `payments` | `UNIQUE(merchant_ref)`, `UNIQUE(provider,provider_ref)`, `UNIQUE(order_id)`, amount FK to order | lock payment then order; re-check state |
| FR-PAY-07/10/11 timing outcomes | `payments.provider_paid_at`, `orders.review_reason` | `provider_paid_at` only when `SUCCESSFUL`; review columns `CHECK`s | decision table in flow G |
| FR-PAY-13/14 issue after review, out of stock | `orders`, `ticket_types.sold`, `tickets` | `sold <= quantity` as safety net | atomic stock `UPDATE`, 0 rows → `409 OUT_OF_STOCK` |
| FR-PAY-15/16 refund tracking | `order_refunds`, `orders.status` | reference + resolver + time all-or-nothing `CHECK` | START_REFUND only when payment `SUCCESSFUL` |
| FR-TICKET-01/02 one ticket per unit | `tickets` | `UNIQUE(order_item_id,seq_no)`, FK to attendee | single `INSERT … SELECT` in confirmation tx |
| FR-TICKET-03/04 signed QR | none (derived: `ticketId.HMAC`) | `tickets.id` is the only identifier in the QR | HMAC check before DB lookup |
| FR-CHECK-01..05 scanner assignment | `scanner_assignments` | partial unique (one active row) | org-admin check, role to event |
| FR-CHECK-07/08 window and single check-in | `tickets.status/checked_in_*` | `CHECK` on check-in columns, transition trigger | one atomic `UPDATE` incl. window — flow J |
| FR-EVENT-09, FR-TICKET-07 cancel | `events`, `tickets` | `ISSUED→VOIDED` only; `CHECKED_IN` immutable (trigger) | lock event, capture purchasers, one tx — flow K |
| FR-REPORT-* | read-only queries | indexes in 9.4 | org isolation in every query |
| FR-NOT-* | `notifications` | owner column, partial unread index, type `CHECK` | create after commit, catch and log |
| FR-SUPPORT-* | `support_conversations`, `support_messages` | two partial unique indexes, body 1..1000 | participant check → 404 |
| FR-ADMIN-* | `users.is_super_admin`, `organizations.status` | transition trigger | seed script only |
| NFR-REL-05 | all | migrations, `synchronize:false` | CI check (section 11) |

---

## 5. Data dictionary

All tables also have `created_at timestamptz NOT NULL DEFAULT now()`; mutable tables have `updated_at` kept by `trg_<table>_updated_at`. Exact DDL: `03-database.sql`. "Delete" = what happens to children when a parent row is removed; since business rows are never deleted, `NO ACTION` is only a safety net.

### 5.1 `users` (module: users)

| Column | Type | Null / default | Notes |
|---|---|---|---|
| id | uuid | PK | |
| name | varchar(100) | NOT NULL | `CHECK char_length(btrim(name)) >= 2` |
| email | varchar(255) | NOT NULL | lower-case, trimmed, `UNIQUE uq_users_email` |
| password_hash | varchar(255) | NOT NULL | bcrypt (NFR-SEC-01) |
| roll_number | varchar(30) | NULL | optional; **not unique** (nobody verifies it, so uniqueness would only let someone block another student) |
| status | varchar(25) | `PENDING_VERIFICATION` | `PENDING_VERIFICATION` / `ACTIVE` / `SUSPENDED`; transition trigger |
| is_super_admin | boolean | `false` | set only by seed script; `CHECK (NOT is_super_admin OR status <> 'PENDING_VERIFICATION')` |

Indexes: PK, `uq_users_email` (login lookup). No separate email-verified timestamp: `status` is the single source of truth.

### 5.2 `email_otps` (module: auth)

One row per `(user_id, purpose)` — purposes `EMAIL_VERIFICATION`, `PASSWORD_RESET`. Sending a new OTP **overwrites** the row (UPSERT), which is precisely "a newer OTP invalidates the older one".

| Column | Type | Notes |
|---|---|---|
| user_id | uuid FK → users, `ON DELETE CASCADE` | `UNIQUE (user_id, purpose)` |
| code_hash | varchar(255) | keyed HMAC-SHA256 of the 6 digits (key `OTP_SECRET`). Only 1,000,000 codes exist, so a plain hash could be brute-forced from a stolen table; with a secret key it cannot. The real protection stays the 10-minute expiry and the 5-attempt limit |
| expires_at | timestamptz | now + 10 min |
| attempts | smallint | `CHECK BETWEEN 0 AND 5` |
| consumed_at | timestamptz NULL | single use |
| last_sent_at | timestamptz | 60-second resend cooldown |

Index: `ix_email_otps_expires_at` for the cleanup job.

### 5.3 `refresh_sessions` (module: auth)

| Column | Type | Notes |
|---|---|---|
| user_id | uuid FK → users, `ON DELETE CASCADE` | index `ix_refresh_sessions_user_id` (revoke all sessions of a user) |
| token_hash | char(64) | sha256 hex of the opaque refresh token; `UNIQUE`. Only the hash is stored (FR-AUTH-08) |
| previous_token_hash | char(64) NULL | the token before the last rotation; `UNIQUE` |
| previous_valid_until | timestamptz NULL | rotation time + 10 seconds; set together with `previous_token_hash` (`CHECK`) |
| expires_at | timestamptz | now + 7 days, moved forward on every rotation (sliding) |
| rotated_at | timestamptz NULL | last rotation time |

Rotation is one atomic statement (flow A.4). Within 10 seconds of a rotation the previous token is still accepted and returns only a new access token (two browser tabs refreshing together no longer log the user out). After that window a presented previous token deletes the session (possible theft, architecture D9). Logout deletes the row; password reset deletes all rows of the user.

### 5.4 `organizations` and `organization_members` (module: organizations)

`organizations`: `name varchar(120)`, `slug varchar(50)` (`UNIQUE`, regex `^[a-z0-9]+(-[a-z0-9]+)*$`, length 3–50), `description varchar(2000) NULL` (public page), `status` `ACTIVE`/`SUSPENDED` (transition trigger).

`organization_members`: PK `(organization_id, user_id)`; `role varchar(15) DEFAULT 'ORG_ADMIN'` with `CHECK (role IN ('ORG_ADMIN'))`. The `role` column exists so a Phase 2 role can be added with one `CHECK` change instead of a new table. Index `ix_organization_members_user_id` ("my organizations"). No removal feature exists in the MVP, so no `removed_at`.

Why membership is a table and not a column on `users`: roles are **contextual** (01 §5): one user can be admin of several organizations and a plain customer everywhere else.

### 5.5 `notifications` (module: notifications)

| Column | Type | Notes |
|---|---|---|
| user_id | uuid FK → users | recipient; every read/update filters by it → ownership |
| type | varchar(30) | `TICKET_PURCHASED`, `PAYMENT_FAILED`, `EVENT_UPDATED`, `EVENT_CANCELLED`, `SCANNER_ASSIGNED`, `ORDER_REVIEW_REQUIRED`, `REVIEW_TICKETS_ISSUED`, `REVIEW_REFUND_STARTED`, `REVIEW_REFUNDED` (maps 1:1 to the F12 table) |
| title / body | varchar(150) / varchar(500) | |
| ref_type, ref_id | varchar(15), uuid | `ORDER` / `EVENT` / `CONVERSATION`; both NULL or both set. **No foreign key on purpose**: the notifications module sits below events/orders/support in the module graph (02 §5), so a FK would make the database depend upward. Rows are never deleted, so no dangling risk |
| read_at | timestamptz NULL | unread = `read_at IS NULL` |

Indexes: `ix_notifications_user_created (user_id, created_at DESC)` for the paginated list; partial `ix_notifications_user_unread (user_id) WHERE read_at IS NULL` for the 30-second unread-count poll (measured: index-only scan, 0.12 ms with 400,000 rows).

### 5.6 `events` (module: events)

| Column | Type | Notes |
|---|---|---|
| organization_id | uuid FK → organizations | tenant key |
| title / description / venue | varchar(150) / varchar(5000) / varchar(200) | |
| category | varchar(15) | `TECHNOLOGY`, `SEMINAR`, `SPORTS`, `CONCERT`, `COMPETITION` |
| start_time, end_time | timestamptz | `CHECK end_time > start_time`. "Ended" is derived (02 §7) |
| capacity | integer | `CHECK BETWEEN 1 AND 5000` |
| cover_image_url | varchar(500) NULL | `CHECK ~ '^https://[^\s]+$'` |
| status | varchar(10) | `DRAFT` → `PUBLISHED` → `CANCELLED` (trigger) |
| published_at, cancelled_at | timestamptz NULL | `ck_events_status_timestamps`: DRAFT has neither, PUBLISHED has only published, CANCELLED has both |

Indexes: `ix_events_org_start (organization_id, start_time DESC)` (org dashboard, `/o/:slug`); partial `ix_events_public_start (start_time) WHERE status='PUBLISHED'` and `ix_events_public_category_start (category, start_time) WHERE status='PUBLISHED'` (public discovery; drafts and cancelled events never bloat the index). Title search is `ILIKE`; at MVP size a scan of published events is trivial. If it ever matters, add `pg_trgm` + a GIN index (Phase 2). Escape `%` and `_` in the search term.

Trigger `trg_events_capacity`: lowering `capacity` below the sum of ticket-type quantities is refused.

**Deletion (architecture 8.7).** Only a `DRAFT` event can be deleted (trigger `trg_events_delete_guard`, SQLSTATE `EV409` otherwise), after its ticket types have been deleted. A `PUBLISHED` or `CANCELLED` event is never deleted.

### 5.7 `ticket_types` (module: events)

| Column | Type | Notes |
|---|---|---|
| event_id | uuid FK → events | |
| name | varchar(80) | unique per event, case-insensitive: `uq_ticket_types_event_name (event_id, lower(name))` |
| price_paisa | integer | `CHECK BETWEEN 1 AND 100000000` (D4: no free tickets) |
| quantity | integer | `CHECK BETWEEN 1 AND 5000` |
| sold | integer | `DEFAULT 0`, `CHECK (sold >= 0 AND sold <= quantity)`. This one constraint gives you **both** "never oversell" and "quantity cannot be reduced below sold" even if the atomic statement is mis-written |
| sales_start_at, sales_end_at | timestamptz NULL | `CHECK` end > start when both set |

`uq_ticket_types_id_event (id, event_id)` exists only as the target of composite foreign keys (section 6). Trigger `trg_ticket_types_capacity` enforces `SUM(quantity) <= events.capacity` and locks the event row to serialize concurrent edits.

**Deletion (architecture 8.7).** A ticket type can be deleted only when `sold = 0`, its event is not `CANCELLED`, and it is not the last ticket type of a `PUBLISHED` event (trigger `trg_ticket_types_delete_guard`, `EV409` otherwise). Foreign keys from `order_items` and `tickets` additionally block deleting a ticket type that any order or ticket refers to.

### 5.8 `orders`, `order_items`, `order_attendees` (module: orders) — decision D1

Why three tables for something that looks like one? Because the documents contain three different facts with three different lifetimes:

* **order** — who, which event, how much, expiry, state.
* **order item** — the price snapshot line. Exactly one per order (`UNIQUE(order_id)`) because 01 FR-ORDER-03 says one ticket type per order. Kept as a table (not folded into `orders`) because 02 §8.1/§8.3 and BR 2 are written in terms of "order items", and a Phase 2 multi-type order then needs no redesign (drop one unique constraint).
* **order attendees** — one name per future ticket; they must exist **before** payment (F-01).

`orders`

| Column | Type | Notes |
|---|---|---|
| user_id, event_id | uuid FKs | |
| status | varchar(20) | `PENDING_PAYMENT`, `PAID`, `EXPIRED`, `REVIEW_REQUIRED`, `REFUND_PENDING`, `REFUNDED` (trigger enforces 02 §7). There is no `FAILED` order state (architecture D3) |
| currency | varchar(3) | `CHECK = 'PKR'` |
| total_amount_paisa | integer | `CHECK BETWEEN 1 AND 1000000000` |
| expires_at | timestamptz | `CHECK expires_at > created_at` |
| paid_at | timestamptz NULL | `CHECK ((status='PAID') = (paid_at IS NOT NULL))` — also gives revenue-over-time reports for free |
| review_reason | varchar(25) NULL | `LATE_PAYMENT`, `OUT_OF_STOCK`, `EVENT_CANCELLED`, `PENDING_TIMEOUT`, `AMOUNT_MISMATCH` — **why** it entered review (needed for the organizer's list and the notification text). Kept after resolution as history |
| review_required_at | timestamptz NULL | set together with reason; `REVIEW_REQUIRED`, `REFUND_PENDING`, `REFUNDED` must have a reason |

Indexes: `(user_id, created_at DESC)` my orders; `(user_id, event_id)` checkout reuse + `PAYMENT_STILL_PENDING`; `(event_id, status)` organizer's needs-review list and stats; partial `(expires_at) WHERE status='PENDING_PAYMENT'` for the expiry job.

`order_items`: `order_id` (UNIQUE), `event_id` (copy, see below), `ticket_type_id`, `quantity smallint CHECK 1..10`, `unit_price_paisa > 0`, `line_total_paisa` with `CHECK (line_total_paisa = quantity * unit_price_paisa)`. Index on `ticket_type_id`.

`order_attendees`: PK `(order_item_id, seq_no)`, `seq_no 1..10`, `attendee_name varchar(100)` (min 2 chars). No CNIC (01 exclusions).

Integrity extras (decision D8, all composite foreign keys, no extra application code):

| Constraint | What it makes impossible |
|---|---|
| `order_items (order_id, event_id) → orders (id, event_id)` | an order for event A containing an item for event B |
| `order_items (ticket_type_id, event_id) → ticket_types (id, event_id)` | buying a ticket type that belongs to a different (cheaper) event |
| `order_items (order_id, line_total_paisa) → orders (id, total_amount_paisa)` | an order whose total differs from quantity × price snapshot |
| `payments (order_id, amount_paisa) → orders (id, total_amount_paisa)` | a payment amount that differs from the order total (the "tampered amount" test is now also a database guarantee) |

`event_id` is stored on `order_items` only to make these keys possible. If you consider this too clever, drop D8: the service still checks everything, you only lose the safety net.

Deferred trigger `trg_order_items_attendees_complete` / `trg_order_attendees_complete`: at **commit** the item must have exactly `quantity` attendee rows numbered `1..quantity` (FR-ORDER-02). Without it an extra attendee row would later create more tickets than were paid for.

### 5.9 `payments` (module: payments)

| Column | Type | Notes |
|---|---|---|
| order_id | uuid | `UNIQUE` (one payment per order); composite FK with amount (above) |
| provider | varchar(10) | `MOCK` / `JAZZCASH` |
| merchant_ref | varchar(64) | **our** reference sent to the provider and echoed back; `UNIQUE`; how a callback finds its payment. Length/charset depend on the JazzCash docs (01 §10): the adapter maps it, the column is generous |
| provider_ref | varchar(100) NULL | the provider's reference; `UNIQUE (provider, provider_ref)` (several NULLs allowed) — "payment provider references shall be unique" (BR 8) |
| amount_paisa, currency | integer, varchar(3) | snapshot used for verification (02 §8.6) |
| status | varchar(12) | `INITIATED`, `PENDING`, `SUCCESSFUL`, `FAILED`, `EXPIRED` (trigger) |
| provider_paid_at | timestamptz NULL | **only a trusted** provider payment time; `NULL` means "no trustworthy time" (FR-PAY-11). Allowed only when `SUCCESSFUL` |
| verified_at | timestamptz NULL | `SUCCESSFUL` requires it |
| last_checked_at | timestamptz NULL | reconciliation cursor and lease (flow H) |
| provider_message | varchar(255) NULL | |
| last_provider_payload | jsonb NULL | last verified response, sanitized — **never** store the integrity salt/secret (D13) |

Index: partial `ix_payments_reconcile (last_checked_at NULLS FIRST) WHERE status IN ('INITIATED','PENDING')` — the job only ever scans unresolved payments.

**Immutability and attempts.** `UNIQUE (order_id)` gives exactly one payment per order. `merchant_ref` is written once and never updated, because a callback for it may arrive long after the customer paid. A payment is never re-initiated (architecture D4). A failed payment start sets the payment to `FAILED` and the order to `EXPIRED`. `last_checked_at` is the lease used by the reconciliation job and by the throttled status check.

### 5.10 `order_refunds` (module: payments)

PK `order_id`. `refund_reference varchar(100)`, `note varchar(500)`, `resolved_by` (user), `resolved_at`. Row is created by START_REFUND (`created_at` = start time) with the three resolution columns NULL; MARK_REFUNDED sets all three together (`ck_order_refunds_resolution`: all NULL or all set) — exactly FR-PAY-16. Separate table because these columns exist for a tiny fraction of orders and for `REVIEW_REQUIRED` orders only.

### 5.11 `tickets` (module: tickets)

| Column | Type | Notes |
|---|---|---|
| id | uuid | the only value inside the QR (`id.HMAC`) |
| order_item_id, seq_no | uuid, smallint | `UNIQUE`; composite FK → `order_attendees`. Second safety net behind payment idempotency (02 §8.3) |
| event_id, ticket_type_id | uuid | denormalized for the scan path and reports; composite FK `(ticket_type_id, event_id) → ticket_types` makes a wrong pair impossible |
| purchaser_id | uuid FK → users | "my tickets", purchaser notifications, roll number on scan. Set from the order in the issuing statement |
| attendee_name | varchar(100) | copied from `order_attendees` at issuance; tickets are immutable snapshots, and the scan and buyers list avoid an extra join |
| status | varchar(10) | `ISSUED`, `CHECKED_IN`, `VOIDED` (trigger: both others are terminal) |
| checked_in_at, checked_in_by | timestamptz, uuid FK → users | `CHECKED_IN` ⇔ both set |
| voided_at | timestamptz | `VOIDED` ⇔ set |

Indexes: `(event_id, status)` (attendance counts, cancellation `UPDATE`, recipients, buyers list); `(purchaser_id, created_at DESC)` (my tickets); `(ticket_type_id)` (per-type stats). The scan itself is a primary-key lookup.

### 5.12 `scanner_assignments` (module: checkin)

`event_id`, `user_id`, `status` `ACTIVE`→`REVOKED` (trigger), `revoked_at` (`REVOKED` ⇔ set). Partial unique index `(event_id, user_id) WHERE status='ACTIVE'` = at most one active assignment, and it doubles as the authorization lookup for every scan. Re-assigning after revocation inserts a **new** row, so history stays. Partial index `(user_id) WHERE status='ACTIVE'` lists "my assigned events". No scan-attempt log exists (audit log is excluded, 02 §18): failed scans are not stored.

### 5.13 `support_conversations` and `support_messages` (module: support)

`support_conversations`: `customer_id`, `organization_id` (derived **server-side** from the order's event when an order is given — never trusted from the client), `order_id NULL`, `status` (`OPEN`/`IN_PROGRESS`/`RESOLVED`, trigger = 02 §7), `last_message_at` (inbox sorting), `unread_for_org`, `unread_for_customer` (shared flags: whoever on that side opens it clears it; deliberately simple, FR-SUPPORT-07 asks for "markers", not counts).

| Index | Purpose |
|---|---|
| `uq_support_open_with_order (customer_id, organization_id, order_id) WHERE order_id IS NOT NULL AND status <> 'RESOLVED'` | one unresolved conversation per customer + org + order |
| `uq_support_open_without_order (customer_id, organization_id) WHERE order_id IS NULL AND status <> 'RESOLVED'` | one unresolved general conversation per customer + org |
| `ix_support_inbox (organization_id, status, last_message_at DESC)` | inbox with status filter, latest first |
| `ix_support_org_unread (organization_id) WHERE unread_for_org` | unread marker count |
| `ix_support_customer (customer_id, last_message_at DESC)` | customer's own list |

`support_messages`: `conversation_id`, `sender_id`, `sender_role` (`CUSTOMER`/`ORG_ADMIN`, so "which admin replied" = `sender_id`), `body varchar(1000)` with `CHECK char_length(btrim(body)) BETWEEN 1 AND 1000`. Index `(conversation_id, created_at, id)` for the 10-second poll. Polling note: use a keyset cursor `(created_at, id) > (:lastCreatedAt, :lastId)` and re-fetch with a small overlap (say 2 s) deduplicated by id on the client; a transaction that commits late can otherwise be skipped.

---

## 6. Hard integrity cases — rule → mechanism

| # | Hard case | Database mechanism | Service-layer duty | Proven by |
|---|---|---|---|---|
| 1 | Contextual roles | `organization_members` PK; `scanner_assignments` partial unique; `users.is_super_admin` | check role per request, 404 on foreign resource | e2e 1, 2 |
| 2 | Unique slug | `uq_organizations_slug` + regex | map `23505` to `409 SLUG_TAKEN` | e2e |
| 3 | Capacity vs ticket types vs sold | `ck_ticket_types_sold`, capacity triggers | lock event first (lock order) | test C3, T1 |
| 4 | **Oversell** | atomic `UPDATE … WHERE sold + :q <= quantity` + `CHECK` | 0 rows → `REVIEW_REQUIRED(OUT_OF_STOCK)` | **C3: two concurrent buyers of the last ticket: exactly one wins** |
| 5 | One ticket type, 1–10 tickets, names per ticket | `UNIQUE(order_id)`, `quantity 1..10`, deferred attendee trigger | build order in one tx | T4, T5 |
| 6 | Callback idempotency | `UNIQUE(merchant_ref)`, `UNIQUE(provider,provider_ref)`, payment `FOR UPDATE` first, `UNIQUE(order_item_id,seq_no)` | re-read state under lock, return stored result | T10b |
| 7 | Order vs payment states (`REVIEW_REQUIRED` + payment `PENDING`) | `payments.status` independent of `orders.status`; guard triggers | decision table (flow G), invariants (7.3) | invariants |
| 8 | Tampered amount | FK `(order_id, amount_paisa)` → order total chain | verify amount **before** the transaction (02 §8.6) | T6, T7 |
| 9 | Single-use check-in | one conditional `UPDATE`; `CHECK` on check-in columns | derive result code only after 0 rows | **C1: two simultaneous scans: one VALID, one ALREADY_USED** |
| 10 | Scanner scope and revocation | partial unique index; status `REVOKED` | check before scanning | A1 |
| 11 | Unresolved support uniqueness | two partial unique indexes | `ON CONFLICT … DO NOTHING` to start idempotently; `409` on reopen collision | S1 |
| 12 | Notification ownership / unread | `user_id` column, partial unread index | every query `WHERE user_id = :jwtUser` | P1 |
| 13 | Refresh rotation and revocation | `UNIQUE(token_hash)`, single-statement rotation | delete on logout / reset | flow A.5 |
| 14 | OTP hash, expiry, attempts, cooldown | `UNIQUE(user_id,purpose)`, `attempts <= 5`, UPSERT with cooldown predicate | increment attempts **before** comparing hash | C5, C6 |
| 15 | Cancel vs in-flight payment (F-03) | event row lock `FOR SHARE` vs `FOR UPDATE` serializes them | decision table, reason `EVENT_CANCELLED` | L1 |
| 16 | `CHECKED_IN` never reverts, never voided | `fn_guard_status_transition` | cancellation `UPDATE … WHERE status='ISSUED'` | C4, E1 |

---

## 7. State machines, invariants

### 7.1 Where each transition table is enforced

The allowed transitions of 02 §7 are copied verbatim into `fn_guard_status_transition()` (one trigger function, `CASE` per table). Same-status updates pass; an illegal change raises SQLSTATE `EV409`, which the backend maps to `409`. The service must still use conditional updates (`WHERE id = :id AND status = :expected`) — the trigger is the net under the trapeze, not the trapeze.

| Table | Allowed |
|---|---|
| users | PENDING_VERIFICATION→ACTIVE, ACTIVE↔SUSPENDED |
| organizations | ACTIVE↔SUSPENDED |
| events | DRAFT→PUBLISHED→CANCELLED |
| orders | PENDING_PAYMENT→PAID/EXPIRED/REVIEW_REQUIRED; EXPIRED→REVIEW_REQUIRED; REVIEW_REQUIRED→PAID/REFUND_PENDING/EXPIRED; REFUND_PENDING→REFUNDED |
| payments | INITIATED→PENDING/SUCCESSFUL/FAILED/EXPIRED; PENDING→SUCCESSFUL/FAILED/EXPIRED; EXPIRED→SUCCESSFUL; FAILED→SUCCESSFUL |
| tickets | ISSUED→CHECKED_IN/VOIDED |
| scanner_assignments | ACTIVE→REVOKED |
| support_conversations | OPEN→IN_PROGRESS/RESOLVED; IN_PROGRESS→RESOLVED; RESOLVED→OPEN |

### 7.2 Order status vs payment status (the combinations that may exist)

| Order | Allowed payment status | Meaning |
|---|---|---|
| PENDING_PAYMENT | INITIATED, PENDING | normal checkout; also after local expiry until the job resolves it. An order with no payment row yet is also PENDING_PAYMENT until it expires |
| PAID | SUCCESSFUL | tickets issued |
| EXPIRED | EXPIRED, FAILED (mirror of the provider, F-09) | closed with no money taken; the payment status records the cause. Also an order that never got a payment row |
| REVIEW_REQUIRED | INITIATED or PENDING (timeout case, checkout block stays), SUCCESSFUL (late, out of stock, event cancelled), or unchanged (amount mismatch) | needs a human |
| REFUND_PENDING, REFUNDED | SUCCESSFUL | manual refund tracking |

### 7.3 Invariant queries (run them in tests after the concurrency tests; each must return **zero rows**; I1 to I9)

```sql
-- I1 sold counter equals issued tickets (VOIDED tickets still count as sold)
SELECT tt.id FROM ticket_types tt
WHERE tt.sold <> (SELECT count(*) FROM tickets t WHERE t.ticket_type_id = tt.id);

-- I2 every PAID order has exactly `quantity` tickets
SELECT o.id FROM orders o JOIN order_items i ON i.order_id = o.id
WHERE o.status = 'PAID' AND i.quantity <> (SELECT count(*) FROM tickets t WHERE t.order_item_id = i.id);

-- I3 PAID order <=> SUCCESSFUL payment
SELECT o.id FROM orders o LEFT JOIN payments p ON p.order_id = o.id
WHERE o.status = 'PAID' AND p.status IS DISTINCT FROM 'SUCCESSFUL';

-- I4 tickets exist only for PAID (or later refunded-after-review) orders
SELECT t.id FROM tickets t JOIN order_items i ON i.id = t.order_item_id JOIN orders o ON o.id = i.order_id
WHERE o.status NOT IN ('PAID');

-- I5 REFUND_PENDING / REFUNDED always have a refund record
SELECT o.id FROM orders o LEFT JOIN order_refunds r ON r.order_id = o.id
WHERE o.status IN ('REFUND_PENDING','REFUNDED') AND r.order_id IS NULL;

-- I6 a PENDING payment only sits under PENDING_PAYMENT or REVIEW_REQUIRED
SELECT p.id FROM payments p JOIN orders o ON o.id = p.order_id
WHERE p.status = 'PENDING' AND o.status NOT IN ('PENDING_PAYMENT','REVIEW_REQUIRED');

-- I7 VOIDED tickets only on cancelled events
SELECT t.id FROM tickets t JOIN events e ON e.id = t.event_id
WHERE t.status = 'VOIDED' AND e.status <> 'CANCELLED';

-- I8 no ISSUED ticket for a cancelled event (confirmation vs cancellation race)
SELECT t.id FROM tickets t JOIN events e ON e.id = t.event_id
WHERE t.status = 'ISSUED' AND e.status = 'CANCELLED';

-- I9 a SUCCESSFUL payment never sits under a PENDING_PAYMENT or EXPIRED order
SELECT p.id FROM payments p JOIN orders o ON o.id = p.order_id
WHERE p.status = 'SUCCESSFUL' AND o.status IN ('PENDING_PAYMENT','EXPIRED');
```

Note on I4: tickets are only created in the order's transition to `PAID`, and `PAID` is terminal (trigger), so `PAID` is the only valid state for an order that has tickets. During testing I1 correctly flagged ticket types whose `sold` counter I had edited by hand, so these queries do catch drift.

---

## 8. Transaction and concurrency playbook

### 8.0 Rules that apply to every flow

1. **Lock order (mandatory, one total order).** (1) the `events` row, (2) the `payments` row, (3) the `orders` row, (4) `ticket_types` rows (through the atomic stock `UPDATE`), (5) `tickets` and other rows. Never lock in reverse, and never lock an event after a payment, order or ticket row. The only thing before the event lock is the checkout advisory lock. Lock modes on the event row: `FOR SHARE` for payment confirmation, `ISSUE_TICKETS` and checkout (many can run together); `FOR UPDATE` for cancellation, publishing, event edits and ticket type or capacity edits (they wait for running confirmations and block new ones). After taking the lock, re-read every status. A confirmation first reads the payment, order and event ids without a lock (they never change), then locks in the order above.
   *Why this is not theory:* in testing, an admin editing `ticket_types.quantity` directly (ticket-type row first, then the capacity trigger asks for the event row) against a confirmation that holds the event row and wants the ticket type produced `ERROR: deadlock detected`. With the event-first order the same two transactions simply waited and both succeeded. The capacity triggers lock the event row `FOR NO KEY UPDATE`, so application code must lock the event first.
2. **No network call inside a transaction** (NFR-REL-02). Provider calls and emails happen before or after.
3. **Conditional updates.** Every status change is `UPDATE … WHERE id = :id AND status = :expected`; the number of affected rows is the decision. With TypeORM read `result.affected` (QueryBuilder) or the second element of the array returned by `dataSource.query('UPDATE …')`.
4. **Notifications after commit**, in a separate try/catch (FR-NOT-12).
5. **Error mapping:**

| What PostgreSQL raises | Meaning | HTTP |
|---|---|---|
| `23505` + constraint name | `uq_organizations_slug` → `SLUG_TAKEN`; `uq_users_email` → `EMAIL_TAKEN`; `uq_support_open_*` → `CONVERSATION_ALREADY_ACTIVE`; `uq_scanner_assignments_active` → `ALREADY_ASSIGNED`; `uq_ticket_types_event_name` → `DUPLICATE_TICKET_TYPE` | 409 |
| `23514` + `ck_ticket_types_within_capacity` / `ck_events_capacity_covers_ticket_types` | capacity rule | 409 / 422 |
| `23514` + `ck_ticket_types_sold` | quantity below sold | 409 |
| `23514` + `ck_order_attendees_complete` | attendee list incomplete (a service bug) | 500, log |
| `EV409` | illegal state transition | 409 |
| `40P01` deadlock | retry the whole transaction **once** | 409 then 503 |
| `55P03` lock timeout / `57014` statement timeout | contention | 503 |

### A. Authentication

1. **Send OTP** (register, resend, forgot password). One statement; zero rows = cooldown still active:
```sql
INSERT INTO email_otps (user_id, purpose, code_hash, expires_at)
VALUES (:user, :purpose, :hash, now() + interval '10 minutes')
ON CONFLICT (user_id, purpose) DO UPDATE
   SET code_hash = EXCLUDED.code_hash, expires_at = EXCLUDED.expires_at,
       attempts = 0, consumed_at = NULL, last_sent_at = now()
 WHERE email_otps.last_sent_at <= now() - interval '60 seconds'
RETURNING id;
```
For forgot-password, a cooldown hit must produce the **same outward response** as success (FR-AUTH-11), and the mail is sent only when a row was returned, after the statement, outside any transaction.
2. **Verify OTP** — count the attempt *before* comparing, so parallel guesses cannot exceed 5:
```sql
UPDATE email_otps SET attempts = attempts + 1
 WHERE user_id = :user AND purpose = :purpose
   AND consumed_at IS NULL AND expires_at > now() AND attempts < 5
RETURNING id, code_hash;                       -- 0 rows: expired / used / too many attempts
```
Compare the HMAC in Node (constant-time comparison). On success, in one transaction: `UPDATE email_otps SET consumed_at = now() WHERE id = :id AND consumed_at IS NULL RETURNING id` (0 rows = another request already used it), then `UPDATE users SET status='ACTIVE' WHERE id=:user AND status='PENDING_VERIFICATION'` (verification) or set the new password hash **and** `DELETE FROM refresh_sessions WHERE user_id = :user` (reset, FR-AUTH-12). Tested: seven rapid attempts returned counters 1–5 and then nothing.
3. **Login:** load user by lower-cased email, require `ACTIVE`, bcrypt compare, `INSERT INTO refresh_sessions (user_id, token_hash, expires_at)`.
4. **Refresh** (rotation with a grace window and reuse detection, architecture D9). Three steps, stop at the first that returns a row:
```sql
-- 1. normal rotation (two concurrent refreshes with the same token: exactly one gets here)
UPDATE refresh_sessions
   SET previous_token_hash = token_hash, previous_valid_until = now() + interval '10 seconds',
       token_hash = :newHash, expires_at = now() + interval '7 days', rotated_at = now()
 WHERE token_hash = :presentedHash AND expires_at > now()
RETURNING user_id;

-- 2. grace window: the presented token was just rotated by another tab. Return only a new access token,
--    do not rotate again (the browser already holds the new refresh cookie from the first response)
SELECT user_id FROM refresh_sessions
 WHERE previous_token_hash = :presentedHash AND previous_valid_until > now() AND expires_at > now();

-- 3. reuse after the window: possible theft, revoke the session and answer 401
DELETE FROM refresh_sessions WHERE previous_token_hash = :presentedHash RETURNING user_id;
```
5. **Logout:** `DELETE FROM refresh_sessions WHERE token_hash = :hash`.

### B. Organizations

* Create: one transaction — `INSERT organizations`, `INSERT organization_members (org, creator, 'ORG_ADMIN')`. Slug clash → `23505` → `SLUG_TAKEN`.
* Add admin by email: target must exist and be `ACTIVE`; `INSERT … ON CONFLICT DO NOTHING`.
* Every protected query starts from membership: `JOIN organization_members m ON m.organization_id = e.organization_id AND m.user_id = :jwtUser`. No row → 404.

### C. Ticket types and capacity edits

```sql
BEGIN;
SELECT id, capacity, status FROM events WHERE id = :event AND organization_id = :org FOR UPDATE;  -- lock order rule
-- check organization ACTIVE (suspended orgs cannot edit), then:
INSERT INTO ticket_types (event_id, name, price_paisa, quantity, ...) VALUES (...);   -- or UPDATE
COMMIT;                                                       -- trigger re-verifies SUM(quantity) <= capacity
```
Quantity below `sold` and capacity overflow come back as `23514` (mapped above). Price changes touch only `ticket_types`, never existing `order_items` (price snapshot).

Deletes (architecture 8.7), also with the event row locked first: delete the ticket type (`DELETE FROM ticket_types WHERE id = :id AND event_id = :event`), or delete a `DRAFT` event after deleting its ticket types. The guard triggers answer `EV409` when the rule is not met; foreign key violations (`23503`) mean an order or ticket refers to the row. Map both to `409`.

### D. Publish

```sql
BEGIN;
SELECT e.status, e.start_time, o.status AS org_status
  FROM events e JOIN organizations o ON o.id = e.organization_id
 WHERE e.id = :event AND e.organization_id = :org
   FOR UPDATE OF e  FOR SHARE OF o;
-- require: DRAFT, org ACTIVE, start_time > now(), EXISTS ticket type
UPDATE events SET status = 'PUBLISHED', published_at = now() WHERE id = :event AND status = 'DRAFT';
COMMIT;
```
The "sum of quantities ≤ capacity" half of FR-EVENT-05 is already guaranteed by the triggers; keep the friendly pre-check anyway.

### E. Checkout (FR-ORDER-01..10)

The block and reuse rules are time-dependent joins, so no constraint can express them. Serialize per (user, event) with a transaction-scoped advisory lock instead:

```sql
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('checkout:' || :userId || ':' || :eventId, 0));

-- 1. unresolved payment for this user+event (PENDING, or INITIATED past expiry)?  -> 409 PAYMENT_STILL_PENDING
SELECT 1 FROM orders o JOIN payments p ON p.order_id = o.id
 WHERE o.user_id = :userId AND o.event_id = :eventId AND (p.status = 'PENDING' OR (p.status = 'INITIATED' AND o.expires_at < now())) LIMIT 1;

-- 2. unexpired PENDING_PAYMENT order, same ticket type?  -> return it, change nothing
SELECT o.id FROM orders o JOIN order_items i ON i.order_id = o.id
 WHERE o.user_id = :userId AND o.event_id = :eventId AND o.status = 'PENDING_PAYMENT'
   AND o.expires_at > now() AND i.ticket_type_id = :ticketTypeId;

-- 3. eligibility from DATABASE values (never from the client)
SELECT e.status AS event_status, e.end_time, org.status AS org_status,
       tt.price_paisa, tt.quantity - tt.sold AS remaining, tt.sales_start_at, tt.sales_end_at
  FROM ticket_types tt JOIN events e ON e.id = tt.event_id JOIN organizations org ON org.id = e.organization_id
 WHERE tt.id = :ticketTypeId AND tt.event_id = :eventId
   FOR SHARE OF e;                               -- event row lock (shared), see section 8.0

-- 4. build the order (total = quantity * price, computed by the server)
INSERT INTO orders (user_id, event_id, total_amount_paisa, expires_at)
     VALUES (:userId, :eventId, :total, now() + interval '15 minutes') RETURNING id;
INSERT INTO order_items (order_id, event_id, ticket_type_id, quantity, unit_price_paisa, line_total_paisa)
     VALUES (:orderId, :eventId, :ticketTypeId, :qty, :price, :total) RETURNING id;
INSERT INTO order_attendees (order_item_id, seq_no, attendee_name) VALUES (:itemId, 1, :name1), (:itemId, 2, :name2);
COMMIT;                                           -- attendee-completeness trigger fires here
```
Two quick double-clicks: the second waits on the advisory lock, then finds the first order in step 2 and returns it. No stock is reserved (FR-ORDER-10); step 3 is only an early rejection.

### F. Starting the payment (`POST /orders/:id/pay`, payments module)

Authorization first: the caller owns the order (else 404). One payment per order, never re-initiated (architecture D4).

```sql
BEGIN;
SELECT o.status, o.expires_at, o.total_amount_paisa, e.status AS event_status
  FROM orders o JOIN events e ON e.id = o.event_id
 WHERE o.id = :orderId AND o.user_id = :userId;       -- need PENDING_PAYMENT, expires_at > now(), event PUBLISHED, else 409
INSERT INTO payments (order_id, provider, merchant_ref, amount_paisa)
VALUES (:orderId, :provider, :merchantRef, :total) RETURNING id;      -- status INITIATED
COMMIT;
```
`23505` on `uq_payments_order` means a payment already exists: answer `409 PAYMENT_ALREADY_STARTED`. Only after the commit call `provider.initiate()`, outside any transaction.

If `initiate()` fails, the customer never received the payment page data, so this reference cannot be paid. Close both rows in one transaction so the customer can check out again:

```sql
BEGIN;
UPDATE payments SET status = 'FAILED'  WHERE id = :pid AND status = 'INITIATED';
UPDATE orders   SET status = 'EXPIRED' WHERE id = :orderId AND status = 'PENDING_PAYMENT';
COMMIT;
```
`merchant_ref` is never regenerated. An order that is abandoned at the provider page is not re-opened (architecture D4); it expires after 15 minutes. Whether the same reference could be submitted twice (V6) only matters for a later improvement.

### G. Payment confirmation (callback, browser return, status check, reconciliation job, "re-check") — the most important transaction

Every provider result goes through this one flow (`applyProviderResult`, architecture 8.3). Before the transaction (02 §8.6): verify the signature with a timing-safe compare, then `merchant_ref`, amount and currency, and where supported the provider status inquiry. An invalid signature changes nothing.

```sql
-- 0. plain read, no lock (these ids never change)
SELECT p.id AS pid, p.order_id, o.event_id FROM payments p JOIN orders o ON o.id = p.order_id
 WHERE p.merchant_ref = :ref;

BEGIN;
SELECT status FROM events WHERE id = :eventId FOR SHARE;                     -- lock 1 (section 8.0)
SELECT * FROM payments WHERE id = :pid FOR UPDATE;                           -- lock 2
-- payment already SUCCESSFUL, or order PAID / REFUND_PENDING / REFUNDED?  return the stored result, no side effects
SELECT * FROM orders WHERE id = :orderId FOR UPDATE;                         -- lock 3
-- on time = coalesce(trusted provider time, now()) <= orders.expires_at ; decide with the table below.
-- On-time path with tickets:
UPDATE payments SET status='SUCCESSFUL', provider_ref=:pref, provider_paid_at=:trustedTimeOrNull,
       verified_at=now(), last_checked_at=now(), last_provider_payload=:sanitized
 WHERE id=:pid AND status IN ('INITIATED','PENDING','FAILED','EXPIRED');
UPDATE ticket_types SET sold = sold + :q WHERE id = :tt AND sold + :q <= quantity;   -- affected = 1 ?
INSERT INTO tickets (order_item_id, seq_no, event_id, ticket_type_id, purchaser_id, attendee_name)
SELECT oa.order_item_id, oa.seq_no, oi.event_id, oi.ticket_type_id, o.user_id, oa.attendee_name
  FROM order_attendees oa JOIN order_items oi ON oi.id = oa.order_item_id JOIN orders o ON o.id = oi.order_id
 WHERE oi.order_id = :orderId;                                                -- one statement, no loop
UPDATE orders SET status='PAID', paid_at=now()
 WHERE id=:orderId AND status IN ('PENDING_PAYMENT','REVIEW_REQUIRED');
COMMIT;                                                                       -- then notifications
```

Review outcomes (late, out of stock, event cancelled, amount mismatch) are committed, never thrown, so the payment record is kept:

```sql
UPDATE orders SET status='REVIEW_REQUIRED', review_reason=:reason,
       review_required_at = COALESCE(review_required_at, now())
 WHERE id=:orderId AND status IN ('PENDING_PAYMENT','EXPIRED','REVIEW_REQUIRED');
```

| # | Verified provider result | Condition (under the locks) | Payment → | Order → | Tickets |
|---|---|---|---|---|---|
| 1 | SUCCESS | on time, event `PUBLISHED`, order `PENDING_PAYMENT` **or `REVIEW_REQUIRED`** (not paid yet), stock `UPDATE` = 1 row | SUCCESSFUL | **PAID** | issued |
| 2 | SUCCESS | same, stock `UPDATE` = 0 rows | SUCCESSFUL | REVIEW_REQUIRED `OUT_OF_STOCK` | none |
| 3 | SUCCESS | event **not** `PUBLISHED` (F-03) | SUCCESSFUL | REVIEW_REQUIRED `EVENT_CANCELLED` | none |
| 4 | SUCCESS | not on time: trusted time > `expires_at`, or no trusted time and `now() > expires_at` | SUCCESSFUL | REVIEW_REQUIRED `LATE_PAYMENT` | none |
| 5 | SUCCESS | payment `FAILED` or `EXPIRED`, or order `EXPIRED` | SUCCESSFUL | REVIEW_REQUIRED `LATE_PAYMENT` | none |
| 6 | SUCCESS with a valid signature but a different amount, currency or reference | order not `PAID` | unchanged | REVIEW_REQUIRED `AMOUNT_MISMATCH`, security event logged | none |
| 7 | SUCCESS | payment already `SUCCESSFUL`, or order `PAID`/`REFUND_*` | unchanged | unchanged | unchanged (idempotent) |
| 8 | PENDING | payment `INITIATED`/`PENDING` | PENDING | unchanged | none |
| 9 | FAILED | payment `INITIATED`/`PENDING`, order `PENDING_PAYMENT` or `REVIEW_REQUIRED` | FAILED | **EXPIRED** | none |
| 10 | EXPIRED, or no payment found (only when `now() >= expires_at`) | same | EXPIRED | **EXPIRED** | none |
| 11 | provider unreachable or unknown answer | any | unchanged | unchanged | none, try again on the next run |

When an order is already `REVIEW_REQUIRED` (for example `PENDING_TIMEOUT`) and rows 2 to 6 apply, it stays `REVIEW_REQUIRED` and only the reason is updated. Row 1 from `REVIEW_REQUIRED` is architecture decision D5 (FR-PAY-07).

Why this is safe: the event lock and the payment row lock serialize confirmation against cancellation, duplicate callbacks and the reconciliation job; the second one finds a final state and returns. The stock `UPDATE` is atomic per row, so two confirmations for the last ticket cannot both win. `UNIQUE (order_item_id, seq_no)` and the FK to `order_attendees` make duplicate or foreign tickets impossible even if everything above is mis-coded. Invariant I8 proves that no `ISSUED` ticket exists for a cancelled event.

### H. Reconciliation job (every minute, NFR-PERF-04; architecture 10)

One run at a time. Claim a batch with a lease so overlapping runs or two instances never ask the provider about the same payment, then call the provider **outside** any transaction:

```sql
UPDATE payments SET last_checked_at = now()
 WHERE id IN (
   SELECT p.id FROM payments p JOIN orders o ON o.id = p.order_id
    WHERE p.status IN ('INITIATED','PENDING')
      AND o.status IN ('PENDING_PAYMENT','REVIEW_REQUIRED')
      AND o.expires_at < now()
      AND ( p.last_checked_at IS NULL
         OR p.last_checked_at < now() - CASE WHEN now() < o.expires_at + interval '60 minutes'
                                             THEN interval '1 minute' ELSE interval '5 minutes' END )
    ORDER BY p.last_checked_at NULLS FIRST
    LIMIT 20
      FOR UPDATE OF p SKIP LOCKED)
RETURNING id, merchant_ref, order_id;
```
Then per payment: `provider.getStatus()` and apply the answer with flow G. When the answer is PENDING (or the payment is still INITIATED and the provider cannot say more) and the order is still `PENDING_PAYMENT` more than 60 minutes after `expires_at`:
```sql
UPDATE orders SET status='REVIEW_REQUIRED', review_reason='PENDING_TIMEOUT', review_required_at=now()
 WHERE id = :orderId AND status = 'PENDING_PAYMENT'
   AND expires_at < now() - interval '60 minutes';        -- payment unchanged, checkout block stays (FR-PAY-10)
```
The job keeps polling such payments (`REVIEW_REQUIRED` is in the filter), every 5 minutes after the first hour, until the provider gives a final answer. A late callback and the job both go through flow G; whoever locks the payment first wins and the other re-reads.

Orders that never got a payment row (a crash between checkout and payment start) are closed by a second statement:
```sql
UPDATE orders o SET status = 'EXPIRED'
 WHERE o.status = 'PENDING_PAYMENT' AND o.expires_at < now() - interval '1 minute'
   AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.order_id = o.id);
```
The one-minute margin matters: `POST /orders/:id/pay` refuses an expired order, so no payment can appear for a row this statement touches.

**Throttled status check from order polling.** While the customer's result page polls `GET /orders/:id`, the service may check the provider at most once every 15 seconds per payment:
```sql
UPDATE payments SET last_checked_at = now()
 WHERE id = :pid AND status IN ('INITIATED','PENDING')
   AND (last_checked_at IS NULL OR last_checked_at < now() - interval '15 seconds')
RETURNING id;                                  -- 0 rows: skip, do not call the provider
```

### I. Review-required resolution (organizer, 02 §8.8)

All four verify first that the order's **event belongs to the admin's organization** (else 404).

* `RECHECK_PAYMENT`: provider call outside a transaction, then flow G (it may complete the order when the result is a verified on-time success, row 1 of the table). Never sets success by itself.
* `ISSUE_TICKETS`: transaction with the lock order of section 8.0 (event `FOR SHARE`, then payment, then order); require payment `SUCCESSFUL`, order `REVIEW_REQUIRED`, event `PUBLISHED`; then the same stock `UPDATE`, ticket `INSERT … SELECT` and `UPDATE orders SET status='PAID', paid_at=now() WHERE id=:id AND status='REVIEW_REQUIRED'`. Stock 0 rows → roll back and return `409 OUT_OF_STOCK`; the order stays `REVIEW_REQUIRED`. Two simultaneous requests: the second finds the order already `PAID` (0 rows) → `409`.
* `START_REFUND`: require payment `SUCCESSFUL`; `UPDATE orders SET status='REFUND_PENDING' WHERE id=:id AND status='REVIEW_REQUIRED'`; `INSERT INTO order_refunds (order_id)`.
* `MARK_REFUNDED`: `UPDATE orders SET status='REFUNDED' WHERE id=:id AND status='REFUND_PENDING'`; `UPDATE order_refunds SET refund_reference=:ref, note=:note, resolved_by=:admin, resolved_at=now() WHERE order_id=:id AND refund_reference IS NULL`.

### J. Check-in (FR-CHECK-*, F6) — tested with two simultaneous scanners

Order of work: authenticated + `ACTIVE` → QR signature (no DB) → assignment lookup (`NOT_ASSIGNED`) → the single statement:

```sql
WITH hit AS (
  UPDATE tickets t
     SET status = 'CHECKED_IN', checked_in_at = now(), checked_in_by = :scannerId
    FROM events e
   WHERE t.id = :ticketId
     AND t.event_id = :eventId                         -- the event the scanner is working on
     AND t.status = 'ISSUED'
     AND e.id = t.event_id AND e.status = 'PUBLISHED'
     AND now() >= e.start_time - interval '2 hours' AND now() <= e.end_time
  RETURNING t.id, t.attendee_name, t.ticket_type_id, t.purchaser_id)
SELECT hit.attendee_name, tt.name AS ticket_type, u.roll_number
  FROM hit JOIN ticket_types tt ON tt.id = hit.ticket_type_id JOIN users u ON u.id = hit.purchaser_id;
```
One row → `VALID`. Zero rows → **now** read once to pick the code:
```sql
SELECT t.status, t.event_id, t.checked_in_at, s.name AS scanner_name
  FROM tickets t LEFT JOIN users s ON s.id = t.checked_in_by WHERE t.id = :ticketId;
```
no row → `INVALID`; `event_id <> :eventId` → `WRONG_EVENT`; status `CHECKED_IN` → `ALREADY_USED` (with `checked_in_at`, scanner name, FR-CHECK-11); anything else (voided, event not published, outside the window) → `NOT_ELIGIBLE`. A scan racing a cancellation is consistent either way: if the check-in commits first the ticket stays `CHECKED_IN` and cancellation skips it.

### K. Event cancellation (F7) — the tickets module orchestrates

```sql
BEGIN;
SELECT status FROM events WHERE id = :event AND organization_id = :org FOR UPDATE;   -- blocks in-flight confirmations
SELECT DISTINCT purchaser_id FROM tickets
 WHERE event_id = :event AND status IN ('ISSUED','CHECKED_IN');                     -- capture BEFORE voiding
UPDATE events  SET status='CANCELLED', cancelled_at=now() WHERE id=:event AND status='PUBLISHED';
UPDATE tickets SET status='VOIDED', voided_at=now()       WHERE event_id=:event AND status='ISSUED';
COMMIT;                                                   -- then notify captured ids + other admins
```
Allowed even when the organization is suspended. Tested: a `CHECKED_IN` ticket and an `ISSUED` ticket → `CHECKED_IN, VOIDED`; a blanket `UPDATE … SET status='VOIDED'` without the `ISSUED` filter is stopped by the trigger.

### L. Notifications

Bulk insert from the captured ids, after commit, inside try/catch:
```sql
INSERT INTO notifications (user_id, type, title, body, ref_type, ref_id)
SELECT unnest(:userIds::uuid[]), 'EVENT_CANCELLED', :title, :body, 'EVENT', :eventId;
```
Event edit (date/time/venue) recipients: `SELECT DISTINCT purchaser_id FROM tickets WHERE event_id = :e AND status IN ('ISSUED','CHECKED_IN')` plus org admins `EXCEPT` the editor (01 FR-NOT-07). Unread count: `SELECT count(*) FROM notifications WHERE user_id = :me AND read_at IS NULL`. Mark one: `UPDATE notifications SET read_at = now() WHERE id = :id AND user_id = :me AND read_at IS NULL` (0 rows on a foreign id → 404, so ownership is a property of the statement). Mark all: same without `id`.

### M. Support chat

* **Start** (idempotent): resolve the organization on the server (from the order's event, or from the event/organization page), verify the order belongs to the customer, then
```sql
INSERT INTO support_conversations (customer_id, organization_id, order_id)
VALUES (:me, :org, :order)
ON CONFLICT (customer_id, organization_id, order_id) WHERE order_id IS NOT NULL AND status <> 'RESOLVED'
DO NOTHING RETURNING id;           -- no row: SELECT the existing unresolved one and return it
```
(no-order variant uses the `(customer_id, organization_id) WHERE order_id IS NULL …` predicate).
* **Customer message** (one transaction): `INSERT support_messages`; `UPDATE support_conversations SET last_message_at = now(), unread_for_org = true, status = CASE WHEN status = 'RESOLVED' THEN 'OPEN' ELSE status END WHERE id = :id AND customer_id = :me`. If this reopens a resolved thread while a newer unresolved one exists → `23505` → `409 CONVERSATION_ALREADY_ACTIVE` (tested).
* **Admin message:** membership check, insert with `sender_role='ORG_ADMIN'`, set `unread_for_customer = true`. **Status change:** `UPDATE … SET status = :new WHERE id = :id AND status = :expected`.
* **Access check (all reads/writes):** customer → `WHERE c.id = :id AND c.customer_id = :me`; admin → join `organization_members` on `c.organization_id`; otherwise 404. Scanner or super-admin flags grant nothing here.
* Opening a thread clears the viewer's side flag. Works while the organization is suspended (no organization-status check in these paths).

---

## 9. Query catalogue (what the indexes are for)

### 9.1 Public discovery (FR-DISC-*)
```sql
SELECT e.id, e.title, e.category, e.start_time, e.venue, o.name AS organization, o.slug,
       (SELECT min(price_paisa) FROM ticket_types tt WHERE tt.event_id = e.id) AS from_price_paisa
  FROM events e JOIN organizations o ON o.id = e.organization_id
 WHERE e.status = 'PUBLISHED' AND e.end_time >= now()                       -- D10
   AND (:category::text IS NULL OR e.category = :category)
   AND (:q::text IS NULL OR e.title ILIKE '%' || :escapedQ || '%')
   AND e.start_time >= :from AND e.start_time < :to
 ORDER BY e.start_time ASC, e.id ASC LIMIT :limit OFFSET :offset;           -- default 20, max 100
```
Uses `ix_events_public_start` / `ix_events_public_category_start`; the sub-select uses the unique index leading with `event_id`.

### 9.2 Checkout and payments
Block/reuse queries (flow E): `ix_orders_user_event` + `uq_payments_order`. Expiry job: `ix_orders_pending_expiry` and `ix_payments_reconcile`. Organizer's needs-review list: `orders JOIN events ON … WHERE e.organization_id = :org AND o.status IN ('REVIEW_REQUIRED','REFUND_PENDING')` via `ix_orders_event_status`. Customer "my orders": `ix_orders_user_created`.

### 9.3 Notifications and support
Unread count and list: section 5.5 indexes. Support inbox: `WHERE organization_id = :org AND (:status IS NULL OR status = :status) ORDER BY last_message_at DESC` via `ix_support_inbox`.

### 9.4 Buyers and reports (read-only, always scoped by organization)
```sql
-- Buyers list (FR-REPORT-02)
SELECT t.attendee_name, tt.name AS ticket_type, u.name AS purchaser_name, t.status
  FROM tickets t JOIN events e ON e.id = t.event_id
  JOIN ticket_types tt ON tt.id = t.ticket_type_id JOIN users u ON u.id = t.purchaser_id
 WHERE t.event_id = :event AND e.organization_id = :org
 ORDER BY t.attendee_name, t.id LIMIT :limit OFFSET :offset;
```

### 9.5 Statistics definitions (D11)
* **Revenue** = `SUM(total_amount_paisa)` of orders with `status='PAID'` (refund-tracked orders never held tickets, so they are not revenue).
* **Tickets sold per type** = `ticket_types.sold` (voided tickets still count as sold; the organizer cancelled, the sale happened).
* **Attendance** = `count(*) FILTER (WHERE status='CHECKED_IN')` against `count(*) FILTER (WHERE status IN ('ISSUED','CHECKED_IN'))` (valid tickets).
* **Sales per day** = `date_trunc('day', paid_at AT TIME ZONE 'Asia/Karachi')`.

---

## 10. Database security and operations

| Topic | Design |
|---|---|
| Two roles [RECOMMENDED] | `eventora_owner` runs migrations and owns objects. `eventora_app` is what NestJS uses: `GRANT SELECT, INSERT, UPDATE` on all tables, **`DELETE` only on `email_otps`, `refresh_sessions`, `ticket_types` and `events`** (the last two are guarded by triggers and foreign keys, see 5.6 and 5.7), no DDL, no `TRUNCATE`. This makes "orders, payments, tickets and notifications are never deleted" a database fact. Use `ALTER DEFAULT PRIVILEGES FOR ROLE eventora_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE ON TABLES TO eventora_app` so future tables get the same grants. The statements are in `03-database.sql` M11 (commented) |
| Timeouts on the app role | `ALTER ROLE eventora_app SET statement_timeout='10s'; … SET lock_timeout='5s'; … SET idle_in_transaction_session_timeout='30s';` Keeps a stuck transaction from holding locks (tested that the settings apply). Do **not** set them on the migration role |
| Secrets in the database | None. Passwords: bcrypt. Refresh tokens: sha256 of a random opaque value. OTPs: keyed HMAC-SHA256 (`OTP_SECRET`). `QR_SECRET`, JWT secrets, JazzCash salt: environment only. Sanitize `last_provider_payload` (drop integrity hash/salt fields) |
| Personal data | `email`, `name`, `roll_number`, attendee names. No CNIC (excluded). Keep them out of logs (NFR-SEC-09). QR contains only the ticket id |
| SQL injection | Parameterized queries only, including the raw SQL above; escape `%`/`_` for `ILIKE` |
| Connections | Pool size modest (e.g. 10); long transactions are forbidden by rule 2 |
| Backups | `pg_dump` nightly for the demo database; restore it once into a scratch database to prove it works |

---

## 11. TypeORM implementation notes

Checked against TypeORM 0.3 + `pg` on a real database:

* DataSource: `synchronize: false`, `uuidExtension: 'pgcrypto'`, `installExtensions: false`, `@PrimaryGeneratedColumn('uuid')` → the column default is `gen_random_uuid()` and no `CREATE EXTENSION` privilege is needed (verified).
* `integer`/`smallint` columns come back as JavaScript `number`; `timestamptz` as `Date` (verified). That is the reason money is `integer`, not `bigint`.
* `dataSource.query('UPDATE …')` returns `[rows, affectedCount]` (verified: `[[],1]`); `createQueryBuilder().update()….execute()` exposes `.affected`. Use it for every "0 rows means lost the race" decision.
* **Do not use `typeorm migration:generate` on this schema.** The generator only knows what entities declare, so it will propose dropping the partial indexes, composite foreign keys, `CHECK`s that are not modeled. Write migrations by hand (`migration:create`) with the SQL from `03-database.sql`, run them with `migration:run`. Entities map columns and relations only; business rules do not live in entities.
* **CI schema-drift check:** migrate an empty database, `pg_dump --schema-only` it, and diff against a committed `schema.snapshot.sql`. Fails the build when someone changes the schema without a migration.
* Locks: `setLock('pessimistic_write')` = `FOR UPDATE`, `setLock('pessimistic_read')` = `FOR SHARE`; `FOR NO KEY UPDATE` and `FOR UPDATE OF … SKIP LOCKED` as written above need raw SQL. Verify the exact API names for your TypeORM minor version.
* Never "load entity → change → `save()`" for stock, check-in, payment confirmation, status changes: that is a read-then-write race. Use the single conditional statements of section 8.
* Enums: TypeScript enums mapped as `{ type: 'varchar', length: n }`; the database `CHECK` is the source of truth.

---

## 12. Tests this design adds (extends 02 §16)

Items marked ✔ were executed against PostgreSQL 16 by the author of v1.0 (section 15). Items marked ☐ must still be written and run; this includes everything that changed in v1.1. Port all of them into the repo as e2e/integration tests that run against the **separate test database** with the real migrations.

| Test | Expectation | Status |
|---|---|---|
| Last ticket, two parallel confirmations | exactly one `sold` increment | ✔ |
| Two simultaneous scans of one ticket | one `VALID`, one `ALREADY_USED` | ✔ |
| Scan outside window / wrong event / unassigned | 0 rows → right code | ✔ (window) |
| Duplicate ticket issuance for the same order | unique violation, tickets unchanged | ✔ |
| Tampered amount (payment ≠ order total; order ≠ qty × price) | rejected by FK | ✔ |
| Incomplete attendee list at commit | rejected | ✔ |
| Ticket-type quantities > capacity, quantity < sold, capacity < sum | rejected | ✔ |
| Illegal transitions (`PAID→PENDING_PAYMENT`, `SUCCESSFUL→FAILED`, `CHECKED_IN→VOIDED`, `CANCELLED→PUBLISHED`) | `EV409` | ✔ |
| OTP: immediate resend, resend after 61 s, 7 rapid attempts | cooldown 0 rows; success; attempts stop at 5 | ✔ |
| Support: second unresolved conversation, reopen collision, idempotent start | `23505`, `23505`, 0 rows inserted | ✔ |
| Scanner: duplicate active assignment, revoke then reassign | `23505`; new row, history kept | ✔ |
| Cancellation voids only `ISSUED` tickets, captures purchasers first | `CHECKED_IN, VOIDED` | ✔ |
| Confirmation vs cancellation serialize on the event row | waiter blocked until commit | ✔ |
| Admin quantity edit vs confirmation (lock-order) | deadlock without event-first rule, none with it | ✔ |
| Invariant queries I1–I9 after every concurrency test | zero rows | I1 ✔, I2–I9 ☐ |
| **New e2e (must be written):** cancel while payment in flight → `REVIEW_REQUIRED(EVENT_CANCELLED)`, no tickets, invariant I8 | | ☐ |
| **New e2e:** success before expiry; success learned late with a trusted time ≤ expiry (from `PENDING_PAYMENT` and from `REVIEW_REQUIRED`); success learned late with a later or missing time; `PENDING` timeout keeps blocking checkout | (01 AC 13, 14) | ☐ |
| Payments `FAILED→SUCCESSFUL` allowed (order then `REVIEW_REQUIRED`); orders `PENDING_PAYMENT→FAILED` now illegal | allowed / `EV409` | ☐ |
| Delete a `DRAFT` event; delete a `PUBLISHED` event; delete a sold ticket type; delete the last ticket type of a `PUBLISHED` event; delete a ticket type referenced by an order | ok / `EV409` / `EV409` / `EV409` / `23503` | ☐ |
| Refresh: two parallel refreshes with one token; the old token after 10 s | both succeed; session deleted | ☐ |
| Reconciliation query: 1 minute cadence in the first hour, 5 minutes after; batch of 20; two runs at once; order without a payment row | as designed | ☐ |
| Checkout with a payment `INITIATED` past expiry | `PAYMENT_STILL_PENDING` | ☐ |
| Payment start failure | payment `FAILED`, order `EXPIRED`, new checkout works | ☐ |
| `merchant_ref` unchanged after creation; a second payment for one order | rejected by the application, `23505` | ☐ |
| Lock order: confirmation, `ISSUE_TICKETS`, cancellation, event edit and ticket type edit in parallel | no deadlock | ☐ |

---

## 13. Migration plan, seed and jobs

Order follows 02 §19 so each migration references only tables that already exist. One hand-written TypeORM migration per row; each has a working `down()`.

| Migration | Contents | Build step |
|---|---|---|
| M01 | `fn_set_updated_at`, `fn_guard_status_transition` | 2 |
| M02 | `users`, `email_otps`, `refresh_sessions` (with the grace-window columns) | 3 |
| M03 | `organizations`, `organization_members` | 4 |
| M04 | `notifications` | 5 |
| M05 | `events`, `ticket_types`, capacity triggers, deletion guard triggers | 6 |
| M06 | `orders`, `order_items`, `order_attendees`, attendee trigger | 7 |
| M07 | `payments`, `tickets` | 8 |
| M08 | `scanner_assignments` | 9 |
| M09 | `order_refunds` | 12 |
| M10 | `support_conversations`, `support_messages` | 14 |
| M11 | roles/grants (environment-specific, kept out of migrations if the host forbids `CREATE ROLE`) | 2 |

**Seed (build step 15):** Super Admin via script (`is_super_admin = true`, `status = 'ACTIVE'`, password from environment, never hard-coded). Demo data via a separate script that uses the real services, not raw inserts.

**Scheduled jobs:** (1) reconciliation every minute (flow H), including the closing of orders that have no payment row. (2) Daily cleanup: `DELETE FROM refresh_sessions WHERE expires_at < now()`; `DELETE FROM email_otps WHERE expires_at < now() - interval '1 day'`. (3) Optional: delete read notifications older than 180 days. Orders, payments, tickets, conversations are never purged.

**Scale check:** worst case per event is 5,000 tickets; cancellation touches at most that many rows, a notification fan-out is one `INSERT … SELECT unnest(...)`. The v1.0 author reported a load check with 400,000 notifications (0.12 ms for the unread count, 0.14 ms for the first list page); this has not been repeated for v1.1.

---

## 14. Approvals and document status

### 14.1 Approved

The owner approved every decision of this document (section 1.3) and of `02-architecture.md` section 20 (architecture D1 to D12). The architecture decision D8 was changed during the review: a scanner who is assigned again gets a new row and the revoked row stays as history, which is how `scanner_assignments` already worked.

### 14.2 Edits to 01 and 02 (done)

| Document | What changed |
|---|---|
| `01-requirements.md` v1.1 | FR-ORDER-09 (INITIATED past expiry), FR-PAY-07, FR-PAY-10, FR-PAY-11 (on-time rule), new FR-PAY-17 and FR-PAY-18, new FR-EVENT-10 and FR-EVENT-11, FR-EVENT-04 (price above zero), FR-CHECK-03 (re-assignment), acceptance criterion 13, assumption about timestamps |
| `02-architecture.md` v1.7 | Order state machine without FAILED, one total lock order and race matrix (8.9), payment decision table (8.3), check-in statement with window and event (8.4), edit and deletion rules (8.7), ownership of order attendees and refunds, scanner re-assignment, refresh grace window, section 20 with the JazzCash verification items V1 to V8 |

### 14.3 What happens next

1. Run `03-database.sql` on an empty scratch database (section 15) and fix anything it reports.
2. Write the migrations M01 to M10 from `03-database.sql`, one hand-written TypeORM migration per group (section 13), in build order.
3. Write the entities to match the schema, with relations only toward the modules a module depends on (02 §4 rule 8).
4. Write the ☐ tests of section 12 together with the module they belong to.
5. Verify the JazzCash items V1 to V8 (02 §20.2) before the JazzCash adapter is finished.

---

## 15. Validation record

**v1.0 (author's record, not repeated by the reviser).** PostgreSQL 16.15, a scratch database, the v1.0 `03-database.sql` applied with `ON_ERROR_STOP` and re-applied from scratch after each fix. Reported result: 17 tables, 56 indexes, 51 `CHECK`s, 27 foreign keys, 21 triggers.

**v1.1 (this version).** Revised without a PostgreSQL server available. The SQL was checked only by reading it (balanced parentheses and `$$` blocks, constraint and trigger names, order of statements). It has **not** been executed. Before you rely on it:

```
createdb eventora_scratch
psql -v ON_ERROR_STOP=1 -d eventora_scratch -f 03-database.sql
```

Expected object changes against v1.0: two more triggers (`trg_events_delete_guard`, `trg_ticket_types_delete_guard`, so 23 in total), one more `CHECK` and one more `UNIQUE` on `refresh_sessions`, no `FAILED` order state, one more review reason and one more allowed payment transition. Then run the ☐ tests of section 12 and the invariant queries of 7.3 after the concurrency tests.
