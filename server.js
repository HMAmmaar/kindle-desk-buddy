'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');
const screentime = require('./lib/screentime');

const ENV_PATH = path.join(__dirname, '.env');
const INITIAL_ENV = Object.assign({}, process.env);
let envCache = { mtimeMs: -1, values: {} };

function parseEnvFile(envPath) {
  const values = {};
  if (!fs.existsSync(envPath)) return values;
  const raw = fs.readFileSync(envPath, 'utf8');
  const lines = raw.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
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

function normalizeCalendarUrl(rawUrl) {
  let s = String(rawUrl || '').trim();
  if (!s) return '';
  if (/^webcal:\/\//i.test(s)) {
    s = 'https://' + s.slice('webcal://'.length);
  }
  if (/^http:\/\/api\.luma\.com\//i.test(s)) {
    s = 'https://' + s.slice('http://'.length);
  }
  try {
    const u = new URL(s);
    if (/calendar\.google\.com$/i.test(u.hostname)) {
      const cid = u.searchParams.get('cid');
      if (cid) {
        let b64 = cid.replace(/-/g, '+').replace(/_/g, '/');
        while (b64.length % 4 !== 0) b64 += '=';
        const decoded = Buffer.from(b64, 'base64').toString('utf8').trim();
        if (decoded && decoded.indexOf('@') !== -1) {
          return 'https://calendar.google.com/calendar/ical/' + encodeURIComponent(decoded) + '/public/basic.ics';
        }
      }
      if (/\/embed$/i.test(u.pathname)) {
        const src = u.searchParams.get('src');
        if (src) {
          return 'https://calendar.google.com/calendar/ical/' + encodeURIComponent(src.trim()) + '/public/basic.ics';
        }
      }
    }
  } catch (e) {
    // Keep original URL if URL parsing fails
  }
  return s;
}

function parseCalendarUrls(raw) {
  if (!raw) return [];
  const parts = String(raw).split(/[,\s]+/);
  const seen = {};
  const out = [];
  for (const p of parts) {
    const norm = normalizeCalendarUrl(p);
    if (norm && !seen[norm]) {
      seen[norm] = true;
      out.push(norm);
    }
  }
  return out;
}

const CALENDAR_CACHE_TTL_MS = 2 * 60 * 1000;
let calendarCache = { key: '', dateKey: '', fetchedAt: 0, payload: null };
let calendarFeedCache = { key: '', fetchedAt: 0, allEvents: null, feedStats: { loaded: 0, failed: 0 } };

function getConfig() {
  try {
    const stat = fs.statSync(ENV_PATH);
    if (stat.mtimeMs !== envCache.mtimeMs) {
      envCache = { mtimeMs: stat.mtimeMs, values: parseEnvFile(ENV_PATH) };
    }
  } catch (e) {
    if (envCache.mtimeMs !== -1) {
      envCache = { mtimeMs: -1, values: {} };
    }
  }

  function getVal(key, fallback) {
    const fileVal = envCache.values[key];
    if (fileVal !== undefined && String(fileVal).trim() !== '') {
      return String(fileVal).trim();
    }
    const initVal = INITIAL_ENV[key];
    if (initVal !== undefined && String(initVal).trim() !== '') {
      return String(initVal).trim();
    }
    return fallback;
  }

  return {
    port: Number(getVal('PORT', '3000')) || 3000,
    googleCalendarIcsUrl: getVal('GOOGLE_CALENDAR_ICS_URL', ''),
    calendarUrls: parseCalendarUrls(getVal('GOOGLE_CALENDAR_ICS_URL', '')),
    weatherCity: getVal('WEATHER_CITY', 'London'),
    weatherLat: Number(getVal('WEATHER_LAT', '51.5072')),
    weatherLon: Number(getVal('WEATHER_LON', '-0.1276')),
    geminiApiKey: getVal('GEMINI_API_KEY', ''),
    geminiModel: getVal('GEMINI_MODEL', 'gemini-3.8-flash'),
    prayerSourceUrl: getVal('PRAYER_SOURCE_URL', ''),
    prayerCity: getVal('PRAYER_CITY', getVal('WEATHER_CITY', 'London')),
    prayerCountry: getVal('PRAYER_COUNTRY', 'UK'),
    prayerMethod: getVal('PRAYER_METHOD', '15'),
    prayerJumuah: getVal('PRAYER_JUMUAH', '')
      ? getVal('PRAYER_JUMUAH', '').split('|').map((s) => s.trim()).filter(Boolean).slice(0, 3)
      : ['1st: 12:30 (Sermon 11:40)', '2nd: 13:20 (Sermon 12:40)'],
    prayerReminderMinutes: Math.max(1, Number(getVal('PRAYER_REMINDER_MINUTES', '15')) || 15),
    museToken: getVal('MUSE_TOKEN', ''),
    laptopSyncToken: getVal('LAPTOP_SYNC_TOKEN', ''),
    stayfreeMcpUrl: getVal('STAYFREE_MCP_URL', ''),
    activityWatchUrl: getVal('ACTIVITYWATCH_URL', screentime.DEFAULT_AW_BASE_URL),
  };
}

const PORT = getConfig().port;
const HOST = process.env.HOST || '127.0.0.1';
const PUBLIC_DIR = path.join(__dirname, 'public');

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const PRAYER_CACHE_TTL_MS = 60 * 60 * 1000;
let prayerCache = { dateKey: '', sourceUrl: '', reminderMinutes: 15, fetchedAt: 0, payload: null };

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function unescapeIcsText(val) {
  return String(val || '')
    .replace(/\\n/gi, ' ')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

function parseIcsDate(rawVal) {
  if (!rawVal) return null;
  const val = rawVal.trim();
  const dateOnly = /^(\d{4})(\d{2})(\d{2})$/.exec(val);
  if (dateOnly) {
    const d = new Date(
      Number(dateOnly[1]),
      Number(dateOnly[2]) - 1,
      Number(dateOnly[3]),
      0,
      0,
      0
    );
    return { date: d, allDay: true };
  }
  const dt = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/.exec(val);
  if (!dt) return null;
  const year = Number(dt[1]);
  const month = Number(dt[2]) - 1;
  const day = Number(dt[3]);
  const hour = Number(dt[4]);
  const minute = Number(dt[5]);
  const second = Number(dt[6] || 0);
  const d = dt[7] === 'Z'
    ? new Date(Date.UTC(year, month, day, hour, minute, second))
    : new Date(year, month, day, hour, minute, second);
  return { date: d, allDay: false };
}

function pad2(n) {
  return n < 10 ? '0' + n : String(n);
}

function formatTimeHHMM(date) {
  return pad2(date.getHours()) + ':' + pad2(date.getMinutes());
}

function isSameLocalDay(a, b) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

const ICS_DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

function startOfLocalDay(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function diffLocalDays(a, b) {
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcA - utcB) / (24 * 60 * 60 * 1000));
}

function parseRrule(rruleStr) {
  const rule = {};
  if (!rruleStr) return rule;
  const parts = String(rruleStr).split(';');
  for (const part of parts) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const k = part.slice(0, eq).trim().toUpperCase();
    const v = part.slice(eq + 1).trim().toUpperCase();
    rule[k] = v;
  }
  return rule;
}

function isExcludedDay(ev, targetDay) {
  if (!ev.exdates || ev.exdates.length === 0) return false;
  for (const ex of ev.exdates) {
    if (isSameLocalDay(ex.date, targetDay)) return true;
  }
  return false;
}

function projectOccurrence(ev, targetDay) {
  const origStart = ev.start.date;
  const durationMs = ev.end && ev.end.date && ev.end.date.getTime() > origStart.getTime()
    ? ev.end.date.getTime() - origStart.getTime()
    : 60 * 60 * 1000;
  const startDate = ev.start.allDay
    ? new Date(targetDay.getFullYear(), targetDay.getMonth(), targetDay.getDate(), 0, 0, 0)
    : new Date(
        targetDay.getFullYear(),
        targetDay.getMonth(),
        targetDay.getDate(),
        origStart.getHours(),
        origStart.getMinutes(),
        origStart.getSeconds()
      );
  const endDate = new Date(startDate.getTime() + durationMs);
  return {
    summary: ev.summary,
    location: ev.location,
    start: { date: startDate, allDay: ev.start.allDay },
    end: { date: endDate, allDay: ev.start.allDay },
  };
}

function eventOccursOnLocalDay(ev, targetDay) {
  if (!ev || !ev.start || !ev.start.date) return null;
  if (isExcludedDay(ev, targetDay)) return null;

  const origStart = ev.start.date;
  if (!ev.rrule) {
    if (isSameLocalDay(origStart, targetDay)) return projectOccurrence(ev, targetDay);
    if (ev.start.allDay && ev.end && ev.end.allDay && ev.end.date) {
      if (diffLocalDays(targetDay, origStart) >= 0 && diffLocalDays(targetDay, ev.end.date) < 0) {
        return projectOccurrence(ev, targetDay);
      }
    }
    return null;
  }

  const dayDiff = diffLocalDays(targetDay, origStart);
  if (dayDiff < 0) return null;

  const rule = parseRrule(ev.rrule);
  const freq = rule.FREQ;
  const interval = Math.max(1, Number(rule.INTERVAL) || 1);

  if (rule.UNTIL) {
    const untilParsed = parseIcsDate(rule.UNTIL);
    if (untilParsed && untilParsed.date) {
      if (diffLocalDays(targetDay, untilParsed.date) > 0) return null;
    }
  }

  const maxCount = rule.COUNT ? Math.max(0, Number(rule.COUNT) || 0) : 0;

  if (freq === 'DAILY') {
    if (dayDiff % interval !== 0) return null;
    const occIndex = Math.floor(dayDiff / interval);
    if (maxCount > 0 && occIndex >= maxCount) return null;
    return projectOccurrence(ev, targetDay);
  }

  if (freq === 'WEEKLY') {
    const byDays = rule.BYDAY
      ? rule.BYDAY.split(',').map((d) => d.trim().slice(-2))
      : [ICS_DAY_CODES[origStart.getDay()]];
    const targetCode = ICS_DAY_CODES[targetDay.getDay()];
    if (byDays.indexOf(targetCode) === -1) return null;

    // Align weeks by Monday/Sunday week offset from original start
    const origWeekStart = startOfLocalDay(origStart);
    origWeekStart.setDate(origWeekStart.getDate() - origStart.getDay());
    const targetWeekStart = startOfLocalDay(targetDay);
    targetWeekStart.setDate(targetWeekStart.getDate() - targetDay.getDay());
    const weeksDiff = Math.round(diffLocalDays(targetWeekStart, origWeekStart) / 7);
    if (weeksDiff < 0 || weeksDiff % interval !== 0) return null;

    if (maxCount > 0) {
      // Exact count check across matching week buckets
      let countSoFar = 0;
      const origDow = origStart.getDay();
      const targetDow = targetDay.getDay();
      const dayIndexes = byDays
        .map((c) => ICS_DAY_CODES.indexOf(c))
        .filter((idx) => idx >= 0);
      if (weeksDiff === 0) {
        countSoFar = dayIndexes.filter((idx) => idx >= origDow && idx <= targetDow).length;
      } else {
        const firstWeekCount = dayIndexes.filter((idx) => idx >= origDow).length;
        const fullWeeksBetween = Math.max(0, Math.floor(weeksDiff / interval) - 1);
        const targetWeekCount = dayIndexes.filter((idx) => idx <= targetDow).length;
        countSoFar = firstWeekCount + fullWeeksBetween * dayIndexes.length + targetWeekCount;
      }
      if (countSoFar > maxCount) return null;
    }

    return projectOccurrence(ev, targetDay);
  }

  if (freq === 'YEARLY') {
    if (targetDay.getMonth() !== origStart.getMonth() || targetDay.getDate() !== origStart.getDate()) return null;
    const yearsDiff = targetDay.getFullYear() - origStart.getFullYear();
    if (yearsDiff < 0 || yearsDiff % interval !== 0) return null;
    if (maxCount > 0 && Math.floor(yearsDiff / interval) >= maxCount) return null;
    return projectOccurrence(ev, targetDay);
  }

  if (freq === 'MONTHLY') {
    if (targetDay.getDate() !== origStart.getDate()) return null;
    const monthsDiff = (targetDay.getFullYear() - origStart.getFullYear()) * 12 + (targetDay.getMonth() - origStart.getMonth());
    if (monthsDiff < 0 || monthsDiff % interval !== 0) return null;
    if (maxCount > 0 && Math.floor(monthsDiff / interval) >= maxCount) return null;
    return projectOccurrence(ev, targetDay);
  }

  return isSameLocalDay(origStart, targetDay) ? projectOccurrence(ev, targetDay) : null;
}

function parseIcsEvents(icsText) {
  // Unfold RFC 5545 folded lines (CRLF/LF followed by space or tab)
  const unfolded = icsText.replace(/\r?\n[ \t]/g, '');
  const lines = unfolded.split(/\r?\n/);
  const events = [];
  let current = null;

  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') {
      current = { exdates: [] };
      continue;
    }
    if (line === 'END:VEVENT') {
      if (current && current.start) {
        events.push(current);
      }
      current = null;
      continue;
    }
    if (!current) continue;

    const colonIdx = line.indexOf(':');
    if (colonIdx === -1) continue;
    const keyPart = line.slice(0, colonIdx);
    const valPart = line.slice(colonIdx + 1);
    const propName = keyPart.split(';')[0].toUpperCase();

    if (propName === 'SUMMARY') {
      current.summary = unescapeIcsText(valPart);
    } else if (propName === 'LOCATION') {
      current.location = unescapeIcsText(valPart);
    } else if (propName === 'DTSTART') {
      current.start = parseIcsDate(valPart);
    } else if (propName === 'DTEND') {
      current.end = parseIcsDate(valPart);
    } else if (propName === 'RRULE') {
      current.rrule = valPart.trim();
    } else if (propName === 'EXDATE') {
      const vals = valPart.split(',');
      for (const v of vals) {
        const parsed = parseIcsDate(v.trim());
        if (parsed) current.exdates.push(parsed);
      }
    }
  }
  return events;
}

function computeFreeGapMins(events, dayStartMins, dayEndMins) {
  const intervals = [];
  for (const ev of events) {
    if (ev.allDay) continue;
    const s = Math.max(dayStartMins, ev.startMins);
    const e = Math.min(dayEndMins, ev.endMins);
    if (e > s) intervals.push([s, e]);
  }
  intervals.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const iv of intervals) {
    if (merged.length === 0 || iv[0] > merged[merged.length - 1][1]) {
      merged.push([iv[0], iv[1]]);
    } else if (iv[1] > merged[merged.length - 1][1]) {
      merged[merged.length - 1][1] = iv[1];
    }
  }
  let free = 0;
  let cursor = dayStartMins;
  for (const iv of merged) {
    if (iv[0] - cursor >= 30) free += iv[0] - cursor;
    cursor = iv[1];
  }
  if (dayEndMins - cursor >= 30) free += dayEndMins - cursor;
  return free;
}

function formatMinsHHMM(mins) {
  const clamped = Math.max(0, Math.min(24 * 60 - 1, Math.round(mins)));
  return pad2(Math.floor(clamped / 60)) + ':' + pad2(clamped % 60);
}

function parseDateKeyLocal(dateKey) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || '').trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const dt = new Date(y, mo, d, 0, 0, 0, 0);
  if (
    dt.getFullYear() !== y ||
    dt.getMonth() !== mo ||
    dt.getDate() !== d
  ) {
    return null;
  }
  return dt;
}

function formatDateLabel(d) {
  return SHORT_DAYS[d.getDay()] + ', ' + SHORT_MONTHS[d.getMonth()] + ' ' + d.getDate();
}

