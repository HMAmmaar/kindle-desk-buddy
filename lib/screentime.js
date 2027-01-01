'use strict';

const DEFAULT_AW_BASE_URL = 'http://127.0.0.1:5600';
const AW_TIMEOUT_MS = 1500;
const AW_CACHE_TTL_MS = 60 * 1000;
const MAX_TOP_APPS = 5;
const MAX_MINUTES_PER_DAY = 1440;

let phoneState = null;
let awCache = {
  baseUrl: '',
  dateKey: '',
  fetchedAtMs: 0,
  payload: null,
};

function pad2(n) {
  return n < 10 ? '0' + n : String(n);
}

function getLocalDateKey(d) {
  const date = d instanceof Date ? d : new Date(d !== undefined ? d : Date.now());
  return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
}

function formatTimeHHMM(d) {
  const date = d instanceof Date ? d : new Date(d !== undefined ? d : Date.now());
  return pad2(date.getHours()) + ':' + pad2(date.getMinutes());
}

function sanitizeText(val, maxLen) {
  return String(val === undefined || val === null ? '' : val)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function clampMinutes(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(MAX_MINUTES_PER_DAY, Math.round(n)));
}

function sanitizeLimitMinutes(val) {
  if (val === undefined || val === null || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.max(1, Math.min(MAX_MINUTES_PER_DAY, Math.round(n)));
}

const ST_KNOWN_APPS = {
  'com.google.android.apps.dreamliner': 'Pixel Stand',
  'com.google.android.apps.dreamlin': 'Pixel Stand',
  'com.google.android.apps.nexuslauncher': 'Pixel Launcher',
  'com.google.android.apps.nexuslau': 'Pixel Launcher',
  'com.android.systemui': 'System UI',
  'com.android.settings': 'Settings',
  'com.android.vending': 'Play Store',
  'com.whatsapp': 'WhatsApp',
  'whatsapp.root': 'WhatsApp',
  'com.snapchat.android': 'Snapchat',
  'com.instagram.android': 'Instagram',
  'com.google.android.youtube': 'YouTube',
  'com.google.android.gm': 'Gmail',
  'com.microsoft.office.outlook': 'Outlook',
  'com.android.chrome': 'Chrome',
  'com.brave.browser': 'Brave',
  'com.spotify.music': 'Spotify',
};

const ST_GENERIC_SKIP_SEGS = new Set([
  'android', 'app', 'apps', 'mobile', 'client', 'free', 'pro', 'lite', 'release', 'google',
]);

function normalizeScreenTimeAppName(rawName) {
  let clean = sanitizeText(rawName, 120);
  if (!clean) return '';
  const lower = clean.toLowerCase();
  if (ST_KNOWN_APPS[lower]) return ST_KNOWN_APPS[lower];
  const knownKeys = Object.keys(ST_KNOWN_APPS);
  for (let i = 0; i < knownKeys.length; i++) {
    const k = knownKeys[i];
    if (k.length >= 20 && (lower.startsWith(k) || (lower.length >= 24 && k.startsWith(lower)))) {
      return ST_KNOWN_APPS[k];
    }
  }
  if (/^(?:com|org|net|io|me|app|uk)\.[a-z0-9_.-]+$/i.test(clean)) {
    const segs = clean.split('.').filter(Boolean);
    let chosen = segs[segs.length - 1] || clean;
    for (let i = segs.length - 1; i >= 1; i--) {
      if (!ST_GENERIC_SKIP_SEGS.has(segs[i].toLowerCase())) {
        chosen = segs[i];
        break;
      }
    }
    clean = chosen
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .split(' ')
      .map((w) => (w ? w.charAt(0).toUpperCase() + w.slice(1) : ''))
      .join(' ');
  } else {
    clean = clean.replace(/\.(?:root|exe)$/i, '').trim();
  }
  return clean.slice(0, 32);
}

function sanitizeTopApps(rawApps) {
  if (!Array.isArray(rawApps)) return [];
  const out = [];
  for (let i = 0; i < rawApps.length && out.length < MAX_TOP_APPS; i++) {
    const entry = rawApps[i];
    if (typeof entry === 'string') {
      const name = normalizeScreenTimeAppName(entry);
      if (name) out.push({ name, minutes: null });
      continue;
    }
    if (entry && typeof entry === 'object') {
      const name = normalizeScreenTimeAppName(entry.name || entry.app || entry.title || '');
      if (!name) continue;
      const hasMinutes =
        entry.minutes !== undefined &&
        entry.minutes !== null &&
        entry.minutes !== '' &&
        Number.isFinite(Number(entry.minutes));
      out.push({
        name,
        minutes: hasMinutes ? clampMinutes(entry.minutes) : null,
      });
    }
  }
  return out;
}

function computePhoneStatus(totalMinutes, limitMinutes) {
  if (!limitMinutes || limitMinutes <= 0) return 'ok';
  const ratio = totalMinutes / limitMinutes;
  if (ratio >= 1) return 'over_limit';
  if (ratio >= 0.8) return 'near_limit';
  return 'ok';
}

function clampHourMinutes(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(60, Math.round(n)));
}

