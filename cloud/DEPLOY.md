# Cloudflare Workers Deployment Guide (£0 Free Tier)

This guide deploys **Kindle Desk Buddy** to a permanent HTTPS URL (`https://<worker>.workers.dev`) on the **Cloudflare Workers Free Plan** (£0/month, 100,000 requests/day) with **no laptop required** for Calendar, Weather, Prayer Timings, AI Briefings, Meta Muse MCP, or Phone Screen Time.

---

## 1. Prerequisites

- A free Cloudflare account at <https://dash.cloudflare.com>.
- Node.js 18+ installed (`node -v`).
- Your local repo checked out with `public/` intact (`cloud/wrangler.toml` serves `../public` directly via Workers Static Assets — zero duplication).

Log in to Wrangler (one-time browser auth):

```powershell
npx wrangler login
```

---

## 2. Optional: Create Persistent KV Storage (£0 Free Tier)

Without KV, the Worker still runs with an in-memory fallback (fine for local tests), but **notifications, desk mode overrides, laptop heartbeats, phone screen time, and API caches** will reset whenever Cloudflare rotates isolates. Create a KV namespace for persistent state:

```powershell
npx wrangler kv namespace create DESK_KV
```

Copy the returned `id`, open `cloud/wrangler.toml`, uncomment the `[[kv_namespaces]]` block, and paste your namespace ID:

```toml
[[kv_namespaces]]
binding = "DESK_KV"
id = "paste_your_kv_namespace_id_here"
```

---

## 3. Deploy the Worker

From the repo root:

```powershell
npx wrangler deploy --config cloud/wrangler.toml
```

Wrangler prints your permanent URL, e.g.:

```text
https://kindle-desk-buddy.<your-subdomain>.workers.dev
```

---

## 4. Upload Secrets (Never Commit These!)

Set each secret interactively so values never appear in git or shell history:

```powershell
# 1. Server-side PIN gate for /unlock (4-8 digits recommended)
npx wrangler secret put APP_PIN --config cloud/wrangler.toml

# 2. Bearer token for Meta Muse MCP, laptop heartbeat, and StayFree phone sync
#    Use the same MUSE_TOKEN value from your local .env so laptop_sync.js matches.
npx wrangler secret put MUSE_TOKEN --config cloud/wrangler.toml

# 3. Gemini API key from Google AI Studio (for live AI Briefings)
npx wrangler secret put GEMINI_API_KEY --config cloud/wrangler.toml

# 4. Comma-separated secret iCal (.ics) URLs from Google Calendar
npx wrangler secret put CALENDAR_ICS_URLS --config cloud/wrangler.toml
```

Optional extras:

```powershell
# Extra HMAC entropy for session cookies (optional; rotating invalidates existing sessions)
npx wrangler secret put SESSION_SECRET --config cloud/wrangler.toml
```

> **Tip:** If you change `APP_PIN`, all existing browser session cookies are automatically invalidated and devices will re-prompt at `/unlock`.

---

## 5. Verify Endpoints

Replace `<worker>` with your deployed URL:

- **Browser PIN Gate:** open `https://<worker>.workers.dev/` → redirects `302` to `/unlock`. Enter `APP_PIN` → sets a 30-day `HttpOnly; SameSite=Lax; Secure` cookie and opens the dashboard.
- **MCP Metadata:** open `https://<worker>.workers.dev/mcp/info` → lists all 6 tools:
  `push_kindle_notif`, `clear_kindle_notif`, `get_desk_status`, `set_desk_mode`, `clear_desk_mode`, `push_phone_screentime`.
- **Auth check:** `GET https://<worker>.workers.dev/api/calendar` without cookie returns `401` pointing to `/unlock`.

---

## 6. Switch Meta Muse to the Permanent MCP URL

Update your Meta Muse MCP connector from the temporary tunnel URL to your permanent Cloudflare Worker URL:

- **MCP Endpoint:** `https://<worker>.workers.dev/mcp`
- **Transport:** Streamable HTTP (`POST`)
- **Auth Header:** `Authorization: Bearer <MUSE_TOKEN>`

Muse can now push notifications (including tagged updates), switch desk modes, read desk status, and push phone screen time (`push_phone_screentime`) even when your laptop is shut off.

---

## 7. Optional: Sync Live Laptop Activity When Laptop Is On

Add your deployed URL to your local `.env` (keep `MUSE_TOKEN` matching your Wrangler secret):

```env
CLOUD_WORKER_URL=https://<worker>.workers.dev
```

Run a one-shot test:

```powershell
node cloud/laptop_sync.js --once
```

Run continuously (polls local `http://127.0.0.1:3000/api/activity` every 30s and uploads heartbeats):

```powershell
node cloud/laptop_sync.js
```

When your laptop sleeps or shuts down, heartbeats expire after **2 minutes** and the Kindle automatically displays a clean **`LAPTOP OFF`** standby state while Calendar, Weather, Prayer Timings, AI Briefings, and Phone Screen Time continue working from the cloud.

---

## 8. Update Kindle WebLaunch URL

On your Kindle Paperwhite 3 (connected over USB), open:

```text
D:\extensions\WebLaunch\settings.js
```

Change `url` to your permanent Worker URL:

```javascript
var settings = {
  url: "https://<worker>.workers.dev/",
  hideStatusbar: true,
  enableWireless: true
};
```

Safely eject the Kindle, launch **WebLaunch** from KUAL, enter your PIN once on the monochrome touch keypad at `/unlock`, and the session stays signed in for 30 days.

---

## 9. UCL Wi-Fi Checklist (Kindle Paperwhite 3 — DP75SDI)

- **`eduroam` is NOT supported.** Kindle Paperwhite 3 cannot authenticate with WPA2-Enterprise (`eduroam`). Do not attempt to configure it on the Kindle.
- **`UCLGuest`:** Works on campus where 2.4 GHz is broadcast; if a captive portal appears, open the Kindle Experimental Browser first, accept the terms, then launch WebLaunch.
- **`UCL Halls WiFi` (Registered Devices):** Register the Kindle's Wi-Fi MAC address in the UCL halls device portal:
  - **Kindle MAC Address:** `<YOUR_KINDLE_MAC>`
- **2.4 GHz Phone Hotspot Fallback:** If campus Wi-Fi drops or blocks local devices, enable your phone's hotspot explicitly set to **2.4 GHz** (`Maximize Compatibility` on iPhone / `2.4 GHz band` on Android). PW3 is 2.4 GHz only and cannot see 5 GHz SSIDs.

---

## 10. Local Tests

Before deploying changes:

```powershell
node --check cloud/worker.js
node --check cloud/laptop_sync.js
node test/worker.test.js
```