function resolveCalendarDate(rawDate, nowDate) {
  const today = startOfLocalDay(nowDate instanceof Date ? nowDate : new Date());
  const todayKey = getLocalDateKey(today);
  const parsed = parseDateKeyLocal(rawDate);
  if (!parsed) {
    return { date: today, dateKey: todayKey, dateLabel: formatDateLabel(today), isToday: true };
  }
  const diff = diffLocalDays(parsed, today);
  let target = parsed;
  if (diff < -30) {
    target = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 30);
  } else if (diff > 30) {
    target = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 30);
  }
  const dateKey = getLocalDateKey(target);
  return {
    date: target,
    dateKey,
    dateLabel: formatDateLabel(target),
    isToday: dateKey === todayKey,
  };
}

function resolveScreenTimeDate(rawDate, nowDate) {
  const today = startOfLocalDay(nowDate instanceof Date ? nowDate : new Date());
  const todayKey = getLocalDateKey(today);
  const parsed = parseDateKeyLocal(rawDate);
  if (!parsed) {
    return { date: today, dateKey: todayKey, dateLabel: formatDateLabel(today), isToday: true };
  }
  const diff = diffLocalDays(parsed, today);
  let target = parsed;
  if (diff > 0) {
    target = today;
  } else if (diff < -92) {
    target = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 92);
  }
  const dateKey = getLocalDateKey(target);
  return {
    date: target,
    dateKey,
    dateLabel: formatDateLabel(target),
    isToday: dateKey === todayKey,
  };
}

function getDemoCalendar(note, dateInfo) {
  const now = new Date();
  const resolved = dateInfo || resolveCalendarDate('', now);
  const sample = [
    { startTime: '09:00', endTime: '10:30', title: 'Intro Electronics Lecture', location: 'Room 204', allDay: false },
    { startTime: '12:00', endTime: '12:45', title: 'Lunch & Break', location: 'Student Union', allDay: false },
    { startTime: '13:30', endTime: '15:30', title: 'Control 1 Lab', location: 'Robotics Lab B', allDay: false },
    { startTime: '16:30', endTime: '17:15', title: 'Data Structures Workshop', location: 'CS Block 108', allDay: false },
    { startTime: '18:30', endTime: '19:30', title: 'Creation Crate Build', location: 'Study Desk', allDay: false },
  ];
  const nowMins = now.getHours() * 60 + now.getMinutes();
  let nextAssigned = false;
  const events = sample.map((ev) => {
    const sp = ev.startTime.split(':');
    const ep = ev.endTime.split(':');
    const startMins = Number(sp[0]) * 60 + Number(sp[1]);
    const endMins = Number(ep[0]) * 60 + Number(ep[1]);
    const isActive = resolved.isToday && nowMins >= startMins && nowMins < endMins;
    const isNext = resolved.isToday && !isActive && !nextAssigned && startMins > nowMins;
    if (isNext) nextAssigned = true;
    return {
      time: ev.startTime,
      endTime: ev.endTime,
      startMins,
      endMins,
      durationMins: Math.max(15, endMins - startMins),
      title: ev.title,
      location: ev.location,
      allDay: ev.allDay,
      isActive,
      isNext,
    };
  });
  if (resolved.isToday && !nextAssigned && !events.some((e) => e.isActive) && events.length > 0) {
    events[0].isNext = true;
  }
  return {
    demo: true,
    note: note || 'Showing sample Term 2 events. Add GOOGLE_CALENDAR_ICS_URL to .env for live sync.',
    updatedAt: formatTimeHHMM(now),
    dateKey: resolved.dateKey,
    dateLabel: resolved.dateLabel,
    isToday: resolved.isToday,
    events,
    today: events,
    freeGapMins: computeFreeGapMins(events, 8 * 60, 20 * 60),
    tomorrowCount: 2,
    nextUpcoming: null,
    feedStats: { loaded: 0, failed: 0 },
  };
}

async function handleCalendar(res, urlObj) {
  const cfg = getConfig();
  const urls = cfg.calendarUrls || [];
  const now = new Date();
  const rawDate = urlObj ? urlObj.searchParams.get('date') : '';
  const dateInfo = resolveCalendarDate(rawDate, now);

  if (urls.length === 0) {
    return sendJson(res, 200, getDemoCalendar(undefined, dateInfo));
  }

  const cacheKey = urls.join('|');
  const forceRefresh = Boolean(urlObj && urlObj.searchParams.get('refresh') === '1');
  let allEvents = null;
  let feedStats = null;

  if (
    !forceRefresh &&
    calendarFeedCache.allEvents &&
    calendarFeedCache.key === cacheKey &&
    Date.now() - calendarFeedCache.fetchedAt < CALENDAR_CACHE_TTL_MS
  ) {
    allEvents = calendarFeedCache.allEvents;
    feedStats = calendarFeedCache.feedStats;
  } else {
    const results = await Promise.allSettled(
      urls.map(async (feedUrl) => {
        const resp = await fetch(feedUrl, {
          signal: AbortSignal.timeout(10000),
          headers: { 'User-Agent': 'KindleDeskBuddy/0.1' },
        });
        if (!resp.ok) {
          const err = new Error('HTTP ' + resp.status);
          err.statusCode = resp.status;
          throw err;
        }
        const text = await resp.text();
        return parseIcsEvents(text);
      })
    );

    const parsedEvents = [];
    let okCount = 0;
    for (let i = 0; i < results.length; i++) {
      const r = results[i];
      if (r.status === 'fulfilled') {
        okCount += 1;
        for (const ev of r.value) {
          parsedEvents.push(ev);
        }
      }
    }

    if (okCount === 0) {
      return sendJson(
        res,
        200,
        getDemoCalendar('Could not fetch calendar feeds. Showing demo events.', dateInfo)
      );
    }

    allEvents = parsedEvents;
    feedStats = { loaded: okCount, failed: urls.length - okCount };
    calendarFeedCache = {
      key: cacheKey,
      fetchedAt: Date.now(),
      allEvents,
      feedStats,
    };
  }

  const targetDay = dateInfo.date;
  const nowMins = now.getHours() * 60 + now.getMinutes();
  const nextDay = new Date(targetDay.getFullYear(), targetDay.getMonth(), targetDay.getDate() + 1);

  const dayEvents = [];
  let tomorrowCount = 0;

  for (const ev of allEvents) {
    const occ = eventOccursOnLocalDay(ev, targetDay);
    if (occ) {
      dayEvents.push(occ);
    }
    if (eventOccursOnLocalDay(ev, nextDay)) {
      tomorrowCount += 1;
    }
  }

  dayEvents.sort((a, b) => a.start.date.getTime() - b.start.date.getTime());

  // Deduplicate identical occurrences across overlapping feeds (full day 00:00–23:59)
  const deduped = [];
  const seenKeys = {};
  for (const ev of dayEvents) {
    const startDate = ev.start.date;
    const startMins = ev.start.allDay ? 0 : startDate.getHours() * 60 + startDate.getMinutes();
    let endMins = startMins + 60;
    if (!ev.start.allDay && ev.end && ev.end.date) {
      const rawEnd = ev.end.date.getHours() * 60 + ev.end.date.getMinutes();
      const sameDay = isSameLocalDay(ev.end.date, targetDay);
      if (!sameDay && ev.end.date.getTime() > startDate.getTime()) {
        endMins = 24 * 60;
      } else if (rawEnd > startMins) {
        endMins = rawEnd;
      }
    }
    if (endMins > 24 * 60) endMins = 24 * 60;
    const key = startMins + '|' + endMins + '|' + String(ev.summary || '').trim().toLowerCase();
    if (seenKeys[key]) continue;
    seenKeys[key] = true;
    deduped.push({ ev, startDate, startMins, endMins });
  }

  const selected = deduped.slice(0, 48);
  let nextMarked = false;
  const formatted = selected.map((item) => {
    const ev = item.ev;
    const durationMins = ev.start.allDay ? 0 : Math.max(15, item.endMins - item.startMins);
    const isActive = dateInfo.isToday && !ev.start.allDay && nowMins >= item.startMins && nowMins < item.endMins;
    const isNext = dateInfo.isToday && !ev.start.allDay && !isActive && !nextMarked && item.startMins > nowMins;
    if (isNext) nextMarked = true;
    return {
      time: ev.start.allDay ? 'ALL DAY' : formatTimeHHMM(item.startDate),
      endTime: ev.start.allDay ? '' : formatMinsHHMM(item.endMins),
      startMins: item.startMins,
      endMins: item.endMins,
      durationMins,
      title: ev.summary || 'Untitled Event',
      location: ev.location || '',
      allDay: ev.start.allDay,
      isActive,
      isNext,
    };
  });

  if (dateInfo.isToday && !nextMarked && !formatted.some((e) => e.isActive) && formatted.length > 0) {
    formatted[0].isNext = true;
  }

  // If selected day is quiet, scan days +1..+14 for the earliest upcoming event
  let nextUpcoming = null;
  if (formatted.length === 0) {
    for (let offset = 1; offset <= 14; offset++) {
      const scanDay = new Date(targetDay.getFullYear(), targetDay.getMonth(), targetDay.getDate() + offset);
      const dayMatches = [];
      for (const ev of allEvents) {
        const occ = eventOccursOnLocalDay(ev, scanDay);
        if (occ) dayMatches.push(occ);
      }
      if (dayMatches.length > 0) {
        dayMatches.sort((a, b) => a.start.date.getTime() - b.start.date.getTime());
        const first = dayMatches[0];
        const ds = SHORT_DAYS[scanDay.getDay()];
        nextUpcoming = {
          dateLabel: ds + ' ' + scanDay.getDate() + ' ' + SHORT_MONTHS[scanDay.getMonth()],
          time: first.start.allDay ? 'ALL DAY' : formatTimeHHMM(first.start.date),
          title: first.summary || 'Untitled Event',
        };
        break;
      }
    }
  }

  const payload = {
    demo: false,
    updatedAt: formatTimeHHMM(now),
    dateKey: dateInfo.dateKey,
    dateLabel: dateInfo.dateLabel,
    isToday: dateInfo.isToday,
    events: formatted,
    today: formatted,
    freeGapMins: computeFreeGapMins(formatted, 8 * 60, 20 * 60),
    tomorrowCount,
    nextUpcoming,
    feedStats: {
      loaded: feedStats.loaded,
      failed: feedStats.failed,
    },
  };

  if (dateInfo.isToday) {
    calendarCache = { key: cacheKey, dateKey: dateInfo.dateKey, fetchedAt: Date.now(), payload };
  }
  return sendJson(res, 200, payload);
}

function mapWmoCode(code) {
  const c = Number(code);
  if (c === 0) return { label: 'Clear Sky', icon: 'sun' };
  if (c === 1 || c === 2) return { label: 'Partly Cloudy', icon: 'partly' };
  if (c === 3) return { label: 'Overcast', icon: 'cloud' };
  if (c === 45 || c === 48) return { label: 'Foggy', icon: 'fog' };
  if ((c >= 51 && c <= 67) || (c >= 80 && c <= 82)) return { label: 'Light Rain', icon: 'rain' };
  if ((c >= 71 && c <= 77) || c === 85 || c === 86) return { label: 'Snow', icon: 'snow' };
  if (c >= 95 && c <= 99) return { label: 'Thunderstorm', icon: 'storm' };
  return { label: 'Cloudy', icon: 'cloud' };
}

function getDemoWeather(note) {
  const cfg = getConfig();
  const now = new Date();
  return {
    demo: true,
    note: note || 'Offline preview weather.',
    city: cfg.weatherCity,
    temp: 9,
    feelsLike: 6,
    code: 3,
    icon: 'cloud',
    label: 'Overcast',
    high: 11,
    low: 5,
    rainChance: 20,
    wind: 14,
    humidity: 78,
    sunset: '16:04',
    updatedAt: formatTimeHHMM(now),
    hourly: [
      { time: '15:00', temp: 9, icon: 'cloud', label: 'Overcast', rain: 15 },
      { time: '16:00', temp: 8, icon: 'partly', label: 'Partly Cloudy', rain: 10 },
      { time: '17:00', temp: 7, icon: 'cloud', label: 'Overcast', rain: 20 },
      { time: '18:00', temp: 7, icon: 'cloud', label: 'Overcast', rain: 15 },
      { time: '19:00', temp: 6, icon: 'cloud', label: 'Overcast', rain: 10 },
      { time: '20:00', temp: 6, icon: 'cloud', label: 'Overcast', rain: 10 },
    ],
  };
}

function normalizeTimeToken(tok) {
  const t = String(tok || '').trim();
  if (t === '--') return '--';
  const m = /^(\d{1,2}):(\d{2})$/.exec(t);
  if (!m) return '--';
  return pad2(Number(m[1])) + ':' + m[2];
}

