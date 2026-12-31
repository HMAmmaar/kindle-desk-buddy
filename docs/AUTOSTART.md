# Kindle Desk Buddy Auto-Start Guide (Windows)

This guide covers silent Windows login auto-start, safe manual start/stop, optional persistent `cloudflared` tunnel auto-start, and global Antigravity hooks. No administrator privileges are required for the Desk Buddy server auto-start.

## Scripts

| File | Purpose |
| --- | --- |
| `scripts/start_desk_buddy.vbs` | Silently launches `node server.js` with zero console popup window. Checks TCP port `3000` first (`LISTENING`) so duplicate servers are never spawned. |
| `scripts/setup_autostart.ps1` | Idempotently creates or updates `Kindle Desk Buddy.lnk` in the per-user Windows Startup folder (`shell:startup`). Supports `-Remove` and `-WhatIf`. |
| `scripts/stop_desk_buddy.ps1` | Stops **only** the `node` process listening on port `3000`. Explicitly refuses to stop `cloudflared` or non-`node` processes. Supports `-WhatIf`. |

## Enable Auto-Start on Login

From the project root in PowerShell:

```powershell
# Preview without making changes
powershell -ExecutionPolicy Bypass -File .\scripts\setup_autostart.ps1 -WhatIf

# Register the Startup folder shortcut (idempotent, safe to re-run)
powershell -ExecutionPolicy Bypass -File .\scripts\setup_autostart.ps1
```

## Disable / Remove Auto-Start

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\setup_autostart.ps1 -Remove
```

## Manual Silent Start & Safe Stop

```powershell
# Start silently (no-op if port 3000 is already listening)
wscript.exe //B //Nologo .\scripts\start_desk_buddy.vbs

# Preview stop without killing anything
powershell -ExecutionPolicy Bypass -File .\scripts\stop_desk_buddy.ps1 -WhatIf

# Stop only the node process on port 3000 (never touches cloudflared)
powershell -ExecutionPolicy Bypass -File .\scripts\stop_desk_buddy.ps1
```

## Verify It Is Running

```powershell
# Check listener on port 3000
Get-NetTCPConnection -LocalPort 3000 -State Listen

# Confirm API responds with HTTP 200
(Invoke-WebRequest -Uri 'http://localhost:3000/api/activity' -UseBasicParsing).StatusCode

# Check whether cloudflared is running (optional)
[bool](Get-Process -Name cloudflared -ErrorAction SilentlyContinue)
```

## Global Antigravity Hooks (Optional, All Repos)

To enable Kindle AI agent input alerts across all Antigravity workspaces (safely merges into `~/.gemini/config/hooks.json`), run this one-line command:

```powershell
node scripts/install_global_hook.js
```

## Optional: Persistent Named `cloudflared` Tunnel Auto-Start

`setup_autostart.ps1` does **not** install, start, or kill `cloudflared`. If you create a persistent named Cloudflare Tunnel with a config file at `~/.cloudflared/config.yml` (pointing to `http://127.0.0.1:3000`), you can auto-start it separately in one of two ways:

1. **Per-user Startup shortcut (no admin):** create a shortcut in `shell:startup` (or a small silent `.vbs` wrapper) targeting:
   ```text
   cloudflared.exe tunnel run <your-tunnel-name>
   ```
2. **Windows Service (requires admin):**
   ```powershell
   cloudflared service install
   ```

Verify with `Get-Process -Name cloudflared` after signing back in.
