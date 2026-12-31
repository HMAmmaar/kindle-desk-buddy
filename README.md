# Kindle Desk Buddy

Turn a **Kindle Paperwhite 3 (`DP75SDI`)** into a calm, zero-glare, pure-monochrome (`#FFFFFF` / `#000000` / `#E0E0E0`) e-ink desk companion — running either locally with Node.js (zero `npm install` required) or on **Cloudflare Workers (£0 free tier)** so it keeps working even when your laptop is closed.

Built to render crisply on older Kindle WebKit browsers: strict **ES5 JavaScript** (`XMLHttpRequest`), zero CSS Grid/variables/`calc()`/`rgba()`/animations, and a strictly aniconic geometric aesthetic.

> **Try it in your browser first (no Kindle required):** Run `npm start` and open `http://localhost:3000/emulator.html` to preview the exact `1448×1072` landscape layout live.

---

## Screenshots

| Action Board | Calendar |
| --- | --- |
| ![Action Board](docs/screenshots/action-board.png) | ![Calendar](docs/screenshots/calendar.png) |
| **Prayer & Weather** | **Screen Time** |
| ![Prayer & Weather](docs/screenshots/prayer-weather.png) | ![Screen Time](docs/screenshots/screen-time.png) |

---

## Features (4-Screen Layout)

1. **Action Board** *(default)* — Live unresponded alerts board (3 cards/page, large `52px` `Done` button with tap dead-zone, tap-to-expand full-text modal, pop-up notification ping toast) with distinct monochrome icons:
   - **WhatsApp:** Optional Automata Cron polling (1 min daytime / 5 min overnight) with 2-min `fromMe` reply re-check so answered chats auto-clear.
   - **Outlook / Email:** Tagged `mail:*` email alerts with auto-clear once opened/read via MCP.
   - **MCP Assistant (e.g. Muse):** Direct alerts plus control of the tap-to-expand bottom **`FOCUS:`** strip (`set_focus_brief` / `clear_focus_brief`).
   - **Coding Agent Hook:** Included Antigravity lifecycle hook (`scripts/kindle_agent_hook.js`) pushes prompts waiting on you and clears immediately when you reply.
   - **Current Work Strip:** Active laptop mode, streak, StayFree `TODAY` laptop total, mobile total, and live `LAPTOP ACTIVE` / `LAPTOP OFF` status.
2. **Calendar** — Full-day scrollable `00:00`–`23:59` timeline with a pinned **`ALL DAY`** banner strip (tap-to-expand chips, multi-day spans, `DAILY`/`WEEKLY`/`MONTHLY`/`YEARLY` recurrence), side-by-side overlapping event lanes, dashed prayer markers, `‹ / Today / ›`, and `Next Event` auto-lock.
3. **Prayer & Weather** — Worldwide **Prayer Timings** via the Aladhan API (no API key needed; optional custom masjid HTML URL), Athan/Iqamah/Hijri date, Friday Jumu'ah, dismissible 15-min reminder banner, and Open-Meteo hourly forecast.
4. **Screen Time** — Full 24-hour stacked hourly bar chart + Laptop vs Phone & Tablet Top Apps (via StayFree MCP or ActivityWatch), with `‹ / Today / ›` history browsing up to 92 days.

---

## Integrations (Everything Is Optional)

| Integration | Default | Config |
| --- | --- | --- |
| Weather & Hourly Forecast | Open-Meteo (zero key) | `WEATHER_CITY`, `WEATHER_LAT`, `WEATHER_LON` |
| Prayer Timings | Aladhan API (worldwide, zero key) | `PRAYER_CITY`, `PRAYER_COUNTRY`, `PRAYER_METHOD`, optional `PRAYER_SOURCE_URL` & `PRAYER_JUMUAH` |
| Calendar | Demo schedule until set | `GOOGLE_CALENDAR_ICS_URL` (local) / `CALENDAR_ICS_URLS` (cloud) |
| MCP AI Assistant | Built-in Streamable-HTTP `/mcp` (8 tools) | `MUSE_TOKEN` |
| WhatsApp / Email Auto-Poll | Off until set | `AUTOMATA_WA_URL` / `AUTOMATA_WA_TOKEN`, `AUTOMATA_EMAIL_URL` / `AUTOMATA_EMAIL_TOKEN` |
| Screen Time | Optional | `STAYFREE_MCP_URL` or local ActivityWatch |
| Coding Agent Alerts | Optional | `scripts/kindle_agent_hook.js` + `scripts/install_global_hook.js` |
| PIN Lock Screen | Optional | `APP_PIN` (Cloudflare Worker `/unlock` keypad) |

---

## Quick Start (Local — 3 Steps)

Requires **Node.js 18+** (zero external dependencies):

```bash
git clone https://github.com/HMAmmaar/kindle-desk-buddy.git
cd kindle-desk-buddy
cp .env.example .env
npm start
```

Open:
- **Browser preview:** `http://localhost:3000/emulator.html`
- **Kindle:** the LAN URL printed in the terminal (e.g. `http://192.168.1.42:3000`)

### Optional Local Helpers (Windows)
- **Start silently on login:** `powershell -ExecutionPolicy Bypass -File scripts/setup_autostart.ps1`
- **Stop local server:** `powershell -ExecutionPolicy Bypass -File scripts/stop_desk_buddy.ps1`
- **Install global Antigravity hook:** `node scripts/install_global_hook.js`

---

## Deploy on Cloudflare Workers (£0 Free Tier)

Runs 24/7 with your laptop closed using a strongly-consistent SQLite Durable Object (`DeskStateDO`) for live updates (**0 KV writes** for hot state) and a 60s in-isolate read cache for slow caches (`Calendar`, `Prayer`, `StayFree`).

1. Copy the template config (`cloud/wrangler.toml` is gitignored):
   ```bash
   cp cloud/wrangler.example.toml cloud/wrangler.toml
   ```
2. Log in and create a KV namespace, then paste the returned `id` into `cloud/wrangler.toml`:
   ```bash
   npx wrangler login
   npx wrangler kv namespace create DESK_KV
   ```
3. Set your secrets (at minimum `MUSE_TOKEN` and `CALENDAR_ICS_URLS`):
   ```bash
   npx wrangler secret put MUSE_TOKEN --config cloud/wrangler.toml
   npx wrangler secret put CALENDAR_ICS_URLS --config cloud/wrangler.toml
   ```
4. Deploy:
   ```bash
   npx wrangler deploy --config cloud/wrangler.toml
   ```

See [cloud/DEPLOY.md](cloud/DEPLOY.md) for all optional secrets (PIN lock, StayFree, Automata WhatsApp/Email Cron, laptop heartbeat sync, and MCP setup).

---

## Using on a Kindle Paperwhite 3

- **No jailbreak:** Open your local or Cloudflare URL in the Kindle Experimental Browser. Type `~ds` in Kindle Search to disable sleep until restart.
- **Jailbroken fullscreen (optional):** Run **WebLaunch** pointing to your Worker URL for edge-to-edge `1448×1072` landscape with auto-reload when new versions deploy.
- **Wi-Fi note:** PW3 supports **2.4 GHz only** (no WPA2-Enterprise / `eduroam`).

---

## Tests

```bash
npm test
```

Runs `test/screentime.test.js`, `test/worker.test.js`, and `test/hook.test.js` (zero external deps).

## License

[MIT](LICENSE)
