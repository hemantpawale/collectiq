# Solvance × Vobiz Telephony Architecture

## 1. Selected Media Architecture: **Option A — Browser WebRTC/SIP over WSS (`vobiz-webrtc-sdk`)**

### Why Option A (Verified Against Live Vobiz API & Official SDK)
Probing Vobiz (`api.vobiz.ai`, `registrar.vobiz.ai`, and official `vobiz-webrtc-sdk@1.0.6`) confirmed:
- **SIP Registrar & WebRTC Signaling Domain:** `registrar.vobiz.ai`
- **Live Secure WebSocket (WSS) Port:** `wss://registrar.vobiz.ai:5063` (verified open via live TLS/TCP handshake; the previously configured `:8089/ws` was closed/unreachable, which caused browser registration to fail).
- **Codecs:** `OPUS`, `PCMU` (plus `PCMA` negotiation).
- **STUN/TURN:** `stun:stun.l.google.com:19302` plus configurable `TURN_URL` / `TURN_USER` / `TURN_PASS` for NAT traversal.
- **SIP Endpoints:** Provisioned per agent via `POST /api/v1/Account/{auth_id}/Endpoint/` and attached to the Solvance Voice Application (`app_id`). Credentials are stored encrypted server-side and exposed only to the authenticated logged-in agent via `GET /api/telephony/softphone-config`.

*(Note: Option B server-initiated click-to-call is NOT used as the silent fallback with hardcoded numbers like `+919096878708`. Calls originate from the browser softphone over WSS so audio flows directly between the agent's browser microphone/speaker and Vobiz's media gateway.)*

---

## 2. Outbound Call Flow (Browser WebRTC A-Leg → VobizXML `<Dial>` B-Leg)
1. **Browser Registration:** On login, the Solvance Softphone initializes `vobiz-webrtc-sdk` with the agent's SIP endpoint (`username@registrar.vobiz.ai`) over `wss://registrar.vobiz.ai:5063` and monitors real registration events (`login` / `registered`, `onLoginFailed`, `onLogout`).
2. **Pre-Call Validation & Media Setup:**
   - Agent selects a Vobiz DID in **Caller ID** (or inherits their assigned DID) and enters a destination number. Both `from` (Caller ID) and `to` are normalized to E.164 (`+91XXXXXXXXXX`) and validated against Vobiz's `Number/` / `assigned_numbers`.
   - Browser calls `navigator.mediaDevices.getUserMedia` with `echoCancellation: true`, `noiseSuppression: true`, `autoGainControl: true` and binds the selected Microphone (`deviceId`) and Speaker (`setSinkId` on `<audio id="remoteAudio" autoplay playsinline>`).
   - Server checks live Vobiz balance (`balance > minBalanceInr`) and compliance rules (calling hours, DND).
3. **SIP INVITE + VobizXML Bridge:**
   - Browser places a WebRTC SIP `INVITE` via `vobizClient.call(normalizedTo, { 'X-VH-CallerId': selectedDid, 'X-VH-CallSessionId': sessionId })`.
   - Vobiz invokes Solvance's Application `answer_url` (`POST /webhooks/vobiz/:secret/answer`).
   - Solvance validates `X-VH-CallerId` and returns VobizXML:
     ```xml
     <?xml version="1.0" encoding="UTF-8"?>
     <Response>
       <Record action=".../recording" callbackUrl=".../recording" callbackMethod="POST"
               startOnDialAnswer="true" redirect="false" maxLength="3600"
               fileFormat="mp3" recordChannelType="dual" />
       <Dial callerId="+918064272029" callerName="+918064272029" timeout="45"
             action=".../hangup" method="POST"
             callbackUrl=".../status" callbackMethod="POST">
         <Number>+919011943958</Number>
       </Dial>
     </Response>
     ```
4. **Media & Real State Transitions:**
   - Events flow from Vobiz webhooks (`answer`, `status`, `hangup`) + browser WebRTC session events (`onCalling`, `onCallRemoteRinging`, `onCallConnected`, `onCallTerminated`, `onCallFailed`) into persisted `call_sessions`.
   - `talk_seconds` is computed **exclusively** from `answered_at → ended_at` (or Vobiz CDR `billsec`). If `answered_at` is null, `talk_seconds = 0` and status maps to `no_answer` / `busy` / `rejected` / `failed` (never `completed`).

---

## 3. Inbound Call Flow
1. Customer dials a Vobiz DID attached to the Solvance Application.
2. Vobiz hits `POST /webhooks/vobiz/:secret/answer`.
3. Solvance matches the caller to an Account/Lead (`mockDb.accounts`) and routes via `<Dial><User>{agentSipUri}</User></Dial>` (or available team ring group, or voicemail `<Record>` if no agent is online) while emitting `call:incoming` over Socket.IO.
4. Agent answers/rejects directly via WebRTC in the Softphone.

---

## 4. Recording Pipeline & Audio Quality Validation
1. Vobiz records both legs server-side (`fileFormat="mp3"`, `recordChannelType="dual"`) and sends `RecordUrl` / `RecordingUrl` to `POST /webhooks/vobiz/:secret/recording`.
2. Solvance downloads the recording binary server-side using `X-Auth-ID` and `X-Auth-Token` headers, detects actual container magic bytes (`ID3`/MP3 vs `RIFF`/WAV vs `OggS`/OGG), and persists the file to durable storage (`STORAGE_DIR` / `DB_FILE_PATH` disk + optional Cloudinary/S3 upload if configured).
3. Every saved recording is **auto-validated** in Node.js:
   - Minimum duration `> 2s` (or > `1s` for very short answered calls)
   - Non-silent RMS check (`rms > 0.002`)
   - Pure-tone / 440 Hz stub detection (checks spectral/zero-crossing purity so constant sine tones like `440 Hz` are flagged `recording_status = "invalid"` and an admin alert is recorded).
4. Playback (`GET /api/telephony/recordings/:callUuid/stream`) supports HTTP `206 Partial Content` `Range` seeking, streams through the authenticated proxy without exposing Vobiz keys, and logs every play/download in the compliance audit trail.

---

## 5. Vobiz REST Endpoints Used
- **Base URL:** `https://api.vobiz.ai/api/v1` (Headers: `X-Auth-ID`, `X-Auth-Token`)
- **Account & Balance:** `GET /Account/{auth_id}/`, `GET /Account/{auth_id}/balance/INR`, `GET /Account/{auth_id}/transactions`
- **Numbers:** `GET /Account/{auth_id}/Number/?page={p}&per_page=100`
- **Applications:** `GET / POST /Account/{auth_id}/Application/`
- **SIP Endpoints:** `GET / POST / DELETE /Account/{auth_id}/Endpoint/`
- **Call Detail Records (CDR):** `GET /Account/{auth_id}/cdr?limit=20` & `GET /Account/{auth_id}/Call/?limit=20`
- **Recordings:** `GET /Account/{auth_id}/Recording/?call_uuid={uuid}` and authenticated fetch of `https://media.vobiz.ai/v1/Account/{auth_id}/Recording/{id}.mp3`
