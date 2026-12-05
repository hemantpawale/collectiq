# Solvance — Production Readiness & Parity Audit

**Audit Date:** 2026-12-05  
**Target Environment Audited (Our App):** `https://collectiq-kx6d.onrender.com/` (Super Admin role, desktop `1440x900`/`1280x800` & mobile `375x812`)  
**Reference Environment (`https://anv.smartdcm.app/`):** **Blocked / Unreachable** (`net::ERR_CONNECTION_TIMED_OUT` on both `/admin/login` and `/` root — screenshot proof archived at `docs/parity/reference/final_step_6.png`). Because the reference server could not be reached, no unvisited reference screens or speculative rules are fabricated below; all Phase 2 findings come directly from exhaustive live inspection of our app (`35` sidebar routes + `/login` + `/my-employees` + Softphone + TopBar).

---

## Phase 1 — Reference App Crawl (`https://anv.smartdcm.app/`)

- **Status:** **Not Accessible (`net::ERR_CONNECTION_TIMED_OUT`)**
- **Observed Result:** Three navigation attempts (`https://anv.smartdcm.app/admin/login` x2 and `https://anv.smartdcm.app/` x1) timed out after `10,000ms` with `0` interactive DOM elements rendered.
- **Evidence:** `docs/parity/reference/final_step_6.png`.

---

## Phase 2 — Our App Audit (`https://collectiq-kx6d.onrender.com/`)

### Cold-Start & Page Latency (`> 2s`)
| Route | Observed Settle Time | Notes |
|---|---:|---|
| `/login` | 3,845 ms | Cold start HTTP 200; renders Email, Password, Sign in |
| `/portfolio-settings/data-visibility` | 3,790 ms | Matrix table renders after load |
| `/auto-allocation` | 2,244 ms | Renders header + create button only (blank body when empty) |
| `/subscription-plans` | 2,181 ms | Renders 3 plans (`Starter`, `Growth`, `Enterprise`) |
| `/smart-obd` | 2,147 ms | Auto-expands Softphone on entry (occludes `Dial Now` / `Refresh Queue`) |
| `/portfolio-settings/manual-format` | 2,101 ms | Schema column builder |

### Screen-by-Screen Status Matrix

| Section | Screen & Route | Status | Defects / Observations |
|---|---|---|---|
| Auth | `/login` | **Partial** | Cold-start has no warm/cold-start notice; exposes Quick-Fill Super Admin button in production |
| Overview | Dashboard `/` | **OK** | KPI cards (`PTP`, `CBK`, `BPTP`, `LPTP`), 8 filters, `Today`/`30d`, `Chart`/`Grid`, Activity Feed, Leaderboard |
| Overview | Analysis `/analysis` | **Partial** | `Hourly Call & PTP Velocity` chart container renders blank white box with no empty-state text |
| Overview | Search AC `/search-ac` | **OK** | Clean search + empty state |
| Overview | Search CR `/search-cr` | **OK** | Clean search + empty state |
| Overview | Allocations `/allocations` | **OK** | Portfolio/Date filters, Agent/FOS dropdowns, bulk assign, column picker |
| Smart Suite | Smart Rewards `/smart-rewards` | **Partial** | Blank white body below header/buttons when empty |
| Smart Suite | SmartRMI `/smart-rmi` | **Partial** | Blank white body below header/buttons when empty |
| Smart Suite | Assessment `/assessment` | **Partial** | Blank white body below header/buttons when empty |
| Smart Suite | Milestone `/milestone` | **Partial** | Blank white body below header/buttons when empty |
| Smart Suite | SmartOBD `/smart-obd` | **Partial** | Auto-expands floating Softphone widget, overlapping primary buttons (`Dial Now` / `Refresh Queue`) |
| Portfolio Settings | All 13 Submenus (`/portfolio-settings/*`) | **OK** | Set DP Codes, Excel to CSV Tool, Create Portfolio wizard, Set Values, Transfer, List, Revert Policy, Random Allocation, Shuffle/Revert, Archive, Data Visibility, Campaign Format, Manual Format |
| Operations | Field Work `/field-work` | **Broken** | CARTO basemap tiles return `"API KEY REQUIRED carto.com/basemaps/apikey"`; lacks FOS visit summary & list fallback |
| Operations | Tasks `/tasks` | **OK** | Kanban + List view, 4 stages |
| Operations | Payments `/payments` | **Broken / Mock Data** | `Collection vs Target` chart renders hardcoded/mocked Week 1-5 bar values even when 0 payment receipts exist; missing Add Payment Receipt modal |
| Operations | Call Logs `/call-logs` | **Partial** | Previously played 440Hz stub WAV on missed/unrecorded calls, defaulted `PTP` disposition on unanswered calls, and forced 5-char compulsory remark |
| Operations | Supervisor Board `/supervisor-board` | **OK** | Live Calls & SIP Endpoint health (`Registered` previously showed fake seed) |
| Operations | Reports `/reports` | **OK** | Multi-dataset selector + CSV/XLSX/PDF export |
| Operations | History `/history` | **Partial** | Activity list renders a blank strip instead of a clean EmptyState when empty |
| System | Voice Credits `/voice-credits` | **OK** | Live VOBIZ balance (`₹524.80`), 30 live VOBIZ transactions, threshold, exports |
| System | Telephony Settings `/telephony-settings` | **Partial** | Exposed dev `Simulate Incoming` / `Simulate Missed` buttons; lacked Call Doctor end-to-end diagnostics |
| System | Auto Allocation `/auto-allocation` | **Partial** | Blank body below header when empty |
| System | Subscription Plans `/subscription-plans` | **OK** | 3 active tiers with create/modify/delete |
| System | Administration `/administration` | **OK** | Agency list, onboarding modal, DID assignment |
| Account | My Employees `/my-employees` | **OK** | Role guard works correctly |
| Global | Softphone Widget | **Broken (Pre-Fix)** | Stuck in `Connecting` with continuous `sip.Transport | WebSocket error occurred.` (`:8089/ws` closed) + compulsory 5-char wrap-up modal blocking Dashboard on login |
| Global | TopBar Popovers | **Partial** | Notifications, Agent Status, Screen Shares, Active Calls, Connected Devices, Profile popovers do not close on `Escape` or route change |
| Global | Mobile `375x812` | **Partial** | Floating Softphone FAB overlaps bottom-right KPI / actions on narrow viewports |

