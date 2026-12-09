# Eventora — Review of `04-api.md` v1.0

**Result:** `04-api.md` v1.1 (final baseline) replaces v1.0.  
**Checked against:** `01-requirements.md` v1.1, `02-architecture.md` v1.7, `03-database.md` v1.1 and `03-database.sql` v1.1 (all taken from `files.zip`).  
**Method:** all four documents and the API were read completely; every API route, DTO, rule and error code was traced to the sentence that authorises it; the v1.1 SQL was executed on PostgreSQL 16.15 to prove the database claims the API relies on.  
**Findings:** 11 REQUIRED, 24 RECOMMENDED, 13 CLARIFICATION = 48. Two items need the owner (section 1).

Classes: **REQUIRED** = breaks behaviour or contradicts an upstream document; **RECOMMENDED** = security, robustness or contract gap that would cause bugs later; **CLARIFICATION** = the text was ambiguous and the implementer would have had to guess.

---

## 1. Open conflicts that need your decision

| ID | Conflict | What v1.1 does | Your options |
|---|---|---|---|
| **C-1** | Registering an email whose account is still `PENDING_VERIFICATION`. `02 §12`: "Registration of an existing email is rejected". `03-database.md` D9 / F-06 (approved): overwrite name and password, send a new OTP. v1.0 attributed the overwrite to "architecture F1", which does not say it. | Follows the architecture: `409 EMAIL_TAKEN` for every existing email; a user who lost the code uses `POST /auth/email/resend`. Reason: overwrite lets a third party replace a pending registrant's password while the victim's OTP is still valid, and the victim then verifies an account whose password the attacker chose. | (a) keep the architecture rule (recommended), or (b) keep D9, and then also change `02 §12` and accept the risk. If you choose (b), 5.1 changes and `EMAIL_TAKEN` applies only to `ACTIVE`/`SUSPENDED` accounts. |
| **C-2** | Order of the checkout checks. `02 F4.2`: eligibility → payment block → reuse. `03 flow E`: block → reuse → eligibility. | Follows `02` (authoritative). Only changes which error appears first for an unusual user state (for example a reusable order while stock is now 0). | Harmless; update flow E's comment if you want the documents identical. |

---

## 2. REQUIRED defects (11)

