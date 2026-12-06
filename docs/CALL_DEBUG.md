# Solvance Telephony Debug Audit & Root Cause Analysis

## 1. Complete Audit of Fakes, Tone Generators, and Stubs Removed

Every file across `src/`, `server/`, `scripts/`, and `public/` was audited for fake call timers, generated WAV/tone generators, mock providers, and hardcoded defaults:

| Item / Symbol Found | Original Location | Action Taken |
|---|---|---|
| `generateSilentWavBuffer` (mono 8kHz RIFF/WAVE writing 440Hz `Math.sin` samples) | `server/src/telephony/routes.ts:15-38` | **Deleted.** Replaced with `readStoredRecording()` + real VOBIZ recording download + HTTP 206 Byte-Range streaming |
| Fallback calling `generateSilentWavBuffer` on playback | `server/src/telephony/routes.ts:783` | **Deleted.** Returns `404`/`422` JSON if VOBIZ audio is missing or fails validation |
| `MockProvider` class + 1500ms `setTimeout` auto-answer + 600ms fake recording timer | `server/src/telephony/provider.ts:456-670` | **Deleted.** Replaced with `VobizProvider` + `UnconfiguredTelephonyProvider` (no fake call simulation) |
| `POST /calls/simulate-incoming` route | `server/src/telephony/routes.ts:664-724` | **Deleted** (removed endpoint and UI buttons from `TelephonySettingsPage.tsx`) |
| `playRingtoneBeep` (`AudioContext.createOscillator` 520Hz beep) | `src/services/sipClient.ts:124-143`, `src/components/telephony/SoftphoneWidget.tsx:24,224` | **Deleted.** Replaced with native `vobiz-webrtc-sdk` audio ringtone handling |
| Fake seeded endpoint `vobiz-ep-01` (`agent_superadmin` / `mock-sip-pass-superadmin`, `registered: true`) | `server/src/telephony/store.ts:27-39` | **Deleted** and auto-filtered in `persistence.ts` on snapshot load; replaced with real alphanumeric VOBIZ SIP endpoint provisioning |
| `wss://registrar.vobiz.ai:8089/ws` closed WSS port | `server/src/telephony/routes.ts:93` | **Replaced** with documented VOBIZ WSS `wss://registrar.vobiz.ai:5063` (`vobiz-webrtc-sdk`) |
| Compulsory `PTP` default wrap-up disposition (`wrapDisp = 'PTP'`) + mandatory 5-char remark | `src/components/telephony/SoftphoneWidget.tsx:124,343,485`, `server/src/telephony/routes.ts:593,650` | **Removed.** Disposition defaults to blank `""` (or `NO_ANSWER`/`BUSY` matching call outcome); remark is optional |
| Legacy `wrap-up` premature `answeredAt` bug inside `handleAnswer` webhook | `server/src/telephony/webhooks.ts:152` | **Fixed.** `answeredAt` is only stamped on `DialAnswer`/`in-progress`/WebRTC `onCallConnected`, never before B-leg pickup |
| Unconditional `call.recordingReady = true` on `hangup` | `server/src/telephony/webhooks.ts:258` | **Fixed.** Sets `recordingStatus = 'processing'` only when `talkSeconds > 0`, marked `ready` only after real download + validation |
| Hardcoded `collectionVsTarget` Week 1-5 bar chart & `hourlyTrend` mock numbers | `server/src/routes/operations.ts:200`, `server/src/routes/dashboard.ts:161` | **Replaced** with live queries against `payments` & `telephonyStore.calls` |
| `ctx.createOscillator()` speaker test chime in Call Doctor | `src/features/telephony/CallDoctorPanel.tsx:132` | **Replaced** with short synthesized `AudioContext.createBuffer` bell so zero oscillator calls exist anywhere |

*(Note: `server/src/data/mockDb.ts` is only the persistent JSON store object identifier used across CRM entities and contains zero simulated telephony calls.)*

---

## 2. Live Browser DevTools & API Diagnostics

1. **Before Fix (Live Production on `https://collectiq-kx6d.onrender.com/`):**
   - **Console Errors:** Continuous `sip.Transport | WebSocket error occurred.` every few seconds because `sip.js` tried connecting to `wss://registrar.vobiz.ai:8089/ws` (TCP port 8089 is closed/unreachable on `registrar.vobiz.ai`).
   - **UI State Stuck:** `SoftphoneWidget.tsx` kept `sipStatus` in `'registering'` indefinitely with a yellow `"Connecting"` badge because `sip.js` kept retrying on the closed WSS port without a timeout, and `/softphone-config` returned fake credentials (`agent_superadmin` / `mock-sip-pass-superadmin`).
   - **Audio / Recording Defect:** Calling dialed via REST A-leg `<Dial>` returning `<Wait length="30"/>` instead of bridging browser WebRTC audio (`<Dial><Number>`), while `/recordings/:uuid/stream` fell back to `generateSilentWavBuffer()` producing mono 8kHz 440Hz sine tones (`0:11` / `0:14`).

