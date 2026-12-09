# Eventora — Software Requirements Specification (MVP)

**Document:** `01-requirements.md`  
**Version:** 1.1  
**Status:** Aligned with Architecture Baseline v1.7 and Database Design v1.1  
**Project:** Eventora — Secure Event Ticketing & QR-Based Verification System  
**Stack:** React + NestJS + PostgreSQL + TypeORM  
**Payment:** JazzCash Sandbox (with MockProvider for development and tests)

---

## 1. Purpose

This document defines the functional and non-functional requirements for the Eventora Minimum Viable Product (MVP). It describes what the system must do, who will use it, the business rules it must enforce, and the conditions used to verify that a feature is complete.

This document must be read together with `02-architecture.md`. The architecture document is the source of truth for technical structure, module boundaries, state transitions, transactions, and implementation-level integrity rules. If a technical detail is not defined in either document, it must not be invented during implementation; clarify and document the decision first.

## 2. Product overview

Eventora is a web-based event management and ticketing platform. Organizations, such as university societies, can create and manage events, define ticket types, and sell tickets. Customers can discover events, purchase tickets through the configured payment provider, and receive digital tickets containing signed QR credentials.

At an event entrance, assigned scanners use a mobile browser to verify tickets online. The system rejects invalid and duplicate check-ins and records attendance. Organization administrators can view event buyers, sales and attendance information, manage scanners, and communicate with customers through support conversations.

The MVP uses a modular monolith: one React frontend and one NestJS backend connected to PostgreSQL.

## 3. Goals

- Allow organizations to manage events and sell tickets online.
- Allow customers to discover events and purchase one or more tickets.
- Generate a separate signed QR credential for every issued ticket.
- Verify tickets online and prevent duplicate check-ins.
- Give organization administrators visibility into buyers, sales and attendance.
- Provide basic in-app notifications and customer-to-organization support.
- Handle payment callbacks, delayed payment results and inventory safely.
- Provide a minimal Super Admin capability to suspend and reactivate organizations.

## 4. Scope

### 4.1 Included in Phase 1 (MVP)

- Registration, email OTP verification, login, refresh, logout and password recovery.
- Organization creation and organization-admin membership management.
- Public organization pages and event discovery.
- Event creation, editing, publishing and cancellation.
- Ticket type and event-capacity management.
- Checkout and payment through MockProvider and JazzCash Sandbox.
- Payment status verification, expiry reconciliation and review-required resolution.
- Digital ticket issuance and signed QR generation.
- Scanner assignment and online QR check-in.
- Buyers list, sales statistics and attendance statistics.
- In-app notification centre.
- Customer-to-organization support chat with conversation statuses.
- Minimal Super Admin organization list, suspension and reactivation.

### 4.2 Excluded from Phase 1

The MVP must not add the following unless the product scope is explicitly revised:

- Automated refunds or payment reversal integration.
- Refund tracking for orders other than `REVIEW_REQUIRED` orders.
- Live/production payment processing.
- Offline QR scanning.
- CNIC collection.
- Customer ticket cancellation or ticket transfer.
- Platform commissions, coupons or waitlists.
- SMS or WhatsApp notifications.
- Native mobile applications.
- Automated fraud-detection features.
- Temporary ticket inventory reservations.
- File upload storage; event images use HTTPS image URLs.
- Microservices.
- Audit-log subsystem.
- Scanner invitation emails.
- Email copies of in-app notifications.
- Push notifications or real-time notification delivery.
- Real-time chat, chat attachments or typing indicators.
- Full CSRF-token implementation.
- Single-ticket cancellation.

### 4.3 Email scope

Only the following emails are sent in Phase 1:
- Registration email verification OTP.
- Password-recovery OTP.

Other notification emails are Phase 2.

## 5. User roles and actors

One person has one account. Capabilities are contextual; users do not select a role during login.

| Actor / role | Description |
|---|---|
| Customer | Every registered account has customer capabilities. A customer can browse events, purchase tickets, view their own orders/tickets, receive notifications and contact organizations. |
| Organization Admin (`ORG_ADMIN`) | A user becomes an admin by creating an organization or being added by an existing admin. Permissions are limited to that organization. |
| Scanner (`SCANNER`) | An existing registered user assigned by an organization admin to one or more specific events. Can scan tickets only for active assignments. |
| Super Admin (`SUPER_ADMIN`) | Platform-level administrator created through a seed script. Can list, suspend and reactivate organizations in Phase 1. |

