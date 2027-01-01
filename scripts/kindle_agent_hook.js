'use strict';

// Antigravity lifecycle hook -> Kindle Desk Buddy AI Agent Input Alerts.
// Zero dependencies, strictly fail-open, never prints secrets.

const fs = require('fs');
const http = require('http');
const https = require('https');
const os = require('os');
const path = require('path');

const MAX_REPLY_AGE_MS = 120 * 1000;
const HOOK_STATE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const HOOK_STATE_MAX_ENTRIES = 200;
const DEFAULT_HOOK_STATE_PATH = path.join(os.tmpdir(), 'kindle_desk_buddy_hook_state.json');

function readHookState(statePath) {
  const target = statePath || DEFAULT_HOOK_STATE_PATH;
  try {
    const raw = fs.readFileSync(target, 'utf8');
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch (e) {
    return {};
  }
}

function writeHookState(statePath, stateObj, nowMs) {
  const target = statePath || DEFAULT_HOOK_STATE_PATH;
  const now = nowMs || Date.now();
  try {
    const src = stateObj && typeof stateObj === 'object' ? stateObj : {};
    const entries = Object.keys(src)
      .map((k) => [k, src[k]])
      .filter((pair) => {
        const v = pair[1];
        return v && typeof v === 'object' && (!v.updatedAtMs || now - Number(v.updatedAtMs) <= HOOK_STATE_MAX_AGE_MS);
      })
      .sort((a, b) => Number((b[1] && b[1].updatedAtMs) || 0) - Number((a[1] && a[1].updatedAtMs) || 0))
      .slice(0, HOOK_STATE_MAX_ENTRIES);
    const pruned = {};
    for (let i = 0; i < entries.length; i++) {
      pruned[entries[i][0]] = entries[i][1];
    }
    const tmpPath = target + '.tmp.' + process.pid + '.' + Math.floor(Math.random() * 1e6);
    fs.writeFileSync(tmpPath, JSON.stringify(pruned), 'utf8');
    fs.renameSync(tmpPath, target);
  } catch (e) {
    // Fail open silently
  }
}

function shouldClearOnPreInvocation(convState, payload) {
  if (!payload || payload.isSubagent === true) return false;
  if (!convState || convState.cleared !== true) return true;
  if (payload.invocationNum === 0 || payload.invocationNum === undefined) return true;
  return false;
}

function loadEnv() {
  const out = {};
  const envPath = path.join(__dirname, '..', '.env');
  try {
    const raw = fs.readFileSync(envPath, 'utf8');
    const lines = raw.split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      out[key] = val;
    }
  } catch (e) {
    // Missing or unreadable .env — fail open silently
  }
  return out;
}

function getProjectName(payload) {
  const candidate =
    (Array.isArray(payload.workspacePaths) && payload.workspacePaths[0]) ||
    payload.cwd ||
    '';
  if (!candidate) return 'workspace';
  const normalized = String(candidate).replace(/[\\/]+$/, '');
  const base = path.basename(normalized);
  return base || 'workspace';
}

function cleanSnippet(text, maxLen) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (clean.length <= maxLen) return clean;
  return clean.slice(0, maxLen - 1).trim() + '\u2026';
}

function describeToolActivity(toolName, args) {
  const name = String(toolName || '').trim();
  const a = args && typeof args === 'object' ? args : {};
  if (name === 'update_focus' && a.focus) {
    return cleanSnippet(String(a.focus), 90);
  }
  if (name === 'update_steps' && Array.isArray(a.steps)) {
    const active = a.steps.find((s) => s && s.status === 'in_progress' && s.title);
    if (active) return cleanSnippet(String(active.title), 90);
    return '';
  }
  if (name === 'run_command') {
    return cleanSnippet(String(a.toolSummary || 'Running command'), 90);
  }
  if (name === 'edit_file' || name === 'write_file' || name === 'read_file') {
    const verb = name === 'edit_file' ? 'Editing ' : (name === 'write_file' ? 'Writing ' : 'Reading ');
    const base = a.Path ? String(a.Path).replace(/[\\/]+$/, '').split(/[\\/]/).pop() : '';
    return base ? cleanSnippet(verb + base, 90) : cleanSnippet(verb.trim() + ' file', 90);
  }
  if (name === 'invoke_subagent') {
    return cleanSnippet('Subagent: ' + String(a.Role || a.TypeName || 'worker'), 70);
  }
  if (name === 'exit_plan_mode') {
    return 'Handing plan to execution model';
  }
  if (name === 'search_web') {
    return cleanSnippet('Searching: ' + String(a.query || ''), 70);
  }
  return '';
}