function getLocalDateKey(d) {
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

function decodeHtmlEntities(text) {
  return String(text || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"');
}

function parseSwicPrayerHtml(html, targetDate) {
  if (!html || !targetDate) return null;
  const cleaned = decodeHtmlEntities(
    String(html)
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();

  const month = SHORT_MONTHS[targetDate.getMonth()];
  const day = targetDate.getDate();
  const year = targetDate.getFullYear();
  const datePattern = new RegExp(month + '\\s+' + day + ',\\s*' + year, 'i');
  const dateMatch = datePattern.exec(cleaned);
  if (!dateMatch) return null;

  const afterDate = cleaned.slice(dateMatch.index + dateMatch[0].length, dateMatch.index + dateMatch[0].length + 400);
  const hijriMatch = /(\d{1,2}\s+[A-Za-z' -]+?\s+14\d{2})/.exec(afterDate);
  const hijri = hijriMatch ? hijriMatch[1].trim() : '';

  const tokenSlice = hijriMatch
    ? afterDate.slice(hijriMatch.index + hijriMatch[0].length)
    : afterDate;

  const timeTokens = tokenSlice.match(/\d{1,2}:\d{2}|--/g) || [];
  if (timeTokens.length < 12) return null;

  const t = timeTokens.slice(0, 12).map(normalizeTimeToken);
  const prayers = [
    { name: 'Fajr', athan: t[0], iqamah: t[1], obligatory: true },
    { name: 'Shuruq', athan: t[2], iqamah: t[3], obligatory: false },
    { name: 'Dhuhr', athan: t[4], iqamah: t[5], obligatory: true },
    { name: 'Asr', athan: t[6], iqamah: t[7], obligatory: true },
    { name: 'Maghrib', athan: t[8], iqamah: t[9], obligatory: true },
    { name: 'Isha', athan: t[10], iqamah: t[11], obligatory: true },
  ];

  const jumuah = [];
  const j1 = /Jumuah\s+1st\s+Jama'ah\s+([\s\S]+?)(?=Jumuah\s+2nd|$)/i.exec(cleaned);
  const j2 = /Jumuah\s+2nd\s+Jama'ah\s+(.{1,90})/i.exec(cleaned);
  if (j1 && j1[1]) {
    jumuah.push('1st: ' + j1[1].trim().replace(/\s+/g, ' '));
  }
  if (j2 && j2[1]) {
    const j2Clean = j2[1].trim().split(/Copyright|South Woodford|Home\s+Prayer/i)[0].trim();
    if (j2Clean) {
      jumuah.push('2nd: ' + j2Clean.replace(/\s+/g, ' '));
    }
  }
  if (jumuah.length === 0) {
    jumuah.push('1st: 12:30 (Sermon 11:40)');
    jumuah.push('2nd: 13:20 (Sermon 12:40)');
  }

  return {
    hijri,
    dateLabel: month + ' ' + day + ', ' + year,
    prayers,
    jumuah,
  };
}

function getDemoPrayerTimes(note) {
  const cfg = getConfig();
  const now = new Date();
  return {
    demo: true,
    source: 'CACHED',
    note: note || 'Showing verified fallback prayer timings.',
    title: 'Prayer Timings',
    hijri: '22 Rajab 1448',
    dateLabel: SHORT_MONTHS[now.getMonth()] + ' ' + now.getDate() + ', ' + now.getFullYear(),
    dateKey: getLocalDateKey(now),
    reminderMinutes: cfg.prayerReminderMinutes,
    prayers: [
      { name: 'Fajr', athan: '06:26', iqamah: '06:35', obligatory: true },
      { name: 'Shuruq', athan: '08:03', iqamah: '--', obligatory: false },
      { name: 'Dhuhr', athan: '12:09', iqamah: '13:00', obligatory: true },
      { name: 'Asr', athan: '13:46', iqamah: '14:15', obligatory: true },
      { name: 'Maghrib', athan: '16:04', iqamah: '16:09', obligatory: true },
      { name: 'Isha', athan: '17:42', iqamah: '19:30', obligatory: true },
    ],
    jumuah: [
      '1st: 11:40 - English Sermon | 12:30 - Jumuah Prayer',
      '2nd: 12:40 - English Sermon | 13:20 - Jumuah Prayer',
    ],
    updatedAt: formatTimeHHMM(now),
  };
}

async function handlePrayerTimes(res) {
  const cfg = getConfig();
  const now = new Date();
  const dateKey = getLocalDateKey(now);
  const cacheSig = (cfg.prayerSourceUrl || '') + '|' + cfg.prayerCity + '|' + cfg.prayerCountry + '|' + cfg.prayerMethod;

  if (
    prayerCache.payload &&
    prayerCache.dateKey === dateKey &&
    prayerCache.cacheSig === cacheSig &&
    prayerCache.reminderMinutes === cfg.prayerReminderMinutes &&
    Date.now() - prayerCache.fetchedAt < PRAYER_CACHE_TTL_MS
  ) {
    return sendJson(res, 200, prayerCache.payload);
  }

  // 1. Optional primary masjid HTML timetable (only when PRAYER_SOURCE_URL is configured)
  let primaryErrMsg = '';
  if (cfg.prayerSourceUrl) {
    try {
      const response = await fetch(cfg.prayerSourceUrl, {
        signal: AbortSignal.timeout(8000),
        headers: { 'User-Agent': 'KindleDeskBuddy/1.0' },
      });
      if (!response.ok) {
        throw new Error('Primary prayer feed returned HTTP ' + response.status);
      }
      const html = await response.text();
      const parsed = parseSwicPrayerHtml(html, now);
      if (parsed) {
        const payload = {
          demo: false,
          source: 'LIVE',
          title: 'Prayer Timings',
          hijri: parsed.hijri,
          dateLabel: parsed.dateLabel,
          dateKey,
          reminderMinutes: cfg.prayerReminderMinutes,
          prayers: parsed.prayers,
          jumuah: parsed.jumuah,
          updatedAt: formatTimeHHMM(now),
        };
        prayerCache = {
          dateKey,
          cacheSig,
          reminderMinutes: cfg.prayerReminderMinutes,
          fetchedAt: Date.now(),
          payload,
        };
        return sendJson(res, 200, payload);
      }
      throw new Error('Today not found in live timetable HTML');
    } catch (err) {
      primaryErrMsg = err && err.message ? err.message : 'Primary feed unavailable';
    }
  }

  // 2. Worldwide Aladhan API (default when PRAYER_SOURCE_URL is blank, or fallback)
  try {
    const aladhanUrl =
      'https://api.aladhan.com/v1/timingsByCity?city=' +
      encodeURIComponent(cfg.prayerCity || 'London') +
      '&country=' +
      encodeURIComponent(cfg.prayerCountry || 'UK') +
      '&method=' +
      encodeURIComponent(cfg.prayerMethod || '15');
    const resp = await fetch(aladhanUrl, { signal: AbortSignal.timeout(8000) });
    if (!resp.ok) {
      throw new Error('Aladhan returned HTTP ' + resp.status);
    }
    const data = await resp.json();
    const timings = data && data.data && data.data.timings ? data.data.timings : null;
    const hijriObj = data && data.data && data.data.date && data.data.date.hijri ? data.data.date.hijri : null;
    if (!timings) {
      throw new Error('Missing timings in Aladhan response');
    }
    const hijriStr = hijriObj
      ? hijriObj.day + ' ' + (hijriObj.month && hijriObj.month.en ? hijriObj.month.en : '') + ' ' + hijriObj.year
      : '';
    const payload = {
      demo: false,
      source: 'ALADHAN',
      note: cfg.prayerSourceUrl ? ('Primary feed unavailable. Showing ' + cfg.prayerCity + ' timings.') : '',
      title: 'Prayer Timings',
      hijri: hijriStr.trim(),
      dateLabel: SHORT_MONTHS[now.getMonth()] + ' ' + now.getDate() + ', ' + now.getFullYear(),
      dateKey,
      reminderMinutes: cfg.prayerReminderMinutes,
      prayers: [
        { name: 'Fajr', athan: normalizeTimeToken(timings.Fajr), iqamah: '--', obligatory: true },
        { name: 'Shuruq', athan: normalizeTimeToken(timings.Sunrise), iqamah: '--', obligatory: false },
        { name: 'Dhuhr', athan: normalizeTimeToken(timings.Dhuhr), iqamah: '--', obligatory: true },
        { name: 'Asr', athan: normalizeTimeToken(timings.Asr), iqamah: '--', obligatory: true },
        { name: 'Maghrib', athan: normalizeTimeToken(timings.Maghrib), iqamah: '--', obligatory: true },
        { name: 'Isha', athan: normalizeTimeToken(timings.Isha), iqamah: '--', obligatory: true },
      ],
      jumuah: cfg.prayerJumuah,
      updatedAt: formatTimeHHMM(now),
    };
    prayerCache = {
      dateKey,
      cacheSig,
      reminderMinutes: cfg.prayerReminderMinutes,
      fetchedAt: Date.now(),
      payload,
    };
    return sendJson(res, 200, payload);
  } catch (aladhanErr) {
    return sendJson(
      res,
      200,
      getDemoPrayerTimes('Offline fallback (' + (primaryErrMsg || aladhanErr.message) + ').')
    );
  }
}

async function handleWeather(res) {
  const cfg = getConfig();
  const url =
    'https://api.open-meteo.com/v1/forecast' +
    '?latitude=' + encodeURIComponent(cfg.weatherLat) +
    '&longitude=' + encodeURIComponent(cfg.weatherLon) +
    '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day' +
    '&hourly=temperature_2m,weather_code,precipitation_probability,is_day' +
    '&daily=temperature_2m_max,temperature_2m_min,sunset' +
    '&timezone=auto&forecast_days=2';

  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!response.ok) {
      throw new Error('Open-Meteo returned HTTP ' + response.status);
    }
    const data = await response.json();
    const current = data.current || {};
    const hourly = data.hourly || {};
    const daily = data.daily || {};

    const wmo = mapWmoCode(current.weather_code);
    const times = hourly.time || [];
    const temps = hourly.temperature_2m || [];
    const codes = hourly.weather_code || [];
    const rains = hourly.precipitation_probability || [];
    const isDays = hourly.is_day || [];

    // Pick 6 consecutive 1-hour slots starting at current.time
    let startIdx = 0;
    if (current.time) {
      const curPrefix = current.time.slice(0, 13);
      const found = times.findIndex((t) => t.slice(0, 13) >= curPrefix);
      if (found !== -1) startIdx = found;
    }

    const slots = [];
    for (let i = 0; i < 6; i++) {
      const idx = startIdx + i;
      if (idx >= times.length) break;
      const slotWmo = mapWmoCode(codes[idx]);
      const slotIsDay = isDays[idx] !== undefined ? Boolean(isDays[idx]) : true;
      slots.push({
        time: String(times[idx]).slice(11, 16),
        temp: Math.round(Number(temps[idx] || 0)),
        icon: slotWmo.icon === 'sun' && !slotIsDay ? 'moon' : slotWmo.icon,
        label: slotWmo.label,
        rain: Math.round(Number(rains[idx] || 0)),
        isDay: slotIsDay,
      });
    }

    let sunsetStr = '--:--';
    if (daily.sunset && daily.sunset[0]) {
      sunsetStr = String(daily.sunset[0]).slice(11, 16);
    }

    const rainChance = slots.length > 0
      ? slots.reduce((max, s) => (s.rain > max ? s.rain : max), 0)
      : 0;

    const rawTemp = Number(current.temperature_2m || 0);
    const rawFeels = current.apparent_temperature !== undefined ? Number(current.apparent_temperature) : rawTemp;
    const curIsDay = current.is_day !== undefined ? Boolean(current.is_day) : true;

    return sendJson(res, 200, {
      demo: false,
      city: cfg.weatherCity,
      temp: Math.round(rawTemp),
      feelsLike: Math.round(rawFeels),
      code: Number(current.weather_code || 0),
      icon: wmo.icon === 'sun' && !curIsDay ? 'moon' : wmo.icon,
      isDay: curIsDay,
      label: wmo.label,
      high: daily.temperature_2m_max ? Math.round(Number(daily.temperature_2m_max[0])) : 0,
      low: daily.temperature_2m_min ? Math.round(Number(daily.temperature_2m_min[0])) : 0,
      rainChance,
      wind: Math.round(Number(current.wind_speed_10m || 0)),
      humidity: Math.round(Number(current.relative_humidity_2m || 0)),
      sunset: sunsetStr,
      updatedAt: formatTimeHHMM(new Date()),
      hourly: slots,
    });
  } catch (err) {
    return sendJson(
      res,
      200,
      getDemoWeather('Offline fallback (' + err.message + ').')
    );
  }
}

// --- Live Windows Laptop Activity Mirroring & Muse Mode Control (12 Modes) ---
const VALID_DESK_MODES = [
  'coding',
  'cad',
  'studying',
  'writing',
  'design',
  'comms',
  'media',
  'hardware',
  'prayer',
  'focus',
  'away',
  'standby',
];

const DESK_MODE_LABELS = {
  coding: 'Coding',
  cad: 'CAD Modeling',
  studying: 'Studying',
  writing: 'Writing',
  design: 'Design',
  comms: 'Messaging',
  media: 'Watching',
  hardware: 'Hardware Bench',
  prayer: 'Prayer Break',
  focus: 'Deep Focus',
  away: 'Away',
  standby: 'Standby',
};

const ACTIVITY_NUDGES = {
  coding: 'Deep work mode: keep changes small and testable. Rest your eyes for 20s after the next run.',
  cad: 'Precision geometry mode active. Double-check wall thickness and 0.2mm clearances before exporting STL.',
  studying: 'Active recall beats rereading — sketch the concept from memory in two lines before moving on.',
  writing: 'Draft first, polish later. Lock the argument structure before tweaking phrasing.',
  design: 'Keep hierarchy crisp and contrast high. Every border and label should earn its ink.',
  comms: 'Batch replies in Outlook and WhatsApp, then close them and return to deep work.',
  media: 'Passive playback detected. Jot down one key takeaway before jumping back into focused work.',
  hardware: 'Hardware bench active — verify polarity, rails, and continuity before powering up.',
  prayer: 'Step away calmly for prayer. Notifications can wait until you return.',
  focus: 'Protected focus block active. Silence distractions and finish one concrete milestone.',
  away: 'Away from desk. Important Outlook and WhatsApp updates will queue in MUSE NOTIFS.',
  standby: 'Calm standby — pick a single task to begin your next focus streak.',
};

const WORK_MODES = {
  coding: true,
  cad: true,
  hardware: true,
  studying: true,
  writing: true,
  design: true,
  focus: true,
};

let activityState = {
  mode: 'standby',
  label: 'Standby',
  app: 'No active laptop window',
  rawProcess: '',
  sinceMs: Date.now(),
  lastWorkMode: '',
  lastWorkAtMs: 0,
  live: false,
};

let dailyFocusStats = {
  dateKey: getLocalDateKey(new Date()),
  totals: {},
  hourly: {},
};

let pendingSwitch = {
  mode: '',
  count: 0,
};

function cleanWindowTitle(procName, windowTitle) {
  const proc = String(procName || '').trim();
  let t = String(windowTitle || '')
    .replace(/[\u200B-\u200F\uFEFF]/g, '')
    .replace(/\s+and\s+\d+\s+more\s+pages?/gi, '')
    .replace(/\s+-\s+(?:Personal|School|Work|Profile\s+\d+)\s+-\s+Microsoft\s+Edge(?:\s+(?:Beta|Dev|Canary))?$/i, '')
    .replace(/\s+-\s+Microsoft\s+Edge(?:\s+(?:Beta|Dev|Canary))?$/i, '')
    .replace(/\s+-\s+Google\s+Chrome$/i, '')
    .replace(/\s+[\u2014-]\s+Mozilla\s+Firefox$/i, '')
    .replace(/\s+-\s+Brave$/i, '')
    .replace(/\s+-\s+Visual\s+Studio\s+Code$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!t) {
    return proc || 'Desktop';
  }
  if (t.length > 56) {
    t = t.slice(0, 55).trim() + '\u2026';
  }
  return t;
}

function classifyActivity(procName, windowTitle, prevState) {
  const proc = String(procName || '').trim();
  const rawTitle = String(windowTitle || '').trim();
  const lowProc = proc.toLowerCase();
  const appLabel = cleanWindowTitle(proc, rawTitle);
  const nowMs = Date.now();

  const prevMode = prevState && prevState.mode ? prevState.mode : 'standby';
  const prevApp = prevState && prevState.app ? prevState.app : 'Desktop';
  const prevWorkAtMs = prevState && prevState.lastWorkAtMs ? Number(prevState.lastWorkAtMs) : 0;
  const prevWorkMode =
    prevState && prevState.lastWorkMode && (nowMs - prevWorkAtMs < 5 * 60 * 1000)
      ? prevState.lastWorkMode
      : '';
  const recentWorkWithin2m =
    prevState && prevState.lastWorkMode && (nowMs - prevWorkAtMs < 2 * 60 * 1000)
      ? prevState.lastWorkMode
      : '';

  if (!proc && !rawTitle) {
    return { mode: 'standby', label: 'Standby', app: 'No active laptop window' };
  }
  if (/^(lockapp|logonui|idle)$/i.test(lowProc)) {
    return { mode: 'standby', label: 'Standby', app: 'Desk idle', lockIdle: true };
  }
  if (/^(explorer|taskmgr|searchhost|shellexperiencehost|startmenuexperiencehost|applicationframehost|snippingtool)$/i.test(lowProc)) {
    return {
      mode: prevMode,
      label: DESK_MODE_LABELS[prevMode] || 'Standby',
      app: prevApp,
      transient: true,
    };
  }

  // 1. Hardware Bench (checked first — project-specific)
  if (
    /^(arduino|arduino ide|putty|teraterm|saleae|logic)$/i.test(lowProc) ||
    /\b(arduino|platformio|serial monitor|saleae|oscilloscope|esp32|esp-idf|esptool|kindlemodding|winterbreak|weblaunch)\b/i.test(rawTitle)
  ) {
    return { mode: 'hardware', label: 'Hardware Bench', app: appLabel };
  }

  // 2. CAD Modeling (process-name first; avoid matching "Step 1" or "CAD" inside browser tabs)
  const isBrowserProc = /^(msedge|chrome|firefox|brave|arc|opera|vivaldi)$/i.test(lowProc);
  if (
    /^(fusion360|acad|blender|kicad|freecad|solidworks|sldworks|bambu-studio|prusa-slicer|cura|ltspice)$/i.test(lowProc) ||
    (!isBrowserProc && /\b(Fusion\s*360|Autodesk|Blender|KiCad|SolidWorks|FreeCAD|AutoCAD|\.stl\b|\.step\b|\.stp\b)\b/i.test(rawTitle)) ||
    (isBrowserProc && /\b(Onshape|Tinkercad|Autodesk Fusion|KiCad|SolidWorks)\b/i.test(rawTitle))
  ) {
    return { mode: 'cad', label: 'CAD Modeling', app: appLabel };
  }

  // 3. Context-aware Stitch / Figma (when working on coding/hardware or Kindle e-ink project -> coding)
  if (/\b(Stitch|Figma)\b/i.test(rawTitle)) {
    const isProjectUi =
      prevWorkMode === 'coding' ||
      prevWorkMode === 'hardware' ||
      /\b(E-Ink|Eink|Kindle|Desk Companion|PaperSlate|Dashboard|UI)\b/i.test(rawTitle);
    if (isProjectUi) {
      return { mode: 'coding', label: 'Coding', app: appLabel };
    }
    return { mode: 'design', label: 'Design', app: appLabel };
  }

  // 4. Context-aware AI Assistants (stay in current work mode instead of flapping)
  if (/\b(ChatGPT|Claude|Gemini|AI Studio|Perplexity|Muse)\b/i.test(rawTitle)) {
    if (prevWorkMode && WORK_MODES[prevWorkMode]) {
      return {
        mode: prevWorkMode,
        label: DESK_MODE_LABELS[prevWorkMode] || 'Coding',
        app: appLabel,
      };
    }
    const isDevAi = /\b(AI Studio|Gemini API|MCP|kindl|e-ink|code|api)\b/i.test(rawTitle);
    return {
      mode: isDevAi ? 'coding' : 'studying',
      label: isDevAi ? 'Coding' : 'Studying',
      app: appLabel,
    };
  }

  // 5. Coding / Engineering Dev
  if (
    /^(code|antigravity|electron|cursor|windsurf|devenv|idea64|pycharm64|pycharm|windowsterminal|powershell|pwsh|cmd|node|python|wt)$/i.test(lowProc) ||
    /Visual Studio Code|Antigravity|kindle-desk-buddy|PaperSlate|E-Ink Desk|Monochrome E-Ink|GitHub|localhost:\d+|Stack Overflow|MDN Web Docs|Cloudflare|Vercel|\bnpm\b/i.test(rawTitle)
  ) {
    return { mode: 'coding', label: 'Coding', app: appLabel };
  }

  // 6. Standalone Design apps
  if (
    /^(figma|canva|illustrator|photoshop|inkscape)$/i.test(lowProc) ||
    /\b(Canva|Illustrator|Photoshop|Inkscape)\b/i.test(rawTitle)
  ) {
    return { mode: 'design', label: 'Design', app: appLabel };
  }

  // 7. Writing
  if (
    /^(winword|powerpnt|onenote)$/i.test(lowProc) ||
    /\b(Overleaf|LaTeX|Google Docs|Google Slides|Word|PowerPoint)\b/i.test(rawTitle)
  ) {
    return { mode: 'writing', label: 'Writing', app: appLabel };
  }

  // 8. Studying
  if (
    /^(obsidian|notion|acrobat|msedgewebview2|sumatrapdf|matlab|anki|zotero)$/i.test(lowProc) ||
    /\b(UCL|Moodle|Blackboard|Gradescope|EdStem|Canvas|Panopto|Echo360|Lecture|Coursework|Notes|PDF|Wikipedia|arXiv|Research|Paper|Microprocessor|Notion|Obsidian)\b/i.test(rawTitle)
  ) {
    return { mode: 'studying', label: 'Studying', app: appLabel };
  }

  // 9. Messaging
  if (
    /^(outlook|olk|whatsapp|teams|ms-teams|slack|zoom|discord|thunderbird)$/i.test(lowProc) ||
    /\b(Outlook|WhatsApp|Teams|Slack|Zoom|Discord|Gmail|Mail)\b/i.test(rawTitle)
  ) {
    return { mode: 'comms', label: 'Messaging', app: appLabel };
  }

  // 10. Media (with engineering/tutorial exception)
  if (
    /^(spotify|vlc)$/i.test(lowProc) ||
    /\b(YouTube|Twitch|Netflix|Prime Video|Spotify)\b/i.test(rawTitle)
  ) {
    if (/\b(Tutorial|Lecture|Course|Hardware hacking|Arduino|ESP32|Kindle|Engineering|Electronics)\b/i.test(rawTitle)) {
      const m = prevWorkMode && WORK_MODES[prevWorkMode] ? prevWorkMode : 'studying';
      return { mode: m, label: DESK_MODE_LABELS[m] || 'Studying', app: appLabel };
    }
    return { mode: 'media', label: 'Watching', app: appLabel };
  }

  // 11. General Browser fallback
  if (/^(msedge|chrome|firefox|brave|arc)$/i.test(lowProc) && rawTitle) {
    if (recentWorkWithin2m && WORK_MODES[recentWorkWithin2m]) {
      return {
        mode: recentWorkWithin2m,
        label: DESK_MODE_LABELS[recentWorkWithin2m] || 'Coding',
        app: appLabel,
      };
    }
    const isStudy = /\b(search|docs|documentation|paper|course|lab|guide|wiki|reading)\b/i.test(rawTitle);
    return {
      mode: isStudy ? 'studying' : 'standby',
      label: isStudy ? 'Studying' : 'Standby',
      app: appLabel,
    };
  }

  return { mode: 'standby', label: 'Standby', app: appLabel };
}

let activityWatcherProc = null;
let activityRestartTimer = null;
let activityWatchdogTimer = null;
let activityWatcherFailures = 0;
let activityLastTickMs = 0;
let activityShuttingDown = false;
const ACTIVITY_IDLE_AWAY_MS = 5 * 60 * 1000;
const ACTIVITY_WATCHDOG_MS = 15 * 1000;
const ACTIVITY_SLEEP_GAP_MS = 30 * 1000;

function stopWindowsActivityWatcher() {
  if (activityWatchdogTimer) {
    clearTimeout(activityWatchdogTimer);
    activityWatchdogTimer = null;
  }
  if (activityRestartTimer) {
    clearTimeout(activityRestartTimer);
    activityRestartTimer = null;
  }
  const proc = activityWatcherProc;
  activityWatcherProc = null;
  if (proc) {
    try {
      proc.kill();
    } catch (e) {
      // Ignore cleanup error
    }
  }
}

function scheduleWatcherRestart() {
  if (activityShuttingDown || activityRestartTimer) return;
  activityWatcherFailures += 1;
  const delayMs = Math.min(60000, 5000 * Math.pow(2, Math.min(4, activityWatcherFailures - 1)));
  activityRestartTimer = setTimeout(() => {
    activityRestartTimer = null;
    startWindowsActivityWatcher();
  }, delayMs);
}

function startWindowsActivityWatcher() {
  if (process.platform !== 'win32' || activityWatcherProc || activityShuttingDown) return;

  const psScript = [
    '$ErrorActionPreference = "Stop"',
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    '$parentPid = ' + process.pid,
    'Add-Type @"',
    'using System;',
    'using System.Text;',
    'using System.Runtime.InteropServices;',
    'public static class WinFG {',
    '  [StructLayout(LayoutKind.Sequential)]',
    '  public struct LASTINPUTINFO {',
    '    public uint cbSize;',
    '    public uint dwTime;',
    '  }',
    '  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();',
    '  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int count);',
    '  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);',
    '  [DllImport("user32.dll")] public static extern bool GetLastInputInfo(ref LASTINPUTINFO plii);',
    '  public static long GetIdleMs() {',
    '    LASTINPUTINFO lii = new LASTINPUTINFO();',
    '    lii.cbSize = (uint)Marshal.SizeOf(typeof(LASTINPUTINFO));',
    '    if (!GetLastInputInfo(ref lii)) return 0;',
    '    uint tick = unchecked((uint)Environment.TickCount);',
    '    return (long)unchecked(tick - lii.dwTime);',
    '  }',
    '}',
    '"@',
    'while ($true) {',
    '  if (-not (Get-Process -Id $parentPid -ErrorAction SilentlyContinue)) { break }',
    '  $idleMs = 0',
    '  try { $idleMs = [WinFG]::GetIdleMs() } catch { $idleMs = 0 }',
    '  $h = [WinFG]::GetForegroundWindow()',
    '  if ($h -eq [IntPtr]::Zero) {',
    '    @{ process = ""; title = ""; idleMs = $idleMs } | ConvertTo-Json -Compress',
    '  } else {',
    '    $sb = New-Object System.Text.StringBuilder 256',
    '    [void][WinFG]::GetWindowText($h, $sb, $sb.Capacity)',
    '    [uint32]$fgPid = 0',
    '    [void][WinFG]::GetWindowThreadProcessId($h, [ref]$fgPid)',
    '    $procName = ""',
    '    if ($fgPid -gt 0) { $pr = Get-Process -Id $fgPid -ErrorAction SilentlyContinue; if ($pr) { $procName = $pr.ProcessName } }',
    '    @{ process = $procName; title = $sb.ToString(); idleMs = $idleMs } | ConvertTo-Json -Compress',
    '  }',
    '  [Console]::Out.Flush()',
    '  Start-Sleep -Seconds 3',
    '}',
  ].join('\n');

  const child = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', psScript],
    { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
  );
  activityWatcherProc = child;

  function resetWatchdog() {
    if (activityWatchdogTimer) clearTimeout(activityWatchdogTimer);
    activityWatchdogTimer = setTimeout(() => {
      if (activityWatcherProc !== child || activityShuttingDown) return;
      activityState.live = false;
      stopWindowsActivityWatcher();
      scheduleWatcherRestart();
    }, ACTIVITY_WATCHDOG_MS);
  }
  resetWatchdog();

  let buf = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    if (activityWatcherProc !== child) return;
    resetWatchdog();
    activityWatcherFailures = 0;
    buf += chunk;
    let nlIdx = buf.indexOf('\n');
    while (nlIdx !== -1) {
      const line = buf.slice(0, nlIdx).trim();
      buf = buf.slice(nlIdx + 1);
      if (line && line.startsWith('{')) {
        try {
          const parsed = JSON.parse(line);
          const nowMs = Date.now();
          const prevTickMs = activityLastTickMs;
          activityLastTickMs = nowMs;
          const slept = prevTickMs > 0 && (nowMs - prevTickMs > ACTIVITY_SLEEP_GAP_MS);
          const idleMs = Number(parsed.idleMs || 0);
          const isIdleAway = Number.isFinite(idleMs) && idleMs > ACTIVITY_IDLE_AWAY_MS;

          const todayKey = getLocalDateKey(new Date(nowMs));
          if (dailyFocusStats.dateKey !== todayKey) {
            dailyFocusStats = { dateKey: todayKey, totals: {}, hourly: {} };
          }
          if (slept) {
            activityState.sinceMs = nowMs;
            pendingSwitch = { mode: '', count: 0 };
          } else if (activityState.live && !isIdleAway && WORK_MODES[activityState.mode]) {
            const deltaSec = prevTickMs > 0
              ? Math.max(1, Math.min(10, Math.round((nowMs - prevTickMs) / 1000)))
              : 3;
            dailyFocusStats.totals[activityState.mode] =
              (dailyFocusStats.totals[activityState.mode] || 0) + deltaSec;
            const hr = new Date(nowMs).getHours();
            dailyFocusStats.hourly[hr] = (dailyFocusStats.hourly[hr] || 0) + deltaSec;
          }

          if (isIdleAway) {
            if (activityState.mode !== 'away') {
              pendingSwitch = { mode: '', count: 0 };
              activityState = {
                mode: 'away',
                label: 'Away',
                app: 'Idle (>5m)',
                rawProcess: String(parsed.process || ''),
                sinceMs: nowMs,
                lastWorkMode: activityState.lastWorkMode,
                lastWorkAtMs: activityState.lastWorkAtMs,
                live: true,
              };
            } else {
              activityState.live = true;
            }
          } else {
            const cls = classifyActivity(parsed.process, parsed.title, activityState);
            if (cls.transient) {
              activityState.live = true;
            } else if (cls.mode === activityState.mode) {
              pendingSwitch = { mode: '', count: 0 };
              activityState.app = cls.app;
              activityState.rawProcess = String(parsed.process || '');
              activityState.live = true;
              if (WORK_MODES[cls.mode]) {
                activityState.lastWorkMode = cls.mode;
                activityState.lastWorkAtMs = nowMs;
              }
            } else {
              const immediate =
                ((activityState.mode === 'standby' || activityState.mode === 'away') && WORK_MODES[cls.mode]) ||
                Boolean(cls.lockIdle);
              if (!immediate) {
                if (pendingSwitch.mode === cls.mode) {
                  pendingSwitch.count += 1;
                } else {
                  pendingSwitch = { mode: cls.mode, count: 1 };
                }
              }
              if (immediate || pendingSwitch.count >= 4) {
                const prevMode = activityState.mode;
                const prevSinceMs = Number(activityState.sinceMs || nowMs);
                const prevLastWorkAtMs = Number(activityState.lastWorkAtMs || 0);
                const withinGrace =
                  WORK_MODES[cls.mode] &&
                  activityState.lastWorkMode === cls.mode &&
                  prevLastWorkAtMs > 0 &&
                  (nowMs - prevLastWorkAtMs <= 3 * 60 * 1000) &&
                  prevMode !== 'away';
                pendingSwitch = { mode: '', count: 0 };
                activityState = {
                  mode: cls.mode,
                  label: cls.label,
                  app: cls.app,
                  rawProcess: String(parsed.process || ''),
                  sinceMs: withinGrace ? prevSinceMs : nowMs,
                  lastWorkMode: WORK_MODES[cls.mode] ? cls.mode : activityState.lastWorkMode,
                  lastWorkAtMs: WORK_MODES[cls.mode] ? nowMs : activityState.lastWorkAtMs,
                  live: true,
                };
              }
            }
          }
        } catch (e) {
          // Ignore malformed line
        }
      }
      nlIdx = buf.indexOf('\n');
    }
  });

  child.on('error', () => {
    if (activityWatcherProc === child) {
      activityState.live = false;
      stopWindowsActivityWatcher();
      scheduleWatcherRestart();
    }
  });
  child.on('exit', () => {
    if (activityWatcherProc === child) {
      activityState.live = false;
      if (activityWatchdogTimer) {
        clearTimeout(activityWatchdogTimer);
        activityWatchdogTimer = null;
      }
      activityWatcherProc = null;
      scheduleWatcherRestart();
    }
  });
}

function handleWatcherShutdown(shouldExit) {
  activityShuttingDown = true;
  stopWindowsActivityWatcher();
  if (shouldExit) process.exit(0);
}

process.on('exit', () => handleWatcherShutdown(false));
process.on('SIGINT', () => handleWatcherShutdown(true));
process.on('SIGTERM', () => handleWatcherShutdown(true));
if (process.platform === 'win32') {
  process.on('SIGBREAK', () => handleWatcherShutdown(true));
}

function getDailyFocusSummary() {
  const todayKey = getLocalDateKey(new Date());
  if (dailyFocusStats.dateKey !== todayKey) {
    dailyFocusStats = { dateKey: todayKey, totals: {}, hourly: {} };
  }
  const entries = [];
  let totalSeconds = 0;
  for (const mode of Object.keys(dailyFocusStats.totals)) {
    const secs = Number(dailyFocusStats.totals[mode] || 0);
    if (secs <= 0) continue;
    totalSeconds += secs;
    entries.push({
      mode,
      label: DESK_MODE_LABELS[mode] || mode,
      minutes: Math.max(1, Math.round(secs / 60)),
      secs,
    });
  }
  entries.sort((a, b) => b.secs - a.secs);
  const hourlyMinutes = {};
  const hourlyRaw = dailyFocusStats.hourly || {};
  for (const hk of Object.keys(hourlyRaw)) {
    const secs = Number(hourlyRaw[hk] || 0);
    if (secs <= 0) continue;
    hourlyMinutes[hk] = Math.max(1, Math.round(secs / 60));
  }
  return {
    todayFocusSeconds: totalSeconds,
    todayBreakdown: entries.slice(0, 3).map((e) => ({
      mode: e.mode,
      label: e.label,
      minutes: e.minutes,
    })),
    hourlyMinutes,
  };
}

function getUiAssetVersion() {
  const files = ['index.html', 'style.css', 'app.js'];
  let total = 0;
  for (const f of files) {
    try {
      total += Math.floor(fs.statSync(path.join(PUBLIC_DIR, f)).mtimeMs);
    } catch (e) {
      // Ignore missing asset
    }
  }
  return String(total);
}

function buildActivityPayload() {
  const focus = getDailyFocusSummary();
  const uiVersion = getUiAssetVersion();
  const phoneScreenTime = screentime.getCompactPhoneScreenTime();
  const override = getActiveMuseMode();
  if (override) {
    const streakSeconds = Math.max(0, Math.floor((Date.now() - override.setAtMs) / 1000));
    return {
      mode: override.mode,
      label: override.label,
      app: override.detail,
      streakSeconds,
      todayFocusSeconds: focus.todayFocusSeconds,
      todayBreakdown: focus.todayBreakdown,
      phoneScreenTime,
      nudge: ACTIVITY_NUDGES[override.mode] || ACTIVITY_NUDGES.standby,
      live: true,
      source: 'MUSE',
      uiVersion,
      updatedAt: formatTimeHHMM(new Date()),
    };
  }
  const streakSeconds = Math.max(0, Math.floor((Date.now() - activityState.sinceMs) / 1000));
  return {
    mode: activityState.mode,
    label: activityState.label,
    app: activityState.app,
    streakSeconds,
    todayFocusSeconds: focus.todayFocusSeconds,
    todayBreakdown: focus.todayBreakdown,
    phoneScreenTime,
    nudge: ACTIVITY_NUDGES[activityState.mode] || ACTIVITY_NUDGES.standby,
    live: activityState.live,
    source: activityState.live ? 'LIVE' : 'STANDBY',
    uiVersion,
    updatedAt: formatTimeHHMM(new Date()),
  };
}

function handleActivity(res) {
  return sendJson(res, 200, buildActivityPayload());
}

let stayfreeCache = {};

async function callLocalStayFreeTool(stayfreeUrl, toolName, args) {
  if (!stayfreeUrl) return null;
  try {
    const resp = await fetch(stayfreeUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json, text/event-stream',
        'User-Agent': 'Mozilla/5.0 (compatible; DeskBuddy/1.0)',
      },
      signal: AbortSignal.timeout(6000),
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: toolName, arguments: args || {} },
      }),
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    const text = data && data.result && Array.isArray(data.result.content) && data.result.content[0]
      ? data.result.content[0].text
      : '';
    if (!text) return null;
    return JSON.parse(text);
  } catch (e) {
    return null;
  }
}

