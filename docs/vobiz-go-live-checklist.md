# Vobiz Go-Live Checklist & Manual Test Script

## 1. Vobiz Console Setup
1. Log in to your Vobiz Console and copy your **Auth ID** and **Auth Token**.
2. Purchase or select an Indian DID number in Vobiz.
3. Create a **Voice Application** in Vobiz:
   - **Answer URL** (`POST`): `https://<your-domain>/webhooks/vobiz/<VOBIZ_WEBHOOK_SECRET>/answer`
   - **Hangup URL** (`POST`): `https://<your-domain>/webhooks/vobiz/<VOBIZ_WEBHOOK_SECRET>/hangup`
4. Attach the purchased DID number to that Application.
5. Enable **Call Recording** on your trunk/application if required.

## 2. Environment Variables (Production / Render)
Set these in Render (or `.env` for local):
- `TELEPHONY_PROVIDER=vobiz`
- `VOBIZ_AUTH_ID=<your-auth-id>`
- `VOBIZ_AUTH_TOKEN=<your-auth-token>`
- `VOBIZ_CALLER_ID=<your-vobiz-did>`
- `VOBIZ_WEBHOOK_SECRET=<long-random-secret>`
- `VOBIZ_WSS_URL=wss://registrar.vobiz.ai:8089/ws`
- `PUBLIC_BASE_URL=https://<your-domain>`

## 3. Local Tunnel Testing (Before Deploying)
Webhooks and WebRTC require HTTPS:
```bash
npx cloudflared tunnel --url http://127.0.0.1:3000
# or: ngrok http 3000
```
Paste the generated `https://...` URL into `PUBLIC_BASE_URL` and into your Vobiz Application's `Answer URL` / `Hangup URL`.

## 4. Manual Real-Call Test Script (PSTN)
> **Note**: Automated tests run in `mock` mode. Run these manual checks with `TELEPHONY_PROVIDER=vobiz` before full rollout:
1. **Connection & SIP**: Open **Telephony Settings**, click **Test Vobiz**, and confirm the softphone dot is green (`registered`).
2. **Outbound to Mobile**: Click a phone number on an account (or dial your mobile in the softphone). Confirm your mobile rings with your Vobiz Caller ID and two-way audio works.
3. **In-Call Controls**: Test **Mute**, **Hold**, **DTMF**, and **Transfer**.
4. **Wrap-Up**: Hang up, submit the required wrap-up form, and verify the account history + Call Logs update.
5. **Inbound from Mobile**: Call your Vobiz DID from your mobile. Confirm the incoming-call screen-pop appears in the browser, answer it, and verify audio.
6. **Recording Playback**: Wait ~10s after hangup and play the recording in **Call Logs**.
7. **Missed Call**: Call your Vobiz DID and reject/let it ring out; confirm a missed-call notification and callback task are created.
8. **After-Hours**: Temporarily set Calling End to a past hour in **Telephony Settings**, call the DID, and confirm the after-hours voicemail message plays.
