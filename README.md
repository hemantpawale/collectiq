# CollectIQ — Debt Collection & Contact-Center Management Platform

CollectIQ is a full-stack, real-time collections and contact-center admin platform built with React 18, TypeScript, Tailwind CSS, Recharts, TanStack Table, Zustand, Leaflet, and an Express + Socket.IO backend.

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
CollectIQ integrates Vobiz cloud telephony via a swappable `TelephonyProvider` (`TELEPHONY_PROVIDER=mock|vobiz`) and browser WebRTC (`sip.js` over WSS):
- **Mock Mode (default)**: Zero credentials required; simulates outbound/inbound calls, ringing, hold, transfer, recordings, missed calls, and supervisor controls.
- **Vobiz Mode**: Set `TELEPHONY_PROVIDER=vobiz`, `VOBIZ_AUTH_ID`, `VOBIZ_AUTH_TOKEN`, `VOBIZ_CALLER_ID`, `VOBIZ_WEBHOOK_SECRET`, and `PUBLIC_BASE_URL`. See [vobiz-integration.md](docs/vobiz-integration.md) and [vobiz-go-live-checklist.md](docs/vobiz-go-live-checklist.md).
- **Compliance Notice**: Default calling-hours windows (IST), daily attempt caps, DND/NDNC scrubbing, and call-recording consent prompts are configurable by admins in **Telephony Settings** and **should be reviewed with a qualified compliance or legal advisor** before production use.
