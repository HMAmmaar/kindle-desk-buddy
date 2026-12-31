# Cloudflare Workers Deployment Guide (£0 Free Tier)

This guide deploys **Kindle Desk Buddy** to a permanent HTTPS URL (`https://<worker>.workers.dev`) on the **Cloudflare Workers Free Plan** (£0/month) with **no laptop required** for Calendar, Weather, Prayer Timings, Action Board alerts, MCP tools, WhatsApp/Email polling, or Phone Screen Time.

---

## 1. Prerequisites

- A free Cloudflare account at <https://dash.cloudflare.com>.
- Node.js 18+ installed (`node -v`).
- Copy `cloud/wrangler.example.toml` to `cloud/wrangler.toml` (`cloud/wrangler.toml` is gitignored so your personal IDs stay private).

Log in to Wrangler (one-time browser auth):

```bash
npx wrangler login
```

---

## 2. Create Persistent KV Storage (£0 Free Tier)

Hot live state (notifications, focus brief, desk modes, laptop heartbeats, and Automata sync state) lives inside a strongly-consistent SQLite **Durable Object** (`DeskStateDO`, created automatically on deploy — **0 KV writes**).

`DESK_KV` is only used for slow read-through caches (`Calendar`, `Prayer Timings`, `StayFree`), keeping daily KV usage well below Cloudflare's free tier:

```bash
npx wrangler kv namespace create DESK_KV
```

Copy the returned `id` and paste it into `cloud/wrangler.toml`:

```toml
[[kv_namespaces]]
binding = "DESK_KV"
id = "paste_your_kv_namespace_id_here"
```

---

## 3. Customize Your Location & Timezone

In `cloud/wrangler.toml` under `[vars]`:

```toml
WEATHER_CITY = "London"
WEATHER_LAT = "51.5072"
WEATHER_LON = "-0.1276"
PRAYER_CITY = "London"
PRAYER_COUNTRY = "UK"
PRAYER_METHOD = "15"       # 2=ISNA, 3=MWL, 4=Umm al-Qura, 5=Egyptian, 15=Moonsighting
TIMEZONE = "Europe/London"
```

Leave `PRAYER_SOURCE_URL` unset to use the worldwide Aladhan API automatically, or point it at a custom masjid HTML timetable URL.

---

## 4. Deploy the Worker

From the repo root:

```bash
npx wrangler deploy --config cloud/wrangler.toml
```

Wrangler prints your permanent URL, e.g.:

```text
https://kindle-desk-buddy.<your-subdomain>.workers.dev
```

---

## 5. Upload Secrets (Never Commit These!)

Set each secret interactively so values never appear in git or shell history:

```bash
# Required for MCP tools, push notifications, laptop heartbeat, and manual sync
npx wrangler secret put MUSE_TOKEN --config cloud/wrangler.toml

# Calendar .ics URL(s) (comma-separated for multiple calendars)
npx wrangler secret put CALENDAR_ICS_URLS --config cloud/wrangler.toml

# Optional: 4-8 digit PIN gate for /unlock browser access
npx wrangler secret put APP_PIN --config cloud/wrangler.toml

# Optional: extra HMAC entropy for session cookies
npx wrangler secret put SESSION_SECRET --config cloud/wrangler.toml

# Optional: Gemini API key for background AI coding agent alert refinement
npx wrangler secret put GEMINI_API_KEY --config cloud/wrangler.toml

# Optional: StayFree MCP URL for multi-device Screen Time
npx wrangler secret put STAYFREE_MCP_URL --config cloud/wrangler.toml

# Optional: Automata read-only WhatsApp / Email polling (via 1-min Cron Trigger)
npx wrangler secret put AUTOMATA_WA_URL --config cloud/wrangler.toml
npx wrangler secret put AUTOMATA_WA_TOKEN --config cloud/wrangler.toml
npx wrangler secret put AUTOMATA_EMAIL_URL --config cloud/wrangler.toml
npx wrangler secret put AUTOMATA_EMAIL_TOKEN --config cloud/wrangler.toml
```

> **Tip:** Changing `APP_PIN` immediately invalidates existing browser session cookies and prompts devices to unlock again at `/unlock`.

---

## 6. Verify Endpoints

Replace `<worker>` with your deployed subdomain:

- **Dashboard:** `https://<worker>.workers.dev/` (redirects to `/unlock` if `APP_PIN` is set).
- **MCP Metadata:** `https://<worker>.workers.dev/mcp/info` — lists all **8 MCP tools**:
  `push_kindle_notif`, `clear_kindle_notif`, `get_desk_status`, `set_desk_mode`, `clear_desk_mode`, `set_focus_brief`, `clear_focus_brief`, `push_phone_screentime`.
- **On-demand Automata sync:** `POST https://<worker>.workers.dev/api/automata/sync` with `Authorization: Bearer <MUSE_TOKEN>`.

---

## 7. Connect an MCP Assistant

Connect any Streamable-HTTP MCP client (such as Meta Muse or a custom agent):

- **MCP Endpoint:** `https://<worker>.workers.dev/mcp`
- **Transport:** Streamable HTTP (`POST`)
- **Auth Header:** `Authorization: Bearer <MUSE_TOKEN>`

The assistant can push/clear tagged Action Board cards (`wa:<jid>`, `mail:<id>`), inspect all pending cards via `get_desk_status` → `activeNotifs`, update the bottom **`FOCUS:`** strip with `set_focus_brief`, override desk mode, and push mobile screen time.

---

## 8. Optional: Live Laptop Activity Sync

Add your Worker URL to your local `.env` (matching `MUSE_TOKEN`):

```env
CLOUD_WORKER_URL=https://<worker>.workers.dev
```

Test once or run continuously:

```bash
node cloud/laptop_sync.js --once
node cloud/laptop_sync.js
```

When your laptop sleeps or shuts down, heartbeats expire after **90 seconds** and the Kindle automatically displays **`LAPTOP OFF`** while Calendar, Weather, Prayer Timings, Action Board alerts, and Phone Screen Time continue working from the cloud.

---

## 9. Kindle Paperwhite 3 Wi-Fi & WebLaunch Guide

- **2.4 GHz Wi-Fi only:** PW3 cannot see 5 GHz SSIDs or join WPA2-Enterprise networks (such as university `eduroam`).
- **Captive portals:** For guest networks, open the Kindle Experimental Browser first, accept the portal, then launch the dashboard.
- **Phone hotspot fallback:** Enable **2.4 GHz / Maximize Compatibility** on your phone hotspot if campus/hotel Wi-Fi blocks connections.
- **Fullscreen via WebLaunch (jailbroken Kindles):** Point `D:\extensions\WebLaunch\settings.js` at `https://<worker>.workers.dev/` and launch from KUAL. Future Worker deploys auto-reload the Kindle automatically via `uiVersion`.

---

## 10. Running Tests

```bash
node --check cloud/worker.js
node --check cloud/laptop_sync.js
npm test
```