| ID | v1.0 location | Problem and evidence | Fix in v1.1 |
|---|---|---|---|
| R-01 | §4 index | The index is declared "the API contract" but omits all five review endpoints of §11 (list, recheck, issue, start-refund, mark-refunded). `02 §16` tests 14, 15, 27 and `01` FR-PAY-12..16 need them. | Index rebuilt: 62 routes plus the provider ingress, each with a section. |
| R-02 | §11.1 | The needs-review list returns only `REVIEW_REQUIRED`. `START_REFUND` moves the order to `REFUND_PENDING`, and `MARK_REFUNDED` requires `REFUND_PENDING`, so the organizer could never find the order again. `02 F13.4` and `03 §9.2` use `IN ('REVIEW_REQUIRED','REFUND_PENDING')`. | 11.2: default lists both, optional `status` narrows; path renamed `needs-review`. |
| R-03 | §16.5 | Messages are polled with `?page=1&limit=100`, chronological. After 100 messages the poll returns the first 100 forever; new messages are invisible. `03 §5.13` prescribes a keyset cursor. | 16.5: newest-N, `after=<id>` for polling, `before=<id>` for history, `hasMore`. |
| R-04 | §20, §23 item 9 | States that numeric thresholds "are not specified in documents 01–03". `02 §12` specifies them (auth/OTP 10/min per IP, checkout 10/min, scan 60/min, chat POST 20/min, polling 60/min). | §20 is now the table from `02 §12`; open item removed. |
| R-05 | §8.4 | PATCH body has no `capacity` and no `category`, yet `02 §8.7` and FR-EVENT-10 allow capacity changes and a DRAFT event is "edited freely". The status rule ("PUBLISHED may edit date, time and venue") has no error behaviour. | 8.4: per-status table of editable fields; `FIELD_NOT_EDITABLE`, `CAPACITY_EXCEEDED`, notification rule. |
| R-06 | §19 | (a) Conditions the document itself uses have no code: suspended organization, sales window closed, duplicate ticket-type name, quantity below sold, already assigned, unknown email, unknown assignment/ticket type, order not payable, publish preconditions. (b) `403 NOT_ASSIGNED` contradicts `02 §6`/F6 (scan outcomes are 200 result codes). (c) `AMOUNT_MISMATCH` is an order review reason produced in the callback path, never a response to a client. (d) `REFUND_NOT_ALLOWED` duplicates `PAYMENT_NOT_SUCCESSFUL`. (e) no `UNAUTHORIZED` / `FORBIDDEN`. | §19 rewritten: complete, no duplicates, all eight codes of `02 §13` present. |
| R-07 | §19.6 | Maps "attendee completeness" to `400`. `03 §8.0`: a violation of `ck_order_attendees_complete` means the service is buggy and is `500`; the DTO must reject a wrong attendee count first. | Both rules stated: DTO mismatch `400`, trigger `500` + log. |
| R-08 | §3.5 | The order summary returned to the customer contains `reviewReason`. `02 §7.2`: the reason is "shown to the organizer"; the customer only sees "under review". `AMOUNT_MISMATCH` (FR-PAY-18, a logged security event) would be shown to the person whose payload triggered it. | Customer variant has no `reviewReason`; organization variant does (3.5). |
| R-09 | §5.1 | Pending-email behaviour attributed to "architecture F1" (not there) and in conflict with `02 §12` (see C-1). The response returns a `userId` and a message "If the account can be registered…", but an existing active email returns a conflict, so the message is false; no error code (`EMAIL_TAKEN`) was defined. | 5.1: `409 EMAIL_TAKEN`; response without `userId`; honest message. |
| R-10 | §5.2, §19.1 | Four OTP failure codes (`INVALID_OTP`, `OTP_EXPIRED`, `OTP_ALREADY_USED`, `OTP_ATTEMPTS_EXCEEDED`). The specified verify statement (`03 flow A.2`) returns zero rows for expired, used and exhausted alike, so the codes cannot be produced consistently; and they reveal which emails have an OTP outstanding. | One `INVALID_OTP` for every failure (A2). |
| R-11 | §15.3 | Requires an idempotent mark-read and `404` for a foreign id, but `03 flow L` used `… AND read_at IS NULL`, which returns zero rows for the caller's **own already-read** notification (verified on PostgreSQL 16), i.e. a wrong `404`. | Database document fixed (v1.1.1): `SET read_at = COALESCE(read_at, now()) WHERE id AND user_id`; API 15.3 states it. Verified: own already-read → 1 row, foreign → 0 rows. |

---

## 3. RECOMMENDED fixes (24)

