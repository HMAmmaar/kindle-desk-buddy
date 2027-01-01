'use strict';

/**
 * Kindle Desk Buddy — Laptop Activity Sync Agent (Windows, zero dependencies)
 * Polls local http://127.0.0.1:3000/api/activity every 15s and POSTs the
 * snapshot to CLOUD_WORKER_URL/api/laptop/heartbeat with Bearer LAPTOP_SYNC_TOKEN
 * (falling back to MUSE_TOKEN).
 *
 * Security: never prints LAPTOP_SYNC_TOKEN, MUSE_TOKEN, or other .env secrets.
 */

const fs = require('fs');
const path = require('path');

const ENV_PATH = path.join(__dirname, '..', '.env');
const DEFAULT_LOCAL_URL = 'http://127.0.0.1:3000/api/activity';
const DEFAULT_INTERVAL_MS = 15000;
const FETCH_TIMEOUT_MS = 8000;

function parseEnvFile(envPath) {
  const values = {};
  if (!fs.existsSync(envPath)) return values;
  const raw = fs.readFileSync(envPath, 'utf8');
  const lines = raw.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.charAt(0) === '#') continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    if (!key) continue;
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    values[key] = val;
  }
  return values;
}

function loadConfig() {
  const fileEnv = parseEnvFile(ENV_PATH);
  function getVal(key, fallback) {
    if (process.env[key] !== undefined && String(process.env[key]).trim() !== '') {
      return String(process.env[key]).trim();
    }
    if (fileEnv[key] !== undefined && String(fileEnv[key]).trim() !== '') {
      return String(fileEnv[key]).trim();
    }
    return fallback;
  }

  const workerUrl = getVal('CLOUD_WORKER_URL', '').replace(/\/+$/, '');
  const syncToken = getVal('LAPTOP_SYNC_TOKEN', '') || getVal('MUSE_TOKEN', '');
  const rawLocalUrl = getVal('LOCAL_ACTIVITY_URL', DEFAULT_LOCAL_URL);
  let localUrl = rawLocalUrl;
  if (!isValidLocalUrl(rawLocalUrl)) {
    console.warn('[' + timestamp() + '] Invalid LOCAL_ACTIVITY_URL (must use http:// loopback); falling back to ' + DEFAULT_LOCAL_URL);
    localUrl = DEFAULT_LOCAL_URL;
  }
  const rawInterval = Number(getVal('SYNC_INTERVAL_MS', String(DEFAULT_INTERVAL_MS)));
  const intervalMs = Number.isFinite(rawInterval) && rawInterval >= 5000 ? Math.round(rawInterval) : DEFAULT_INTERVAL_MS;

  return { workerUrl, syncToken, museToken: syncToken, localUrl, intervalMs };
}

function isValidLocalUrl(urlStr) {
  try {
    const u = new URL(urlStr);
    if (u.protocol !== 'http:') return false;
    const host = String(u.hostname || '').replace(/^\[|\]$/g, '').toLowerCase();
    return host === '127.0.0.1' || host === 'localhost' || host === '::1';
  } catch (e) {
    return false;
  }
}