function parseHourKey(val) {
  if (typeof val === 'number' && Number.isFinite(val)) {
    const h = Math.floor(val);
    return h >= 0 && h <= 23 ? h : -1;
  }
  const s = String(val === undefined || val === null ? '' : val).trim();
  const m = /^(\d{1,2})(?::\d{2})?$/.exec(s);
  if (!m) return -1;
  const h = Number(m[1]);
  return h >= 0 && h <= 23 ? h : -1;
}

function sanitizeHourlyMinutes(rawHourly) {
  const out = {};
  if (!rawHourly) return out;
  if (Array.isArray(rawHourly)) {
    const isNumberList = rawHourly.length === 24 && rawHourly.every((x) => typeof x === 'number' || (typeof x === 'string' && x.trim() !== '' && Number.isFinite(Number(x))));
    if (isNumberList) {
      for (let h = 0; h < 24; h++) {
        const mins = clampHourMinutes(rawHourly[h]);
        if (mins > 0) out[h] = mins;
      }
      return out;
    }
    for (let i = 0; i < rawHourly.length; i++) {
      const entry = rawHourly[i];
      if (!entry || typeof entry !== 'object') continue;
      const h = parseHourKey(entry.hour !== undefined ? entry.hour : entry.h);
      if (h === -1) continue;
      const mins = clampHourMinutes(entry.minutes !== undefined ? entry.minutes : entry.phoneMinutes);
      if (mins > 0) out[h] = mins;
    }
    return out;
  }
  if (typeof rawHourly === 'object') {
    for (const key of Object.keys(rawHourly)) {
      const h = parseHourKey(key);
      if (h === -1) continue;
      const mins = clampHourMinutes(rawHourly[key]);
      if (mins > 0) out[h] = mins;
    }
  }
  return out;
}

function hourlyMapToArray(hourlyMap) {
  const out = [];
  const map = hourlyMap && typeof hourlyMap === 'object' ? hourlyMap : {};
  const hours = Object.keys(map)
    .map((k) => Number(k))
    .filter((h) => Number.isFinite(h) && h >= 0 && h <= 23 && map[h] > 0)
    .sort((a, b) => a - b);
  for (let i = 0; i < hours.length; i++) {
    const h = hours[i];
    out.push({ hour: pad2(h) + ':00', minutes: clampHourMinutes(map[h]) });
  }
  return out;
}

function buildDailyHourlyGraph(laptopHourlyMap, awHourlyArr, phoneHourlyArr) {
  const laptopClean = sanitizeHourlyMinutes(laptopHourlyMap);
  const awClean = sanitizeHourlyMinutes(awHourlyArr);
  const phoneClean = sanitizeHourlyMinutes(phoneHourlyArr);
  const useAw = Object.keys(awClean).length > 0;
  const activeLaptop = useAw ? awClean : laptopClean;

  const graph = [];
  for (let h = 0; h <= 23; h++) {
    const laptopMinutes = clampHourMinutes(activeLaptop[h] || 0);
    const phoneMinutes = clampHourMinutes(phoneClean[h] || 0);
    graph.push({
      hour: pad2(h) + ':00',
      laptopMinutes,
      phoneMinutes,
      totalMinutes: laptopMinutes + phoneMinutes,
    });
  }
  return graph;
}