A person may have customer capabilities while also being an organization admin or scanner in another context. Role and resource checks must be enforced by the backend.

## 6. Functional requirements

### 6.1 Account registration and authentication

**FR-AUTH-01 — Registration**  
The system shall allow a visitor to register using name, email, password and an optional roll number.

**FR-AUTH-02 — Pending verification**  
A newly registered account shall be created in `PENDING_VERIFICATION` status.

**FR-AUTH-03 — Email OTP**  
The system shall send a six-digit OTP to the registered email address for account verification.

**FR-AUTH-04 — OTP validation**  
The system shall validate the submitted OTP and activate the account only after successful verification.

**FR-AUTH-05 — Login restriction**  
The system shall reject login attempts for accounts that have not completed email verification.

**FR-AUTH-06 — OTP controls**  
OTP codes shall be stored hashed, expire after 10 minutes, be single-use, allow at most five incorrect attempts, and enforce a 60-second resend cooldown. A newly issued OTP for the same purpose shall invalidate the previous OTP.

**FR-AUTH-07 — Login session**  
On successful login, the system shall issue a 15-minute access token and set a seven-day refresh token in an HttpOnly cookie.

**FR-AUTH-08 — Multiple sessions**  
The system shall support multiple login sessions for the same account. Refresh tokens shall be stored hashed per session and rotated on refresh.

**FR-AUTH-09 — Logout**  
Logout shall revoke only the current session.

**FR-AUTH-10 — Password recovery**  
The system shall allow a user to request a password-recovery OTP and reset the password using the valid OTP and a new password.

**FR-AUTH-11 — Privacy of recovery response**  
The password-recovery request shall return the same outward response whether or not the supplied email exists.

**FR-AUTH-12 — Session revocation after password reset**  
After a successful password reset, all refresh sessions belonging to that user shall be revoked.

**FR-AUTH-13 — Rate limiting**  
Registration, login, OTP and password-recovery endpoints shall be rate limited.

### 6.2 Organization management

**FR-ORG-01 — Create organization**  
Any authenticated user shall be able to create an organization by providing its name and slug.

**FR-ORG-02 — Creator membership**  
The organization creator shall automatically receive `ORG_ADMIN` membership for that organization.

**FR-ORG-03 — Unique slug**  
Organization slugs shall be unique.

**FR-ORG-04 — Add organization admin**  
An existing organization admin shall be able to add another already-registered user as an admin by email.

**FR-ORG-05 — Organization isolation**  
An organization admin shall only manage and view resources belonging to organizations where they have the required membership.

**FR-ORG-06 — Public organization page**  
The system shall provide a public organization page at `/o/:slug`, showing the organization's name, description and published events.

### 6.3 Event management

**FR-EVENT-01 — Create draft event**  
An organization admin shall be able to create an event in `DRAFT` status.

**FR-EVENT-02 — Event information**  
An event shall support title, category, description, venue, start time, end time, capacity and an optional HTTPS cover-image URL.

**FR-EVENT-03 — Event categories**  
The supported categories shall be Technology, Seminar, Sports, Concert and Competition.

**FR-EVENT-04 — Ticket types**  
An organization admin shall be able to create ticket types with a name, price, quantity and optional sales-start and sales-end times. A ticket price shall be greater than zero; free tickets are not part of the MVP.

**FR-EVENT-05 — Publish validation**  
An event may be published only when:
- Its organization is active.
- At least one ticket type exists.
- The event start time is in the future.
- The sum of ticket-type quantities does not exceed event capacity.

**FR-EVENT-06 — Event capacity**  
The maximum event capacity shall be 5,000. Ticket-type quantities shall not exceed event capacity, and a ticket-type quantity shall never be reduced below the number already sold.

**FR-EVENT-07 — Edit published event**  
An organization admin may edit the date, time and venue of a published event. Price changes shall apply only to future orders and shall not change existing order price snapshots.

**FR-EVENT-08 — Event cancellation**  
An organization admin shall be able to cancel a published event without Super Admin approval, including when the organization is suspended.