async function fetchLocalStayFreeSplit(cfg, forceRefresh, targetDateKey) {
  if (!cfg.stayfreeMcpUrl) return null;
  const now = new Date();
  const todayKey = screentime.getLocalDateKey(now);
  const dateKey = targetDateKey || todayKey;
  const isToday = dateKey === todayKey;
  const ttlMs = isToday ? 5 * 60 * 1000 : 60 * 60 * 1000;
  const cached = stayfreeCache[dateKey];
  if (!forceRefresh && cached && cached.payload && Date.now() - cached.fetchedAtMs < ttlMs) {
    return cached.payload;
  }
  const [winData, androidData, iosData] = await Promise.all([
    callLocalStayFreeTool(cfg.stayfreeMcpUrl, 'get_screen_time', {
      platform: 'windows',
      start_date: dateKey,
      end_date: dateKey,
      top: 5,
    }),
    callLocalStayFreeTool(cfg.stayfreeMcpUrl, 'get_screen_time', {
      platform: 'android',
      start_date: dateKey,
      end_date: dateKey,
      top: 5,
    }),
    callLocalStayFreeTool(cfg.stayfreeMcpUrl, 'get_screen_time', {
      platform: 'ios',
      start_date: dateKey,
      end_date: dateKey,
      top: 5,
    }),
  ]);
  if (!winData && !androidData && !iosData) return null;

  let laptop = null;
  if (winData) {
    const totalMinutes = Math.max(0, Math.min(1440, Math.round(Number(winData.total && winData.total.minutes) || 0)));
    const hourMap = screentime.sanitizeHourlyMinutes(
      (Array.isArray(winData.by_hour_of_day) ? winData.by_hour_of_day : []).map((x) => ({ hour: x && x.hour, minutes: Math.round(Number(x && x.minutes) || 0) }))
    );
    const hourly = Object.keys(hourMap)
      .map((k) => Number(k))
      .sort((a, b) => a - b)
      .map((h) => ({ hour: String(h).padStart(2, '0') + ':00', minutes: hourMap[h] }));
    const topApps = (Array.isArray(winData.top_apps) ? winData.top_apps : [])
      .slice(0, 5)
      .map((a) => ({
        name: String(a.app || a.app_id || 'App').replace(/\s+/g, ' ').trim().slice(0, 32) || 'App',
        minutes: Math.round(Number(a.minutes) || 0),
      }));
    laptop = {
      todayFocusSeconds: totalMinutes * 60,
      todayFocusMinutes: totalMinutes,
      totalMinutes,
      todayBreakdown: topApps.map((a) => ({ label: a.name, minutes: a.minutes })),
      hourly,
      topApps,
      source: 'StayFree',
    };
  }

  const mobSources = [androidData, iosData].filter(Boolean);
  let mobile = null;
  if (mobSources.length > 0) {
    let totalMinutes = 0;
    const mHour = {};
    const appMap = {};
    for (const s of mobSources) {
      totalMinutes += Number(s.total && s.total.minutes) || 0;
      for (const x of (Array.isArray(s.by_hour_of_day) ? s.by_hour_of_day : [])) {
        const h = Number(x && x.hour);
        if (Number.isFinite(h) && h >= 0 && h <= 23) {
          mHour[h] = Math.min(60, Math.round((mHour[h] || 0) + (Number(x.minutes) || 0)));
        }
      }
      for (const a of (Array.isArray(s.top_apps) ? s.top_apps : [])) {
        const name = String(a.app || a.app_id || '').replace(/\s+/g, ' ').trim().slice(0, 32);
        if (!name) continue;
        appMap[name] = (appMap[name] || 0) + (Number(a.minutes) || 0);
      }
    }
    const hourly = Object.keys(mHour)
      .map((k) => Number(k))
      .sort((a, b) => a - b)
      .map((h) => ({ hour: String(h).padStart(2, '0') + ':00', minutes: mHour[h] }));
    const topApps = Object.keys(appMap)
      .map((name) => ({ name, minutes: Math.round(appMap[name]) }))
      .sort((a, b) => b.minutes - a.minutes)
      .slice(0, 5);
    mobile = {
      dateKey,
      totalMinutes: Math.max(0, Math.min(1440, Math.round(totalMinutes))),
      limitMinutes: null,
      percentOfLimit: null,
      status: 'ok',
      topApps,
      hourly,
      source: 'StayFree',
      note: '',
      updatedAt: formatTimeHHMM(now),
    };
  }

  const payload = { dateKey, laptop, mobile };
  stayfreeCache[dateKey] = { fetchedAtMs: Date.now(), payload };
  return payload;
}