---

## Phase 3 — Gap Matrix & Fix Plan (Prioritized P0 -> P1 -> P2)

| # | Area / Defect | Our Status | Root Cause | Fix Plan | Priority |
|---|---|---|---|---|---|
| 1 | WebRTC Softphone stuck in `Connecting` + `8089/ws` WS errors | Broken | `sipClient.ts` used `sip.js` pointing at closed `wss://registrar.vobiz.ai:8089/ws` + fake seeded `vobiz-ep-01` credentials | Replace with official `vobiz-webrtc-sdk` over `wss://registrar.vobiz.ai:5063`, real VOBIZ endpoints, and bidirectional `<Dial><Number>` VobizXML bridge | **P0** |
| 2 | 440Hz stub WAV playback & unvalidated recordings | Broken | `generateSilentWavBuffer()` in `routes.ts` served 440Hz sine tone; `MockProvider` faked call states with `setTimeout` | Remove `generateSilentWavBuffer`, `OscillatorNode`, `MockProvider` timers & `simulate-incoming`; implement `recordingService.ts` validation + HTTP 206 streaming + Call Doctor diagnostics | **P0** |
| 3 | Fake `PTP` default + compulsory 5-char wrap-up blocking Dashboard on login | Broken | `SoftphoneWidget` defaulted `wrapDisp='PTP'` and enforced `notes.length >= 5`; backend enforced `min(5)` | Make disposition start blank (or match `NO_ANSWER`/`BUSY`), make remarks optional, add `Skip` button, compute `talkSeconds = answeredAt -> endedAt` | **P0** |
| 4 | Field Work map broken tiles (`API KEY REQUIRED carto.com`) | Broken | Leaflet tile layer referenced blocked CARTO basemap requiring API key | Switch basemap to OpenStreetMap standard tiles (`tile.openstreetmap.org`) + FOS visits/metrics summary panel | **P0** |
| 5 | Payments chart shows fake Week 1-5 hardcoded data | Broken | `PaymentsPage.tsx` used static hardcoded chart arrays instead of live `/api/payments` monthly/weekly data | Compute `Collection vs Target` chart directly from real `payments` & `accounts` DB totals, show honest empty state when 0 receipts, add `+ Record Payment` modal | **P0** |
| 6 | Module pages (`Smart Rewards`, `SmartRMI`, `Assessment`, `Milestone`, `Auto Allocation`) & `History` blank body when empty | Partial | Pages didn't render `EmptyState` or items grid cleanly when 0 rows existed | Add clean `EmptyState` / structured list view + KPI summary on all module pages & `History` | **P1** |
| 7 | `Analysis` chart renders blank box when 0 calls/DPD data | Partial | Empty data array rendered unlabelled empty `<ResponsiveContainer>` box | Show clean empty state overlay/message inside empty chart cards | **P1** |
| 8 | TopBar popovers don't dismiss on `Escape`, outside click, or route navigation | Partial | Missing `Escape` keydown listener, outside-click ref handler, and `location.pathname` close effect | Add Escape/outside-click/route-change auto-close in `TopBar.tsx` | **P1** |
| 9 | SmartOBD auto-opens Softphone overlapping CTA buttons + Mobile `375x812` overlap | Partial | `SmartObdPage` forced `setSoftphoneOpen(true)` on mount; bottom-right Softphone button lacked bottom scroll padding on main container | Only open Softphone on explicit click/dial in SmartOBD, add responsive bottom padding & compact Softphone positioning on mobile (`<=640px`) | **P1** |
| 10 | Render cold-start visibility + Login quick-fill exposure in production | Partial | Backend `/api/auth/login` or Render wake delay had no subtle cold-start banner if >1.5s; Quick-Fill exposed without dev guard | Add non-blocking waking-up helper message after 1.5s on Login & only show Quick-Fill in dev/demo when explicitly enabled | **P2** |