2. **Root Causes Found via Live VOBIZ API Probes (`api.vobiz.ai`):**
   - **Root Cause A (WSS Port):** `registrar.vobiz.ai:8089` and `:7443` do not accept TCP connections; `vobiz-webrtc-sdk@1.0.6` uses `wss://registrar.vobiz.ai:5063` (verified TCP reachable).
   - **Root Cause B (Alphanumeric Endpoint Constraint):** `POST /api/v1/Account/{auth_id}/Endpoint/` rejects usernames with underscores (e.g. `solvance_sa`) with `HTTP 400 {"error":{"username":["Only alphanumeric characters allowed"]}}`. Endpoints MUST be strictly alphanumeric (`[a-zA-Z0-9]+`).
   - **Root Cause C (Account Summary Timeout vs Balance/Endpoint 200):** `GET /api/v1/Account/{auth_id}/` timed out on VOBIZ API gateway, whereas `GET /api/v1/Account/{auth_id}/balance/INR` responds HTTP `200` in `<300ms`.
   - **Root Cause D (Application URI Comparison):** VOBIZ `GET /Endpoint/` returns `application` as `/v1/Account/{auth_id}/Application/{app_id}/` rather than raw `{app_id}`.
   - **Root Cause E (Dual-Leg Recording):** `<Record>` placed before `<Dial>` requires `recordSession="true"` (and live `POST /Call/{uuid}/Record/` takes `"record_channel_type": "stereo"`) so both caller and callee voices are captured without blocking `<Dial>`.

---

## 3. Dial Guard & `TEST_PHONE` Allow-List Removal Audit

All references to `Dial Guard`, `DIAL_GUARD`, `TEST_PHONE`, `ALLOW_TEST_NUMBERS_ONLY`, `dialAllowListOnly`, and `dialAllowList` found across the codebase:

| File & Line(s) | Legacy Restriction Found | Replacement / Removal |
|---|---|---|
| `server/src/telephony/routing.ts:112-121` | `if (... && telephonyStore.compliance.dialAllowListOnly && !telephonyStore.compliance.dialAllowList.includes(e164))` returning `"Vobiz Dial Guard is ON: only TEST_PHONE numbers in the allow-list can be dialed."` | **Removed.** Replaced with configurable `dialMode: 'live' \| 'test'` (defaults to `'live'`), E.164 normalization, emergency short-code blocking, role `canDial`/`freeDial` enforcement, optional calling hours, DNC warning + Admin override, balance/rate caps, and dial audit trail |
| `server/src/telephony/types.ts:133-134` | `dialAllowListOnly: boolean; dialAllowList: string[];` | **Deleted.** Replaced with `dialMode: 'live' \| 'test'`, `testAllowList: string[]`, `enforceCallingHours: boolean`, `roleDialPolicy`, `perAgentDailyCallCap`, `rateLimitPerMinute` |
| `server/src/telephony/store.ts:69-73` | `dialAllowListOnly` + `dialAllowList` seeded from `TEST_PHONE_1` / `TEST_PHONE_2` | **Deleted.** Seeded `dialMode: process.env.DIAL_MODE === 'test' ? 'test' : 'live'` and default `roleDialPolicy` |
| `server/src/data/persistence.ts:252` | Snapshot loader restored `telephonyStore.compliance` blindly, keeping stale `dialAllowListOnly: true` flags in Render `collectiq-db.json` | **Fixed.** Migrates loaded compliance onto new schema, defaulting `dialMode` to `'live'` unless `DIAL_MODE=test` or explicitly saved in `'test'` |
| `server/src/telephony/routes.ts:1071-1076` | `PATCH /telephony/compliance` accepted `dialAllowListOnly` and `dialAllowList` | **Replaced** with `dialMode`, `testAllowList`, `enforceCallingHours`, `roleDialPolicy`, plus `POST /telephony/dial-policy/test-number` dry-run endpoint |
| `src/features/telephony/TelephonySettingsPage.tsx:37-38, 504-534` | `"Vobiz Dial Guard (Only Allow-List Test Numbers)"` checkbox & allow-list input | **Replaced** with `Dial Mode` selector (`LIVE` vs `TEST`), Calling Hours toggle, and Role Dial Permissions matrix |
| `server/src/data/seedGenerator.ts:500-565` | `TEST_PHONE_1` / `TEST_PHONE_2` seeded test accounts (`AC-TEST-001`, `AC-TEST-002`) | **Removed** `TEST_PHONE_*` env dependency |
| `.env:18-19`, `server/.env:20-21`, `server/.env.example:46-48` | `ALLOW_TEST_NUMBERS_ONLY`, `TEST_PHONE_1`, `TEST_PHONE_2` | **Removed** `ALLOW_TEST_NUMBERS_ONLY` and `TEST_PHONE_*`; documented and enabled `DIAL_MODE=live` |

### Production Deployment Environment Action Required (Render Dashboard)
- **Delete env vars:** `TEST_PHONE_1`, `TEST_PHONE_2`, `ALLOW_TEST_NUMBERS_ONLY`, `DIAL_GUARD`
- **Set env var:** `DIAL_MODE=live`