function readLastUserPromptSnippet(transcriptPath) {
  if (!transcriptPath) return '';
  let fd = null;
  try {
    fd = fs.openSync(transcriptPath, 'r');
    const stat = fs.fstatSync(fd);
    if (!stat || stat.size <= 0) return '';
    const maxBytes = 256 * 1024;
    const readLen = Math.min(stat.size, maxBytes);
    const offset = Math.max(0, stat.size - readLen);
    const buf = Buffer.alloc(readLen);
    const bytesRead = fs.readSync(fd, buf, 0, readLen, offset);
    if (bytesRead <= 0) return '';
    const text = buf.slice(0, bytesRead).toString('utf8');
    const lines = text.split(/\r?\n/);
    const startIdx = offset > 0 ? 1 : 0;
    for (let i = lines.length - 1; i >= startIdx; i--) {
      const line = lines[i].trim();
      if (!line) continue;
      let obj = null;
      try {
        obj = JSON.parse(line);
      } catch (e) {
        continue;
      }
      if (!obj || typeof obj !== 'object') continue;
      if (obj.type === 'USER_INPUT' && typeof obj.content === 'string' && obj.content.trim().length > 0) {
        const cleaned = stripMarkdown(obj.content).replace(/\s+/g, ' ').trim();
        if (cleaned) return cleanSnippet('Working on: ' + cleaned, 80);
      }
    }
  } catch (e) {
    // Missing or unreadable transcript — fail open silently
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch (e) {}
    }
  }
  return '';
}

function readLastAssistantReplyInfo(transcriptPath, nowMs) {
  if (!transcriptPath) return null;
  let fd = null;
  try {
    fd = fs.openSync(transcriptPath, 'r');
    const stat = fs.fstatSync(fd);
    if (!stat || stat.size <= 0) return null;
    const maxBytes = 256 * 1024;
    const readLen = Math.min(stat.size, maxBytes);
    const offset = Math.max(0, stat.size - readLen);
    const buf = Buffer.alloc(readLen);
    const bytesRead = fs.readSync(fd, buf, 0, readLen, offset);
    if (bytesRead <= 0) return null;
    const text = buf.slice(0, bytesRead).toString('utf8');
    const lines = text.split(/\r?\n/);
    const startIdx = offset > 0 ? 1 : 0;
    const refNow = Number.isFinite(Number(nowMs)) ? Number(nowMs) : Date.now();
    for (let i = lines.length - 1; i >= startIdx; i--) {
      const line = lines[i].trim();
      if (!line) continue;
      let obj = null;
      try {
        obj = JSON.parse(line);
      } catch (e) {
        continue;
      }
      if (!obj || typeof obj !== 'object') continue;
      // Never cross a USER_INPUT boundary to grab an older turn's reply.
      if (obj.type === 'USER_INPUT') {
        return null;
      }
      if (obj.type === 'PLANNER_RESPONSE' && typeof obj.content === 'string' && obj.content.trim().length > 0) {
        const parsedTs = obj.created_at ? Date.parse(obj.created_at) : 0;
        const createdAtMs = Number.isFinite(parsedTs) && parsedTs > 0 ? parsedTs : 0;
        if (createdAtMs > 0 && refNow - createdAtMs > MAX_REPLY_AGE_MS) {
          return null;
        }
        const rawStep = obj.step_index !== undefined ? obj.step_index : obj.stepIndex;
        const stepIndex = rawStep !== undefined && rawStep !== null && Number.isFinite(Number(rawStep))
          ? Number(rawStep)
          : null;
        return {
          content: obj.content,
          stepIndex,
          createdAtMs,
        };
      }
    }
  } catch (e) {
    // Missing, unreadable, or truncated transcript — fail open silently
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch (e) {}
    }
  }
  return null;
}

