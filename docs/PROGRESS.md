# Eventora — Implementation Progress

## Current Phase: Phase 10 Code & Mocked/E2E Complete (Live JazzCash Sandbox & V1–V8 Vendor Verification Blocked Pending Credentials)

### Phase 1 Implemented Artifacts
- Root Git repo initialized (`main`), `.gitignore`, `README.md`, `AGENTS.md`, `docs/PROGRESS.md`
- `backend/`: NestJS 12 + TypeScript + TypeORM (`1.1.4`, `synchronize: false`, `uuidExtension: 'pgcrypto'`, `installExtensions: false`), `ConfigModule` + strict env validation, `CommonModule`, `HealthModule` (`GET /api/v1/health`), `.env.example`, unit + e2e foundation tests.
  - *Tooling note:* `@nestjs/cli` v12 scaffolded ESM + **Vitest 4** + Supertest instead of Jest (`02-architecture-v1.7.md` §3). Kept Vitest 4 + Supertest because it runs natively with NestJS 12 + Node 24 ESM and `emitDecoratorMetadata`.
- `frontend/`: React + Vite + TypeScript, CSS Modules layout shell, `react-router-dom`, `@tanstack/react-query`, `axios` client with single-flight `/auth/refresh` interceptor, `react-hook-form`, `zod`, `qrcode`, `html5-qrcode`, Vite `/api` dev proxy, feature folders, `.env.example`.

### Phase 2 — Checkpoint 1 & Hardening Completed
- **Checkpoint 1:**
  - Installed `bcrypt`, `nodemailer`, `@nestjs/jwt` (plus types) and verified compatibility between PostgreSQL `19.0`, `typeorm@1.1.4`, `@nestjs/typeorm@12.0.3`, `pg@8.23.1`, and `@nestjs/throttler@6.8.0`.
  - Registered `ThrottlerGuard` globally via `APP_GUARD` in `AppModule`.
  - Implemented hand-written migrations `M01SharedFunctions1733700001000` (`fn_set_updated_at`, `fn_guard_status_transition`) and `M02UsersAndAuth1733700002000` (`users`, `email_otps`, `refresh_sessions`), verified forward + rollback + re-run on `eventora_test` and forward-only apply on `eventora`.
- **Hardening Stage 1 & 2A (Database Roles & Credential Split):**
  - Provisioned `eventora_owner` (migrations/ownership) and `eventora_app` (runtime least-privilege with `statement_timeout='10s'`, `lock_timeout='5s'`, `idle_in_transaction_session_timeout='30s'`) on both `eventora` and `eventora_test` (`backend/scripts/provision-db-roles.mjs`).
  - Transferred M01–M02 table, sequence (`typeorm_migrations_id_seq`), and function ownership to `eventora_owner`, granted M11 table/sequence/function privileges + `ALTER DEFAULT PRIVILEGES` to `eventora_app`, and backed up + atomically updated `.env` and `.env.test` (`DATABASE_URL` → `eventora_app`, `DATABASE_MIGRATION_URL` → `eventora_owner`).
- **Hardening Stage 2B (Application & Test Hardening):**
  - `M-2`: Extracted pure `buildTypeOrmOptions` into `backend/src/database/typeorm-options.ts` so `AppModule` uses `autoLoadEntities: true` without CLI `dotenv/config` side effects or `{ts,js}` entity globs.
  - `H-3`: Enforced strict secret, `DATABASE_URL`, and `FRONTEND_URL` validation across `development`, `test`, and `production` (`backend/src/config/env.validation.ts` + unit tests).
  - `M-4`: Added `@Trim()`, `@TrimLowerCase()`, and `@TrimToNull()` decorators (`backend/src/common/transformers/string.transformers.ts` + unit tests).
  - `M-5`: Fixed `AllExceptionsFilter` (`NOT_FOUND` mapping for 404s, `UPPER_SNAKE_CASE` error guard, sanitized `request.path` logging, `42501` privilege error mapping + expanded unit tests).
  - `M-1`, `H-1`, `H-2`: Configured serial E2E execution (`fileParallelism: false`, `15s` timeout) in `backend/vitest.config.e2e.ts`, updated `test/app.e2e-spec.ts` to boot real `AppModule` against `eventora_test` as `eventora_app`, and added `test/database-m01-m02.e2e-spec.ts` verifying real PostgreSQL `QueryFailedError` mapping, M01/M02 constraints, triggers, `ON DELETE CASCADE`, `eventora_app` least-privilege permissions, sequence inserts, and `55P03` `lock_timeout` → `503 SERVICE_BUSY`.

- **Checkpoint 2 (`MailModule` & `UsersModule` + Strict Migration/Mail Env Validation):**
  - Updated `backend/src/config/env.validation.ts` (+ unit tests) to require valid `DATABASE_MIGRATION_URL` and mail config (`SMTP_HOST`, `SMTP_PORT`, `MAIL_FROM`, paired `SMTP_USER`/`SMTP_PASS`, required in production) across `development`, `test`, and `production`.
  - Implemented `MailModule` (`backend/src/mail/`): injectable/mockable `MAIL_TRANSPORT` using Nodemailer SMTP with bounded timeouts (`connectionTimeout: 5000`, `greetingTimeout: 5000`, `socketTimeout: 10000`) and `MailService` (`sendVerificationOtp`, `sendPasswordResetOtp`) returning `{ delivered: boolean }` with safe non-PII/non-secret failure logging.
  - Updated `env.validation.ts` (`MAIL_FROM` sender-address validation supporting `user@domain.tld` and `Display Name <user@domain.tld>`).
  - Implemented `UsersModule` (`backend/src/users/`): `UserStatus`, `UserEntity` matching M02 `users` schema (`synchronize: false`), `UserSummaryDto` (`04-api` §3.1), and `UsersService` (`findById`, `findByEmail`, `createPendingUser`, `activatePendingUser`, `updatePasswordHash`, `getMe`, `toUserSummaryDto`) supporting `EntityManager` transactions.
  - Deferred `UsersController` (`GET /api/v1/users/me`) to Checkpoint 3 so it integrates with global `JwtAuthGuard` (`APP_GUARD`) and `@CurrentUser()` without fake auth or circular `users ↔ auth` imports.
  - Added `mail.module.spec.ts`, `mail.service.spec.ts`, `users.service.spec.ts`, and PostgreSQL-backed `test/users.e2e-spec.ts` (including concurrent `activatePendingUser` race test) on `eventora_test`.

- **Checkpoint 3 — Stage 3A (Shared Auth Primitives & Entities):**
  - Added `@Public()`, `@CurrentUser()`, and `ActiveUser` in `backend/src/common/`.
  - Added `AppThrottlerGuard` (`user:<id>` when authenticated, `ip:<normalizedIp>` otherwise) + unit tests (`@nestjs/throttler@6.8.0`).
  - Added `@IsUtf8ByteLength(min, max)` validator + unit tests (8–72 UTF-8 bytes for bcrypt).
  - Added `OtpPurpose`, `EmailOtpEntity` (`email_otps`), and `RefreshSessionEntity` (`refresh_sessions`) matching M02 schema without altering migrations.