**FR-EVENT-09 — Cancellation effects**  
When an event is cancelled, sales shall stop and all tickets still in `ISSUED` status shall become `VOIDED`. Already checked-in tickets shall not be reverted. Customers retain access to their historical orders and tickets.

**FR-EVENT-10 — Ticket type and capacity changes**  
While an event is `DRAFT` or `PUBLISHED`, an organization admin may edit the name, price and sales window of a ticket type and may add ticket types. A quantity may be raised (the sum of quantities shall stay within the event capacity) or lowered (never below the number already sold). Event capacity may be raised, and lowered only down to the sum of the ticket-type quantities.

**FR-EVENT-11 — Deletion**  
A ticket type that has no sold tickets and is not referenced by any order may be deleted while its event is not `CANCELLED`, except the last ticket type of a `PUBLISHED` event. A `DRAFT` event may be deleted after its ticket types. A `PUBLISHED` or `CANCELLED` event shall never be deleted. Orders, payments, tickets, notifications and other business records shall never be deleted.

### 6.4 Public event discovery

**FR-DISC-01 — Published events only**  
The public event listing shall show only events in `PUBLISHED` status.

**FR-DISC-02 — Search**  
Visitors shall be able to search published events by title.

**FR-DISC-03 — Filters**  
Visitors shall be able to filter events by category and date range.

**FR-DISC-04 — Sorting**  
Events shall be sorted by start date, soonest first.

**FR-DISC-05 — Pagination**  
The event listing shall support pagination.

### 6.5 Checkout and orders

**FR-ORDER-01 — Authentication required**  
A customer must be logged in to purchase tickets.

**FR-ORDER-02 — Checkout selection**  
A customer shall select one event, one ticket type, a quantity from 1 to 10, and provide an attendee name for every ticket.

**FR-ORDER-03 — One ticket type per order**  
An order shall contain tickets for one ticket type only.

**FR-ORDER-04 — Checkout eligibility**  
The backend shall verify that the event is published, the organization is active, the ticket sales window is open and sufficient inventory is available.

**FR-ORDER-05 — Server-side price calculation**  
The backend shall calculate all prices and totals using database values. Client-supplied prices or totals shall never be trusted.

**FR-ORDER-06 — Price snapshot**  
The order shall preserve the unit price at the time of purchase. Later ticket-price changes shall not affect existing orders.

**FR-ORDER-07 — Order expiry**  
A newly created order shall have a 15-minute payment window. Expired orders shall remain in the database and shall not be physically deleted.

**FR-ORDER-08 — Reuse of pending checkout**  
If the same customer already has an unexpired `PENDING_PAYMENT` order for the same event and ticket type, checkout shall return that existing order instead of creating another.

**FR-ORDER-09 — Prevent duplicate unresolved payment attempts**  
If the customer has an earlier order for the same event with an unresolved payment, a new checkout for that event shall be rejected with `PAYMENT_STILL_PENDING`. A payment is unresolved when its status is `PENDING`, or when it is still `INITIATED` and its order is past the expiry time. This restriction remains in force even if the order has moved to `REVIEW_REQUIRED` after the 60-minute reconciliation period. The restriction is removed only after a final verified provider status is received.

**FR-ORDER-10 — No temporary reservations**  
The system shall not reserve inventory temporarily during checkout. Inventory shall be incremented atomically only after verified payment success.

### 6.6 Payments and payment reconciliation

**FR-PAY-01 — Provider abstraction**  
The backend shall use a `PaymentProvider` interface with a MockProvider and a JazzCashProvider adapter.

**FR-PAY-02 — Mock provider**  
MockProvider shall be available by default for development and automated tests. It shall support success, failure, pending and late-payment simulation through the same backend confirmation path.

**FR-PAY-03 — JazzCash Sandbox**  
The system shall support JazzCash Sandbox through a separate provider adapter. Its request fields, hash verification, callback/return mechanism and status inquiry behavior must follow verified official JazzCash documentation and sandbox testing.

**FR-PAY-04 — Payment verification**  
Before accepting payment success, the backend shall validate the provider response/signature, order reference, amount and currency. Where the provider supports status inquiry, the backend shall also verify the provider's current status.

