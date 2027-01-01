'use strict';

const assert = require('assert');
const path = require('path');
const { pathToFileURL } = require('url');

async function loadWorker() {
  const workerPath = path.join(__dirname, '..', 'cloud', 'worker.js');
  return import(pathToFileURL(workerPath).href);
}

function makeEnv(overrides) {
  return Object.assign(
    {
      APP_PIN: '2468',
      MUSE_TOKEN: 'test-secret-muse-token-987654',
      GEMINI_API_KEY: 'test-secret-gemini-key-112233',
      SESSION_SECRET: 'test-session-secret-445566',
      WEATHER_CITY: 'London',
      WEATHER_LAT: '51.5072',
      WEATHER_LON: '-0.1276',
      TIMEZONE: 'Europe/London',
    },
    overrides || {}
  );
}

function makeReq(urlPath, opts) {
  const o = opts || {};
  const headers = new Headers(o.headers || {});
  let body = o.body;
  if (body && typeof body === 'object' && !(body instanceof String)) {
    body = JSON.stringify(body);
    if (!headers.has('content-type')) headers.set('content-type', 'application/json');
  }
  return new Request('https://desk-test.workers.dev' + urlPath, {
    method: o.method || 'GET',
    headers,
    body,
  });
}

function extractCookiePair(setCookieHeader) {
  assert(setCookieHeader, 'Expected Set-Cookie header');
  return setCookieHeader.split(';')[0].trim();
}