function clonePhoneState(state) {
  if (!state) return null;
  return {
    dateKey: state.dateKey,
    totalMinutes: state.totalMinutes,
    limitMinutes: state.limitMinutes,
    percentOfLimit: state.percentOfLimit,
    status: state.status,
    topApps: state.topApps.map((item) => ({ name: item.name, minutes: item.minutes })),
    hourly: hourlyMapToArray(state.hourly),
    source: state.source,
    note: state.note,
    updatedAt: state.updatedAt,
  };
}

function resetIfNewDay(nowDate) {
  if (!phoneState) return;
  const todayKey = getLocalDateKey(nowDate);
  if (phoneState.dateKey !== todayKey) {
    phoneState = null;
  }
}

function setPhoneScreenTime(input, nowOverride) {
  const data = input && typeof input === 'object' ? input : {};
  const nowDate = nowOverride instanceof Date ? nowOverride : new Date(nowOverride !== undefined ? nowOverride : Date.now());
  const dateKey = getLocalDateKey(nowDate);

  const totalMinutes = clampMinutes(data.totalMinutes);
  const limitMinutes = sanitizeLimitMinutes(data.limitMinutes);
  const topApps = sanitizeTopApps(data.topApps);
  const hourly = sanitizeHourlyMinutes(data.hourly !== undefined ? data.hourly : data.hourlyMinutes);
  const source = sanitizeText(data.source || 'StayFree', 24) || 'StayFree';
  const note = sanitizeText(data.note || '', 120);
  const status = computePhoneStatus(totalMinutes, limitMinutes);
  const percentOfLimit = limitMinutes ? Math.round((totalMinutes / limitMinutes) * 100) : null;

  phoneState = {
    dateKey,
    totalMinutes,
    limitMinutes,
    percentOfLimit,
    status,
    topApps,
    hourly,
    source,
    note,
    updatedAt: formatTimeHHMM(nowDate),
  };

  return clonePhoneState(phoneState);
}

function getPhoneScreenTime(nowOverride) {
  const nowDate = nowOverride instanceof Date ? nowOverride : new Date(nowOverride !== undefined ? nowOverride : Date.now());
  resetIfNewDay(nowDate);
  return clonePhoneState(phoneState);
}

function getCompactPhoneScreenTime(nowOverride) {
  const full = getPhoneScreenTime(nowOverride);
  if (!full) return null;
  return {
    totalMinutes: full.totalMinutes,
    limitMinutes: full.limitMinutes,
    percentOfLimit: full.percentOfLimit,
    status: full.status,
    topApps: full.topApps,
    source: full.source,
    updatedAt: full.updatedAt,
  };
}

function clearPhoneScreenTime() {
  phoneState = null;
  return { ok: true };
}

function clearActivityWatchCache() {
  awCache = {
    baseUrl: '',
    dateKey: '',
    fetchedAtMs: 0,
    payload: null,
  };
}

function normalizeAwBaseUrl(baseUrl) {
  const raw = sanitizeText(baseUrl || DEFAULT_AW_BASE_URL, 200);
  return (raw || DEFAULT_AW_BASE_URL).replace(/\/+$/, '');
}

async function fetchJsonWithTimeout(url, timeoutMs, fetchImpl) {
  const doFetch = typeof fetchImpl === 'function' ? fetchImpl : fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, timeoutMs);
  try {
    const resp = await doFetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!resp || !resp.ok) {
      throw new Error('HTTP ' + (resp ? resp.status : 'unknown'));
    }
    return await resp.json();
  } finally {
    clearTimeout(timer);
  }
}

function extractDomain(rawUrl) {
  if (!rawUrl) return '';
  try {
    const u = new URL(String(rawUrl));
    return sanitizeText(u.hostname.replace(/^www\./i, ''), 40);
  } catch (e) {
    return '';
  }
}

function sortTopBuckets(totalsMap, maxItems) {
  const items = [];
  for (const key of Object.keys(totalsMap)) {
    const secs = Number(totalsMap[key] || 0);
    if (secs <= 0) continue;
    items.push({
      name: key,
      minutes: Math.max(1, Math.round(secs / 60)),
      secs,
    });
  }
  items.sort((a, b) => b.secs - a.secs);
  return items.slice(0, maxItems).map((item) => ({
    name: item.name,
    minutes: item.minutes,
  }));
}