**FR-PAY-05 — Browser return is not proof**  
A browser redirect or frontend success page shall never be treated as proof of payment.

**FR-PAY-06 — Payment idempotency**  
Duplicate callbacks or repeated status responses shall not create duplicate tickets or repeat payment side effects.

**FR-PAY-07 — On-time payment**  
A verified success whose payment time is on or before the order expiry time shall complete the order and issue tickets, subject to the event being `PUBLISHED` and the atomic inventory check. The payment time is the provider's trusted payment timestamp when the provider supplies one; otherwise it is the time at which Eventora verified the result. A success that is learned after the expiry time, including one discovered while the order is `REVIEW_REQUIRED`, completes the order in the same way when its trusted provider timestamp is on or before the expiry time.

**FR-PAY-08 — Provider pending status**  
A provider-reported `PENDING` result shall be stored as `PENDING`. It shall not be treated as failed or expired merely because the local 15-minute checkout window elapsed.

**FR-PAY-09 — Expiry reconciliation**  
A scheduled job shall check orders past their expiry and ask the provider for status outside a database transaction. If the provider definitively reports `FAILED`, `EXPIRED` or no payment found as defined by its documentation, the order/payment shall be moved to the applicable final state.

**FR-PAY-10 — Continued pending reconciliation**  
If the provider continues to report `PENDING`, the system shall continue reconciliation. After 60 minutes beyond the order expiry, the order shall move to `REVIEW_REQUIRED`, while the payment remains `INITIATED` or `PENDING` and the duplicate-checkout restriction remains active. The reconciliation job shall ask every minute during the first 60 minutes after expiry and every 5 minutes after that, until the provider returns a final status.

**FR-PAY-11 — Late or un-timestamped success**  
A verified success that is not on time shall move the order to `REVIEW_REQUIRED` with reason `LATE_PAYMENT`: a success whose trusted provider timestamp is after the expiry time, or a success without a trusted provider timestamp that Eventora verifies after the expiry time. A verified success for a payment already recorded as `FAILED` or `EXPIRED`, or for an order already `EXPIRED`, also moves the order to `REVIEW_REQUIRED`. Tickets shall not be issued automatically in these cases.

**FR-PAY-12 — Review-required handling**  
An organization admin shall be able to re-check a review-required payment with the provider. The admin shall not be able to manually mark a payment successful or change the amount.

**FR-PAY-13 — Issue tickets after review**  
Tickets may be issued from a review-required order only if the payment is verified `SUCCESSFUL`, the event is `PUBLISHED`, and the atomic inventory check succeeds.

**FR-PAY-14 — Out-of-stock review**  
If verified payment is successful but inventory is no longer available, ticket issuance shall fail without creating tickets. The organization admin may start a manual refund.

**FR-PAY-15 — Refund eligibility**  
A refund may be started only for a verified successful payment. A pending payment cannot be refunded. A definitively failed or expired payment does not require a refund.

**FR-PAY-16 — Manual refund tracking**  
For review-required orders only, the system shall support `REFUND_PENDING` and `REFUNDED` tracking. Marking a refund as completed shall require a refund reference and record the resolving admin and resolution time. The actual refund is performed manually outside Eventora.

**FR-PAY-17 — One payment per order**  
An order shall have exactly one payment, which is never re-initiated, and the merchant reference of a payment shall never be changed. A failed payment, or a failure to start the payment with the provider, shall close the order as `EXPIRED` so the customer can check out again.

**FR-PAY-18 — Amount mismatch**  
A result with a valid signature but a different amount, currency or order reference shall not mark the payment successful. The order shall move to `REVIEW_REQUIRED` with reason `AMOUNT_MISMATCH` and the event shall be logged as a security event.

### 6.7 Digital tickets and QR credentials

**FR-TICKET-01 — Ticket issuance**  
The system shall create one ticket per purchased unit only after verified payment success and successful inventory update.

**FR-TICKET-02 — Unique ticket identity**  
Each ticket shall have a unique ticket ID and attendee name.

**FR-TICKET-03 — Signed QR**  
Each ticket shall have a QR credential consisting of the ticket ID and an HMAC-SHA256 signature encoded as base64url.

**FR-TICKET-04 — No personal data in QR**  
The QR credential shall not contain attendee or purchaser personal information.

