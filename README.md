# KMUTT Event Registration & Attendance System

Campus Event Registration & Attendance System for KMUTT student activity events (clubs / faculties).  
Built for **CPE 334 Software Engineering** — Group `EN-050_P3` (Yotsapoom Liupolvanish `67070503493` & Yoswat Amornvitkijvecha `67070503494`).

- **Releases:** `v0.1.0` (Sprint 1 baseline) · `v0.2.0` (Sprint 2 complete) · `v0.3.0-rc.1` (Deliverable 2 Candidate with `F-14`) · `v0.3.1` (Lab 7 `BR-02` 15-min cutoff, CR #64) · **`v1.0.0`** (Final integrated Sprints 1–3 release: `F-01`–`F-17` complete)
- **Live Cloud Run Deployment:** https://sd74cc9ff-4d7hbszvwq-as.a.run.app (`/api/health` and `/api/ready`)
- **Engineering Contracts & Sprint Plans:** [`docs/sprints/plan.md`](docs/sprints/plan.md), [`docs/sprints/sprint-2/README.md`](docs/sprints/sprint-2/README.md), [`docs/sprints/sprint-3/README.md`](docs/sprints/sprint-3/README.md)

---

## Quickstart Setup Guide (NFR-08)

Follow these steps to run the application locally from a fresh clone in ≤ 15 minutes:

### 1. Prerequisites
- **Node.js**: v20 or v22+
- **npm**: v10+
- **Docker & Docker Compose**: installed and running

### 2. Setup Environment
```bash
cp .env.example .env
```
Ensure `.env` contains valid configurations (defaults in `.env.example` are preconfigured for local Docker PostgreSQL).

### 3. Start Database Containers
Start the local PostgreSQL 16 databases for application and test runs:
```bash
docker-compose up -d db db_test
```
- App Database: `localhost:5432` (`events`)
- Test Database: `localhost:5433` (`events_test`)

### 4. Install Dependencies
```bash
npm install
```

### 5. Run Database Migrations & Deterministic Seed
Apply Prisma migrations and populate initial seeded data (accounts and demo events):
```bash
npm run db:migrate
npm run db:seed
```

### 6. Run the Application
Start the API backend (`:3000`) and the frontend client (`:5173`):
```bash
npm run dev
```

Visit [http://localhost:5173](http://localhost:5173) in your browser.  
Health check endpoint: [http://localhost:3000/api/health](http://localhost:3000/api/health)

---

## Seeded Demo Accounts (SDS C.2.3)

All seed accounts use the password defined in `SEED_DEMO_PASSWORD` in your `.env` (default: `local-demo-only`).

| Role | Email | Display Name | Student No | Notes |
|---|---|---|---|---|
| `ORGANIZER` | `org1@demo.kmutt.test` | Organizer One | — | Owns demo events `E-01`–`E-04`, `E-06` (DRAFT), `E-07` (check-in window), `E-08` (CANCELLED), `E-09` (COMPLETED summary) |
| `ORGANIZER` | `org2@demo.kmutt.test` | Organizer Two | — | Owns demo event `E-05` |
| `STUDENT` | `stu1@demo.kmutt.test` | Student One | `65000001` | Primary student test account (registered on `E-07`, attended `E-09`) |
| `STUDENT` | `stu2@demo.kmutt.test` | Student Two | `65000002` | Pre-registered on `E-05`, `E-07`, absent on `E-09` |
| `STUDENT` | `stu3@demo.kmutt.test` | Student Three | `65000003` | `CANCELLED_BY_EVENT` on `E-08`, self-cancelled on `E-09` |
| `STUDENT` | `stu4@demo.kmutt.test` | Student Four | `65000004` | Auxiliary student test account |

---

## Automated Tests & Deployment

Run the full automated suite (unit + PostgreSQL 16 API/DB integration — **35 test files, 137 tests** in `v1.0.0`, plus **4 Playwright E2E specs** in `e2e/`):

```bash
# Build server TypeScript + client Vite bundle
npm run build

# Run all unit and API/DB integration tests
npm test

# Run unit tests only (no database required)
npm run test:unit

# Run API & database integration tests
npm run test:api

# Install isolated Playwright & autocannon harness and run E2E suite
npm --prefix e2e install
npm --prefix e2e run install:browsers
E2E_BASE_URL=http://localhost:3000 npm run test:e2e

# Isolated NFR-07 load test (200 [LOAD-TEST] events, 5 000 registrations, 20 concurrent users) + cleanup
npx tsx server/scripts/load-seed.ts
LOAD_BASE_URL=http://localhost:3000 node e2e/scripts/load-test.mjs
npx tsx server/scripts/load-cleanup.ts

# Build production multi-stage Docker container
docker build --build-arg APP_VERSION=v1.0.0 --build-arg GIT_COMMIT=$(git rev-parse HEAD) -t kmutt-events:local .
```

Production deployments to Google Cloud Run (`asia-southeast1`, service `sd74cc9ff`) run automatically via [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) on pushes to `main` (Workload Identity Federation, Artifact Registry push, Cloud Run Job `prisma migrate deploy`, Cloud Run traffic rollout, and `deploy/smoke_test.py`).

---

## Project Structure

```
├── client/                 # React SPA (Vite, React Router, TanStack Query)
├── server/                 # Express modular monolith API
│   ├── prisma/             # Prisma schema, migrations, seed script
│   ├── src/
│   │   ├── app.ts          # Express app factory & health endpoint
│   │   ├── index.ts        # Server entry point
│   │   ├── lib/            # clock, config, errors, prisma
│   │   └── middleware/     # errorHandler, auth, roles
│   └── test/               # Vitest unit and API test suites
├── docs/                   # Architectural & sprint specifications
└── docker-compose.yml      # Local PostgreSQL services
```
