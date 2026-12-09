# Eventora — Engineering Agent Guide (`AGENTS.md`)

## Authoritative Baseline Documents

Read and follow the approved baseline documents in `docs/`:

1. `docs/01-requirements (1).md` (v1.1) — Product behavior, scope, and business rules.
2. `docs/02-architecture-v1.7.md` (v1.7) — Module boundaries, one-way dependencies, state machines (§7), locking & integrity rules (§8), security baseline (§12).
3. `docs/03-database (3).md` (v1.1.1) & `docs/03-database (1).sql` (v1.1) — Canonical PostgreSQL schema, constraints, triggers, migration plan (§13).
4. `docs/04-api (1).md` (v1.1) & `docs/04-api-review.md` — HTTP contract, DTOs, error codes (§19), rate limits (§20).
5. `docs/PROGRESS.md` — Current build phase, implemented components, and open decisions.

## Non-Negotiable Architectural Rules

- **Modular Monolith, One-Way Dependencies:**
  - `common` ← all modules
  - `mail` → `common`
  - `users` → `common`
  - `auth` → `users`, `mail`
  - `organizations` → `users`
  - `notifications` → `organizations`, `users`
  - `events` → `organizations`, `notifications`
  - `orders` → `events`, `notifications`
  - `tickets` → `orders`, `events`, `notifications`
  - `payments` → `orders`, `tickets`, `events`, `notifications`
  - `checkin` → `tickets`, `events`, `organizations`, `users`, `notifications`
  - `support` → `organizations`, `orders`, `payments`, `users`
  - `admin` → `organizations`, `users`
  - `reports` → `events`, `orders`, `tickets`
  - Never introduce circular imports or `forwardRef`.
- **Database Integrity:**
  - `synchronize` is ALWAYS `false`.
  - Write TypeORM migrations manually using `03-database (1).sql` (M01–M10). Never use `migration:generate`.
  - Lock order: `(1) event` → `(2) payment` → `(3) order` → `(4) ticket_type` → `(5) ticket`.
  - Cross-module transactions: only the orchestrating service opens the transaction and passes `manager?: EntityManager` to other services.
  - Never hold a DB transaction open during external HTTP/SMTP calls.
- **API & Security:**
  - Global prefix `/api/v1`; success envelope `{ data, meta? }`; error envelope `{ statusCode, error, message, details? }`.
  - `ValidationPipe` with `whitelist: true` and `forbidNonWhitelisted: true` on bodies and queries; reject malformed UUIDs with `400 VALIDATION_FAILED`.
  - Never expose `reviewReason` to customers or `sold`/`quantity` on public endpoints.
  - Refresh cookie: `eventora_refresh`, `HttpOnly`, `SameSite=Lax`, `Path=/api/v1/auth`, `Secure` in production; validate `Origin` on refresh/logout.
- **Scope Guardrails:**
  - Do NOT implement Phase 2 excluded features (`01-requirements` §4.2, `02-architecture` §18).
  - Do NOT silently invent product/business decisions. Document gaps and request approval for material product changes.
