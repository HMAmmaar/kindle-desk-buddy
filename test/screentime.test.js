'use strict';

const assert = require('assert');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const screentime = require('../lib/screentime');
const serverExports = require('../server');

let passed = 0;

async function test(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log('PASS:', name);
  } catch (err) {
    console.error('FAIL:', name);
    console.error(err && err.stack ? err.stack : err);
    process.exitCode = 1;
  }
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      srv.close(() => resolve(addr.port));
    });
  });
}

async function waitForServer(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const resp = await fetch(url);
      if (resp.ok) return;
    } catch (e) {
      // Wait and retry
    }
    await new Promise((r) => setTimeout(r, 80));
  }
  throw new Error('Timed out waiting for server at ' + url);
}

async function run() {
  // 1. Phone screen time ingest, sanitization, clamping, max 5 apps
  await test('setPhoneScreenTime sanitizes inputs, clamps minutes, and caps topApps at 5', () => {
    screentime.clearPhoneScreenTime();
    const now = new Date(2026, 11, 31, 14, 30, 0);
    const saved = screentime.setPhoneScreenTime(
      {
        totalMinutes: -25,
        limitMinutes: 120,
        topApps: [
          { name: '  Instagram   App ', minutes: 45.6 },
          'YouTube',
          { name: '', minutes: 10 },
          { name: 'WhatsApp', minutes: -5 },
          { name: 'Reddit', minutes: 18 },
          { name: 'TikTok', minutes: 2000 },
          { name: 'ShouldBeDropped', minutes: 99 },
        ],
        source: '  StayFree   MCP  ',
        note: '  High usage   note  ',
      },
      now
    );

    assert.strictEqual(saved.totalMinutes, 0);
    assert.strictEqual(saved.limitMinutes, 120);
    assert.strictEqual(saved.percentOfLimit, 0);
    assert.strictEqual(saved.status, 'ok');
    assert.strictEqual(saved.source, 'StayFree MCP');
    assert.strictEqual(saved.note, 'High usage note');
    assert.strictEqual(saved.updatedAt, '14:30');
    assert.strictEqual(saved.topApps.length, 5);
    assert.deepStrictEqual(saved.topApps[0], { name: 'Instagram App', minutes: 46 });
    assert.deepStrictEqual(saved.topApps[1], { name: 'YouTube', minutes: null });
    assert.deepStrictEqual(saved.topApps[2], { name: 'WhatsApp', minutes: 0 });
    assert.deepStrictEqual(saved.topApps[3], { name: 'Reddit', minutes: 18 });
    assert.deepStrictEqual(saved.topApps[4], { name: 'TikTok', minutes: 1440 });

    // Mutating returned object must not mutate internal state
    saved.topApps[0].name = 'MUTATED';
    const reread = screentime.getPhoneScreenTime(now);
    assert.strictEqual(reread.topApps[0].name, 'Instagram App');
  });

  // 2. Limit status thresholds
  await test('limit status thresholds: ok (<80%), near_limit (80-99%), over_limit (>=100%), no limit -> ok', () => {
    assert.strictEqual(screentime.computePhoneStatus(180, null), 'ok');
    assert.strictEqual(screentime.computePhoneStatus(180, 0), 'ok');
    assert.strictEqual(screentime.computePhoneStatus(0, 100), 'ok');
    assert.strictEqual(screentime.computePhoneStatus(79, 100), 'ok');
    assert.strictEqual(screentime.computePhoneStatus(80, 100), 'near_limit');
    assert.strictEqual(screentime.computePhoneStatus(99, 100), 'near_limit');
    assert.strictEqual(screentime.computePhoneStatus(119, 120), 'near_limit');
    assert.strictEqual(screentime.computePhoneStatus(100, 100), 'over_limit');
    assert.strictEqual(screentime.computePhoneStatus(145, 100), 'over_limit');
  });

  // 3. Auto-reset at local midnight & explicit clear
  await test('phone screen time auto-resets after local midnight and clears cleanly', () => {
    screentime.clearPhoneScreenTime();
    const beforeMidnight = new Date(2026, 11, 31, 23, 59, 0);
    const afterMidnight = new Date(2027, 0, 1, 0, 1, 0);

    screentime.setPhoneScreenTime({ totalMinutes: 90, limitMinutes: 100 }, beforeMidnight);
    assert.strictEqual(screentime.getPhoneScreenTime(beforeMidnight).status, 'near_limit');
    assert.strictEqual(screentime.getPhoneScreenTime(afterMidnight), null);

    screentime.setPhoneScreenTime({ totalMinutes: 50 }, afterMidnight);
    assert.ok(screentime.getPhoneScreenTime(afterMidnight));
    screentime.clearPhoneScreenTime();
    assert.strictEqual(screentime.getPhoneScreenTime(afterMidnight), null);
  });

  // 4. ActivityWatch offline fallback & 60s caching
  await test('fetchActivityWatchSummary fails silently offline and caches result for 60s', async () => {
    screentime.clearActivityWatchCache();
    let calls = 0;
    const offlineFetch = async () => {
      calls += 1;
      throw new Error('ECONNREFUSED');
    };
    const t0 = new Date(2026, 11, 31, 12, 0, 0);
    const first = await screentime.fetchActivityWatchSummary('http://127.0.0.1:5699', {
      now: t0,
      fetchImpl: offlineFetch,
    });
    assert.strictEqual(first.available, false);
    assert.ok(first.reason.includes('ECONNREFUSED'));
    assert.strictEqual(first.cached, false);
    assert.strictEqual(calls, 1);

    const t1 = new Date(t0.getTime() + 30 * 1000);
    const second = await screentime.fetchActivityWatchSummary('http://127.0.0.1:5699', {
      now: t1,
      fetchImpl: offlineFetch,
    });
    assert.strictEqual(second.available, false);
    assert.strictEqual(second.cached, true);
    assert.strictEqual(calls, 1);

    const t2 = new Date(t0.getTime() + 65 * 1000);
    const third = await screentime.fetchActivityWatchSummary('http://127.0.0.1:5699', {
      now: t2,
      fetchImpl: offlineFetch,
    });
    assert.strictEqual(third.available, false);
    assert.strictEqual(third.cached, false);
    assert.strictEqual(calls, 2);
  });

  // 5. ActivityWatch timeout fallback
  await test('fetchActivityWatchSummary times out cleanly when server hangs', async () => {
    screentime.clearActivityWatchCache();
    const slowFetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          const err = new Error('The operation was aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });

    const res = await screentime.fetchActivityWatchSummary('http://127.0.0.1:5698', {
      timeoutMs: 60,
      forceRefresh: true,
      fetchImpl: slowFetch,
    });
    assert.strictEqual(res.available, false);
    assert.ok(/timed out/i.test(res.reason));
  });

  // 6. ActivityWatch online parsing + unified snapshot
  await test('fetchActivityWatchSummary aggregates window and web buckets into unified snapshot', async () => {
    screentime.clearActivityWatchCache();
    screentime.clearPhoneScreenTime();
    const now = new Date(2026, 11, 31, 15, 0, 0);
    screentime.setPhoneScreenTime({ totalMinutes: 105, limitMinutes: 100, topApps: [{ name: 'Instagram', minutes: 40 }] }, now);

    const mockFetch = async (url) => {
      if (url.endsWith('/api/0/buckets')) {
        return {
          ok: true,
          json: async () => ({
            'aw-watcher-window_test': { type: 'currentwindow' },
            'aw-watcher-web-edge_test': { type: 'web.tab.current' },
          }),
        };
      }
      if (url.includes('aw-watcher-window_test/events')) {
        return {
          ok: true,
          json: async () => [
            { duration: 1800, data: { app: 'Code.exe' } },
            { duration: 900, data: { app: 'Code.exe' } },
            { duration: 600, data: { app: 'msedge.exe' } },
          ],
        };
      }
      if (url.includes('aw-watcher-web-edge_test/events')) {
        return {
          ok: true,
          json: async () => [
            { duration: 1200, data: { url: 'https://www.github.com/example/repo', title: 'GitHub' } },
            { duration: 300, data: { url: 'https://docs.python.org/3/', title: 'Python Docs' } },
          ],
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };

    const snap = await screentime.getScreenTimeSnapshot(
      { todayFocusSeconds: 3600, todayBreakdown: [{ mode: 'coding', label: 'Coding', minutes: 60 }] },
      { activityWatchUrl: 'http://127.0.0.1:5600', now, forceRefresh: true, fetchImpl: mockFetch }
    );

    assert.strictEqual(snap.laptop.todayFocusMinutes, 60);
    assert.strictEqual(snap.activityWatch.available, true);
    assert.strictEqual(snap.activityWatch.totalMinutes, 55);
    assert.deepStrictEqual(snap.activityWatch.topApps[0], { name: 'Code.exe', minutes: 45 });
    assert.deepStrictEqual(snap.activityWatch.topDomains[0], { name: 'github.com', minutes: 20 });
    assert.strictEqual(snap.phone.status, 'over_limit');
    assert.strictEqual(snap.phone.totalMinutes, 105);
  });

  // 7. Preserve all existing server.js exports
  await test('server.js retains all existing exports intact', () => {
    const expectedExports = [
      'parseSwicPrayerHtml',
      'parseIcsEvents',
      'eventOccursOnLocalDay',
      'normalizeCalendarUrl',
      'classifyActivity',
      'cleanWindowTitle',
      'splitBriefHeadlineBody',
      'setMuseNotif',
      'getActiveMuseNotifs',
      'clearMuseNotif',
      'clearMuseNotifByTag',
    ];
    for (const name of expectedExports) {
      assert.strictEqual(typeof serverExports[name], 'function', 'Missing export: ' + name);
    }

    assert.strictEqual(serverExports.classifyActivity('Code', 'server.js - Visual Studio Code').mode, 'coding');
    assert.strictEqual(serverExports.cleanWindowTitle('msedge', 'UCL Moodle - Microsoft Edge'), 'UCL Moodle');
    assert.deepStrictEqual(
      serverExports.splitBriefHeadlineBody('Focus now. One small step ahead.'),
      { headline: 'Focus now', body: 'One small step ahead.' }
    );
    serverExports.clearMuseNotif();
    serverExports.setMuseNotif('Test tagged heads-up.', 'Muse', 10, 'normal', 't1');
    assert.strictEqual(serverExports.getActiveMuseNotifs().length, 1);
    const cleared = serverExports.clearMuseNotifByTag('t1');
    assert.strictEqual(cleared.removedCount, 1);
    assert.strictEqual(serverExports.getActiveMuseNotifs().length, 0);
  });

  // 8. End-to-end server.js HTTP + MCP integration (isolated temp copy + synthetic .env)
  await test('server.js routes and MCP push_phone_screentime work end-to-end', async () => {
    const port = await getFreePort();
    const deadAwPort = await getFreePort();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kdb-st-test-'));
    const token = 'test-screentime-token-12345';
    let child = null;

    try {
      fs.mkdirSync(path.join(tmpDir, 'lib'), { recursive: true });
      fs.mkdirSync(path.join(tmpDir, 'public'), { recursive: true });
      fs.copyFileSync(path.join(__dirname, '..', 'server.js'), path.join(tmpDir, 'server.js'));
      fs.copyFileSync(path.join(__dirname, '..', 'lib', 'screentime.js'), path.join(tmpDir, 'lib', 'screentime.js'));
      fs.writeFileSync(
        path.join(tmpDir, '.env'),
        [
          'PORT=' + port,
          'MUSE_TOKEN=' + token,
          'ACTIVITYWATCH_URL=http://127.0.0.1:' + deadAwPort,
        ].join('\n'),
        'utf8'
      );

      child = spawn(process.execPath, ['server.js'], {
        cwd: tmpDir,
        stdio: 'ignore',
      });

      const base = 'http://127.0.0.1:' + port;
      await waitForServer(base + '/api/activity', 5000);

      // Initially phoneScreenTime is null
      const initialAct = await (await fetch(base + '/api/activity')).json();
      assert.strictEqual(initialAct.phoneScreenTime, null);

      const initialSt = await (await fetch(base + '/api/screentime')).json();
      assert.strictEqual(initialSt.phone, null);
      assert.strictEqual(initialSt.activityWatch.available, false);

      // Unauthorized writes must return 401
      const unauthPost = await fetch(base + '/api/screentime/phone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ totalMinutes: 50 }),
      });
      assert.strictEqual(unauthPost.status, 401);

      const unauthDel = await fetch(base + '/api/screentime/phone', { method: 'DELETE' });
      assert.strictEqual(unauthDel.status, 401);

      // Bad body returns 400
      const badPost = await fetch(base + '/api/screentime/phone', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + token,
        },
        body: JSON.stringify({ totalMinutes: 'not-a-number' }),
      });
      assert.strictEqual(badPost.status, 400);

      // Valid POST updates both /api/screentime and /api/activity
      const goodPost = await fetch(base + '/api/screentime/phone', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + token,
        },
        body: JSON.stringify({
          totalMinutes: 98,
          limitMinutes: 120,
          topApps: [{ name: 'Instagram', minutes: 42 }, { name: 'YouTube', minutes: 31 }],
          source: 'StayFree',
          note: 'Evening check',
        }),
      });
      assert.strictEqual(goodPost.status, 200);
      const postJson = await goodPost.json();
      assert.strictEqual(postJson.ok, true);
      assert.strictEqual(postJson.phone.status, 'near_limit');

      const actWithPhone = await (await fetch(base + '/api/activity')).json();
      assert.ok(actWithPhone.phoneScreenTime);
      assert.strictEqual(actWithPhone.phoneScreenTime.totalMinutes, 98);
      assert.strictEqual(actWithPhone.phoneScreenTime.limitMinutes, 120);
      assert.strictEqual(actWithPhone.phoneScreenTime.status, 'near_limit');
      assert.strictEqual(actWithPhone.phoneScreenTime.topApps.length, 2);

      // /mcp/info includes push_phone_screentime + all existing tools
      const mcpInfo = await (await fetch(base + '/mcp/info')).json();
      for (const toolName of [
        'push_kindle_notif',
        'clear_kindle_notif',
        'get_desk_status',
        'set_desk_mode',
        'clear_desk_mode',
        'push_phone_screentime',
      ]) {
        assert.ok(mcpInfo.tools.includes(toolName), 'Missing MCP tool in /mcp/info: ' + toolName);
      }

      // MCP push_phone_screentime tool call updates state
      const mcpCall = await fetch(base + '/mcp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + token,
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 42,
          method: 'tools/call',
          params: {
            name: 'push_phone_screentime',
            arguments: {
              total_minutes: 135,
              limit_minutes: 120,
              top_apps: [{ name: 'TikTok', minutes: 55 }, 'Instagram'],
              source: 'StayFree',
            },
          },
        }),
      });
      assert.strictEqual(mcpCall.status, 200);
      const mcpJson = await mcpCall.json();
      const mcpPayload = JSON.parse(mcpJson.result.content[0].text);
      assert.strictEqual(mcpPayload.ok, true);
      assert.strictEqual(mcpPayload.phone.status, 'over_limit');

      const stAfterMcp = await (await fetch(base + '/api/screentime')).json();
      assert.strictEqual(stAfterMcp.phone.totalMinutes, 135);
      assert.strictEqual(stAfterMcp.phone.status, 'over_limit');

      // Authorized DELETE clears state
      const delResp = await fetch(base + '/api/screentime/phone', {
        method: 'DELETE',
        headers: { Authorization: 'Bearer ' + token },
      });
      assert.strictEqual(delResp.status, 200);

      const actAfterDel = await (await fetch(base + '/api/activity')).json();
      assert.strictEqual(actAfterDel.phoneScreenTime, null);
    } finally {
      if (child && child.exitCode === null) {
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, 2000);
          child.once('exit', () => {
            clearTimeout(timer);
            resolve();
          });
          child.kill();
        });
      }
      fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  // 9. Hourly day-graph sanitization and aggregation
  await test('sanitizeHourlyMinutes and buildDailyHourlyGraph combine laptop and phone hours', () => {
    const fromArr = screentime.sanitizeHourlyMinutes([
      { hour: 9, minutes: 25 },
      { hour: '10:00', minutes: 95 },
      { hour: 25, minutes: 10 },
    ]);
    assert.deepStrictEqual(fromArr, { 9: 25, 10: 60 });

    const fromObj = screentime.sanitizeHourlyMinutes({ '08:00': 15, '14': 40 });
    assert.deepStrictEqual(fromObj, { 8: 15, 14: 40 });

    const graph = screentime.buildDailyHourlyGraph(
      { 9: 35, 10: 50 },
      [],
      [{ hour: '09:00', minutes: 10 }, { hour: '11:00', minutes: 20 }]
    );
    assert.strictEqual(graph.length, 24); // always 00:00..23:00
    assert.strictEqual(graph[0].hour, '00:00');
    assert.strictEqual(graph[23].hour, '23:00');
    assert.deepStrictEqual(graph[9], { hour: '09:00', laptopMinutes: 35, phoneMinutes: 10, totalMinutes: 45 });
    assert.deepStrictEqual(graph[10], { hour: '10:00', laptopMinutes: 50, phoneMinutes: 0, totalMinutes: 50 });
    assert.deepStrictEqual(graph[11], { hour: '11:00', laptopMinutes: 0, phoneMinutes: 20, totalMinutes: 20 });

    const earlyGraph = screentime.buildDailyHourlyGraph(
      { 3: 15 },
      [],
      []
    );
    assert.strictEqual(earlyGraph.length, 24);
    assert.strictEqual(earlyGraph[0].hour, '00:00');
    assert.strictEqual(earlyGraph[3].hour, '03:00');
    assert.strictEqual(earlyGraph[3].laptopMinutes, 15);
  });

  // 10. Live GET /api/screentime exposes hourlyGraph array
  await test('getScreenTimeSnapshot returns hourlyGraph with AW + phone hours', async () => {
    screentime.clearActivityWatchCache();
    screentime.clearPhoneScreenTime();
    const now = new Date(2026, 11, 31, 15, 0, 0);
    screentime.setPhoneScreenTime(
      {
        totalMinutes: 40,
        hourly: [{ hour: '10:00', minutes: 15 }, { hour: 12, minutes: 25 }],
      },
      now
    );
    const mockFetch = async (url) => {
      if (url.endsWith('/api/0/buckets')) {
        return { ok: true, json: async () => ({ 'aw-watcher-window_t': { type: 'currentwindow' } }) };
      }
      return {
        ok: true,
        json: async () => [
          { timestamp: new Date(2026, 11, 31, 10, 15, 0).toISOString(), duration: 1800, data: { app: 'Code.exe' } },
        ],
      };
    };
    const snap = await screentime.getScreenTimeSnapshot(
      { todayFocusSeconds: 1800, todayBreakdown: [], hourlyMinutes: { 9: 10 } },
      { now, forceRefresh: true, fetchImpl: mockFetch }
    );
    assert.ok(Array.isArray(snap.hourlyGraph));
    assert.strictEqual(snap.hourlyGraph.length, 24);
    const h10 = snap.hourlyGraph.find((b) => b.hour === '10:00');
    const h12 = snap.hourlyGraph.find((b) => b.hour === '12:00');
    assert.deepStrictEqual(h10, { hour: '10:00', laptopMinutes: 30, phoneMinutes: 15, totalMinutes: 45 });
    assert.deepStrictEqual(h12, { hour: '12:00', laptopMinutes: 0, phoneMinutes: 25, totalMinutes: 25 });
  });

  // 11. Action Board cap (20), priority tier sorting, focusBrief separation, clearMuseNotifById
  await test('Action Board stores up to 20, sorts tiers strictly, separates focusBrief, and dismisses by id/tag', () => {
    serverExports.clearMuseNotif();
    const readyOld = serverExports.setMuseNotif('Agent finished build.', 'ANTIGRAVITY READY', 60, 'normal', 'ag:ready1');
    const inputItem = serverExports.setMuseNotif('Need confirmation.', 'ANTIGRAVITY INPUT', 60, 'high', 'ag:in1');
    const museNormal = serverExports.setMuseNotif('Reply to Ali.', 'WhatsApp', 60, 'normal', 'wa:ali');
    const alertItem = serverExports.setMuseNotif('Build alert.', 'AGENT ALERT', 60, 'normal', 'ag:alert1');
    const museHigh = serverExports.setMuseNotif('Urgent email.', 'Outlook', 60, 'high', 'mail:urgent');

    assert.ok(Number.isFinite(museHigh.createdAtMs));
    const built = serverExports.buildBriefFeedPayload({
      demo: false,
      brief: 'Stay focused. Next lecture soon.',
      updatedAt: '14:00',
    });

    assert.ok(built.focusBrief);
    assert.strictEqual(built.focusBrief.text, 'Stay focused. Next lecture soon.');
    assert.strictEqual(built.focusBrief.headline, 'Stay focused');
    assert.strictEqual(built.focusBrief.body, 'Next lecture soon.');
    assert.strictEqual(built.focusBrief.time, '14:00');

    // Feed must contain ONLY notifications (no gemini-brief card)
    assert.strictEqual(built.feed.length, 5);
    assert.strictEqual(built.feed.some((c) => c.kind === 'gemini' || c.id === 'gemini-brief'), false);
    assert.deepStrictEqual(
      built.feed.map((c) => c.id),
      [museHigh.id, museNormal.id, inputItem.id, alertItem.id, readyOld.id]
    );

    // Dismiss by id and by tag
    assert.strictEqual(serverExports.clearMuseNotifById(museNormal.id).removedCount, 1);
    assert.strictEqual(serverExports.clearMuseNotifById('mail:urgent').removedCount, 1);
    assert.strictEqual(serverExports.getActiveMuseNotifs().length, 3);

    // Cap raised from 5 to 20
    serverExports.clearMuseNotif();
    for (let i = 1; i <= 25; i++) {
      serverExports.setMuseNotif('Item ' + i, 'Muse', 60, 'normal', 'tag:' + i);
    }
    const capped = serverExports.buildBriefFeedPayload({ brief: 'Focus.', updatedAt: '14:05' });
    assert.strictEqual(capped.feed.length, 20);
    assert.strictEqual(capped.feed[0].tag, 'tag:25');
    serverExports.clearMuseNotif();
  });

  // 12. Gemini auto-prune on DONE vs in-place update on ACTION:
  await test('refineAgentNotifWithGemini auto-prunes DONE and updates ACTION: in place', async () => {
    const origFetch = global.fetch;
    try {
      serverExports.clearMuseNotif();
      const doneItem = serverExports.setMuseNotif('Finished.', 'Antigravity', 60, 'normal', 'ag:done');
      const actItem = serverExports.setMuseNotif('Waiting.', 'Antigravity INPUT', 60, 'high', 'ag:act');

      let replyText = 'DONE';
      global.fetch = async () => ({
        ok: true,
        json: async () => ({ output_text: replyText }),
      });

      await serverExports.refineAgentNotifWithGemini(
        { geminiApiKey: 'test-key', geminiModel: 'gemini-3.8-flash' },
        doneItem.id,
        'Ready',
        'kindle-desk-buddy',
        'All done, nothing else needed.'
      );
      assert.strictEqual(serverExports.getActiveMuseNotifs().some((m) => m.id === doneItem.id), false);

      replyText = 'ACTION: Confirm whether to merge the PR into main.';
      await serverExports.refineAgentNotifWithGemini(
        { geminiApiKey: 'test-key', geminiModel: 'gemini-3.8-flash' },
        actItem.id,
        'Input needed',
        'kindle-desk-buddy',
        'Should I merge the PR?'
      );
      const updated = serverExports.getActiveMuseNotifs().find((m) => m.id === actItem.id);
      assert.ok(updated);
      assert.strictEqual(updated.headline, 'Input needed');
      assert.strictEqual(updated.body, 'Confirm whether to merge the PR into main.');
      assert.strictEqual(updated.message, 'Input needed. Confirm whether to merge the PR into main.');
      serverExports.clearMuseNotif();
    } finally {
      global.fetch = origFetch;
    }
  });

  // 13. Date validation and clamping helpers
  await test('resolveCalendarDate and resolveScreenTimeDate validate and clamp properly', () => {
    const now = new Date(2026, 11, 31, 12, 0, 0);

    // Calendar: default, invalid, ±30d clamp
    assert.strictEqual(serverExports.resolveCalendarDate('', now).dateKey, '2026-12-31');
    assert.strictEqual(serverExports.resolveCalendarDate('bad-date', now).dateKey, '2026-12-31');
    assert.strictEqual(serverExports.resolveCalendarDate('2026-02-31', now).dateKey, '2026-12-31');
    assert.strictEqual(serverExports.resolveCalendarDate('2026-12-31', now).dateLabel, 'Thu, Dec 31');
    assert.strictEqual(serverExports.resolveCalendarDate('2026-10-01', now).dateKey, '2026-12-01');
    assert.strictEqual(serverExports.resolveCalendarDate('2027-05-01', now).dateKey, '2027-01-30');

    // Screen time: future -> today, >92d ago -> 92d ago
    assert.strictEqual(serverExports.resolveScreenTimeDate('2027-02-01', now).isToday, true);
    assert.strictEqual(serverExports.resolveScreenTimeDate('2027-02-01', now).dateKey, '2026-12-31');
    assert.strictEqual(serverExports.resolveScreenTimeDate('2025-01-01', now).dateKey, '2026-09-30');
    assert.strictEqual(serverExports.resolveScreenTimeDate('2026-12-30', now).isToday, false);
  });

  // 14. End-to-end parity: Calendar ?date= caching & full day, ScreenTime ?date= isolation, Brief ?dismiss=, MCP tag
  await test('server.js end-to-end parity for calendar ?date=, screentime ?date=, brief ?dismiss=, and MCP tag', async () => {
    const http = require('http');
    const port = await getFreePort();
    const mockPort = await getFreePort();
    const deadAwPort = await getFreePort();
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kdb-parity-test-'));
    const token = 'test-parity-token-67890';
    let child = null;

    const now = new Date();
    const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    const pad = (n) => (n < 10 ? '0' + n : String(n));
    const yestKey = yest.getFullYear() + '-' + pad(yest.getMonth() + 1) + '-' + pad(yest.getDate());
    const yestCompact = yest.getFullYear() + pad(yest.getMonth() + 1) + pad(yest.getDate());
    const todayKey = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());

    let icsHits = 0;
    const stayfreeCalls = [];

    const mockSrv = http.createServer((req, res) => {
      if (req.url === '/secret-feed-token/calendar.ics') {
        icsHits += 1;
        res.writeHead(200, { 'Content-Type': 'text/calendar; charset=utf-8' });
        res.end([
          'BEGIN:VCALENDAR',
          'VERSION:2.0',
          'BEGIN:VEVENT',
          'SUMMARY:Early Morning Sync',
          'DTSTART:' + yestCompact + 'T023000',
          'DTEND:' + yestCompact + 'T031500',
          'END:VEVENT',
          'BEGIN:VEVENT',
          'SUMMARY:Late Night Review',
          'DTSTART:' + yestCompact + 'T221500',
          'DTEND:' + yestCompact + 'T230000',
          'END:VEVENT',
          'END:VCALENDAR',
        ].join('\r\n'));
        return;
      }
      if (req.url === '/stayfree-mcp' && req.method === 'POST') {
        let body = '';
        req.on('data', (c) => { body += c; });
        req.on('end', () => {
          const rpc = JSON.parse(body);
          const args = (rpc.params && rpc.params.arguments) || {};
          stayfreeCalls.push(args);
          const isYest = args.start_date === yestKey;
          let payload;
          if (args.platform === 'windows') {
            payload = {
              total: { minutes: isYest ? 120 : 45 },
              by_hour_of_day: [{ hour: isYest ? 14 : 9, minutes: isYest ? 50 : 20 }],
              top_apps: [{ app: isYest ? 'YesterdayIDE' : 'TodayIDE', minutes: isYest ? 120 : 45 }],
            };
          } else {
            payload = {
              total: { minutes: args.platform === 'android' ? (isYest ? 30 : 10) : 0 },
              by_hour_of_day: args.platform === 'android' ? [{ hour: 21, minutes: isYest ? 30 : 10 }] : [],
              top_apps: args.platform === 'android' ? [{ app: 'PhoneApp', minutes: isYest ? 30 : 10 }] : [],
            };
          }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            jsonrpc: '2.0',
            id: rpc.id,
            result: { content: [{ type: 'text', text: JSON.stringify(payload) }] },
          }));
        });
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise((resolve) => mockSrv.listen(mockPort, '127.0.0.1', resolve));

    try {
      fs.mkdirSync(path.join(tmpDir, 'lib'), { recursive: true });
      fs.mkdirSync(path.join(tmpDir, 'public'), { recursive: true });
      fs.copyFileSync(path.join(__dirname, '..', 'server.js'), path.join(tmpDir, 'server.js'));
      fs.copyFileSync(path.join(__dirname, '..', 'lib', 'screentime.js'), path.join(tmpDir, 'lib', 'screentime.js'));
      fs.writeFileSync(
        path.join(tmpDir, '.env'),
        [
          'PORT=' + port,
          'MUSE_TOKEN=' + token,
          'GOOGLE_CALENDAR_ICS_URL=http://127.0.0.1:' + mockPort + '/secret-feed-token/calendar.ics',
          'STAYFREE_MCP_URL=http://127.0.0.1:' + mockPort + '/stayfree-mcp',
          'ACTIVITYWATCH_URL=http://127.0.0.1:' + deadAwPort,
        ].join('\n'),
        'utf8'
      );

      child = spawn(process.execPath, ['server.js'], { cwd: tmpDir, stdio: 'ignore' });
      const base = 'http://127.0.0.1:' + port;
      await waitForServer(base + '/api/activity', 5000);

      // Calendar full day + caching + zero URL leak
      const calYest = await (await fetch(base + '/api/calendar?date=' + yestKey)).json();
      assert.strictEqual(calYest.dateKey, yestKey);
      assert.strictEqual(calYest.isToday, false);
      assert.strictEqual(calYest.events.length, 2);
      assert.strictEqual(calYest.events[0].title, 'Early Morning Sync');
      assert.strictEqual(calYest.events[1].title, 'Late Night Review');
      assert.deepStrictEqual(calYest.feedStats, { loaded: 1, failed: 0 });
      assert.strictEqual(JSON.stringify(calYest).includes('secret-feed-token'), false);

      const calToday = await (await fetch(base + '/api/calendar?date=' + todayKey)).json();
      assert.strictEqual(calToday.isToday, true);
      assert.strictEqual(icsHits, 1, 'Calendar feed should be cached independent of dateKey');

      // ScreenTime ?date= yesterday vs today
      const stYest = await (await fetch(base + '/api/screentime?date=' + yestKey)).json();
      assert.strictEqual(stYest.dateKey, yestKey);
      assert.strictEqual(stYest.isToday, false);
      assert.strictEqual(stYest.stayfreeActive, true);
      assert.strictEqual(stYest.hourlyGraph.length, 24);
      assert.strictEqual(stYest.laptop.todayFocusMinutes, 120);
      assert.strictEqual(stYest.laptop.topApps[0].name, 'YesterdayIDE');
      assert.strictEqual(stYest.phone.totalMinutes, 30);
      assert.strictEqual(stYest.phoneScreenTime.totalMinutes, 30);
      assert.strictEqual(stYest.mobile.totalMinutes, 30);
      assert.ok(stayfreeCalls.every((a) => a.start_date === yestKey && a.end_date === yestKey));

      const stToday = await (await fetch(base + '/api/screentime')).json();
      assert.strictEqual(stToday.isToday, true);
      assert.strictEqual(stToday.hourlyGraph.length, 24);
      assert.strictEqual(stToday.laptop.todayFocusMinutes, 45);
      assert.strictEqual(stToday.phone.totalMinutes, 10);

      // MCP push with tag + /api/brief separation + ?dismiss= + MCP clear by tag
      const push1 = await (await fetch(base + '/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({
          jsonrpc: '2.0', id: 1, method: 'tools/call',
          params: { name: 'push_kindle_notif', arguments: { message: 'Message from Sam.', source: 'WhatsApp', tag: 'wa:sam' } },
        }),
      })).json();
      const push1Data = JSON.parse(push1.result.content[0].text);
      assert.strictEqual(push1Data.tag, 'wa:sam');

      await fetch(base + '/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({
          jsonrpc: '2.0', id: 2, method: 'tools/call',
          params: { name: 'push_kindle_notif', arguments: { message: 'Agent waiting.', source: 'ANTIGRAVITY INPUT', tag: 'ag:1' } },
        }),
      });

      const brief1 = await (await fetch(base + '/api/brief')).json();
      assert.ok(brief1.focusBrief && typeof brief1.focusBrief.text === 'string');
      assert.strictEqual(brief1.feed.length, 2);
      assert.strictEqual(brief1.feed[0].tag, 'wa:sam');
      assert.strictEqual(brief1.feed[1].tag, 'ag:1');

      const briefGetDismissResp = await fetch(base + '/api/brief?dismiss=ag%3A1');
      assert.strictEqual(briefGetDismissResp.status, 405);

      const briefPostDismissResp = await fetch(base + '/api/brief', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'dismiss', id: 'ag:1' }),
      });
      assert.strictEqual(briefPostDismissResp.status, 200);
      const briefDismissed = await briefPostDismissResp.json();
      assert.strictEqual(briefDismissed.feed.length, 1);
      assert.strictEqual(briefDismissed.feed[0].tag, 'wa:sam');

      await fetch(base + '/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify({
          jsonrpc: '2.0', id: 3, method: 'tools/call',
          params: { name: 'clear_kindle_notif', arguments: { tag: 'wa:sam' } },
        }),
      });

      const briefEmpty = await (await fetch(base + '/api/brief')).json();
      assert.strictEqual(briefEmpty.feed.length, 0);
      assert.ok(briefEmpty.focusBrief.text.length > 0);
    } finally {
      if (child && child.exitCode === null) {
        await new Promise((resolve) => {
          const timer = setTimeout(resolve, 2000);
          child.once('exit', () => { clearTimeout(timer); resolve(); });
          child.kill();
        });
      }
      await new Promise((resolve) => mockSrv.close(resolve));
      fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
  });

  await test('cleanWindowTitle preserves Unicode and strips Edge Beta/Dev/Canary and zero-width marks', () => {
    const srv = require('../server');
    const cleaned = srv.cleanWindowTitle('msedge', 'Chat - \u062D\u0627\u0633\u0648\u0628 - School - Microsoft\u200B Edge Beta');
    assert.strictEqual(cleaned, 'Chat - \u062D\u0627\u0633\u0648\u0628');
  });

  if (!process.exitCode) {
    console.log('\nAll ' + passed + ' screen-time tests passed.');
  }
}

run();