**FR-TICKET-05 — Secret protection**  
The QR signing secret shall exist only in the backend environment.

**FR-TICKET-06 — Customer tickets**  
Customers shall be able to view their own tickets and QR images.

**FR-TICKET-07 — Event cancellation**  
Tickets in `ISSUED` status shall become `VOIDED` when their event is cancelled.

### 6.8 Scanner assignment and check-in

**FR-CHECK-01 — Assign scanner**  
An organization admin shall be able to assign an existing registered user by email to a specific event.

**FR-CHECK-02 — Multiple assignments**  
A scanner may be assigned to multiple events, and an event may have multiple scanners.

**FR-CHECK-03 — Revoke assignment**  
An organization admin shall be able to revoke a scanner assignment. A revoked scanner shall not be able to perform future scans for that event. Assigning the same user to the event again shall create a new assignment, and the revoked assignment shall remain as history.

**FR-CHECK-04 — Online-only scanning**  
The scanner shall require an active internet connection. Offline verification is not part of the MVP.

**FR-CHECK-05 — Assignment authorization**  
A scanner shall be able to scan only events for which they have an active assignment.

**FR-CHECK-06 — QR validation**  
The backend shall verify the QR signature before looking up the ticket.

**FR-CHECK-07 — Event and time eligibility**  
A ticket may be checked in only when its event is published and the current time is between two hours before the event start and the event end.

**FR-CHECK-08 — Single check-in**  
A ticket may be checked in only once. The check-in update shall be atomic so simultaneous scans cannot both succeed.

**FR-CHECK-09 — Scan result**  
The scanner interface shall show a clear result such as `VALID`, `ALREADY_USED`, `INVALID`, `WRONG_EVENT`, `NOT_ELIGIBLE` or `NOT_ASSIGNED`.

**FR-CHECK-10 — Valid scan details**  
A successful scan shall return attendee name, ticket type and purchaser roll number when available.

**FR-CHECK-11 — Duplicate scan details**  
An already-used result shall return the check-in time and scanner name.

**FR-CHECK-12 — Identity check**  
The QR proves ticket authenticity, not the identity of its holder. Staff shall compare the attendee with the student card at the gate.

### 6.9 Buyers and reports

**FR-REPORT-01 — Buyers list**  
An organization admin shall be able to view a read-only buyers list for each event.

**FR-REPORT-02 — Buyers list fields**  
The list shall show attendee name, ticket type, purchaser name and check-in status.

**FR-REPORT-03 — Sales statistics**  
The organization dashboard shall show sales statistics.

**FR-REPORT-04 — Attendance statistics**  
The organization dashboard shall show attendance statistics.

**FR-REPORT-05 — Organization isolation**  
An organization admin shall see statistics and buyer information only for their own organization.

### 6.10 In-app notifications

**FR-NOT-01 — Notification centre**  
Every authenticated user shall have a notification bell with an unread count and a paginated notification list.

**FR-NOT-02 — Read status**  
A user shall be able to mark one notification as read or mark all their notifications as read.

**FR-NOT-03 — Notification privacy**  
A user shall only be able to read and update their own notifications.

**FR-NOT-04 — Notification polling**  
The frontend shall poll the unread count every 30 seconds.

**FR-NOT-05 — Ticket purchase notification**  
A successful ticket purchase shall notify the purchaser and the organization's admins.

**FR-NOT-06 — Payment failure notification**  
A failed or expired payment shall notify the customer.

**FR-NOT-07 — Event update notification**  
A date, time or venue change shall notify purchasers with `ISSUED` or `CHECKED_IN` tickets and the organization's admins other than the admin who made the edit.

**FR-NOT-08 — Event cancellation notification**  
Event cancellation shall notify affected purchasers and the organization's admins other than the admin who cancelled it. Purchaser IDs shall be captured before issued tickets are changed to `VOIDED`.

**FR-NOT-09 — Scanner assignment notification**  
A newly assigned scanner shall receive an in-app notification.

**FR-NOT-10 — Review-required notification**  
Every transition of an order to `REVIEW_REQUIRED`, regardless of cause, shall notify the customer and the organization's admins.

**FR-NOT-11 — Review resolution notification**  
The customer shall be notified when a review-required order is resolved through ticket issuance, refund start or refund completion.