async function handleScreenTime(res, urlObj) {
  const cfg = getConfig();
  const now = new Date();
  const forceRefresh = Boolean(urlObj && urlObj.searchParams.get('refresh') === '1');
  const rawDate = urlObj ? urlObj.searchParams.get('date') : '';
  const dateInfo = resolveScreenTimeDate(rawDate, now);

  if (!dateInfo.isToday) {
    const sf = await fetchLocalStayFreeSplit(cfg, forceRefresh, dateInfo.dateKey);
    const laptop = sf && sf.laptop
      ? sf.laptop
      : {
          todayFocusSeconds: 0,
          todayFocusMinutes: 0,
          todayBreakdown: [],
          topApps: [],
          hourly: [],
          source: 'None',
        };
    const phone = sf && sf.mobile ? sf.mobile : null;
    const lapHr = Array.isArray(laptop.hourly) ? laptop.hourly : [];
    const mobHr = phone && Array.isArray(phone.hourly) ? phone.hourly : [];
    return sendJson(res, 200, {
      dateKey: dateInfo.dateKey,
      dateLabel: dateInfo.dateLabel,
      isToday: false,
      updatedAt: formatTimeHHMM(now),
      laptop,
      activityWatch: {
        available: false,
        reason: 'Historical date',
        dateKey: dateInfo.dateKey,
      },
      phone,
      phoneScreenTime: phone,
      mobile: phone,
      hourlyGraph: screentime.buildDailyHourlyGraph(lapHr, [], mobHr),
      stayfreeActive: Boolean(sf),
    });
  }

  const [snapshot, sf] = await Promise.all([
    screentime.getScreenTimeSnapshot(getDailyFocusSummary(), {
      activityWatchUrl: cfg.activityWatchUrl,
      forceRefresh,
    }),
    fetchLocalStayFreeSplit(cfg, forceRefresh, dateInfo.dateKey),
  ]);
  snapshot.dateKey = dateInfo.dateKey;
  snapshot.dateLabel = dateInfo.dateLabel;
  snapshot.isToday = true;
  if (sf) {
    if (sf.laptop) {
      snapshot.laptop = sf.laptop;
    }
    if (sf.mobile) {
      snapshot.phone = sf.mobile;
    }
    const lapHr = snapshot.laptop && Array.isArray(snapshot.laptop.hourly) ? snapshot.laptop.hourly : [];
    const mobHr = snapshot.phone && Array.isArray(snapshot.phone.hourly) ? snapshot.phone.hourly : [];
    snapshot.hourlyGraph = screentime.buildDailyHourlyGraph(lapHr, [], mobHr);
    snapshot.stayfreeActive = true;
  } else {
    snapshot.stayfreeActive = false;
  }
  snapshot.phoneScreenTime = snapshot.phone || null;
  snapshot.mobile = snapshot.phone || null;
  return sendJson(res, 200, snapshot);
}

async function handlePhoneScreenTimePost(req, res) {
  const cfg = getConfig();
  if (!isAuthorizedMuseRequest(req, cfg)) {
    return sendMuseUnauthorized(res);
  }
  let payload;
  try {
    const raw = await readBodyWithLimit(req, 4 * 1024);
    payload = raw ? JSON.parse(raw) : {};
  } catch (err) {
    return sendJson(res, err.statusCode === 413 ? 413 : 400, {
      error: err.statusCode === 413 ? 'Request body too large (max 4 KB).' : 'Invalid JSON body.',
    });
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return sendJson(res, 400, { error: 'JSON body must be an object.' });
  }
  const rawTotal = payload.totalMinutes !== undefined ? payload.totalMinutes : payload.total_minutes;
  if (rawTotal === undefined || rawTotal === null || rawTotal === '' || !Number.isFinite(Number(rawTotal))) {
    return sendJson(res, 400, { error: 'Field "totalMinutes" must be a finite number.' });
  }
  const phone = screentime.setPhoneScreenTime({
    totalMinutes: rawTotal,
    limitMinutes: payload.limitMinutes !== undefined ? payload.limitMinutes : payload.limit_minutes,
    topApps: payload.topApps !== undefined ? payload.topApps : payload.top_apps,
    hourly: payload.hourly !== undefined ? payload.hourly : (payload.hourly_minutes !== undefined ? payload.hourly_minutes : payload.hourlyMinutes),
    source: payload.source,
    note: payload.note,
  });
  return sendJson(res, 200, { ok: true, phone });
}

function handlePhoneScreenTimeDelete(req, res) {
  const cfg = getConfig();
  if (!isAuthorizedMuseRequest(req, cfg)) {
    return sendMuseUnauthorized(res);
  }
  screentime.clearPhoneScreenTime();
  return sendJson(res, 200, { ok: true, phone: null });
}

function readBodyWithLimit(req, maxBytes) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        const err = new Error('Payload too large');
        err.statusCode = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function extractInteractionText(data) {
  if (!data) return '';
  if (typeof data.output_text === 'string' && data.output_text.trim()) {
    return data.output_text.trim();
  }
  if (Array.isArray(data.outputs)) {
    const parts = [];
    for (const o of data.outputs) {
      if (o && o.type === 'text' && o.text) parts.push(String(o.text).trim());
    }
    if (parts.length > 0) return parts.join(' ');
  }
  if (Array.isArray(data.steps)) {
    for (let i = data.steps.length - 1; i >= 0; i--) {
      const step = data.steps[i];
      if (!step || !Array.isArray(step.content)) continue;
      const parts = [];
      for (const blk of step.content) {
        if (blk && typeof blk.text === 'string' && blk.text.trim()) {
          parts.push(blk.text.trim());
        }
      }
      if (parts.length > 0) return parts.join(' ');
    }
  }
  return '';
}

const BRIEF_CACHE_TTL_MS = 15 * 60 * 1000;
let briefCache = { key: '', fetchedAt: 0, payload: null };

function parseHHMMToMins(str) {
  if (!str || str === '--') return -1;
  const parts = String(str).split(':');
  if (parts.length !== 2) return -1;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (Number.isNaN(h) || Number.isNaN(m)) return -1;
  return h * 60 + m;
}

let geminiNegativeCacheUntilMs = 0;
let geminiNegativeCacheError = '';
const GEMINI_NEGATIVE_CACHE_MS = 5 * 60 * 1000;

async function callGeminiInteractions(cfg, userPrompt, sysInstr, previousInteractionId) {
  if (Date.now() < geminiNegativeCacheUntilMs) {
    return {
      ok: false,
      demo: true,
      reply: '',
      interactionId: '',
      modelUsed: '',
      error: geminiNegativeCacheError || 'Gemini temporarily paused after recent failure',
      cachedFailure: true,
    };
  }
  const endpoint = 'https://generativelanguage.googleapis.com/v1beta/interactions';
  const candidates = [cfg.geminiModel, 'gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-2.5-flash-lite'];
  const models = [];
  for (const m of candidates) {
    if (m && models.indexOf(m) === -1) models.push(m);
  }

  let lastErrMsg = 'Unknown error';
  for (let i = 0; i < models.length; i++) {
    const modelName = models[i];
    const reqBody = {
      model: modelName,
      input: userPrompt,
      system_instruction: sysInstr,
    };
    if (previousInteractionId) {
      reqBody.previous_interaction_id = previousInteractionId;
    }

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': cfg.geminiApiKey,
        },
        signal: AbortSignal.timeout(12000),
        body: JSON.stringify(reqBody),
      });

      const data = await response.json();
      if (response.ok) {
        const reply = extractInteractionText(data) || 'Ready whenever you are. Let us tackle one small step at a time.';
        return {
          ok: true,
          demo: false,
          reply,
          interactionId: data && data.id ? String(data.id) : '',
          modelUsed: modelName,
          error: '',
        };
      }

      const apiMsg = data && data.error && data.error.message ? data.error.message : 'HTTP ' + response.status;
      lastErrMsg = apiMsg;
      const isTransient =
        response.status === 503 ||
        response.status === 429 ||
        /high demand|overloaded|unavailable|quota|not found|not supported/i.test(apiMsg);
      const isCrossModelErr = previousInteractionId && /previous_interaction_id|interaction/i.test(apiMsg);

      if (isCrossModelErr) {
        delete reqBody.previous_interaction_id;
        const retryResp = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': cfg.geminiApiKey,
          },
          signal: AbortSignal.timeout(12000),
          body: JSON.stringify(reqBody),
        });
        const retryData = await retryResp.json();
        if (retryResp.ok) {
          const reply = extractInteractionText(retryData) || 'Ready whenever you are. Let us tackle one small step at a time.';
          return {
            ok: true,
            demo: false,
            reply,
            interactionId: retryData && retryData.id ? String(retryData.id) : '',
            modelUsed: modelName,
            error: '',
          };
        }
      }

      if (!isTransient) {
        break;
      }
    } catch (err) {
      lastErrMsg = err.message;
    }
  }

  geminiNegativeCacheUntilMs = Date.now() + GEMINI_NEGATIVE_CACHE_MS;
  geminiNegativeCacheError = lastErrMsg;
  return {
    ok: false,
    demo: true,
    reply: '',
    interactionId: '',
    modelUsed: '',
    error: lastErrMsg,
  };
}

