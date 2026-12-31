# Screen Time Setup (Phone StayFree + Optional ActivityWatch)

Kindle Desk Buddy aggregates laptop focus time, optional local [ActivityWatch](https://activitywatch.net/) stats, and phone screen time pushed from Meta Muse (via StayFree MCP) or REST.

All state is **in-memory per local day** and resets automatically at local midnight.

---

## API Overview

| Method | Path | Auth | Purpose |
| --- | --- | --- | --- |
| `GET` | `/api/screentime` | Public (read-only) | Unified snapshot: `laptop`, `activityWatch`, `phone`, `hourlyGraph` |
| `GET` | `/api/activity` | Public (read-only) | Includes compact `phoneScreenTime` (`null` if unset today) |
| `POST` | `/api/screentime/phone` | `Bearer <MUSE_TOKEN>` | Ingest today's phone screen time (with optional `hourly` buckets) |
| `DELETE` | `/api/screentime/phone` | `Bearer <MUSE_TOKEN>` | Clear today's phone screen time |
| `POST` | `/mcp` | `Bearer <MUSE_TOKEN>` | Exposes `push_phone_screentime` MCP tool |

The **Screen Time** tab has **no forced daily limits** — it focuses on the stacked hourly day graph (`hourlyGraph`, starting at `08:00` or earlier if active) plus `Laptop Top Categories` and `Phone Top Apps`.

Optional `limitMinutes` is still accepted for backwards compatibility (computes `status`: `ok`, `near_limit`, `over_limit`). `topApps` is capped at **5 items**. Daily totals are clamped to `0–1440` and per-hour buckets to `0–60`.

---

## A. Phone Screen Time via StayFree MCP + Meta Muse

1. **Connect StayFree MCP to Muse**
   - Install/configure [`kevinkreker-byte/stayfree-mcp`](https://github.com/kevinkreker-byte/stayfree-mcp) following its repository setup instructions so Muse can query your daily phone usage.
2. **Ensure Kindle Desk Buddy MCP is connected to Muse**
   - Point Muse to your server's `/mcp` endpoint (or your permanent Cloudflare Workers URL `https://<worker>.workers.dev/mcp`) with `Authorization: Bearer <MUSE_TOKEN>`.
   - Verify `push_phone_screentime` appears in `GET /mcp/info`.
3. **Ask Muse / schedule a periodic sync (ready-to-paste prompt)**
   > Check today's phone usage in StayFree (total minutes, top 5 apps, and hourly breakdown by hour if available) and call `push_phone_screentime` on my Kindle Desk Buddy with `total_minutes`, `top_apps`, `hourly`, and `source: "StayFree"`. Do not set any `limit_minutes`.
   - Arguments accepted by `push_phone_screentime`:
     ```json
     {
       "total_minutes": 95,
       "top_apps": [
         { "name": "Instagram", "minutes": 38 },
         { "name": "YouTube", "minutes": 29 }
       ],
       "hourly": [
         { "hour": "09:00", "minutes": 18 },
         { "hour": "12:00", "minutes": 32 },
         { "hour": "15:00", "minutes": 45 }
       ],
       "source": "StayFree",
       "note": "Check-in"
     }
     ```
   - `hourly` accepts either `[{ "hour": "09:00", "minutes": 18 }]` or a 24-element minutes array (`index 0..23`).
4. **Direct REST alternative (curl / Shortcuts / automation)**
   ```bash
   curl -X POST http://localhost:3000/api/screentime/phone \
     -H "Authorization: Bearer <MUSE_TOKEN>" \
     -H "Content-Type: application/json" \
     -d '{"totalMinutes":95,"topApps":[{"name":"Instagram","minutes":38}],"hourly":[{"hour":"09:00","minutes":18}]}'
   ```
   To clear today's phone reading:
   ```bash
   curl -X DELETE http://localhost:3000/api/screentime/phone \
     -H "Authorization: Bearer <MUSE_TOKEN>"
   ```

---

## B. Optional Local ActivityWatch Install

ActivityWatch is completely optional. If it is not installed or running, `GET /api/screentime` fails silently with:
```json
"activityWatch": { "available": false, "reason": "..." }
```
with a fast **1500 ms** timeout and **60 s** cache.

1. Download and install [ActivityWatch](https://activitywatch.net/) for Windows (optionally install the browser web watcher extension to populate `topDomains`).
2. Leave it running on its default local port `http://127.0.0.1:5600`.
3. Optional `.env` override if you use a custom port or host:
   ```ini
   ACTIVITYWATCH_URL=http://127.0.0.1:5600
   ```
4. Verify:
   ```bash
   curl "http://localhost:3000/api/screentime?refresh=1"
   ```
   When active, `activityWatch.available` is `true` with `totalMinutes`, `topApps` (top 5), and `topDomains` (top 5).