async function fetchActivityWatchSummary(baseUrl, options) {
  const opts = options && typeof options === 'object' ? options : {};
  const normalizedBase = normalizeAwBaseUrl(baseUrl);
  const nowDate = opts.now instanceof Date ? opts.now : new Date(opts.now !== undefined ? opts.now : Date.now());
  const nowMs = nowDate.getTime();
  const dateKey = getLocalDateKey(nowDate);
  const timeoutMs = Number.isFinite(Number(opts.timeoutMs)) && Number(opts.timeoutMs) > 0
    ? Number(opts.timeoutMs)
    : AW_TIMEOUT_MS;
  const cacheTtlMs = Number.isFinite(Number(opts.cacheTtlMs)) && Number(opts.cacheTtlMs) >= 0
    ? Number(opts.cacheTtlMs)
    : AW_CACHE_TTL_MS;

  if (
    !opts.forceRefresh &&
    awCache.payload &&
    awCache.baseUrl === normalizedBase &&
    awCache.dateKey === dateKey &&
    nowMs - awCache.fetchedAtMs < cacheTtlMs
  ) {
    return Object.assign({}, awCache.payload, { cached: true });
  }

  try {
    const bucketsObj = await fetchJsonWithTimeout(
      normalizedBase + '/api/0/buckets',
      timeoutMs,
      opts.fetchImpl
    );
    if (!bucketsObj || typeof bucketsObj !== 'object' || Array.isArray(bucketsObj)) {
      throw new Error('Unexpected buckets response');
    }

    const bucketIds = Object.keys(bucketsObj);
    const windowBuckets = [];
    const webBuckets = [];
    for (let i = 0; i < bucketIds.length; i++) {
      const id = bucketIds[i];
      const meta = bucketsObj[id] || {};
      const type = String(meta.type || '').toLowerCase();
      if (type === 'currentwindow' || /^aw-watcher-window/i.test(id)) {
        windowBuckets.push(id);
      } else if (type === 'web.tab.current' || /^aw-watcher-web/i.test(id)) {
        webBuckets.push(id);
      }
    }

    const startOfDay = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate(), 0, 0, 0);
    const query =
      '?start=' + encodeURIComponent(startOfDay.toISOString()) +
      '&end=' + encodeURIComponent(nowDate.toISOString()) +
      '&limit=2000';

    let totalSeconds = 0;
    const appTotals = {};
    const domainTotals = {};
    const hourlySecs = {};

    for (let i = 0; i < windowBuckets.length; i++) {
      const bId = windowBuckets[i];
      const events = await fetchJsonWithTimeout(
        normalizedBase + '/api/0/buckets/' + encodeURIComponent(bId) + '/events' + query,
        timeoutMs,
        opts.fetchImpl
      );
      if (!Array.isArray(events)) continue;
      for (let j = 0; j < events.length; j++) {
        const ev = events[j];
        const dur = Number(ev && ev.duration);
        if (!Number.isFinite(dur) || dur <= 0) continue;
        const appName = sanitizeText((ev.data && ev.data.app) || 'Unknown', 32) || 'Unknown';
        appTotals[appName] = (appTotals[appName] || 0) + dur;
        totalSeconds += dur;
        if (ev.timestamp) {
          const evDate = new Date(ev.timestamp);
          if (!Number.isNaN(evDate.getTime())) {
            const evHour = evDate.getHours();
            hourlySecs[evHour] = (hourlySecs[evHour] || 0) + dur;
          }
        }
      }
    }

    for (let i = 0; i < webBuckets.length; i++) {
      const bId = webBuckets[i];
      const events = await fetchJsonWithTimeout(
        normalizedBase + '/api/0/buckets/' + encodeURIComponent(bId) + '/events' + query,
        timeoutMs,
        opts.fetchImpl
      );
      if (!Array.isArray(events)) continue;
      for (let j = 0; j < events.length; j++) {
        const ev = events[j];
        const dur = Number(ev && ev.duration);
        if (!Number.isFinite(dur) || dur <= 0) continue;
        const domain =
          extractDomain(ev.data && ev.data.url) ||
          sanitizeText((ev.data && ev.data.title) || '', 32);
        if (!domain) continue;
        domainTotals[domain] = (domainTotals[domain] || 0) + dur;
      }
    }

    const hourlyMinutesMap = {};
    for (const hk of Object.keys(hourlySecs)) {
      const mins = clampHourMinutes(Math.round(Number(hourlySecs[hk] || 0) / 60));
      if (mins > 0) hourlyMinutesMap[hk] = mins;
    }

    const payload = {
      available: true,
      baseUrl: normalizedBase,
      dateKey,
      totalMinutes: Math.round(totalSeconds / 60),
      topApps: sortTopBuckets(appTotals, MAX_TOP_APPS),
      topDomains: sortTopBuckets(domainTotals, MAX_TOP_APPS),
      hourly: hourlyMapToArray(hourlyMinutesMap),
      bucketCount: bucketIds.length,
      windowBuckets: windowBuckets.length,
      webBuckets: webBuckets.length,
      updatedAt: formatTimeHHMM(nowDate),
      cached: false,
    };

    awCache = {
      baseUrl: normalizedBase,
      dateKey,
      fetchedAtMs: nowMs,
      payload,
    };
    return payload;
  } catch (err) {
    const reasonRaw =
      err && err.name === 'AbortError'
        ? 'Timed out after ' + timeoutMs + 'ms'
        : (err && err.message ? err.message : 'ActivityWatch unreachable');
    const payload = {
      available: false,
      reason: sanitizeText(reasonRaw, 120) || 'ActivityWatch unreachable',
      baseUrl: normalizedBase,
      dateKey,
      updatedAt: formatTimeHHMM(nowDate),
      cached: false,
    };
    awCache = {
      baseUrl: normalizedBase,
      dateKey,
      fetchedAtMs: nowMs,
      payload,
    };
    return payload;
  }
}