function isValidWorkerUrl(urlStr) {
  try {
    const u = new URL(urlStr);
    if (u.protocol === 'https:') return true;
    if (u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost')) return true;
    return false;
  } catch (e) {
    return false;
  }
}

function timestamp() {
  const d = new Date();
  const p = (n) => (n < 10 ? '0' + n : String(n));
  return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
}

async function drainResponse(resp) {
  try {
    if (resp && resp.body && typeof resp.body.cancel === 'function') {
      await resp.body.cancel();
    } else if (resp && typeof resp.text === 'function') {
      await resp.text();
    }
  } catch (e) {
    // Ignore body drain errors
  }
}

async function syncOnce(cfg) {
  let activity;
  try {
    const localResp = await fetch(cfg.localUrl, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { Accept: 'application/json' },
    });
    if (!localResp.ok) {
      await drainResponse(localResp);
      console.warn('[' + timestamp() + '] local activity HTTP ' + localResp.status);
      return { ok: false, reason: 'local_http_' + localResp.status };
    }
    activity = await localResp.json();
    if (!activity || typeof activity !== 'object') {
      console.warn('[' + timestamp() + '] local activity returned invalid JSON object');
      return { ok: false, reason: 'local_invalid_json' };
    }
  } catch (err) {
    console.warn('[' + timestamp() + '] local server unreachable (skipping heartbeat)');
    return { ok: false, reason: 'local_unreachable' };
  }

  let hourly = [];
  const localScreenTimeUrl = /\/api\/activity$/i.test(cfg.localUrl)
    ? cfg.localUrl.replace(/\/api\/activity$/i, '/api/screentime')
    : 'http://127.0.0.1:3000/api/screentime';
  try {
    const stResp = await fetch(localScreenTimeUrl, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { Accept: 'application/json' },
    });
    if (stResp.ok) {
      const st = await stResp.json();
      if (Array.isArray(st && st.laptop && st.laptop.hourly)) {
        hourly = st.laptop.hourly;
      }
    } else {
      await drainResponse(stResp);
    }
  } catch (err) {
    // Best-effort hourly sync; keep heartbeat uploading even if screentime fails
  }

  const payload = {
    mode: activity.mode || 'standby',
    label: activity.label || 'Standby',
    app: activity.app || 'Active laptop window',
    streakSeconds: Number(activity.streakSeconds || 0) || 0,
    todayFocusSeconds: Number(activity.todayFocusSeconds || 0) || 0,
    todayBreakdown: Array.isArray(activity.todayBreakdown) ? activity.todayBreakdown.slice(0, 3) : [],
    hourly,
    nudge: activity.nudge || '',
    live: Boolean(activity.live),
  };

  const heartbeatUrl = cfg.workerUrl + '/api/laptop/heartbeat';
  const authToken = cfg.syncToken || cfg.museToken || '';
  try {
    const remoteResp = await fetch(heartbeatUrl, {
      method: 'POST',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + authToken,
      },
      body: JSON.stringify(payload),
    });
    if (!remoteResp.ok) {
      await drainResponse(remoteResp);
      if (remoteResp.status === 401 || remoteResp.status === 403) {
        console.error('[' + timestamp() + '] heartbeat auth rejected (HTTP ' + remoteResp.status + ') — verify LAPTOP_SYNC_TOKEN / MUSE_TOKEN matches Cloudflare secret.');
      } else {
        console.warn('[' + timestamp() + '] heartbeat HTTP ' + remoteResp.status);
      }
      return { ok: false, reason: 'remote_http_' + remoteResp.status, status: remoteResp.status };
    }
    await drainResponse(remoteResp);
    console.log(
      '[' + timestamp() + '] synced mode=' + payload.mode + ' live=' + payload.live + ' (HTTP ' + remoteResp.status + ')'
    );
    return { ok: true, mode: payload.mode, live: payload.live };
  } catch (err) {
    console.warn('[' + timestamp() + '] heartbeat upload failed (network error)');
    return { ok: false, reason: 'remote_network_error' };
  }
}

async function main() {
  const once = process.argv.indexOf('--once') !== -1;
  const cfg = loadConfig();

  if (!cfg.workerUrl || !isValidWorkerUrl(cfg.workerUrl)) {
    console.error('Missing or invalid CLOUD_WORKER_URL in .env (expected https://<worker>.workers.dev).');
    process.exit(1);
  }
  if (!cfg.syncToken) {
    console.error('Missing LAPTOP_SYNC_TOKEN (or MUSE_TOKEN) in .env (must match Wrangler secret).');
    process.exit(1);
  }

  console.log('[' + timestamp() + '] Kindle Desk Buddy laptop sync -> ' + cfg.workerUrl + ' (every ' + Math.round(cfg.intervalMs / 1000) + 's)');
  const firstRes = await syncOnce(cfg);
  if (once) return;

  let consecutiveFailures = firstRes && firstRes.ok ? 0 : 1;
  let stopping = false;
  let loopTimer = null;

  function scheduleNext() {
    if (stopping) return;
    const backoffFactor = consecutiveFailures > 0 ? Math.min(8, Math.pow(2, consecutiveFailures - 1)) : 1;
    const delayMs = Math.min(120000, cfg.intervalMs * backoffFactor);
    loopTimer = setTimeout(async () => {
      loopTimer = null;
      let res = null;
      try {
        res = await syncOnce(cfg);
      } catch (err) {
        console.warn('[' + timestamp() + '] sync loop error: ' + (err && err.message ? err.message : 'unknown'));
      }
      consecutiveFailures = (res && res.ok) ? 0 : (consecutiveFailures + 1);
      scheduleNext();
    }, delayMs);
  }

  function handleStop() {
    stopping = true;
    if (loopTimer) clearTimeout(loopTimer);
    process.exit(0);
  }

  process.on('SIGINT', handleStop);
  process.on('SIGTERM', handleStop);
  scheduleNext();
}

process.on('unhandledRejection', (err) => {
  console.warn('[' + timestamp() + '] unhandledRejection: ' + (err && err.message ? err.message : 'unknown'));
});

process.on('uncaughtException', (err) => {
  console.error('[' + timestamp() + '] uncaughtException: ' + (err && err.message ? err.message : 'unknown'));
});

if (require.main === module) {
  main();
} else {
  module.exports = { parseEnvFile, isValidWorkerUrl, isValidLocalUrl, loadConfig, syncOnce };
}