function readLastAssistantReply(transcriptPath) {
  const info = readLastAssistantReplyInfo(transcriptPath);
  return info ? info.content : '';
}

function stripMarkdown(md) {
  let s = String(md || '');
  s = s.replace(/```[\s\S]*?```/g, ' ');
  s = s.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
  s = s.replace(/`([^`]*)`/g, '$1');
  s = s.replace(/`/g, '');
  s = s.replace(/\*\*([^*]+)\*\*/g, '$1');
  s = s.replace(/__([^_]+)__/g, '$1');
  s = s.replace(/(\*\*|__|\*)/g, '');
  s = s.replace(/<[^>]+>/g, '');
  const lines = s.split(/\r?\n/).map((line) => {
    let l = line.trim();
    l = l.replace(/^#+\s*/, '');
    l = l.replace(/^(?:[-*+]|\d+[.)])\s+/, '');
    return l.replace(/\s+/g, ' ').trim();
  });
  return lines.join('\n').trim();
}

function extractActionSummary(rawReply) {
  if (!rawReply) return '';
  const rawLines = String(rawReply).split(/\r?\n/);

  // Priority 1: Explicit Next Steps / Action heading
  let headingIdx = -1;
  for (let i = 0; i < rawLines.length; i++) {
    if (/^#{1,4}\s*(next steps?|action needed|what to do|your turn|to test)\b/i.test(rawLines[i].trim())) {
      headingIdx = i;
    }
  }
  if (headingIdx !== -1) {
    const collected = [];
    for (let i = headingIdx + 1; i < rawLines.length; i++) {
      if (/^#{1,6}\s+/.test(rawLines[i].trim())) break;
      collected.push(rawLines[i]);
    }
    const stripped = stripMarkdown(collected.join('\n'));
    const parts = stripped.split(/\n+/).map((p) => p.trim()).filter(Boolean);
    if (parts.length > 0) {
      const joined = parts
        .map((p) => (/[.!?:;]$/.test(p) ? p : p + '.'))
        .join(' ')
        .replace(/\.\s*\./g, '.')
        .replace(/\s+/g, ' ')
        .trim();
      if (joined) return cleanSnippet(joined, 210);
    }
  }

  const singleLine = stripMarkdown(rawReply).replace(/\s+/g, ' ').trim();
  if (!singleLine) return '';

  // Split only on real sentence endings (. ! ?) followed by whitespace or end-of-string
  // so URLs/query strings like "(?v=10)" or filenames like "app.js" never chop the summary.
  const sentences = singleLine.split(/(?<=[.!?])(?:\s+|$)/).map((s) => s.trim()).filter(Boolean);

  // Priority 2: Direct question ending with '?'
  let lastQuestion = '';
  for (let i = 0; i < sentences.length; i++) {
    const s = sentences[i];
    if (s.endsWith('?') && s.length >= 12 && !/^\(\?/.test(s)) {
      lastQuestion = s;
    }
  }
  if (lastQuestion) return cleanSnippet(lastQuestion, 210);

  // Priority 3: First 1-2 meaningful sentences (up to 210 chars)
  let acc = '';
  for (let i = 0; i < sentences.length; i++) {
    const s = sentences[i];
    if (s.length < 10) continue;
    if (!acc) {
      acc = s;
    } else if (acc.length + 1 + s.length <= 210) {
      acc += ' ' + s;
    } else {
      break;
    }
    if (acc.length >= 110) break;
  }
  return cleanSnippet(acc || singleLine, 210);
}

function sendSingleRequest(transport, options, token, method, bodyObj, timeoutMs) {
  return new Promise((resolve) => {
    if (!token) return resolve();
    const data = bodyObj ? JSON.stringify(bodyObj) : null;
    const headers = {
      Authorization: 'Bearer ' + token,
      'User-Agent': 'Mozilla/5.0 (compatible; DeskBuddyHook/1.0)',
    };
    if (data) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(data, 'utf8');
    }

    let settled = false;
    function done() {
      if (settled) return;
      settled = true;
      resolve();
    }

    const req = transport.request(
      Object.assign({}, options, {
        method,
        headers,
        timeout: timeoutMs,
      }),
      (res) => {
        res.resume();
        res.on('end', done);
      }
    );

    req.on('timeout', () => {
      req.destroy();
      done();
    });
    req.on('error', done);

    if (data) req.write(data);
    req.end();
  });
}

function sendKindleRequest(port, token, method, reqPath, bodyObj, cloudUrl) {
  if (!token) return Promise.resolve();
  const tasks = [
    sendSingleRequest(
      http,
      { hostname: '127.0.0.1', port, path: reqPath },
      token,
      method,
      bodyObj,
      1200
    ),
  ];
  if (cloudUrl && /^https:\/\//i.test(cloudUrl)) {
    try {
      const u = new URL(cloudUrl + reqPath);
      tasks.push(
        sendSingleRequest(
          https,
          {
            hostname: u.hostname,
            port: u.port ? Number(u.port) : 443,
            path: u.pathname + u.search,
          },
          token,
          method,
          bodyObj,
          1500
        )
      );
    } catch (e) {
      // Invalid CLOUD_WORKER_URL — skip mirror silently
    }
  }
  return Promise.all(tasks);
}

function readStdin() {
  return new Promise((resolve) => {
    let raw = '';
    let finished = false;
    const timer = setTimeout(() => {
      if (!finished) {
        finished = true;
        resolve(raw);
      }
    }, 500);

    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      raw += chunk;
    });
    process.stdin.on('end', () => {
      if (!finished) {
        finished = true;
        clearTimeout(timer);
        resolve(raw);
      }
    });
    process.stdin.on('error', () => {
      if (!finished) {
        finished = true;
        clearTimeout(timer);
        resolve(raw);
      }
    });
  });
}