- **Checkpoint 3 — Stage 3B (`AuthModule`, Global `JwtAuthGuard`, `AppThrottlerGuard`, & `UsersController`):**
  - Extracted shared `parseAllowedOrigins` helper (`backend/src/common/utils/origins.util.ts`) used by both `configureApp` CORS and `/auth/refresh` + `/auth/logout` `Origin` validation.
  - Implemented `UsersController` (`GET /api/v1/users/me`) returning `ok(UserSummaryDto)` via `@CurrentUser()` (`backend/src/users/users.controller.ts`) and marked `HealthController` `@Public()`.
  - Implemented `JwtAuthGuard` (`backend/src/auth/guards/jwt-auth.guard.ts`): honors `@Public()`, verifies `Bearer` JWT access tokens, validates UUID `sub`, loads the live user record from PostgreSQL, and rejects non-`ACTIVE` accounts with `403 ACCOUNT_NOT_ACTIVE`.
  - Implemented `AuthModule`, `AuthController`, `AuthService`, and validated DTOs (`backend/src/auth/`):
    - `POST /api/v1/auth/register`: bcrypt password hashing, 8–72 UTF-8 byte enforcement, transactional pending user + keyed HMAC-SHA256 `EMAIL_VERIFICATION` OTP creation, post-commit email delivery (survives SMTP failures), `409 EMAIL_TAKEN` on existing emails (`C-1`).
    - `POST /api/v1/auth/email/verify` & `POST /api/v1/auth/email/resend`: atomic attempt counter before constant-time HMAC verification (5-attempt lockout), single-use transactional activation, 60-second resend cooldown, generic `400 INVALID_OTP` / `200` responses.
    - `POST /api/v1/auth/login`: timing-equalized bcrypt verification before account status checks (`401 INVALID_CREDENTIALS` vs `403 EMAIL_NOT_VERIFIED` / `403 ACCOUNT_NOT_ACTIVE`), per-session SHA-256 refresh token persistence, 15-minute JWT access token, 7-day `HttpOnly` `SameSite=Lax` cookie (`eventora_refresh`, `Path=/api/v1/auth`, `Secure` in production).
    - `POST /api/v1/auth/refresh` & `POST /api/v1/auth/logout`: strict `Origin` allowlist check (`403 ORIGIN_NOT_ALLOWED`), atomic refresh token rotation with 10-second grace window (access token only, no second rotation/cookie) and post-grace reuse session revocation, idempotent session-scoped logout.
    - `POST /api/v1/auth/password/forgot` & `POST /api/v1/auth/password/reset`: 60-second cooldown `PASSWORD_RESET` OTP, transactional password update + full refresh session revocation (`FR-AUTH-12`).
  - Wired `APP_GUARD` order in `AppModule` (`JwtAuthGuard` before `AppThrottlerGuard`, resolving `M-3`) and applied `10/min` per-IP `@Throttle` limits on `/auth/*` routes except `/auth/refresh` and `/auth/logout`.
  - Added unit tests (`auth.service.spec.ts`, `jwt-auth.guard.spec.ts`, `users.controller.spec.ts`) and PostgreSQL-backed E2E tests (`backend/test/auth.e2e-spec.ts` on `eventora_test`).

- **Checkpoint 4 — Auth Frontend (`frontend/src/features/auth/`, Gallery Modern UI):**
  - Updated `frontend/index.html`, `frontend/src/index.css`, and `frontend/src/components/Layout.tsx` + `Layout.module.css` with Eventora Gallery Modern design tokens (`#F5F1EA` background, `#FFFFFF`/`#FDFBF7` surfaces, `#B83B1D` primary, `Playfair Display` / `Alata` / `Red Hat Mono`) and auth-aware navigation/logout controls.
  - Exported single-flight `refreshAccessToken()` from `frontend/src/api/client.ts` (preserving in-memory access token storage and `withCredentials: true` for the `HttpOnly` `eventora_refresh` cookie).
  - Implemented `auth.types.ts`, `auth.api.ts`, `auth-errors.ts`, `auth.schemas.ts` (Zod validation matching backend rules including 8–72 UTF-8 byte passwords), `useCountdown.ts`, `auth-context.ts`, `AuthProvider.tsx` (mount-time session restoration via `/auth/refresh` + `/users/me`, `onAuthFailure` session-expired handling, centralized `login`/`logout`), and `RouteGuards.tsx` (`ProtectedRoute`, `GuestOnlyRoute`).
  - Implemented responsive, accessible auth screens and components (`AuthShell`, `AuthBanner`, `PasswordInput`, 6-box paste-aware `OtpInput`):
    - `/register` (`RegisterPage`), `/verify-email` (`VerifyEmailPage` with 60s resend countdown), `/login` (`LoginPage` with `EMAIL_NOT_VERIFIED` redirect action and `ACCOUNT_NOT_ACTIVE` / session-expired banners), `/forgot-password` (`ForgotPasswordPage`), `/reset-password` (`ResetPasswordPage` with 60s recovery resend countdown and session revocation notice), `/account` (`AccountPage` protected route), and `/` (`HomePage`).
  - Verified `frontend` production build (`tsc -b && vite build`) and `oxlint` (0 warnings, 0 errors across 27 files).

### Phase 3 Completed (Migrations M03–M04, Organizations, Notifications & Super Admin)
- **Migrations (`backend/src/database/migrations/`):**
  - Implemented `M03Organizations1733700003000` (`organizations`, `organization_members`, `trg_organizations_updated_at`, `trg_organizations_status_guard`, `ix_organization_members_user_id`) and `M04Notifications1733700004000` (`notifications`, `ix_notifications_user_created`, `ix_notifications_user_unread`), verified forward + rollback + re-run on `eventora_test` and forward-only apply on `eventora` (with `eventora_app` `SELECT/INSERT/UPDATE` default grants and no `DELETE`).
- **Backend (`OrganizationsModule`, `NotificationsModule`, `AdminModule`):**
  - `OrganizationsModule` (`backend/src/organizations/`, `organizations → users`): `POST /api/v1/organizations` (transactional creation + `ORG_ADMIN` membership, `409 SLUG_TAKEN`), `GET /api/v1/organizations/me`, `GET /api/v1/organizations/:organizationId` (`404` non-member isolation), `GET /api/v1/organizations/:organizationId/members`, `POST /api/v1/organizations/:organizationId/admins` (`10/min` throttle, `404 USER_NOT_FOUND` for unknown/inactive users, idempotent `200`/`201`), and `@Public()` `GET /api/v1/public/organizations/:slug` (`events: []` until Phase 4 M05 `events` is implemented).
  - `NotificationsModule` (`backend/src/notifications/`, `notifications → organizations, users`): `GET /api/v1/notifications`, `GET /api/v1/notifications/unread-count` (`60/min`), `PATCH /api/v1/notifications/read-all`, `PATCH /api/v1/notifications/:notificationId/read` (idempotent `COALESCE(read_at, now())`, `404` ownership isolation), plus best-effort chunked post-commit `notifyUsers` / `notifyOrgAdmins` helpers.
  - `AdminModule` (`backend/src/admin/`, `admin → organizations`): `SuperAdminGuard` (`403 FORBIDDEN` for non-super-admins), `GET /api/v1/admin/organizations` (optional `status` filter; `eventsCount: 0` until Phase 4 M05), `POST /api/v1/admin/organizations/:organizationId/suspend`, `POST /api/v1/admin/organizations/:organizationId/reactivate` (`409 INVALID_TRANSITION`, `404 ORGANIZATION_NOT_FOUND`).
  - Added unit tests (`organizations.service.spec.ts`, `notifications.service.spec.ts`, `super-admin.guard.spec.ts`) and PostgreSQL E2E suite (`backend/test/organizations-notifications.e2e-spec.ts` on `eventora_test`).
- **Frontend (`frontend/src/features/org-dashboard/`, `notifications/`, `admin/`):**
  - Implemented `OrganizationsPage` (`/organizations`), `CreateOrganizationPage` (`/organizations/new` with auto-slug preview & `409 SLUG_TAKEN` mapping), `OrganizationDashboardPage` (`/organizations/:organizationId` with workspace switcher, `SUSPENDED` notice, members table, and add-admin form), `PublicOrganizationPage` (`/o/:slug`), `NotificationBell` (30s unread polling in `Layout`) + `NotificationsPage` (`/notifications`), and `SuperAdminRoute`-protected `AdminOrganizationsPage` (`/admin/organizations` with status filters and suspend/reactivate actions).

### Phase 4 Completed (Migration M05, Events & Ticket Types)
- **Migration (`backend/src/database/migrations/`):**
  - Implemented `M05EventsAndTicketTypes1733700005000` (`events`, `ticket_types`, `ix_events_org_start`, `ix_events_public_start`, `ix_events_public_category_start`, `uq_ticket_types_event_name`, `fn_ticket_types_capacity_guard`, `fn_events_capacity_guard`, `fn_events_delete_guard`, `fn_ticket_types_delete_guard`, and explicit `GRANT DELETE ON TABLE public.events, public.ticket_types TO eventora_app`), verified forward + rollback + re-run on `eventora_test` and forward apply on `eventora`.