| ID | v1.0 location | Problem | Fix |
|---|---|---|---|
| P-01 | §3.4, §7.2 | Public event detail returns ticket types with `quantity` and `sold`: an organization's sales figures visible to everyone. | Public ticket-type variant has `available` only (3.4). |
| P-02 | §10.6, §10.7 | Restates the `02 §8.3` decision table and the reconciliation job, incompletely (no O6a completion of a review order, no idempotent no-op row, no `PENDING_TIMEOUT` rule). Violates the document's own rule 4 ("must not duplicate business rules"): two tables will drift. | Replaced by a pointer and a client-observable status table (10.6, 10.7). |
| P-03 | §2.9, §23 item 11 | Leaves cookie name/path to deployment; `02 §12` fixes `Path=/api/v1/auth`. | 2.9 fixes attributes and the name `eventora_refresh`. |
| P-04 | §4, §13.4 | `DELETE …/scanners/:id` does not delete (row kept as history) while every other `DELETE` really deletes; generic client code will misread it. | `POST …/revoke` (A5). |
| P-05 | §4, §17.2 | `GET /admin/organizations/:id` has no source: `02 F10`/§15 define only the list. Unrequested endpoint. | Removed (A6). |
| P-06 | §3, §10.1, §16 | DTOs missing or inconsistent: no message DTO, conversation DTO, organization order DTO, scanner event item; public organization has no `id` (needed to start chat); event list lacks organization slug and `fromPricePaisa` (`03 §9.1` returns them); the checkout response (§10.1) is a different shape from §3.5. | Section 3 and 16.0 define every shape per audience. |
| P-07 | whole doc | A malformed UUID in a path or body reaches PostgreSQL and fails with SQLSTATE `22P02`, a `500`. | 2.12: every UUID validated, `400`. |
| P-08 | §4 | `GET /organizations/me` vs `/:organizationId`, `read-all` vs `/:id`, `needs-review` vs `/orders/:orderId/…`: wrong declaration order makes the static route unreachable or a `400`. | 2.12 route-order rule. |
| P-09 | §22.1 | "On 401 run refresh" would also fire for `INVALID_CREDENTIALS` on login and loop. | 22.1: never refresh for an `/auth/*` 401. |
| P-10 | §6.5, §13.3 | Unknown or inactive email: no response defined; also an email-registered oracle for anyone who creates an organization. | `404 USER_NOT_FOUND`, throttle note (6.5). Accepted: the feature requires it. |
| P-11 | §10.4 | Response to a failed provider start undefined (the architecture closes the order `EXPIRED`); only three conflict codes, none for an order that is `PAID`/`REVIEW_REQUIRED`. | `503 PAYMENT_PROVIDER_UNAVAILABLE` with `orderStatus`; `ORDER_NOT_PAYABLE`. |
| P-12 | §5.3, §5.7 | A cooldown answer that differs from the success answer reveals that the account exists. | Always the same `200` (5.3, 5.7). |
| P-13 | §10.1 | A reused order keeps its old quantity and attendee names; the client would display the submitted form instead. | 10.1 states it; the frontend must show the returned order. |
| P-14 | §13.5 | Malformed QR: `400` or result? `02 §11` checks UUID format before the DB. Unbounded `qrValue`. | Malformed → result `INVALID`; length > 512 → `400`. |
| P-15 | §10.5 | `NormalizedProviderResult.amountPaisa` and `currency` are mandatory, but `NOT_FOUND`/`UNKNOWN` have none (02 §10). | Optional fields. |
| P-16 | §16.1 | The organization id is taken from the client even when an order is given (`03 §5.13`: derive it on the server); a start on an existing unresolved conversation "returns/continues" without saying what happens to the message (it could be dropped). | Organization derived from the order; the message is appended; `reused`. |
| P-17 | §14.2 | `attendanceRate` undefined when there are no valid tickets; the name `nonVoidedTickets` hides the definition; no per-type sales although `ticket_types.sold` exists. | `validTickets`, rate `0` on zero, `byTicketType`. |
| P-18 | §2.6 | Default "newest first" for every list, not aligned with the indexes (`03`: `ix_events_org_start`, `ix_tickets_purchaser`, …) and ambiguous for events and buyers. | Order table per list (2.6). |
| P-19 | §5.1, §5.8, §23 item 10 | Password policy undefined, and bcrypt silently truncates beyond 72 bytes. | 8–72 bytes, no other rule (A1). |
| P-20 | §22.2 | Order polling interval left open. | 5 s, slower for in-review orders. |
| P-21 | §15.1 | `EVENT_CANCELLED` notifications carry `refType EVENT`, but a cancelled event is `404` on the public endpoint: dead link. | `GET /tickets?eventId=` filter and a frontend rule. |
| P-22 | §8.7 | A cancellation `reason` is shown, then declared "not persisted … recommended: empty body". | Empty body only; `reason` rejected. |
| P-23 | §3.7, §12 | The QR is returned for every ticket status, including voided; the ticket card has no event time or venue. | `qrValue` only when `ISSUED`; event time, venue, status added. |
| P-24 | §10.3 | A `GET` that may call the provider: no timeout or failure rule. | Short timeout; failure ignored; throttled by the atomic lease. |

---

## 4. Clarifications (13)

