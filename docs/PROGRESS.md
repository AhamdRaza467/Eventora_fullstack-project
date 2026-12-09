# Eventora — Implementation Progress

## Current Phase: Phase 2 — Checkpoint 3 Stage 3A Complete (Design Review Required Before Stage 3B)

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
2. **Phase 2 (In Progress — Checkpoint 3 Stage 3A Done; Design Review Pending Before Stage 3B):** Database Migrations M01–M02 + `mail`, `users`, `auth`
3. **Phase 3:** Database Migrations M03–M04 + `organizations`, `notifications`
4. **Phase 4:** Database Migration M05 + `events` & `ticket_types` *(must include `GRANT DELETE ON events, ticket_types TO eventora_app` per M11)*
5. **Phase 5:** Database Migration M06 + `orders` (checkout)
6. **Phase 6:** Database Migration M07 + `payments` (`MockProvider`), `tickets` (QR issuance & event cancellation)
7. **Phase 7:** Database Migration M08 + `checkin` (scanner assignments & atomic scan)
8. **Phase 8:** Database Migration M09 + reconciliation job & review-required resolution + `reports`
9. **Phase 9:** Database Migration M10 + `support` chat + `admin` (Super Admin) + seed scripts
10. **Phase 10:** JazzCash Sandbox Provider (once V1–V8 are verified) & Frontend feature UIs

### Finalized Decisions & Remaining Gaps
- **C-1 (Finalized):** Re-registering an existing email (including `PENDING_VERIFICATION`) returns `409 EMAIL_TAKEN`; OTP resend uses `POST /auth/email/resend`.
- **Deferred items from Checkpoint 1 review:** `M-3` (user-aware `AppThrottlerGuard`) deferred to Checkpoint 3 alongside `JwtAuthGuard`; `L-2` (Nest starter boilerplate cleanup) deferred to Checkpoint 4.
- **JazzCash V1–V8 (`02 §20.2`):** Pending verification against official JazzCash documentation/sandbox. `MockProvider` will be used until verified.
- **PostgreSQL 19.0 & CLI tools:** `psql (PostgreSQL) 19.0` and `pg_dump (PostgreSQL) 19.0` are installed and verified; `eventora` and `eventora_test` run with split `eventora_owner`/`eventora_app` roles.
- **`05-ui-pages.md`:** Not present as a markdown file in `docs/`, though `stitch_eventora_saas_design_system (10).zip` provides HTML screen references.
