# Eventora — Implementation Progress

## Current Phase: Phase 3 Complete (M03–M04, Organizations, Notifications & Super Admin — Phase 4 Next)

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
4. **Phase 4 (Next):** Database Migration M05 + `events` & `ticket_types` *(must include `GRANT DELETE ON events, ticket_types TO eventora_app` per M11, plus wire `events` into `GET /public/organizations/:slug` & `eventsCount` on `GET /admin/organizations`)*
5. **Phase 5:** Database Migration M06 + `orders` (checkout)
6. **Phase 6:** Database Migration M07 + `payments` (`MockProvider`), `tickets` (QR issuance & event cancellation)
7. **Phase 7:** Database Migration M08 + `checkin` (scanner assignments & atomic scan)
8. **Phase 8:** Database Migration M09 + reconciliation job & review-required resolution + `reports`
9. **Phase 9:** Database Migration M10 + `support` chat + `admin` (Super Admin) + seed scripts
10. **Phase 10:** JazzCash Sandbox Provider (once V1–V8 are verified) & remaining Frontend feature UIs

### Finalized Decisions & Remaining Gaps
- **C-1 (Finalized):** Re-registering an existing email (including `PENDING_VERIFICATION`) returns `409 EMAIL_TAKEN`; OTP resend uses `POST /auth/email/resend`.
- **Deferred items from Checkpoint 1 review:** `M-3` (`AppThrottlerGuard` wired after `JwtAuthGuard`) resolved in Checkpoint 3 Stage 3B; `L-2` (Nest starter boilerplate cleanup) deferred to Checkpoint 4.
- **JazzCash V1–V8 (`02 §20.2`):** Pending verification against official JazzCash documentation/sandbox. `MockProvider` will be used until verified.
- **PostgreSQL 19.0 & CLI tools:** `psql (PostgreSQL) 19.0` and `pg_dump (PostgreSQL) 19.0` are installed and verified; `eventora` and `eventora_test` run with split `eventora_owner`/`eventora_app` roles.
- **`05-ui-pages.md`:** Not present as a markdown file in `docs/`, though `stitch_eventora_saas_design_system (10).zip` provides HTML screen references.
