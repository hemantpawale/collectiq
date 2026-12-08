# Solvance — Smart Recovery & Contact-Center Management Platform

Solvance is a full-stack, real-time collections and contact-center admin platform built with React 18, TypeScript, Tailwind CSS, Recharts, TanStack Table, Zustand, Leaflet, and an Express + Socket.IO backend.

## Demo Credentials
- **Admin**: `admin@demo.com` / `Demo@12345`
- **Manager**: `manager@demo.com` / `Demo@12345`
- **Agent**: `agent@demo.com` / `Demo@12345`
- **FOS**: `fos@demo.com` / `Demo@12345`

## Setup & Scripts
1. Copy `.env.example` to `.env` (optional; defaults work out of the box for local dev).
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run both client (`http://localhost:5173`) and server (`http://localhost:4000`):
   ```bash
   npm run dev
   ```
4. Build for production:
   ```bash
   npm run build
   ```
5. Run unit tests & lint:
   ```bash
   npm test
   npm run lint
   ```
6. Run Playwright smoke test (with `npm run dev` running):
   ```bash
   npm run test:e2e
   ```

## Architecture
- `server/src/data/mockDb.ts`: Seeded repository (`IDataRepository`) with 220 accounts, 20 agents, 5 FOS, DP code flows/vintage, tasks, payments, and history. Designed to be swapped for a SQL/ORM repository.
- `server/src/socket/realtime.ts`: Socket.IO emitter pushing live KPI ticks, activity feed items, leaderboard updates, FOS GPS coordinates, and top-bar badge counts.
- `src/features/`: Modular feature pages (`dashboard`, `allocations`, `field-work`, `tasks`, `payments`, `reports`, `history`, `admin`, `modules`).

## Telephony (Vobiz)
Solvance integrates Vobiz cloud telephony via a swappable `TelephonyProvider` (`TELEPHONY_PROVIDER=mock|vobiz`) and browser WebRTC (`sip.js` over WSS):
- **Mock Mode (default)**: Zero credentials required; simulates outbound/inbound calls, ringing, hold, transfer, recordings, missed calls, and supervisor controls.
- **Vobiz Mode**: Set `TELEPHONY_PROVIDER=vobiz`, `VOBIZ_AUTH_ID`, `VOBIZ_AUTH_TOKEN`, `VOBIZ_CALLER_ID`, `VOBIZ_WEBHOOK_SECRET`, and `PUBLIC_BASE_URL`. See [vobiz-integration.md](docs/vobiz-integration.md) and [vobiz-go-live-checklist.md](docs/vobiz-go-live-checklist.md).
- **Compliance Notice**: Default calling-hours windows (IST), daily attempt caps, DND/NDNC scrubbing, and call-recording consent prompts are configurable by admins in **Telephony Settings** and **should be reviewed with a qualified compliance or legal advisor** before production use.

## Reset and Seed Data
Solvance stores its persisted data in `server/data/collectiq-db.json` (git-ignored). Use these scripts for safe backup, reset, and deterministic fresh seeding:
- `npm run db:backup` — Copies `server/data/collectiq-db.json` to `backups/collectiq-db-<timestamp>.json`.
- `npm run db:reset:fresh` — Prompts to type `RESET` (refuses when `NODE_ENV=production` unless `ALLOW_DESTRUCTIVE_RESET=true`). Deletes **only** business data (accounts, calls, payments, PTPs, tasks, history) while preserving users, roles, Vobiz settings, encrypted endpoints, webhook secrets, and theme settings.
- `npm run db:seed:fresh` — Seeds **300 accounts** across 5 portfolios/buckets/campaigns, 20 agents, 5 FOS, 5 TCLs, 30 days of history, and non-zero Today KPIs. Pass `--small` for 30 accounts or `--seed=<number>` for a deterministic seed.

### Demo Logins (Password: `Demo@12345`)
- **Admin**: `admin@demo.com` (Aarav Mehta)
- **Manager**: `manager@demo.com` (Priya Sharma), `manager2@demo.com`, `manager3@demo.com`
- **Agent**: `agent@demo.com` (Rohan Verma)
- **FOS**: `fos@demo.com` (Vikram Singh)

### Test Accounts (Safe for Live Vobiz Calls)
All 300 demo customers use non-routable fake numbers (`+910000000001`–`+910000000300`). Set `TEST_PHONE_1` and `TEST_PHONE_2` in `server/.env` to assign your real mobile numbers to `AC-TEST-001` and `AC-TEST-002`. In `vobiz` mode, the dial allow-list guard blocks calling any non-test number until disabled in **Telephony Settings**.

## Field Work Visit Feedback & Exports
- **Roles**:
  - **Super Admin**: Full read + export across all agencies.
  - **Agency Admin / Admin**: Full read + filter + detail + CSV/XLSX export scoped strictly to their own `agencyId` (cross-agency IDs return `404`).
  - **Employee / FOS**: Submit visit feedback (with offline draft + idempotency key, optional max-5MB EXIF-stripped photo, and GPS coordinates) and edit own visits within 24 hours. Blocked (`403`) from `/api/agency/*` dashboard and exports.
- **Endpoints** (OpenAPI spec at `GET /api/docs/field-work.json`):
  - Employee: `GET /api/field-visits/my-allocations`, `POST /api/field-visits`, `PATCH /api/field-visits/:id`, `POST /api/field-visits/photos/upload-url`, `PUT /api/field-visits/photos/upload/:uploadId`, `GET /api/field-visits/photos/file/:token`
  - Agency: `GET /api/agency/field-visits`, `GET /api/agency/field-visits/:id`, `POST /api/agency/field-visits/:id/reveal-phone`, `GET /api/agency/field-work/summary`, `GET /api/agency/customers/:id/field-history`, `GET /api/agency/field-visits/export?format=csv|xlsx`, `GET /api/agency/exports`, `GET /api/agency/exports/:job_id`, `GET /api/agency/exports/:job_id/download`
- **Export Format**:
  - 19 ordered columns (`Visit ID` → `Submitted At`), masked customer phones by default, formula-injection escaping (`= + - @ \t \r`).
  - CSV: UTF-8 with BOM + RFC 4180 quoting. XLSX: Streaming `ExcelJS` workbook with bold frozen header, auto-filter, real Excel dates, numeric amounts, and `"Summary"` sheet. Sync ≤ 10,000 rows; async `202` job > 10,000 rows (7-day private retention, 10 exports/user/hour rate limit).
- **Environment Variables**:
  - `VITE_CARTO_API_KEY`: Optional Carto basemap key; defaults to OpenStreetMap tiles (`tile.openstreetmap.org`) with zero watermarks.
  - `FIELD_PRIVATE_STORAGE_DIR`: Optional directory for private photo & export storage (defaults to `server/data/private-field-storage`).
  - `FIELD_EXPORT_SYNC_LIMIT`: Optional sync export threshold (default `10000`).
- **Demo Seed**: Run `npm run db:seed:fieldwork` (or `POST /api/agency/field-work/seed-demo` as Super Admin) to seed 3 agencies, 10 FOS officers, and 210 visits.
