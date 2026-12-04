# Vobiz Cloud Telephony Integration — Verified Architecture & API Reference

This document records the Vobiz platform endpoints, webhook formats, security headers, and WebRTC flows verified against the official Vobiz documentation (`https://www.vobiz.ai/docs`) and `vobiz-ai` GitHub examples (`Vobiz-RTC-demo`, `Vobiz-MCP-Server`, official SDKs).

## 1. REST API & Authentication
- **Base URL**: `https://api.vobiz.ai`
- **Authentication Headers**:
  - `X-Auth-ID: <VOBIZ_AUTH_ID>`
  - `X-Auth-Token: <VOBIZ_AUTH_TOKEN>`
  - `Content-Type: application/json`
- **Outbound Call**: `POST /api/v1/Account/{auth_id}/Call/`
- **Live Call Control / Hangup / Transfer / DTMF**:
  - Hangup / Delete call: `DELETE /api/v1/Account/{auth_id}/Call/{call_uuid}/`
  - Transfer / Redirect call leg: `POST /api/v1/Account/{auth_id}/Call/{call_uuid}/`
  - Send DTMF digits: `POST /api/v1/Account/{auth_id}/Call/{call_uuid}/DTMF/`
- **Endpoints (SIP/WebRTC Users)**:
  - Create / List / Delete: `/api/v1/Account/{auth_id}/Endpoint/`
  - SIP URI format: `sip:<username>@registrar.vobiz.ai`
- **Recordings & CDRs**:
  - Recordings retained for 30 days (WAV / MP3) via `<Record>` XML or trunk-level recording.
  - CDR API provides timestamps, `billsec`, hangup cause, cost, and quality metrics (MOS, jitter, packet loss).

## 2. Applications & VobizXML Call Control
- **Applications** hold `answer_url` and `hangup_url` and are attached to purchased Vobiz phone numbers (DIDs).
- **`answer_url`**: Receives synchronous HTTP `POST` (`application/x-www-form-urlencoded`) with `CallUUID`, `From`, `To`, `Direction`, `CallStatus`. Must respond with valid **VobizXML** (`Content-Type: application/xml`, under 100 KB):
  - Ring browser/softphone agent:
    ```xml
    <Response>
      <Speak>This call may be recorded for quality and compliance.</Speak>
      <Dial timeout="20" callerId="+91...">
        <User>sip:agent_rohan@registrar.vobiz.ai</User>
      </Dial>
    </Response>
    ```
  - Voicemail / After-hours fallback: `<Response><Speak>...</Speak><Record .../></Response>`
  - Hold / Wait music: `<Wait>` / `<Play>` loop.
- **`hangup_url`**: Receives asynchronous HTTP `POST` upon call completion with `CallUUID`, `Duration`, `CallStatus`, `HangupCause`.

## 3. Webhook Security & Signature Verification
- **HMAC Headers**:
  - `X-Vobiz-Signature-V2` / `X-Vobiz-Signature-V3` (base64 HMAC-SHA256 signed with `VOBIZ_AUTH_TOKEN`)
  - Replay protection nonce headers: `X-Vobiz-Signature-V2-Nonce` / `X-Vobiz-Signature-V3-Nonce`
- **Defense in Depth in CollectIQ**:
  - Constant-time HMAC-SHA256 verification when signature headers are present.
  - Optional secret token in webhook path (`/webhooks/vobiz/:secret/answer` or header) + configurable IP allow-list + idempotency cache keyed by `CallUUID` + fast `<2s` response with async DB/Socket.IO dispatch.

## 4. Browser WebRTC (SIP over WSS)
- Agents register their assigned Vobiz endpoint (`sip:<username>@registrar.vobiz.ai`) over `wss://registrar.vobiz.ai` (configurable via `VOBIZ_WSS_URL`) using **SIP.js** (`UserAgent` + `Registerer` + `Inviter` / `Session`).
- The server returns only the logged-in agent's own SIP endpoint credentials (`username`, `password`, `sipUri`, `wssUrl`) via `GET /api/telephony/softphone-config`. `VOBIZ_AUTH_ID` and `VOBIZ_AUTH_TOKEN` never leave the server.

## 5. Supervisor Controls (Listen / Whisper / Barge)
- Vobiz supports **Listen**, **Whisper**, and **Barge** via the **Conference / Multiparty Call (MPC) API** (`/Conference/{room}/Member/{member_id}/` with `Mute`, `Unmute`, `Deaf`, `Undeaf`, `Kick`).
- CollectIQ implements Listen / Whisper / Barge controls on the Supervisor Live Calls Board (fully simulated in `mock` mode; in `vobiz` mode, bridges/controls conference participants via `/Conference/{room}/Member/{id}/`).
