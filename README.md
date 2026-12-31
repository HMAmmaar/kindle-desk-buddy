# Kindle Desk Buddy

A zero-dependency, pure-monochrome (`#FFFFFF` / `#000000` / `#E0E0E0`) e-ink desk companion built for the **Kindle Paperwhite 7th Gen (`DP75SDI` / PW3, `1448×1072` landscape)** — running either on a local Node.js server or on **Cloudflare Workers (£0 free tier)** so it keeps working even when your laptop is closed.

Designed to be strictly aniconic (clean geometric lines and official service marks only) and 100% compatible with the Paperwhite 3's older WebKit browser (strict ES5 JS, zero CSS Grid/variables/`calc()`/gradients/shadows/transitions/animations).

## 4-Screen Layout

1. **Action Board** *(default)* — Live unresponded alerts board (3 cards per page, `52px` `Done` button with tap dead-zone, tap-to-expand full-text modal, pop-up notification ping toast) with distinct monochrome icons:
   - **WhatsApp:** Direct Automata Cron polling (1 min daytime / 5 min overnight) with guaranteed 2-min `fromMe` reply re-check so answered chats auto-clear.
   - **Outlook:** Tagged `mail:*` email alerts with auto-clear once opened/read via Muse.
   - **Muse:** Direct alerts plus control of the bottom **`FOCUS:`** strip (`set_focus_brief` / `clear_focus_brief`, tap-to-expand).
   - **Antigravity:** Workspace/global lifecycle hook (`scripts/kindle_agent_hook.js`) pushing waiting prompts and clearing immediately when you reply.
   - **Current Work Strip:** Active laptop mode, streak, StayFree `TODAY` laptop total, mobile total, and `LAPTOP ACTIVE` / `LAPTOP OFF` status.
2. **Calendar** — Scrollable full-day `00:00`–`23:59` schedule with a pinned **`ALL DAY`** strip (tap-to-expand chips, multi-day spans, `YEARLY`/`MONTHLY`/`WEEKLY`/`DAILY` recurrence), side-by-side overlapping event lanes, dashed prayer markers, `‹ / Today / ›`, and `Next Event` auto-lock.
3. **Prayer & Weather** — Live **Prayer Timings** (Athan, Iqamah, Hijri date, Friday Jumu'ah, dismissible 15-min reminder banner) plus Open-Meteo hourly forecast (no API key required).
4. **Screen Time** — Full 24-hour stacked hourly bar chart + Laptop vs Phone & Tablet Top Apps (via StayFree MCP), with `‹ / Today / ›` history browsing up to 92 days.

## Architecture

- **Frontend (`public/`):** Pure ES5 (`XMLHttpRequest`), monochrome CSS (`display: table` layout), 1-second `/api/live` polling with hard XHR abort guard and automatic reload when a new `uiVersion` deploys.
- **Local Server (`server.js`):** Zero-dependency Node.js backend + MCP endpoint (`npm start`).
- **Cloudflare Worker (`cloud/worker.js`):** £0 deployment with:
  - Strongly-consistent SQLite Durable Object (`DeskStateDO`) for live notifications, focus brief, modes, heartbeats, and Automata sync state (**0 KV ops** for hot traffic).
  - 60-second in-isolate read cache for slow read-through caches (`Calendar`, `Prayer`, `StayFree`).
  - 1-minute Cron Trigger (`* * * * *`) for Automata WhatsApp/Email polling.
  - Optional `APP_PIN` lock screen and Bearer `MUSE_TOKEN` auth for machine/MCP routes.

## Quick Start (Local)

1. Copy `.env.example` to `.env` and configure any optional feeds (`GOOGLE_CALENDAR_ICS_URL`, `MUSE_TOKEN`, `GEMINI_API_KEY`, `STAYFREE_MCP_URL`, etc.).
2. Start the server (no `npm install` needed):
   ```bash
   npm start
   ```
3. Open the printed local Wi-Fi URL on your Kindle Paperwhite.

### Optional Windows Helpers
- **Auto-start silently on login:** `powershell -ExecutionPolicy Bypass -File scripts/setup_autostart.ps1`
- **Stop local server:** `powershell -ExecutionPolicy Bypass -File scripts/stop_desk_buddy.ps1`
- **Antigravity global alerts hook:** `node scripts/install_global_hook.js`

## Cloudflare Workers Deployment (£0)

1. Copy `cloud/wrangler.example.toml` to `cloud/wrangler.toml` (gitignored so your real KV ID stays local).
2. Authenticate and create your KV namespace:
   ```bash
   npx wrangler login
   npx wrangler kv namespace create DESK_KV
   ```
   Paste the returned ID into `cloud/wrangler.toml`.
3. Set secrets (never commit these):
   ```bash
   npx wrangler secret put MUSE_TOKEN --config cloud/wrangler.toml
   npx wrangler secret put CALENDAR_ICS_URLS --config cloud/wrangler.toml
   # Optional:
   npx wrangler secret put APP_PIN --config cloud/wrangler.toml
   npx wrangler secret put GEMINI_API_KEY --config cloud/wrangler.toml
   npx wrangler secret put STAYFREE_MCP_URL --config cloud/wrangler.toml
   npx wrangler secret put AUTOMATA_WA_URL --config cloud/wrangler.toml
   npx wrangler secret put AUTOMATA_WA_TOKEN --config cloud/wrangler.toml
   npx wrangler secret put AUTOMATA_EMAIL_URL --config cloud/wrangler.toml
   npx wrangler secret put AUTOMATA_EMAIL_TOKEN --config cloud/wrangler.toml
   ```
4. Deploy:
   ```bash
   npx wrangler deploy --config cloud/wrangler.toml
   ```
See [cloud/DEPLOY.md](cloud/DEPLOY.md) for full details including laptop heartbeat sync (`cloud/laptop_sync.js`) and MCP connector setup.

## Running Tests

```bash
node test/screentime.test.js
node test/worker.test.js
node test/hook.test.js
```
