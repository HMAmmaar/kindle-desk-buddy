'use strict';

const assert = require('assert');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const hook = require('../scripts/kindle_agent_hook.js');

function writeTempTranscript(lines) {
  const file = path.join(os.tmpdir(), 'kdb-hook-transcript-' + process.pid + '-' + Math.random().toString(36).slice(2) + '.jsonl');
  fs.writeFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n') + '\n', 'utf8');
  return file;
}

function runHookProcess(payload, envOverrides) {
  const scriptPath = path.join(__dirname, '..', 'scripts', 'kindle_agent_hook.js');
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [scriptPath], {
      env: Object.assign({}, process.env, envOverrides || {}),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('Hook process timed out'));
    }, 5000);
    child.stdout.on('data', (d) => { stdout += d.toString('utf8'); });
    child.stderr.on('data', (d) => { stderr += d.toString('utf8'); });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ status: code, stdout, stderr });
    });
    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
}

async function runTests() {
  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed += 1;
    console.log('  PASS: ' + name);
  }

  const nowMs = Date.parse('2026-12-31T15:00:00Z');

  await test('readLastAssistantReplyInfo stops at USER_INPUT boundary (never grabs old replies)', async () => {
    const file = writeTempTranscript([
      { step_index: 10, type: 'PLANNER_RESPONSE', created_at: '2026-12-31T14:59:30Z', content: 'Old assistant question?' },
      { step_index: 11, type: 'USER_INPUT', created_at: '2026-12-31T14:59:45Z', content: 'Sure, go ahead.' },
      { step_index: 12, type: 'PLANNER_RESPONSE', created_at: '2026-12-31T14:59:50Z', tool_calls: [{ name: 'run_command' }] },
    ]);
    try {
      const info = hook.readLastAssistantReplyInfo(file, nowMs);
      assert.strictEqual(info, null);
      assert.strictEqual(hook.readLastAssistantReply(file), '');
    } finally {
      fs.unlinkSync(file);
    }
  });

  await test('readLastAssistantReplyInfo rejects replies older than 2 minutes', async () => {
    const file = writeTempTranscript([
      { step_index: 20, type: 'USER_INPUT', created_at: '2026-12-31T14:50:00Z', content: 'Hey' },
      { step_index: 21, type: 'PLANNER_RESPONSE', created_at: '2026-12-31T14:57:00Z', content: 'Stale reply from 3 min ago.' },
    ]);
    try {
      const info = hook.readLastAssistantReplyInfo(file, nowMs);
      assert.strictEqual(info, null);
    } finally {
      fs.unlinkSync(file);
    }
  });

  await test('readLastAssistantReplyInfo returns fresh reply after USER_INPUT with stepIndex', async () => {
    const file = writeTempTranscript([
      { step_index: 30, type: 'USER_INPUT', created_at: '2026-12-31T14:59:00Z', content: 'Status?' },
      { step_index: 31, type: 'PLANNER_RESPONSE', created_at: '2026-12-31T14:59:20Z', tool_calls: [{ name: 'read_file' }] },
      { step_index: 32, type: 'PLANNER_RESPONSE', created_at: '2026-12-31T14:59:40Z', content: 'All checks passed. Ready to deploy?' },
    ]);
    try {
      const info = hook.readLastAssistantReplyInfo(file, nowMs);
      assert(info);
      assert.strictEqual(info.stepIndex, 32);
      assert.strictEqual(info.content, 'All checks passed. Ready to deploy?');
    } finally {
      fs.unlinkSync(file);
    }
  });

  await test('Stop deduplicates identical step_index and PreInvocation clears even with non-zero invocationNum', async () => {
    const requests = [];
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        requests.push({ method: req.method, url: req.url, body });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
      });
    });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const stateFile = path.join(os.tmpdir(), 'kdb-hook-state-' + process.pid + '-' + Date.now() + '.json');
    const transcriptFile = writeTempTranscript([
      { step_index: 90, type: 'USER_INPUT', created_at: new Date(Date.now() - 10000).toISOString(), content: 'Run it' },
      { step_index: 91, type: 'PLANNER_RESPONSE', created_at: new Date(Date.now() - 2000).toISOString(), content: 'Build finished cleanly. Shall I deploy now?' },
    ]);

    try {
      const envOverrides = {
        PORT: String(port),
        MUSE_TOKEN: 'test-hook-token',
        CLOUD_WORKER_URL: '',
        KINDLE_HOOK_STATE_PATH: stateFile,
      };
      const basePayload = {
        conversationId: 'conv-dedupe-test',
        cwd: 'C:\\repo\\kindle-desk-buddy',
        transcriptPath: transcriptFile,
      };

      // 1. First Stop clears running agent and pushes step 91 (sent in parallel)
      let r = await runHookProcess(Object.assign({ hookEventName: 'Stop', terminationReason: 'DONE', fullyIdle: true }, basePayload), envOverrides);
      assert.strictEqual(r.status, 0);
      assert.strictEqual(requests.length, 2);
      assert(requests.some((q) => q.method === 'DELETE' && q.url === '/api/agents/running?id=conv-dedupe-test'), 'Expected DELETE /api/agents/running on Stop');
      assert(requests.some((q) => q.method === 'POST' && q.url === '/api/muse/notif'), 'Expected POST /api/muse/notif on Stop');

      // 2. Duplicate Stop on same step 91 only sends DELETE running, skips duplicate notif push
      r = await runHookProcess(Object.assign({ hookEventName: 'Stop', terminationReason: 'DONE', fullyIdle: true }, basePayload), envOverrides);
      assert.strictEqual(r.status, 0);
      assert.strictEqual(requests.filter((q) => q.url === '/api/muse/notif').length, 1, 'Expected duplicate step_index to be skipped');

      // 3. PreInvocation with non-zero invocationNum=7 immediately sends DELETE notif + POST running
      r = await runHookProcess(Object.assign({ hookEventName: 'PreInvocation', invocationNum: 7 }, basePayload), envOverrides);
      assert.strictEqual(r.status, 0);
      assert(requests.some((q) => q.method === 'DELETE' && q.url === '/api/muse/notif?tag=agent%3Aconv-dedupe-test'), 'Expected PreInvocation(7) to clear pending notif');
      assert(requests.some((q) => q.method === 'POST' && q.url === '/api/agents/running'), 'Expected PreInvocation(7) to register running agent');

      // 4. Subsequent tool-loop PreInvocation(8) skips redundant DELETE notif
      const delNotifBefore = requests.filter((q) => q.method === 'DELETE' && q.url.startsWith('/api/muse/notif')).length;
      r = await runHookProcess(Object.assign({ hookEventName: 'PreInvocation', invocationNum: 8 }, basePayload), envOverrides);
      assert.strictEqual(r.status, 0);
      assert.strictEqual(requests.filter((q) => q.method === 'DELETE' && q.url.startsWith('/api/muse/notif')).length, delNotifBefore, 'Expected PreInvocation(8) to skip redundant DELETE');

      // 5. PreToolUse(update_focus) posts updated focus text and returns {} (never decision: 'allow')
      r = await runHookProcess(Object.assign({
        hookEventName: 'PreToolUse',
        toolCall: { name: 'update_focus', args: { focus: 'Running unit tests' } },
      }, basePayload), envOverrides);
      assert.strictEqual(r.status, 0);
      assert.deepStrictEqual(JSON.parse(r.stdout || '{}'), {}, 'Expected observe-only {} on PreToolUse');
      const focusReq = requests.find((q) => q.method === 'POST' && q.url === '/api/agents/running' && q.body.includes('Running unit tests'));
      assert(focusReq, 'Expected PreToolUse(update_focus) to send focus text');
    } finally {
      server.close();
      try { fs.unlinkSync(transcriptFile); } catch (e) {}
      try { fs.unlinkSync(stateFile); } catch (e) {}
    }
  });

  await test('describeToolActivity returns human-readable descriptions for common tools', () => {
    assert.strictEqual(hook.describeToolActivity('run_command', { toolSummary: 'Run unit tests' }), 'Run unit tests');
    assert.strictEqual(hook.describeToolActivity('edit_file', { Path: 'C:\\repo\\public\\app.js' }), 'Editing app.js');
    assert.strictEqual(hook.describeToolActivity('read_file', { Path: '/tmp/notes.md' }), 'Reading notes.md');
    assert.strictEqual(hook.describeToolActivity('write_file', { Path: 'C:\\repo\\out.json' }), 'Writing out.json');
    assert.strictEqual(hook.describeToolActivity('update_focus', { focus: 'Checking deployment' }), 'Checking deployment');
    assert.strictEqual(
      hook.describeToolActivity('update_steps', {
        steps: [
          { title: 'Read files', status: 'done' },
          { title: 'Fix agent modal', status: 'in_progress' },
        ],
      }),
      'Fix agent modal'
    );
    assert.strictEqual(hook.describeToolActivity('invoke_subagent', { Role: 'Codebase Researcher' }), 'Subagent: Codebase Researcher');
    assert.strictEqual(hook.describeToolActivity('exit_plan_mode', {}), 'Handing plan to execution model');
  });

  console.log('\nAll ' + passed + ' hook tests passed.');
}

runTests().catch((err) => {
  console.error('HOOK TEST FAILED:', err);
  process.exit(1);
});
