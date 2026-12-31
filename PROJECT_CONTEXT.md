# Kindle Desk Buddy — Project Context

Summary of key hardware constraints, design rules, and roadmap decisions carried over from the initial planning conversation.

## Target Device (Phase 1)

- **Device:** Kindle Paperwhite 7th Gen (`DP75SDI` / PW3, firmware `5.16.2.1.1`), **jailbroken via WinterBreak2** and running **WebLaunch v2** (`D:\documents\DeskBuddy.sh` + `RestoreBar.sh`) in true edge-to-edge fullscreen landscape (`1448×1072`, zero URL bar, zero Pillow status bar).
- **WebLaunch Recovery & Handshake:** `start.sh` stops any stuck WebLaunch instance (`appmgrd stop`) and logs a 2s reachability probe; `index.html` renders a monochrome `Connecting to Desk Buddy...` / `Desk Buddy Offline` overlay (`Retry` / `Home` buttons, `?_t=` cache-bust, 6× auto-retry) until `public/app.js` posts `DESK_BUDDY_READY`.
- **Browser Compatibility Constraints (Strict):**
  - **JavaScript (`public/app.js`):** Pure **ES5** only (`var`, `function`, `XMLHttpRequest`). No `const`, `let`, arrow functions (`=>`), template literals (`` ` ``), or `fetch()`.
  - **CSS (`public/style.css`):** No CSS Grid, no CSS custom properties (`var(--...)`), no `calc()`, no gradients, no box shadows, no transitions, and no animations. Use classic `display: table` / `table-cell` layouts and crisp borders.
- **Kindle Controls:** Tap the **`Home`** button in the top-right (or 3 taps in the corner within 5s for the center `1 / 2 / 3` toast) to exit back to Home; tap **`Restore Status Bar`** in Library if needed.

## Visual & Aniconic Design Rules

- **Palette:** Strictly monochrome — pure white (`#FFFFFF`) background, pure black (`#000000`) ink, sparse light gray (`#E0E0E0`) accents, and sharp `2px` black borders.
- **Aniconic Requirement:** **Strictly NO eyes, faces, characters, robots, animals, or living creatures** anywhere in the UI, SVGs, or prompts.
- **Approved Motifs:** Abstract geometric shapes only — official Antigravity arch SVG, Muse `M` wave SVG, Gemini 4-point sparkle SVG, 8-point geometric stars, minimal crescent moon, and crisp line-art weather icons.
- **Prayer Label Rule:** Always phrase prayer schedules cleanly as **"Prayer Timings"** in all UI copy and Stitch prompts (do not display "SWIC" or the mosque name on screen; continue sourcing times from `https://www.swic.uk/prayer-times` under the hood).

## Current 4-Screen Architecture (Stitch v3, `1448×1072`)

Shared top navigation bar (`AI Briefings`, `Calendar`, `Prayer & Weather`, `Screen Time`, `LINKED TO LAPTOP` chip, `Home` button) and persistent left glance column (clock, Gregorian & Hijri date, `NEXT PRAYER` countdown/Athan/Iqamah, compact current weather) identical across all 4 screens:

1. **AI Briefings (`screen-agent`, default Tab 1)** — One-way, read-only multi-item feed distinguishing **Antigravity** (inverted solid black `ANTIGRAVITY · INPUT`/`READY`/`ALERT` card with official monochrome arch logo), **Muse** (white `MUSE · <SOURCE>` card with black `M` wave logo), and **Gemini** (light gray `GEMINI · FOCUS BRIEF` card with bordered 4-point sparkle SVG), `Refresh` / `Clear` controls, plus expanded bottom **Current Work** strip (mode pill, `STREAK`, `TODAY`, cleaned active window title, right-aligned `PHONE` total — no Pomodoro).
2. **Calendar (`screen-calendar`, Tab 2)** — Proportional `08:00`–`19:00` vertical day timeline with greedy side-by-side overlap lane layout (`layoutOverlappingEvents`), `TOTAL FREE TIME` pill, dashed prayer markers with right-aligned tags (next prayer inverted black), open-gap labels or quiet-day upcoming summary card, and `NOW HH:MM` indicator.
3. **Prayer & Weather (`screen-prayer`, Tab 3)** — Dismissible black 15-min prayer reminder banner (`62px` `Dismiss` button, `PRAYER_REMINDER_MINUTES=15`), **Prayer Timings** 6-row table (next prayer inverted black, sourced from SWIC with Aladhan London + offline fallbacks), fixed `Friday Jumu’ah` prayer times, and 5 equal **Hourly Weather** tiles (Open-Meteo, no API key needed).
4. **Screen Time (`screen-screentime`, Tab 4 — no limits)** — 3 summary cards (`TOTAL TODAY` black, `LAPTOP` white, `PHONE` gray), 11-column stacked hourly vertical bar chart (`60m`/`30m`/`0m` dashed lines, black Laptop + gray Phone bars), and side-by-side `Laptop Top Categories` & `Phone Top Apps` horizontal bars.

## Future Roadmap & Todo List (Phase 2+)

- **Stitch v3 `1448×1072` 4-Tab Redesign (Done):** Implemented 4-screen **Kindle E-Ink Desk Companion** (`3325844320704862655`) including side-by-side overlapping Calendar events, bigger touch targets, and the no-limits hourly `Screen Time` tab.
- **AI Agent Input Alerts + Action Summaries (Done):** Antigravity workspace & global hooks (`.agents/hooks.json` → `scripts/kindle_agent_hook.js`) push tagged high-priority `ANTIGRAVITY · INPUT` / `READY` / `ALERT` cards, summarize **what is actually being asked** from `transcript.jsonl` + background Gemini 1-sentence refinement, mirror to `CLOUD_WORKER_URL` when configured, and auto-clear per conversation on `PreInvocation`.
- **Windows Auto-Start (Enabled):** `scripts/start_desk_buddy.vbs`, `scripts/setup_autostart.ps1` (`Kindle Desk Buddy.lnk` registered in `shell:startup`), `scripts/stop_desk_buddy.ps1` (stops only `node` on port `3000`, never kills `cloudflared`), and `docs/AUTOSTART.md`.
- **StayFree / Cross-Device Screen Time (Backend + UI Done):** `lib/screentime.js` + `GET /api/screentime` (`hourlyGraph`), Bearer-auth `POST`/`DELETE /api/screentime/phone`, `push_phone_screentime` Muse MCP tool (with optional `hourly` & `limit_minutes`), optional ActivityWatch poller (`1500ms` timeout, `60s` cache), `test/screentime.test.js` (10/10 pass), and `docs/SCREENTIME_SETUP.md`.
- **Free Cloud Deployment Package (Parity Complete, Ready to Deploy):** `cloud/worker.js` (with `hourlyGraph`, `laptop.todayFocusMinutes`, `ctx.waitUntil` Gemini alert refinement, optional `APP_PIN` lock screen, permanent HTTPS `/mcp` URL, `LAPTOP OFF` heartbeat expiry, and UCL Wi-Fi checklist), `cloud/wrangler.toml`, `cloud/laptop_sync.js` (syncs laptop `hourly` buckets), `test/worker.test.js`, and `cloud/DEPLOY.md`.
- **Dedicated Hardware Build (Later):** Custom ESP32-S3 e-paper device (e.g., ELECROW CrowPanel 5.79" or 7.5" raw e-paper panel + ESP32-S3 driver board) with:
  - `INMP441` I2S MEMS microphone for clean voice input
  - Optional `MAX98357A` I2S amplifier + mini speaker for audio feedback
  - 3D-printed PLA enclosure and desk stand (protecting ribbon cables and edges)

## Deployment & UCL Wi-Fi Notes (Reminder Checklist)

- **Confirmed Hardware:** Kindle Paperwhite 7th Gen (`DP75SDI` / PW3), firmware `5.16.2.1.1`, Wi-Fi MAC `<YOUR_KINDLE_MAC>` (2.4 GHz Wi-Fi only; native browser lacks landscape mode, usable CSS-rotated landscape canvas is `~1268×1072` / `~6:5`).
- **Free Hosting (Works with Laptop Off):** Deploy to **Cloudflare Workers** or **Vercel Hobby** (£0 free tier) behind a server-side **PIN/access code** so `GEMINI_API_KEY` and Google Calendar `.ics` stay hidden and private.
- **Gemini API Upgrade:** Migrate `POST /api/gemini` from legacy `generateContent` to the **Interactions API** (`POST /v1beta/interactions`) with `previous_interaction_id` for low-memory multi-turn chat and future ESP32-S3 voice/audio parity.
- **UCL Wi-Fi Options (PW3 cannot join `eduroam`):**
  - **On campus:** `UCLGuest` (The Cloud browser login — works wherever `eduroam` is available).
  - **UCL Halls:** `UCL Halls WiFi` — register MAC `<YOUR_KINDLE_MAC>` for persistent access.
  - **Fallback:** 2.4 GHz phone hotspot (Maximize Compatibility on iPhone) or Windows Mobile Hotspot (`http://192.168.137.1:3000` when laptop is on).
  - **Phase 2 ESP32-S3:** Check **UCL IoT Wi-Fi** for headless hardware builds.