async function runTests() {
  const worker = await loadWorker();
  const handleRequest = worker.handleRequest;
  const resetMemoryKv = worker.resetMemoryKv;
  const UNLOCK_PAGE_HTML = worker.UNLOCK_PAGE_HTML;
  const parseIcsEvents = worker.parseIcsEvents;
  const parsePrayerHtml = worker.parsePrayerHtml;

  let passed = 0;
  async function test(name, fn) {
    resetMemoryKv();
    await fn();
    passed += 1;
    console.log('  PASS: ' + name);
  }

  // 1. /unlock PW3 ES5 + monochrome CSS + privacy audit
  await test('/unlock page strictly obeys PW3 ES5, monochrome CSS, and wording rules', async () => {
    const res = await handleRequest(makeReq('/unlock'), makeEnv());
    assert.strictEqual(res.status, 200);
    const html = await res.text();
    assert.strictEqual(html, UNLOCK_PAGE_HTML);

    const scriptMatch = /<script[^>]*>([\s\S]*?)<\/script>/i.exec(html);
    assert(scriptMatch, 'Expected inline <script> on /unlock');
    const js = scriptMatch[1];
    assert(!/\bconst\b/.test(js), 'Forbidden ES6 const in /unlock JS');
    assert(!/\blet\b/.test(js), 'Forbidden ES6 let in /unlock JS');
    assert(!/=>/.test(js), 'Forbidden arrow function => in /unlock JS');
    assert(!/`/.test(js), 'Forbidden template backtick in /unlock JS');
    assert(!/\bfetch\s*\(/.test(js), 'Forbidden fetch() in /unlock JS');
    assert(/\bXMLHttpRequest\b/.test(js), 'Expected XMLHttpRequest in /unlock JS');

    const styleMatch = /<style[^>]*>([\s\S]*?)<\/style>/i.exec(html);
    assert(styleMatch, 'Expected inline <style> on /unlock');
    const css = styleMatch[1];
    assert(!/display\s*:\s*grid/i.test(css), 'Forbidden display: grid in /unlock CSS');
    assert(!/var\s*\(--/i.test(css), 'Forbidden var(-- in /unlock CSS');
    assert(!/calc\s*\(/i.test(css), 'Forbidden calc( in /unlock CSS');
    assert(!/gradient/i.test(css), 'Forbidden gradient in /unlock CSS');
    assert(!/shadow/i.test(css), 'Forbidden shadow in /unlock CSS');
    assert(!/animation/i.test(css), 'Forbidden animation in /unlock CSS');
    assert(!/transition/i.test(css), 'Forbidden transition in /unlock CSS');

    assert(!/SWIC/i.test(html), 'Forbidden SWIC wording on /unlock');
    assert(!/South Woodford/i.test(html), 'Forbidden South Woodford wording on /unlock');
    assert(html.indexOf('id="pin-field"') !== -1, 'Expected visible #pin-field input on /unlock');
    assert(html.indexOf('pin-input-hidden') === -1, 'Hidden PIN input must be replaced with visible input');
    assert(html.indexOf('id="btn-toggle"') !== -1, 'Expected Show/Hide toggle button on /unlock');
    assert(html.indexOf('fieldEl.blur()') !== -1, 'Expected blurField/fieldEl.blur() on /unlock');
    assert(html.indexOf('DESK_BUDDY_READY') !== -1, 'Expected DESK_BUDDY_READY WebLaunch handshake on /unlock');
    assert(html.indexOf('DASHBOARD') !== -1, 'Expected Dashboard branding on /unlock');
    assert(!/desk buddy/i.test(html), 'Old Desk Buddy branding should be removed from /unlock');

    // Verify only monochrome hex colors
    const hexColors = css.match(/#[0-9a-fA-F]{3,8}/g) || [];
    for (const c of hexColors) {
      const up = c.toUpperCase();
      assert(up === '#FFFFFF' || up === '#000000' || up === '#E0E0E0', 'Non-monochrome color found: ' + c);
    }
  });

  // 2. PIN Gate & HMAC-SHA256 Signed Cookie Auth
  await test('PIN gate blocks unauthenticated routes, sets HttpOnly/SameSite=Lax/Secure cookie, rejects tampered/old-PIN cookies', async () => {
    const env = makeEnv();

    // Unauthenticated / redirects to /unlock
    const rootRes = await handleRequest(makeReq('/'), env);
    assert.strictEqual(rootRes.status, 302);
    assert.strictEqual(rootRes.headers.get('location'), '/unlock');

    // Unauthenticated /api/* returns 401 pointing to /unlock
    const apiRes = await handleRequest(makeReq('/api/calendar'), env);
    assert.strictEqual(apiRes.status, 401);
    const apiJson = await apiRes.json();
    assert.strictEqual(apiJson.unlockUrl, '/unlock');

    // Static CSS exempted for /unlock compatibility
    const envWithAssets = makeEnv({
      ASSETS: {
        fetch: async (req) => new Response('/* asset ok */', { status: 200 }),
      },
    });
    const cssRes = await handleRequest(makeReq('/style.css'), envWithAssets);
    assert.strictEqual(cssRes.status, 200);

    // Wrong PIN -> 401
    const badPinRes = await handleRequest(
      makeReq('/api/unlock', { method: 'POST', body: { pin: '0000' } }),
      env
    );
    assert.strictEqual(badPinRes.status, 401);
    assert.strictEqual(badPinRes.headers.get('set-cookie'), null);

    // Valid PIN -> 200 + session-scoped kdb_session + one-time kdb_entry cookie
    const okPinRes = await handleRequest(
      makeReq('/api/unlock', { method: 'POST', body: { pin: '2468' } }),
      env
    );
    assert.strictEqual(okPinRes.status, 200);
    const setCookies = typeof okPinRes.headers.getSetCookie === 'function'
      ? okPinRes.headers.getSetCookie()
      : [okPinRes.headers.get('set-cookie') || ''];
    const sessionSet = setCookies.find((c) => c.startsWith('kdb_session=')) || '';
    const entrySet = setCookies.find((c) => c.startsWith('kdb_entry=')) || '';
    assert(sessionSet, 'Expected kdb_session Set-Cookie');
    assert(entrySet, 'Expected kdb_entry Set-Cookie');
    assert(/HttpOnly/i.test(sessionSet), 'Cookie must be HttpOnly');
    assert(/SameSite=Lax/i.test(sessionSet), 'Cookie must be SameSite=Lax');
    assert(/Secure/i.test(sessionSet), 'Cookie must be Secure');
    assert(!/Max-Age=/i.test(sessionSet), 'kdb_session must be a browser session cookie (no Max-Age)');
    assert(/HttpOnly/i.test(entrySet) && /SameSite=Lax/i.test(entrySet) && /Secure/i.test(entrySet), 'kdb_entry must have HttpOnly/SameSite=Lax/Secure');
    assert(/Max-Age=30/i.test(entrySet), 'kdb_entry must have Max-Age=30');

    const cookiePair = extractCookiePair(sessionSet);
    const entryPair = extractCookiePair(entrySet);

    // First GET / with session + one-time entry cookie succeeds, sets no-store, and clears kdb_entry
    const authedRoot = await handleRequest(makeReq('/', { headers: { Cookie: cookiePair + '; ' + entryPair } }), envWithAssets);
    assert.strictEqual(authedRoot.status, 200);
    assert(/no-store/i.test(authedRoot.headers.get('cache-control') || ''), 'HTML load must send Cache-Control: no-store');
    const rootSetCookies = typeof authedRoot.headers.getSetCookie === 'function'
      ? authedRoot.headers.getSetCookie()
      : [authedRoot.headers.get('set-cookie') || ''];
    assert(rootSetCookies.some((c) => c.startsWith('kdb_entry=') && /Max-Age=0/i.test(c)), 'Expected kdb_entry to be cleared on GET /');

    // Reloading GET / with only kdb_session (no kdb_entry) redirects back to /unlock
    const reloadRoot = await handleRequest(makeReq('/', { headers: { Cookie: cookiePair } }), envWithAssets);
    assert.strictEqual(reloadRoot.status, 302);
    assert.strictEqual(reloadRoot.headers.get('location'), '/unlock');

    // Open dashboard API polling with kdb_session still works
    const authedApi = await handleRequest(makeReq('/api/activity', { headers: { Cookie: cookiePair } }), env);
    assert.strictEqual(authedApi.status, 200);

    // Tampered signature rejected
    const tampered = cookiePair.slice(0, -2) + (cookiePair.endsWith('AA') ? 'BB' : 'AA');
    const tamperedRes = await handleRequest(makeReq('/api/activity', { headers: { Cookie: tampered } }), env);
    assert.strictEqual(tamperedRes.status, 401);

    // Expired timestamp rejected
    const parts = cookiePair.split('=')[1].split('.');
    const expired = 'kdb_session=1000.' + parts[1] + '.' + parts[2];
    const expiredRes = await handleRequest(makeReq('/api/activity', { headers: { Cookie: expired } }), env);
    assert.strictEqual(expiredRes.status, 401);

    // Changing APP_PIN invalidates existing cookie
    const rotatedEnv = makeEnv({ APP_PIN: '9999' });
    const rotatedRes = await handleRequest(makeReq('/api/activity', { headers: { Cookie: cookiePair } }), rotatedEnv);
    assert.strictEqual(rotatedRes.status, 401);

    // Form-encoded unlock works too
    const formRes = await handleRequest(
      makeReq('/api/unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'pin=2468',
      }),
      env
    );
    assert.strictEqual(formRes.status, 302);
    assert.strictEqual(formRes.headers.get('location'), '/');
    assert(/HttpOnly/i.test(formRes.headers.get('set-cookie') || ''));

    // Alphanumeric access code works cleanly (uses dummy test value)
    const alphaEnv = makeEnv({ APP_PIN: 'deskcode123' });
    const alphaBad = await handleRequest(
      makeReq('/api/unlock', { method: 'POST', body: { pin: 'wrongcode' } }),
      alphaEnv
    );
    assert.strictEqual(alphaBad.status, 401);
    const alphaOk = await handleRequest(
      makeReq('/api/unlock', { method: 'POST', body: { pin: 'deskcode123' } }),
      alphaEnv
    );
    assert.strictEqual(alphaOk.status, 200);
    const alphaCookie = extractCookiePair(alphaOk.headers.get('set-cookie') || '');
    const alphaAuthed = await handleRequest(makeReq('/api/activity', { headers: { Cookie: alphaCookie } }), alphaEnv);
    assert.strictEqual(alphaAuthed.status, 200);
  });

  // 3. Unauthorized vs authorized /api/muse/* and /mcp (even while APP_PIN is set)
  await test('/api/muse/*, /api/laptop/heartbeat, /api/screentime/phone, and /mcp enforce Bearer MUSE_TOKEN', async () => {
    const env = makeEnv();
    const authHeader = { Authorization: 'Bearer ' + env.MUSE_TOKEN };
    const badHeader = { Authorization: 'Bearer wrong-token' };

    // /mcp/info requires auth when APP_PIN is set and lists all MCP tools with Bearer MUSE_TOKEN
    const unauthInfoRes = await handleRequest(makeReq('/mcp/info'), env);
    assert.strictEqual(unauthInfoRes.status, 401);
    const infoRes = await handleRequest(makeReq('/mcp/info', { headers: authHeader }), env);
    assert.strictEqual(infoRes.status, 200);
    const info = await infoRes.json();
    for (const toolName of [
      'push_kindle_notif',
      'clear_kindle_notif',
      'get_desk_status',
      'set_desk_mode',
      'clear_desk_mode',
      'push_phone_screentime',
      'manage_whatsapp_gc',
    ]) {
      assert(info.tools.includes(toolName), 'Missing MCP tool in /mcp/info: ' + toolName);
    }

    // Unauthorized checks
    for (const [p, m, b] of [
      ['/api/muse/status', 'GET', undefined],
      ['/api/muse/notif', 'POST', { message: 'Hello' }],
      ['/api/muse/notif', 'DELETE', undefined],
      ['/api/muse/mode', 'POST', { mode: 'focus' }],
      ['/api/muse/mode', 'DELETE', undefined],
      ['/api/laptop/heartbeat', 'POST', { mode: 'coding' }],
      ['/api/screentime/phone', 'POST', { totalMinutes: 40 }],
      ['/api/screentime/phone', 'DELETE', undefined],
      ['/mcp', 'POST', { jsonrpc: '2.0', id: 1, method: 'ping' }],
    ]) {
      const r1 = await handleRequest(makeReq(p, { method: m, body: b }), env);
      assert.strictEqual(r1.status, 401, p + ' ' + m + ' should be 401 without token');
      const r2 = await handleRequest(makeReq(p, { method: m, headers: badHeader, body: b }), env);
      assert.strictEqual(r2.status, 401, p + ' ' + m + ' should be 401 with bad token');
    }

    // Authorized /api/muse/status succeeds even with APP_PIN set
    const okStatus = await handleRequest(makeReq('/api/muse/status', { headers: authHeader }), env);
    assert.strictEqual(okStatus.status, 200);

    // Authorized /mcp tools/list returns all 8 tools
    const okMcp = await handleRequest(
      makeReq('/mcp', {
        method: 'POST',
        headers: authHeader,
        body: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      }),
      env
    );
    assert.strictEqual(okMcp.status, 200);
    const mcpJson = await okMcp.json();
    assert.strictEqual(mcpJson.result.tools.length, 15);

    // JSON null body returns 400 (never 500)
    const nullRes = await handleRequest(
      makeReq('/api/muse/notif', { method: 'POST', headers: authHeader, body: 'null' }),
      env
    );
    assert.strictEqual(nullRes.status, 400);
  });

  // 4. push_phone_screentime via /mcp + REST + status thresholds + /api/activity integration
  await test('push_phone_screentime works via MCP and REST with status thresholds', async () => {
    const env = makeEnv({ APP_PIN: '' });
    const authHeader = { Authorization: 'Bearer ' + env.MUSE_TOKEN };

    // Push via MCP (ok: 60 / 120 = 50%)
    const mcpRes = await handleRequest(
      makeReq('/mcp', {
        method: 'POST',
        headers: authHeader,
        body: {
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/call',
          params: {
            name: 'push_phone_screentime',
            arguments: {
              total_minutes: 60,
              limit_minutes: 120,
              top_apps: [
                { name: 'YouTube', minutes: 25 },
                { name: 'WhatsApp', minutes: 15 },
                'Instagram',
                'Maps',
                'Chrome',
                'ExtraSixthApp',
              ],
              source: 'StayFree',
            },
          },
        },
      }),
      env
    );
    assert.strictEqual(mcpRes.status, 200);
    const mcpPayload = JSON.parse((await mcpRes.json()).result.content[0].text);
    assert.strictEqual(mcpPayload.ok, true);
    assert.strictEqual(mcpPayload.phoneScreenTime.status, 'ok');
    assert.strictEqual(mcpPayload.phoneScreenTime.topApps.length, 5);
    assert.strictEqual(mcpPayload.phoneScreenTime.percentOfLimit, 50);

    // Visible in GET /api/activity and GET /api/screentime
    const act = await (await handleRequest(makeReq('/api/activity'), env)).json();
    assert.strictEqual(act.phoneScreenTime.totalMinutes, 60);
    const st = await (await handleRequest(makeReq('/api/screentime'), env)).json();
    assert.strictEqual(st.phone.status, 'ok');

    // near_limit (100 / 120 = 83%)
    const nearRes = await handleRequest(
      makeReq('/api/screentime/phone', {
        method: 'POST',
        headers: authHeader,
        body: { totalMinutes: 100, limitMinutes: 120 },
      }),
      env
    );
    assert.strictEqual((await nearRes.json()).phoneScreenTime.status, 'near_limit');

    // over_limit (135 / 120 = 113%)
    const overRes = await handleRequest(
      makeReq('/api/screentime/phone', {
        method: 'POST',
        headers: authHeader,
        body: { totalMinutes: 135, limitMinutes: 120 },
      }),
      env
    );
    assert.strictEqual((await overRes.json()).phoneScreenTime.status, 'over_limit');

    // Delete clears phone screen time
    const delRes = await handleRequest(
      makeReq('/api/screentime/phone', { method: 'DELETE', headers: authHeader }),
      env
    );
    assert.strictEqual(delRes.status, 200);
    const actAfter = await (await handleRequest(makeReq('/api/activity'), env)).json();
    assert.strictEqual(actAfter.phoneScreenTime, null);
  });

  // 5. Tagged push_kindle_notif, ?tag= clear, and multi-item brief feed (agent/muse/gemini)
  await test('Tagged push_kindle_notif, ?tag= clear, and /api/brief multi-item feed work cleanly', async () => {
    const env = makeEnv({ APP_PIN: '', GEMINI_API_KEY: '' });
    const authHeader = { Authorization: 'Bearer ' + env.MUSE_TOKEN };

    // Push tagged Muse notif via MCP
    await handleRequest(
      makeReq('/mcp', {
        method: 'POST',
        headers: authHeader,
        body: {
          jsonrpc: '2.0',
          id: 3,
          method: 'tools/call',
          params: {
            name: 'push_kindle_notif',
            arguments: {
              message: 'Lecture moved to Room 302. Check Outlook for details.',
              source: 'Outlook',
              tag: 'outlook-1',
              priority: 'high',
            },
          },
        },
      }),
      env
    );

    // Push tagged Agent notif via REST
    await handleRequest(
      makeReq('/api/muse/notif', {
        method: 'POST',
        headers: authHeader,
        body: {
          message: 'Build passed. All unit tests green.',
          source: 'Agent',
          tag: 'agent-run-1',
        },
      }),
      env
    );

    // Verify Action Board feed contains muse and agent (NOT gemini), while focusBrief is top-level
    const brief = await (await handleRequest(makeReq('/api/brief'), env)).json();
    const kinds = brief.feed.map((c) => c.kind);
    assert(kinds.includes('muse'), 'Expected muse card in feed');
    assert(!kinds.includes('gemini'), 'Gemini focus brief must NOT be in feed');
    assert(kinds.includes('agent'), 'Expected agent card in feed');
    assert(brief.focusBrief && typeof brief.focusBrief.text === 'string' && brief.focusBrief.text.length > 0, 'Expected top-level focusBrief');
    assert.strictEqual(brief.feed[0].kind, 'muse', 'High-priority Muse card should sort first');

    // Clear ONLY tag=agent-run-1
    const delTagRes = await handleRequest(
      makeReq('/api/muse/notif?tag=agent-run-1', { method: 'DELETE', headers: authHeader }),
      env
    );
    const delTagJson = await delTagRes.json();
    assert.strictEqual(delTagJson.removedCount, 1);
    assert.strictEqual(delTagJson.remaining, 1);

    const briefAfter = await (await handleRequest(makeReq('/api/brief?refresh=1'), env)).json();
    const kindsAfter = briefAfter.feed.map((c) => c.kind);
    assert(kindsAfter.includes('muse'), 'Muse card should remain');
    assert(!kindsAfter.includes('agent'), 'Agent card should be removed');

    // ?clear=1 empties feed
    const cleared = await (await handleRequest(makeReq('/api/brief', { method: 'POST', body: { action: 'clear' } }), env)).json();
    assert.strictEqual(cleared.cleared, true);
    assert.strictEqual(cleared.feed.length, 0);
  });

  // 6. Heartbeat & LAPTOP OFF expiry
  await test('Heartbeat transitions cleanly from LAPTOP OFF -> LIVE -> LAPTOP OFF after 2 min', async () => {
    const env = makeEnv({ APP_PIN: '' });
    const authHeader = { Authorization: 'Bearer ' + env.MUSE_TOKEN };

    // Initially LAPTOP OFF
    const initial = await (await handleRequest(makeReq('/api/activity'), env)).json();
    assert.strictEqual(initial.source, 'LAPTOP OFF');
    assert.strictEqual(initial.live, false);

    // Push fresh heartbeat
    const hbRes = await handleRequest(
      makeReq('/api/laptop/heartbeat', {
        method: 'POST',
        headers: authHeader,
        body: {
          mode: 'coding',
          label: 'Coding',
          app: 'worker.js',
          streakSeconds: 120,
          todayFocusSeconds: 1800,
          live: true,
        },
      }),
      env
    );
    assert.strictEqual(hbRes.status, 200);

    const live = await (await handleRequest(makeReq('/api/activity'), env)).json();
    assert.strictEqual(live.source, 'LIVE');
    assert.strictEqual(live.mode, 'coding');
    assert.strictEqual(live.app, 'worker.js');
    assert.strictEqual(live.live, true);

    // Simulate > 2 min expiry by moving Date.now forward
    const realNow = Date.now;
    try {
      Date.now = () => realNow() + 2 * 60 * 1000 + 5000;
      const expired = await (await handleRequest(makeReq('/api/activity'), env)).json();
      assert.strictEqual(expired.source, 'LAPTOP OFF');
      assert.strictEqual(expired.live, false);
    } finally {
      Date.now = realNow;
    }

    // Muse mode override wins over LAPTOP OFF
    await handleRequest(
      makeReq('/api/muse/mode', {
        method: 'POST',
        headers: authHeader,
        body: { mode: 'prayer', label: 'Prayer Break', detail: 'Stepped away', ttlMinutes: 30 },
      }),
      env
    );
    const overridden = await (await handleRequest(makeReq('/api/activity'), env)).json();
    assert.strictEqual(overridden.source, 'MUSE');
    assert.strictEqual(overridden.mode, 'prayer');
  });

  // 7. Prayer timings privacy (never SWIC / South Woodford) + Weather hourly labels + Calendar ICS
  await test('Prayer timings scrub upstream names, weather includes hourly label, calendar parses ICS', async () => {
    const env = makeEnv({ APP_PIN: '' });

    // Offline/mocked fetch for prayer & weather
    const realFetch = global.fetch;
    try {
      global.fetch = async (url) => {
        if (String(url).includes('open-meteo')) {
          return new Response(
            JSON.stringify({
              current: { time: '2026-12-31T10:00', temperature_2m: 8, apparent_temperature: 5, relative_humidity_2m: 70, weather_code: 3, wind_speed_10m: 12 },
              hourly: {
                time: ['2026-12-31T10:00', '2026-12-31T11:00', '2026-12-31T12:00'],
                temperature_2m: [8, 9, 10],
                weather_code: [3, 0, 61],
                precipitation_probability: [10, 0, 65],
              },
              daily: { temperature_2m_max: [10], temperature_2m_min: [4], sunset: ['2026-12-31T16:00'] },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        throw new Error('simulated offline ' + env.GEMINI_API_KEY + ' ' + env.MUSE_TOKEN);
      };

      const prayerText = await (await handleRequest(makeReq('/api/prayer-times'), env)).text();
      const prayerJson = JSON.parse(prayerText);
      assert.strictEqual(prayerJson.title, 'Prayer Timings');
      assert(!/SWIC/i.test(prayerText), 'Prayer response leaked SWIC');
      assert(!/South Woodford/i.test(prayerText), 'Prayer response leaked South Woodford');
      assert(!prayerText.includes(env.MUSE_TOKEN), 'Response leaked MUSE_TOKEN');
      assert(!prayerText.includes(env.GEMINI_API_KEY), 'Response leaked GEMINI_API_KEY');

      const parsedJumuah = parsePrayerHtml(
        "Dec 31, 2026 22 Rajab 1448 06:26 06:35 08:03 -- 12:09 13:00 13:46 14:15 16:04 16:09 17:42 19:30 Jumuah 1st Jama'ah 12:30 South Woodford Islamic Centre Jumuah 2nd Jama'ah 13:20 SWIC",
        { month: 12, day: 31, year: 2026, dateLabel: 'Dec 31, 2026' }
      );
      assert(parsedJumuah, 'Expected parsed prayer HTML');
      assert(!/SWIC|South Woodford/i.test(parsedJumuah.jumuah.join(' ')), 'Parsed Jumuah leaked upstream name');

      const wx = await (await handleRequest(makeReq('/api/weather'), env)).json();
      assert(Array.isArray(wx.hourly) && wx.hourly.length > 0);
      assert(typeof wx.hourly[0].label === 'string' && wx.hourly[0].label.length > 0, 'Expected hourly.label');

      // Worldwide Aladhan default when PRAYER_SOURCE_URL is blank
      const worldEnv = makeEnv({ APP_PIN: '', PRAYER_SOURCE_URL: '', PRAYER_CITY: 'Toronto', PRAYER_COUNTRY: 'Canada', PRAYER_METHOD: '2' });
      let seenAladhanUrl = '';
      global.fetch = async (url) => {
        seenAladhanUrl = String(url);
        return new Response(
          JSON.stringify({
            data: {
              timings: { Fajr: '06:10', Sunrise: '07:45', Dhuhr: '12:20', Asr: '14:30', Maghrib: '16:50', Isha: '18:20' },
              date: { hijri: { day: '22', month: { en: 'Rajab' }, year: '1448' } },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      };
      const worldPrayer = await (await handleRequest(makeReq('/api/prayer-times'), worldEnv)).json();
      assert(seenAladhanUrl.includes('city=Toronto') && seenAladhanUrl.includes('country=Canada') && seenAladhanUrl.includes('method=2'));
      assert.strictEqual(worldPrayer.source, 'ALADHAN');
    } finally {
      global.fetch = realFetch;
    }

    // Calendar ICS parsing + demo fallback
    const evs = parseIcsEvents([
      'BEGIN:VEVENT',
      'SUMMARY:Control Systems Lecture',
      'LOCATION:Room 101',
      'DTSTART:20261231T090000Z',
      'DTEND:20261231T103000Z',
      'END:VEVENT',
    ].join('\r\n'));
    assert.strictEqual(evs.length, 1);
    assert.strictEqual(evs[0].summary, 'Control Systems Lecture');

    const emptyCal = await (await handleRequest(makeReq('/api/calendar'), env)).json();
    assert.strictEqual(emptyCal.demo, false);
    assert.strictEqual(emptyCal.unavailable, true);
    assert(Array.isArray(emptyCal.events) && emptyCal.events.length === 0);
    assert.strictEqual(typeof emptyCal.freeGapMins, 'number');
  });

  // 8. Hourly Screen Time parity & empty-string totalMinutes rejection
  await test('Screen Time API enforces non-empty totalMinutes and returns hourlyGraph with laptop + phone buckets', async () => {
    const env = makeEnv({ APP_PIN: '' });
    const authHeader = { Authorization: 'Bearer ' + env.MUSE_TOKEN };

    const emptyTotalRes = await handleRequest(
      makeReq('/api/screentime/phone', {
        method: 'POST',
        headers: authHeader,
        body: { totalMinutes: '' },
      }),
      env
    );
    assert.strictEqual(emptyTotalRes.status, 400);

    const hbRes = await handleRequest(
      makeReq('/api/laptop/heartbeat', {
        method: 'POST',
        headers: authHeader,
        body: {
          mode: 'coding',
          label: 'CODING',
          app: 'VS Code',
          todayFocusSeconds: 7200,
          hourly: [
            { hour: '09:00', minutes: 45 },
            { hour: '10:00', minutes: 30 },
          ],
        },
      }),
      env
    );
    assert.strictEqual(hbRes.status, 200);

    const phoneRes = await handleRequest(
      makeReq('/api/screentime/phone', {
        method: 'POST',
        headers: authHeader,
        body: {
          totalMinutes: 55,
          topApps: [{ name: 'Instagram', minutes: 25 }],
          hourly: [
            { hour: '09:00', minutes: 15 },
            { hour: '12:00', minutes: 40 },
          ],
        },
      }),
      env
    );
    assert.strictEqual(phoneRes.status, 200);

    const stRes = await handleRequest(makeReq('/api/screentime'), env);
    assert.strictEqual(stRes.status, 200);
    const st = await stRes.json();
    assert.strictEqual(st.laptop.todayFocusMinutes, 120);
    assert(Array.isArray(st.laptop.hourly) && st.laptop.hourly.length === 2);
    assert(st.phone && Array.isArray(st.phone.hourly) && st.phone.hourly.length === 2);
    assert.deepStrictEqual(st.phoneScreenTime, st.phone);
    assert(Array.isArray(st.hourlyGraph) && st.hourlyGraph.length === 24);
    assert.strictEqual(st.hourlyGraph[0].hour, '00:00');
    assert.strictEqual(st.hourlyGraph[23].hour, '23:00');

    const h09 = st.hourlyGraph.find((x) => x.hour === '09:00');
    const h12 = st.hourlyGraph.find((x) => x.hour === '12:00');
    assert.deepStrictEqual(h09, { hour: '09:00', laptopMinutes: 45, phoneMinutes: 15, totalMinutes: 60 });
    assert.deepStrictEqual(h12, { hour: '12:00', laptopMinutes: 0, phoneMinutes: 40, totalMinutes: 40 });
  });

  // 9. /api/muse/notif accepts up to 8 KB payload with summarizeContext and returns 200 immediately
  await test('/api/muse/notif accepts 8 KB summarizeContext payload and triggers non-blocking waitUntil', async () => {
    const env = makeEnv({ APP_PIN: '', GEMINI_API_KEY: 'test-key-waituntil' });
    const authHeader = { Authorization: 'Bearer ' + env.MUSE_TOKEN };
    const waitUntilPromises = [];
    const ctx = { waitUntil: (p) => waitUntilPromises.push(p) };
    const bigContext = 'Step completed. '.repeat(200); // ~3.2 KB, under 8 KB

    const realFetch = global.fetch;
    try {
      global.fetch = async () => new Response(JSON.stringify({ error: { message: 'mocked' } }), { status: 500 });
      const res = await handleRequest(
        makeReq('/api/muse/notif', {
          method: 'POST',
          headers: authHeader,
          body: {
            message: 'Ready for input in repo. Check test output.',
            source: 'Antigravity · Ready',
            priority: 'high',
            tag: 'agent:ctx-test',
            summarizeHeadline: 'Ready for input in repo',
            summarizeProject: 'repo',
            summarizeContext: bigContext,
          },
        }),
        env,
        ctx
      );
      assert.strictEqual(res.status, 200);
      assert.strictEqual(waitUntilPromises.length, 1);
      await Promise.all(waitUntilPromises);
    } finally {
      global.fetch = realFetch;
    }
  });

  // 10. Direct StayFree split: windows -> laptop, android/ios -> phone/mobile (never leaks secret URL)
  await test('STAYFREE_MCP_URL splits windows to laptop and android/ios to phone & tablet', async () => {
    const sfSecretUrl = 'https://stayfree-test.workers.dev/mcp/super-secret-stayfree-123';
    const env = makeEnv({ APP_PIN: '', STAYFREE_MCP_URL: sfSecretUrl });
    const realFetch = global.fetch;
    try {
      global.fetch = async (url, opts) => {
        assert.strictEqual(String(url), sfSecretUrl);
        const body = JSON.parse(opts.body);
        const plat = body.params && body.params.arguments && body.params.arguments.platform;
        if (plat === 'windows') {
          return new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              id: 1,
              result: {
                content: [{
                  type: 'text',
                  text: JSON.stringify({
                    total: { minutes: 185 },
                    by_hour_of_day: [{ hour: 1, minutes: 60 }, { hour: 2, minutes: 45 }],
                    top_apps: [{ app: 'Antigravity', minutes: 120 }, { app: 'Microsoft Edge', minutes: 65 }],
                  }),
                }],
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (plat === 'android') {
          return new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              id: 1,
              result: {
                content: [{
                  type: 'text',
                  text: JSON.stringify({
                    total: { minutes: 25 },
                    by_hour_of_day: [{ hour: 2, minutes: 15 }, { hour: 3, minutes: 10 }],
                    top_apps: [{ app: 'YouTube', minutes: 25 }],
                  }),
                }],
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            result: { content: [{ type: 'text', text: JSON.stringify({ total: { minutes: 0 }, by_hour_of_day: [], top_apps: [] }) }] },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      };

      const stText = await (await handleRequest(makeReq('/api/screentime?refresh=1'), env)).text();
      assert(!stText.includes(sfSecretUrl), 'Response leaked STAYFREE_MCP_URL');
      const st = JSON.parse(stText);
      assert.strictEqual(st.stayfreeActive, true);
      assert.strictEqual(st.laptop.source, 'StayFree');
      assert.strictEqual(st.laptop.todayFocusMinutes, 185);
      assert.strictEqual(st.laptop.topApps[0].name, 'Antigravity');
      assert.strictEqual(st.phone.totalMinutes, 25);
      assert.strictEqual(st.phone.topApps[0].name, 'YouTube');
      assert.deepStrictEqual(st.mobile, st.phone);

      const h02 = st.hourlyGraph.find((x) => x.hour === '02:00');
      assert.deepStrictEqual(h02, { hour: '02:00', laptopMinutes: 45, phoneMinutes: 15, totalMinutes: 60 });

      // /api/activity reflects StayFree's laptop total in todayFocusSeconds
      const act = await (await handleRequest(makeReq('/api/activity'), env)).json();
      assert.strictEqual(act.todayFocusSeconds, 185 * 60);
    } finally {
      global.fetch = realFetch;
    }
  });

  // 11. Priority ordering (4 tiers + newest first), cap 20, focusBrief separation, ?dismiss=, and MCP descriptions
  await test('Action Board priority ordering, cap 20, focusBrief separation, ?dismiss=, and MCP tagging guidance', async () => {
    const env = makeEnv({ APP_PIN: '', GEMINI_API_KEY: '' });
    const authHeader = { Authorization: 'Bearer ' + env.MUSE_TOKEN };

    // Verify MCP tool descriptions mention wa:<contact>, mail:<thread>, and clear_kindle_notif(tag=...)
    const listRes = await handleRequest(
      makeReq('/mcp', {
        method: 'POST',
        headers: authHeader,
        body: { jsonrpc: '2.0', id: 10, method: 'tools/list' },
      }),
      env
    );
    const tools = (await listRes.json()).result.tools;
    const pushTool = tools.find((t) => t.name === 'push_kindle_notif');
    const clearTool = tools.find((t) => t.name === 'clear_kindle_notif');
    assert(/wa:<contact>/.test(pushTool.description) && /mail:<thread>/.test(pushTool.description), 'push_kindle_notif should document wa:/mail: tags');
    assert(/clear_kindle_notif/.test(pushTool.description), 'push_kindle_notif should tell Muse to call clear_kindle_notif');
    assert(/wa:<contact>/.test(clearTool.description) && /mail:<thread>/.test(clearTool.description), 'clear_kindle_notif should document wa:/mail: tags');

    // Push notifications across all 4 tiers with controlled timestamps
    const realNow = Date.now;
    let t = 1798720000000;
    try {
      const push = async (body) => {
        t += 1000;
        Date.now = () => t;
        const r = await handleRequest(makeReq('/api/muse/notif', { method: 'POST', headers: authHeader, body }), env);
        assert.strictEqual(r.status, 200);
        return (await r.json()).notif;
      };

      const agReadyOld = await push({ message: 'Old ready message.', source: 'Antigravity · Ready', tag: 'ag-ready-1' });
      const agInputOld = await push({ message: 'Old input needed.', source: 'Antigravity · Input', tag: 'ag-input-1' });
      const museNormOld = await push({ message: 'Normal WhatsApp old.', source: 'WhatsApp', tag: 'wa:alice', priority: 'normal' });
      const museHighOld = await push({ message: 'Urgent mail old.', source: 'Outlook', tag: 'mail:t1', priority: 'high' });
      const agReadyNew = await push({ message: 'New ready message.', source: 'Antigravity · Ready', tag: 'ag-ready-2' });
      const agInputNew = await push({ message: 'New input needed.', source: 'Antigravity · Input', tag: 'ag-input-2' });
      const museNormNew = await push({ message: 'Normal WhatsApp new.', source: 'WhatsApp', tag: 'wa:bob', priority: 'normal' });
      const museHighNew = await push({ message: 'Urgent mail new.', source: 'Outlook', tag: 'mail:t2', priority: 'high' });

      const brief = await (await handleRequest(makeReq('/api/brief'), env)).json();
      assert.strictEqual(brief.feed.length, 8);
      assert(brief.feed.every((c) => c.kind !== 'gemini'), 'feed must not contain gemini card');
      assert(brief.focusBrief && typeof brief.focusBrief.headline === 'string' && typeof brief.focusBrief.body === 'string' && typeof brief.focusBrief.time === 'string');

      assert.deepStrictEqual(
        brief.feed.map((c) => c.id),
        [
          museHighNew.id,
          museHighOld.id,
          museNormNew.id,
          museNormOld.id,
          agInputNew.id,
          agInputOld.id,
          agReadyNew.id,
          agReadyOld.id,
        ],
        'Expected strict tier ordering with newest first inside each tier'
      );

      // Dismiss by id
      const afterId = await (await handleRequest(makeReq('/api/brief', { method: 'POST', body: { action: 'dismiss', id: museHighNew.id } }), env)).json();
      assert.strictEqual(afterId.feed.length, 7);
      assert(!afterId.feed.some((c) => c.id === museHighNew.id));

      // Dismiss by tag
      const afterTag = await (await handleRequest(makeReq('/api/brief', { method: 'POST', body: { action: 'dismiss', id: 'wa:bob' } }), env)).json();
      assert.strictEqual(afterTag.feed.length, 6);
      assert(!afterTag.feed.some((c) => c.tag === 'wa:bob'));

      // Verify cap is 20 (push 16 more -> total 22 attempted -> capped at 20)
      for (let i = 0; i < 16; i++) {
        await push({ message: 'Bulk item ' + i, source: 'WhatsApp', tag: 'wa:bulk-' + i });
      }
      const capped = await (await handleRequest(makeReq('/api/brief'), env)).json();
      assert.strictEqual(capped.feed.length, 20, 'Cap must be 20 active notifications');
    } finally {
      Date.now = realNow;
    }
  });

  // 12. Gemini auto-prune DONE vs ACTION: update in refineAgentNotifWithGemini
  await test('refineAgentNotifWithGemini prunes DONE replies and strips ACTION: prefix cleanly', async () => {
    const env = makeEnv({ APP_PIN: '', GEMINI_API_KEY: 'test-gemini-triage-key' });
    const authHeader = { Authorization: 'Bearer ' + env.MUSE_TOKEN };
    const realFetch = global.fetch;

    try {
      let seenSysInstr = '';
      // Case 1: DONE removes the notification
      global.fetch = async (url, opts) => {
        const reqBody = JSON.parse(opts.body);
        seenSysInstr = reqBody.system_instruction || '';
        return new Response(JSON.stringify({ output_text: 'DONE' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      };

      const waitDone = [];
      const r1 = await handleRequest(
        makeReq('/api/muse/notif', {
          method: 'POST',
          headers: authHeader,
          body: {
            message: 'Finished formatting. No reply needed.',
            source: 'Antigravity · Ready',
            tag: 'agent:done-case',
            summarizeHeadline: 'Finished formatting',
            summarizeProject: 'repo',
            summarizeContext: 'All formatting complete. Nothing else needed.',
          },
        }),
        env,
        { waitUntil: (p) => waitDone.push(p) }
      );
      const doneId = (await r1.json()).notif.id;
      await Promise.all(waitDone);
      assert(seenSysInstr.includes('output ONLY: DONE'), 'Expected triage DONE system instruction');

      const briefAfterDone = await (await handleRequest(makeReq('/api/brief'), env)).json();
      assert(!briefAfterDone.feed.some((c) => c.id === doneId), 'DONE notification must be auto-pruned');

      // Case 2: ACTION: strips prefix and updates body/message in place
      global.fetch = async () =>
        new Response(JSON.stringify({ output_text: 'ACTION: Confirm whether to merge the PR into main.' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });

      const waitAction = [];
      const r2 = await handleRequest(
        makeReq('/api/muse/notif', {
          method: 'POST',
          headers: authHeader,
          body: {
            message: 'Waiting for input on PR.',
            source: 'Antigravity · Input',
            tag: 'agent:action-case',
            summarizeHeadline: 'Waiting for input',
            summarizeProject: 'repo',
            summarizeContext: 'Should I merge the PR into main now?',
          },
        }),
        env,
        { waitUntil: (p) => waitAction.push(p) }
      );
      const actionId = (await r2.json()).notif.id;
      await Promise.all(waitAction);

      const briefAfterAction = await (await handleRequest(makeReq('/api/brief'), env)).json();
      const updated = briefAfterAction.feed.find((c) => c.id === actionId);
      assert(updated, 'ACTION notification should remain active');
      assert.strictEqual(updated.body, 'Confirm whether to merge the PR into main.');
      assert(!/^ACTION:/i.test(updated.body), 'ACTION: prefix must be stripped');
      assert.strictEqual(updated.message, 'Waiting for input. Confirm whether to merge the PR into main.');
    } finally {
      global.fetch = realFetch;
    }
  });

  // 13. Calendar ?date=YYYY-MM-DD, full-day 00:00-23:59, raw VEVENT caching, clamping, zero URLs
  await test('Calendar ?date= caches raw VEVENTs across days, keeps 00:00-23:59 events, clamps ±30d, and leaks zero URLs', async () => {
    const secretCalUrl = 'https://private-cal.example.com/secret-token-xyz/feed.ics';
    const env = makeEnv({ APP_PIN: '', CALENDAR_ICS_URLS: secretCalUrl });
    const realFetch = global.fetch;

    const todayKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
    const [ty, tm, td] = todayKey.split('-').map(Number);
    const fmtCompact = (offset) => {
      const dt = new Date(Date.UTC(ty, tm - 1, td + offset));
      return (
        dt.getUTCFullYear() +
        String(dt.getUTCMonth() + 1).padStart(2, '0') +
        String(dt.getUTCDate()).padStart(2, '0')
      );
    };
    const fmtKey = (offset) => {
      const dt = new Date(Date.UTC(ty, tm - 1, td + offset));
      return (
        dt.getUTCFullYear() +
        '-' +
        String(dt.getUTCMonth() + 1).padStart(2, '0') +
        '-' +
        String(dt.getUTCDate()).padStart(2, '0')
      );
    };

    const yestCompact = fmtCompact(-1);
    const todayCompact = fmtCompact(0);
    const tomCompact = fmtCompact(1);
    const yestKey = fmtKey(-1);
    const tomKey = fmtKey(1);
    const maxPlusKey = fmtKey(30);
    const maxMinusKey = fmtKey(-30);

    let fetchCount = 0;
    const sampleIcs = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'SUMMARY:Early Fajr Study',
      'DTSTART:' + todayCompact + 'T063000',
      'DTEND:' + todayCompact + 'T071500',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'SUMMARY:Late Night Review',
      'DTSTART:' + todayCompact + 'T221500',
      'DTEND:' + todayCompact + 'T233000',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'SUMMARY:Yesterday Seminar',
      'DTSTART:' + yestCompact + 'T140000',
      'DTEND:' + yestCompact + 'T150000',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'SUMMARY:Tomorrow Lab',
      'DTSTART:' + tomCompact + 'T050000',
      'DTEND:' + tomCompact + 'T060000',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    try {
      global.fetch = async (u) => {
        fetchCount += 1;
        assert.strictEqual(String(u), secretCalUrl);
        return new Response(sampleIcs, { status: 200, headers: { 'Content-Type': 'text/calendar' } });
      };

      const rTodayText = await (await handleRequest(makeReq('/api/calendar'), env)).text();
      assert(!rTodayText.includes('private-cal.example.com') && !rTodayText.includes('secret-token-xyz'), 'Must never leak calendar URL');
      const rToday = JSON.parse(rTodayText);
      assert.strictEqual(rToday.dateKey, todayKey);
      assert.strictEqual(rToday.isToday, true);
      assert(/^[A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2}$/.test(rToday.dateLabel), 'Expected dateLabel like Thu, Dec 31');
      assert.deepStrictEqual(rToday.feedStats, { loaded: 1, failed: 0 });
      assert.strictEqual(rToday.events.length, 2, 'Full day must keep 06:30 and 22:15 events');
      assert.strictEqual(rToday.events[0].time, '06:30');
      assert.strictEqual(rToday.events[1].time, '22:15');

      // Day flip hits cached raw VEVENTs (fetchCount remains 1!)
      const rYest = await (await handleRequest(makeReq('/api/calendar?date=' + yestKey), env)).json();
      assert.strictEqual(rYest.dateKey, yestKey);
      assert.strictEqual(rYest.isToday, false);
      assert.strictEqual(rYest.events.length, 1);
      assert.strictEqual(rYest.events[0].title, 'Yesterday Seminar');

      const rTom = await (await handleRequest(makeReq('/api/calendar?date=' + tomKey), env)).json();
      assert.strictEqual(rTom.dateKey, tomKey);
      assert.strictEqual(rTom.isToday, false);
      assert.strictEqual(rTom.events.length, 1);
      assert.strictEqual(rTom.events[0].time, '05:00');
      assert.strictEqual(fetchCount, 1, 'Expected raw VEVENT cache hit across different dates');

      // Clamp ±30 days
      const rFarFuture = await (await handleRequest(makeReq('/api/calendar?date=2099-01-01'), env)).json();
      assert.strictEqual(rFarFuture.dateKey, maxPlusKey);
      const rFarPast = await (await handleRequest(makeReq('/api/calendar?date=2000-01-01'), env)).json();
      assert.strictEqual(rFarPast.dateKey, maxMinusKey);

      // Multi-day all-day span (RFC 5545 exclusive DTEND) + YEARLY recurrence
      const allDayIcs = [
        'BEGIN:VCALENDAR',
        'BEGIN:VEVENT',
        'SUMMARY:Multi-Day Holiday',
        'DTSTART;VALUE=DATE:20261230',
        'DTEND;VALUE=DATE:20270102',
        'END:VEVENT',
        'BEGIN:VEVENT',
        'SUMMARY:Annual Birthday',
        'DTSTART;VALUE=DATE:20050101',
        'RRULE:FREQ=YEARLY',
        'END:VEVENT',
        'END:VCALENDAR',
      ].join('\r\n');
      const parsedCal = parseIcsEvents(allDayIcs);
      const multiEv = parsedCal.find((e) => e.summary === 'Multi-Day Holiday');
      const bdayEv = parsedCal.find((e) => e.summary === 'Annual Birthday');
      const mkDay = (y, m, d) => ({ year: y, month: m, day: d, dateKey: y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0') });
      assert(worker.eventOccursOnDay(multiEv, mkDay(2026, 12, 30), 'Europe/London'));
      assert(worker.eventOccursOnDay(multiEv, mkDay(2026, 12, 31), 'Europe/London'));
      assert(worker.eventOccursOnDay(multiEv, mkDay(2027, 1, 1), 'Europe/London'));
      assert.strictEqual(worker.eventOccursOnDay(multiEv, mkDay(2027, 1, 2), 'Europe/London'), null);
      assert(worker.eventOccursOnDay(bdayEv, mkDay(2027, 1, 1), 'Europe/London'));
      assert.strictEqual(worker.eventOccursOnDay(bdayEv, mkDay(2027, 1, 2), 'Europe/London'), null);
    } finally {
      global.fetch = realFetch;
    }
  });

  // 14. Screen Time ?date=YYYY-MM-DD forwarding start_date/end_date via STAYFREE_SERVICE, clamping, no heartbeat bleed, 24h hourlyGraph
  await test('Screen Time ?date= forwards start_date/end_date via STAYFREE_SERVICE, avoids heartbeat bleed, and emits 24h graph', async () => {
    const sfSecretUrl = 'https://stayfree-service.internal/mcp';
    const seenCalls = [];
    const todayKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
    const [ty, tm, td] = todayKey.split('-').map(Number);
    const fmtKey = (offset) => {
      const dt = new Date(Date.UTC(ty, tm - 1, td + offset));
      return (
        dt.getUTCFullYear() +
        '-' +
        String(dt.getUTCMonth() + 1).padStart(2, '0') +
        '-' +
        String(dt.getUTCDate()).padStart(2, '0')
      );
    };
    const yestKey = fmtKey(-1);
    const oldestKey = fmtKey(-92);

    const env = makeEnv({
      APP_PIN: '',
      STAYFREE_MCP_URL: sfSecretUrl,
      STAYFREE_SERVICE: {
        fetch: async (req) => {
          const body = await req.json();
          const args = body.params && body.params.arguments;
          seenCalls.push(args);
          if (args.platform === 'windows' && args.start_date === yestKey) {
            return new Response(
              JSON.stringify({
                jsonrpc: '2.0',
                id: 1,
                result: {
                  content: [{
                    type: 'text',
                    text: JSON.stringify({
                      total: { minutes: 95 },
                      by_hour_of_day: [{ hour: 0, minutes: 20 }, { hour: 23, minutes: 15 }],
                      top_apps: [{ app: 'Terminal', minutes: 95 }],
                    }),
                  }],
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } }
            );
          }
          return new Response(
            JSON.stringify({
              jsonrpc: '2.0',
              id: 1,
              result: {
                content: [{ type: 'text', text: JSON.stringify({ total: { minutes: 0 }, by_hour_of_day: [], top_apps: [] }) }],
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        },
      },
    });
    const authHeader = { Authorization: 'Bearer ' + env.MUSE_TOKEN };

    // Seed today's laptop heartbeat (must NOT bleed onto yesterday!)
    await handleRequest(
      makeReq('/api/laptop/heartbeat', {
        method: 'POST',
        headers: authHeader,
        body: { mode: 'coding', label: 'CODING', app: 'VS Code', todayFocusSeconds: 5400, hourly: [{ hour: '10:00', minutes: 50 }] },
      }),
      env
    );

    const stYest = await (await handleRequest(makeReq('/api/screentime?date=' + yestKey), env)).json();
    assert.strictEqual(stYest.dateKey, yestKey);
    assert.strictEqual(stYest.isToday, false);
    assert(/^[A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2}$/.test(stYest.dateLabel));
    assert.strictEqual(stYest.stayfreeActive, true);
    assert.strictEqual(stYest.laptop.todayFocusMinutes, 95);
    assert.strictEqual(stYest.hourlyGraph.length, 24);
    assert.strictEqual(stYest.hourlyGraph[0].laptopMinutes, 20);
    assert.strictEqual(stYest.hourlyGraph[10].laptopMinutes, 0, 'Today heartbeat must not bleed onto past day');
    assert.strictEqual(stYest.hourlyGraph[23].laptopMinutes, 15);
    assert.strictEqual(seenCalls.length, 3);
    for (const c of seenCalls) {
      assert.strictEqual(c.start_date, yestKey);
      assert.strictEqual(c.end_date, yestKey);
    }

    // Cached per dateKey: repeating same date doesn't call STAYFREE_SERVICE again
    await handleRequest(makeReq('/api/screentime?date=' + yestKey), env);
    assert.strictEqual(seenCalls.length, 3, 'Expected per-date StayFree cache hit');

    // Clamp future -> today, >92d ago -> 92d ago
    const stFuture = await (await handleRequest(makeReq('/api/screentime?date=2099-12-31'), env)).json();
    assert.strictEqual(stFuture.dateKey, todayKey);
    assert.strictEqual(stFuture.isToday, true);

    const stOld = await (await handleRequest(makeReq('/api/screentime?date=2000-01-01'), env)).json();
    assert.strictEqual(stOld.dateKey, oldestKey);
    assert.strictEqual(stOld.isToday, false);
  });

  // 15. Past day with StayFree unavailable does NOT bleed today's laptop heartbeat or manual phone screen time
  await test('Screen Time past day without StayFree returns zero laptop & null phone (no today bleed)', async () => {
    const env = makeEnv({ APP_PIN: '' });
    const authHeader = { Authorization: 'Bearer ' + env.MUSE_TOKEN };
    const todayKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
    const [ty, tm, td] = todayKey.split('-').map(Number);
    const dt = new Date(Date.UTC(ty, tm - 1, td - 2));
    const pastKey = dt.getUTCFullYear() + '-' + String(dt.getUTCMonth() + 1).padStart(2, '0') + '-' + String(dt.getUTCDate()).padStart(2, '0');

    await handleRequest(
      makeReq('/api/laptop/heartbeat', {
        method: 'POST',
        headers: authHeader,
        body: { mode: 'coding', label: 'CODING', app: 'VS Code', todayFocusSeconds: 7200, hourly: [{ hour: '09:00', minutes: 45 }] },
      }),
      env
    );
    await handleRequest(
      makeReq('/api/screentime/phone', {
        method: 'POST',
        headers: authHeader,
        body: { totalMinutes: 80, hourly: [{ hour: '09:00', minutes: 20 }] },
      }),
      env
    );

    const stPast = await (await handleRequest(makeReq('/api/screentime?date=' + pastKey), env)).json();
    assert.strictEqual(stPast.dateKey, pastKey);
    assert.strictEqual(stPast.isToday, false);
    assert.strictEqual(stPast.laptop.todayFocusMinutes, 0);
    assert.strictEqual(stPast.phone, null);
    assert.strictEqual(stPast.mobile, null);
    assert.strictEqual(stPast.hourlyGraph.length, 24);
    assert.strictEqual(stPast.hourlyGraph[9].totalMinutes, 0);
  });

  // 16. GET /api/live combines activity + brief and DeskStateDO gives strongly-consistent atomic state
  await test('DeskStateDO gives strongly-consistent atomic push, dismiss, DONE prune, heartbeat, and /api/live', async () => {
    const DeskStateDO = worker.DeskStateDO;
    const store = new Map();
    const doInstance = new DeskStateDO({
      storage: {
        async get(k) { return store.has(k) ? JSON.parse(JSON.stringify(store.get(k))) : undefined; },
        async put(k, v) { store.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { store.delete(k); },
      },
    });
    const doStub = { fetch: (req) => doInstance.fetch(req) };
    const env = makeEnv({
      APP_PIN: '',
      GEMINI_API_KEY: '',
      DESK_STATE: {
        idFromName: () => 'global-id',
        get: () => doStub,
      },
    });
    const authHeader = { Authorization: 'Bearer ' + env.MUSE_TOKEN };

    const hb = await (await handleRequest(
      makeReq('/api/laptop/heartbeat', {
        method: 'POST',
        headers: authHeader,
        body: { mode: 'studying', label: 'STUDYING', app: 'Edge', live: true },
      }),
      env
    )).json();
    assert.strictEqual(hb.storage, 'do');

    // Push via MCP tools/call (like Muse from ORD)
    const pushRes = await (await handleRequest(
      makeReq('/mcp', {
        method: 'POST',
        headers: authHeader,
        body: {
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: {
            name: 'push_kindle_notif',
            arguments: {
              message: 'Simulated WhatsApp message waiting for reply.',
              source: 'WhatsApp',
              priority: 'high',
              tag: 'wa:do-test',
            },
          },
        },
      }),
      env
    )).json();
    assert(pushRes.result && !pushRes.result.isError);

    // Immediately visible on /api/live with zero KV lag
    const live1 = await (await handleRequest(makeReq('/api/live'), env)).json();
    assert.strictEqual(live1.activity.source, 'LIVE');
    assert.strictEqual(live1.activity.mode, 'studying');
    assert.strictEqual(live1.brief.feed.length, 1);
    assert.strictEqual(live1.brief.feed[0].tag, 'wa:do-test');
    assert.strictEqual(live1.brief.feed[0].kind, 'muse');

    // Delete by tag immediately clears /api/live
    const delRes = await (await handleRequest(
      makeReq('/api/muse/notif?tag=wa%3Ado-test', { method: 'DELETE', headers: authHeader }),
      env
    )).json();
    assert.strictEqual(delRes.removedCount, 1);

    const live2 = await (await handleRequest(makeReq('/api/live'), env)).json();
    assert.strictEqual(live2.brief.feed.length, 0);
  });

  await test('GET /api/live hits DESK_STATE /state once per request and caches slow DESK_KV reads', async () => {
    const DeskStateDO = worker.DeskStateDO;
    const doStore = new Map();
    const kvStore = new Map();
    let doStateGets = 0;
    let kvGets = 0;

    const doInstance = new DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = {
      fetch(req) {
        const u = new URL(req.url);
        if (u.pathname === '/state' && req.method === 'GET') doStateGets += 1;
        return doInstance.fetch(req);
      },
    };
    const mockKv = {
      async get(k) {
        kvGets += 1;
        return kvStore.has(k) ? kvStore.get(k) : null;
      },
      async put(k, v) {
        kvStore.set(k, String(v));
      },
      async delete(k) {
        kvStore.delete(k);
      },
    };

    const env = makeEnv({
      APP_PIN: '',
      GEMINI_API_KEY: '',
      STAYFREE_MCP_URL: 'https://stayfree.example/mcp/secret',
      DESK_KV: mockKv,
      DESK_STATE: {
        idFromName: () => 'global-id',
        get: () => doStub,
      },
    });
    const authHeader = { Authorization: 'Bearer ' + env.MUSE_TOKEN };

    // First /api/live uses free Cache API (0 DESK_KV reads/writes!) and hits DO /state once
    doStateGets = 0;
    kvGets = 0;
    const live1 = await (await handleRequest(makeReq('/api/live'), env)).json();
    assert.strictEqual(doStateGets, 1, 'Expected exactly 1 DO /state call on first /api/live');
    assert.strictEqual(kvGets, 0, 'Expected 0 KV reads on /api/live (read-through caches moved off KV)');
    assert.strictEqual(live1.brief.feed.length, 0);

    // Second /api/live hits DO /state once and makes ZERO additional KV gets
    doStateGets = 0;
    kvGets = 0;
    const live2 = await (await handleRequest(makeReq('/api/live'), env)).json();
    assert.strictEqual(doStateGets, 1, 'Expected exactly 1 DO /state call on second /api/live');
    assert.strictEqual(kvGets, 0, 'Expected 0 KV gets on repeated /api/live within 60s');
    assert.strictEqual(live2.brief.feed.length, 0);

    // Live DO mutations still appear & clear immediately with zero caching
    await handleRequest(
      makeReq('/api/muse/notif', {
        method: 'POST',
        headers: authHeader,
        body: { message: 'Fresh alert', source: 'Antigravity', priority: 'high', tag: 'agent:live-cache' },
      }),
      env
    );
    doStateGets = 0;
    kvGets = 0;
    const live3 = await (await handleRequest(makeReq('/api/live'), env)).json();
    assert.strictEqual(doStateGets, 1);
    assert.strictEqual(kvGets, 0);
    assert.strictEqual(live3.brief.feed.length, 1);
    assert.strictEqual(live3.brief.feed[0].tag, 'agent:live-cache');

    await handleRequest(
      makeReq('/api/muse/notif?tag=agent%3Alive-cache', { method: 'DELETE', headers: authHeader }),
      env
    );
    const live4 = await (await handleRequest(makeReq('/api/live'), env)).json();
    assert.strictEqual(live4.brief.feed.length, 0);
    assert.strictEqual(live4.uiVersion, worker.UI_VERSION);
  });

  await test('Automata WhatsApp poller adds incoming cards, skips unchanged chats, respects dismiss, auto-clears on fromMe, and uses 0 KV ops', async () => {
    const DeskStateDO = worker.DeskStateDO;
    const handleScheduledSync = worker.handleScheduledSync;
    const doStore = new Map();
    let kvOps = 0;

    const doInstance = new DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = { fetch: (req) => doInstance.fetch(req) };
    const mockKv = {
      async get(k) {
        if (k !== 'cache:calendar' && k !== 'cache:prayer') kvOps += 1;
        return null;
      },
      async put() { kvOps += 1; },
      async delete() { kvOps += 1; },
    };

    const env = makeEnv({
      APP_PIN: '',
      GEMINI_API_KEY: '',
      AUTOMATA_WA_URL: 'https://mcp.getautomata.app/mcp/wa-conn',
      AUTOMATA_WA_TOKEN: 'wa-secret-token-123',
      DESK_KV: mockKv,
      DESK_STATE: { idFromName: () => 'global-id', get: () => doStub },
    });

    const origFetch = globalThis.fetch;
    let readCalls = 0;
    const nowMs = Date.parse('2026-12-31T14:00:00Z');
    let chatTs = '2026-12-31T13:59:00Z';
    let latestMsg = {
      id: 'msg-1',
      timestamp: chatTs,
      fromMe: false,
      sender: { name: 'Alex' },
      text: 'Pick up *milk* on the way home',
    };

    globalThis.fetch = async (url, init) => {
      assert.strictEqual(String(url), 'https://mcp.getautomata.app/mcp/wa-conn');
      assert.strictEqual(init.headers.Authorization, 'Bearer wa-secret-token-123');
      const body = JSON.parse(init.body);
      if (body.params.name === 'list-chats') {
        const sse = 'event: message\ndata: ' + JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: {
            content: [{
              type: 'text',
              text: JSON.stringify({
                chats: [
                  { jid: '447700900111@s.whatsapp.net', name: 'Alex', type: 'direct', lastMessageTimestamp: chatTs },
                  { jid: 'status@broadcast', name: 'Status', lastMessageTimestamp: chatTs },
                ],
              }),
            }],
          },
        }) + '\n\n';
        return new Response(sse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
      }
      if (body.params.name === 'read-messages') {
        readCalls += 1;
        return new Response(JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: {
            content: [{ type: 'text', text: JSON.stringify({ messages: [latestMsg] }) }],
          },
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      throw new Error('Unexpected tool: ' + body.params.name);
    };

    try {
      // Tick 1: incoming message creates card
      const r1 = await handleScheduledSync(env, null, { nowMs });
      assert.strictEqual(r1.wa.pushed, 1);
      assert.strictEqual(readCalls, 1);
      assert.strictEqual(kvOps, 0, 'Expected 0 KV ops from Automata WhatsApp sync');

      let live = await (await handleRequest(makeReq('/api/live'), env)).json();
      assert.strictEqual(live.brief.feed.length, 1);
      assert.strictEqual(live.brief.feed[0].tag, 'wa:447700900111@s.whatsapp.net');
      assert.strictEqual(live.brief.feed[0].priority, 'high');
      assert(/Alex/i.test(live.brief.feed[0].headline));
      assert(!/waiting on your response/i.test(live.brief.feed[0].headline), 'Expected clean WhatsApp sender headline without boilerplate');
      assert.strictEqual(live.brief.feed[0].body, 'Pick up milk on the way home');

      // Dismiss card manually; next tick with unchanged chat makes 0 read-messages calls and does NOT re-add
      const cardId = live.brief.feed[0].id;
      await handleRequest(makeReq('/api/brief', { method: 'POST', body: { action: 'dismiss', id: cardId } }), env);
      const r2 = await handleScheduledSync(env, null, { nowMs: nowMs + 60 * 1000 });
      assert.strictEqual(r2.wa.inspected, 0);
      assert.strictEqual(r2.wa.pushed, 0);
      assert.strictEqual(readCalls, 1, 'Expected unchanged chat to skip read-messages');

      // New incoming message arrives -> card re-appears
      chatTs = '2026-12-31T14:02:00Z';
      latestMsg = { id: 'msg-2', timestamp: chatTs, fromMe: false, sender: { name: 'Alex' }, text: 'Also coriander please' };
      const r3 = await handleScheduledSync(env, null, { nowMs: nowMs + 120 * 1000 });
      assert.strictEqual(r3.wa.pushed, 1);
      assert.strictEqual(readCalls, 2);

      // User replies (fromMe: true) -> card auto-clears
      chatTs = '2026-12-31T14:03:00Z';
      latestMsg = { id: 'msg-3', timestamp: chatTs, fromMe: true, text: 'On it!' };
      const r4 = await handleScheduledSync(env, null, { nowMs: nowMs + 180 * 1000 });
      assert.strictEqual(r4.wa.cleared, 1);
      live = await (await handleRequest(makeReq('/api/live'), env)).json();
      assert.strictEqual(live.brief.feed.length, 0);

      // New incoming message, then reply arrives WITHOUT list-chats timestamp changing:
      // v35 throttles unchanged pending wa:* rechecks to 10 min (skips at +1 min, clears at +11 min).
      chatTs = '2026-12-31T14:05:00Z';
      latestMsg = { id: 'msg-4', timestamp: chatTs, fromMe: false, sender: { name: 'Alex' }, text: 'Back yet?' };
      const r5 = await handleScheduledSync(env, null, { nowMs: Date.parse('2026-12-31T14:05:00Z') });
      assert.strictEqual(r5.wa.pushed, 1);
      latestMsg = { id: 'msg-5', timestamp: '2026-12-31T14:06:00Z', fromMe: true, text: '5 mins!' };
      // chatTs intentionally left unchanged! At +1 min (14:06) recheck is throttled (0 extra read calls).
      const r6Throttled = await handleScheduledSync(env, null, { nowMs: Date.parse('2026-12-31T14:06:00Z') });
      assert.strictEqual(r6Throttled.wa.inspected, 0, 'Expected unchanged pending wa:* recheck throttled within 10 min');
      // At +11 min (14:16) it re-checks and auto-clears.
      const r6 = await handleScheduledSync(env, null, { nowMs: Date.parse('2026-12-31T14:16:00Z') });
      assert.strictEqual(r6.wa.cleared, 1, 'Expected 10m re-check to clear card even when list-chats timestamp did not bump');
      live = await (await handleRequest(makeReq('/api/live'), env)).json();
      assert.strictEqual(live.brief.feed.length, 0);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  await test('Automata WhatsApp poller auto-clears card when user reacts (ignores third-party and empty removals)', async () => {
    const DeskStateDO = worker.DeskStateDO;
    const handleScheduledSync = worker.handleScheduledSync;
    const doStore = new Map();
    const doInstance = new DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = { fetch: (req) => doInstance.fetch(req) };
    const env = makeEnv({
      APP_PIN: '',
      GEMINI_API_KEY: '',
      AUTOMATA_WA_URL: 'https://mcp.getautomata.app/mcp/wa-rx',
      AUTOMATA_WA_TOKEN: 'wa-rx-secret',
      DESK_STATE: { idFromName: () => 'global-id', get: () => doStub },
    });

    const origFetch = globalThis.fetch;
    const chatJid = '447700900222@s.whatsapp.net';
    let chatTs = '2026-12-31T14:10:00Z';
    let messagesPayload = [
      { id: 'rx-1', timestamp: chatTs, fromMe: false, sender: { name: 'Sam' }, text: 'See you at 5?', reactions: [] },
    ];

    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      if (body.params.name === 'list-chats') {
        return new Response(JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: { content: [{ type: 'text', text: JSON.stringify({ chats: [{ jid: chatJid, name: 'Sam', lastMessageTimestamp: chatTs }] }) }] },
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (body.params.name === 'read-messages') {
        assert.strictEqual(body.params.arguments.includeReactions, true, 'Expected includeReactions: true on read-messages');
        return new Response(JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: { content: [{ type: 'text', text: JSON.stringify({ messages: messagesPayload }) }] },
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      throw new Error('Unexpected tool: ' + body.params.name);
    };

    try {
      // 1. Incoming message pushes card
      const r1 = await handleScheduledSync(env, null, { nowMs: Date.parse('2026-12-31T14:11:00Z') });
      assert.strictEqual(r1.wa.pushed, 1);

      // 2. Third-party reaction does NOT clear the card
      messagesPayload = [
        { id: 'rx-1', timestamp: chatTs, fromMe: false, sender: { name: 'Sam' }, text: 'See you at 5?', reactions: [{ emoji: '👍', fromMe: false }] },
      ];
      const r2 = await handleScheduledSync(env, null, { nowMs: Date.parse('2026-12-31T14:12:00Z') });
      assert.strictEqual(r2.wa.cleared, 0);
      let live = await (await handleRequest(makeReq('/api/live'), env)).json();
      assert.strictEqual(live.brief.feed.length, 1);

      // 3. Empty reaction removal does NOT clear the card
      messagesPayload = [
        { id: 'rx-1', timestamp: chatTs, fromMe: false, sender: { name: 'Sam' }, text: 'See you at 5?', reactions: [{ emoji: '', fromMe: true }] },
      ];
      const r3 = await handleScheduledSync(env, null, { nowMs: Date.parse('2026-12-31T14:13:00Z') });
      assert.strictEqual(r3.wa.cleared, 0);
      live = await (await handleRequest(makeReq('/api/live'), env)).json();
      assert.strictEqual(live.brief.feed.length, 1);

      // 4. User's own non-empty reaction clears card after 10m recheck window with unchanged chatTs
      messagesPayload = [
        { id: 'rx-1', timestamp: chatTs, fromMe: false, sender: { name: 'Sam' }, text: 'See you at 5?', reactions: [{ emoji: '👍', fromMe: true }] },
      ];
      const r4 = await handleScheduledSync(env, null, { nowMs: Date.parse('2026-12-31T14:22:00Z') });
      assert.strictEqual(r4.wa.cleared, 1);
      live = await (await handleRequest(makeReq('/api/live'), env)).json();
      assert.strictEqual(live.brief.feed.length, 0);

      // 5. Next sync does NOT re-push the reacted message
      const r5 = await handleScheduledSync(env, null, { nowMs: Date.parse('2026-12-31T14:23:00Z') });
      assert.strictEqual(r5.wa.pushed, 0);

      // 6. Separate outbound reaction message targeting newest.id also clears the card
      chatTs = '2026-12-31T14:30:00Z';
      messagesPayload = [
        { id: 'rx-2', timestamp: chatTs, fromMe: false, sender: { name: 'Sam' }, text: 'On my way' },
      ];
      const r6 = await handleScheduledSync(env, null, { nowMs: Date.parse('2026-12-31T14:30:00Z') });
      assert.strictEqual(r6.wa.pushed, 1);
      messagesPayload = [
        { id: 'rx-2', timestamp: chatTs, fromMe: false, sender: { name: 'Sam' }, text: 'On my way' },
        { id: 'rx-2-ack', type: 'reaction', timestamp: '2026-12-31T14:30:30Z', fromMe: true, reaction: { emoji: '❤️', targetMessageId: 'rx-2' } },
      ];
      const r7 = await handleScheduledSync(env, null, { nowMs: Date.parse('2026-12-31T14:41:00Z') });
      assert.strictEqual(r7.wa.cleared, 1);
      live = await (await handleRequest(makeReq('/api/live'), env)).json();
      assert.strictEqual(live.brief.feed.length, 0);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  await test('Automata Email poller adds unread INBOX cards, skips >7d backlog, auto-clears when opened, and uses 0 KV ops', async () => {
    const DeskStateDO = worker.DeskStateDO;
    const handleScheduledSync = worker.handleScheduledSync;
    const doStore = new Map();
    let kvOps = 0;

    const doInstance = new DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = { fetch: (req) => doInstance.fetch(req) };
    const mockKv = {
      async get(k) {
        if (k !== 'cache:calendar' && k !== 'cache:prayer') kvOps += 1;
        return null;
      },
      async put() { kvOps += 1; },
      async delete() { kvOps += 1; },
    };

    const env = makeEnv({
      APP_PIN: '',
      GEMINI_API_KEY: '',
      AUTOMATA_EMAIL_URL: 'https://mcp.getautomata.app/mcp/email-conn',
      AUTOMATA_EMAIL_TOKEN: 'email-secret-token-456',
      DESK_KV: mockKv,
      DESK_STATE: { idFromName: () => 'global-id', get: () => doStub },
    });

    const origFetch = globalThis.fetch;
    const nowMs = Date.parse('2026-12-31T14:05:00Z');
    let unreadList = [
      { id: 'em-fresh-1', timestamp: '2026-12-31T13:50:00Z', from: { name: 'Course Admin', address: 'admin@example.edu' }, subject: 'Lab room moved', flagged: true },
      { id: 'em-old-99', timestamp: '2026-12-01T10:00:00Z', from: { name: 'Newsletter' }, subject: 'Old unread promo', flagged: false },
    ];

    globalThis.fetch = async (url, init) => {
      assert.strictEqual(String(url), 'https://mcp.getautomata.app/mcp/email-conn');
      assert.strictEqual(init.headers.Authorization, 'Bearer email-secret-token-456');
      const body = JSON.parse(init.body);
      assert.strictEqual(body.params.name, 'list-emails');
      assert.strictEqual(body.params.arguments.folder, 'INBOX');
      assert.strictEqual(body.params.arguments.unread, true);
      return new Response(JSON.stringify({
        jsonrpc: '2.0',
        id: body.id,
        result: { content: [{ type: 'text', text: JSON.stringify({ emails: unreadList }) }] },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };

    try {
      const r1 = await handleScheduledSync(env, null, { nowMs });
      assert.strictEqual(r1.email.pushed, 1, 'Expected only fresh unread email to be pushed');
      assert.strictEqual(kvOps, 0, 'Expected 0 KV ops from Automata Email sync');

      let live = await (await handleRequest(makeReq('/api/live'), env)).json();
      assert.strictEqual(live.brief.feed.length, 1);
      assert.strictEqual(live.brief.feed[0].tag, 'mail:em-fresh-1');
      assert.strictEqual(live.brief.feed[0].priority, 'high');

      // Dismiss card; stays dismissed while still unread
      await handleRequest(makeReq('/api/brief', { method: 'POST', body: { action: 'dismiss', id: live.brief.feed[0].id } }), env);
      const r2 = await handleScheduledSync(env, null, { nowMs: nowMs + 5 * 60 * 1000 });
      assert.strictEqual(r2.email.pushed, 0);

      // New unread email arrives, then disappears once opened -> auto-cleared
      unreadList = [{ id: 'em-fresh-2', timestamp: '2026-12-31T14:09:00Z', from: { name: 'Tutor' }, subject: 'Feedback ready', flagged: false }];
      const r3 = await handleScheduledSync(env, null, { nowMs: nowMs + 10 * 60 * 1000 });
      assert.strictEqual(r3.email.pushed, 1);

      unreadList = [];
      const r4 = await handleScheduledSync(env, null, { nowMs: nowMs + 15 * 60 * 1000 });
      assert.strictEqual(r4.email.cleared, 1);
      live = await (await handleRequest(makeReq('/api/live'), env)).json();
      assert.strictEqual(live.brief.feed.length, 0);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  await test('Automata schedule gates 1m/5m WA + 5m/15m Email and enforces 429 Retry-After backoff', async () => {
    const DeskStateDO = worker.DeskStateDO;
    const handleScheduledSync = worker.handleScheduledSync;
    const doStore = new Map();
    const doInstance = new DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = { fetch: (req) => doInstance.fetch(req) };
    const env = makeEnv({
      APP_PIN: '',
      AUTOMATA_WA_URL: 'https://mcp.getautomata.app/mcp/wa-conn',
      AUTOMATA_WA_TOKEN: 'wa-tok',
      AUTOMATA_EMAIL_URL: 'https://mcp.getautomata.app/mcp/em-conn',
      AUTOMATA_EMAIL_TOKEN: 'em-tok',
      DESK_STATE: { idFromName: () => 'global-id', get: () => doStub },
    });

    const origFetch = globalThis.fetch;
    let fetchCalls = 0;
    globalThis.fetch = async () => {
      fetchCalls += 1;
      return new Response('rate limited', { status: 429, headers: { 'Retry-After': '300' } });
    };

    try {
      // Overnight 03:02 London -> neither WA (mod 5) nor Email (mod 15) should run
      const nightSkip = await handleScheduledSync(env, null, { nowMs: Date.parse('2026-12-31T03:02:00Z') });
      assert.strictEqual(nightSkip.skipped, true);
      assert.strictEqual(fetchCalls, 0);

      // Daytime 14:03 London -> WA runs (mod 1), Email skips (not mod 5), 429 sets 300s backoff
      const dayWa = await handleScheduledSync(env, null, { nowMs: Date.parse('2026-12-31T14:03:00Z') });
      assert.strictEqual(dayWa.wa.rateLimited, true);
      assert.strictEqual(dayWa.email.skipped, true);
      assert.strictEqual(fetchCalls, 1);

      // Next minute 14:04 London -> WA skips due to backoffUntilMs
      const backedOff = await handleScheduledSync(env, null, { nowMs: Date.parse('2026-12-31T14:04:00Z') });
      assert.strictEqual(backedOff.wa.reason, 'backoff');
      assert.strictEqual(fetchCalls, 1);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  await test('Muse set_focus_brief / clear_focus_brief update bottom FOCUS via DeskStateDO with 0 KV ops and preserve long alert text', async () => {
    const DeskStateDO = worker.DeskStateDO;
    const doStore = new Map();
    let doStateGets = 0;
    let kvOps = 0;
    const doInstance = new DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = {
      fetch(req) {
        const u = new URL(req.url);
        if (u.pathname === '/state' && req.method === 'GET') doStateGets += 1;
        return doInstance.fetch(req);
      },
    };
    const mockKv = {
      async get(k) {
        if (k !== 'cache:calendar' && k !== 'cache:prayer') kvOps += 1;
        return null;
      },
      async put() { kvOps += 1; },
      async delete() { kvOps += 1; },
    };
    const env = makeEnv({
      APP_PIN: '',
      GEMINI_API_KEY: '',
      DESK_KV: mockKv,
      DESK_STATE: { idFromName: () => 'global-id', get: () => doStub },
    });
    const authHeader = { Authorization: 'Bearer ' + env.MUSE_TOKEN };

    // Set focus brief via MCP set_focus_brief
    const setRes = await (await handleRequest(
      makeReq('/mcp', {
        method: 'POST',
        headers: authHeader,
        body: {
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: {
            name: 'set_focus_brief',
            arguments: { text: 'Finish Control lab prep before Maghrib.', ttl_minutes: 120 },
          },
        },
      }),
      env
    )).json();
    assert(setRes.result && !setRes.result.isError);
    assert.strictEqual(kvOps, 0, 'Expected 0 KV ops for Muse focus brief');

    // Immediately reflected on /api/live with 1 DO /state read and 0 KV ops
    doStateGets = 0;
    const live1 = await (await handleRequest(makeReq('/api/live'), env)).json();
    assert.strictEqual(doStateGets, 1);
    assert.strictEqual(kvOps, 0);
    assert.strictEqual(live1.brief.focusBrief.text, 'Finish Control lab prep before Maghrib.');
    assert.strictEqual(live1.brief.focusBrief.source, 'MUSE');

    // Present in get_desk_status (along with full activeNotifs list)
    const status = await (await handleRequest(makeReq('/api/muse/status', { headers: authHeader }), env)).json();
    assert(status.focusBrief && status.focusBrief.text === 'Finish Control lab prep before Maghrib.');
    assert(Array.isArray(status.activeNotifs));

    // Long alert text (~460 chars) preserved for click-to-expand modal
    const longBody = 'Please confirm tomorrow morning session details at the lab entrance and bring the updated CAD tolerance sheet, servo mounting brackets, spare M3 standoffs, and your multimeter. '.repeat(3).trim();
    await handleRequest(
      makeReq('/api/muse/notif', {
        method: 'POST',
        headers: authHeader,
        body: { message: 'Lab lead: waiting on reply. ' + longBody, source: 'WhatsApp', priority: 'high', tag: 'wa:long' },
      }),
      env
    );
    await handleRequest(
      makeReq('/api/muse/notif', {
        method: 'POST',
        headers: authHeader,
        body: { message: 'Course Admin: lab schedule updated.', source: 'Outlook', priority: 'normal', tag: 'mail:abc123' },
      }),
      env
    );
    const statusWithList = await (await handleRequest(makeReq('/api/muse/status', { headers: authHeader }), env)).json();
    assert.strictEqual(statusWithList.activeNotifs.length, 2, 'Expected full activeNotifs list in get_desk_status');
    assert(statusWithList.activeNotifs.some((n) => n.tag === 'mail:abc123'));
    assert(statusWithList.activeNotifs.some((n) => n.tag === 'wa:long'));
    const liveLong = await (await handleRequest(makeReq('/api/live'), env)).json();
    const longCard = liveLong.brief.feed.find((c) => c.tag === 'wa:long');
    assert(longCard && longCard.message.length > 420, 'Expected long alert text preserved without 320-char clip');

    // clear_focus_brief reverts cleanly to local fallback
    const clrRes = await (await handleRequest(
      makeReq('/mcp', {
        method: 'POST',
        headers: authHeader,
        body: { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'clear_focus_brief', arguments: {} } },
      }),
      env
    )).json();
    assert(clrRes.result && !clrRes.result.isError);
    const live2 = await (await handleRequest(makeReq('/api/live'), env)).json();
    assert.strictEqual(live2.brief.focusBrief.source, 'LOCAL');
  });

  await test('Adaptive WhatsApp GC learner auto-mutes spammy GCs, protects DMs, allows direct mentions & self-heals on reply, supports Mute GC & MCP manage_whatsapp_gc (0 KV ops)', async () => {
    const DeskStateDO = worker.DeskStateDO;
    const handleScheduledSync = worker.handleScheduledSync;
    const doStore = new Map();
    let kvOps = 0;

    const doInstance = new DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = { fetch: (req) => doInstance.fetch(req) };
    const mockKv = {
      async get(k) {
        if (k !== 'cache:calendar' && k !== 'cache:prayer') kvOps += 1;
        return null;
      },
      async put() { kvOps += 1; },
      async delete() { kvOps += 1; },
    };

    const env = makeEnv({
      APP_PIN: '',
      GEMINI_API_KEY: '',
      AUTOMATA_WA_URL: 'https://mcp.getautomata.app/mcp/wa-gc',
      AUTOMATA_WA_TOKEN: 'wa-gc-secret',
      DESK_KV: mockKv,
      DESK_STATE: { idFromName: () => 'global-id', get: () => doStub },
    });
    const authHeader = { Authorization: 'Bearer ' + env.MUSE_TOKEN };

    const spamGc = '120363000111@g.us';
    const burstGc = '120363000222@g.us';
    const pinnedGc = '120363000333@g.us';
    const dmJid = '447700900999@s.whatsapp.net';

    let chats = [];
    const msgsByJid = new Map();
    const readCountByJid = new Map();

    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      if (body.params.name === 'list-chats') {
        return new Response(JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: { content: [{ type: 'text', text: JSON.stringify({ chats }) }] },
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (body.params.name === 'read-messages') {
        const jid = body.params.arguments.jid;
        readCountByJid.set(jid, (readCountByJid.get(jid) || 0) + 1);
        return new Response(JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: { content: [{ type: 'text', text: JSON.stringify({ messages: msgsByJid.get(jid) || [] }) }] },
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      throw new Error('Unexpected tool: ' + body.params.name);
    };

    try {
      // 1. Dismiss a spammy GC 3 times -> auto_muted; dismiss a DM 3 times -> never muted
      for (let i = 1; i <= 3; i++) {
        const ts = '2026-12-31T14:0' + i + ':00Z';
        chats = [
          { jid: spamGc, name: 'Memes GC', type: 'group', lastMessageTimestamp: ts },
          { jid: dmJid, name: 'Friend DM', lastMessageTimestamp: ts },
        ];
        msgsByJid.set(spamGc, [{ id: 's-' + i, timestamp: ts, fromMe: false, sender: { name: 'Bob' }, text: 'spam ' + i }]);
        msgsByJid.set(dmJid, [{ id: 'd-' + i, timestamp: ts, fromMe: false, sender: { name: 'Friend' }, text: 'ping ' + i }]);
        await handleScheduledSync(env, null, { nowMs: Date.parse(ts) });
        const live = await (await handleRequest(makeReq('/api/live'), env)).json();
        const gcCard = live.brief.feed.find((c) => c.tag === 'wa:' + spamGc);
        const dmCard = live.brief.feed.find((c) => c.tag === 'wa:' + dmJid);
        assert(gcCard, 'Expected spam GC card on round ' + i);
        assert(dmCard, 'Expected DM card on round ' + i);
        await handleRequest(makeReq('/api/brief', { method: 'POST', body: { action: 'dismiss', id: gcCard.id } }), env);
        await handleRequest(makeReq('/api/brief', { method: 'POST', body: { action: 'dismiss', id: dmCard.id } }), env);
      }

      // Verify spam GC is auto_muted and DM is NOT in waGroupLearning
      let status = await (await handleRequest(makeReq('/api/muse/status', { headers: authHeader }), env)).json();
      const spamEntry = status.waGroupLearning.find((g) => g.jid === spamGc);
      assert(spamEntry && spamEntry.status === 'auto_muted', 'Expected spam GC to auto_mute after 3 dismissals');
      assert(spamEntry.score >= 65, 'Expected spam GC score >= 65');
      assert(!status.waGroupLearning.some((g) => g.jid === dmJid), 'DM must never be tracked/muted as a GC');

      // 2. Normal chatter in auto_muted GC is suppressed (0 pushed, suppressedCount increments)
      const ts4 = '2026-12-31T14:04:00Z';
      chats = [
        { jid: spamGc, name: 'Memes GC', type: 'group', lastMessageTimestamp: ts4 },
        { jid: dmJid, name: 'Friend DM', lastMessageTimestamp: ts4 },
      ];
      msgsByJid.set(spamGc, [{ id: 's-4', timestamp: ts4, fromMe: false, sender: { name: 'Bob' }, text: 'more spam' }]);
      msgsByJid.set(dmJid, [{ id: 'd-4', timestamp: ts4, fromMe: false, sender: { name: 'Friend' }, text: 'still here' }]);
      const r4 = await handleScheduledSync(env, null, { nowMs: Date.parse(ts4) });
      assert.strictEqual(r4.wa.pushed, 1, 'Expected only DM to push while GC is auto_muted');

      // 3. Direct reply/mention breaks through auto_muted GC
      const ts5 = '2026-12-31T14:05:00Z';
      chats = [{ jid: spamGc, name: 'Memes GC', type: 'group', lastMessageTimestamp: ts5 }];
      msgsByJid.set(spamGc, [{ id: 's-5', timestamp: ts5, fromMe: false, sender: { name: 'Bob' }, text: 'you coming?', isReplyToMe: true }]);
      const r5 = await handleScheduledSync(env, null, { nowMs: Date.parse(ts5) });
      assert.strictEqual(r5.wa.pushed, 1, 'Expected direct reply/mention to break through auto_muted GC');

      // 4. Replying (fromMe: true) in auto_muted GC lowers score and self-heals back to active
      const ts6 = '2026-12-31T14:06:00Z';
      chats = [{ jid: spamGc, name: 'Memes GC', type: 'group', lastMessageTimestamp: ts6 }];
      msgsByJid.set(spamGc, [{ id: 's-6', timestamp: ts6, fromMe: true, text: 'Yep on my way!' }]);
      await handleScheduledSync(env, null, { nowMs: Date.parse(ts6) });
      status = await (await handleRequest(makeReq('/api/muse/status', { headers: authHeader }), env)).json();
      assert.strictEqual(status.waGroupLearning.find((g) => g.jid === spamGc).status, 'active', 'Expected reply to self-heal auto_muted GC');

      // 5. Noisy bursts + ignored messages auto-mute burstGc without manual dismissals (4th burst reaches score 78 >= 65)
      for (let i = 1; i <= 4; i++) {
        const ts = '2026-12-31T14:1' + i + ':00Z';
        chats = [{ jid: burstGc, name: 'Busy Chat', type: 'group', lastMessageTimestamp: ts }];
        msgsByJid.set(burstGc, [
          { id: 'b-' + i + 'a', timestamp: '2026-12-31T14:1' + i + ':00Z', fromMe: false, sender: { name: 'A' }, text: '1' },
          { id: 'b-' + i + 'b', timestamp: '2026-12-31T14:1' + i + ':10Z', fromMe: false, sender: { name: 'B' }, text: '2' },
          { id: 'b-' + i + 'c', timestamp: '2026-12-31T14:1' + i + ':20Z', fromMe: false, sender: { name: 'C' }, text: '3' },
          { id: 'b-' + i + 'd', timestamp: '2026-12-31T14:1' + i + ':30Z', fromMe: false, sender: { name: 'D' }, text: '4' },
        ]);
        await handleScheduledSync(env, null, { nowMs: Date.parse(ts) + 35000 });
      }
      status = await (await handleRequest(makeReq('/api/muse/status', { headers: authHeader }), env)).json();
      const burstEntry = status.waGroupLearning.find((g) => g.jid === burstGc);
      assert(burstEntry && burstEntry.status === 'auto_muted', 'Expected bursty unanswered GC to auto_mute without manual dismiss');

      // 6. ?mute_gc=<jid> manually mutes & clears card; future ticks make 0 read-messages calls
      const tsPin = '2026-12-31T14:20:00Z';
      chats = [{ jid: pinnedGc, name: 'Family GC', type: 'group', lastMessageTimestamp: tsPin }];
      msgsByJid.set(pinnedGc, [{ id: 'p-1', timestamp: tsPin, fromMe: false, sender: { name: 'Parent' }, text: 'Dinner at 7' }]);
      await handleScheduledSync(env, null, { nowMs: Date.parse(tsPin) });
      const muteRes = await (await handleRequest(makeReq('/api/brief', { method: 'POST', body: { action: 'mute_gc', jid: pinnedGc } }), env)).json();
      assert(!muteRes.feed.some((c) => c.tag === 'wa:' + pinnedGc), 'Expected ?mute_gc to remove GC card');

      const readsBefore = readCountByJid.get(pinnedGc) || 0;
      const tsMuteCheck = '2026-12-31T14:21:00Z';
      chats = [{ jid: pinnedGc, name: 'Family GC', type: 'group', lastMessageTimestamp: tsMuteCheck }];
      await handleScheduledSync(env, null, { nowMs: Date.parse(tsMuteCheck) });
      assert.strictEqual(readCountByJid.get(pinnedGc) || 0, readsBefore, 'Expected hard-muted GC to skip read-messages');

      // 7. MCP manage_whatsapp_gc (list, pin, unmute) + pinned GC resists auto-mute
      const pinCall = await (await handleRequest(
        makeReq('/mcp', {
          method: 'POST',
          headers: authHeader,
          body: { jsonrpc: '2.0', id: 10, method: 'tools/call', params: { name: 'manage_whatsapp_gc', arguments: { action: 'pin', name: 'Family' } } },
        }),
        env
      )).json();
      assert(pinCall.result && !pinCall.result.isError);
      const pinPayload = JSON.parse(pinCall.result.content[0].text);
      assert.strictEqual(pinPayload.group.status, 'pinned');

      for (let i = 2; i <= 5; i++) {
        const ts = '2026-12-31T14:2' + i + ':00Z';
        chats = [{ jid: pinnedGc, name: 'Family GC', type: 'group', lastMessageTimestamp: ts }];
        msgsByJid.set(pinnedGc, [{ id: 'p-' + i, timestamp: ts, fromMe: false, sender: { name: 'Parent' }, text: 'Update ' + i }]);
        await handleScheduledSync(env, null, { nowMs: Date.parse(ts) });
        const live = await (await handleRequest(makeReq('/api/live'), env)).json();
        const card = live.brief.feed.find((c) => c.tag === 'wa:' + pinnedGc);
        assert(card, 'Pinned GC must never be auto-muted');
        await handleRequest(makeReq('/api/brief', { method: 'POST', body: { action: 'dismiss', id: card.id } }), env);
      }

      const listCall = await (await handleRequest(
        makeReq('/mcp', {
          method: 'POST',
          headers: authHeader,
          body: { jsonrpc: '2.0', id: 11, method: 'tools/call', params: { name: 'manage_whatsapp_gc', arguments: { action: 'list' } } },
        }),
        env
      )).json();
      const listPayload = JSON.parse(listCall.result.content[0].text);
      assert(listPayload.groups.some((g) => g.jid === pinnedGc && g.status === 'pinned'));

      const unmuteCall = await (await handleRequest(
        makeReq('/mcp', {
          method: 'POST',
          headers: authHeader,
          body: { jsonrpc: '2.0', id: 12, method: 'tools/call', params: { name: 'manage_whatsapp_gc', arguments: { action: 'unmute', jid: burstGc } } },
        }),
        env
      )).json();
      const unmutePayload = JSON.parse(unmuteCall.result.content[0].text);
      assert.strictEqual(unmutePayload.group.status, 'active');

      assert.strictEqual(kvOps, 0, 'Expected 0 KV ops for all GC learning & controls');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  await test('Calendar ?refresh=1 bypasses cache and get_desk_status exposes raw laptop context alongside Muse set_desk_mode (80-char detail)', async () => {
    const icsV1 = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:ev-1\r\nSUMMARY:Old Event\r\nDTSTART:20261231T100000Z\r\nDTEND:20261231T110000Z\r\nEND:VEVENT\r\nEND:VCALENDAR';
    const icsV2 = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:ev-2\r\nSUMMARY:Fresh Event\r\nDTSTART:20261231T120000Z\r\nDTEND:20261231T130000Z\r\nEND:VEVENT\r\nEND:VCALENDAR';
    let icsBody = icsV1;
    let fetchCount = 0;
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
      if (String(url).includes('example.com/cal.ics')) {
        fetchCount += 1;
        return new Response(icsBody, { status: 200, headers: { 'Content-Type': 'text/calendar' } });
      }
      throw new Error('Unexpected fetch: ' + url);
    };

    try {
      const env = makeEnv({
        APP_PIN: '',
        CALENDAR_ICS_URLS: 'https://example.com/cal.ics',
      });
      const authHeader = { Authorization: 'Bearer ' + env.MUSE_TOKEN };

      const c1 = await (await handleRequest(makeReq('/api/calendar?date=2026-12-31'), env)).json();
      assert.strictEqual(fetchCount, 1);
      assert.strictEqual(c1.events[0].title, 'Old Event');

      // Second read without refresh hits cache
      icsBody = icsV2;
      const c2 = await (await handleRequest(makeReq('/api/calendar?date=2026-12-31'), env)).json();
      assert.strictEqual(fetchCount, 1, 'Expected cached calendar without ?refresh=1');
      assert.strictEqual(c2.events[0].title, 'Old Event');

      // ?refresh=1 bypasses cache immediately
      const c3 = await (await handleRequest(makeReq('/api/calendar?date=2026-12-31&refresh=1'), env)).json();
      assert.strictEqual(fetchCount, 2, 'Expected ?refresh=1 to bypass cache');
      assert.strictEqual(c3.events[0].title, 'Fresh Event');

      // Raw laptop heartbeat still visible in get_desk_status.laptop while Muse set_desk_mode overrides activity
      await handleRequest(makeReq('/api/laptop/heartbeat', {
        method: 'POST',
        headers: authHeader,
        body: { mode: 'coding', app: 'VS Code - thesis.py', live: true, streakSeconds: 180 },
      }), env);
      const longDetail = 'Drafting methodology section and reviewing simulation plots for robotics report.';
      await handleRequest(makeReq('/mcp', {
        method: 'POST',
        headers: authHeader,
        body: {
          jsonrpc: '2.0',
          id: 99,
          method: 'tools/call',
          params: { name: 'set_desk_mode', arguments: { mode: 'writing', label: 'Thesis Writing', detail: longDetail } },
        },
      }), env);
      const status = await (await handleRequest(makeReq('/api/muse/status', { headers: authHeader }), env)).json();
      assert.strictEqual(status.activity.source, 'MUSE');
      assert.strictEqual(status.activity.app, longDetail, 'Expected 80-char detail preserved without 48-char truncation');
      assert(status.laptop && status.laptop.online === true, 'Expected live laptop status even during Muse override');
      assert.strictEqual(status.laptop.app, 'VS Code - thesis.py');

      // Clear Muse mode so live laptop mode ('coding') drives activity, then test for_mode auto-expiry & SWIC scrub
      await handleRequest(makeReq('/api/muse/mode', { method: 'DELETE', headers: authHeader }), env);
      await handleRequest(makeReq('/mcp', {
        method: 'POST',
        headers: authHeader,
        body: {
          jsonrpc: '2.0',
          id: 100,
          method: 'tools/call',
          params: {
            name: 'set_focus_brief',
            arguments: { text: 'Deep in thesis code — wrap up before SWIC Isha at 19:30.', for_mode: 'coding', ttl_minutes: 60 },
          },
        },
      }), env);
      const liveCoding = await (await handleRequest(makeReq('/api/live'), env)).json();
      assert.strictEqual(liveCoding.brief.focusBrief.source, 'MUSE');
      assert(!/SWIC/i.test(liveCoding.brief.focusBrief.text), 'Expected SWIC scrubbed from focusBrief');
      assert(/Masjid/i.test(liveCoding.brief.focusBrief.text));

      // Switching laptop to 'media' auto-falls back from coding-only quip
      await handleRequest(makeReq('/api/laptop/heartbeat', {
        method: 'POST',
        headers: authHeader,
        body: { mode: 'media', app: 'NASA Wings Video', live: true, streakSeconds: 30 },
      }), env);
      const liveMedia = await (await handleRequest(makeReq('/api/live'), env)).json();
      assert.strictEqual(liveMedia.brief.focusBrief.source, 'LOCAL', 'Expected mode-scoped Muse quip to fall back when activity mode changes');

      // Emojis stripped cleanly for monochrome Kindle PW3 (no blank boxes)
      await handleRequest(makeReq('/api/muse/notif', {
        method: 'POST',
        headers: authHeader,
        body: { message: 'University Study Group 🤖🤖: waiting on your response. Nice work 🎓🏠👍!', source: 'WhatsApp', tag: 'wa:emoji-test' },
      }), env);
      const liveEmoji = await (await handleRequest(makeReq('/api/live'), env)).json();
      const emojiCard = liveEmoji.brief.feed.find((c) => c.tag === 'wa:emoji-test');
      assert(emojiCard, 'Expected emoji test card');
      assert(!/\p{Extended_Pictographic}/gu.test(emojiCard.message), 'Expected emojis stripped from card message');
      assert.strictEqual(emojiCard.message, 'University Study Group. Nice work!');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  await test('Running Agents API enforces Bearer auth, exempts APP_PIN, preserves startedAtMs on focus update, prunes on LAPTOP OFF, and uses 0 KV ops', async () => {
    const DeskStateDO = worker.DeskStateDO;
    const doStore = new Map();
    let kvOps = 0;
    const doInstance = new DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = { fetch: (req) => doInstance.fetch(req) };
    const mockKv = {
      async get(k) { if (k !== 'cache:calendar' && k !== 'cache:prayer') kvOps += 1; return null; },
      async put() { kvOps += 1; },
      async delete() { kvOps += 1; },
    };
    const env = makeEnv({
      APP_PIN: '2468',
      DESK_KV: mockKv,
      DESK_STATE: { idFromName: () => 'global-id', get: () => doStub },
    });
    const authHeader = { Authorization: 'Bearer ' + env.MUSE_TOKEN };

    // Unauthorized rejected even while APP_PIN is set
    const unauth = await handleRequest(makeReq('/api/agents/running', { method: 'POST', body: { id: 'a1' } }), env);
    assert.strictEqual(unauth.status, 401);

    // Send fresh laptop heartbeat so laptop-bound agents stay alive
    await handleRequest(makeReq('/api/laptop/heartbeat', {
      method: 'POST',
      headers: authHeader,
      body: { mode: 'coding', app: 'Antigravity', live: true, streakSeconds: 60 },
    }), env);

    // Register running agent with Bearer auth (no browser PIN cookie needed)
    const r1 = await (await handleRequest(makeReq('/api/agents/running', {
      method: 'POST',
      headers: authHeader,
      body: { id: 'conv-1', project: 'kindle-desk-buddy', source: 'Antigravity', isSubagent: false },
    }), env)).json();
    assert.strictEqual(r1.ok, true);
    const startTs = r1.agent.startedAtMs;

    // Update focus preserves original startedAtMs & strips emojis
    const r2 = await (await handleRequest(makeReq('/api/agents/running', {
      method: 'POST',
      headers: authHeader,
      body: { id: 'conv-1', project: 'kindle-desk-buddy', focus: 'Running unit tests 🚀' },
    }), env)).json();
    assert.strictEqual(r2.agent.startedAtMs, startTs, 'Expected startedAtMs preserved on focus update');
    assert.strictEqual(r2.agent.focus, 'Running unit tests');

    // Present in /api/muse/status (and /api/live with session cookie)
    const status1 = await (await handleRequest(makeReq('/api/muse/status', { headers: authHeader }), env)).json();
    assert.strictEqual(status1.runningAgents.length, 1);
    assert.strictEqual(status1.runningAgents[0].id, 'conv-1');

    // Delete removes agent cleanly
    const del = await (await handleRequest(makeReq('/api/agents/running?id=conv-1', { method: 'DELETE', headers: authHeader }), env)).json();
    assert.strictEqual(del.removedCount, 1);
    const status2 = await (await handleRequest(makeReq('/api/muse/status', { headers: authHeader }), env)).json();
    assert.strictEqual(status2.runningAgents.length, 0);

    // Laptop-off automatically prunes stale laptop agents
    await handleRequest(makeReq('/api/agents/running', {
      method: 'POST',
      headers: authHeader,
      body: { id: 'conv-2', project: 'robot', requiresLaptop: true },
    }), env);
    doStore.set('heartbeat', { receivedAtMs: Date.now() - 5 * 60 * 1000 });
    const statusOff = await (await handleRequest(makeReq('/api/muse/status', { headers: authHeader }), env)).json();
    assert.strictEqual(statusOff.runningAgents.length, 0, 'Expected laptop-bound running agent pruned when laptop is off');

    assert.strictEqual(kvOps, 0, 'Expected 0 KV ops for Running Agents');
  });

  // v33 Stability tests
  await test('v33: KV put failure does not break /api/calendar or /api/prayer-times; calendar returns stale cache instead of demo events', async () => {
    const throwingKv = {
      async get() { return null; },
      async put() { throw new Error('KV put() limit exceeded for the day'); },
      async delete() { throw new Error('KV delete() limit exceeded'); },
    };
    const env = makeEnv({
      APP_PIN: '',
      CALENDAR_ICS_URLS: 'https://cal.example/basic.ics',
      PRAYER_SOURCE_URL: '',
      DESK_KV: throwingKv,
    });
    const realFetch = global.fetch;
    try {
      const todayZ = new Date();
      const pad = (n) => (n < 10 ? '0' + n : '' + n);
      const ymd = todayZ.getUTCFullYear() + pad(todayZ.getUTCMonth() + 1) + pad(todayZ.getUTCDate());
      global.fetch = async (url) => {
        if (String(url).includes('cal.example')) {
          return new Response(
            ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:ev1', 'SUMMARY:Real Lecture', 'DTSTART:' + ymd + 'T100000Z', 'DTEND:' + ymd + 'T110000Z', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n'),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            data: {
              timings: { Fajr: '06:15', Sunrise: '07:55', Dhuhr: '12:05', Asr: '13:50', Maghrib: '16:05', Isha: '17:45' },
              date: { hijri: { day: '22', month: { en: 'Rajab' }, year: '1448' } },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      };
      const cal1 = await (await handleRequest(makeReq('/api/calendar'), env)).json();
      assert.strictEqual(cal1.demo, false);
      assert(cal1.events.some((e) => e.title === 'Real Lecture'));

      const prayer1 = await (await handleRequest(makeReq('/api/prayer-times'), env)).json();
      assert.strictEqual(prayer1.source, 'ALADHAN');

      // Now simulate upstream failure: must return last-good calendar marked stale (no fake demo lectures!)
      global.fetch = async () => { throw new Error('upstream down'); };
      const calStale = await (await handleRequest(makeReq('/api/calendar?refresh=1'), env)).json();
      assert.strictEqual(calStale.demo, false);
      assert.strictEqual(calStale.stale, true);
      assert(calStale.events.some((e) => e.title === 'Real Lecture'));
    } finally {
      global.fetch = realFetch;
    }
  });

  await test('v33/v78: /api/live?ver= reissues kdb_entry on UI version bump and spoofed Referer no longer bypasses kdb_entry', async () => {
    const envWithAssets = makeEnv({
      ASSETS: { fetch: async () => new Response('<html>ok</html>', { status: 200, headers: { 'Content-Type': 'text/html' } }) },
    });
    const unlockRes = await handleRequest(makeReq('/api/unlock', { method: 'POST', body: { pin: '2468' } }), envWithAssets);
    assert.strictEqual(unlockRes.status, 200);
    const setCookies = typeof unlockRes.headers.getSetCookie === 'function'
      ? unlockRes.headers.getSetCookie()
      : [unlockRes.headers.get('set-cookie') || ''];
    const sessionPair = extractCookiePair(setCookies.find((c) => c.startsWith('kdb_session=')));

    // Fresh open (no kdb_entry) redirects to /unlock
    const freshRoot = await handleRequest(makeReq('/', { headers: { Cookie: sessionPair } }), envWithAssets);
    assert.strictEqual(freshRoot.status, 302);
    assert.strictEqual(freshRoot.headers.get('location'), '/unlock');

    // Spoofing same-origin Referer WITHOUT kdb_entry NO LONGER bypasses kdb_entry (redirects to /unlock)
    const spoofedRefererRoot = await handleRequest(makeReq('/?_t=123', {
      headers: { Cookie: sessionPair, Referer: 'https://desk-test.workers.dev/' },
    }), envWithAssets);
    assert.strictEqual(spoofedRefererRoot.status, 302);
    assert.strictEqual(spoofedRefererRoot.headers.get('location'), '/unlock');

    // /api/live?ver=old reissues a fresh kdb_entry cookie that unlocks /
    const liveRes = await handleRequest(makeReq('/api/live?ver=v1', { headers: { Cookie: sessionPair } }), envWithAssets);
    assert.strictEqual(liveRes.status, 200);
    const liveCookies = typeof liveRes.headers.getSetCookie === 'function'
      ? liveRes.headers.getSetCookie()
      : [liveRes.headers.get('set-cookie') || ''];
    const reissuedEntry = liveCookies.find((c) => c.startsWith('kdb_entry='));
    assert(reissuedEntry, 'Expected kdb_entry cookie reissued on version mismatch');
    const reissuedEntryPair = extractCookiePair(reissuedEntry);
    const unlockedRoot = await handleRequest(makeReq('/', {
      headers: { Cookie: sessionPair + '; ' + reissuedEntryPair },
    }), envWithAssets);
    assert.strictEqual(unlockedRoot.status, 200);
    const liveJson = await liveRes.json();
    assert.strictEqual(typeof liveJson.serverNowMs, 'number');
    assert(/^\d{4}-\d{2}-\d{2}$/.test(liveJson.dateKey));
  });

  await test('v33: atomic DO GC mute survives concurrent cron sync save', async () => {
    const DeskStateDO = worker.DeskStateDO;
    const doStore = new Map();
    const doInstance = new DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = { fetch: (req) => doInstance.fetch(req) };
    const env = makeEnv({
      APP_PIN: '',
      AUTOMATA_WA_URL: 'https://automata.test/mcp',
      AUTOMATA_WA_TOKEN: 'wa-tok',
      DESK_STATE: { idFromName: () => 'global', get: () => doStub },
    });
    const gcJid = '120363999888777666@g.us';
    doStore.set('automata', {
      wa: {
        initialized: true,
        chats: { [gcJid]: { name: 'Spammy GC', lastActivity: '1' } },
        gcStats: { [gcJid]: { jid: gcJid, name: 'Spammy GC', status: 'active', score: 0, recentTicks: [], statusUpdatedAtMs: 1000 } },
        activeTags: {},
        seenMsgIds: {},
      },
      email: {},
    });
    const realFetch = global.fetch;
    let mutedMidSync = false;
    try {
      global.fetch = async (url, init) => {
        const body = init && init.body ? String(init.body) : '';
        if (body.includes('list-chats')) {
          if (!mutedMidSync) {
            mutedMidSync = true;
            // User taps Mute GC right in the middle of cron list-chats!
            await handleRequest(makeReq('/api/brief', { method: 'POST', body: { action: 'mute_gc', jid: gcJid } }), env);
          }
          return new Response(JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            result: { content: [{ type: 'text', text: JSON.stringify([{ jid: gcJid, name: 'Spammy GC', lastMessageTimestamp: '2' }]) }] },
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { content: [{ type: 'text', text: '{}' }] } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      };
      const syncRes = await worker.handleScheduledSync(env, { scheduledTime: Date.now() }, { force: true });
      assert.strictEqual(syncRes.ok, true);
      const saved = doStore.get('automata');
      assert.strictEqual(saved.wa.gcStats[gcJid].status, 'muted', 'Expected mid-sync Mute GC to survive cron overwrite');
    } finally {
      global.fetch = realFetch;
    }
  });

  // v34 Correctness tests
  await test('v34: ICS handles STATUS:CANCELLED, RECURRENCE-ID, TZID, DURATION, multi-day timed, DAILY BYDAY, and MONTHLY nth-weekday', async () => {
    const ics = [
      'BEGIN:VCALENDAR',
      'BEGIN:VEVENT',
      'UID:cancelled-1',
      'SUMMARY:Cancelled Meeting',
      'STATUS:CANCELLED',
      'DTSTART:20260615T090000Z',
      'DTEND:20260615T100000Z',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:series-1',
      'SUMMARY:Daily Standup',
      'DTSTART;TZID=Europe/London:20260601T093000',
      'DURATION:PT30M',
      'RRULE:FREQ=DAILY;BYDAY=MO,TU,WE,TH,FR',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:series-1',
      'RECURRENCE-ID;TZID=Europe/London:20260615T093000',
      'SUMMARY:Standup Moved',
      'DTSTART;TZID=Europe/London:20260615T110000',
      'DURATION:PT45M',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:ny-call',
      'SUMMARY:NYC Sync',
      'DTSTART;TZID=America/New_York:20260615T100000',
      'DURATION:PT1H',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:overnight',
      'SUMMARY:Late Deploy',
      'DTSTART:20260615T220000Z',
      'DTEND:20260616T020000Z',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:monthly-2tu',
      'SUMMARY:Board Check',
      'DTSTART:20260609T140000Z',
      'DURATION:PT1H',
      'RRULE:FREQ=MONTHLY;BYDAY=2TU',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const evs = parseIcsEvents(ics);
    const eventOccursOnDay = worker.eventOccursOnDay;

    // 2026-06-15 is Monday (BST = UTC+1)
    const mon = { year: 2026, month: 6, day: 15, dow: 1, dateKey: '2026-06-15' };
    const tue = { year: 2026, month: 6, day: 16, dow: 2, dateKey: '2026-06-16' };
    const sat = { year: 2026, month: 6, day: 13, dow: 6, dateKey: '2026-06-13' };
    const secondTueJuly = { year: 2026, month: 7, day: 14, dow: 2, dateKey: '2026-07-14' };
    const firstTueJuly = { year: 2026, month: 7, day: 7, dow: 2, dateKey: '2026-07-07' };

    const cancelled = evs.find((e) => e.uid === 'cancelled-1');
    assert.strictEqual(eventOccursOnDay(cancelled, mon, 'Europe/London'), null);

    const standupMaster = evs.find((e) => e.uid === 'series-1' && !e.recurrenceId);
    assert.strictEqual(eventOccursOnDay(standupMaster, sat, 'Europe/London'), null, 'DAILY BYDAY weekdays should skip Saturday');
    assert.strictEqual(eventOccursOnDay(standupMaster, mon, 'Europe/London').startMins, 9 * 60 + 30);

    const ny = evs.find((e) => e.uid === 'ny-call');
    const nyOcc = eventOccursOnDay(ny, mon, 'Europe/London');
    assert(nyOcc && nyOcc.startMins === 15 * 60 && nyOcc.endMins === 16 * 60, 'Expected 10:00 EDT = 15:00 BST');

    const overnight = evs.find((e) => e.uid === 'overnight');
    const day2Occ = eventOccursOnDay(overnight, tue, 'Europe/London');
    assert(day2Occ && day2Occ.startMins === 0 && day2Occ.endMins === 3 * 60, 'Expected overnight UTC 02:00 = 03:00 BST on day 2');

    const monthly = evs.find((e) => e.uid === 'monthly-2tu');
    assert(eventOccursOnDay(monthly, secondTueJuly, 'Europe/London'), 'Expected 2nd Tuesday of July match');
    assert.strictEqual(eventOccursOnDay(monthly, firstTueJuly, 'Europe/London'), null, 'Expected 1st Tuesday of July rejected');
  });

  await test('v34: Email >10 unread does not auto-clear older cards; Muse for_mode respected even in MUSE mode', async () => {
    const DeskStateDO = worker.DeskStateDO;
    const doStore = new Map();
    const doInstance = new DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = { fetch: (req) => doInstance.fetch(req) };
    const env = makeEnv({
      APP_PIN: '',
      AUTOMATA_EMAIL_URL: 'https://mail.test/mcp',
      AUTOMATA_EMAIL_TOKEN: 'tok-a',
      DESK_STATE: { idFromName: () => 'global', get: () => doStub },
    });
    const authHeader = { Authorization: 'Bearer ' + env.MUSE_TOKEN };

    // Seed an active card for email #12 (still unread, beyond top-10 slice)
    await handleRequest(makeReq('/api/muse/notif', {
      method: 'POST',
      headers: authHeader,
      body: { message: 'Older unread email', source: 'Outlook', tag: 'mail:id-12', ttlMinutes: 60 },
    }), env);
    doStore.set('automata', { wa: {}, email: {} });

    const emails = Array.from({ length: 12 }, (_, idx) => ({
      id: 'id-' + (idx + 1),
      subject: 'Email ' + (idx + 1),
      from: 'Sender',
      timestamp: Date.now(),
    }));
    const realFetch = global.fetch;
    try {
      global.fetch = async () => new Response(JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        result: { content: [{ type: 'text', text: JSON.stringify(emails) }] },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      await worker.handleScheduledSync(env, { scheduledTime: Date.now() }, { force: true });
      const liveAfter = await (await handleRequest(makeReq('/api/live'), env)).json();
      assert(liveAfter.brief.feed.some((c) => c.tag === 'mail:id-12'), 'Expected unread mail:id-12 NOT auto-cleared');
    } finally {
      global.fetch = realFetch;
    }

    // Muse for_mode='coding' should NOT match when Muse sets mode='prayer'
    await handleRequest(makeReq('/api/muse/mode', {
      method: 'POST',
      headers: authHeader,
      body: { mode: 'prayer', detail: 'Maghrib break' },
    }), env);
    await handleRequest(makeReq('/api/muse/focus', {
      method: 'POST',
      headers: authHeader,
      body: { text: 'Finish coding module', for_mode: 'coding' },
    }), env);
    const briefAfter = await (await handleRequest(makeReq('/api/brief'), env)).json();
    assert.notStrictEqual(briefAfter.focusBrief.text, 'Finish coding module', 'Expected for_mode=coding hidden during MUSE mode=prayer');
  });

  // v35 Security, clarity & cost hardening tests
  await test('v35: GET /api/brief rejects mutations (405), cross-origin POST blocked (403), /emulator.html returns 404, security headers set', async () => {
    const env = makeEnv({ APP_PIN: '' });
    assert.strictEqual((await handleRequest(makeReq('/api/brief?clear=1'), env)).status, 405);
    assert.strictEqual((await handleRequest(makeReq('/api/brief?dismiss=abc'), env)).status, 405);
    assert.strictEqual((await handleRequest(makeReq('/api/brief?mute_gc=123@g.us'), env)).status, 405);
    assert.strictEqual((await handleRequest(makeReq('/api/brief', {
      method: 'POST',
      headers: { Origin: 'https://evil.example' },
      body: { action: 'clear' },
    }), env)).status, 403);
    assert.strictEqual((await handleRequest(makeReq('/emulator.html'), env)).status, 404);
    assert.strictEqual((await handleRequest(makeReq('/ai-widgets.html'), env)).status, 404);

    const liveRes = await handleRequest(makeReq('/api/live'), env);
    assert.strictEqual(liveRes.headers.get('x-frame-options'), null, 'Must omit X-Frame-Options so WebLaunch file:// iframe can load');
    assert.strictEqual(liveRes.headers.get('x-content-type-options'), 'nosniff');
    assert.strictEqual(liveRes.headers.get('referrer-policy'), 'no-referrer');
    const unlockRes = await handleRequest(makeReq('/unlock'), env);
    assert.strictEqual(unlockRes.headers.get('x-frame-options'), null, 'Must omit X-Frame-Options on /unlock for WebLaunch');
  });

  await test('v35: unlock rate limit uses DeskStateDO (0 KV writes) and logout bumps sessionEpoch', async () => {
    const DeskStateDO = worker.DeskStateDO;
    const doStore = new Map();
    let kvOps = 0;
    const doInstance = new DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = { fetch: (req) => doInstance.fetch(req) };
    const env = makeEnv({
      APP_PIN: 'secret99',
      DESK_STATE: { idFromName: () => 'global', get: () => doStub },
      DESK_KV: {
        async get() { kvOps += 1; return null; },
        async put() { kvOps += 1; },
        async delete() { kvOps += 1; },
      },
    });

    // Unlock, verify API works, logout revokes the cookie!
    const okRes = await handleRequest(makeReq('/api/unlock', { method: 'POST', body: { pin: 'secret99' } }), env);
    assert.strictEqual(okRes.status, 200);
    const setCookies = typeof okRes.headers.getSetCookie === 'function'
      ? okRes.headers.getSetCookie()
      : [okRes.headers.get('set-cookie') || ''];
    const sessionPair = extractCookiePair(setCookies.find((c) => c.startsWith('kdb_session=')));
    assert.strictEqual((await handleRequest(makeReq('/api/activity', { headers: { Cookie: sessionPair } }), env)).status, 200);
    await handleRequest(makeReq('/api/logout', { method: 'POST', headers: { Cookie: sessionPair } }), env);
    assert.strictEqual((await handleRequest(makeReq('/api/activity', { headers: { Cookie: sessionPair } }), env)).status, 401);

    // 10 bad guesses trigger 429 with 0 KV ops
    for (let i = 0; i < 10; i++) {
      await handleRequest(makeReq('/api/unlock', {
        method: 'POST',
        headers: { 'cf-connecting-ip': '203.0.113.5' },
        body: { pin: 'wrong' },
      }), env);
    }
    const blocked = await handleRequest(makeReq('/api/unlock', {
      method: 'POST',
      headers: { 'cf-connecting-ip': '203.0.113.5' },
      body: { pin: 'secret99' },
    }), env);
    assert.strictEqual(blocked.status, 429);
    assert.strictEqual(kvOps, 0, 'Expected 0 KV ops for unlock rate limiting & logout epoch');
  });

  await test('v35: /unlock page includes -webkit-box-sizing, XHR timeout, and escaped error display', async () => {
    const html = await (await handleRequest(makeReq('/unlock'), makeEnv())).text();
    assert(html.includes('-webkit-box-sizing: border-box'));
    assert(html.includes('xhr.timeout = 10000'));
    assert(html.includes('escErr(data.error)'));
  });

  // v36 Pixel AI Summaries, Relevance Filter, 3-Layer Contact Names & Boilerplate Strip
  await test('v36: stripNotifBoilerplate removes waiting/unread boilerplate from Muse & Automata cards', async () => {
    assert.strictEqual(
      worker.stripNotifBoilerplate('Simra: waiting on your response. Free at 5?'),
      'Simra. Free at 5?'
    );
    assert.strictEqual(
      worker.stripNotifBoilerplate('WhatsApp: Zaina sent a message and is waiting on your response. Coming now'),
      'Zaina. Coming now'
    );
    assert.strictEqual(
      worker.stripNotifBoilerplate('Simulated Outlook: UCL term 2 starts Mon 11 Jan. A message has been sent and is waiting on your response.'),
      'UCL term 2 starts Mon 11 Jan.'
    );
    assert.strictEqual(
      worker.stripNotifBoilerplate('Email, UCL: Lab 3 due Friday. Unread email waiting to be opened.'),
      'Email, UCL: Lab 3 due Friday.'
    );

    const env = makeEnv({ APP_PIN: '', GEMINI_API_KEY: '' });
    const authHeader = { Authorization: 'Bearer ' + env.MUSE_TOKEN };
    await handleRequest(makeReq('/api/muse/notif', {
      method: 'POST',
      headers: authHeader,
      body: { message: 'Zaina: waiting on your response. Go snap', source: 'WhatsApp', tag: 'wa:zaina-clean' },
    }), env);
    const live = await (await handleRequest(makeReq('/api/live'), env)).json();
    const card = live.brief.feed.find((c) => c.tag === 'wa:zaina-clean');
    assert(card);
    assert(!/waiting on your response/i.test(card.headline + ' ' + card.body + ' ' + card.message));
  });

  await test('v36: Pixel triage splits KEEP into feed and IGNORE into filteredFeed; 3-layer WhatsApp contact names work with 0 KV ops', async () => {
    const DeskStateDO = worker.DeskStateDO;
    const doStore = new Map();
    let kvOps = 0;
    const doInstance = new DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = { fetch: (req) => doInstance.fetch(req) };
    const env = makeEnv({
      APP_PIN: '',
      GEMINI_API_KEY: 'test-gem-key',
      AUTOMATA_WA_URL: 'https://automata.test/mcp',
      AUTOMATA_WA_TOKEN: 'wa-tok',
      DESK_STATE: { idFromName: () => 'global', get: () => doStub },
      DESK_KV: {
        async get() { kvOps += 1; return null; },
        async put() { kvOps += 1; },
        async delete() { kvOps += 1; },
      },
    });
    const authHeader = { Authorization: 'Bearer ' + env.MUSE_TOKEN };
    const lidJid = '123456789012@lid';
    const promoJid = '447700900888@s.whatsapp.net';

    // Save manual alias via MCP set_whatsapp_contact_name
    const mcpInfo = await (await handleRequest(makeReq('/mcp/info'), env)).json();
    assert(mcpInfo.tools.includes('set_whatsapp_contact_name'), 'Expected set_whatsapp_contact_name in /mcp/info');
    const aliasRes = await (await handleRequest(makeReq('/mcp', {
      method: 'POST',
      headers: authHeader,
      body: {
        jsonrpc: '2.0',
        id: 7,
        method: 'tools/call',
        params: { name: 'set_whatsapp_contact_name', arguments: { jid_or_number: lidJid, name: 'Mama' } },
      },
    }), env)).json();
    const aliasPayload = JSON.parse(aliasRes.result.content[0].text);
    assert.strictEqual(aliasPayload.ok, true);
    assert.strictEqual(aliasPayload.contact.name, 'Mama');

    const realFetch = global.fetch;
    try {
      global.fetch = async (url, init) => {
        const u = String(url);
        const body = init && init.body ? String(init.body) : '';
        if (u.includes('generativelanguage.googleapis.com')) {
          const isPromo = body.includes('50% off sale');
          const txt = isPromo
            ? 'IGNORE: Automated retail sale promo message.'
            : 'KEEP: Asking when you will be home for dinner tonight.';
          return new Response(JSON.stringify({ output_text: txt }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (body.includes('list-chats')) {
          return new Response(JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            result: {
              content: [{
                type: 'text',
                text: JSON.stringify([
                  { jid: lidJid, name: '+44\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u202200', lastMessageTimestamp: '2026-12-31T20:00:00Z' },
                  { jid: promoJid, name: '+447700900888', lastMessageTimestamp: '2026-12-31T20:01:00Z' },
                ]),
              }],
            },
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (body.includes('read-messages') && body.includes(lidJid)) {
          return new Response(JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            result: {
              content: [{
                type: 'text',
                text: JSON.stringify({
                  messages: [
                    { id: 'm1', timestamp: '2026-12-31T20:00:00Z', fromMe: false, text: 'Are you home soon?' },
                    { id: 'm0', timestamp: '2026-12-31T19:59:00Z', fromMe: false, text: 'Dinner is ready at 8' },
                  ],
                }),
              }],
            },
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (body.includes('read-messages') && body.includes(promoJid)) {
          return new Response(JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            result: {
              content: [{
                type: 'text',
                text: JSON.stringify({
                  messages: [
                    { id: 'p1', timestamp: '2026-12-31T20:01:00Z', fromMe: false, pushName: 'Store Alerts', text: '50% off sale ends midnight!' },
                  ],
                }),
              }],
            },
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response('{}', { status: 200 });
      };

      await worker.handleScheduledSync(env, { scheduledTime: Date.parse('2026-12-31T20:02:00Z') }, { force: true });
      const live = await (await handleRequest(makeReq('/api/live'), env)).json();

      // Relevant message uses manual alias "Mama" and Gemini summary, with multi-message rawDetail
      assert.strictEqual(live.brief.feed.length, 1);
      assert.strictEqual(live.brief.feed[0].headline, 'Mama');
      assert(live.brief.feed[0].body.includes('dinner tonight'));
      assert(live.brief.feed[0].rawDetail.includes('Dinner is ready at 8'));
      assert(live.brief.feed[0].rawDetail.includes('Are you home soon?'));

      // Promo message auto-learned pushName "Store Alerts" and got bundled into filteredFeed
      assert.strictEqual(live.brief.filteredCount, 1);
      assert.strictEqual(live.brief.filteredFeed[0].headline, 'Store Alerts');
      assert.strictEqual(kvOps, 0, 'Expected 0 KV ops for v36 contact aliases and triage');
    } finally {
      global.fetch = realFetch;
    }
  });

  await test('v38: set_whatsapp_contact_name immediately renames live Unknown Contact cards in DeskStateDO', async () => {
    const DeskStateDO = worker.DeskStateDO;
    const doStore = new Map();
    const doInstance = new DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = { fetch: (req) => doInstance.fetch(req) };
    const env = makeEnv({
      APP_PIN: '',
      GEMINI_API_KEY: '',
      DESK_STATE: { idFromName: () => 'global', get: () => doStub },
    });
    const authHeader = { Authorization: 'Bearer ' + env.MUSE_TOKEN };
    const lidJid = '244087571611692@lid';

    // Seed a live card with "Unknown Contact" headline and body
    await handleRequest(makeReq('/api/muse/notif', {
      method: 'POST',
      headers: authHeader,
      body: {
        message: 'Unknown Contact. Unknown contact asks if they have vegan options',
        source: 'WhatsApp',
        tag: 'wa:' + lidJid,
      },
    }), env);

    // Rename contact via MCP set_whatsapp_contact_name
    const aliasRes = await (await handleRequest(makeReq('/mcp', {
      method: 'POST',
      headers: authHeader,
      body: {
        jsonrpc: '2.0',
        id: 8,
        method: 'tools/call',
        params: { name: 'set_whatsapp_contact_name', arguments: { jid_or_number: lidJid, name: 'Roxane' } },
      },
    }), env)).json();
    const payload = JSON.parse(aliasRes.result.content[0].text);
    assert.strictEqual(payload.ok, true);
    assert.strictEqual(payload.renamedNotifs, 1);

    const live = await (await handleRequest(makeReq('/api/live'), env)).json();
    const card = live.brief.feed.find((c) => c.tag === 'wa:' + lidJid);
    assert(card, 'Expected renamed card on live board');
    assert.strictEqual(card.headline, 'Roxane');
    assert.strictEqual(card.body, 'Roxane asks if they have vegan options');
    assert.strictEqual(card.message, 'Roxane. Roxane asks if they have vegan options');
  });

  await test('v39: restore_filtered moves card to main board and alwaysKeep overrides Gemini IGNORE with 0 KV ops', async () => {
    const DeskStateDO = worker.DeskStateDO;
    const doStore = new Map();
    let kvOps = 0;
    const doInstance = new DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = { fetch: (req) => doInstance.fetch(req) };
    const env = makeEnv({
      APP_PIN: '',
      GEMINI_API_KEY: 'test-gem-key',
      AUTOMATA_WA_URL: 'https://automata.test/mcp',
      AUTOMATA_WA_TOKEN: 'wa-tok',
      DESK_STATE: { idFromName: () => 'global', get: () => doStub },
      DESK_KV: {
        async get() { kvOps += 1; return null; },
        async put() { kvOps += 1; },
        async delete() { kvOps += 1; },
      },
    });
    const authHeader = { Authorization: 'Bearer ' + env.MUSE_TOKEN };
    const simraJid = '447700900123@s.whatsapp.net';

    // Seed a filtered (lowPriority: true) WhatsApp card
    await doInstance.fetch(new Request('https://do.internal/notifs/set', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        item: {
          id: 'filt-simra-1',
          source: 'WhatsApp',
          tag: 'wa:' + simraJid,
          priority: 'high',
          lowPriority: true,
          headline: 'Simra',
          body: 'Course is hectic today',
          message: 'Simra. Course is hectic today',
          pushedAt: '21:00',
          createdAtMs: Date.now(),
          expiresAtMs: Date.now() + 60 * 60 * 1000,
        },
      }),
    }));

    const restored = await (await handleRequest(makeReq('/api/brief', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://desk-test.workers.dev' },
      body: { action: 'restore_filtered', id: 'filt-simra-1', alwaysKeep: true },
    }), env)).json();
    assert.strictEqual(restored.restored, true);
    assert.strictEqual(restored.alwaysKept, true);
    assert.strictEqual(restored.filteredCount, 0);
    assert.strictEqual(restored.feed.length, 1);
    assert.strictEqual(restored.feed[0].headline, 'Simra');
    assert.strictEqual(kvOps, 0, 'Expected 0 KV ops on restore_filtered');

    // Subsequent sync where Gemini returns IGNORE must STILL keep Simra on main board with summary
    const realFetch = global.fetch;
    try {
      global.fetch = async (url, init) => {
        const u = String(url);
        const body = init && init.body ? String(init.body) : '';
        if (u.includes('generativelanguage.googleapis.com')) {
          return new Response(JSON.stringify({ output_text: 'IGNORE: Casual update about studying.' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (body.includes('list-chats')) {
          return new Response(JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            result: {
              content: [{
                type: 'text',
                text: JSON.stringify([{ jid: simraJid, name: 'Simra', lastMessageTimestamp: '2026-12-31T21:10:00Z' }]),
              }],
            },
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (body.includes('read-messages')) {
          return new Response(JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            result: {
              content: [{
                type: 'text',
                text: JSON.stringify({
                  messages: [{ id: 's2', timestamp: '2026-12-31T21:10:00Z', fromMe: false, text: 'Still studying late tonight' }],
                }),
              }],
            },
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response('{}', { status: 200 });
      };

      await worker.handleScheduledSync(env, { scheduledTime: Date.parse('2026-12-31T21:11:00Z') }, { force: true });
      const live = await (await handleRequest(makeReq('/api/live'), env)).json();
      assert.strictEqual(live.brief.filteredCount, 0, 'alwaysKeep must override Gemini IGNORE');
      assert.strictEqual(live.brief.feed.length, 1);
      assert.strictEqual(live.brief.feed[0].headline, 'Simra');
      assert(live.brief.feed[0].body.includes('studying'), 'Should preserve Gemini summary text');
      assert.strictEqual(kvOps, 0, 'Expected 0 KV ops across alwaysKeep sync');
    } finally {
      global.fetch = realFetch;
    }
  });

  await test('v39: GET /api/health requires PIN or Bearer auth, returns sanitized telemetry, and leaks zero secrets', async () => {
    const DeskStateDO = worker.DeskStateDO;
    const doStore = new Map();
    const doInstance = new DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = { fetch: (req) => doInstance.fetch(req) };
    const env = makeEnv({
      APP_PIN: '4321',
      GEMINI_API_KEY: 'super-secret-gemini-key',
      CALENDAR_ICS_URLS: 'https://calendar.google.com/calendar/ical/secret/private-abcdef0123456789/basic.ics',
      AUTOMATA_WA_URL: 'https://automata.test/mcp',
      AUTOMATA_WA_TOKEN: 'super-secret-wa-token',
      DESK_STATE: { idFromName: () => 'global', get: () => doStub },
    });

    // Unauthenticated blocked
    const unauthRes = await handleRequest(makeReq('/api/health'), env);
    assert.strictEqual(unauthRes.status, 401);

    // Bearer MUSE_TOKEN succeeds
    const bearerRes = await handleRequest(makeReq('/api/health', {
      headers: { Authorization: 'Bearer ' + env.MUSE_TOKEN },
    }), env);
    assert.strictEqual(bearerRes.status, 200);
    const bearerText = await bearerRes.text();
    assert(!bearerText.includes('super-secret-gemini-key'), 'Must not leak Gemini key');
    assert(!bearerText.includes('private-abcdef0123456789'), 'Must not leak calendar URL');
    assert(!bearerText.includes('super-secret-wa-token'), 'Must not leak WA token');
    const h = JSON.parse(bearerText);
    assert.strictEqual(h.ok, true);
    assert.strictEqual(h.uiVersion, worker.UI_VERSION);
    assert(h.laptop && h.whatsapp && h.email && h.gemini && h.calendar && h.board);

    // Session cookie also succeeds
    const unlockResp = await handleRequest(makeReq('/api/unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: { pin: '4321' },
    }), env);
    const setCookies = unlockResp.headers.getSetCookie ? unlockResp.headers.getSetCookie() : [unlockResp.headers.get('set-cookie')];
    const cookieHeader = setCookies.map((c) => c.split(';')[0]).join('; ');
    const cookieRes = await handleRequest(makeReq('/api/health', { headers: { Cookie: cookieHeader } }), env);
    assert.strictEqual(cookieRes.status, 200);
  });

  await test('v39: /settings and /api/settings are PIN-gated, enforce same-origin POST, and manage contacts, alwaysKeep, and GCs with 0 KV ops', async () => {
    const DeskStateDO = worker.DeskStateDO;
    const doStore = new Map();
    let kvOps = 0;
    const doInstance = new DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = { fetch: (req) => doInstance.fetch(req) };
    const env = makeEnv({
      APP_PIN: '5678',
      GEMINI_API_KEY: '',
      DESK_STATE: { idFromName: () => 'global', get: () => doStub },
      DESK_KV: {
        async get() { kvOps += 1; return null; },
        async put() { kvOps += 1; },
        async delete() { kvOps += 1; },
      },
    });
    const authHeader = { Authorization: 'Bearer ' + env.MUSE_TOKEN };
    const lidJid = '999888777666@lid';
    const gcJid = '120363000111@g.us';

    // Without PIN cookie -> 302 to /unlock
    const unauthPage = await handleRequest(makeReq('/settings'), env);
    assert.strictEqual(unauthPage.status, 302);
    assert.strictEqual(unauthPage.headers.get('location'), '/unlock');
    const unauthApi = await handleRequest(makeReq('/api/settings'), env);
    assert.strictEqual(unauthApi.status, 401);

    // Seed an Unknown Contact live card
    await handleRequest(makeReq('/api/muse/notif', {
      method: 'POST',
      headers: authHeader,
      body: {
        message: 'Unknown Contact. Unknown contact asks about Friday',
        source: 'WhatsApp',
        tag: 'wa:' + lidJid,
      },
    }), env);

    // Unlock to obtain session cookie
    const unlockResp = await handleRequest(makeReq('/api/unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: { pin: '5678' },
    }), env);
    const setCookies = unlockResp.headers.getSetCookie ? unlockResp.headers.getSetCookie() : [unlockResp.headers.get('set-cookie')];
    const cookieHeader = setCookies.map((c) => c.split(';')[0]).join('; ');

    // GET /settings succeeds with X-Frame-Options: DENY and CSP frame-ancestors 'none'
    const pageRes = await handleRequest(makeReq('/settings', { headers: { Cookie: cookieHeader } }), env);
    assert.strictEqual(pageRes.status, 200);
    assert.strictEqual(pageRes.headers.get('x-frame-options'), 'DENY');
    assert((pageRes.headers.get('content-security-policy') || '').includes("frame-ancestors 'none'"));
    const pageHtml = await pageRes.text();
    assert(pageHtml.includes('Dashboard Settings'));

    // Cross-origin POST blocked
    const xOrigin = await handleRequest(makeReq('/api/settings', {
      method: 'POST',
      headers: { Cookie: cookieHeader, 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: { action: 'save_contact', jid: lidJid, name: 'Evil' },
    }), env);
    assert.strictEqual(xOrigin.status, 403);

    // GET /api/settings exposes unnamedChats
    const initSettings = await (await handleRequest(makeReq('/api/settings', { headers: { Cookie: cookieHeader } }), env)).json();
    assert.strictEqual(initSettings.unnamedChats.length, 1);
    assert.strictEqual(initSettings.unnamedChats[0].jid, lidJid);

    // save_contact renames live card immediately
    const saveRes = await (await handleRequest(makeReq('/api/settings', {
      method: 'POST',
      headers: { Cookie: cookieHeader, 'Content-Type': 'application/json', Origin: 'https://desk-test.workers.dev' },
      body: { action: 'save_contact', jid: lidJid, name: 'Roxane' },
    }), env)).json();
    assert.strictEqual(saveRes.ok, true);
    assert.strictEqual(saveRes.result.renamedNotifs, 1);
    assert.strictEqual(saveRes.settings.unnamedChats.length, 0);
    assert.strictEqual(saveRes.settings.contacts[0].name, 'Roxane');

    const liveAfterRename = await (await handleRequest(makeReq('/api/live', { headers: { Cookie: cookieHeader } }), env)).json();
    assert.strictEqual(liveAfterRename.brief.feed[0].headline, 'Roxane');

    // add_always_keep & remove_always_keep
    const addAk = await (await handleRequest(makeReq('/api/settings', {
      method: 'POST',
      headers: { Cookie: cookieHeader, 'Content-Type': 'application/json', Origin: 'https://desk-test.workers.dev' },
      body: { action: 'add_always_keep', key: 'Simra', label: 'Simra' },
    }), env)).json();
    assert.strictEqual(addAk.ok, true);
    assert.strictEqual(addAk.settings.alwaysKeep.length, 1);
    const remAk = await (await handleRequest(makeReq('/api/settings', {
      method: 'POST',
      headers: { Cookie: cookieHeader, 'Content-Type': 'application/json', Origin: 'https://desk-test.workers.dev' },
      body: { action: 'remove_always_keep', key: 'name:simra' },
    }), env)).json();
    assert.strictEqual(remAk.ok, true);
    assert.strictEqual(remAk.settings.alwaysKeep.length, 0);

    // set_gc_status
    const gcRes = await (await handleRequest(makeReq('/api/settings', {
      method: 'POST',
      headers: { Cookie: cookieHeader, 'Content-Type': 'application/json', Origin: 'https://desk-test.workers.dev' },
      body: { action: 'set_gc_status', jid: gcJid, status: 'muted' },
    }), env)).json();
    assert.strictEqual(gcRes.ok, true);
    assert.strictEqual(gcRes.settings.groupChats[0].status, 'muted');

    // delete_contact
    const delContact = await (await handleRequest(makeReq('/api/settings', {
      method: 'POST',
      headers: { Cookie: cookieHeader, 'Content-Type': 'application/json', Origin: 'https://desk-test.workers.dev' },
      body: { action: 'delete_contact', jid: lidJid },
    }), env)).json();
    assert.strictEqual(delContact.ok, true);
    assert.strictEqual(delContact.settings.contacts.length, 0);

    assert.strictEqual(kvOps, 0, 'Expected 0 KV ops across /settings workflow');
  });

  await test('syncAutomataWhatsApp auto-expires group chats after 45m while keeping DMs at 12h', async () => {
    const DeskStateDO = worker.DeskStateDO;
    const doStore = new Map();
    const doInstance = new DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = { fetch: (req) => doInstance.fetch(req) };
    const env = makeEnv({
      APP_PIN: '',
      GEMINI_API_KEY: '',
      AUTOMATA_WA_URL: 'https://automata.test/mcp',
      AUTOMATA_WA_TOKEN: 'wa-tok',
      DESK_STATE: { idFromName: () => 'global', get: () => doStub },
    });
    const dmJid = '447700900321@s.whatsapp.net';
    const gcJid = '120363999000@g.us';
    const realFetch = global.fetch;
    try {
      global.fetch = async (url, init) => {
        const body = init && init.body ? String(init.body) : '';
        if (body.includes('list-chats')) {
          return new Response(JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            result: {
              content: [{
                type: 'text',
                text: JSON.stringify([
                  { jid: dmJid, name: 'Roxane', lastMessageTimestamp: '2026-12-31T22:30:00Z' },
                  { jid: gcJid, name: 'UCL Group', lastMessageTimestamp: '2026-12-31T22:31:00Z' },
                ]),
              }],
            },
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (body.includes('read-messages') && body.includes(dmJid)) {
          return new Response(JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            result: {
              content: [{
                type: 'text',
                text: JSON.stringify({ messages: [{ id: 'dm1', timestamp: '2026-12-31T22:30:00Z', fromMe: false, text: 'Hey!' }] }),
              }],
            },
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (body.includes('read-messages') && body.includes(gcJid)) {
          return new Response(JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            result: {
              content: [{
                type: 'text',
                text: JSON.stringify({ messages: [{ id: 'gc1', timestamp: '2026-12-31T22:31:00Z', fromMe: false, text: 'Anyone at the library?' }] }),
              }],
            },
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response('{}', { status: 200 });
      };

      const beforeMs = Date.now();
      await worker.handleScheduledSync(env, { scheduledTime: Date.parse('2026-12-31T22:32:00Z') }, { force: true });
      const afterMs = Date.now();
      const storedNotifs = doStore.get('notifs') || [];
      const dmCard = storedNotifs.find((n) => n.tag === 'wa:' + dmJid);
      const gcCard = storedNotifs.find((n) => n.tag === 'wa:' + gcJid);
      assert(dmCard && gcCard, 'Expected both DM and GC cards stored');
      const dmTtlMin = (dmCard.expiresAtMs - beforeMs) / 60000;
      const gcTtlMin = (gcCard.expiresAtMs - afterMs) / 60000;
      assert(dmTtlMin >= 719 && dmTtlMin <= 721, 'Expected ~720m TTL for DM, got ' + dmTtlMin);
      assert(gcTtlMin >= 44 && gcTtlMin <= 46, 'Expected ~45m TTL for GC, got ' + gcTtlMin);
    } finally {
      global.fetch = realFetch;
    }
  });

  await test('calendar-aware activity predicts Quran/Class/Meeting over laptop Coding and ignores Delivered events', async () => {
    assert.deepStrictEqual(worker.classifyCalendarEvent('Quran class'), { mode: 'prayer', label: 'Quran' });
    assert.deepStrictEqual(worker.classifyCalendarEvent('UCL Lecture'), { mode: 'studying', label: 'Class' });
    assert.deepStrictEqual(worker.classifyCalendarEvent('Team sync meeting'), { mode: 'comms', label: 'Meeting' });
    assert.deepStrictEqual(worker.classifyCalendarEvent('Visit the park with Family'), { mode: 'away', label: 'Away' });
    assert.strictEqual(worker.classifyCalendarEvent('Delivered: ASICS Shoes'), null);

    // Picks shortest overlapping event and ignores passive Delivered event
    const parsedCal = parseIcsEvents([
      'BEGIN:VCALENDAR',
      'BEGIN:VEVENT',
      'SUMMARY:Study Block',
      'DTSTART;TZID=Europe/London:20261231T210000',
      'DTEND;TZID=Europe/London:20261231T233000',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'SUMMARY:Quran class',
      'DTSTART;TZID=Europe/London:20261231T220000',
      'DTEND;TZID=Europe/London:20261231T230000',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'SUMMARY:Delivered: Package',
      'DTSTART;TZID=Europe/London:20261231T221500',
      'DTEND;TZID=Europe/London:20261231T224500',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n'));
    const zCheck = { year: 2026, month: 12, day: 31, dow: 4, dowLabel: 'Thu', dateKey: '2026-12-31', nowMins: 22 * 60 + 20 };
    const picked = worker.findActiveCalendarActivity({ rawEvents: parsedCal }, zCheck, 'Europe/London');
    assert(picked, 'Expected active event');
    assert.strictEqual(picked.title, 'Quran class');
    assert.strictEqual(picked.label, 'Quran');
    assert.strictEqual(picked.mode, 'prayer');
    assert.strictEqual(picked.streakSeconds, 20 * 60);

    // End-to-end: /api/activity prefers active calendar event over laptop coding heartbeat
    const now = new Date();
    const fmt = (dt) => {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Europe/London',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).formatToParts(dt);
      const get = (t) => parts.find((p) => p.type === t).value;
      const hh = get('hour') === '24' ? '00' : get('hour');
      return get('year') + get('month') + get('day') + 'T' + hh + get('minute') + '00';
    };
    const startDt = new Date(now.getTime() - 15 * 60 * 1000);
    const endDt = new Date(now.getTime() + 30 * 60 * 1000);
    const liveIcs = [
      'BEGIN:VCALENDAR',
      'BEGIN:VEVENT',
      'SUMMARY:Quran class',
      'DTSTART;TZID=Europe/London:' + fmt(startDt),
      'DTEND;TZID=Europe/London:' + fmt(endDt),
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const env = makeEnv({
      APP_PIN: '',
      CALENDAR_ICS_URLS: 'https://cal.example.test/live.ics',
    });
    const authHeader = { Authorization: 'Bearer ' + env.MUSE_TOKEN };
    await handleRequest(makeReq('/api/laptop/heartbeat', {
      method: 'POST',
      headers: authHeader,
      body: { mode: 'coding', label: 'Coding', app: 'VS Code', todayFocusSeconds: 1800, live: true },
    }), env);
    const realFetch = global.fetch;
    try {
      global.fetch = async () => new Response(liveIcs, { status: 200, headers: { 'Content-Type': 'text/calendar' } });
      await handleRequest(makeReq('/api/calendar?refresh=1'), env);
      const act = await (await handleRequest(makeReq('/api/activity'), env)).json();
      assert.strictEqual(act.source, 'CALENDAR');
      assert.strictEqual(act.mode, 'prayer');
      assert.strictEqual(act.label, 'Quran');
      assert(act.app.includes('Quran class'));
      assert.strictEqual(act.todayFocusSeconds, 1800);
    } finally {
      global.fetch = realFetch;
    }
  });

  await test('v50: set_day_summary stores per-date Muse summary (0 KV ops), attaches to /api/calendar, and exposes calendar.tomorrow in get_desk_status', async () => {
    const DeskStateDO = worker.DeskStateDO;
    const doStore = new Map();
    let kvOps = 0;
    const kvStore = new Map();
    const doInstance = new DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = {
      fetch(req) { return doInstance.fetch(req); },
    };
    const mockKv = {
      async get(k) {
        if (k !== 'cache:calendar' && k !== 'cache:prayer') kvOps += 1;
        return kvStore.has(k) ? kvStore.get(k) : null;
      },
      async put(k, v) {
        if (k !== 'cache:calendar' && k !== 'cache:prayer') kvOps += 1;
        kvStore.set(k, v);
      },
      async delete(k) {
        if (k !== 'cache:calendar' && k !== 'cache:prayer') kvOps += 1;
        kvStore.delete(k);
      },
    };

    const now = new Date();
    const londonParts = (dt) => {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Europe/London',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).formatToParts(dt);
      const get = (t) => parts.find((p) => p.type === t).value;
      const hh = get('hour') === '24' ? '00' : get('hour');
      return {
        dateKey: get('year') + '-' + get('month') + '-' + get('day'),
        ics: get('year') + get('month') + get('day') + 'T' + hh + get('minute') + '00',
      };
    };
    const tmrDt = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const tmrParts = londonParts(tmrDt);
    const liveIcs = [
      'BEGIN:VCALENDAR',
      'BEGIN:VEVENT',
      'SUMMARY:Morning Lab Briefing',
      'DTSTART;TZID=Europe/London:' + tmrParts.dateKey.replace(/-/g, '') + 'T093000',
      'DTEND;TZID=Europe/London:' + tmrParts.dateKey.replace(/-/g, '') + 'T103000',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    const env = makeEnv({
      APP_PIN: '',
      CALENDAR_ICS_URLS: 'https://cal.example.test/tmr.ics',
      DESK_KV: mockKv,
      DESK_STATE: { idFromName: () => 'global-id', get: () => doStub },
    });
    const authHeader = { Authorization: 'Bearer ' + env.MUSE_TOKEN };

    // Unauthorized checks
    const unauthPost = await handleRequest(makeReq('/api/muse/day-summary', { method: 'POST', body: { text: 'No auth' } }), env);
    assert.strictEqual(unauthPost.status, 401);
    const unauthDel = await handleRequest(makeReq('/api/muse/day-summary', { method: 'DELETE' }), env);
    assert.strictEqual(unauthDel.status, 401);

    // Push tomorrow summary via MCP (0 KV ops)
    const mcpRes = await handleRequest(makeReq('/mcp', {
      method: 'POST',
      headers: authHeader,
      body: {
        jsonrpc: '2.0',
        id: 50,
        method: 'tools/call',
        params: {
          name: 'set_day_summary',
          arguments: {
            date: 'tomorrow',
            text: 'Morning Lab Briefing at 09:30.\nAfternoon free for deep work.',
          },
        },
      },
    }), env);
    assert.strictEqual(mcpRes.status, 200);
    const mcpJson = await mcpRes.json();
    const saved = JSON.parse(mcpJson.result.content[0].text);
    assert.strictEqual(saved.ok, true);
    assert.strictEqual(saved.daySummary.dateKey, tmrParts.dateKey);
    assert(saved.daySummary.text.includes('\n'), 'Newlines should be preserved for expanded modal');
    assert.strictEqual(kvOps, 0, 'Expected 0 KV ops for MCP set_day_summary with DO');

    // Also test REST POST /api/muse/day-summary for an explicit date (0 KV ops)
    const restRes = await handleRequest(makeReq('/api/muse/day-summary', {
      method: 'POST',
      headers: authHeader,
      body: { date: tmrParts.dateKey, text: 'Lab at 09:30.\nKeep evening calm.' },
    }), env);
    assert.strictEqual(restRes.status, 200);
    assert.strictEqual(kvOps, 0, 'Expected 0 KV ops for REST set_day_summary with DO');

    const realFetch = global.fetch;
    try {
      global.fetch = async () => new Response(liveIcs, { status: 200, headers: { 'Content-Type': 'text/calendar' } });
      const calRes = await handleRequest(makeReq('/api/calendar?date=' + tmrParts.dateKey + '&refresh=1'), env);
      assert.strictEqual(calRes.status, 200);
      const calJson = await calRes.json();
      assert(calJson.daySummary, 'Expected daySummary attached to /api/calendar');
      assert.strictEqual(calJson.daySummary.source, 'MUSE');
      assert.strictEqual(calJson.daySummary.dateKey, tmrParts.dateKey);
      assert(calJson.daySummary.text.includes('Lab at 09:30.'));

      // Today has no timed events in liveIcs, so nextUpcoming.dateKey points to tomorrow
      const todayCalRes = await handleRequest(makeReq('/api/calendar'), env);
      assert.strictEqual(todayCalRes.status, 200);
      const todayCalJson = await todayCalRes.json();
      assert(todayCalJson.nextUpcoming && todayCalJson.nextUpcoming.dateKey === tmrParts.dateKey, 'Expected nextUpcoming.dateKey to point to tomorrow');

      // /api/live includes daySummary with 0 extra KV ops
      const kvBeforeLive = kvOps;
      const liveRes = await handleRequest(makeReq('/api/live'), env);
      assert.strictEqual(liveRes.status, 200);
      const liveJson = await liveRes.json();
      assert(liveJson.daySummary && typeof liveJson.daySummary.text === 'string' && liveJson.daySummary.text.length > 0, 'Expected /api/live to include daySummary');
      assert.strictEqual(kvOps, kvBeforeLive, 'Expected 0 extra KV ops on /api/live daySummary');

      const statusRes = await handleRequest(makeReq('/api/muse/status', { headers: authHeader }), env);
      assert.strictEqual(statusRes.status, 200);
      const statusJson = await statusRes.json();
      assert(Array.isArray(statusJson.calendar.tomorrow), 'Expected calendar.tomorrow array');
      assert.strictEqual(statusJson.calendar.tomorrow.length, 1);
      assert.strictEqual(statusJson.calendar.tomorrow[0].title, 'Morning Lab Briefing');
      assert(statusJson.daySummaries && statusJson.daySummaries.tomorrow, 'Expected daySummaries.tomorrow');
      assert.strictEqual(statusJson.daySummaries.tomorrow.dateKey, tmrParts.dateKey);
    } finally {
      global.fetch = realFetch;
    }

    // Invalid date returns 400
    const badRes = await handleRequest(makeReq('/api/muse/day-summary', {
      method: 'POST',
      headers: authHeader,
      body: { date: 'not-a-date', text: 'Oops' },
    }), env);
    assert.strictEqual(badRes.status, 400);

    // Clear via DELETE (0 KV ops)
    const delRes = await handleRequest(makeReq('/api/muse/day-summary?date=' + tmrParts.dateKey, {
      method: 'DELETE',
      headers: authHeader,
    }), env);
    assert.strictEqual(delRes.status, 200);
    assert.strictEqual(kvOps, 0, 'Expected 0 KV ops for DELETE /api/muse/day-summary');
  });

  await test('v53: 24h/5-day weather forecast and Muse set_screentime_note (0 KV ops) work end-to-end', async () => {
    const DeskStateDO = worker.DeskStateDO;
    const doStore = new Map();
    let kvOps = 0;
    const kvStore = new Map();
    const doInstance = new DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = { fetch(req) { return doInstance.fetch(req); } };
    const mockKv = {
      async get(k) {
        if (k !== 'cache:calendar' && k !== 'cache:prayer' && !String(k).startsWith('cache:weather')) kvOps += 1;
        return kvStore.has(k) ? kvStore.get(k) : null;
      },
      async put(k, v) {
        if (k !== 'cache:calendar' && k !== 'cache:prayer' && !String(k).startsWith('cache:weather')) kvOps += 1;
        kvStore.set(k, v);
      },
      async delete(k) {
        if (k !== 'cache:calendar' && k !== 'cache:prayer' && !String(k).startsWith('cache:weather')) kvOps += 1;
        kvStore.delete(k);
      },
    };
    const env = makeEnv({
      APP_PIN: '',
      WEATHER_LAT: '51.5074',
      WEATHER_LON: '-0.1277',
      DESK_KV: mockKv,
      DESK_STATE: { idFromName: () => 'global-id', get: () => doStub },
    });
    const authHeader = { Authorization: 'Bearer ' + env.MUSE_TOKEN };

    // Weather 24h + 5-day daily forecast
    const realFetch = global.fetch;
    try {
      const hTimes = [];
      const hTemps = [];
      const hCodes = [];
      const hRains = [];
      const hDays = [];
      for (let i = 0; i < 30; i++) {
        const dayOff = Math.floor(i / 24);
        const hr = String(i % 24).padStart(2, '0');
        hTimes.push('2026-12-3' + (1 + dayOff) + 'T' + hr + ':00');
        hTemps.push(5 + (i % 7));
        hCodes.push(i % 5 === 0 ? 61 : 3);
        hRains.push(i % 5 === 0 ? 60 : 10);
        hDays.push(i >= 8 && i <= 16 ? 1 : 0);
      }
      global.fetch = async (url) => {
        if (String(url).includes('open-meteo')) {
          return new Response(JSON.stringify({
            current: { time: '2026-12-31T00:00', temperature_2m: 6, apparent_temperature: 4, relative_humidity_2m: 75, weather_code: 3, wind_speed_10m: 10, is_day: 0 },
            hourly: { time: hTimes, temperature_2m: hTemps, weather_code: hCodes, precipitation_probability: hRains, is_day: hDays },
            daily: {
              time: ['2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04'],
              temperature_2m_max: [9, 8, 7, 6, 10],
              temperature_2m_min: [4, 3, 2, 1, 5],
              weather_code: [3, 61, 2, 0, 3],
              precipitation_probability_max: [20, 70, 15, 5, 30],
              sunset: ['2026-12-31T16:00', '2027-01-01T16:01', '2027-01-02T16:02', '2027-01-03T16:03', '2027-01-04T16:04'],
            },
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        throw new Error('Unexpected fetch ' + url);
      };
      const wxRes = await handleRequest(makeReq('/api/weather'), env);
      assert.strictEqual(wxRes.status, 200);
      const wx = await wxRes.json();
      assert.strictEqual(wx.hourly.length, 24, 'Expected 24 hourly weather slots');
      assert.strictEqual(wx.daily.length, 5, 'Expected 5 daily weather slots');
      assert.strictEqual(wx.daily[0].dayLabel, 'Today');
      assert.strictEqual(wx.daily[1].rainChance, 70);
    } finally {
      global.fetch = realFetch;
    }

    // Unauthorized checks for /api/muse/screentime-note
    assert.strictEqual((await handleRequest(makeReq('/api/muse/screentime-note', { method: 'POST', body: { text: 'No' } }), env)).status, 401);
    assert.strictEqual((await handleRequest(makeReq('/api/muse/screentime-note', { method: 'DELETE' }), env)).status, 401);

    // Local fallback before Muse pushes a note
    const stFallback = await (await handleRequest(makeReq('/api/screentime'), env)).json();
    assert(stFallback.screenTimeNote && stFallback.screenTimeNote.source === 'LOCAL', 'Expected LOCAL fallback note');

    // Push via MCP set_screentime_note (0 KV ops)
    const mcpRes = await handleRequest(makeReq('/mcp', {
      method: 'POST',
      headers: authHeader,
      body: {
        jsonrpc: '2.0',
        id: 53,
        method: 'tools/call',
        params: {
          name: 'set_screentime_note',
          arguments: { date: 'today', text: 'Big build sprint on Desk Buddy today.\nTime to rest after midnight.' },
        },
      },
    }), env);
    assert.strictEqual(mcpRes.status, 200);
    const mcpJson = await mcpRes.json();
    const saved = JSON.parse(mcpJson.result.content[0].text);
    assert.strictEqual(saved.ok, true);
    assert.strictEqual(kvOps, 0, 'Expected 0 KV ops for MCP set_screentime_note');

    // Attached to /api/screentime and /api/muse/status
    const stMuse = await (await handleRequest(makeReq('/api/screentime'), env)).json();
    assert.strictEqual(stMuse.screenTimeNote.source, 'MUSE');
    assert(stMuse.screenTimeNote.text.includes('Big build sprint'));

    const statusJson = await (await handleRequest(makeReq('/api/muse/status', { headers: authHeader }), env)).json();
    assert(statusJson.screenTime && statusJson.screenTime.note, 'Expected screenTime.note in /api/muse/status');
    assert.strictEqual(typeof statusJson.screenTime.lateNightMinutes, 'number');

    // REST POST & DELETE (0 KV ops)
    const postRes = await handleRequest(makeReq('/api/muse/screentime-note', {
      method: 'POST',
      headers: authHeader,
      body: { date: 'today', text: 'Rested and productive.' },
    }), env);
    assert.strictEqual(postRes.status, 200);
    const delRes = await handleRequest(makeReq('/api/muse/screentime-note?date=today', {
      method: 'DELETE',
      headers: authHeader,
    }), env);
    assert.strictEqual(delRes.status, 200);
    assert.strictEqual(kvOps, 0, 'Expected 0 KV ops across screentime-note lifecycle');
  });

  await test('v56: Kindle live screenshot bridge coordinates tab switch, ready signal, PNG upload/download, and Bearer auth (0 KV ops)', async () => {
    const DeskStateDO = worker.DeskStateDO;
    const doStore = new Map();
    let kvOps = 0;
    const doInstance = new DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = { fetch(req) { return doInstance.fetch(req); } };
    const mockKv = {
      async get(k) {
        if (k !== 'cache:calendar' && k !== 'cache:prayer') kvOps += 1;
        return null;
      },
      async put() { kvOps += 1; },
      async delete() { kvOps += 1; },
    };
    const env = makeEnv({
      APP_PIN: '',
      DESK_KV: mockKv,
      DESK_STATE: { idFromName: () => 'global-id', get: () => doStub },
    });
    const authHeader = { Authorization: 'Bearer ' + env.MUSE_TOKEN };

    // Bearer auth required on daemon & control routes
    for (const [p, m] of [
      ['/api/kindle/snap/request', 'POST'],
      ['/api/kindle/snap/poll', 'GET'],
      ['/api/kindle/snap/upload', 'POST'],
      ['/api/kindle/snap/latest', 'GET'],
    ]) {
      const r = await handleRequest(makeReq(p, { method: m }), env);
      assert.strictEqual(r.status, 401, p + ' should require Bearer auth');
    }

    // Initially IDLE
    const idleTxt = await (await handleRequest(makeReq('/api/kindle/snap/poll', { headers: authHeader }), env)).text();
    assert.strictEqual(idleTxt, 'IDLE');

    // Request screenshot for prayer24h tab
    const reqRes = await handleRequest(makeReq('/api/kindle/snap/request', {
      method: 'POST',
      headers: authHeader,
      body: { tab: 'prayer24h' },
    }), env);
    assert.strictEqual(reqRes.status, 200);
    const reqJson = await reqRes.json();
    assert.strictEqual(reqJson.ok, true);
    assert.strictEqual(reqJson.snapReq.tab, 'prayer24h');
    assert.strictEqual(reqJson.snapReq.ready, false);

    // Poll stays IDLE until browser switches tab and signals ready
    const waitTxt = await (await handleRequest(makeReq('/api/kindle/snap/poll', { headers: authHeader }), env)).text();
    assert.strictEqual(waitTxt, 'IDLE');

    // /api/live delivers snapCmd
    const liveJson = await (await handleRequest(makeReq('/api/live'), env)).json();
    assert(liveJson.snapCmd && liveJson.snapCmd.tab === 'prayer24h', 'Expected snapCmd in /api/live');
    assert.strictEqual(liveJson.snapCmd.id, reqJson.snapReq.id);

    // Browser marks ready (same-origin POST)
    const readyRes = await handleRequest(makeReq('/api/kindle/snap/ready', {
      method: 'POST',
      headers: { Origin: 'https://desk-test.workers.dev' },
      body: { id: reqJson.snapReq.id },
    }), env);
    assert.strictEqual(readyRes.status, 200);

    // Daemon poll now returns SNAP:<id>
    const snapTxt = await (await handleRequest(makeReq('/api/kindle/snap/poll', { headers: authHeader }), env)).text();
    assert.strictEqual(snapTxt, 'SNAP:' + reqJson.snapReq.id);

    // Upload fake PNG bytes
    const fakePng = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4]);
    const uploadRes = await handleRequest(new Request('https://desk-test.workers.dev/api/kindle/snap/upload?id=' + reqJson.snapReq.id, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + env.MUSE_TOKEN, 'Content-Type': 'image/png' },
      body: fakePng,
    }), env);
    assert.strictEqual(uploadRes.status, 200);
    const uploadJson = await uploadRes.json();
    assert.strictEqual(uploadJson.sizeBytes, fakePng.length);

    // Poll is back to IDLE after upload
    const afterTxt = await (await handleRequest(makeReq('/api/kindle/snap/poll', { headers: authHeader }), env)).text();
    assert.strictEqual(afterTxt, 'IDLE');

    // Download latest PNG matches byte-for-byte
    const dlRes = await handleRequest(makeReq('/api/kindle/snap/latest', { headers: authHeader }), env);
    assert.strictEqual(dlRes.status, 200);
    assert.strictEqual(dlRes.headers.get('content-type'), 'image/png');
    const gotBytes = new Uint8Array(await dlRes.arrayBuffer());
    assert.deepStrictEqual(Array.from(gotBytes), Array.from(fakePng));

    // Meta endpoint
    const metaJson = await (await handleRequest(makeReq('/api/kindle/snap/latest?meta=1', { headers: authHeader }), env)).json();
    assert.strictEqual(metaJson.ok, true);
    assert.strictEqual(metaJson.tab, 'prayer24h');
    assert.strictEqual(metaJson.sizeBytes, fakePng.length);
    assert.strictEqual(kvOps, 0, 'Expected 0 KV ops across screenshot bridge lifecycle');
  });

  await test('v59: Kindle battery telemetry persists in DO (0 KV ops) and surfaces in /api/health and /api/live', async () => {
    const DeskStateDO = worker.DeskStateDO;
    const doStore = new Map();
    let kvOps = 0;
    const doInstance = new DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = { fetch(req) { return doInstance.fetch(req); } };
    const mockKv = {
      async get(k) { if (k !== 'cache:calendar' && k !== 'cache:prayer') kvOps += 1; return null; },
      async put() { kvOps += 1; },
      async delete() { kvOps += 1; },
    };
    const env = makeEnv({
      APP_PIN: '',
      DESK_KV: mockKv,
      DESK_STATE: { idFromName: () => 'global-id', get: () => doStub },
    });
    const authHeader = { Authorization: 'Bearer ' + env.MUSE_TOKEN };

    const pollRes = await handleRequest(makeReq('/api/kindle/snap/poll?bat=16&chg=0', { headers: authHeader }), env);
    assert.strictEqual(pollRes.status, 200);
    assert.strictEqual(await pollRes.text(), 'IDLE');

    const healthJson = await (await handleRequest(makeReq('/api/health'), env)).json();
    assert.strictEqual(healthJson.uiVersion, 'v78');
    assert.strictEqual(healthJson.kindle.online, true);
    assert.strictEqual(healthJson.kindle.batteryPct, 16);
    assert.strictEqual(healthJson.kindle.charging, false);

    const liveJson = await (await handleRequest(makeReq('/api/live'), env)).json();
    assert(liveJson.kindleBattery && liveJson.kindleBattery.level === 16);
    assert.strictEqual(liveJson.kindleBattery.charging, false);

    // Charging update via header also works
    await handleRequest(makeReq('/api/kindle/snap/poll', {
      headers: Object.assign({}, authHeader, { 'X-Kindle-Battery': '84', 'X-Kindle-Charging': '1' }),
    }), env);
    const live2 = await (await handleRequest(makeReq('/api/live'), env)).json();
    assert.strictEqual(live2.kindleBattery.level, 84);
    assert.strictEqual(live2.kindleBattery.charging, true);
    assert.strictEqual(kvOps, 0, 'Expected 0 KV ops for Kindle battery telemetry');
  });

  await test('v59: 7-day Screen Time baseline backfills max 2 days/req into DO (0 KV ops), caches, and exposes in /api/muse/status', async () => {
    const DeskStateDO = worker.DeskStateDO;
    const doStore = new Map();
    let kvOps = 0;
    const doInstance = new DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = { fetch(req) { return doInstance.fetch(req); } };
    const mockKv = {
      async get(k) { if (k !== 'cache:calendar' && k !== 'cache:prayer') kvOps += 1; return null; },
      async put() { kvOps += 1; },
      async delete() { kvOps += 1; },
    };
    const env = makeEnv({
      APP_PIN: '',
      STAYFREE_MCP_URL: 'https://stayfree.test/mcp',
      DESK_KV: mockKv,
      DESK_STATE: { idFromName: () => 'global-id', get: () => doStub },
    });
    const authHeader = { Authorization: 'Bearer ' + env.MUSE_TOKEN };

    const seenDates = new Set();
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, init) => {
      if (String(url) === 'https://stayfree.test/mcp') {
        const body = JSON.parse(init.body);
        const args = (body.params && body.params.arguments) || {};
        const dk = args.start_date;
        seenDates.add(dk);
        const plat = args.platform;
        const mins = plat === 'windows' ? 200 : (plat === 'android' ? 100 : 0);
        return new Response(JSON.stringify({
          jsonrpc: '2.0',
          id: body.id,
          result: {
            content: [{ type: 'text', text: JSON.stringify({ total: { minutes: mins }, by_hour_of_day: [], top_apps: [] }) }],
          },
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      throw new Error('Unexpected fetch: ' + url);
    };

    try {
      // First request (today): fetches today + max 2 missing past days
      const r1 = await (await handleRequest(makeReq('/api/screentime'), env)).json();
      assert.strictEqual(seenDates.size, 3, 'Expected today + max 2 backfill days on first request, got ' + Array.from(seenDates).join(','));
      assert(r1.weekBaseline && r1.weekBaseline.daysCount === 2);
      assert.strictEqual(r1.weekBaseline.avgTotalMinutes, 300);
      assert.strictEqual(r1.weekBaseline.deltaPct, 0);

      // Second request (today): fetches next 2 missing past days (now 4 cached)
      const r2 = await (await handleRequest(makeReq('/api/screentime'), env)).json();
      assert.strictEqual(r2.weekBaseline.daysCount, 4);
      assert.strictEqual(r2.weekBaseline.avgTotalMinutes, 300);

      // Historical day view does NOT trigger extra backfill calls (only reads cached history)
      const seenBeforePast = seenDates.size;
      const pastKey = '2026-12-10';
      await handleRequest(makeReq('/api/screentime?date=' + pastKey), env);
      assert.strictEqual(seenDates.size, seenBeforePast + 1, 'Expected past-day view to fetch only that day (no backfill)');

      // /api/muse/status exposes weekBaseline
      const status = await (await handleRequest(makeReq('/api/muse/status', { headers: authHeader }), env)).json();
      assert(status.screenTime && status.screenTime.weekBaseline && typeof status.screenTime.weekBaseline.daysCount === 'number');
      assert.strictEqual(kvOps, 0, 'Expected 0 KV ops for 7-day Screen Time baseline history');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  await test('v59: /api/settings quick overrides update focus, day brief, and desk mode (0 KV ops) and block cross-origin', async () => {
    const DeskStateDO = worker.DeskStateDO;
    const doStore = new Map();
    let kvOps = 0;
    const doInstance = new DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = { fetch(req) { return doInstance.fetch(req); } };
    const mockKv = {
      async get(k) { if (k !== 'cache:calendar' && k !== 'cache:prayer') kvOps += 1; return null; },
      async put() { kvOps += 1; },
      async delete() { kvOps += 1; },
    };
    const env = makeEnv({
      APP_PIN: '',
      DESK_KV: mockKv,
      DESK_STATE: { idFromName: () => 'global-id', get: () => doStub },
    });
    const sameOrigin = { Origin: 'https://desk-test.workers.dev' };

    // Cross-origin blocked
    const evil = await handleRequest(makeReq('/api/settings', {
      method: 'POST',
      headers: { Origin: 'https://evil.example' },
      body: { action: 'set_focus', text: 'nope' },
    }), env);
    assert.strictEqual(evil.status, 403);

    // Focus set & clear
    const fSet = await (await handleRequest(makeReq('/api/settings', {
      method: 'POST',
      headers: sameOrigin,
      body: { action: 'set_focus', text: 'Wrap up lab report before Maghrib.' },
    }), env)).json();
    assert.strictEqual(fSet.ok, true);
    assert.strictEqual(fSet.settings.overrides.focus.text, 'Wrap up lab report before Maghrib.');
    const liveF = await (await handleRequest(makeReq('/api/live'), env)).json();
    assert.strictEqual(liveF.brief.focusBrief.text, 'Wrap up lab report before Maghrib.');

    await handleRequest(makeReq('/api/settings', {
      method: 'POST',
      headers: sameOrigin,
      body: { action: 'clear_focus' },
    }), env);
    const sAfterF = await (await handleRequest(makeReq('/api/settings'), env)).json();
    assert.strictEqual(sAfterF.overrides.focus, null);

    // Day brief set & clear
    const bSet = await (await handleRequest(makeReq('/api/settings', {
      method: 'POST',
      headers: sameOrigin,
      body: { action: 'set_day_summary', date: 'today', text: '- Lab at 13:30\n- Review notes' },
    }), env)).json();
    assert.strictEqual(bSet.ok, true);
    assert(bSet.settings.overrides.dayBriefToday && bSet.settings.overrides.dayBriefToday.text.includes('Lab at 13:30'));

    await handleRequest(makeReq('/api/settings', {
      method: 'POST',
      headers: sameOrigin,
      body: { action: 'clear_day_summary', date: 'today' },
    }), env);
    const sAfterB = await (await handleRequest(makeReq('/api/settings'), env)).json();
    assert.strictEqual(sAfterB.overrides.dayBriefToday, null);

    // Desk mode set & clear
    const mSet = await (await handleRequest(makeReq('/api/settings', {
      method: 'POST',
      headers: sameOrigin,
      body: { action: 'set_mode', mode: 'away', detail: 'Out for errands' },
    }), env)).json();
    assert.strictEqual(mSet.ok, true);
    assert.strictEqual(mSet.settings.overrides.mode.mode, 'away');
    const liveM = await (await handleRequest(makeReq('/api/live'), env)).json();
    assert.strictEqual(liveM.activity.mode, 'away');
    assert.strictEqual(liveM.activity.source, 'MUSE');

    await handleRequest(makeReq('/api/settings', {
      method: 'POST',
      headers: sameOrigin,
      body: { action: 'clear_mode' },
    }), env);
    const sAfterM = await (await handleRequest(makeReq('/api/settings'), env)).json();
    assert.strictEqual(sAfterM.overrides.mode, null);
    assert.strictEqual(kvOps, 0, 'Expected 0 KV ops for /api/settings quick overrides');
  });

  await test('POST /webhook/outlook-notif validates secret, ignores noise, creates Outlook card intact, and dedupes 10m (0 KV ops)', async () => {
    const DeskStateDO = worker.DeskStateDO;
    const doStore = new Map();
    let kvOps = 0;
    const doInstance = new DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = { fetch(req) { return doInstance.fetch(req); } };
    const mockKv = {
      async get(k) { if (k !== 'cache:calendar' && k !== 'cache:prayer') kvOps += 1; return null; },
      async put() { kvOps += 1; },
      async delete() { kvOps += 1; },
    };
    const env = makeEnv({
      APP_PIN: '2468',
      GEMINI_API_KEY: '',
      OUTLOOK_WEBHOOK_SECRET: 'md-outlook-secret-xyz',
      DESK_KV: mockKv,
      DESK_STATE: { idFromName: () => 'global-id', get: () => doStub },
    });
    const whHeaders = { 'X-Webhook-Secret': 'md-outlook-secret-xyz' };

    // 1. Missing or wrong secret -> 401 (even with APP_PIN set)
    const noAuth = await handleRequest(makeReq('/webhook/outlook-notif', {
      method: 'POST',
      body: { title: 'Test', sub: '', text: 'Hi', big: '' },
    }), env);
    assert.strictEqual(noAuth.status, 401);
    const badAuth = await handleRequest(makeReq('/webhook/outlook-notif', {
      method: 'POST',
      headers: { 'X-Webhook-Secret': 'wrong' },
      body: { title: 'Test', sub: '', text: 'Hi', big: '' },
    }), env);
    assert.strictEqual(badAuth.status, 401);

    // 2. Ignores empty, unexpanded MacroDroid tokens, and "New notification" only
    for (const noise of [
      { title: '', sub: '', text: '', big: '' },
      { title: 'New notification', sub: '', text: '', big: '' },
      { title: 'Outlook', sub: 'me@ucl.ac.uk', text: '2 new messages', big: '' },
      { title: '{not_title}', sub: '{not_sub_text}', text: '{not_text}', big: '{not_text_big}' },
    ]) {
      const r = await (await handleRequest(makeReq('/webhook/outlook-notif', {
        method: 'POST',
        headers: whHeaders,
        body: noise,
      }), env)).json();
      assert.strictEqual(r.ok, true);
      assert.strictEqual(r.ignored, true, 'Expected noise ignored: ' + JSON.stringify(noise));
    }

    // 3. Valid email creates Outlook card with account, sender, subject, and preview intact (no split on Dr. / ucl.ac.uk)
    const emailPayload = {
      title: 'Dr. Sarah Patel',
      sub: 'student.name@ucl.ac.uk',
      text: 'Lab room moved to 204',
      big: 'Lab room moved to 204\nPlease bring your multimeter and laptop.',
    };
    const r1 = await (await handleRequest(makeReq('/webhook/outlook-notif', {
      method: 'POST',
      headers: whHeaders,
      body: emailPayload,
    }), env)).json();
    assert.strictEqual(r1.ok, true);
    assert.strictEqual(r1.deduped, false);
    assert.strictEqual(r1.notif.source, 'Outlook');
    assert(r1.notif.tag.startsWith('mail:wh:'));
    assert.strictEqual(r1.notif.headline, '[student.name@ucl.ac.uk] Dr. Sarah Patel \u2014 Lab room moved to 204');
    assert.strictEqual(r1.notif.body, 'Please bring your multimeter and laptop.');
    assert(r1.notif.rawDetail.includes('Account: student.name@ucl.ac.uk'));

    // 4. Dismiss card, then replay identical payload -> STILL deduped within 10 mins
    await handleRequest(makeReq('/api/brief', {
      method: 'POST',
      headers: { Origin: 'https://desk-test.workers.dev' },
      body: { action: 'dismiss', id: r1.notif.id },
    }), env);
    const r2 = await (await handleRequest(makeReq('/webhook/outlook-notif', {
      method: 'POST',
      headers: whHeaders,
      body: emailPayload,
    }), env)).json();
    assert.strictEqual(r2.ok, true);
    assert.strictEqual(r2.deduped, true, 'Expected duplicate within 10 min window to be deduped even after dismiss');

    // 5. Distinct email is accepted immediately
    const r3 = await (await handleRequest(makeReq('/webhook/outlook-notif', {
      method: 'POST',
      headers: whHeaders,
      body: {
        title: 'Course Admin',
        sub: 'student.name@ucl.ac.uk',
        text: 'Exam timetable published',
        big: 'Exam timetable published\nCheck Portico for your room.',
      },
    }), env)).json();
    assert.strictEqual(r3.ok, true);
    assert.strictEqual(r3.deduped, false);

    // 6. Falls back to MUSE_TOKEN when OUTLOOK_WEBHOOK_SECRET is not set
    const fallbackEnv = makeEnv({
      APP_PIN: '2468',
      GEMINI_API_KEY: '',
      DESK_KV: mockKv,
      DESK_STATE: { idFromName: () => 'global-id', get: () => doStub },
    });
    const r4 = await (await handleRequest(makeReq('/webhook/outlook-notif', {
      method: 'POST',
      headers: { 'X-Webhook-Secret': fallbackEnv.MUSE_TOKEN },
      body: { title: 'Tutor', sub: '', text: 'Office hours at 3pm', big: '' },
    }), fallbackEnv)).json();
    assert.strictEqual(r4.ok, true);
    assert.strictEqual(r4.deduped, false);

    // 7. MacroDroid fallback: raw unescaped newlines inside "big"
    const rawNewlines = '{\n  "title": "Lab TA",\n  "sub": "me@ucl.ac.uk",\n  "text": "Reminder",\n  "big": "Reminder\nBring your laptop\nand USB cable."\n}';
    const r5 = await (await handleRequest(new Request('https://desk-test.workers.dev/webhook/outlook-notif', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Webhook-Secret': 'md-outlook-secret-xyz' },
      body: rawNewlines,
    }), env)).json();
    assert.strictEqual(r5.ok, true);
    assert.strictEqual(r5.deduped, false);
    assert.strictEqual(r5.notif.source, 'Outlook');
    assert.strictEqual(r5.notif.body, 'Bring your laptop and USB cable.');

    // 8. MacroDroid fallback: raw unescaped double quotes AND newlines inside multiple fields
    const rawQuotes = '{\n  "title": "Dr. "Sam" Patel",\n  "sub": "me@ucl.ac.uk",\n  "text": "Re: "Control" lab",\n  "big": "Re: "Control" lab\nPlease bring "multimeter" today."\n}';
    const r6 = await (await handleRequest(new Request('https://desk-test.workers.dev/webhook/outlook-notif', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Webhook-Secret': 'md-outlook-secret-xyz' },
      body: rawQuotes,
    }), env)).json();
    assert.strictEqual(r6.ok, true);
    assert.strictEqual(r6.deduped, false);
    assert(r6.notif.headline.includes('Dr. "Sam" Patel'), 'Expected raw quotes preserved in sender: ' + r6.notif.headline);
    assert(r6.notif.headline.includes('Re: "Control" lab'), 'Expected raw quotes preserved in subject: ' + r6.notif.headline);
    assert.strictEqual(r6.notif.body, 'Please bring "multimeter" today.');

    // 9. Form-encoded fallback
    const formRes = await (await handleRequest(new Request('https://desk-test.workers.dev/webhook/outlook-notif', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Webhook-Secret': 'md-outlook-secret-xyz' },
      body: new URLSearchParams({ title: 'Dept Office', sub: 'me@ucl.ac.uk', text: 'Room change', big: 'Room change\nNow in B05.' }).toString(),
    }), env)).json();
    assert.strictEqual(formRes.ok, true);
    assert.strictEqual(formRes.deduped, false);
    assert.strictEqual(formRes.notif.body, 'Now in B05.');

    // 10. Truly invalid non-JSON body still returns 400
    const badRes = await handleRequest(new Request('https://desk-test.workers.dev/webhook/outlook-notif', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain', 'X-Webhook-Secret': 'md-outlook-secret-xyz' },
      body: 'hello world not a payload',
    }), env);
    assert.strictEqual(badRes.status, 400);
    assert.strictEqual(kvOps, 0, 'Expected 0 KV ops for Outlook webhook');
  });

  await test('Gemini triage falls through on 404 (retired model) and 429 to next live Flash model', async () => {
    const origFetch = globalThis.fetch;
    const calledModels = [];
    globalThis.fetch = async (url, init) => {
      const body = JSON.parse(init.body);
      calledModels.push(body.model);
      if (calledModels.length === 1) {
        return new Response(JSON.stringify({ error: { message: 'This model is no longer available' } }), { status: 404, headers: { 'Content-Type': 'application/json' } });
      }
      if (calledModels.length === 2) {
        return new Response(JSON.stringify({ error: { message: 'Rate limited' } }), { status: 429, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response(JSON.stringify({
        id: 'int-1',
        outputs: [{ type: 'text', text: 'KEEP: Lab moved to Room 204; bring your multimeter.' }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    try {
      const res = await worker.triageAndSummarizeAlert(
        { geminiApiKey: 'test-key-123', geminiModel: 'gemini-3.8-flash' },
        'email',
        'Course Admin',
        'Lab moved to Room 204. Please bring your multimeter.'
      );
      assert.strictEqual(res.keep, true);
      assert.strictEqual(res.summary, 'Lab moved to Room 204; bring your multimeter.');
      assert.strictEqual(calledModels[0], 'gemini-3.5-flash-lite');
      assert.strictEqual(calledModels[1], 'gemini-3.1-flash-lite');
      assert.strictEqual(calledModels[2], 'gemini-3.5-flash');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  await test('v68: syncSchedule computes daytime/overnight/backoff/live-push and /api/live exposes it with 0 KV ops', async () => {
    const dayTs = Date.parse('2027-01-01T14:02:15Z');
    const waDay = worker.computeNextScheduledTime(dayTs, 'Europe/London', 1, 5, 0);
    assert.strictEqual(waDay.nextTime, '14:03');
    assert.strictEqual(waDay.intervalMin, 1);
    assert.strictEqual(waDay.backoffSec, 0);

    const nightTs = Date.parse('2027-01-01T03:02:15Z');
    const waNight = worker.computeNextScheduledTime(nightTs, 'Europe/London', 1, 5, 0);
    assert.strictEqual(waNight.nextTime, '03:05');
    assert.strictEqual(waNight.intervalMin, 5);

    const mailNight = worker.computeNextScheduledTime(nightTs, 'Europe/London', 5, 15, 0);
    assert.strictEqual(mailNight.nextTime, '03:15');
    assert.strictEqual(mailNight.intervalMin, 15);

    const boUntil = dayTs + 4 * 60 * 1000;
    const schedBo = worker.buildSyncSchedule(
      {
        timezone: 'Europe/London',
        automataWaUrl: 'https://wa.test',
        automataWaDayMin: 1,
        automataWaNightMin: 5,
        automataEmailConnections: [],
      },
      { wa: { backoffUntilMs: boUntil }, email: { lastRunMs: dayTs - 60000 } },
      dayTs
    );
    assert.strictEqual(schedBo.wa.backoffSec > 0, true);
    assert.strictEqual(schedBo.wa.label, 'BACKOFF \u00B7 NEXT 14:07');
    assert.strictEqual(schedBo.email.mode, 'push');
    assert.strictEqual(schedBo.email.label, 'LIVE PUSH');
    assert.strictEqual(schedBo.calendar.intervalMin, 1);

    const DeskStateDO = worker.DeskStateDO;
    const doStore = new Map();
    let kvOps = 0;
    const doInstance = new DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = { fetch(req) { return doInstance.fetch(req); } };
    const mockKv = {
      async get(k) { if (k !== 'cache:calendar' && k !== 'cache:prayer') kvOps += 1; return null; },
      async put() { kvOps += 1; },
      async delete() { kvOps += 1; },
    };
    const env = makeEnv({
      APP_PIN: '',
      AUTOMATA_WA_URL: 'https://wa.test',
      AUTOMATA_WA_DAY_MIN: '1',
      AUTOMATA_WA_NIGHT_MIN: '5',
      DESK_KV: mockKv,
      DESK_STATE: { idFromName: () => 'global-id', get: () => doStub },
    });
    const liveJson = await (await handleRequest(makeReq('/api/live'), env)).json();
    assert.strictEqual(liveJson.uiVersion, 'v78');
    assert.strictEqual(typeof liveJson.nowMins, 'number');
    assert.strictEqual(liveJson.syncSchedule.wa.mode, 'poll');
    assert.strictEqual(liveJson.syncSchedule.email.mode, 'push');
    assert.strictEqual(liveJson.syncSchedule.email.label, 'LIVE PUSH');
    assert.strictEqual(kvOps, 0, 'Expected 0 KV ops for /api/live syncSchedule');
  });

  await test('v68: buildCalendarDayPayload returns nowMins, never flags all-day as isNext, and skips all-day-only days in nextUpcoming', async () => {
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:ev-allday-1',
      'SUMMARY:School Holidays',
      'DTSTART;VALUE=DATE:20270101',
      'DTEND;VALUE=DATE:20270104',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:ev-timed-past',
      'SUMMARY:Morning Standup',
      'DTSTART:20270101T090000Z',
      'DTEND:20270101T093000Z',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:ev-timed-sun',
      'SUMMARY:Logic Study Session',
      'DTSTART:20270103T170000Z',
      'DTEND:20270103T180000Z',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const events = worker.parseIcsEvents(ics);
    const targetInfo = {
      isToday: true,
      year: 2027,
      month: 1,
      day: 1,
      dateKey: '2027-01-01',
      dateLabel: 'Fri Jan 1',
      dow: 5,
      dowLabel: 'Fri',
      zToday: {
        year: 2027,
        month: 1,
        day: 1,
        hour: 20,
        minute: 25,
        nowMins: 20 * 60 + 25,
        timeStr: '20:25',
        dateKey: '2027-01-01',
      },
    };
    const payload = worker.buildCalendarDayPayload(events, targetInfo, { timezone: 'Europe/London' }, { loaded: 1, failed: 0 });
    assert.strictEqual(payload.nowMins, 20 * 60 + 25);
    assert.strictEqual(payload.events.some((e) => e.allDay && e.isNext), false, 'All-day event must never be flagged isNext');
    assert(payload.nextUpcoming, 'Expected nextUpcoming to be populated');
    assert.strictEqual(payload.nextUpcoming.dateKey, '2027-01-03', 'Expected nextUpcoming to skip all-day-only Sat Jan 2');
    assert.strictEqual(payload.nextUpcoming.title, 'Logic Study Session');
    assert.strictEqual(payload.nextUpcoming.time, '17:00');
  });

  await test('v68: POST /api/brief supports dismiss on lowPriority items and clear_filtered without touching active cards', async () => {
    const DeskStateDO = worker.DeskStateDO;
    const doStore = new Map();
    const doInstance = new DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = { fetch(req) { return doInstance.fetch(req); } };
    const env = makeEnv({
      APP_PIN: '',
      DESK_STATE: { idFromName: () => 'global-id', get: () => doStub },
    });
    const nowMs = Date.now();
    await doStore.set('notifs', [
      { id: 'act-1', tag: 'wa:mom', source: 'WhatsApp', headline: 'Mama', body: 'Call me', lowPriority: false, expiresAtMs: nowMs + 600000, createdAtMs: nowMs },
      { id: 'filt-1', tag: 'mail:promo1', source: 'Outlook', headline: 'Sale 50%', body: 'Buy now', lowPriority: true, expiresAtMs: nowMs + 600000, createdAtMs: nowMs },
      { id: 'filt-2', tag: 'wa:spamgc@g.us', source: 'WhatsApp', headline: 'Noise GC', body: 'lol', lowPriority: true, expiresAtMs: nowMs + 600000, createdAtMs: nowMs },
      { id: 'filt-3', tag: 'mail:promo2', source: 'Outlook', headline: 'Newsletter', body: 'Weekly digest', lowPriority: true, expiresAtMs: nowMs + 600000, createdAtMs: nowMs },
    ]);

    // Dismiss single filtered item
    const d1 = await (await handleRequest(new Request('https://desk-test.workers.dev/api/brief', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'dismiss', id: 'filt-1' }),
    }), env)).json();
    assert.strictEqual(d1.feed.length, 1);
    assert.strictEqual(d1.feed[0].id, 'act-1');
    assert.strictEqual(d1.filteredFeed.length, 2);
    assert.strictEqual(d1.filteredFeed.some((f) => f.id === 'filt-1'), false);

    // Clear all remaining filtered items
    const c1 = await (await handleRequest(new Request('https://desk-test.workers.dev/api/brief', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'clear_filtered' }),
    }), env)).json();
    assert.strictEqual(c1.clearedFiltered, true);
    assert.strictEqual(c1.removedCount, 2);
    assert.strictEqual(c1.feed.length, 1);
    assert.strictEqual(c1.feed[0].id, 'act-1');
    assert.strictEqual(c1.filteredFeed.length, 0);
  });

  await test('v69: logout requires auth + same-origin, unlock-limit is atomic per-IP, sanitizeErrorText redacts secrets, snap upload validates PNG', async () => {
    const DeskStateDO = worker.DeskStateDO;
    const doStore = new Map();
    const doInstance = new DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = { fetch: (req) => doInstance.fetch(req) };
    const env = makeEnv({
      APP_PIN: 'long-pass-99',
      OUTLOOK_WEBHOOK_SECRET: 'wh-secret-abc',
      AUTOMATA_WA_URL: 'https://wa.internal.example/hook',
      PRAYER_SOURCE_URL: 'https://prayer.internal.example/times',
      DESK_STATE: { idFromName: () => 'global', get: () => doStub },
    });

    // 1. Unlock with legitimate IP
    const okRes = await handleRequest(makeReq('/api/unlock', {
      method: 'POST',
      headers: { 'cf-connecting-ip': '198.51.100.1' },
      body: { pin: 'long-pass-99' },
    }), env);
    assert.strictEqual(okRes.status, 200);
    assert.strictEqual(okRes.headers.get('strict-transport-security'), 'max-age=31536000; includeSubDomains');
    const setCookies = typeof okRes.headers.getSetCookie === 'function'
      ? okRes.headers.getSetCookie()
      : [okRes.headers.get('set-cookie') || ''];
    const sessionPair = extractCookiePair(setCookies.find((c) => c.startsWith('kdb_session=')));

    // 2. Unauthenticated logout must NOT revoke owner's session
    const unauthLogout = await handleRequest(makeReq('/api/logout', { method: 'POST' }), env);
    assert.strictEqual(unauthLogout.status, 200);
    const unauthJson = await unauthLogout.json();
    assert.strictEqual(unauthJson.revokedAll, false);
    assert.strictEqual((await handleRequest(makeReq('/api/activity', { headers: { Cookie: sessionPair } }), env)).status, 200);

    // 3. Cross-origin logout blocked with 403
    const xOriginLogout = await handleRequest(makeReq('/api/logout', {
      method: 'POST',
      headers: { Cookie: sessionPair, Origin: 'https://evil.example' },
    }), env);
    assert.strictEqual(xOriginLogout.status, 403);
    assert.strictEqual((await handleRequest(makeReq('/api/activity', { headers: { Cookie: sessionPair } }), env)).status, 200);

    // 4. Authenticated same-origin logout revokes session
    const authLogout = await handleRequest(makeReq('/api/logout', {
      method: 'POST',
      headers: { Cookie: sessionPair, Origin: 'https://desk-test.workers.dev' },
    }), env);
    assert.strictEqual(authLogout.status, 200);
    assert.strictEqual((await authLogout.json()).revokedAll, true);
    assert.strictEqual((await handleRequest(makeReq('/api/activity', { headers: { Cookie: sessionPair } }), env)).status, 401);

    // 5. Abusive IP blocked after 10 attempts, but separate legitimate IP still succeeds (no global DoS!)
    for (let i = 0; i < 10; i++) {
      await handleRequest(makeReq('/api/unlock', {
        method: 'POST',
        headers: { 'cf-connecting-ip': '203.0.113.99' },
        body: { pin: 'bad' },
      }), env);
    }
    const abusive = await handleRequest(makeReq('/api/unlock', {
      method: 'POST',
      headers: { 'cf-connecting-ip': '203.0.113.99' },
      body: { pin: 'long-pass-99' },
    }), env);
    assert.strictEqual(abusive.status, 429);

    const legit = await handleRequest(makeReq('/api/unlock', {
      method: 'POST',
      headers: { 'cf-connecting-ip': '198.51.100.7' },
      body: { pin: 'long-pass-99' },
    }), env);
    assert.strictEqual(legit.status, 200);

    // 6. sanitizeErrorText & normalizeContactLookupKey
    const redacted = worker.sanitizeErrorText(
      new Error('Failed wh-secret-abc https://wa.internal.example/hook https://prayer.internal.example/times Bearer abcdef123456?token=xyz99'),
      {
        outlookWebhookSecret: 'wh-secret-abc',
        automataWaUrl: 'https://wa.internal.example/hook',
        prayerSourceUrl: 'https://prayer.internal.example/times',
      }
    );
    assert.strictEqual(redacted.includes('wh-secret-abc'), false);
    assert.strictEqual(redacted.includes('wa.internal.example'), false);
    assert.strictEqual(redacted.includes('prayer.internal.example'), false);
    assert.strictEqual(redacted.includes('abcdef123456'), false);
    assert.strictEqual(redacted.includes('xyz99'), false);
    assert.strictEqual(worker.normalizeContactLookupKey('__proto__'), '');
    assert.strictEqual(worker.normalizeContactLookupKey('constructor'), '');
    assert.strictEqual(worker.normalizeContactLookupKey('prototype'), '');

    // 7. /api/kindle/snap/upload validates PNG magic bytes & tab
    const authHdr = { Authorization: 'Bearer ' + env.MUSE_TOKEN, 'Content-Type': 'image/png' };
    const badPng = await handleRequest(new Request('https://desk-test.workers.dev/api/kindle/snap/upload?id=1', {
      method: 'POST',
      headers: authHdr,
      body: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]),
    }), env);
    assert.strictEqual(badPng.status, 400);

    const goodPng = await handleRequest(new Request('https://desk-test.workers.dev/api/kindle/snap/upload?id=2&tab=evil_tab', {
      method: 'POST',
      headers: authHdr,
      body: new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00]),
    }), env);
    assert.strictEqual(goodPng.status, 200);
    const latestMeta = await (await handleRequest(makeReq('/api/kindle/snap/latest?meta=1', {
      headers: { Authorization: 'Bearer ' + env.MUSE_TOKEN },
    }), env)).json();
    assert.strictEqual(latestMeta.tab, '');
  });

  await test('v70: snap/request supports modal tabs and strictly-typed tap/drag HIL commands', async () => {
    const DeskStateDO = worker.DeskStateDO;
    const doStore = new Map();
    const doInstance = new DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = { fetch: (req) => doInstance.fetch(req) };
    const env = makeEnv({
      APP_PIN: '',
      KINDLE_REMOTE_INPUT_ENABLED: '1',
      DESK_STATE: { idFromName: () => 'global', get: () => doStub },
    });
    const authHdr = { Authorization: 'Bearer ' + env.MUSE_TOKEN, 'Content-Type': 'application/json' };

    for (const tab of ['filtered', 'health', 'agents', 'daybrief']) {
      const r = await handleRequest(new Request('https://desk-test.workers.dev/api/kindle/snap/request', {
        method: 'POST',
        headers: authHdr,
        body: JSON.stringify({ tab }),
      }), env);
      assert.strictEqual(r.status, 200);
      const j = await r.json();
      assert.strictEqual(j.snapReq.tab, tab);
    }

    // Invalid input rejected with 400
    const bad = await handleRequest(new Request('https://desk-test.workers.dev/api/kindle/snap/request', {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({ input: { type: 'shell', cmd: 'rm' } }),
    }), env);
    assert.strictEqual(bad.status, 400);

    // Valid tap
    await handleRequest(new Request('https://desk-test.workers.dev/api/kindle/snap/request', {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({ input: { type: 'tap', x: 500, y: 300 } }),
    }), env);
    const tapPoll = await (await handleRequest(makeReq('/api/kindle/snap/poll?bat=42&chg=0&td=event1&ori=L', { headers: authHdr }), env)).text();
    assert.match(tapPoll, /^TAP:\d+:500:300:A$/);
    const hAfter = await (await handleRequest(makeReq('/api/health', { headers: authHdr }), env)).json();
    assert.strictEqual(hAfter.kindle.touchDev, 'event1');
    assert.strictEqual(hAfter.kindle.orientation, 'L');

    // Valid drag
    await handleRequest(new Request('https://desk-test.workers.dev/api/kindle/snap/request', {
      method: 'POST',
      headers: authHdr,
      body: JSON.stringify({ input: { type: 'drag', x1: 900, y1: 500, x2: 400, y2: 500, steps: 10, ori: 'R' } }),
    }), env);
    const dragPoll = await (await handleRequest(makeReq('/api/kindle/snap/poll', { headers: authHdr }), env)).text();
    assert.match(dragPoll, /^DRAG:\d+:900:500:400:500:10:R$/);
  });

  await test('v73: normalizeScreenTimeAppName prettifies Android package names and Windows .Root/.exe suffixes', async () => {
    const norm = worker.normalizeScreenTimeAppName;
    assert.strictEqual(norm('com.google.android.apps.dreamlin'), 'Pixel Stand');
    assert.strictEqual(norm('com.google.android.apps.dreamliner'), 'Pixel Stand');
    assert.strictEqual(norm('com.google.android.apps.nexuslauncher'), 'Pixel Launcher');
    assert.strictEqual(norm('WhatsApp.Root'), 'WhatsApp');
    assert.strictEqual(norm('com.whatsapp'), 'WhatsApp');
    assert.strictEqual(norm('com.example.my_cool_app'), 'My Cool App');
    assert.strictEqual(norm('Antigravity'), 'Antigravity');
  });

  await test('v73: calendar eventOccursOnDay fast-path stays accurate with 500 distant events, nextUpcoming, and EXDATE', async () => {
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0'];
    for (let i = 0; i < 500; i++) {
      const m = String((i % 12) + 1).padStart(2, '0');
      const d = String((i % 28) + 1).padStart(2, '0');
      lines.push(
        'BEGIN:VEVENT',
        'UID:distant-' + i,
        'DTSTART:2025' + m + d + 'T100000Z',
        'DTEND:2025' + m + d + 'T110000Z',
        'SUMMARY:Past Event ' + i,
        'END:VEVENT'
      );
    }
    lines.push(
      'BEGIN:VEVENT',
      'UID:today-ended',
      'DTSTART:20270101T160000Z',
      'DTEND:20270101T170000Z',
      'SUMMARY:Afternoon Errand',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:daily-exdate',
      'DTSTART:20270101T190000Z',
      'DTEND:20270101T200000Z',
      'RRULE:FREQ=DAILY',
      'EXDATE:20270102T190000Z',
      'SUMMARY:Daily Check-in',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:tomorrow-class',
      'DTSTART:20270102T220000Z',
      'DTEND:20270102T230000Z',
      'SUMMARY:Quran class',
      'END:VEVENT',
      'END:VCALENDAR'
    );
    const allEvents = worker.parseIcsEvents(lines.join('\r\n'));
    const targetInfo = {
      year: 2027,
      month: 1,
      day: 1,
      dow: 5,
      dowLabel: 'Fri',
      dateKey: '2027-01-01',
      dateLabel: 'Fri 1 Jan',
      isToday: true,
      zToday: { year: 2027, month: 1, day: 1, dow: 5, dowLabel: 'Fri', dateKey: '2027-01-01', timeStr: '21:30', nowMins: 21 * 60 + 30 },
    };
    const payload = worker.buildCalendarDayPayload(allEvents, targetInfo, { timezone: 'Europe/London' }, { loaded: 1, failed: 0 });
    assert.strictEqual(payload.events.length, 2);
    assert(payload.nextUpcoming);
    assert.strictEqual(payload.nextUpcoming.dateKey, '2027-01-02');
    assert.strictEqual(payload.nextUpcoming.time, '22:00');
    assert.strictEqual(payload.nextUpcoming.title, 'Quran class');
  });

  await test('v74: buildLocationQueries, matchPublicLandmark, and haversineKm resolve London venues cleanly', async () => {
    const q1 = worker.buildLocationQueries('Rear gate of East London Mosque, opposite Station Road', 'Charity Workshop', 'London');
    assert(q1.length >= 1);
    assert.strictEqual(q1[0].toLowerCase().includes('rear gate'), false);
    assert.strictEqual(q1[0].toLowerCase().includes('east london mosque'), true);
    assert.deepStrictEqual(worker.buildLocationQueries('https://zoom.us/j/123456', 'Call', 'London'), []);
    assert.deepStrictEqual(worker.buildLocationQueries('Online', 'Webinar', 'London'), []);

    const kx = worker.matchPublicLandmark("King's Cross Station", 'Train');
    assert(kx && kx.placeLabel === "King's Cross");
    const ucl = worker.matchPublicLandmark('UCL, Gower Street', 'Lecture');
    assert(ucl && ucl.placeLabel === 'UCL, Bloomsbury');
    const elm = worker.matchPublicLandmark('', 'Charity Workshop at East London Mosque');
    assert(elm && elm.placeLabel === 'East London Mosque, Whitechapel');
    const dist = worker.haversineKm(elm.lat, elm.lon, kx.lat, kx.lon);
    assert(dist >= 4.0 && dist <= 4.7, "Expected ~4.3 km between ELM and King's Cross, got " + dist);
  });

  await test('v74: GET /api/calendar/map returns stops, unlocated, totalKm, uses 0 KV ops, and caches Nominatim in DO', async () => {
    const DeskStateDO = worker.DeskStateDO;
    const doStore = new Map();
    const doInstance = new DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = { fetch: (req) => doInstance.fetch(req) };
    let kvOps = 0;
    const mockKv = {
      async get() { kvOps += 1; return null; },
      async put() { kvOps += 1; },
      async delete() { kvOps += 1; },
    };

    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:ev-1',
      'DTSTART:20270101T114500Z',
      'DTEND:20270101T124500Z',
      'SUMMARY:Charity Workshop',
      'LOCATION:Rear gate of East London Mosque, opposite Station Road',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:ev-2',
      'DTSTART:20270101T140000Z',
      'DTEND:20270101T150000Z',
      'SUMMARY:Museum Visit',
      'LOCATION:British Museum, Great Russell St',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:ev-3',
      'DTSTART:20270101T160500Z',
      'DTEND:20270101T163000Z',
      'SUMMARY:Maghrib',
      "LOCATION:King's Cross Station",
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:ev-4',
      'DTSTART:20270101T180000Z',
      'DTEND:20270101T183000Z',
      'SUMMARY:Zoom Sync',
      'LOCATION:https://zoom.us/j/999',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    let nominatimCalls = 0;
    const origFetch = global.fetch;
    global.fetch = async (u) => {
      const s = String(u);
      if (s.includes('cal.example')) {
        return new Response(ics, { status: 200, headers: { 'Content-Type': 'text/calendar' } });
      }
      if (s.includes('nominatim.openstreetmap.org')) {
        nominatimCalls += 1;
        return new Response(JSON.stringify([{ lat: '51.5194', lon: '-0.1270', display_name: 'British Museum, Great Russell Street, London, UK' }]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return origFetch(u);
    };

    try {
      const env = makeEnv({
        APP_PIN: '',
        CALENDAR_ICS_URLS: 'https://cal.example/test.ics',
        DESK_KV: mockKv,
        DESK_STATE: { idFromName: () => 'global-id', get: () => doStub },
      });
      const r1 = await (await handleRequest(makeReq('/api/calendar/map?date=2027-01-01'), env)).json();
      assert.strictEqual(r1.stops.length, 3);
      assert.strictEqual(r1.unlocated.length, 1);
      assert.strictEqual(r1.unlocated[0].title, 'Zoom Sync');
      assert(r1.totalKm > 4.5, 'Expected multi-stop route totalKm > 4.5, got ' + r1.totalKm);
      assert.strictEqual(nominatimCalls, 1, 'Expected exactly 1 Nominatim lookup for British Museum');

      // Second call hits DO geocodeCache (0 additional Nominatim calls)
      const r2 = await (await handleRequest(makeReq('/api/calendar/map?date=2027-01-01'), env)).json();
      assert.strictEqual(r2.stops.length, 3);
      assert.strictEqual(nominatimCalls, 1, 'Expected geocodeCache hit with 0 extra Nominatim calls');
      assert.strictEqual(r2.stops[1].placeLabel, 'British Museum, Great Russell Street');
      assert(kvOps <= 2, 'Expected minimal KV ops (only calendar cache read/write), got ' + kvOps);
    } finally {
      global.fetch = origFetch;
    }
  });

  await test('v76: decodeGooglePolyline, downsamplePolyline, and sanitizeErrorText redact GOOGLE_MAPS_API_KEY', async () => {
    const pts = worker.decodeGooglePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
    assert.strictEqual(pts.length, 3);
    assert(Math.abs(pts[0][1] - 38.5) < 0.001 && Math.abs(pts[0][0] - (-120.2)) < 0.001);
    const big = Array.from({ length: 120 }, (_, i) => [i * 0.01, 51.5 + i * 0.001]);
    const sampled = worker.downsamplePolyline(big, 20);
    assert.strictEqual(sampled.length, 20);
    assert.deepStrictEqual(sampled[0], big[0]);
    assert.deepStrictEqual(sampled[19], big[119]);
    const redacted = worker.sanitizeErrorText(
      { message: 'Failed calling Google with key AIzaSySecretTestKey123456' },
      { googleMapsApiKey: 'AIzaSySecretTestKey123456' }
    );
    assert.strictEqual(redacted.includes('AIzaSySecretTestKey123456'), false);
    assert.strictEqual(redacted.includes('[REDACTED]'), true);
  });

  await test('v76: GET /api/calendar/map uses Google Routes v2 TRANSIT, Gemini inference, and DO routeCache', async () => {
    const DeskStateDO = worker.DeskStateDO;
    const doStore = new Map();
    const doInstance = new DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = { fetch: (req) => doInstance.fetch(req) };
    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:ev-elm',
      'DTSTART:20270101T114500Z',
      'DTEND:20270101T124500Z',
      'SUMMARY:Charity Workshop',
      'LOCATION:East London Mosque',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:ev-kx',
      'DTSTART:20270101T160500Z',
      'DTEND:20270101T163000Z',
      'SUMMARY:Maghrib',
      "LOCATION:King's Cross Station",
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:ev-dinner',
      'DTSTART:20270101T163000Z',
      'DTEND:20270101T171500Z',
      'SUMMARY:Dinner with Family',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    let routesCalls = 0;
    let geocodeCalls = 0;
    const origFetch = global.fetch;
    global.fetch = async (u) => {
      const s = String(u);
      if (s.includes('cal.example')) return new Response(ics, { status: 200 });
      if (s.includes('maps.googleapis.com/maps/api/geocode')) {
        geocodeCalls += 1;
        return new Response(JSON.stringify({
          status: 'OK',
          results: [{ formatted_address: 'British Museum Cafe, Bloomsbury, London, UK', geometry: { location: { lat: 51.5194, lng: -0.1270 } } }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (s.includes('routes.googleapis.com/directions/v2:computeRoutes')) {
        routesCalls += 1;
        return new Response(JSON.stringify({
          routes: [{
            duration: '2400s',
            distanceMeters: 12400,
            legs: [{
              steps: [
                {
                  travelMode: 'TRANSIT',
                  staticDuration: '1260s',
                  polyline: { encodedPolyline: '_p~iF~ps|U_ulLnnqC' },
                  transitDetails: { transitLine: { nameShort: 'Weaver', vehicle: { type: 'OVERGROUND' } } },
                },
              ],
            }],
          }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (s.includes('generativelanguage.googleapis.com')) {
        return new Response(JSON.stringify({
          outputs: [{ type: 'text', text: '[{"idx":2,"query":"British Museum Cafe, Bloomsbury, London","placeLabel":"British Museum Cafe"}]' }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return origFetch(u);
    };

    try {
      const env = makeEnv({
        APP_PIN: 'pin-1234',
        CALENDAR_ICS_URLS: 'https://cal.example/test.ics',
        GOOGLE_MAPS_API_KEY: 'test-gmaps-key',
        GEMINI_API_KEY: 'test-gem-key',
        DESK_STATE: { idFromName: () => 'global-id', get: () => doStub },
      });
      const auth = { Authorization: 'Bearer ' + env.MUSE_TOKEN };
      const r1Res = await handleRequest(makeReq('/api/calendar/map?date=2027-01-01', { headers: auth }), env);
      const r1 = await r1Res.json();
      assert(r1 && r1.mapsMeta, 'Unexpected r1 (' + r1Res.status + '): ' + JSON.stringify(r1));
      assert.strictEqual(r1.mapsMeta.googleMapsEnabled, true);
      assert.strictEqual(r1.mapsMeta.routeProvider, 'google');
      assert.strictEqual(r1.mapsMeta.geminiInferredCount, 1);
      assert.strictEqual(r1.stops.length, 3);
      assert.strictEqual(r1.stops[1].route.durationMins, 40);
      assert.strictEqual(r1.stops[1].route.summary, 'Weaver');
      assert.strictEqual(r1.stops[2].inferred, true);
      assert.strictEqual(r1.stops[2].source, 'gemini');
      assert.strictEqual(geocodeCalls, 1);
      assert.strictEqual(routesCalls, 2);

      // Second call uses DO routeCache & geocodeCache (0 duplicate Google calls)
      const r2 = await (await handleRequest(makeReq('/api/calendar/map?date=2027-01-01', { headers: auth }), env)).json();
      assert.strictEqual(r2.stops.length, 3);
      assert.strictEqual(routesCalls, 2, 'Expected DO routeCache hit');
      assert.strictEqual(geocodeCalls, 1, 'Expected DO geocodeCache hit');
    } finally {
      global.fetch = origFetch;
    }
  });

  await test('v76: MCP manage_saved_places and set_day_places persist privately in DeskStateDO with 0 KV ops', async () => {
    const DeskStateDO = worker.DeskStateDO;
    const doStore = new Map();
    const doInstance = new DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = { fetch: (req) => doInstance.fetch(req) };
    let kvOps = 0;
    const env = makeEnv({
      DESK_KV: {
        async get() { kvOps += 1; return null; },
        async put() { kvOps += 1; },
        async delete() { kvOps += 1; },
      },
      DESK_STATE: { idFromName: () => 'global-id', get: () => doStub },
    });
    const auth = { Authorization: 'Bearer ' + env.MUSE_TOKEN };
    const callMcp = async (name, args) => {
      const res = await handleRequest(makeReq('/mcp', {
        method: 'POST',
        headers: auth,
        body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
      }), env);
      const j = await res.json();
      return JSON.parse(j.result.content[0].text);
    };

    const s1 = await callMcp('manage_saved_places', { action: 'set', alias: 'Family place', place_label: 'Family Place', lat: 51.5194, lon: -0.1270 });
    assert.strictEqual(s1.ok, true);
    const l1 = await callMcp('manage_saved_places', { action: 'list' });
    assert(l1.savedPlaces['family place']);
    const dp = await callMcp('set_day_places', {
      date: '2027-01-01',
      places: [{ event_title: 'Dinner', place_label: 'Local Cafe', lat: 51.52, lon: -0.12 }],
    });
    assert.strictEqual(dp.ok, true);
    assert.strictEqual(dp.count, 1);
    await callMcp('manage_saved_places', { action: 'delete', alias: 'Family place' });
    const l2 = await callMcp('manage_saved_places', { action: 'list' });
    assert.strictEqual(l2.savedPlaces['family place'], undefined);
    assert.strictEqual(kvOps, 0, 'Expected 0 KV ops for saved/day places');
  });

  await test('v77: set_current_location, standalone set_day_places, and get_desk_status.map work end-to-end with 0 KV ops', async () => {
    const DeskStateDO = worker.DeskStateDO;
    const doStore = new Map();
    const doInstance = new DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = { fetch: (req) => doInstance.fetch(req) };
    let kvOps = 0;
    const env = makeEnv({
      APP_PIN: 'pin-1234',
      CALENDAR_ICS_URLS: 'https://cal.example/v77.ics',
      GOOGLE_MAPS_API_KEY: 'test-gmaps-key',
      DESK_KV: {
        async get() { kvOps += 1; return null; },
        async put() { kvOps += 1; },
        async delete() { kvOps += 1; },
      },
      DESK_STATE: { idFromName: () => 'global-id', get: () => doStub },
    });
    const auth = { Authorization: 'Bearer ' + env.MUSE_TOKEN };
    const callMcp = async (name, args) => {
      const res = await handleRequest(makeReq('/mcp', {
        method: 'POST',
        headers: auth,
        body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
      }), env);
      const j = await res.json();
      return JSON.parse(j.result.content[0].text);
    };

    const origFetch = global.fetch;
    global.fetch = async (u) => {
      const s = String(u);
      if (s.includes('cal.example/v77.ics')) {
        return new Response([
          'BEGIN:VCALENDAR',
          'VERSION:2.0',
          'BEGIN:VEVENT',
          'UID:ev-past',
          'DTSTART:20270101T100000Z',
          'DTEND:20270101T110000Z',
          'SUMMARY:Morning Lecture',
          'LOCATION:UCL',
          'END:VEVENT',
          'BEGIN:VEVENT',
          'UID:ev-unloc',
          'DTSTART:20270101T150000Z',
          'DTEND:20270101T160000Z',
          'SUMMARY:Errand with friend',
          'END:VEVENT',
          'END:VCALENDAR',
        ].join('\r\n'), { status: 200 });
      }
      if (s.includes('routes.googleapis.com/directions/v2:computeRoutes')) {
        return new Response(JSON.stringify({
          routes: [{
            duration: '1800s',
            distanceMeters: 9500,
            legs: [{
              steps: [{
                travelMode: 'TRANSIT',
                staticDuration: '1200s',
                polyline: { encodedPolyline: '_p~iF~ps|U_ulLnnqC' },
                transitDetails: { transitLine: { nameShort: 'Victoria', vehicle: { type: 'SUBWAY' } } },
              }],
            }],
          }],
        }), { status: 200 });
      }
      return origFetch(u);
    };

    try {
      await callMcp('manage_saved_places', { action: 'set', alias: 'Home', place_label: 'Home', lat: 51.5308, lon: -0.1238 });
      await callMcp('set_day_places', {
        date: '2027-01-01',
        places: [{ time: '13:00', title: 'Lunch Stop', place_label: 'Local Cafe', lat: 51.55, lon: -0.08, status: 'visited' }],
      });
      const curRes = await callMcp('set_current_location', { label: 'Home' });
      assert.strictEqual(curRes.ok, true);
      assert.strictEqual(curRes.currentLocation.label, 'Home');

      const mapRes = await (await handleRequest(makeReq('/api/calendar/map?date=2027-01-01', { headers: auth }), env)).json();
      assert.strictEqual(mapRes.stops.length, 3, 'Expected Morning Lecture + standalone Lunch Stop + NOW Home');
      assert.strictEqual(mapRes.stops[0].title, 'Morning Lecture');
      assert.strictEqual(mapRes.stops[1].title, 'Lunch Stop');
      assert.strictEqual(mapRes.stops[1].source, 'muse');
      assert.strictEqual(mapRes.stops[2].isCurrentLocation, true);
      assert.strictEqual(mapRes.stops[2].title, 'Home');
      assert.strictEqual(mapRes.stops[2].route.summary, 'Victoria');

      const statusRes = await (await handleRequest(makeReq('/api/muse/status', { headers: auth }), env)).json();
      assert(statusRes.map, 'Expected map section in /api/muse/status');
      assert.strictEqual(statusRes.map.currentLocation.label, 'Home');
      assert(statusRes.map.savedPlaceAliases.includes('home'));
      assert(statusRes.map.todayDayPlaces.length === 1);
      // Clear current location works
      const clr = await callMcp('set_current_location', { label: 'Home', clear: true });
      assert.strictEqual(clr.ok, true);
      const statusAfter = await (await handleRequest(makeReq('/api/muse/status', { headers: auth }), env)).json();
      assert.strictEqual(statusAfter.map.currentLocation, null);
    } finally {
      global.fetch = origFetch;
    }
  });

  // v78 Security hardening, scoped secrets, map privacy & Car/Transit routing tests
  await test('v78: global PIN lockout (25 across IPs), IPv6 /64 normalization, 200-IP table capacity fail-closed, and cross-site unlock 403', async () => {
    // 1. IPv6 :: /64 normalization
    assert.strictEqual(worker.normalizeRateLimitIp('2001:db8::1'), '2001:0db8:0000:0000');
    assert.strictEqual(worker.normalizeRateLimitIp('2001:db8::2'), '2001:0db8:0000:0000');
    assert.strictEqual(worker.normalizeRateLimitIp('[2001:db8:0:0::99%eth0]'), '2001:0db8:0000:0000');

    const makeDoEnv = () => {
      const doStore = new Map();
      const doInstance = new worker.DeskStateDO({
        storage: {
          async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
          async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
          async delete(k) { doStore.delete(k); },
        },
      });
      const doStub = { fetch: (req) => doInstance.fetch(req) };
      return {
        doStore,
        doInstance,
        env: makeEnv({
          APP_PIN: 'strong-passphrase-78',
          DESK_STATE: { idFromName: () => 'global-id', get: () => doStub },
        }),
      };
    };

    // 2. Cross-site POST /api/unlock returns 403
    {
      const { env } = makeDoEnv();
      const xSite = await handleRequest(makeReq('/api/unlock', {
        method: 'POST',
        headers: { 'Sec-Fetch-Site': 'cross-site' },
        body: { pin: 'strong-passphrase-78' },
      }), env);
      assert.strictEqual(xSite.status, 403);
      const xOrigin = await handleRequest(makeReq('/api/unlock', {
        method: 'POST',
        headers: { Origin: 'https://evil.example' },
        body: { pin: 'strong-passphrase-78' },
      }), env);
      assert.strictEqual(xOrigin.status, 403);
    }

    // 3. IPv6 /64 addresses share the same per-IP bucket (5 from ::1 + 5 from ::2 => ::3 blocked with 429)
    {
      const { env } = makeDoEnv();
      for (let i = 0; i < 5; i++) {
        const r = await handleRequest(makeReq('/api/unlock', {
          method: 'POST',
          headers: { 'cf-connecting-ip': '2001:db8::1' },
          body: { pin: 'wrong' },
        }), env);
        assert.strictEqual(r.status, 401);
      }
      for (let i = 0; i < 5; i++) {
        const r = await handleRequest(makeReq('/api/unlock', {
          method: 'POST',
          headers: { 'cf-connecting-ip': '2001:db8::2' },
          body: { pin: 'wrong' },
        }), env);
        assert.strictEqual(r.status, 401);
      }
      const v6Blocked = await handleRequest(makeReq('/api/unlock', {
        method: 'POST',
        headers: { 'cf-connecting-ip': '2001:db8::3' },
        body: { pin: 'strong-passphrase-78' },
      }), env);
      assert.strictEqual(v6Blocked.status, 429, 'Expected IPv6 /64 siblings to share bucket and return 429');
    }

    // 4. Global PIN lockout: 25 failed attempts across distinct IPs triggers 429 even from a brand-new IP
    {
      const { env } = makeDoEnv();
      for (let ipIdx = 0; ipIdx < 5; ipIdx++) {
        for (let attempt = 0; attempt < 5; attempt++) {
          const r = await handleRequest(makeReq('/api/unlock', {
            method: 'POST',
            headers: { 'cf-connecting-ip': '198.51.100.' + (10 + ipIdx) },
            body: { pin: 'wrong-guess' },
          }), env);
          assert.strictEqual(r.status, 401);
        }
      }
      const globalBlocked = await handleRequest(makeReq('/api/unlock', {
        method: 'POST',
        headers: { 'cf-connecting-ip': '198.51.100.250' },
        body: { pin: 'strong-passphrase-78' },
      }), env);
      assert.strictEqual(globalBlocked.status, 429, 'Expected 25 global failed attempts across IPs to trigger 429');
    }

    // 5. 200-IP table capacity fail-closed
    {
      const { doStore, doInstance, env } = makeDoEnv();
      const ips = {};
      const future = Date.now() + 600000;
      for (let i = 0; i < 200; i++) {
        ips['203.0.113.' + i] = { count: 1, resetAtMs: future };
      }
      doStore.set('unlockLimits', { ips, global: { count: 1, resetAtMs: future } });

      const directResp = await (await doInstance.fetch(new Request('https://do.internal/unlock-limit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'attempt', ip: '198.51.100.201' }),
      }))).json();
      assert.strictEqual(directResp.blocked, true);
      assert.strictEqual(directResp.reason, 'capacity');

      const capRes = await handleRequest(makeReq('/api/unlock', {
        method: 'POST',
        headers: { 'cf-connecting-ip': '198.51.100.202' },
        body: { pin: 'strong-passphrase-78' },
      }), env);
      assert.strictEqual(capRes.status, 429, 'Expected 200-IP table capacity overflow to fail closed with 429');
    }
  });

  await test('v78: /settings frame headers, / and /unlock omit XFO, /emulator* returns 404, /mcp/info requires auth, /api/health reports security', async () => {
    const envWithAssets = makeEnv({
      APP_PIN: 'pass-78',
      SESSION_SECRET: 'dedicated-sess-secret',
      OUTLOOK_WEBHOOK_SECRET: 'dedicated-outlook-secret',
      LAPTOP_SYNC_TOKEN: 'dedicated-laptop-token',
      KINDLE_SNAP_TOKEN: 'dedicated-snap-token',
      ASSETS: { fetch: async () => new Response('<html>dash</html>', { status: 200, headers: { 'Content-Type': 'text/html' } }) },
    });

    // /emulator and /emulator/ (and /ai-widgets*) return 404
    for (const p of ['/emulator', '/emulator/', '/emulator.html', '/ai-widgets', '/ai-widgets/']) {
      const r = await handleRequest(makeReq(p), envWithAssets);
      assert.strictEqual(r.status, 404, 'Expected 404 for ' + p);
    }

    // /mcp/info returns 401 unauthenticated, 200 with Bearer MUSE_TOKEN
    const mcpUnauth = await handleRequest(makeReq('/mcp/info'), envWithAssets);
    assert.strictEqual(mcpUnauth.status, 401);
    const mcpAuthed = await handleRequest(makeReq('/mcp/info', {
      headers: { Authorization: 'Bearer ' + envWithAssets.MUSE_TOKEN },
    }), envWithAssets);
    assert.strictEqual(mcpAuthed.status, 200);
    const mcpInfo = await mcpAuthed.json();
    assert(Array.isArray(mcpInfo.tools) && mcpInfo.tools.length > 0);

    // Unlock to obtain session + entry cookies
    const unlockPage = await handleRequest(makeReq('/unlock'), envWithAssets);
    assert.strictEqual(unlockPage.status, 200);
    assert.strictEqual(unlockPage.headers.get('x-frame-options'), null, '/unlock must omit X-Frame-Options');

    const unlockPost = await handleRequest(makeReq('/api/unlock', {
      method: 'POST',
      body: { pin: 'pass-78' },
    }), envWithAssets);
    assert.strictEqual(unlockPost.status, 200);
    const cookies = typeof unlockPost.headers.getSetCookie === 'function'
      ? unlockPost.headers.getSetCookie()
      : [unlockPost.headers.get('set-cookie') || ''];
    const sessionPair = extractCookiePair(cookies.find((c) => c.startsWith('kdb_session=')));
    const entryPair = extractCookiePair(cookies.find((c) => c.startsWith('kdb_entry=')));

    // GET / omits X-Frame-Options (WebLaunch iframe compatibility)
    const rootRes = await handleRequest(makeReq('/', {
      headers: { Cookie: sessionPair + '; ' + entryPair },
    }), envWithAssets);
    assert.strictEqual(rootRes.status, 200);
    assert.strictEqual(rootRes.headers.get('x-frame-options'), null, '/ must omit X-Frame-Options');

    // GET /settings includes X-Frame-Options: DENY and CSP frame-ancestors 'none'
    const settingsRes = await handleRequest(makeReq('/settings', {
      headers: { Cookie: sessionPair },
    }), envWithAssets);
    assert.strictEqual(settingsRes.status, 200);
    assert.strictEqual(settingsRes.headers.get('x-frame-options'), 'DENY');
    const csp = settingsRes.headers.get('content-security-policy') || '';
    assert(csp.includes("frame-ancestors 'none'"), 'Expected CSP frame-ancestors none on /settings, got: ' + csp);

    // GET /api/health reports v78 + security object
    const healthRes = await handleRequest(makeReq('/api/health', {
      headers: { Authorization: 'Bearer ' + envWithAssets.MUSE_TOKEN },
    }), envWithAssets);
    assert.strictEqual(healthRes.status, 200);
    const health = await healthRes.json();
    assert.strictEqual(health.uiVersion, 'v78');
    assert(health.security && typeof health.security === 'object', 'Expected security object in /api/health');
    assert.strictEqual(health.security.pinConfigured, true);
    assert.strictEqual(health.security.dedicatedSessionSecret, true);
    assert.strictEqual(health.security.dedicatedOutlookSecret, true);
    assert.strictEqual(health.security.dedicatedLaptopToken, true);
    assert.strictEqual(health.security.dedicatedKindleSnapToken, true);
    assert.strictEqual(health.security.remoteTouchEnabled, false);
    assert.strictEqual(health.security.publicMapFallbacksEnabled, false);
  });

  await test('v78: dedicated token scoping rejects MUSE_TOKEN on scoped routes and guards KINDLE_REMOTE_INPUT_ENABLED', async () => {
    const doStore = new Map();
    const doInstance = new worker.DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = { fetch: (req) => doInstance.fetch(req) };
    const baseEnv = {
      APP_PIN: 'pin-78',
      MUSE_TOKEN: 'muse-token-only-111',
      OUTLOOK_WEBHOOK_SECRET: 'outlook-secret-only-222',
      LAPTOP_SYNC_TOKEN: 'laptop-token-only-333',
      KINDLE_SNAP_TOKEN: 'snap-token-only-444',
      DESK_STATE: { idFromName: () => 'global-id', get: () => doStub },
    };
    const env = makeEnv(baseEnv);
    const museHdr = { Authorization: 'Bearer ' + env.MUSE_TOKEN };
    const laptopHdr = { Authorization: 'Bearer ' + env.LAPTOP_SYNC_TOKEN };
    const snapHdr = { Authorization: 'Bearer ' + env.KINDLE_SNAP_TOKEN };

    // 1. Outlook webhook rejects MUSE_TOKEN, accepts OUTLOOK_WEBHOOK_SECRET
    const outlookBad = await handleRequest(makeReq('/webhook/outlook-notif', {
      method: 'POST',
      headers: { 'X-Webhook-Secret': env.MUSE_TOKEN },
      body: { title: 'Prof', sub: 'user@example.edu', text: 'Hello', big: 'Hello' },
    }), env);
    assert.strictEqual(outlookBad.status, 401);
    const outlookOk = await handleRequest(makeReq('/webhook/outlook-notif', {
      method: 'POST',
      headers: { 'X-Webhook-Secret': env.OUTLOOK_WEBHOOK_SECRET },
      body: { title: 'Prof', sub: 'user@example.edu', text: 'Room change', big: 'Room change to 204' },
    }), env);
    assert.strictEqual(outlookOk.status, 200);

    // 2. Laptop sync & running agents reject MUSE_TOKEN, accept LAPTOP_SYNC_TOKEN
    assert.strictEqual((await handleRequest(makeReq('/api/laptop/heartbeat', {
      method: 'POST',
      headers: museHdr,
      body: { mode: 'coding', app: 'IDE', live: true, streakSeconds: 10 },
    }), env)).status, 401);
    assert.strictEqual((await handleRequest(makeReq('/api/laptop/heartbeat', {
      method: 'POST',
      headers: laptopHdr,
      body: { mode: 'coding', app: 'IDE', live: true, streakSeconds: 10 },
    }), env)).status, 200);

    assert.strictEqual((await handleRequest(makeReq('/api/agents/running', {
      method: 'POST',
      headers: museHdr,
      body: { id: 'ag-1', project: 'test' },
    }), env)).status, 401);
    assert.strictEqual((await handleRequest(makeReq('/api/agents/running', {
      method: 'POST',
      headers: laptopHdr,
      body: { id: 'ag-1', project: 'test' },
    }), env)).status, 200);
    assert.strictEqual((await handleRequest(makeReq('/api/agents/running?id=ag-1', {
      method: 'DELETE',
      headers: museHdr,
    }), env)).status, 401);
    assert.strictEqual((await handleRequest(makeReq('/api/agents/running?id=ag-1', {
      method: 'DELETE',
      headers: laptopHdr,
    }), env)).status, 200);

    // 3. Kindle snap routes reject MUSE_TOKEN, accept KINDLE_SNAP_TOKEN
    assert.strictEqual((await handleRequest(makeReq('/api/kindle/snap/request', {
      method: 'POST',
      headers: museHdr,
      body: { tab: 'map' },
    }), env)).status, 401);
    const snapReqOk = await handleRequest(makeReq('/api/kindle/snap/request', {
      method: 'POST',
      headers: snapHdr,
      body: { tab: 'map' },
    }), env);
    assert.strictEqual(snapReqOk.status, 200);

    assert.strictEqual((await handleRequest(makeReq('/api/kindle/snap/poll', {
      headers: museHdr,
    }), env)).status, 401);
    assert.strictEqual((await handleRequest(makeReq('/api/kindle/snap/poll', {
      headers: snapHdr,
    }), env)).status, 200);

    const pngBytes = new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D]);
    assert.strictEqual((await handleRequest(new Request('https://desk-test.workers.dev/api/kindle/snap/upload?id=bad!id$99', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + env.MUSE_TOKEN, 'Content-Type': 'image/png' },
      body: pngBytes,
    }), env)).status, 401);
    const uploadOk = await handleRequest(new Request('https://desk-test.workers.dev/api/kindle/snap/upload?id=bad!id$99', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + env.KINDLE_SNAP_TOKEN, 'Content-Type': 'image/png' },
      body: pngBytes,
    }), env);
    assert.strictEqual(uploadOk.status, 200);

    assert.strictEqual((await handleRequest(makeReq('/api/kindle/snap/latest?meta=1', {
      headers: museHdr,
    }), env)).status, 401);
    const latestOk = await handleRequest(makeReq('/api/kindle/snap/latest?meta=1', {
      headers: snapHdr,
    }), env);
    assert.strictEqual(latestOk.status, 200);
    const latestJson = await latestOk.json();
    assert.strictEqual(latestJson.id, 'badid99', 'Expected snap id sanitized to alphanumeric/_/-');

    // 4. Remote touch input blocked (403) when KINDLE_REMOTE_INPUT_ENABLED unset, allowed (200) when '1'
    const tapBlocked = await handleRequest(makeReq('/api/kindle/snap/request', {
      method: 'POST',
      headers: snapHdr,
      body: { tab: 'map', input: { type: 'tap', x: 100, y: 100 } },
    }), env);
    assert.strictEqual(tapBlocked.status, 403);

    const envWithInput = makeEnv(Object.assign({}, baseEnv, { KINDLE_REMOTE_INPUT_ENABLED: '1' }));
    const tapAllowed = await handleRequest(makeReq('/api/kindle/snap/request', {
      method: 'POST',
      headers: snapHdr,
      body: { tab: 'map', input: { type: 'tap', x: 100, y: 100 } },
    }), envWithInput);
    assert.strictEqual(tapAllowed.status, 200);
  });

  await test('v78: map privacy (no Nominatim/TfL fallback, masked savedPlaces in Gemini), Car/Transit DRIVE routing, and places prune/clear', async () => {
    const doStore = new Map();
    const doInstance = new worker.DeskStateDO({
      storage: {
        async get(k) { return doStore.has(k) ? JSON.parse(JSON.stringify(doStore.get(k))) : undefined; },
        async put(k, v) { doStore.set(k, JSON.parse(JSON.stringify(v))); },
        async delete(k) { doStore.delete(k); },
      },
    });
    const doStub = { fetch: (req) => doInstance.fetch(req) };
    const env = makeEnv({
      APP_PIN: 'pin-map-78',
      CALENDAR_ICS_URLS: 'https://cal.example/v78-map.ics',
      GOOGLE_MAPS_API_KEY: 'test-gmaps-key-78',
      GEMINI_API_KEY: 'test-gem-key-78',
      DESK_STATE: { idFromName: () => 'global-id', get: () => doStub },
    });
    const auth = { Authorization: 'Bearer ' + env.MUSE_TOKEN };
    const callMcp = async (name, args) => {
      const res = await handleRequest(makeReq('/mcp', {
        method: 'POST',
        headers: auth,
        body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
      }), env);
      const j = await res.json();
      return JSON.parse(j.result.content[0].text);
    };

    const ics = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'BEGIN:VEVENT',
      'UID:ev-home',
      'DTSTART:20270101T090000Z',
      'DTEND:20270101T100000Z',
      'SUMMARY:Morning Prep',
      'LOCATION:Home',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:ev-mystery',
      'DTSTART:20270101T110000Z',
      'DTEND:20270101T120000Z',
      'SUMMARY:Coffee Catchup',
      'LOCATION:Unresolvable Place 999',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:ev-unlocated',
      'DTSTART:20270101T130000Z',
      'DTEND:20270101T140000Z',
      'SUMMARY:Quick errand',
      'END:VEVENT',
      'BEGIN:VEVENT',
      'UID:ev-ucl',
      'DTSTART:20270101T150000Z',
      'DTEND:20270101T160000Z',
      'SUMMARY:Afternoon Seminar',
      'LOCATION:UCL',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');

    let nominatimCalls = 0;
    let tflCalls = 0;
    let geminiPromptBody = '';
    const googleRoutesBodies = [];
    let failGoogleRoutes = true;

    const origFetch = global.fetch;
    global.fetch = async (u, init) => {
      const s = String(u);
      const bodyStr = init && init.body ? String(init.body) : '';
      if (s.includes('cal.example/v78-map.ics')) {
        return new Response(ics, { status: 200, headers: { 'Content-Type': 'text/calendar' } });
      }
      if (s.includes('nominatim.openstreetmap.org')) {
        nominatimCalls += 1;
        return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (s.includes('api.tfl.gov.uk')) {
        tflCalls += 1;
        return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (s.includes('maps.googleapis.com/maps/api/geocode')) {
        return new Response(JSON.stringify({ status: 'ZERO_RESULTS', results: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (s.includes('generativelanguage.googleapis.com')) {
        geminiPromptBody = bodyStr;
        return new Response(JSON.stringify({ outputs: [{ type: 'text', text: '[]' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (s.includes('routes.googleapis.com/directions/v2:computeRoutes')) {
        const parsed = bodyStr ? JSON.parse(bodyStr) : {};
        googleRoutesBodies.push(parsed);
        if (failGoogleRoutes) {
          return new Response(JSON.stringify({ routes: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (parsed.travelMode === 'DRIVE') {
          return new Response(JSON.stringify({
            routes: [{
              duration: '900s',
              distanceMeters: 4200,
              polyline: { encodedPolyline: '_p~iF~ps|U_ulLnnqC' },
              legs: [{
                steps: [{
                  travelMode: 'DRIVE',
                  staticDuration: '900s',
                  polyline: { encodedPolyline: '_p~iF~ps|U_ulLnnqC' },
                }],
              }],
            }],
          }), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        return new Response(JSON.stringify({
          routes: [{
            duration: '1200s',
            distanceMeters: 4200,
            legs: [{
              steps: [{
                travelMode: 'TRANSIT',
                staticDuration: '1000s',
                polyline: { encodedPolyline: '_p~iF~ps|U_ulLnnqC' },
                transitDetails: { transitLine: { nameShort: 'Northern', vehicle: { type: 'SUBWAY' } } },
              }],
            }],
          }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return origFetch(u, init);
    };

    try {
      // Save a private Home place with a distinctive label to verify Gemini masking
      await callMcp('manage_saved_places', {
        action: 'set',
        alias: 'Home',
        place_label: 'Private Residence Label 78',
        lat: 51.5308,
        lon: -0.1238,
      });

      // 1. With GOOGLE_MAPS_API_KEY set & ALLOW_PUBLIC_MAP_FALLBACKS unset:
      //    Nominatim & TfL must NOT be called even when Google Geocode/Routes return empty;
      //    savedPlaces label must be masked as 'Saved location' in Gemini prompt.
      const m1 = await (await handleRequest(makeReq('/api/calendar/map?date=2027-01-01', { headers: auth }), env)).json();
      assert(m1 && Array.isArray(m1.stops));
      assert.strictEqual(nominatimCalls, 0, 'Nominatim fallback must be skipped when GOOGLE_MAPS_API_KEY is set');
      assert.strictEqual(tflCalls, 0, 'TfL fallback must be skipped when GOOGLE_MAPS_API_KEY is set');
      assert(geminiPromptBody.includes('Saved location'), 'Expected savedPlaces label masked as Saved location in Gemini prompt');
      assert(!geminiPromptBody.includes('Private Residence Label 78'), 'Raw savedPlaces label must NOT be sent to Gemini');
      assert(geminiPromptBody.includes('<untrusted_external_data>'), 'Expected untrusted_external_data wrapper in Gemini prompt');

      // 2. set_day_places persists travel_mode: 'drive', and auto / ?mode=drive calls Google Routes v2 with travelMode: 'DRIVE' and NO TRAFFIC_AWARE
      failGoogleRoutes = false;
      googleRoutesBodies.length = 0;
      const dpRes = await callMcp('set_day_places', {
        date: '2027-01-01',
        places: [{
          event_title: 'Afternoon Seminar',
          place_label: 'UCL, Bloomsbury',
          lat: 51.5246,
          lon: -0.1340,
          travel_mode: 'drive',
        }],
      });
      assert.strictEqual(dpRes.ok, true);
      const dayPlacesStored = doStore.get('dayPlaces') || {};
      assert.strictEqual(dayPlacesStored['2027-01-01'][0].travelMode, 'drive');

      const mapAuto = await (await handleRequest(makeReq('/api/calendar/map?date=2027-01-01&refresh=1', { headers: auth }), env)).json();
      const uclStopAuto = mapAuto.stops.find((s) => s.title === 'Afternoon Seminar');
      assert(uclStopAuto, 'Expected Afternoon Seminar stop');
      assert.strictEqual(uclStopAuto.travelMode, 'drive');
      assert.strictEqual(uclStopAuto.route.summary, 'Car');
      assert(googleRoutesBodies.some((b) => b.travelMode === 'DRIVE'), 'Expected Google Routes v2 DRIVE request');
      for (const b of googleRoutesBodies) {
        assert.strictEqual(JSON.stringify(b).includes('TRAFFIC_AWARE'), false, 'Must NEVER send TRAFFIC_AWARE (keeps Essentials free tier)');
      }

      // ?mode=drive forces DRIVE & sets modeOverride: 'drive'
      googleRoutesBodies.length = 0;
      const mapDrive = await (await handleRequest(makeReq('/api/calendar/map?date=2027-01-01&mode=drive&refresh=1', { headers: auth }), env)).json();
      assert.strictEqual(mapDrive.modeOverride, 'drive');
      assert.strictEqual(mapDrive.mapsMeta.routeProvider, 'google');
      const uclStopDrive = mapDrive.stops.find((s) => s.title === 'Afternoon Seminar');
      assert.strictEqual(uclStopDrive.route.summary, 'Car');
      assert(googleRoutesBodies.length >= 1 && googleRoutesBodies.every((b) => b.travelMode === 'DRIVE'));
      for (const b of googleRoutesBodies) {
        assert.strictEqual(JSON.stringify(b).includes('TRAFFIC_AWARE'), false, 'Must NEVER send TRAFFIC_AWARE on ?mode=drive');
      }

      // ?mode=transit overrides back to TRANSIT
      googleRoutesBodies.length = 0;
      const mapTransit = await (await handleRequest(makeReq('/api/calendar/map?date=2027-01-01&mode=transit&refresh=1', { headers: auth }), env)).json();
      assert.strictEqual(mapTransit.modeOverride, 'transit');
      const uclStopTransit = mapTransit.stops.find((s) => s.title === 'Afternoon Seminar');
      assert.strictEqual(uclStopTransit.route.summary, 'Northern');

      // 3. /places/prune removes expired currentLocation & old dayPlaces while preserving current day & savedPlaces
      doStore.set('currentLocation', { label: 'Expired', lat: 51.5, lon: -0.1, setAtMs: Date.now() - 999999, expiresAtMs: Date.now() - 1000 });
      const curDayPlaces = doStore.get('dayPlaces') || {};
      curDayPlaces['2026-12-01'] = [{ title: 'Old Stop', placeLabel: 'Old', lat: 51.5, lon: -0.1 }];
      doStore.set('dayPlaces', curDayPlaces);
      const pruneRes = await worker.prunePlacesData(env, '2027-01-01');
      assert.strictEqual(pruneRes.ok, true);
      assert.strictEqual(pruneRes.prunedCurrent, true);
      assert.strictEqual(pruneRes.prunedDayKeys, 1);
      assert.strictEqual(doStore.has('currentLocation'), false);
      assert.strictEqual((doStore.get('dayPlaces') || {})['2026-12-01'], undefined);
      assert((doStore.get('dayPlaces') || {})['2027-01-01'], 'Expected 2027-01-01 dayPlaces retained');
      assert((doStore.get('savedPlaces') || {}).home, 'Expected savedPlaces retained after prune');

      // 4. POST /api/settings clear_current_location & clear_all_map_data (and /places/clear)
      await callMcp('set_current_location', { label: 'Home' });
      assert(doStore.get('currentLocation'), 'Expected currentLocation set');

      const unlockResp = await handleRequest(makeReq('/api/unlock', {
        method: 'POST',
        body: { pin: 'pin-map-78' },
      }), env);
      const setCookies = typeof unlockResp.headers.getSetCookie === 'function'
        ? unlockResp.headers.getSetCookie()
        : [unlockResp.headers.get('set-cookie') || ''];
      const sessionCookie = extractCookiePair(setCookies.find((c) => c.startsWith('kdb_session=')));

      const clrCur = await (await handleRequest(makeReq('/api/settings', {
        method: 'POST',
        headers: { Cookie: sessionCookie, Origin: 'https://desk-test.workers.dev' },
        body: { action: 'clear_current_location' },
      }), env)).json();
      assert.strictEqual(clrCur.ok, true);
      assert.strictEqual(doStore.has('currentLocation'), false, 'Expected clear_current_location to remove currentLocation');
      assert((doStore.get('savedPlaces') || {}).home, 'Expected savedPlaces preserved after clear_current_location');

      const clrAll = await (await handleRequest(makeReq('/api/settings', {
        method: 'POST',
        headers: { Cookie: sessionCookie, Origin: 'https://desk-test.workers.dev' },
        body: { action: 'clear_all_map_data' },
      }), env)).json();
      assert.strictEqual(clrAll.ok, true);
      assert.strictEqual(doStore.has('currentLocation'), false);
      assert.strictEqual(doStore.has('dayPlaces'), false);
      assert.strictEqual(doStore.has('routeCache'), false);
      assert.strictEqual(doStore.has('geocodeCache'), false);
      assert.strictEqual(doStore.has('savedPlaces'), false, 'Expected clear_all_map_data to wipe savedPlaces too');
    } finally {
      global.fetch = origFetch;
    }
  });

  console.log('\nAll ' + passed + ' Cloudflare Worker tests passed.');
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