- **Backend (`EventsModule` & `OrganizationsService` integration):**
  - `EventsModule` (`backend/src/events/`, `events → organizations, notifications`):
    - Public discovery `GET /api/v1/events` (`q` with `%`/`_`/`\` LIKE escaping, `category`, `fromDate`/`toDate` validation, default active window `end_time > now()`, `fromPricePaisa` aggregation, paginated ascending by `startTime`) and `GET /api/v1/events/:eventId` (`PUBLISHED` only; public ticket types omit `sold`/`quantity`).
    - Org Admin routes (`/api/v1/organizations/:organizationId/events*`): list (`status` filter), create `DRAFT` (`409 ORGANIZATION_SUSPENDED` when suspended), details with ticket types, transactional `FOR UPDATE` edits (`FIELD_NOT_EDITABLE` on non-schedule/venue/capacity edits while `PUBLISHED`, `CAPACITY_EXCEEDED`, post-commit `EVENT_UPDATED` admin notification excluding editor), delete `DRAFT` (`EVENT_HAS_TICKET_TYPES`), publish (`PUBLISH_PRECONDITION_FAILED` with `reasons`: `NO_TICKET_TYPES`, `START_IN_PAST`, `CAPACITY_EXCEEDED`), cancel (`INVALID_TRANSITION`, allowed while suspended, post-commit `EVENT_CANCELLED` admin notification, `manager?: EntityManager` parameter ready for Phase 6 `TicketsService`), and ticket-type CRUD (`DUPLICATE_TICKET_TYPE`, `CAPACITY_EXCEEDED`, `QUANTITY_BELOW_SOLD`, ordered `INVALID_TRANSITION` / `TICKET_TYPE_IN_USE` / `LAST_TICKET_TYPE` delete checks).
  - Updated `OrganizationsService` (`GET /api/v1/public/organizations/:slug` now returns active upcoming published `events`; `GET /api/v1/admin/organizations` and suspend/reactivate return real `eventsCount`) using read-only SQL without violating `organizations → users` dependencies.
  - Verified Phase 4 backend tests (`src/events/events.service.spec.ts` — 5 unit tests; `test/events.e2e-spec.ts` — 3 PostgreSQL integration tests on `eventora_test`), backend build, and `oxlint`.
- **Frontend (`frontend/src/features/events/` & integration):**
  - Implemented `EventsDiscoveryPage` (`/events`), `PublicEventDetailPage` (`/events/:eventId`), `OrgEventsPage` (`/organizations/:organizationId/events`), `CreateEventPage` (`/organizations/:organizationId/events/new`), `OrgEventManagePage` (`/organizations/:organizationId/events/:eventId` with live publishing checklist, field locking on `PUBLISHED`/`CANCELLED`, and draft deletion/cancellation confirmations), and `TicketTypesSection` (create/edit/delete tiers with PKR-to-paisa preview and capacity headroom indicator).
  - Integrated `PublicEventCard` on `/o/:slug` (`PublicOrganizationPage`), added event links on `OrganizationDashboardPage`, `Layout`, `HomePage`, and Phase 4 error code mappings in `frontend/src/api/api-errors.ts`.
  - Verified frontend `tsc -b && vite build` (`0` errors) and `oxlint` (`0` warnings, `0` errors across `53` files), plus a focused live browser smoke test across registration/Mailpit OTP verification, organization creation, draft event + ticket type creation, publishing (`NO_TICKET_TYPES` → `PUBLISHED`), public discovery (`/events`, `/events/:eventId`, `/o/:slug` without `sold`/`quantity` leaks), `PUBLISHED` field locking, and permanent cancellation (`CANCELLED`).
  - Deferred per roadmap: ticket checkout (`POST /orders`, Phase 5 M06) and ticket voiding + purchaser notifications upon event cancellation/update (Phase 6 M07).

### Phase 5 Completed (Migration M06, Orders & Customer Checkout)
- **Migration (`backend/src/database/migrations/`):**
  - Implemented `M06OrdersAndAttendees1733700006000` (`orders`, `order_items`, `order_attendees`, composite FKs `fk_order_items_order_event`, `fk_order_items_order_total`, `fk_order_items_ticket_type_event`, `ix_orders_user_created`, `ix_orders_user_event`, `ix_orders_event_status`, `ix_orders_pending_expiry`, `ix_order_items_ticket_type`, `trg_orders_updated_at`, `trg_orders_status_guard`, `fn_check_order_attendees()` deferred `CONSTRAINT TRIGGER`s), verified forward + rollback + re-run on `eventora_test` and forward apply on `eventora` (with `eventora_app` `SELECT/INSERT/UPDATE` only and no `DELETE`).
- **Backend (`OrdersModule` & `EventsService` checkout helper):**
  - Added `EventsService.lockAndReadCheckoutContext` (`FOR SHARE OF e`) matching the `02 §8.9` lock order without violating `orders → events, notifications`.
  - Implemented `OrdersModule` (`backend/src/orders/`):
    - `POST /api/v1/orders` (`10/min` per-user throttle): rejects client price/total/currency/userId/CNIC and attendee length mismatch (`400 VALIDATION_FAILED`), serializes per `(user, event)` with `pg_advisory_xact_lock`, enforces eligibility order (`404 EVENT_NOT_FOUND` → `409 EVENT_NOT_AVAILABLE` → `409 ORGANIZATION_SUSPENDED` → `404 TICKET_TYPE_NOT_FOUND` → `409 SALES_NOT_OPEN` → `409 OUT_OF_STOCK` → `409 PAYMENT_STILL_PENDING` when M07 `payments` exists), reuses unexpired `PENDING_PAYMENT` order for the same `(user, event, ticketType)` with `200` and `reused: true`, computes server-side `unit_price_paisa` × `quantity`, sets `expires_at = now() + 15 minutes`, writes price snapshots + `1..quantity` attendees without incrementing `ticket_types.sold`, and never exposes `reviewReason`.
    - `GET /api/v1/orders`: token-scoped paginated customer orders (`status`, `eventId` filters, `userId` rejected), includes `paymentStatus: null` (pre-M07).
    - `GET /api/v1/orders/:orderId`: owner-only details (`404 ORDER_NOT_FOUND` for others), returns `attendees`, `payment: null`, `tickets: []` (pre-M07).
  - Verified Phase 5 backend suites (`src/orders/orders.service.spec.ts` — 3 unit tests, `src/events/events.service.spec.ts` — 5 unit tests; `test/orders.e2e-spec.ts` — 3 E2E tests and `test/events.e2e-spec.ts` — 3 E2E tests against `eventora_test`), backend build, and `oxlint`.
- **Frontend (`frontend/src/features/checkout/`, `frontend/src/features/orders/` & integration):**
  - Implemented `CheckoutPage` (`/events/:eventId/checkout` — ticket tier selection, quantity 1–10, dynamic per-ticket attendee name inputs without CNIC, server-calculated order confirmation with `reused: true` banner, blocking order deep link on `PAYMENT_STILL_PENDING`, and live 15-minute expiry countdown), `MyOrdersPage` (`/orders` with status filter tabs and pagination), and `OrderDetailPage` (`/orders/:orderId` showing locked price snapshot, expiry countdown, and attendees).
  - Integrated checkout links on `PublicEventDetailPage` (`/events/:eventId`), navigation links in `Layout` and `HomePage`, protected routes in `AppRouter`, and Phase 5 error mappings in `frontend/src/api/api-errors.ts`; verified `tsc -b && vite build` (`0` errors) and `oxlint` (`0` warnings, `0` errors across `59` files).
  - Deferred per roadmap (completed in Phase 6 below): payment initiation (`POST /orders/:orderId/pay`), signed `MockPaymentProvider` callbacks, status reconciliation, organizer manual review/refund tracking, and QR ticket issuance.

### Phase 6 Completed (Migration M07, Payments, Ticket Issuance & Manual Review)
- **Migration (`backend/src/database/migrations/`):**
  - Implemented `M07PaymentsTicketsAndRefunds1733700007000` (`payments`, `tickets`, `order_refunds`, `ix_payments_reconcile`, `ix_tickets_user_created`, `ix_tickets_event_attendee`, `uq_tickets_order_seq`, `trg_payments_updated_at`, `trg_payments_status_guard`, `trg_tickets_updated_at`, `trg_tickets_status_guard`; `eventora_app` `SELECT/INSERT/UPDATE` only without `DELETE` grants). Note: `order_refunds` (`03-database (1).sql` M09 DDL) was included in M07 so Phase 6 organizer `start-refund` / `mark-refunded` flows persist in PostgreSQL while automated payment refunds remain out of scope.
  - Verified forward + rollback + re-run on `eventora_test` (`[X] 14`) and forward apply on `eventora` (`[X] 7`).
- **Backend (`TicketsModule`, `PaymentsModule` & `EventsService` integration):**
  - Implemented `TicketsModule` (`backend/src/tickets/`, `tickets → orders, events, notifications`):
    - `QrCredentialService`: generates `<ticketId>.<base64url-HMAC-SHA256>` credentials keyed from `QR_SECRET` without PII, and enforces PII-free credential checks.
    - `GET /api/v1/tickets` (paginated customer tickets with `status`/`eventId` filters) and `GET /api/v1/tickets/:ticketId` (`404` owner isolation); `qrValue` is returned strictly for `ISSUED` tickets (`null` for `CHECKED_IN` / `VOIDED`).
    - Moved `POST /api/v1/organizations/:organizationId/events/:eventId/cancel` into `EventCancellationController` (`TicketsModule`) for F7 atomic execution (`events.cancelEvent` inside transaction + voiding `ISSUED` tickets while keeping `CHECKED_IN` + post-commit `EVENT_CANCELLED` notifications for admins and distinct `ISSUED`/`CHECKED_IN` purchasers).
    - Updated `EventsService.updateEvent` (`scheduleOrVenueChanged`) to notify `ISSUED`/`CHECKED_IN` purchasers after commit.
  - Implemented `PaymentsModule` (`backend/src/payments/`, `payments → orders, tickets, events, notifications`):
    - `PaymentProvider` abstraction (`PAYMENT_PROVIDER_TOKEN`) with `MockPaymentProvider` (HMAC-SHA256 signed redirects/callbacks for dev and automated tests) and fail-closed `UnconfiguredJazzCashProvider` (active `JAZZCASH` requires official V1–V8 documentation & sandbox credentials).
    - `POST /api/v1/orders/:orderId/pay`, moved `GET /api/v1/orders/:orderId` (`PaymentsController`) with 15s-throttled provider polling and live `payment` + `tickets` payload, `@Public()` `POST /api/v1/payments/mock/callback`, and 1-minute `PaymentsReconciliationService` (`expire_pending_orders`, unresolved/pending `10m`/`20m` escalation).
    - `applyProviderResult`: 11-row status decision table executed inside a PostgreSQL transaction under strict `(1) events FOR SHARE -> (2) payments FOR UPDATE -> (3) orders FOR UPDATE -> (4) ticket_types -> (5) tickets` lock ordering, atomic inventory allocation (`allocateTicketInventory`), and sequential `1..quantity` ticket issuance + post-commit customer notifications.
    - Organizer endpoints (`OrgOrdersController`): `GET /api/v1/organizations/:organizationId/events/:eventId/orders`, `GET /api/v1/organizations/:organizationId/orders/needs-review`, `POST .../payments/recheck`, `POST .../issue-tickets`, `POST .../start-refund`, and `POST .../mark-refunded`.
  - Verified backend build (`nest build`), `oxlint --type-aware` (`0` warnings, `0` errors across `152` files), focused unit tests (`4` files, `12` tests: `qr-credential.service.spec.ts`, `payments.service.spec.ts`, `orders.service.spec.ts`, `events.service.spec.ts`), and E2E suites (`3` files, `9` tests: `payments-tickets.e2e-spec.ts`, `events.e2e-spec.ts`, `orders.e2e-spec.ts` on `eventora_test`).
- **Frontend (`frontend/src/features/checkout/`, `orders/`, `tickets/`, `org-dashboard/`):**
  - Integrated `"Pay Now →"` in `CheckoutPage` and `OrderDetailPage`, hosted `MockPaymentPage` (`/mock-pay`), 3-second polling while payment is `INITIATED`/`PENDING`, issued ticket QR previews (`QrCodeCanvas`) in `OrderDetailPage`, `MyTicketsPage` (`/tickets`), and `TicketDetailPage` (`/tickets/:ticketId`).
  - Added `OrgEventOrdersPage` (`/organizations/:organizationId/events/:eventId/orders`) and `OrgNeedsReviewPage` (`/organizations/:organizationId/orders/needs-review`) with `recheck`, `issue-tickets`, `start-refund`, and `mark-refunded` controls, plus navigation links in `Layout`, `HomePage`, `OrganizationDashboardPage`, `OrgEventsPage`, and `OrgEventManagePage`.
  - Verified frontend production build (`tsc -b && vite build`, `0` errors) and `oxlint` (`0` warnings, `0` errors across `69` files).

### Phase 7 Completed (Migration M08, Scanner Assignments & Online Check-in)
- **Migration (`backend/src/database/migrations/`):**
  - Implemented `M08ScannerAssignments1733700008000` (`scanner_assignments`, `uq_scanner_assignments_active` partial unique index on `(event_id, user_id) WHERE status = 'ACTIVE'`, `ix_scanner_assignments_user_active`, `trg_scanner_assignments_updated_at`, `trg_scanner_assignments_status_guard`; `eventora_app` `SELECT/INSERT/UPDATE` only without `DELETE` grants).
  - Verified forward + rollback + re-run on `eventora_test` (`[X] 16`) and forward apply on `eventora` (`[X] 8`).
- **Backend (`CheckinModule` & `TicketsService` atomic check-in helpers):**
  - Added `tryAtomicCheckIn` (single-statement CTE `UPDATE public.tickets ... FROM public.events` enforcing `t.event_id`, `t.status = 'ISSUED'`, `e.status = 'PUBLISHED'`, and `now() BETWEEN e.start_time - interval '2 hours' AND e.end_time`) and `getTicketCheckinDiagnostic` in `TicketsService` without modifying payment or ticket issuance logic.
  - Implemented `CheckinModule` (`backend/src/checkin/`, `checkin → tickets, events, organizations, users, notifications`):
    - `GET /api/v1/scanner/events`: caller's `ACTIVE` scanner assignments (excludes `REVOKED`), showing event status and schedule.
    - `GET /api/v1/organizations/:organizationId/events/:eventId/scanners`: active & revoked scanner assignment history (`ORG_ADMIN`, `404` non-member/foreign event isolation).
    - `POST /api/v1/organizations/:organizationId/events/:eventId/scanners`: assigns existing `ACTIVE` registered user by email (`404 USER_NOT_FOUND` on unknown/inactive, `409 ALREADY_ASSIGNED` on duplicate active assignment, re-assigning revoked user keeps history row), sends post-commit `SCANNER_ASSIGNED` in-app notification, allowed while organization is `SUSPENDED`.
    - `POST /api/v1/organizations/:organizationId/events/:eventId/scanners/:assignmentId/revoke`: transactional `ACTIVE -> REVOKED` transition (`404 ASSIGNMENT_NOT_FOUND`, `409 INVALID_TRANSITION` if already revoked), immediately blocking future scans.
    - `POST /api/v1/checkin/scan` (`60/min` per-user `@Throttle`, HTTP `200` for all documented scan outcomes): checks active assignment (`NOT_ASSIGNED`) → timing-safe HMAC-SHA256 verification via `QrCredentialService` before ticket lookup (`INVALID`) → single atomic `UPDATE` (`VALID` with attendee name, ticket tier, optional purchaser roll number, `checkedInAt`) → one fallback diagnostic lookup (`INVALID`, `WRONG_EVENT`, `ALREADY_USED` with `checkedInAt` & `scannerName`, or `NOT_ELIGIBLE`).
  - Verified backend build (`nest build`), `oxlint --type-aware` (`0` warnings, `0` errors across `165` files), full unit test suite (`21` files, `84` tests including `checkin.service.spec.ts` `5` tests), and PostgreSQL E2E suites (`checkin.e2e-spec.ts` `2` tests + `payments-tickets.e2e-spec.ts` `3` tests on `eventora_test`).
- **Frontend (`frontend/src/features/checkin/` & integration):**
  - Implemented `EventScannersPage` (`/organizations/:organizationId/events/:eventId/scanners` — assign scanner by email, active/revoked history table, instant revoke), `ScannerEventsPage` (`/scanner` — assigned events with 2h-before-start window indicator), and `ScannerEventScanPage` (`/scanner/:eventId` — live camera scanning via `Html5Qrcode`, QR image file upload scan, manual QR fallback, high-contrast cards for `VALID`, `ALREADY_USED`, `INVALID`, `WRONG_EVENT`, `NOT_ELIGIBLE`, `NOT_ASSIGNED`, and session scan log).
  - Wired navigation links in `Layout`, `HomePage`, `OrgEventsPage`, `OrgEventManagePage`, and routes in `AppRouter`.
  - Verified frontend production build (`tsc -b && vite build`, `0` errors, `347` modules) and `oxlint` (`0` warnings, `0` errors across `74` files).

### Phase 8 Completed (Reconciliation Hardening, Review Verification & `ReportsModule`)
- **Database (M09 `order_refunds` status):**
  - `order_refunds` (`03-database (1).sql` M09 schema, `ck_order_refunds_resolution`, FK `orders(id)`, `eventora_app` `SELECT/INSERT/UPDATE` only) was created cleanly inside `M07PaymentsTicketsAndRefunds1733700007000`; `migration:show` and `migration:show:test` confirm `M01`–`M08` `[X]` on both `eventora` and `eventora_test`.
- **Reconciliation & Review Hardening (`backend/src/payments/`):**
  - Added the documented 1-minute safety margin (`expires_at < now() - interval '1 minute'`) to `PaymentsService.runReconciliationPass()` when expiring abandoned no-payment `PENDING_PAYMENT` orders (`03-database (3).md` Flow H).
  - Tightened `PaymentsService.markRefundCompleted()` with `AND refund_reference IS NULL` and trimmed optional `note` persistence.
  - Verified scheduled reconciliation cadence (60s timer outside `test`, overlap lock `isRunning` + `FOR UPDATE OF p SKIP LOCKED`, 20-payment batch cap, 1m first-hour / 5m post-hour polling, external `getStatus` outside transactions, `PENDING_TIMEOUT` escalation at >60m past `expires_at`, and continued reconciliation across `REVIEW_REQUIRED` orders) and all organizer manual resolution endpoints (`recheck-payment`, `issue-tickets`, `start-refund`, `mark-refunded`).
- **Backend (`ReportsModule`, `backend/src/reports/`, `reports → events`):**
  - Implemented read-only, strictly `ORG_ADMIN`-scoped endpoints (`404` isolation on non-members/foreign events):
    - `GET /api/v1/organizations/:organizationId/events/:eventId/buyers`: paginated one-row-per-ticket list ordered by `attendeeName ASC, id ASC` returning `{ ticketId, attendeeName, ticketTypeName, purchaserName, status }` without purchaser email or CNIC.
    - `GET /api/v1/organizations/:organizationId/events/:eventId/stats`: returns `{ currency: 'PKR', revenuePaisa, ticketsSold, checkedIn, validTickets, attendanceRate, byTicketType }` (revenue from `PAID` orders; sold from `ticket_types.sold`; attendance from `CHECKED_IN` / `ISSUED + CHECKED_IN` with `0` safe zero-division fallback).
    - `GET /api/v1/organizations/:organizationId/stats`: returns organization-wide `{ currency: 'PKR', eventsCount, revenuePaisa, ticketsSold, checkedIn, validTickets, attendanceRate }` without mixing organizations.
- **Verification (Backend):**
  - Backend build (`nest build`): exited `0`.
  - Backend lint (`oxlint --type-aware src/ test/`): `0` warnings, `0` errors across `172` files.
  - Full backend unit tests (`npm test`): `23` files passed, `88` tests passed (adding `payments-reconciliation.service.spec.ts` `2` tests and `reports.service.spec.ts` `2` tests).
  - Backend PostgreSQL E2E tests (`eventora_test`): `reconciliation-reports.e2e-spec.ts` (`2` tests), `checkin.e2e-spec.ts` (`2` tests), and `payments-tickets.e2e-spec.ts` (`3` tests) — `3` files passed, `7` tests passed.
- **Frontend (`frontend/src/features/org-dashboard/` & integration):**
  - Added `OrgEventReportsPage` (`/organizations/:organizationId/events/:eventId/reports` — paid revenue, tickets sold, checked-in/valid ratio, attendance rate, tier fill breakdown, and paginated buyers table without emails/CNIC).
  - Integrated organization-wide `Sales & Attendance Statistics` summary onto `OrganizationDashboardPage`, registered `/organizations/:organizationId/events/:eventId/reports` in `AppRouter`, and wired links across `OrgEventsPage`, `OrgEventManagePage`, `OrgEventOrdersPage`, and `EventScannersPage`.
  - Verified frontend production build (`tsc -b && vite build`, `0` errors, `349` modules) and `oxlint` (`0` warnings, `0` errors across `77` files).

### Phase 9 Completed (Migration M10, Support Chat, Super Admin & Seed Scripts)
- **Migration (`backend/src/database/migrations/`):**
  - Implemented `M10SupportChat1733700010000` (`support_conversations`, `support_messages`, partial unique indexes `uq_support_open_with_order` & `uq_support_open_without_order`, `ix_support_inbox`, `ix_support_org_unread`, `ix_support_customer`, `ix_support_messages_conversation`, `trg_support_conversations_updated_at`, `trg_support_conversations_status_guard`; `eventora_app` `SELECT/INSERT/UPDATE` only without `DELETE` grants).
  - Verified forward + rollback + re-run on `eventora_test` (`[X] 18`) and forward apply on `eventora` (`[X] 9`).
- **Backend (`SupportModule` & `AdminModule` gap audit):**
  - Audited `AdminModule` and `AdminOrganizationsPage` against `FR-ADMIN-01`–`FR-ADMIN-06` and `04-api` §17: organization listing, suspension, reactivation, and suspension restrictions/exceptions were already complete in Phase 3; completed the missing `FR-ADMIN-01` Super Admin provisioning and demo seeding scripts below.
  - Implemented `SupportModule` (`backend/src/support/`, `support → organizations, orders, payments, users`) with `SupportController` and `OrgSupportController`:
    - `POST /api/v1/support/conversations` (`20/min` throttle): derives organization server-side when `orderId` is given (`404 ORDER_NOT_FOUND` on foreign order or mismatched `organizationId`), allows ordinary customer capability for all `ACTIVE` users (including scanners and Super Admin), reuses any existing unresolved conversation (`200`, `reused: true`) or creates `OPEN` (`201`, `reused: false`), works while organization is `SUSPENDED`.
    - `GET /api/v1/support/conversations` (customer view with order status only) & `GET /api/v1/organizations/:organizationId/support/conversations` (org admin inbox with optional `status`, order/review/payment context without purchaser email or secrets).
    - `GET /api/v1/support/conversations/:conversationId` (participant resolution + viewer-side unread clearing, `404 CONVERSATION_NOT_FOUND` for outsiders/scanners/Super Admin).
    - `GET /api/v1/support/conversations/:conversationId/messages` (`60/min` throttle): native PostgreSQL microsecond keyset cursor pagination (`after` for 10s polling, `before` for older history, `meta: { limit, hasMore }`), clears viewer unread flag.
    - `POST /api/v1/support/conversations/:conversationId/messages` (`20/min` throttle): plain text 1–1,000 trimmed chars; customer reply on `RESOLVED` reopens to `OPEN` or returns `409 CONVERSATION_ALREADY_ACTIVE` with `details.conversationId` if another unresolved thread exists; admin reply identifies admin and leaves status unchanged.
    - `PATCH /api/v1/support/conversations/:conversationId/status`: conditional `ORG_ADMIN` transitions (`OPEN -> IN_PROGRESS`, `OPEN -> RESOLVED`, `IN_PROGRESS -> RESOLVED`, `409 INVALID_TRANSITION` otherwise).
- **Seed Scripts (`backend/scripts/`):**
  - Implemented `seed-super-admin.mjs` (`npm run seed:admin`) reading `SEED_SUPER_ADMIN_EMAIL`, `SEED_SUPER_ADMIN_PASSWORD`, and optional `SEED_SUPER_ADMIN_NAME` from env (no hardcoded secrets, blocked in production unless `ALLOW_PRODUCTION_SEED=true`, preserves existing user profile/passwords).
  - Implemented `seed-demo.mjs` (`npm run seed:demo`) booting NestJS `AppModule` services cleanly (`UsersService`, `OrganizationsService`, `EventsService`, `CheckinService`, `OrdersService`, `PaymentsService`, `SupportService`), blocked in production, requiring `SEED_DEMO_PASSWORD` from env, and idempotent across repeated executions (`eventora_test` 2x run verified).
- **Frontend (`frontend/src/features/support/` & integration):**
  - Implemented `MySupportPage` (`/support` with `?organizationId=&orderId=` compose flow), `SupportConversationPage` (`/support/:conversationId` & `/organizations/:organizationId/support/:conversationId` with 10-second `after=` polling, `Load Older Messages` via `before=`, `CONVERSATION_ALREADY_ACTIVE` deep link, admin status controls, and linked order/review shortcut), and `OrgSupportInboxPage` (`/organizations/:organizationId/support`).
  - Wired `"Contact Organizer"` links on `PublicOrganizationPage`, `PublicEventDetailPage`, and `OrderDetailPage` (prominent action on `REVIEW_REQUIRED` orders per `FR-SUPPORT-09`), plus `"Support"` / `"Support Inbox"` links in `Layout`, `HomePage`, `OrganizationDashboardPage`, and `AppRouter`.
- **Verification (Phase 9):**
  - Backend build (`nest build`): exited `0`.
  - Backend lint (`oxlint --type-aware src/ test/`): `0` warnings, `0` errors across `184` files.
  - Full backend unit tests (`npm test`): `24` files passed, `93` tests passed (including `support.service.spec.ts` `5` tests).
  - Backend PostgreSQL E2E tests (`eventora_test`): `support.e2e-spec.ts` (`2` tests) and `organizations-notifications.e2e-spec.ts` (`4` tests) passed (`2` files, `6` tests).
  - Seed scripts 2x idempotency verification passed on `eventora_test` (`seed-super-admin.mjs` + `seed-demo.mjs`, followed by test-row cleanup).
  - Frontend production build (`tsc -b && vite build`, `353` modules) and `oxlint` (`0` warnings, `0` errors across `82` files) passed.

### Phase 10 Completed (JazzCash Sandbox Provider & Remaining Frontend UIs)
- **Configuration & Env Validation (`backend/src/config/`, `backend/.env.example`):**
  - Added `jazzcashCheckoutUrl`, `jazzcashInquiryUrl`, and `jazzcashVersion` under `payment` in `configuration.ts`, documented in `backend/.env.example`.
  - Validated non-empty `JAZZCASH_CHECKOUT_URL`, `JAZZCASH_INQUIRY_URL`, and `JAZZCASH_RETURN_URL` as HTTP(S) URLs in `env.validation.ts`, and required `JAZZCASH_MERCHANT_ID`, `JAZZCASH_PASSWORD`, `JAZZCASH_INTEGRITY_SALT`, `JAZZCASH_RETURN_URL`, `JAZZCASH_CHECKOUT_URL`, and `JAZZCASH_INQUIRY_URL` when `NODE_ENV=production` and `PAYMENT_PROVIDER=jazzcash`.
- **Backend (`JazzCashProvider`, `PaymentsModule`, `PaymentsService`, `PaymentsController`):**
  - Replaced `UnconfiguredJazzCashProvider` wiring in `PaymentsModule` with `JazzCashProvider` (`PAYMENT_PROVIDER=jazzcash`) while keeping `MockPaymentProvider` as the default `mock` provider.
  - Implemented `JazzCashProvider` (`backend/src/payments/providers/jazzcash.provider.ts`): fails closed (`503 PAYMENT_PROVIDER_UNAVAILABLE`) when credentials/return URL are unconfigured; computes and timing-safe verifies HMAC-SHA256 `pp_SecureHash` over ascending sorted non-empty `pp_` fields; formats and parses PKT (`Asia/Karachi`, `YYYYMMDDHHmmss`) timestamps; signs `POST` `DoTransaction` redirect forms with amount in paisa and `PKR`; verifies callback merchant ID, signature, and response codes (`000`/`121` → `SUCCESSFUL`, `124` → `PENDING`, `125` → `EXPIRED`, other → `FAILED`); implements bounded `PaymentInquiry/Inquire` lookup (`8000ms` timeout, fail-safe `UNKNOWN` on transport errors or invalid response `pp_SecureHash`).
  - Updated `PaymentsService` (`generateMerchantRef()` to 19-char uppercase alphanumeric `T<base36><hex>` for JazzCash `pp_TxnRefNo` compatibility; stripped `pp_SecureHash` keys in `sanitizeRawPayload`; added `handleJazzCashIngress`) and `PaymentsController` (`POST /api/v1/payments/jazzcash/ipn` returning `200`, and `POST /api/v1/payments/jazzcash/return` verifying server-side before returning `303` to `${frontendUrl}/orders/${orderId}?payment=returned` or `/orders?payment=unverified`).
- **Frontend (`frontend/src/features/orders/`):**
  - Updated `MyOrdersPage.tsx` to read `?payment=unverified` via `useSearchParams` and warn that browser redirects never prove payment on their own.
  - Updated `OrderDetailPage.tsx` to read `?payment=returned`, display server-side verification / `15`-minute expiry guidance while `PENDING_PAYMENT`, confirm payment when `PAID`, and show an explicit `"Closed Without Payment"` state with a retry checkout link when `EXPIRED`.
- **Verification (Phase 10):**
  - Frontend build (`tsc -b && vite build`, `353` modules) and `oxlint` (`0` warnings, `0` errors across `82` files) passed.
  - Backend build (`nest build`), `oxlint --type-aware src/ test/` (`0` warnings, `0` errors across `187` files), and full unit suite (`vitest run`, `25` files, `100` tests passed, including `jazzcash.provider.spec.ts` `6` tests and `env.validation.spec.ts` `14` tests) passed.
  - Backend PostgreSQL E2E suites (`eventora_test`, serial `--no-file-parallelism`): `test/jazzcash.e2e-spec.ts` (`2` tests), `test/payments-tickets.e2e-spec.ts` (`3` tests), and `test/reconciliation-reports.e2e-spec.ts` (`2` tests) passed (`3` files, `7` tests).
  - Live `sandbox.jazzcash.com.pk` API/redirect verification remains blocked until sandbox merchant credentials are configured in `backend/.env` and official V1–V8 vendor docs are verified.

### Final Stabilization — Homepage Polish & P0 Frontend Fixes (Checkpoint 1 Completed)
- **Customer Homepage & Category Pre-Filtering (`frontend/src/routes/HomePage.tsx`, `HomePage.module.css`, `Layout.tsx`, `EventsDiscoveryPage.tsx`):**
  - Removed developer diagnostics (`Platform Status`, API health check, session state, direct `/verify-email` and `/forgot-password` shortcuts) from `/` while keeping email OTP verification in registration/`LoginPage` and password recovery via `LoginPage` `"Forgot password?"`.
  - Built Gallery Modern landing layout with hero CTA, `Featured & Upcoming Events` from `discoverPublicEvents({ page: 1, limit: 6 })` (with loading, error/retry, and honest empty states), 5 category cards + `EventsDiscoveryPage` `?category=` URL sync, 3-step `How Eventora Works`, host organization links/slug lookup, and responsive multi-column footer & wrapping navigation.
- **P0 Fix 1 — Mock Payment Cache Integrity (`frontend/src/features/checkout/MockPaymentPage.tsx`):**
  - On verified `submitMockPaymentCallback` completion, awaits `queryClient.invalidateQueries` for `['orders']`, `['tickets']`, `['notifications']`, and `['events', 'public']` plus `refetchQueries` for `['orders', 'detail', orderId]` before calling `navigate('/orders/${orderId}', { replace: true })`; failures display `errorMsg` without navigating or showing false success.
- **P0 Fix 2 — Checkout Tier Availability Validation (`frontend/src/features/checkout/CheckoutPage.tsx`, `checkout.utils.ts`):**
  - Added pure helpers (`isTierOpenForSale`, `getTierUnavailableReason`, `selectActiveEligibleTier`) and periodic `nowMs` updates so `CheckoutPage` never defaults to sold-out/closed tiers, disables unavailable tier radios with human-readable reasons, disables quantity/attendee/submit controls when no eligible tier exists, and re-validates event/tier/quantity at submit time while preserving backend authority.
- **P0 Fix 3 — Explicit 404 Route (`frontend/src/routes/NotFoundPage.tsx`, `frontend/src/routes/AppRouter.tsx`):**
  - Replaced `<Route path="*" element={<Navigate to="/" replace />} />` with `<Layout><NotFoundPage /></Layout>` displaying `404 · PAGE NOT FOUND`, guidance copy, and working `Back to Home` + `Explore Events →` links while leaving existing auth/admin guards unchanged.
- **Verification (Checkpoint 1):**
  - Frontend build (`npm run build`: `tsc -b && vite build`, `355` modules) and lint (`npm run lint`: `oxlint`, `0` warnings, `0` errors across `84` files) passed.
  - Pure availability logic (`checkout.utils.ts`): verified `13/13` assertions via Node (`sold out`, `salesStartAt` future, `salesEndAt` closed, `eventEnded`, ineligible `?ticketTypeId=` fallback, empty eligibility).
  - Live browser check (`http://localhost:5173`): verified `/this-route-does-not-exist-404` renders `NotFoundPage`, `Explore Events →` navigates cleanly to `/events`, and `/` homepage loads without runtime errors.
  - Remaining Checkpoint 1 limitation: `frontend/package.json` contains no unit test runner (e.g., Vitest/RTL), and authenticated interactive payment-callback -> order-detail & checkout UI flows await full browser acceptance testing in the next checkpoint.

### Final Stabilization — Functional & Role-Based Corrections (Checkpoint 2 Completed)
- **Time-Sensitive UI (`frontend/src/features/events/PublicEventDetailPage.tsx`, `checkin/ScannerEventsPage.tsx`, `ScannerEventScanPage.tsx`, `checkin.utils.ts`):**
  - Replaced static mount `renderedAt`/`nowMs` snapshots with 15-second `nowMs` intervals across `PublicEventDetailPage`, `ScannerEventsPage`, and `ScannerEventScanPage` (preserving backend as final authority); updated `PublicEventDetailPage` helper text when no ticket tiers are open/sold out.
- **Scanner Single-Event Lookup (`backend/src/checkin/`, `frontend/src/features/checkin/`):**
  - Added `GET /api/v1/scanner/events/:eventId` (`ScannerController.getAssignedEvent` + `CheckinService.getMyAssignedEventDetails`) returning event metadata only for `ACTIVE` assignments (`404 ASSIGNMENT_NOT_FOUND` for unassigned or revoked access).
  - Updated `checkin.api.ts` (`fetchMyAssignedScannerEvent`) and `ScannerEventScanPage.tsx` to load event details directly via `GET /scanner/events/:eventId`, removing the 50-event page-1 lookup truncation and surfacing a clear `"No Active Scanner Assignment"` warning when missing/revoked.
- **Suspended Organization Scanner Restrictions (`backend/src/checkin/checkin.service.ts`, `frontend/src/features/checkin/EventScannersPage.tsx`):**
  - Enforced `409 ORGANIZATION_SUSPENDED` in `CheckinService.assignScanner` and `revokeScanner` while keeping `GET .../scanners` (historical records), `GET /scanner/events*`, and `POST /checkin/scan` working when suspended per FR-ADMIN-06.
  - Updated `EventScannersPage.tsx` to query `fetchOrganizationDetails`, show an `"Organization Suspended"` banner explaining the restriction, disable assign/revoke controls when suspended, and invalidate `['scanner']` queries alongside org scanner queries.
- **Role-Aware Navigation (`frontend/src/components/Layout.tsx`, `Layout.module.css`):**
  - Queried `fetchMyAssignedScannerEvents({ page: 1, limit: 1 })` for signed-in users so `Scanner` navigation (header and footer) is hidden when `hasScannerAccess` is false and preserved alongside customer/org/Super Admin roles when assigned; upgraded header links to `NavLink` with active highlight and moved footer `"Sports"` into the `"Discover"` column.
- **Support Entry & Usability (`frontend/src/features/support/MySupportPage.tsx`, `orders/OrderDetailPage.tsx`, `tickets/TicketDetailPage.tsx`):**
  - Added `"Contact Organizer"` link to `TicketDetailPage.tsx` and contextual `&title=` param on `OrderDetailPage.tsx` support links; added a customer order selector (`fetchMyOrders({ page: 1, limit: 20 })`) on `MySupportPage.tsx` when opened directly without query parameters while preserving backend ownership, org isolation, and open-conversation uniqueness.
- **Verification (Checkpoint 2):**
  - Frontend build (`npm run build`: `tsc -b && vite build`, `356` modules), `oxlint` (`0` warnings, `0` errors across `85` files), and `checkin.utils.ts` Node assertions (`5/5`) passed.
  - Backend build (`nest build`), `oxlint --type-aware src/ test/` (`0` warnings, `0` errors across `187` files), full unit tests (`25` files, `102` tests including `checkin.service.spec.ts` `7` tests), and serial PostgreSQL E2E suites (`eventora_test`: `test/checkin.e2e-spec.ts` `2` tests, `test/support.e2e-spec.ts` `2` tests — `2` files, `4` tests) passed.
  - Remaining Checkpoint 2 limitation: Interactive browser UI tests for role-aware nav hiding/showing, suspended `EventScannersPage` controls, and direct `/support` order selection remain queued for Checkpoint 3/acceptance testing.

### Final Stabilization — Professional UI/UX Cleanup (Checkpoint 3 Completed)
- **Removed Developer-Facing Text (`RouteGuards.tsx`, `AccountPage.tsx`, `SupportConversationPage.tsx`):**
  - Replaced `"SESSION CHECK"` (`RouteGuards.tsx`), `"AUTHENTICATED ACCOUNT · PROTECTED ROUTE"`, JWT/HttpOnly cookie copy, and `"Checking /users/me…"` (`AccountPage.tsx`), and `"Polling every 10 seconds"` (`SupportConversationPage.tsx`) with customer-friendly text while keeping profile and support functionality intact.
- **Human-Readable Status Labels (`frontend/src/utils/status-labels.ts`):**
  - Added shared status/enum formatters with safe `formatEnumFallback()` handling for unknown values (`formatOrderStatus`, `formatPaymentStatus`, `formatPaymentProvider`, `formatReviewReason`, `formatTicketStatus`, `formatConversationStatus`, `formatScannerAssignmentStatus`, `formatOrganizationStatus`, `formatOrganizationRole`, `formatUserStatus`, `formatSenderRole`, `formatNotificationType`) across `AccountPage`, `CheckoutPage`, `MyOrdersPage`, `OrderDetailPage`, `MyTicketsPage`, `TicketDetailPage`, `NotificationsPage`, `OrganizationsPage`, `OrganizationDashboardPage`, `OrgEventOrdersPage`, `OrgNeedsReviewPage`, `OrgEventReportsPage`, `EventScannersPage`, `AdminOrganizationsPage`, `MySupportPage`, `OrgSupportInboxPage`, and `SupportConversationPage`.
- **Responsive Navigation Drawer (`frontend/src/components/Layout.tsx`, `Layout.module.css`):**
  - Added mobile navigation drawer (`#mobile-nav-drawer` with `role="dialog"`, `aria-modal="true"`, `aria-expanded` trigger, `Escape`-to-close with focus return, backdrop click close, auto-close on navigation, `44px` touch links, and active route styling) below `900px` while keeping desktop nav and role-aware links (`Scanner` gated by `hasScannerAccess`, `Super Admin` gated by `isSuperAdmin`) preserved.
- **Visual Polish & Unused Starter Asset Cleanup (`OrganizationDashboardPage.tsx`, `Organizations.module.css`, deleted starter files):**
  - Grouped `OrganizationDashboardPage` actions and workspace `<select>` switcher into `.workspaceToolbar` and replaced inline grid stats with `.statGrid` / `.statCell`.
  - Confirmed zero references and removed unused starter/deprecated files: `frontend/src/App.css`, `frontend/src/api/health.api.ts`, `frontend/src/assets/hero.png`, `frontend/src/assets/react.svg`, `frontend/src/assets/vite.svg`.
- **Verification (Checkpoint 3):**
  - Frontend build (`npm run build`: `tsc -b && vite build`, `357` modules) and lint (`npm run lint`: `oxlint`, `0` warnings, `0` errors across `85` files) passed.
  - Pure helper Node assertions passed (`37/37`: `status-labels.ts` `19/19`, `checkout.utils.ts` `13/13`, `checkin.utils.ts` `5/5`).
  - Live responsive browser verification (`http://localhost:5173`): verified guest desktop (`1280x800`) and mobile (`375x812`) layouts on `/`, `/events`, and `/login` with zero horizontal overflow, clean footer stacking, and mobile drawer open/`Escape`-close/route-auto-close keyboard accessibility.
  - Remaining Checkpoint 3 limitation: Live authenticated browser UI testing across logged-in `customer`, `ORG_ADMIN`, `SCANNER`, and `SUPER_ADMIN` sessions (to observe role-specific drawer/header links in Chromium) was not executed in this checkpoint and remains queued for final browser acceptance testing.

### Final Stabilization — Browser Acceptance Testing (Checkpoint 4 Completed on `eventora_test`)
- **Test Environment (`eventora_test` only):** Seeded QA accounts via `seed-super-admin.mjs` (`superadmin@eventora.local`) and `seed-demo.mjs` (`demo.organizer@eventora.local`, `demo.customer@eventora.local`, `demo.scanner@eventora.local`) on `eventora_test`, running backend on port 3000 with `--env-file=.env.test`, keeping `eventora` untouched.
- **Journey 1 (Public & Customer) — PASSED (`fd48300a-c23f-49c8-b9a7-13bab802a48d`):** Verified homepage, filters/search, event/org detail, 404 page, registration → negative OTP → Mailpit OTP (`344462`) → login/reload/RBAC/logout, checkout validation, mock failure (`Expired`) & success (`Paid` + QR without reload), tickets, notifications, and support order selector.
- **Journey 2 (`ORG_ADMIN`) — PASSED (`1790da20-5ea4-4671-800a-5afdcd812092`):** Verified org creation (`QA Builders Guild`), workspace switcher, admin add/404 check, event draft → publish preconditions (`409`) → capacity guard (`409`) → publish → immutable locks & venue edit, scanner assign/revoke/404 check, event orders, reports/buyers (no email PII), needs-review view, and support inbox reply/`IN_PROGRESS`/`RESOLVED`.
- **Journey 3 (`SCANNER`) — PASSED (`ebb93189-462b-4551-8eae-0f8a634a6921`):** Verified role-aware `Scanner` link, `/scanner` window badges, single-event lookup, QR PNG image upload (`VALID`), and manual outcomes (`ALREADY_USED`, `INVALID`, `WRONG_EVENT`, `NOT_ELIGIBLE` outside window, `404` + `NOT_ASSIGNED`).
- **Journey 4 (`SUPER_ADMIN`) — PASSED (`78178d84-732d-4677-93a9-65067f7e0392`):** Verified `/admin/organizations` listing/filters, `Suspend` propagating across org overview/events/edit/scanners + `409 ORGANIZATION_SUSPENDED` checkout block while preserving `VALID` check-in (`FR-ADMIN-06`), and `Reactivate` restoration.
- **Recorded Observations & Gaps:** Documented in [ACCEPTANCE_REPORT.md](file:///c:/Users/raora/OneDrive/Desktop/Eventora-fulstack/docs/ACCEPTANCE_REPORT.md) (`0` critical/high bugs; minor stale `from` redirect on multi-account sign-out/sign-in, table clipping/DPI drawer collapse at `~853px` CSS, raw scan-result enum pills, and unchecked `REVIEW_REQUIRED` / physical webcam / live JazzCash flows).

### Baseline Docs Inspected
- `docs/01-requirements (1).md` (v1.1)
- `docs/02-architecture-v1.7.md` (v1.7)
- `docs/03-database (3).md` (v1.1.1)
- `docs/03-database (1).sql` (v1.1)
- `docs/04-api (1).md` (v1.1)
- `docs/04-api-review.md`
- `docs/stitch_eventora_saas_design_system (10).zip` (37 HTML screen mockups)

### Build Plan (per `04-api.md` §25 & `02-architecture.md` §19)
1. **Phase 1 (Done):** Project Foundation & Environment Setup
2. **Phase 2 (Done — Backend & Auth Frontend):** Database Migrations M01–M02 + `mail`, `users`, `auth` + Auth Frontend UI (`frontend/src/features/auth/`)
3. **Phase 3 (Done — Backend & Frontend):** Database Migrations M03–M04 + `organizations`, `notifications`, `admin` (Super Admin org moderation) + Org/Notifications/Admin Frontend UIs
4. **Phase 4 (Done — Backend & Frontend):** Database Migration M05 (`events`, `ticket_types`, `eventora_app` `DELETE` grants) + `EventsModule` + public `/events` & org event/ticket management UIs + `/public/organizations/:slug` & `/admin/organizations` `eventsCount` wiring
5. **Phase 5 (Done — Backend & Frontend):** Database Migration M06 (`orders`, `order_items`, `order_attendees`) + `OrdersModule` + Customer Checkout (`/events/:eventId/checkout`) & My Orders (`/orders`, `/orders/:orderId`) UIs
6. **Phase 6 (Done — Backend & Frontend):** Database Migration M07 + `payments` (`MockProvider`), `tickets` (QR issuance & event cancellation)
7. **Phase 7 (Done — Backend & Frontend):** Database Migration M08 + `checkin` (scanner assignments & atomic scan)
8. **Phase 8 (Done — Backend & Frontend):** Database M09 schema (`order_refunds` created in M07) + reconciliation hardening + review-required resolution + `reports`
9. **Phase 9 (Done — Backend & Frontend):** Database Migration M10 + `support` chat + `admin` (Super Admin audited complete + seed scripts)
10. **Phase 10 (Code & Mocked/E2E Verified — Live Sandbox Pending):** `JazzCashProvider` (`PAYMENT_PROVIDER=jazzcash`), `/payments/jazzcash/ipn` & `/payments/jazzcash/return`, customer payment-return / closed-without-payment UIs; live sandbox calls & V1–V8 external verification blocked until sandbox credentials are provisioned

### Finalized Decisions & Remaining Gaps
- **C-1 (Finalized):** Re-registering an existing email (including `PENDING_VERIFICATION`) returns `409 EMAIL_TAKEN`; OTP resend uses `POST /auth/email/resend`.
- **Deferred items from Checkpoint 1 review:** `M-3` (`AppThrottlerGuard` wired after `JwtAuthGuard`) resolved in Checkpoint 3 Stage 3B; `L-2` (Nest starter boilerplate cleanup) deferred to Checkpoint 4.
- **JazzCash V1–V8 (`02 §20.2`):** `JazzCashProvider` implements the public Hosted Checkout v1.1 (`DoTransaction`) & `PaymentInquiry/Inquire` contract behind `PaymentProvider`, verified via unit tests (mocked HTTP) and PostgreSQL E2E tests (`eventora_test`), and fails closed (`503 PAYMENT_PROVIDER_UNAVAILABLE`) when `JAZZCASH_MERCHANT_ID`, `JAZZCASH_PASSWORD`, or `JAZZCASH_INTEGRITY_SALT` are missing. `MockPaymentProvider` remains `PAYMENT_PROVIDER=mock` default in dev/tests. Live sandbox testing and official vendor verification of `V1`–`V8` (payload parameter set, timestamp timezone, response codes, hash ordering, inquiry endpoint/fields) remain blocked until merchant portal sandbox credentials are available.
- **PostgreSQL 19.0 & CLI tools:** `psql (PostgreSQL) 19.0` and `pg_dump (PostgreSQL) 19.0` are installed and verified; `eventora` and `eventora_test` run with split `eventora_owner`/`eventora_app` roles.
- **`05-ui-pages.md`:** Not present as a markdown file in `docs/`, though `stitch_eventora_saas_design_system (10).zip` provides HTML screen references.