async function getScreenTimeSnapshot(localFocusSummary, options) {
  const opts = options && typeof options === 'object' ? options : {};
  const nowDate = opts.now instanceof Date ? opts.now : new Date(opts.now !== undefined ? opts.now : Date.now());
  const focus = localFocusSummary && typeof localFocusSummary === 'object' ? localFocusSummary : {};
  const todayFocusSeconds = Math.max(0, Number(focus.todayFocusSeconds || 0));
  const todayBreakdown = Array.isArray(focus.todayBreakdown) ? focus.todayBreakdown : [];

  const phone = getPhoneScreenTime(nowDate);
  const activityWatch = await fetchActivityWatchSummary(opts.activityWatchUrl, {
    now: nowDate,
    forceRefresh: opts.forceRefresh,
    timeoutMs: opts.timeoutMs,
    cacheTtlMs: opts.cacheTtlMs,
    fetchImpl: opts.fetchImpl,
  });

  const laptopHourlyArr = hourlyMapToArray(focus.hourlyMinutes || {});
  const hourlyGraph = buildDailyHourlyGraph(
    focus.hourlyMinutes || {},
    activityWatch && activityWatch.available ? activityWatch.hourly : [],
    phone ? phone.hourly : []
  );

  return {
    dateKey: getLocalDateKey(nowDate),
    updatedAt: formatTimeHHMM(nowDate),
    laptop: {
      todayFocusSeconds,
      todayFocusMinutes: Math.round(todayFocusSeconds / 60),
      todayBreakdown,
      hourly: activityWatch && activityWatch.available && Array.isArray(activityWatch.hourly) && activityWatch.hourly.length > 0
        ? activityWatch.hourly
        : laptopHourlyArr,
    },
    activityWatch,
    phone,
    hourlyGraph,
  };
}

module.exports = {
  DEFAULT_AW_BASE_URL,
  AW_TIMEOUT_MS,
  AW_CACHE_TTL_MS,
  setPhoneScreenTime,
  getPhoneScreenTime,
  getCompactPhoneScreenTime,
  clearPhoneScreenTime,
  fetchActivityWatchSummary,
  clearActivityWatchCache,
  getScreenTimeSnapshot,
  computePhoneStatus,
  sanitizeHourlyMinutes,
  buildDailyHourlyGraph,
  getLocalDateKey,
};
