# Eventora

Secure Event Ticketing & QR-Based Verification System (MVP).

## Tech Stack

- **Backend:** Node.js + NestJS + TypeScript, PostgreSQL, TypeORM (migrations only, `synchronize: false`), Swagger, Jest + Supertest
- **Frontend:** React + Vite + TypeScript, CSS Modules, React Router, TanStack Query, Axios, react-hook-form + zod, `qrcode`, `html5-qrcode`
- **Payments:** `PaymentProvider` interface with `MockProvider` (dev/tests) and `JazzCashProvider` (sandbox)

## Repository Structure

```text
Eventora-fulstack/
  AGENTS.md           # Engineering rules & baseline constraints
  README.md           # Project overview & setup guide
  docs/               # Approved requirements, architecture, DB design, API contract, progress
  backend/            # NestJS modular monolith API & TypeORM migrations
  frontend/           # React + Vite SPA
```

## Prerequisites

- Node.js (v20+ LTS recommended; tested with v24.14.0) & npm
- PostgreSQL 14+ (local service or Docker; ensure `psql` / `pg_dump` CLI tools are installed for manual SQL inspection and schema drift checks)

## Local Setup (Foundation)

1. **PostgreSQL databases & roles** (run once with a PostgreSQL superuser):
   - Create `eventora` (dev) and `eventora_test` (e2e tests) databases.
   - Optionally create `eventora_owner` (migrations) and `eventora_app` (least-privilege runtime role) per `docs/03-database (3).md` §10.
2. **Backend:**
   ```bash
   cd backend
   cp .env.example .env   # fill in DATABASE_URL and secrets
   npm install
   npm run start:dev
   ```
   - API base path: `http://localhost:3000/api/v1`
   - Health check: `GET http://localhost:3000/api/v1/health`
   - Swagger (non-production): `http://localhost:3000/api/docs`
3. **Frontend:**
   ```bash
   cd frontend
   cp .env.example .env
   npm install
   npm run dev
   ```
   - Vite dev server proxies `/api` requests to `http://localhost:3000` so cookies stay same-origin.

## Development Rules

- **Migrations only:** Never set `synchronize: true` or use `typeorm migration:generate` against the custom PostgreSQL constraints/triggers. Write migrations manually in `backend/src/database/migrations/`.
- **Modular Monolith:** Dependencies between backend modules are strictly one-way (`02-architecture-v1.7.md` §5). No circular imports or `forwardRef`.
- **No secrets in Git:** Never commit `.env` files, database passwords, JWT/OTP/QR secrets, or JazzCash integrity salts.