function buildLocalDeskBrief(ctx) {
  const parts = [];
  if (ctx.eventSummary) {
    parts.push('Next up: ' + ctx.eventSummary + '.');
  } else if (ctx.activityMode === 'coding') {
    parts.push('Coding mode active on ' + (ctx.activityApp || 'your laptop') + '.');
  } else if (ctx.activityMode === 'cad') {
    parts.push('CAD mode active — verify tolerances before exporting.');
  } else if (ctx.activityMode === 'studying') {
    parts.push('Study session active with a clear schedule today.');
  } else {
    parts.push('Clear desk right now — pick one focused block to begin.');
  }
  if (ctx.nextPrayerName && ctx.nextPrayerAthan) {
    parts.push(ctx.nextPrayerName + ' is at ' + ctx.nextPrayerAthan + ' — good window for a focused 25-minute sprint.');
  } else {
    parts.push('Pick one task and start a focused 25-minute block.');
  }
  return parts.join(' ');
}

// --- Meta Muse Integration (Bearer Auth + REST + Streamable HTTP MCP) ---
let museNotifs = [];
let museNotifSeq = 0;

function splitBriefHeadlineBody(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return { headline: '', body: '' };
  const match = /^(.+?)(?:([.!])\s+|\s+\u2014\s+)(.+)$/.exec(clean);
  if (match) {
    const head = (match[1] + (match[2] === '!' ? '!' : '')).trim();
    const rest = match[3].trim();
    if (head.length <= 82 && rest.length > 0) {
      return { headline: head, body: rest };
    }
  }
  return { headline: clean, body: '' };
}

function getActiveMuseNotifs() {
  const nowMs = Date.now();
  museNotifs = museNotifs.filter((item) => item && nowMs < item.expiresAtMs);
  return museNotifs;
}

function getActiveMuseNotif() {
  const active = getActiveMuseNotifs();
  return active.length > 0 ? active[0] : null;
}

function setMuseNotif(message, source, ttlMinutes, priority, tag) {
  const cleanMsg = String(message || '').replace(/\s+/g, ' ').trim().slice(0, 320);
  const cleanSource = String(source || 'Muse').replace(/\s+/g, ' ').trim().slice(0, 20) || 'Muse';
  const cleanTag = String(tag || '').replace(/\s+/g, ' ').trim().slice(0, 64);
  const rawTtl = Number(ttlMinutes);
  const clampedTtl = Number.isFinite(rawTtl) ? Math.max(1, Math.min(720, Math.round(rawTtl))) : 60;
  const cleanPriority = priority === 'high' ? 'high' : 'normal';
  const parts = splitBriefHeadlineBody(cleanMsg);
  const nowMs = Date.now();
  const item = {
    id: 'm' + (++museNotifSeq),
    message: cleanMsg,
    headline: parts.headline,
    body: parts.body,
    source: cleanSource,
    tag: cleanTag,
    priority: cleanPriority,
    ttlMinutes: clampedTtl,
    createdAtMs: nowMs,
    pushedAt: formatTimeHHMM(new Date(nowMs)),
    expiresAtMs: nowMs + clampedTtl * 60 * 1000,
  };
  const dedupKey = cleanSource.toLowerCase() + '|' + cleanMsg.toLowerCase();
  const kept = getActiveMuseNotifs().filter((m) => {
    if (cleanTag && m.tag === cleanTag) return false;
    return (m.source.toLowerCase() + '|' + m.message.toLowerCase()) !== dedupKey;
  });
  kept.unshift(item);
  museNotifs = kept.slice(0, 20);
  return item;
}

function clearMuseNotif() {
  museNotifs = [];
}

function clearMuseNotifByTag(tag) {
  const cleanTag = String(tag || '').replace(/\s+/g, ' ').trim().slice(0, 64);
  if (!cleanTag) return { removedCount: 0, remaining: getActiveMuseNotifs().length };
  const active = getActiveMuseNotifs();
  const kept = active.filter((m) => m.tag !== cleanTag);
  const removedCount = active.length - kept.length;
  museNotifs = kept;
  return { removedCount, remaining: kept.length };
}

function clearMuseNotifById(idOrTag) {
  const cleanKey = String(idOrTag || '').replace(/\s+/g, ' ').trim().slice(0, 64);
  if (!cleanKey) return { removedCount: 0, remaining: getActiveMuseNotifs().length };
  const active = getActiveMuseNotifs();
  const kept = active.filter((m) => m.id !== cleanKey && m.tag !== cleanKey);
  const removedCount = active.length - kept.length;
  museNotifs = kept;
  return { removedCount, remaining: kept.length };
}

let museModeOverride = null;

function getActiveMuseMode() {
  if (!museModeOverride) return null;
  if (Date.now() >= museModeOverride.expiresAtMs) {
    museModeOverride = null;
    return null;
  }
  return museModeOverride;
}

function setMuseMode(mode, label, detail, ttlMinutes) {
  const rawMode = String(mode || '').trim().toLowerCase();
  const cleanMode = VALID_DESK_MODES.indexOf(rawMode) !== -1 ? rawMode : 'focus';
  const cleanLabel = String(label || DESK_MODE_LABELS[cleanMode] || 'Focus').replace(/\s+/g, ' ').trim().slice(0, 28) || DESK_MODE_LABELS[cleanMode];
  const cleanDetail = String(detail || 'Set by Muse').replace(/\s+/g, ' ').trim().slice(0, 48) || 'Set by Muse';
  const rawTtl = Number(ttlMinutes);
  const clampedTtl = Number.isFinite(rawTtl) ? Math.max(1, Math.min(720, Math.round(rawTtl))) : 60;
  const nowMs = Date.now();
  museModeOverride = {
    mode: cleanMode,
    label: cleanLabel,
    detail: cleanDetail,
    ttlMinutes: clampedTtl,
    setAtMs: nowMs,
    expiresAtMs: nowMs + clampedTtl * 60 * 1000,
  };
  return museModeOverride;
}

function clearMuseMode() {
  museModeOverride = null;
}

function isAuthorizedBearerToken(req, expectedToken) {
  if (!expectedToken || !req || !req.headers) return false;
  const auth = String(req.headers.authorization || '');
  const match = /^Bearer\s+(.+)$/i.exec(auth.trim());
  if (!match) return false;
  const provided = Buffer.from(match[1].trim(), 'utf8');
  const expected = Buffer.from(expectedToken, 'utf8');
  if (provided.length !== expected.length) return false;
  return crypto.timingSafeEqual(provided, expected);
}

function isAuthorizedMuseRequest(req, cfg) {
  if (!cfg || !cfg.museToken) return false;
  return isAuthorizedBearerToken(req, cfg.museToken);
}

function isAuthorizedAgentRequest(req, cfg) {
  if (!cfg) return false;
  if (cfg.laptopSyncToken && isAuthorizedBearerToken(req, cfg.laptopSyncToken)) {
    return true;
  }
  return isAuthorizedMuseRequest(req, cfg);
}

function getNextPrayerSummary(now) {
  const nowMins = now.getHours() * 60 + now.getMinutes();
  if (!prayerCache.payload || !Array.isArray(prayerCache.payload.prayers)) {
    return null;
  }
  const oblig = prayerCache.payload.prayers.filter((p) => p && p.obligatory);
  for (const p of oblig) {
    const m = parseHHMMToMins(p.athan);
    if (m > nowMins) {
      return { name: p.name, athan: p.athan, iqamah: p.iqamah || '--', minsUntil: m - nowMins };
    }
  }
  if (oblig.length > 0) {
    const first = oblig[0];
    const m = parseHHMMToMins(first.athan);
    return {
      name: first.name,
      athan: first.athan,
      iqamah: first.iqamah || '--',
      minsUntil: m >= 0 ? (24 * 60 - nowMins + m) : -1,
    };
  }
  return null;
}

function getDeskStatusSnapshot() {
  const now = new Date();
  const cfg = getConfig();
  const cal = calendarCache.payload;
  const activeMuse = getActiveMuseNotif();
  const activeMode = getActiveMuseMode();
  return {
    time: formatTimeHHMM(now),
    date: now.toDateString(),
    activity: activeMode
      ? {
          mode: activeMode.mode,
          label: activeMode.label,
          app: activeMode.detail,
          streakMinutes: Math.max(0, Math.floor((Date.now() - activeMode.setAtMs) / 60000)),
          live: true,
          source: 'MUSE',
          expiresInMinutes: Math.max(0, Math.ceil((activeMode.expiresAtMs - Date.now()) / 60000)),
        }
      : {
          mode: activityState.mode || 'standby',
          label: activityState.label || 'Standby',
          app: activityState.app || 'No active laptop window',
          streakMinutes: Math.max(0, Math.floor((Date.now() - activityState.sinceMs) / 60000)),
          live: Boolean(activityState.live),
          source: activityState.live ? 'LIVE' : 'STANDBY',
        },
    calendar: cal
      ? {
          todayCount: Array.isArray(cal.today) ? cal.today.length : 0,
          freeGapMins: typeof cal.freeGapMins === 'number' ? cal.freeGapMins : null,
          today: Array.isArray(cal.today) ? cal.today : [],
          nextUpcoming: cal.nextUpcoming || null,
        }
      : { todayCount: 0, freeGapMins: null, today: [], nextUpcoming: null },
    nextPrayer: getNextPrayerSummary(now),
    weather: { city: cfg.weatherCity },
    activeMuseNotif: activeMuse
      ? {
          message: activeMuse.message,
          source: activeMuse.source,
          priority: activeMuse.priority,
          pushedAt: activeMuse.pushedAt,
          expiresInMinutes: Math.max(0, Math.ceil((activeMuse.expiresAtMs - Date.now()) / 60000)),
        }
      : null,
  };
}

function sendMuseUnauthorized(res, extraHeaders) {
  const headers = Object.assign(
    {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'WWW-Authenticate': 'Bearer',
    },
    extraHeaders || {}
  );
  res.writeHead(401, headers);
  res.end(JSON.stringify({ error: 'Unauthorized. Provide Authorization: Bearer <MUSE_TOKEN>.' }));
}