| ID | v1.0 location | Ambiguity | Decision |
|---|---|---|---|
| Q-01 | §7.1 | Inclusive or exclusive date bounds; when ended events are hidden. | `startTime >= fromDate`, `< toDate`; hidden only when no date filter (D10). |
| Q-02 | §7.2 | "`404` or the agreed `EVENT_NOT_AVAILABLE` policy". | `404 EVENT_NOT_FOUND` for anything not `PUBLISHED`. |
| Q-03 | §2.5 | `422` "if the policy distinguishes". | `422` not used; `400` only. |
| Q-04 | §8.2 | Suspended organization creating or deleting a draft. | Blocked (they are edits) — A7. |
| Q-05 | §8.6 | Which code for a failed publish rule. | `PUBLISH_PRECONDITION_FAILED` + `details.reasons`. |
| Q-06 | §9.3 | "`TICKET_TYPE_IN_USE` or `INVALID_TRANSITION`". | Service pre-checks in order (cancelled, in use, last type); trigger only as net. |
| Q-07 | §6.5 | "Success `201` or `200`". | `201` new membership, `200` existing. |
| Q-08 | §13.3 | "Rejected or returned idempotently". | `409 ALREADY_ASSIGNED` (the database mapping in `03 §8.0`). |
| Q-09 | §16.6 | Admin message in a `RESOLVED` conversation. | Allowed, status unchanged (A9). |
| Q-10 | §16.4 | "Safe order/payment context" for both sides. | Customer: order status only; admin: full context (FR-SUPPORT-08). |
| Q-11 | §11 | Review actions for a suspended organization. | Allowed (A8): they finish already-paid sales. |
| Q-12 | §5.6 | Logout without a cookie. | `200`, idempotent. |
| Q-13 | §6.6 | Ended events on the public organization page. | Same default window as discovery. |

---

## 5. Upstream files changed during this review

| File | Change |
|---|---|
| `03-database.md` | v1.1 → **1.1.1**: flow L mark-one statement fixed (R-11); validation record updated with the v1.1 behaviours I executed. |
| `03-database.sql` | Header only (version and "executed without errors on PostgreSQL 16.15"). No DDL change: the v1.1 schema applied cleanly and all tested behaviours were correct. |
| `01-requirements.md`, `02-architecture.md` | **Unchanged.** No defect found in them that blocks the API. |

What I executed on PostgreSQL 16.15 for v1.1: full schema apply (17 tables); order `FAILED` rejected; payment `FAILED → SUCCESSFUL` with order `EXPIRED → REVIEW_REQUIRED`; `AMOUNT_MISMATCH` accepted and `NO_PAYMENT_TIMESTAMP` rejected; refund start/complete statements; refresh rotation, grace window and reuse deletion; delete guards; the reconciliation lease query; closing of orders without a payment; the corrected notification statement.

---

## 6. Risks the API cannot remove

| ID | Risk | Note |
|---|---|---|
| R-1 | The 10/min per-IP limit on `/auth/*` is fixed by `02 §12`, but many students share one campus NAT address; a classroom demo could hit `429`. | Configure the proxy for the real client IP; consider adding the email to the limiter key. Needs an architecture decision. |
| R-2 | Account pre-hijacking: someone registers a victim's email with a password they know; if the victim later verifies that OTP, the account is theirs. Rejecting re-registration (C-1) removes the overwrite variant but not this one. | Low value target in this product; a real fix (password set at verification) is a requirements change. |
| R-3 | Add-admin and assign-scanner answer whether an email is registered. | Required by FR-ORG-04 and FR-CHECK-01; rate limited. |
| R-4 | If the response of `POST /orders/:id/pay` is lost, the payment stays `INITIATED` and cannot be re-opened (02 D4); the customer waits for the 15-minute expiry. | Accepted by the architecture. |
| R-5 | `GET /orders/:id` can call the provider. | At most once per 15 s per payment, short timeout. |
| R-6 | If JazzCash has no status inquiry (V4), payments whose result never reaches Eventora cannot be resolved automatically. | `02 §20.2` already says the architecture must then be revisited. |