function emitAndExit(obj) {
  process.stdout.write(JSON.stringify(obj));
  process.exit(0);
}

async function main() {
  const raw = await readStdin();
  let payload = null;
  try {
    payload = raw ? JSON.parse(raw) : null;
  } catch (e) {
    emitAndExit({});
  }
  if (!payload || typeof payload !== 'object') {
    emitAndExit({});
  }

  const eventName = String(payload.hookEventName || '');
  // Strictly observe-only on PreToolUse (never auto-approve tool calls).
  let responseObj = {};
  if (eventName === 'Stop') {
    responseObj = { decision: 'stop' };
  }

  const env = loadEnv();
  const museToken = String(process.env.MUSE_TOKEN !== undefined ? process.env.MUSE_TOKEN : (env.MUSE_TOKEN || '')).trim();
  const laptopSyncToken = String(process.env.LAPTOP_SYNC_TOKEN !== undefined ? process.env.LAPTOP_SYNC_TOKEN : (env.LAPTOP_SYNC_TOKEN || '')).trim();
  const agentToken = laptopSyncToken || museToken;
  const notifToken = museToken || laptopSyncToken;
  const rawPort = Number(process.env.PORT || env.PORT || 3000);
  const port = Number.isFinite(rawPort) && rawPort > 0 ? rawPort : 3000;
  const cloudUrl = String(process.env.CLOUD_WORKER_URL !== undefined ? process.env.CLOUD_WORKER_URL : (env.CLOUD_WORKER_URL || '')).trim().replace(/\/+$/, '');

  if (!agentToken && !notifToken) {
    emitAndExit(responseObj);
  }

  const proj = getProjectName(payload);
  const convId = String(payload.conversationId || 'default').slice(0, 48);
  const tag = 'agent:' + convId;
  const statePath = String(process.env.KINDLE_HOOK_STATE_PATH || env.KINDLE_HOOK_STATE_PATH || DEFAULT_HOOK_STATE_PATH);
  const state = readHookState(statePath);
  const convState = state[convId] && typeof state[convId] === 'object' ? state[convId] : null;

  if (eventName === 'PreToolUse') {
    const toolCall = payload.toolCall && typeof payload.toolCall === 'object' ? payload.toolCall : {};
    const toolName = String(toolCall.name || '');
    const args = toolCall.args && typeof toolCall.args === 'object' ? toolCall.args : {};

    if (toolName === 'ask_question') {
      const qs = Array.isArray(args.questions)
        ? args.questions
            .map((q) => (q && q.question ? String(q.question).replace(/\s+/g, ' ').trim() : ''))
            .filter(Boolean)
        : [];
      let msg;
      if (qs.length > 1) {
        msg = 'Input needed in ' + proj + ' (' + qs.length + ' questions). ' + cleanSnippet(qs[0], 125);
      } else if (qs.length === 1) {
        msg = 'Input needed in ' + proj + '. ' + cleanSnippet(qs[0], 140);
      } else {
        msg = 'Input needed in ' + proj + '. Check Antigravity to respond.';
      }
      await sendKindleRequest(port, notifToken, 'POST', '/api/muse/notif', {
        message: msg,
        source: 'Antigravity \u00B7 Input',
        priority: 'high',
        ttlMinutes: 45,
        tag,
      }, cloudUrl);
      state[convId] = { cleared: false, lastPushedKey: 'tool:' + Date.now(), updatedAtMs: Date.now() };
      writeHookState(statePath, state);
    } else if (
      (toolName === 'write_file' || toolName === 'edit_file') &&
      args.ArtifactMetadata &&
      args.ArtifactMetadata.RequestFeedback === true
    ) {
      const summary = cleanSnippet(
        stripMarkdown(args.ArtifactMetadata.Summary || '').replace(/\s+/g, ' '),
        135
      );
      const msg = summary
        ? 'Review plan in ' + proj + '. ' + summary
        : 'Review plan in ' + proj + '. Check Antigravity to approve or comment.';
      await sendKindleRequest(port, notifToken, 'POST', '/api/muse/notif', {
        message: msg,
        source: 'Antigravity \u00B7 Input',
        priority: 'high',
        ttlMinutes: 45,
        tag,
      }, cloudUrl);
      state[convId] = Object.assign({}, convState || {}, { cleared: false, lastPushedKey: 'tool:' + Date.now(), updatedAtMs: Date.now() });
      writeHookState(statePath, state);
    } else {
      const focusText = describeToolActivity(toolName, args);
      const nowMs = Date.now();
      const prevFocus = (convState && convState.lastFocus) ? String(convState.lastFocus) : '';
      const lastPingMs = Number((convState && convState.runningAtMs) || 0);
      if (focusText && (focusText !== prevFocus || (nowMs - lastPingMs >= 15000))) {
        await sendKindleRequest(port, agentToken, 'POST', '/api/agents/running', {
          id: convId,
          project: proj,
          source: 'Antigravity',
          focus: focusText,
          isSubagent: Boolean(payload.isSubagent),
        }, cloudUrl);
        state[convId] = Object.assign({}, convState || {}, { lastFocus: focusText, runningAtMs: nowMs, updatedAtMs: nowMs });
        writeHookState(statePath, state);
      }
    }
  } else if (eventName === 'Stop') {
    const deleteAgentPromise = sendKindleRequest(
      port,
      agentToken,
      'DELETE',
      '/api/agents/running?id=' + encodeURIComponent(convId),
      null,
      cloudUrl
    );
    const nextStopState = Object.assign({}, convState || {}, { lastFocus: '', runningAtMs: 0, updatedAtMs: Date.now() });
    state[convId] = nextStopState;
    writeHookState(statePath, state);

    const reason = String(payload.terminationReason || '');
    const fullyIdle = payload.fullyIdle !== false;
    if (reason !== 'USER_CANCELED' && fullyIdle) {
      if (payload.isSubagent === true) {
        await deleteAgentPromise;
        emitAndExit(responseObj);
      }
      if (reason === 'ERROR' || reason === 'MAX_INVOCATIONS') {
        await Promise.all([
          deleteAgentPromise,
          sendKindleRequest(port, notifToken, 'POST', '/api/muse/notif', {
            message: 'Agent paused in ' + proj + ' (' + reason + '). Check Antigravity to continue.',
            source: 'Antigravity \u00B7 Alert',
            priority: 'high',
            ttlMinutes: 45,
            tag,
          }, cloudUrl),
        ]);
        state[convId] = { cleared: false, lastPushedKey: 'tool:' + Date.now(), updatedAtMs: Date.now() };
        writeHookState(statePath, state);
      } else {
        const payloadReply = String(payload.lastAssistantMessage || payload.assistantMessage || payload.response || '').trim();
        const replyInfo = payloadReply
          ? { content: payloadReply, stepIndex: null, createdAtMs: Date.now() }
          : readLastAssistantReplyInfo(payload.transcriptPath);
        const lastReply = replyInfo && replyInfo.content ? replyInfo.content : '';
        // Skip silent background workers / swarm monitor chatter / stale replies
        if (!lastReply || !lastReply.trim()) {
          await deleteAgentPromise;
          emitAndExit(responseObj);
        }
        if (/^(@[a-z0-9_-]+|\[(?:stall|done)\])/i.test(lastReply.trim())) {
          await deleteAgentPromise;
          emitAndExit(responseObj);
        }
        const dedupKey = replyInfo.stepIndex !== null
          ? 'step:' + replyInfo.stepIndex
          : 'msg:' + cleanSnippet(lastReply, 120);
        if (convState && convState.lastPushedKey === dedupKey) {
          await deleteAgentPromise;
          emitAndExit(responseObj);
        }
        let localSummary = extractActionSummary(lastReply);
        if (!localSummary) {
          await deleteAgentPromise;
          emitAndExit(responseObj);
        }
        const headline = 'Ready for input in ' + proj;
        const msg = headline + '. ' + localSummary;
        const summarizeContext = lastReply
          ? cleanSnippet(stripMarkdown(lastReply).replace(/\s+/g, ' '), 1400)
          : '';
        const body = {
          message: msg,
          source: 'Antigravity \u00B7 Ready',
          priority: 'high',
          ttlMinutes: 45,
          tag,
          summarizeHeadline: headline,
          summarizeProject: proj,
        };
        if (summarizeContext) body.summarizeContext = summarizeContext;
        await Promise.all([
          deleteAgentPromise,
          sendKindleRequest(port, notifToken, 'POST', '/api/muse/notif', body, cloudUrl),
        ]);
        state[convId] = { cleared: false, lastPushedKey: dedupKey, updatedAtMs: Date.now() };
        writeHookState(statePath, state);
      }
    } else {
      await deleteAgentPromise;
    }
  } else if (eventName === 'PreInvocation') {
    const nowMs = Date.now();
    const shouldPingRunning = !convState || !convState.runningAtMs || (nowMs - Number(convState.runningAtMs) >= 15000);
    const tasks = [];
    let didClear = false;
    if (shouldClearOnPreInvocation(convState, payload)) {
      didClear = true;
      tasks.push(
        sendKindleRequest(
          port,
          notifToken,
          'DELETE',
          '/api/muse/notif?tag=' + encodeURIComponent(tag),
          null,
          cloudUrl
        )
      );
    }
    if (shouldPingRunning) {
      const focusFallback = (convState && convState.lastFocus)
        || readLastUserPromptSnippet(payload.transcriptPath)
        || ('Working in ' + proj);
      tasks.push(
        sendKindleRequest(
          port,
          agentToken,
          'POST',
          '/api/agents/running',
          {
            id: convId,
            project: proj,
            source: 'Antigravity',
            focus: focusFallback,
            isSubagent: Boolean(payload.isSubagent),
          },
          cloudUrl
        )
      );
    }
    if (tasks.length > 0) {
      await Promise.all(tasks);
      state[convId] = Object.assign({}, convState || {}, {
        cleared: didClear ? true : Boolean(convState && convState.cleared),
        runningAtMs: shouldPingRunning ? nowMs : Number((convState && convState.runningAtMs) || 0),
        updatedAtMs: nowMs,
      });
      writeHookState(statePath, state);
    }
  }

  emitAndExit(responseObj);
}

if (require.main === module) {
  main().catch(() => {
    emitAndExit({});
  });
} else {
  module.exports = {
    cleanSnippet,
    stripMarkdown,
    readLastAssistantReply,
    readLastAssistantReplyInfo,
    extractActionSummary,
    readHookState,
    writeHookState,
    shouldClearOnPreInvocation,
    describeToolActivity,
  };
}
