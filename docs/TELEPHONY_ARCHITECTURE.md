# Solvance — VOBIZ Cloud Telephony Architecture

## 1. Confirmed VOBIZ Official Specification

Verified against official VOBIZ documentation (`docs.vobiz.ai`), inspected `vobiz-webrtc-sdk@1.0.6`, and live API checks against `https://api.vobiz.ai/api/v1` with `X-Auth-ID` and `X-Auth-Token`:

- **Option A Selected — Direct Browser WebRTC Softphone (`vobiz-webrtc-sdk`):**
  - Registrar / SIP Domain: `registrar.vobiz.ai`
  - WebSocket Transport: `wss://registrar.vobiz.ai:5063`
  - Audio Codecs: `OPUS`, `PCMU` with browser `echoCancellation`, `noiseSuppression`, `autoGainControl`
  - DOM Requirement: `<audio id="remoteAudio" autoplay playsinline></audio>` bound via `setSinkId()`
  - NAT Traversal: `stun:stun.l.google.com:19302` + optional env `TURN_URL`, `TURN_USER`, `TURN_PASS`
  - Outbound Custom SIP Headers: `X-VH-CallerId`, `X-VH-CallRef`, `X-VH-AccountId` forwarded to `answer_url`
  - **Why Option A:** VOBIZ officially supports browser WebRTC registration on `registrar.vobiz.ai:5063` using alphanumeric SIP Endpoints (`POST /api/v1/Account/{auth_id}/Endpoint/`) linked via `app_id` to our VOBIZ Voice Application (`Solvance-Voice-App`). Direct WebRTC connects agent browser audio straight to the PSTN customer without routing through an agent mobile callback bridge (`+919096878708`), ensuring the customer always sees the selected VOBIZ DID (`callerId`).

- **Outbound Call Flow & VobizXML (`POST /webhooks/vobiz/:secret/answer`):**
  1. Agent registers over WSS with a real VOBIZ alphanumeric SIP Endpoint (`solvancesa...`), 15s registration timeout with explicit Retry UI.
  2. Browser validates `sipStatus === 'registered'`, mic permission, owned Caller ID DID, and destination E.164 -> posts `/api/telephony/calls/webrtc-session { action: 'start' }` (running DND, hours, wallet balance, and DID ownership checks).
  3. SDK sends SIP `INVITE` with `X-VH-CallerId: +91...`.
  4. VOBIZ invokes our `answer_url` (`<2s` XML response):
     ```xml
     <Response>
       <Record action=".../recording" method="POST" recordSession="true" redirect="false" maxLength="3600" fileFormat="mp3" callbackUrl=".../recording" callbackMethod="POST" />
       <Dial callerId="+918064272029" timeout="30" action=".../status" method="POST" callbackUrl=".../status" callbackMethod="POST">
         <Number>+91XXXXXXXXXX</Number>
       </Dial>
     </Response>
     ```
  5. On `DialAnswer` / `onCallConnected`, backend triggers `POST /api/v1/Account/{auth_id}/Call/{call_uuid}/Record/` with `record_channel_type: "stereo"`, `file_format: "mp3"`.
  6. `answeredAt` -> `endedAt` yields true `talkSeconds`. Unanswered calls (`NO_ANSWER`, `BUSY`, `CALL_REJECTED`) are stamped `no_answer`/`busy`/`rejected` with `0s` and `recordingStatus: "none"`.
  7. After hangup, backend reconciles with `GET /api/v1/Account/{auth_id}/cdr` and updates header VOBIZ balance via `GET /api/v1/Account/{auth_id}/balance/INR`.

- **Recording Pipeline & Quality Validation (`server/src/telephony/recordingService.ts`):**
  - Webhook `/recording` returns HTTP 200 immediately and queues background fetch (`0s, 3s, 6s` retry) authenticating with `X-Auth-ID`/`X-Auth-Token`.
  - Validates downloaded MP3/WAV (duration > 2s, non-silent RMS, non-pure-tone ZCR frequency stability check — rejecting 440Hz stubs).
  - Uploads valid audio to persistent Cloudinary (`CLOUDINARY_*`) when configured + caches locally in `STORAGE_DIR`, serving authenticated playback with HTTP `206 Partial Content` Byte-Range seeking.

- **DID & Webhook Endpoints:**
  - Syncs owned numbers from `/Account/{auth_id}/Number/` & `/numbers` on startup + every 10 minutes + `POST /api/dids/sync`.
  - Webhook security combines unguessable secret path (`WEBHOOK_SECRET`) + `X-Vobiz-Signature-V2`/`V3` HMAC-SHA256 verification and nonce replay protection.