**FR-NOT-12 — Notification failure isolation**  
A notification creation failure shall be logged and shall not roll back the main payment, ticket or event transaction.

**FR-NOT-13 — Email boundary**  
Only OTP emails shall be sent in Phase 1. Notification email copies, push and real-time delivery are excluded.

### 6.11 Support chat

**FR-SUPPORT-01 — Start conversation**  
A customer shall be able to start a conversation from an event page, organization page or order page.

**FR-SUPPORT-02 — Conversation association**  
A conversation started from an order shall be linked to that order. There shall be at most one unresolved conversation per customer, organization and order; for a conversation without an order, there shall be at most one unresolved conversation per customer and organization.

**FR-SUPPORT-03 — Participants**  
Only the customer who owns the conversation and the organization admins of the linked organization may read or write in that conversation.

**FR-SUPPORT-04 — Contextual customer capability**  
A scanner or Super Admin may start a conversation only using their ordinary customer capability. Their scanner or platform role shall not grant access to another user's conversation.

**FR-SUPPORT-05 — Messages**  
The customer and organization admins shall exchange plain-text messages up to 1,000 characters. Organization replies shall identify the admin who sent them.

**FR-SUPPORT-06 — Conversation statuses**  
A new conversation shall be `OPEN`. An organization admin may change it to `IN_PROGRESS` or `RESOLVED`. A customer reply to a `RESOLVED` conversation shall reopen it as `OPEN`.

**FR-SUPPORT-07 — Organization inbox**  
The organization dashboard shall provide a support inbox with conversations, unread markers, latest activity and status filtering.

**FR-SUPPORT-08 — Payment context**  
For an order-linked conversation, the organization admin shall see order ID, order status, payment status, amount and payment reference, plus a shortcut to the review-resolution actions. The customer shall see the order status.

**FR-SUPPORT-09 — Review-required contact**  
An order in `REVIEW_REQUIRED` shall display a Contact Organizer action that opens or continues the conversation linked to that order.

**FR-SUPPORT-10 — Polling**  
The chat page shall poll for new messages every 10 seconds. Messages shall be rate limited.

**FR-SUPPORT-11 — Suspended organization**  
Support chat shall remain available when an organization is suspended.

**FR-SUPPORT-12 — MVP limitations**  
The MVP shall not include WebSockets, attachments or typing indicators.

### 6.12 Super Admin

**FR-ADMIN-01 — Super Admin provisioning**  
The first Super Admin shall be created by a seed script. Public registration shall never grant Super Admin status.

**FR-ADMIN-02 — Organization listing**  
The Super Admin shall be able to view all organizations with name, slug, status, event count and creation date.

**FR-ADMIN-03 — Suspend organization**  
The Super Admin shall be able to change an organization from `ACTIVE` to `SUSPENDED`.

**FR-ADMIN-04 — Reactivate organization**  
The Super Admin shall be able to change an organization from `SUSPENDED` to `ACTIVE`.

**FR-ADMIN-05 — Suspension restrictions**  
A suspended organization shall not publish events, sell tickets, or edit events and ticket types.

**FR-ADMIN-06 — Suspension exceptions**  
A suspended organization may still cancel its events, read its data, answer support conversations and allow assigned scanners to check in attendees. Issued tickets shall not be voided automatically by suspension.

## 7. Business rules and data integrity

The following business rules are mandatory and shall be enforced by the backend:

1. Money shall be stored as integer paisa in PKR.
2. Order items shall store a unit-price snapshot.
3. The backend shall calculate totals; client totals are untrusted.
4. There shall be no temporary inventory reservations.
5. Inventory shall be incremented atomically only after verified payment success.
6. Ticket-type quantities shall not exceed event capacity.
7. A ticket-type quantity shall not be reduced below its sold quantity.
8. Payment provider references shall be unique.
9. Payment callbacks and status reconciliation shall be idempotent.
10. A ticket shall be issued once per purchased unit only.
11. Ticket issuance shall not occur for an unverified or unresolved payment.
12. A QR signature shall be checked before the ticket lookup.
13. Check-in shall be an atomic state change; a ticket can be checked in only once.
14. All timestamps shall be stored in UTC using `timestamptz` and displayed in PKT.
15. Organization and user ownership shall be checked on every protected resource.
16. Requests for resources belonging to another user or organization shall return 404 to avoid revealing their existence.
17. A suspended organization cannot publish, sell or edit events/ticket types, but cancellation, support and check-in remain available.
18. A browser redirect shall never establish payment success.
19. A payment reported as `PENDING` shall not be treated as failed merely because the local checkout expiry elapsed.
20. A new checkout for an event shall remain blocked while that customer's earlier provider payment for the same event is unresolved.
21. A refund may be started only for a verified successful payment.
22. Event cancellation shall capture affected purchasers before issued tickets are voided, so notification recipients are not lost.