async function refineAgentNotifWithGemini(cfg, targetId, headlinePrefix, projName, rawContext) {
  const sysInstr =
    'You triage notifications for a developer desk board. Given an AI coding assistant reply, decide if the user still needs to reply, decide, confirm, or test something, OR if the conversation/question is completely finished with no response needed. If finished/no reply needed, output ONLY: DONE. Otherwise output ONLY: ACTION: <1-2 short sentences, max 190 chars, plain text, no quotes, no markdown, no emojis, stating clearly what the user needs to input, decide, or test>.';
  const userPrompt =
    'Project: ' + (projName || 'workspace') + '\nAgent reply:\n' + String(rawContext || '').slice(0, 1400);
  const result = await callGeminiInteractions(cfg, userPrompt, sysInstr, '');
  if (!result || !result.ok || !result.reply) return;
  const rawClean = String(result.reply || '')
    .replace(/[`*_#]+/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^["'\u201C\u201D]+|["'\u201C\u201D]+$/g, '')
    .trim();
  if (!rawClean) return;
  if (/^DONE\b/i.test(rawClean)) {
    museNotifs = museNotifs.filter((m) => m && m.id !== targetId);
    return;
  }
  let cleanSummary = rawClean.replace(/^ACTION:\s*/i, '').trim();
  if (!cleanSummary) return;
  if (cleanSummary.length > 210) {
    cleanSummary = cleanSummary.slice(0, 209).trim() + '\u2026';
  }
  const existing = museNotifs.find((m) => m && m.id === targetId);
  if (!existing) return;
  const head = String(headlinePrefix || existing.headline || 'Ready for input')
    .replace(/[.!]+$/, '')
    .trim()
    .slice(0, 82);
  existing.headline = head;
  existing.body = cleanSummary;
  existing.message = (head + '. ' + cleanSummary).slice(0, 320);
}

async function handleMuseNotifPost(req, res) {
  const cfg = getConfig();
  if (!isAuthorizedMuseRequest(req, cfg)) {
    return sendMuseUnauthorized(res);
  }
  let payload;
  try {
    const raw = await readBodyWithLimit(req, 8 * 1024);
    payload = raw ? JSON.parse(raw) : {};
  } catch (err) {
    return sendJson(res, err.statusCode === 413 ? 413 : 400, {
      error: err.statusCode === 413 ? 'Request body too large (max 8 KB).' : 'Invalid JSON body.',
    });
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return sendJson(res, 400, { error: 'JSON body must be an object.' });
  }
  const message = String(payload.message || '').trim();
  if (!message) {
    return sendJson(res, 400, { error: 'Field "message" is required.' });
  }
  const notif = setMuseNotif(message, payload.source, payload.ttlMinutes, payload.priority, payload.tag);
  sendJson(res, 200, { ok: true, notif });
  if (
    cfg.geminiApiKey &&
    typeof payload.summarizeContext === 'string' &&
    payload.summarizeContext.trim() &&
    notif.tag
  ) {
    refineAgentNotifWithGemini(
      cfg,
      notif.id,
      payload.summarizeHeadline || notif.headline,
      payload.summarizeProject || '',
      payload.summarizeContext.trim()
    ).catch(() => {});
  }
}

function handleMuseNotifDelete(req, res, urlObj) {
  const cfg = getConfig();
  if (!isAuthorizedMuseRequest(req, cfg)) {
    return sendMuseUnauthorized(res);
  }
  const tag = urlObj ? String(urlObj.searchParams.get('tag') || '').trim() : '';
  if (tag) {
    const result = clearMuseNotifByTag(tag);
    return sendJson(res, 200, {
      ok: true,
      clearedTag: tag,
      removedCount: result.removedCount,
      remaining: result.remaining,
    });
  }
  clearMuseNotif();
  return sendJson(res, 200, { ok: true });
}

const LOCAL_AGENT_TTL_MS = 8 * 60 * 1000;
let localRunningAgents = [];

function getLocalRunningAgents() {
  const nowMs = Date.now();
  localRunningAgents = localRunningAgents.filter((a) => a && nowMs < Number(a.expiresAtMs || 0));
  return localRunningAgents.slice();
}

function handleMuseStatus(req, res) {
  const cfg = getConfig();
  if (!isAuthorizedMuseRequest(req, cfg)) {
    return sendMuseUnauthorized(res);
  }
  const snap = getDeskStatusSnapshot();
  snap.runningAgents = getLocalRunningAgents();
  return sendJson(res, 200, snap);
}

async function handleAgentsRunningPost(req, res) {
  const cfg = getConfig();
  if (!isAuthorizedAgentRequest(req, cfg)) {
    return sendMuseUnauthorized(res);
  }
  let payload;
  try {
    const raw = await readBodyWithLimit(req, 4 * 1024);
    payload = raw ? JSON.parse(raw) : {};
  } catch (err) {
    return sendJson(res, err.statusCode === 413 ? 413 : 400, { error: 'Invalid JSON body.' });
  }
  const id = String((payload && payload.id) || '').replace(/\s+/g, ' ').trim().slice(0, 64);
  if (!id) {
    return sendJson(res, 400, { error: 'Field "id" is required.' });
  }
  const nowMs = Date.now();
  const active = getLocalRunningAgents();
  const existing = active.find((a) => a.id === id);
  const project = String((payload && payload.project) || (existing && existing.project) || 'workspace').replace(/\s+/g, ' ').trim().slice(0, 40) || 'workspace';
  const focus = String((payload && payload.focus) || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const saved = {
    id,
    project,
    focus: focus ? focus : ((existing && existing.focus) || ''),
    source: String((payload && payload.source) || 'Antigravity').replace(/\s+/g, ' ').trim().slice(0, 24) || 'Antigravity',
    isSubagent: Boolean(payload && payload.isSubagent),
    requiresLaptop: !(payload && payload.requiresLaptop === false),
    startedAtMs: (existing && Number(existing.startedAtMs) > 0) ? Number(existing.startedAtMs) : Number((payload && payload.startedAtMs) || nowMs),
    updatedAtMs: nowMs,
    expiresAtMs: nowMs + LOCAL_AGENT_TTL_MS,
  };
  const kept = active.filter((a) => a.id !== id);
  kept.unshift(saved);
  localRunningAgents = kept.slice(0, 12);
  return sendJson(res, 200, { ok: true, agent: saved });
}

function handleAgentsRunningDelete(req, res, urlObj) {
  const cfg = getConfig();
  if (!isAuthorizedAgentRequest(req, cfg)) {
    return sendMuseUnauthorized(res);
  }
  const id = String((urlObj && urlObj.searchParams.get('id')) || '').trim();
  const before = localRunningAgents.length;
  localRunningAgents = id ? localRunningAgents.filter((a) => a && a.id !== id) : [];
  return sendJson(res, 200, { ok: true, removedCount: before - localRunningAgents.length, remaining: localRunningAgents.length });
}

async function handleMuseModePost(req, res) {
  const cfg = getConfig();
  if (!isAuthorizedMuseRequest(req, cfg)) {
    return sendMuseUnauthorized(res);
  }
  let payload;
  try {
    const raw = await readBodyWithLimit(req, 4 * 1024);
    payload = raw ? JSON.parse(raw) : {};
  } catch (err) {
    return sendJson(res, err.statusCode === 413 ? 413 : 400, {
      error: err.statusCode === 413 ? 'Request body too large (max 4 KB).' : 'Invalid JSON body.',
    });
  }
  const mode = String(payload.mode || '').trim().toLowerCase();
  if (!mode || VALID_DESK_MODES.indexOf(mode) === -1) {
    return sendJson(res, 400, {
      error: 'Field "mode" must be one of: ' + VALID_DESK_MODES.join(', '),
    });
  }
  const override = setMuseMode(mode, payload.label, payload.detail, payload.ttlMinutes);
  return sendJson(res, 200, { ok: true, mode: override });
}

function handleMuseModeDelete(req, res) {
  const cfg = getConfig();
  if (!isAuthorizedMuseRequest(req, cfg)) {
    return sendMuseUnauthorized(res);
  }
  clearMuseMode();
  return sendJson(res, 200, { ok: true });
}

const MCP_TOOLS = [
  {
    name: 'push_kindle_notif',
    description:
      'Add an unresponded notification card (WhatsApp, email, calendar, or reminder) to the user\'s Kindle Desk Buddy Action Board. IMPORTANT: The Kindle is a read-only glanceable display—NEVER ask questions or offer follow-ups (no "Want me to...?" or "Shall I...?"). Tag every unresponded WhatsApp/email with a stable tag ("wa:<contact>", "mail:<thread>") so it can be auto-removed via clear_kindle_notif(tag=...) once replied (WhatsApp) or opened/read (email).',
    inputSchema: {
      type: 'object',
      properties: {
        message: {
          type: 'string',
          description: 'Self-contained plain-text heads-up (max 220 characters, no markdown, no emojis, NO questions or reply prompts—the user cannot reply on the Kindle).',
        },
        source: {
          type: 'string',
          description: 'Short source tag such as "Outlook", "WhatsApp", "Calendar", or "Muse". Defaults to "Muse".',
        },
        tag: {
          type: 'string',
          description: 'Stable dedup/dismiss tag such as "wa:<contact>" or "mail:<thread>" so clear_kindle_notif can auto-remove it once replied/opened.',
        },
        ttl_minutes: {
          type: 'integer',
          description: 'How many minutes to keep the notification on screen (1-720). Defaults to 60.',
        },
        priority: {
          type: 'string',
          enum: ['normal', 'high'],
          description: 'Notification priority level.',
        },
      },
      required: ['message'],
    },
  },
  {
    name: 'clear_kindle_notif',
    description:
      'Dismiss a notification card from the Kindle Desk Buddy Action Board by tag ("wa:<contact>", "mail:<thread>") once replied (WhatsApp) or opened/read (email). Omit tag to clear all notifications.',
    inputSchema: {
      type: 'object',
      properties: {
        tag: {
          type: 'string',
          description: 'Optional tag ("wa:<contact>", "mail:<thread>") or notification id to remove. Omit to clear all.',
        },
      },
    },
  },
  {
    name: 'get_desk_status',
    description:
      'Read the user\'s current desk status: active mode (coding, cad, studying, writing, design, comms, media, hardware, prayer, focus, away, standby), source (LIVE or MUSE), streak minutes, today\'s calendar summary and free time, next obligatory prayer timing, and any active Muse notification.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'set_desk_mode',
    description:
      'Set the active activity mode displayed inside the Current Work strip on the user\'s Kindle Desk Buddy (great for off-laptop context like Robotics Lab, Prayer Break, Deep Focus, or Away). Automatically expires back to live laptop detection after ttl_minutes.',
    inputSchema: {
      type: 'object',
      properties: {
        mode: {
          type: 'string',
          enum: VALID_DESK_MODES,
          description: 'One of the 12 desk modes.',
        },
        label: {
          type: 'string',
          description: 'Short display heading (max 28 chars), e.g. "Robotics Lab" or "Paper Revision".',
        },
        detail: {
          type: 'string',
          description: 'Short sub-line (max 48 chars), e.g. "Testing ESP32 + servos".',
        },
        ttl_minutes: {
          type: 'integer',
          description: 'Duration before returning to live laptop auto-detection (1-720). Defaults to 60.',
        },
      },
      required: ['mode'],
    },
  },
  {
    name: 'clear_desk_mode',
    description:
      'Clear any Muse-set desk mode override and immediately resume live Windows laptop activity detection.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'push_phone_screentime',
    description:
      'Push today\'s Phone & Tablet (Android/iOS only) screen time summary to Kindle Desk Buddy. Laptop (Windows/web) is synced automatically from StayFree.',
    inputSchema: {
      type: 'object',
      properties: {
        total_minutes: {
          type: 'number',
          description: 'Total phone screen time today in minutes (clamped >= 0).',
        },
        limit_minutes: {
          type: 'number',
          description: 'Optional daily phone screen time limit in minutes (omit when the user does not use limits).',
        },
        hourly: {
          type: 'array',
          description: 'Optional hourly breakdown for the day graph ([{ hour: 9 or "09:00", minutes: 25 }]).',
          items: {
            type: 'object',
            properties: {
              hour: { anyOf: [{ type: 'number' }, { type: 'string' }] },
              minutes: { type: 'number' },
            },
            required: ['hour', 'minutes'],
          },
        },
        top_apps: {
          type: 'array',
          description: 'Optional list of up to 5 top phone apps (objects with { name, minutes } or plain app name strings).',
          items: {
            anyOf: [
              { type: 'string' },
              {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  minutes: { type: 'number' },
                },
                required: ['name'],
              },
            ],
          },
        },
        source: {
          type: 'string',
          description: 'Short source tag such as "StayFree" or "Muse". Defaults to "StayFree".',
        },
        note: {
          type: 'string',
          description: 'Optional short plain-text note (max 120 characters).',
        },
      },
      required: ['total_minutes'],
    },
  },
];

function setMcpCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Mcp-Session-Id');
  res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
}

function sendMcpJson(res, status, data) {
  setMcpCorsHeaders(res);
  sendJson(res, status, data);
}

async function handleMcp(req, res) {
  setMcpCorsHeaders(res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }
  if (req.method === 'GET') {
    res.writeHead(405, {
      Allow: 'POST, OPTIONS',
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(JSON.stringify({ error: 'Use POST for stateless Streamable HTTP MCP requests.' }));
    return;
  }
  if (req.method !== 'POST') {
    res.writeHead(405, { Allow: 'POST, OPTIONS' });
    res.end();
    return;
  }

  const cfg = getConfig();
  if (!isAuthorizedMuseRequest(req, cfg)) {
    return sendMuseUnauthorized(res, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, Mcp-Session-Id',
      'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    });
  }

  let rpc;
  try {
    const raw = await readBodyWithLimit(req, 32 * 1024);
    rpc = raw ? JSON.parse(raw) : null;
  } catch (err) {
    return sendMcpJson(res, err.statusCode === 413 ? 413 : 400, {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32700, message: 'Parse error' },
    });
  }

  if (!rpc || typeof rpc !== 'object' || Array.isArray(rpc)) {
    return sendMcpJson(res, 400, {
      jsonrpc: '2.0',
      id: null,
      error: { code: -32600, message: 'Invalid Request' },
    });
  }

  const id = rpc.id;
  const method = rpc.method;
  const params = rpc.params || {};

  // Notifications have no id
  if (id === undefined || method === 'notifications/initialized') {
    res.writeHead(202);
    res.end();
    return;
  }

  if (method === 'initialize') {
    return sendMcpJson(res, 200, {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: { name: 'kindle-desk-buddy', version: '1.0.0' },
        instructions:
          'This Kindle Paperwhite desk companion is a ONE-WAY, read-only e-ink display. The user cannot reply or type back on the Kindle. Whenever calling push_kindle_notif, write crisp, self-contained plain-text heads-ups or summaries only—NEVER ask questions or offer follow-ups ("Want me to...?", "Shall I...?"). If a reply is needed, tell the user to check WhatsApp or Outlook.',
      },
    });
  }

  if (method === 'ping') {
    return sendMcpJson(res, 200, { jsonrpc: '2.0', id, result: {} });
  }

  if (method === 'tools/list') {
    return sendMcpJson(res, 200, {
      jsonrpc: '2.0',
      id,
      result: { tools: MCP_TOOLS },
    });
  }

  if (method === 'tools/call') {
    const toolName = String(params.name || '');
    const args = params.arguments && typeof params.arguments === 'object' ? params.arguments : {};

    if (toolName === 'push_kindle_notif') {
      const msg = String(args.message || '').trim();
      if (!msg) {
        return sendMcpJson(res, 200, {
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [{ type: 'text', text: 'Missing required argument: message' }],
          },
        });
      }
      const notif = setMuseNotif(msg, args.source, args.ttl_minutes, args.priority, args.tag);
      return sendMcpJson(res, 200, {
        jsonrpc: '2.0',
        id,
        result: {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                ok: true,
                id: notif.id,
                tag: notif.tag,
                displayed: notif.message,
                source: notif.source,
                priority: notif.priority,
                ttlMinutes: notif.ttlMinutes,
                pushedAt: notif.pushedAt,
              }),
            },
          ],
        },
      });
    }

    if (toolName === 'clear_kindle_notif') {
      const clearTag = String(args.tag || '').trim();
      if (clearTag) {
        const result = clearMuseNotifById(clearTag);
        return sendMcpJson(res, 200, {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify({ ok: true, cleared: true, clearedTag: clearTag, removedCount: result.removedCount, remaining: result.remaining }) }],
          },
        });
      }
      clearMuseNotif();
      return sendMcpJson(res, 200, {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify({ ok: true, cleared: true }) }],
        },
      });
    }

    if (toolName === 'get_desk_status') {
      return sendMcpJson(res, 200, {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(getDeskStatusSnapshot()) }],
        },
      });
    }

    if (toolName === 'set_desk_mode') {
      const m = String(args.mode || '').trim().toLowerCase();
      if (!m || VALID_DESK_MODES.indexOf(m) === -1) {
        return sendMcpJson(res, 200, {
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [{ type: 'text', text: 'Invalid mode. Use one of: ' + VALID_DESK_MODES.join(', ') }],
          },
        });
      }
      const ov = setMuseMode(m, args.label, args.detail, args.ttl_minutes);
      return sendMcpJson(res, 200, {
        jsonrpc: '2.0',
        id,
        result: {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                ok: true,
                mode: ov.mode,
                label: ov.label,
                detail: ov.detail,
                ttlMinutes: ov.ttlMinutes,
                source: 'MUSE',
              }),
            },
          ],
        },
      });
    }

    if (toolName === 'clear_desk_mode') {
      clearMuseMode();
      return sendMcpJson(res, 200, {
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify({ ok: true, cleared: true }) }],
        },
      });
    }

    if (toolName === 'push_phone_screentime') {
      const rawTotal = args.total_minutes !== undefined ? args.total_minutes : args.totalMinutes;
      if (rawTotal === undefined || rawTotal === null || rawTotal === '' || !Number.isFinite(Number(rawTotal))) {
        return sendMcpJson(res, 200, {
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [{ type: 'text', text: 'Missing or invalid required argument: total_minutes' }],
          },
        });
      }
      const phone = screentime.setPhoneScreenTime({
        totalMinutes: rawTotal,
        limitMinutes: args.limit_minutes !== undefined ? args.limit_minutes : args.limitMinutes,
        topApps: args.top_apps !== undefined ? args.top_apps : args.topApps,
        hourly: args.hourly !== undefined ? args.hourly : (args.hourly_minutes !== undefined ? args.hourly_minutes : args.hourlyMinutes),
        source: args.source,
        note: args.note,
      });
      return sendMcpJson(res, 200, {
        jsonrpc: '2.0',
        id,
        result: {
          content: [
            {
              type: 'text',
              text: JSON.stringify({ ok: true, phone }),
            },
          ],
        },
      });
    }

    return sendMcpJson(res, 200, {
      jsonrpc: '2.0',
      id,
      error: { code: -32602, message: 'Unknown tool: ' + toolName },
    });
  }

  return sendMcpJson(res, 200, {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: 'Method not found: ' + String(method || '') },
  });
}

function getNotifSortTier(m) {
  const srcStr = String((m && m.source) || 'MUSE');
  const isAgent = /^(agent|antigravity)\b/i.test(srcStr);
  if (!isAgent) {
    return m && m.priority === 'high' ? 0 : 1;
  }
  return /\bINPUT\b/i.test(srcStr) ? 2 : 3;
}

function parseNotifIdNum(id) {
  const match = /(\d+)$/.exec(String(id || ''));
  return match ? Number(match[1]) : 0;
}

function buildBriefFeedPayload(basePayload) {
  const activeOrdered = getActiveMuseNotifs().slice().sort((a, b) => {
    const tierDiff = getNotifSortTier(a) - getNotifSortTier(b);
    if (tierDiff !== 0) return tierDiff;
    const ta = Number.isFinite(Number(a.createdAtMs)) ? Number(a.createdAtMs) : 0;
    const tb = Number.isFinite(Number(b.createdAtMs)) ? Number(b.createdAtMs) : 0;
    if (tb !== ta) return tb - ta;
    return parseNotifIdNum(b.id) - parseNotifIdNum(a.id);
  });

  const feed = activeOrdered.slice(0, 20).map((m) => {
    const srcStr = String(m.source || 'MUSE');
    const isAgent = /^(agent|antigravity)\b/i.test(srcStr);
    return {
      kind: isAgent ? 'agent' : 'muse',
      id: m.id,
      tag: m.tag || '',
      source: srcStr.toUpperCase(),
      priority: m.priority || 'normal',
      headline: m.headline || m.message,
      body: m.body || '',
      message: m.message,
      time: m.pushedAt,
    };
  });

  const timeStr = basePayload.updatedAt || formatTimeHHMM(new Date());
  const gemParts = splitBriefHeadlineBody(basePayload.brief || '');
  const focusBrief = {
    text: basePayload.brief || '',
    headline: gemParts.headline,
    body: gemParts.body,
    time: timeStr,
  };

  return Object.assign({}, basePayload, {
    isMuse: feed.length > 0,
    source: feed.length > 0 ? feed[0].source : 'GEMINI',
    priority: feed.length > 0 ? feed[0].priority : 'normal',
    brief: feed.length > 0 ? feed[0].message : basePayload.brief,
    focusBrief,
    feed,
  });
}

function isLocalOrAuthorizedRequest(req, cfg) {
  const remote = String((req && req.socket && req.socket.remoteAddress) || '');
  if (remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1') {
    return true;
  }
  if (cfg && isAuthorizedMuseRequest(req, cfg)) {
    return true;
  }
  return false;
}

async function handleBriefPost(req, res, urlObj) {
  const cfg = getConfig();
  if (!isLocalOrAuthorizedRequest(req, cfg)) {
    return sendJson(res, 403, { ok: false, error: 'Unauthorized local mutation.' });
  }
  let body = {};
  try {
    const raw = await readBodyWithLimit(req, 4 * 1024);
    body = raw ? JSON.parse(raw) : {};
  } catch (err) {
    return sendJson(res, 400, { ok: false, error: 'Invalid JSON body.' });
  }
  const action = String(body.action || '').trim().toLowerCase();
  const nextUrl = new URL('http://127.0.0.1/api/brief');
  if (action === 'clear') {
    nextUrl.searchParams.set('clear', '1');
  } else if (action === 'dismiss' && body.id) {
    nextUrl.searchParams.set('dismiss', String(body.id));
  } else if (action === 'refresh_wa') {
    nextUrl.searchParams.set('refresh', '1');
  } else if (action === 'mute_gc') {
    // Local mode does not run Automata GC learner; return current brief cleanly
    return handleBrief(req, res, nextUrl, { allowMutation: true });
  } else {
    return sendJson(res, 400, { ok: false, error: 'Unknown brief action.' });
  }
  return handleBrief(req, res, nextUrl, { allowMutation: true });
}

async function handleBrief(req, res, urlObj, opts) {
  const cfg = getConfig();
  const allowMutation = Boolean(opts && opts.allowMutation);
  const clearAll = urlObj && urlObj.searchParams.get('clear') === '1';
  const dismissId = urlObj ? String(urlObj.searchParams.get('dismiss') || '').trim() : '';
  const forceRefresh = urlObj && urlObj.searchParams.get('refresh') === '1';
  if ((clearAll || dismissId) && !allowMutation) {
    return sendJson(res, 405, { ok: false, error: 'Use POST /api/brief for state mutations.' });
  }
  if ((clearAll || dismissId) && !isLocalOrAuthorizedRequest(req, cfg)) {
    return sendJson(res, 403, { ok: false, error: 'Unauthorized local mutation.' });
  }
  if (clearAll) {
    clearMuseNotif();
    briefCache = { key: '', fetchedAt: 0, payload: null };
    const nowTime = formatTimeHHMM(new Date());
    return sendJson(res, 200, {
      ok: true,
      cleared: true,
      demo: false,
      brief: '',
      focusBrief: { text: '', headline: '', body: '', time: nowTime },
      feed: [],
      updatedAt: nowTime,
    });
  }
  if (dismissId) {
    clearMuseNotifById(dismissId);
  }
  const now = new Date();
  const timeStr = formatTimeHHMM(now);
  const nowMins = now.getHours() * 60 + now.getMinutes();

  const activityMode = activityState.mode || 'standby';
  const activityLabel = activityState.label || 'Standby';
  const activityApp = activityState.app || 'No active laptop window';
  const streakMins = Math.max(0, Math.floor((Date.now() - activityState.sinceMs) / 60000));

  let eventSummary = '';
  let nextEventTitle = 'none';
  let freeGapMins = null;
  if (calendarCache.payload) {
    const cal = calendarCache.payload;
    if (typeof cal.freeGapMins === 'number') freeGapMins = cal.freeGapMins;
    if (Array.isArray(cal.today) && cal.today.length > 0) {
      const target = cal.today.find((e) => e.isActive) || cal.today.find((e) => e.isNext) || cal.today[0];
      if (target) {
        nextEventTitle = target.title || 'event';
        eventSummary = target.isActive
          ? 'In "' + nextEventTitle + '" now (' + target.time + '-' + target.endTime + ')'
          : '"' + nextEventTitle + '" at ' + target.time + (target.location ? ' in ' + target.location : '');
      }
    } else if (cal.nextUpcoming && cal.nextUpcoming.title) {
      nextEventTitle = cal.nextUpcoming.title;
      eventSummary = 'Today is clear; next is "' + nextEventTitle + '" on ' + cal.nextUpcoming.dateLabel +
        (cal.nextUpcoming.time ? ' (' + cal.nextUpcoming.time + ')' : '');
    }
  }

  let nextPrayerName = '';
  let nextPrayerAthan = '';
  let nextPrayerMins = -1;
  if (prayerCache.payload && Array.isArray(prayerCache.payload.prayers)) {
    const oblig = prayerCache.payload.prayers.filter((p) => p && p.obligatory);
    for (const p of oblig) {
      const m = parseHHMMToMins(p.athan);
      if (m > nowMins) {
        nextPrayerName = p.name;
        nextPrayerAthan = p.athan;
        nextPrayerMins = m - nowMins;
        break;
      }
    }
    if (!nextPrayerName && oblig.length > 0) {
      const first = oblig[0];
      nextPrayerName = first.name;
      nextPrayerAthan = first.athan;
      const m = parseHHMMToMins(first.athan);
      nextPrayerMins = m >= 0 ? (24 * 60 - nowMins + m) : -1;
    }
  }

  const cacheKey = activityMode + '|' + nextEventTitle + '|' + nextPrayerName;
  if (!forceRefresh && briefCache.payload && briefCache.key === cacheKey && Date.now() - briefCache.fetchedAt < BRIEF_CACHE_TTL_MS) {
    return sendJson(res, 200, buildBriefFeedPayload(Object.assign({}, briefCache.payload, { cached: true })));
  }

  const ctx = { activityMode, activityLabel, activityApp, eventSummary, nextPrayerName, nextPrayerAthan };
  const fallbackBrief = buildLocalDeskBrief(ctx);

  if (!cfg.geminiApiKey) {
    return sendJson(
      res,
      200,
      buildBriefFeedPayload({
        demo: true,
        brief: fallbackBrief,
        interactionId: '',
        stateful: false,
        modelUsed: 'local',
        updatedAt: timeStr,
      })
    );
  }

  const contextLines = [
    'Current time: ' + timeStr + ' (' + now.toDateString() + ')',
    'Laptop activity: ' + activityLabel + ' (' + activityApp + ', ' + streakMins + ' min streak)',
    'Calendar: ' + (eventSummary || 'No events loaded yet') + (freeGapMins !== null ? ' · ' + freeGapMins + ' min open today' : ''),
    'Next prayer: ' + (nextPrayerName ? nextPrayerName + ' at ' + nextPrayerAthan + (nextPrayerMins >= 0 ? ' (in ' + nextPrayerMins + ' min)' : '') : 'Unavailable'),
  ];
  const sysInstr =
    'You are a proactive, calm monochrome e-ink Desk Buddy on a university engineering student desk. ' +
    'Write a concise Desk Brief in plain text only (no markdown, no emojis, no surrounding quotes, no lists), ' +
    'strictly 1 to 2 short sentences (max 35 words). Reference their real activity, next event, or next prayer naturally. ' +
    'IMPORTANT: This Kindle is a one-way, read-only display—the user CANNOT reply on it. ' +
    'NEVER ask a question or offer a follow-up (no "Want me to...?" or "Shall I...?"). Write a crisp, self-contained statement or calm reminder only.';
  const userPrompt = 'Generate a proactive Desk Brief from this live context:\n' + contextLines.join('\n');

  const result = await callGeminiInteractions(cfg, userPrompt, sysInstr, '');
  if (result.ok) {
    const cleanBrief = String(result.reply || fallbackBrief).replace(/^["']|["']$/g, '').trim();
    const payload = {
      demo: false,
      brief: cleanBrief,
      interactionId: result.interactionId,
      stateful: Boolean(result.interactionId),
      modelUsed: result.modelUsed,
      updatedAt: timeStr,
    };
    briefCache = { key: cacheKey, fetchedAt: Date.now(), payload };
    return sendJson(res, 200, buildBriefFeedPayload(payload));
  }

  return sendJson(
    res,
    200,
    buildBriefFeedPayload({
      demo: true,
      brief: fallbackBrief,
      interactionId: '',
      stateful: false,
      modelUsed: 'fallback',
      updatedAt: timeStr,
    })
  );
}

async function handleGemini(req, res) {
  const cfg = getConfig();
  if (!isLocalOrAuthorizedRequest(req, cfg)) {
    return sendJson(res, 403, { error: 'Unauthorized local request.' });
  }
  let payload;
  try {
    const raw = await readBodyWithLimit(req, 8 * 1024);
    payload = raw ? JSON.parse(raw) : {};
  } catch (err) {
    return sendJson(res, err.statusCode === 413 ? 413 : 400, {
      error: err.statusCode === 413 ? 'Request body too large (max 8 KB).' : 'Invalid JSON body.',
    });
  }

  const prompt = String(payload.prompt || '').trim();
  const previousInteractionId = String(payload.previousInteractionId || '').trim();

  if (!cfg.geminiApiKey) {
    return sendJson(res, 200, {
      demo: true,
      interactionId: '',
      reply: 'Add GEMINI_API_KEY to your .env file to talk to live Gemini via the Interactions API! Until then, stay focused and crush Term 2.',
    });
  }

  const userPrompt = prompt || 'Give me one quick, calm study nudge for an engineering student.';
  const sysInstr =
    'You are a concise, calm monochrome e-ink Desk Buddy sitting on a university student desk. Reply in plain text only (no markdown, no emojis, no bullet lists), strictly at most 2 short sentences.';

  const result = await callGeminiInteractions(cfg, userPrompt, sysInstr, previousInteractionId);
  if (result.ok) {
    return sendJson(res, 200, {
      demo: false,
      reply: result.reply,
      interactionId: result.interactionId,
      modelUsed: result.modelUsed,
    });
  }

  return sendJson(res, 200, {
    demo: true,
    interactionId: previousInteractionId,
    reply: 'Gemini could not reply right now (' + result.error + '). Take a quick stretch and try again.',
  });
}

function handleStatic(req, res, pathname) {
  let reqPath = pathname === '/' ? '/index.html' : pathname;
  try {
    reqPath = decodeURIComponent(reqPath);
  } catch (e) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Bad Request');
  }

  const resolved = path.normalize(path.join(PUBLIC_DIR, reqPath));
  if (!resolved.startsWith(PUBLIC_DIR + path.sep) && resolved !== PUBLIC_DIR) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Forbidden');
  }

  fs.readFile(resolved, (err, content) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not Found');
    }
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
    });
    res.end(content);
  });
}

const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url || '/', 'http://localhost');
  const pathname = urlObj.pathname;
  const ra = (req.socket && req.socket.remoteAddress) || '';
  if (ra && ra !== '127.0.0.1' && ra !== '::1' && ra !== '::ffff:127.0.0.1') {
    console.log('[LAN]', formatTimeHHMM(new Date()), ra, req.method, pathname);
  }

  if (req.method === 'GET' && pathname === '/api/calendar') {
    if (!isLocalOrAuthorizedRequest(req, getConfig())) {
      return sendJson(res, 403, { ok: false, error: 'Unauthorized non-local request.' });
    }
    handleCalendar(res, urlObj);
    return;
  }
  if (req.method === 'GET' && pathname === '/api/prayer-times') {
    handlePrayerTimes(res);
    return;
  }
  if (req.method === 'GET' && pathname === '/api/weather') {
    handleWeather(res);
    return;
  }
  if (req.method === 'GET' && pathname === '/api/activity') {
    if (!isLocalOrAuthorizedRequest(req, getConfig())) {
      return sendJson(res, 403, { ok: false, error: 'Unauthorized non-local request.' });
    }
    handleActivity(res);
    return;
  }
  if (req.method === 'GET' && pathname === '/api/screentime') {
    if (!isLocalOrAuthorizedRequest(req, getConfig())) {
      return sendJson(res, 403, { ok: false, error: 'Unauthorized non-local request.' });
    }
    handleScreenTime(res, urlObj);
    return;
  }
  if (req.method === 'POST' && pathname === '/api/screentime/phone') {
    handlePhoneScreenTimePost(req, res);
    return;
  }
  if (req.method === 'DELETE' && pathname === '/api/screentime/phone') {
    handlePhoneScreenTimeDelete(req, res);
    return;
  }
  if (req.method === 'GET' && pathname === '/api/brief') {
    if (!isLocalOrAuthorizedRequest(req, getConfig())) {
      return sendJson(res, 403, { ok: false, error: 'Unauthorized non-local request.' });
    }
    handleBrief(req, res, urlObj);
    return;
  }
  if (req.method === 'POST' && pathname === '/api/brief') {
    handleBriefPost(req, res, urlObj);
    return;
  }
  if (req.method === 'GET' && pathname === '/api/live') {
    if (!isLocalOrAuthorizedRequest(req, getConfig())) {
      return sendJson(res, 403, { ok: false, error: 'Unauthorized non-local request.' });
    }
    const activity = buildActivityPayload();
    let capturedBrief = null;
    const fakeRes = {
      writeHead() {},
      end(body) {
        try {
          capturedBrief = JSON.parse(String(body || '{}'));
        } catch (e) {
          capturedBrief = null;
        }
      },
    };
    Promise.resolve(handleBrief(req, fakeRes, urlObj))
      .then(() => sendJson(res, 200, { activity, brief: capturedBrief, runningAgents: getLocalRunningAgents() }))
      .catch(() => sendJson(res, 200, { activity, brief: null, runningAgents: getLocalRunningAgents() }));
    return;
  }
  if (req.method === 'POST' && pathname === '/api/agents/running') {
    handleAgentsRunningPost(req, res);
    return;
  }
  if (req.method === 'DELETE' && pathname === '/api/agents/running') {
    handleAgentsRunningDelete(req, res, urlObj);
    return;
  }
  if (req.method === 'POST' && pathname === '/api/muse/notif') {
    handleMuseNotifPost(req, res);
    return;
  }
  if (req.method === 'DELETE' && pathname === '/api/muse/notif') {
    handleMuseNotifDelete(req, res, urlObj);
    return;
  }
  if (req.method === 'GET' && pathname === '/api/muse/status') {
    handleMuseStatus(req, res);
    return;
  }
  if (req.method === 'POST' && pathname === '/api/muse/mode') {
    handleMuseModePost(req, res);
    return;
  }
  if (req.method === 'DELETE' && pathname === '/api/muse/mode') {
    handleMuseModeDelete(req, res);
    return;
  }
  if (req.method === 'GET' && pathname === '/mcp/info') {
    sendJson(res, 200, {
      name: 'kindle-desk-buddy',
      transport: 'streamable-http',
      endpoint: '/mcp',
      auth: 'Authorization: Bearer <MUSE_TOKEN>',
      tools: MCP_TOOLS.map((t) => t.name),
    });
    return;
  }
  if (pathname === '/mcp') {
    handleMcp(req, res);
    return;
  }
  if (req.method === 'POST' && pathname === '/api/gemini') {
    handleGemini(req, res);
    return;
  }
  if (req.method === 'GET' || req.method === 'HEAD') {
    handleStatic(req, res, pathname);
    return;
  }

  res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Method Not Allowed');
});

function getLanAddresses() {
  const nets = os.networkInterfaces();
  const addrs = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      const isIPv4 = net.family === 'IPv4' || net.family === 4;
      if (isIPv4 && !net.internal) {
        addrs.push(net.address);
      }
    }
  }
  return addrs;
}

if (require.main === module) {
  if (process.platform === 'win32') {
    startWindowsActivityWatcher();
  }
  server.listen(PORT, HOST, () => {
    console.log('Kindle Desk Buddy is running:');
    console.log('  Local:   http://localhost:' + PORT + ' (bound to ' + HOST + ')');
    console.log('  Emulator: http://localhost:' + PORT + '/emulator.html');
    if (HOST === '0.0.0.0') {
      const lans = getLanAddresses();
      for (const ip of lans) {
        console.log('  Kindle:  http://' + ip + ':' + PORT);
      }
      if (lans.length === 0) {
        console.log('  Kindle:  Connect to Wi-Fi and open http://<your-pc-ip>:' + PORT);
      }
    }
  });
} else {
  module.exports = {
    parseSwicPrayerHtml,
    parseIcsEvents,
    eventOccursOnLocalDay,
    normalizeCalendarUrl,
    classifyActivity,
    cleanWindowTitle,
    splitBriefHeadlineBody,
    setMuseNotif,
    getActiveMuseNotifs,
    clearMuseNotif,
    clearMuseNotifByTag,
    clearMuseNotifById,
    buildBriefFeedPayload,
    refineAgentNotifWithGemini,
    resolveCalendarDate,
    resolveScreenTimeDate,
    isLocalOrAuthorizedRequest,
  };
}
