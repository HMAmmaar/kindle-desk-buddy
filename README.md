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

1. **Action Board** *(default)* — Live unresponded alerts board with a high-contrast waiting-agent banner, separate **WhatsApp** and **Outlook** sections with concise summaries (optional Gemini triage with `filtered` review & `Always Keep` rules), large `Done` buttons, tap-to-expand full-text modal, and 15s auto-closing popup toasts:
   - **WhatsApp:** Optional Automata Cron polling (1 min daytime / 5 min overnight) with reply/reaction auto-clear, 3-layer contact name resolution, and adaptive group-chat spam learning.
   - **Outlook / Email:** Tagged `mail:*` email alerts with auto-clear once opened/read via MCP.
   - **MCP Assistant (e.g. Muse):** 13 built-in MCP tools covering alerts, modes, bottom **`FOCUS:`** strip, Day Brief bullets, **coursework/exam deadlines (`set_deadlines`)**, Screen Time comments, WhatsApp contact names, and GC mute/pin controls.
   - **Coding Agent Hook:** Included Antigravity lifecycle hook (`scripts/kindle_agent_hook.js`) pushes prompts waiting on you and clears immediately when you reply.
   - **Current Work Strip:** Active mode (calendar-aware prediction + laptop sync), streak, StayFree `TODAY` laptop total, running-agents pill (tap to expand), and live `FOCUS:` note.
2. **Calendar** — Full-day scrollable `00:00`–`23:59` timeline with uniform `64×52 px` `‹ / ›` navigation arrows, a slim pinned **`ALL DAY`** banner strip (white-on-grey chips, tap to expand), a **`DEADLINES`** countdown strip from Muse (`set_deadlines` with semantic **Black ≤ 2d** / **Grey 3–7d** / **White > 7d** badges, tap for full details), tap-to-expand timed events, side-by-side overlapping event lanes, current/next prayer markers, and smart `Next Event` jump.
3. **Prayer & Weather** — Worldwide **Prayer Timings** via the Aladhan API (no API key needed; optional custom masjid HTML URL), Athan/Iqamah/Hijri date, Friday Jumu'ah, black/grey Current & Next prayer highlighting, dismissible 15-min reminder banner, and Open-Meteo **`24h | 5-Day`** monochrome weather graphs.
4. **Screen Time** — Full 24-hour stacked hourly bar chart (**`Hourly Usage`**) + **7-day baseline (`7d avg`)**, Laptop vs Mobile Top Apps (via StayFree MCP or ActivityWatch), bottom Muse/local summary bar, and uniform `‹ / Today / ›` history browsing up to 92 days.

---

## Companion Controls, Theme & Diagnostics

- **3-Tone Semantic Monochrome Theme** — Solid **Black (`#000000`)** = Active / Now / Selected / Urgent / Primary Action · Solid **Grey (`#E0E0E0`)** = Secondary / Next / Section Headers / Ambient / Disabled · **White + `2px` Black Border** = Tappable Idle Controls & Cards.
- **Nightstand Quiet Mode (`23:00–07:00` + `LAPTOP OFF`)** — Between 11:00 PM and 7:00 AM, whenever your laptop heartbeat is offline and no coding agents are running, the Kindle automatically switches to a calm full-screen view showing a huge clock, Gregorian + Hijri date, next prayer (Fajr) Athan/Iqamah countdown, tomorrow's first event, and most urgent deadline. Tap anywhere to wake for 15 minutes; opening your laptop exits immediately.
- **Persistent Left Glance Rail** — Clock, Gregorian + Hijri date, slim `Current Prayer` / `Next Prayer` card, bulleted **`Day Brief`** (auto-previews tomorrow after 21:00 once today's timed events end), and compact current weather.
- **Topbar Status & Low-Battery Alert (`≤ 15%`)** — Arduino-style up/down send-receive activity indicators, **`Health`** modal (laptop, optional Kindle battery `%` with solid-black **`LOW XX%`** topbar alert and auto-cleared `sys:kindle_battery` notification when unplugged at `≤ 15%`, WhatsApp/Outlook/Gemini/Calendar/Security status), and one-tap `Home`.
- **Phone Settings Page (`/settings`, behind `APP_PIN`)** — System Health + Security posture card, **Quick Dashboard Overrides** (Focus note, Today/Tomorrow Day Brief bullets, Desk Mode), filtered-message restore & `Always Keep` rules, WhatsApp contact naming, and group-chat mute/pin controls.
- **Live Wi-Fi Screenshot Bridge** — Bearer-gated `/api/kindle/snap/*` endpoints let a tiny Kindle daemon upload live `1448×1072` screenshots over Wi-Fi (0 KV ops) so layout changes can be verified straight on the e-ink screen. Remote touch injection is **disabled (`403`) by default**.

---

## Security Architecture

- **Least-privilege secret scoping:** Optional dedicated secrets for `SESSION_SECRET`, `OUTLOOK_WEBHOOK_SECRET`, `LAPTOP_SYNC_TOKEN`, and `KINDLE_SNAP_TOKEN` (so no single integration shares `MUSE_TOKEN`).
- **Brute-force & session hardening:** Atomic per-IP (`10/10m`) + global (`25/hr`) PIN lockout in `DeskStateDO`, compressed IPv6 (`::`) `/64` prefix normalization, fail-closed 200-IP table capacity, same-origin checks on `POST /api/unlock` and mutations, `X-Frame-Options: DENY` + strict CSP on `/settings`, authenticated `/mcp/info`, and 2s logout revocation propagation.
- **Prompt-injection framing:** External WhatsApp, Outlook, calendar, and window text is wrapped in `<untrusted_external_data>` delimiters for Gemini triage and accompanied by `untrustedDataNotice` for MCP assistants.
- **Loopback local server:** `server.js` binds to `127.0.0.1` by default (`HOST=0.0.0.0` opt-in for LAN), uses constant-time auth without spoofable header bypasses, and rejects `GET` state mutations (`405`).

---

## Integrations (Everything Is Optional)

| Integration | Default | Config |
| --- | --- | --- |
| Weather & 24h/5-Day Graphs | Open-Meteo (zero key) | `WEATHER_CITY`, `WEATHER_LAT`, `WEATHER_LON` |
| Prayer Timings | Aladhan API (worldwide, zero key) | `PRAYER_CITY`, `PRAYER_COUNTRY`, `PRAYER_METHOD`, optional `PRAYER_SOURCE_URL` & `PRAYER_JUMUAH` |
| Calendar | Demo schedule until set | `GOOGLE_CALENDAR_ICS_URL` (local) / `CALENDAR_ICS_URLS` (cloud) |
| MCP AI Assistant | Built-in Streamable-HTTP `/mcp` (13 tools) | `MUSE_TOKEN` |
| Smart Alert Triage | Off until set | `GEMINI_API_KEY` |
| WhatsApp / Email Auto-Poll | Off until set | `AUTOMATA_WA_URL` / `AUTOMATA_WA_TOKEN`, `AUTOMATA_EMAIL_URL` / `AUTOMATA_EMAIL_TOKEN` |
| Screen Time & 7d Baseline | Optional | `STAYFREE_MCP_URL` or local ActivityWatch |
| Coding Agent Alerts | Optional | `scripts/kindle_agent_hook.js` + `scripts/install_global_hook.js` |
| PIN Lock Screen & `/settings` | Optional | `APP_PIN` (Cloudflare Worker `/unlock` keypad) |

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
