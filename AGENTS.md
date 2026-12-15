# Eventora — Engineering Agent Guide (`AGENTS.md`)

## Authoritative Baseline Documents

Read and follow the approved baseline documents in `docs/`:

1. `docs/01-requirements (1).md` (v1.1) — Product behavior, scope, and business rules.
2. `docs/02-architecture-v1.7.md` (v1.7) — Module boundaries, one-way dependencies, state machines (§7), locking & integrity rules (§8), security baseline (§12).
3. `docs/03-database (3).md` (v1.1.1) & `docs/03-database (1).sql` (v1.1) — Canonical PostgreSQL schema, constraints, triggers, migration plan (§13).
4. `docs/04-api (1).md` (v1.1) & `docs/04-api-review.md` — HTTP contract, DTOs, error codes (§19), rate limits (§20).
5. `docs/PROGRESS.md` — Current build phase, implemented components, and open decisions.

Supporting evidence and local guidance:
- `docs/ACCEPTANCE_REPORT.md` — Recorded browser journeys, findings, and remaining acceptance gaps.
- `docs/CORE_INTEGRITY_AUDIT.md` (when present) — Transaction, payment, ticket, and check-in audit findings and remediation evidence.
- `README.md`, package manifests and lockfiles, source, tests, and Git history — Setup, installed tooling, and implementation evidence.
- `backend/AGENTS.md`, `backend/CLAUDE.md`, and relevant skills under `backend/.agents/skills/` or `backend/.claude/skills/` — Backend guidance. Check for applicable Antigravity/project rules before working in an area. Generic scaffold notes must be checked against the actual project; they do not authorize new integrations or override this agreement.

## Durable Working Agreement

- This is an existing, partially completed project inherited from Antigravity. Act as a senior full-stack implementation engineer under the external technical lead. Preserve working functionality and the approved architecture; do not restart, replace, or unnecessarily redesign it.
- Inspect Git status, existing changes, relevant code, documentation, plans, audit reports, instructions, and history before changing an area. After onboarding, keep inspection and verification scoped to the current task. Expand only when dependencies or findings require it; do not repeat repository-wide onboarding for each task. Preserve user changes, including untracked work; do not overwrite, revert, or reformat unrelated files.
- Use actual code and reproducible verification as evidence of implementation status. Historical progress and audit claims are not proof of current behavior. Approved baseline documents define intended behavior; report conflicts with code or other documents and seek the technical lead's decision for material product/business changes.
- Work on one focused task at a time. Investigate the root cause before fixing it. For complex changes, present a concise implementation plan and wait for approval. Implement only the approved scope; an inspection-only request authorizes no application changes.
- Preserve contextual role permissions, organization isolation, authentication, email verification, payment workflows, inventory rules, and QR validation. Prioritize backend authorization, tenant isolation, database integrity, transaction safety, and maintainability.
- Follow existing architecture, naming, and clean-code conventions. Avoid hardcoded workarounds, unnecessary dependencies, unrelated refactoring, and overengineering.
- After implementation, run relevant tests, builds, and verification checks. Distinguish checks executed now from historical results and untested assumptions; never claim functionality works without evidence. Inspect database-test setup before running it and verify the intended isolated test database.
- Never expose secrets. Do not perform destructive database operations, commit, push, deploy, or otherwise change Git history without explicit authorization, even where older baseline checklists include a commit step.
- Update existing documentation when meaningful decisions or milestones change; link to the authoritative rule instead of duplicating it. Keep communication concise and token-efficient. Stop at the requested checkpoint and wait for the next task.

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
