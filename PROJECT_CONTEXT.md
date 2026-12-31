# Design & Hardware Reference

Technical constraints and architecture guidelines for **Kindle Desk Buddy** on e-ink displays.

## Target Device (Phase 1)

- **Device:** Kindle Paperwhite 7th Gen (`DP75SDI` / PW3, `1448×1072` landscape viewport when rotated via WebLaunch).
- **Stock Browser:** Works directly in the Experimental Browser (zero jailbreak required).
- **Jailbroken Fullscreen (Optional):** Works edge-to-edge in **WebLaunch v2** (zero URL bar, zero status bar) with a `DESK_BUDDY_READY` handshake and monochrome offline retry overlay.
- **Browser Compatibility Constraints (Strict):**
  - **JavaScript (`public/app.js`):** Pure **ES5** only (`var`, `function`, `XMLHttpRequest`). No `const`, `let`, arrow functions (`=>`), template literals (`` ` ``), or `fetch()`.
  - **CSS (`public/style.css`):** No CSS Grid, no CSS custom properties (`var(--...)`), no `calc()`, no `rgba()`, no gradients, no box shadows, no transitions, and no animations. Use classic `display: table` / `table-cell` / `inline-table` layouts and crisp `2px` borders.

## Visual & Aniconic Design Rules

- **Palette:** Strictly monochrome — pure white (`#FFFFFF`) background, pure black (`#000000`) ink, sparse light gray (`#E0E0E0`) accents, and crisp solid borders.
- **Aniconic UI:** No faces, characters, robots, animals, or emojis anywhere in the UI or SVGs. Only clean geometric line art and recognizable monochrome service marks (WhatsApp, Outlook, Muse, Antigravity, Gemini).
- **Read-Only Display Rule:** The Kindle is a one-way glance display — alerts and focus notes should be self-contained statements, never questions waiting for a reply typed on the Kindle.

## 4-Screen Architecture (`1448×1072`)

Shared top navigation bar (`Action Board`, `Calendar`, `Prayer & Weather`, `Screen Time`, `LINKED TO LAPTOP` chip, `Home` button) and persistent left glance column (clock, Gregorian & Hijri date, `NEXT PRAYER` countdown/Athan/Iqamah, compact current weather):

1. **Action Board (`screen-agent`)** — Unresponded alerts board (3 cards/page, `52px` `Done` button with tap dead-zone, tap-to-expand full-text modal, live pop-up ping banner), plus bottom **Current Work** strip (mode, streak, StayFree `TODAY` laptop total, mobile total, and tap-to-expand **`FOCUS:`** note).
2. **Calendar (`screen-calendar`)** — Scrollable full-day `00:00`–`23:59` timeline with pinned **`ALL DAY`** banner strip (tap-to-expand chips, multi-day RFC 5545 spans, `DAILY`/`WEEKLY`/`MONTHLY`/`YEARLY` recurrence), side-by-side overlapping event lanes, dashed prayer markers, `‹ / Today / ›`, and `Next Event` auto-lock.
3. **Prayer & Weather (`screen-prayer`)** — Dismissible 15-min prayer reminder banner, 6-row **Prayer Timings** table (worldwide Aladhan API by default, optional custom masjid HTML URL), Friday Jumu'ah schedule, and 5-slot hourly Open-Meteo weather forecast.
4. **Screen Time (`screen-screentime`)** — 3 summary cards (`TOTAL TODAY`, `LAPTOP`, `PHONE & TABLET`), full 24-hour stacked hourly bar chart, side-by-side top app bars, and `‹ / Today / ›` history browsing up to 92 days.

## Cloudflare Workers Free-Tier Design

- **SQLite Durable Object (`DeskStateDO`):** Strongly-consistent storage for live notifications, focus brief, desk modes, laptop heartbeats, manual phone stats, and Automata WhatsApp/Email polling state (**0 KV writes** for hot updates).
- **Slow-Cache Memoization (`DESK_KV` + 60s isolate RAM cache):** Only `Calendar`, `Prayer Timings`, and `StayFree` read-through caches touch KV.
- **Single DO Read per `/api/live`:** Collapses live polling to 1 Worker request + 1 DO read per second, staying safely inside Cloudflare's free tier.
- **Auto-Reload (`uiVersion`):** Polling compares `data.uiVersion` against the loaded version and automatically refreshes the Kindle when a new deploy ships.

## Phase 2 Ideas (Dedicated Hardware)

- Custom ESP32-S3 e-paper device (e.g., 5.79" or 7.5" raw e-paper panel + driver board)
- Optional `INMP441` I2S microphone & `MAX98357A` speaker
- 3D-printed enclosure and desk stand