Detailed status transitions, transaction boundaries, locking order and SQL-level integrity rules are defined in `02-architecture.md`, Section 7 and Section 8.

## 8. Non-functional requirements

### 8.1 Security

**NFR-SEC-01** Passwords shall be hashed using bcrypt.  
**NFR-SEC-02** The backend shall use Helmet and a CORS allowlist with credentials.  
**NFR-SEC-03** Refresh tokens shall be stored in an HttpOnly cookie with Secure in production and SameSite=Lax.  
**NFR-SEC-04** Refresh and logout endpoints shall validate the Origin header against the allowlist.  
**NFR-SEC-05** DTO validation shall use whitelist and forbid non-whitelisted fields on every endpoint.  
**NFR-SEC-06** Rate limits shall be applied to authentication, OTP, checkout, scan, chat and notification-polling endpoints.  
**NFR-SEC-07** QR signatures shall be compared using a timing-safe comparison after a length check.  
**NFR-SEC-08** Secrets shall be stored in environment variables and never committed to Git.  
**NFR-SEC-09** Logs and error responses shall not expose passwords, OTPs, tokens, payment secrets, stack traces or database details.  
**NFR-SEC-10** Swagger shall be enabled only in development.

### 8.2 Reliability and consistency

**NFR-REL-01** Multi-write operations shall use database transactions.  
**NFR-REL-02** No database transaction shall remain open while waiting for an external provider or other network call.  
**NFR-REL-03** Payment callbacks, expiry jobs and check-in operations shall be safe under retries and concurrent requests.  
**NFR-REL-04** A notification failure shall not roll back the business transaction that triggered it.  
**NFR-REL-05** Database schema changes shall use TypeORM migrations; TypeORM `synchronize` shall remain disabled.

### 8.3 Performance and pagination

**NFR-PERF-01** API lists shall use pagination with a default page size of 20 and a maximum of 100.  
**NFR-PERF-02** Notification unread-count polling shall occur every 30 seconds.  
**NFR-PERF-03** Support chat polling shall occur every 10 seconds.  
**NFR-PERF-04** The expiry/reconciliation job shall run every minute, subject to provider rate limits and documented provider behavior.

### 8.4 Usability and compatibility

**NFR-UX-01** Every page shall provide loading, empty, error and permission-denied states.  
**NFR-UX-02** The payment result page shall represent pending, success, failed and under-review outcomes.  
**NFR-UX-03** The scanner interface shall clearly distinguish successful, duplicate and rejected scans.  
**NFR-UX-04** The scanner shall operate from a mobile browser and request camera access; the UI shall handle camera permission denial.  
**NFR-UX-05** The frontend shall refresh an expired access token through a single-flight refresh process and retry the original request after successful refresh.

## 9. Acceptance and verification

A feature is complete only when:
- Its requirements in this document are implemented.
- Backend authorization and ownership checks are verified.
- Valid and invalid cases are tested.
- The frontend flow works and handles loading, empty and error states.
- The change has been committed to Git.

The following end-to-end scenarios are mandatory:

1. An admin of organization A cannot read or edit organization B's resources.
2. A customer cannot create events, and a scanner cannot manage events.
3. Concurrent payment confirmations when only one ticket remains result in exactly one successful inventory allocation.
4. Duplicate payment callbacks create tickets only once.
5. Tampered amount or invalid payment signature is rejected.
6. Simultaneous scans of one ticket produce exactly one `VALID` result; the other is `ALREADY_USED`.
7. An unassigned or revoked scanner cannot scan an event.
8. Event cancellation voids issued tickets and blocks check-in.
9. Invalid, expired, reused and over-attempted OTPs are rejected; password reset revokes all sessions.
10. Expiry job and late callback racing at the same time leave a consistent state.
11. A customer cannot read another customer's support conversation, and an admin of organization B cannot read organization A's support inbox.
12. A suspended organization cannot publish or sell, but can cancel an event and its scanners can still check attendees in.
13. A success verified before expiry issues tickets; a success learned after expiry with a trusted provider timestamp on or before expiry also issues tickets; a success learned after expiry with a later or missing provider timestamp enters `REVIEW_REQUIRED` without automatic ticket issuance.
14. Provider `PENDING` remains unresolved, continues reconciliation and blocks a new checkout for the same event, including after the order enters `REVIEW_REQUIRED`.
15. `ISSUE_TICKETS` requires verified successful payment and available inventory; concurrent requests cannot issue duplicate tickets.
16. An organizer cannot manually mark payment successful or resolve another organization's order.
17. A customer reply reopens a resolved support conversation.
18. A user cannot read another user's notifications.
19. Event cancellation notifies affected purchasers even though issued tickets become voided.
20. Notification creation failure does not roll back payment, ticket or event-cancellation operations.

After each backend module, perform a manual Swagger or Postman checklist covering success, invalid input, missing authentication, wrong role and wrong resource owner.

## 10. Assumptions and external dependencies

- JazzCash Sandbox credentials and merchant configuration will be provided separately and stored in environment variables.
- The exact JazzCash request protocol, signature/hash construction, callback/return mechanism, payment timestamp availability, status inquiry behavior and transaction expiry support must be confirmed from official JazzCash documentation and sandbox testing before implementing the provider adapter.
- If JazzCash does not provide a trustworthy payment timestamp, the time at which Eventora verified the result is used. A success verified inside the payment window is on time; a success verified after the local order expiry is treated as late and enters `REVIEW_REQUIRED`.
- Refunds are performed manually outside Eventora in Phase 1. Eventora records refund status only for review-required orders.
- Email delivery depends on a configured SMTP provider such as Mailtrap or a Gmail app password during development.
- The application is a web application. Scanner functionality is provided through a mobile browser, not a native mobile app.

## 11. Traceability to architecture

| Requirements area | Architecture reference |
|---|---|
| Technical stack and architecture style | Sections 3–5 |
| Roles and authorization | Section 6 |
| Entity state transitions | Section 7 |
| Inventory, payment integrity, transactions and refunds | Section 8 |
| Authentication and core user flows | Section 9, F1 |
| Organization management | Section 9, F2 |
| Event creation and publishing | Section 9, F3 |
| Checkout and payment | Section 9, F4 and Section 10 |
| Ticket issuance and QR | Section 9, F5 and Section 11 |
| Check-in | Section 9, F6 |
| Event cancellation | Section 9, F7 |
| Scanner assignment | Section 9, F8 |
| Support chat | Section 9, F9 |
| Super Admin | Section 9, F10 |
| Discovery and organization views | Section 9, F11 |
| In-app notifications | Section 9, F12 |
| Review-required resolution | Section 9, F13 and Section 8.8 |
| Security | Section 12 |
| Frontend pages and behavior | Section 15 |
| Testing | Section 16 |
| MVP inclusions/exclusions | Section 18 |

## 12. Document control

| Version | Date | Changes |
|---|---|---|
| 1.0 | 2026-12-05 | Initial requirements baseline aligned with Eventora Architecture MVP v1.4. |
| 1.1 | 2026-12-08 | Aligned with Architecture v1.7 and Database v1.1: on-time rule with verification-time fallback (FR-PAY-07, FR-PAY-11), checkout block covers INITIATED past expiry (FR-ORDER-09), reconciliation cadence (FR-PAY-10), one payment per order and amount mismatch (FR-PAY-17, FR-PAY-18), ticket type, capacity and deletion rules (FR-EVENT-10, FR-EVENT-11), positive ticket price (FR-EVENT-04), scanner re-assignment history (FR-CHECK-03). |

**Baseline rule:** This requirements document and `02-architecture.md` must remain consistent. When a requirement changes, update the relevant document(s), review downstream database/API/UI impacts, and record the decision before implementation.
