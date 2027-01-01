'use strict';

/**
 * Automated guardrails for Kindle Desk Buddy (PW3 compatibility, monochrome CSS,
 * privacy/aniconic rules, WebLaunch iframe safety, and secret/repo hygiene).
 * Zero external dependencies.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const failures = [];

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function recordPass(name) {
  console.log('PASS: ' + name);
}

function recordFail(name, detail) {
  console.error('FAIL: ' + name + ' — ' + detail);
  failures.push(name + ': ' + detail);
}

/**
 * Strip JS comments and string literal bodies while tracking raw regex literals
 * so ES5 checks never false-positive on comments or strings.
 */
function scanJsForEs5(src) {
  const len = src.length;
  let code = '';
  const regexLiterals = [];
  let i = 0;
  let prevSig = '';
  let prevWord = '';

  function canStartRegex() {
    if (!prevSig) return true;
    if ('(,=:[!&|?{};~^+-*/%<>'.indexOf(prevSig) !== -1) return true;
    if (prevWord === 'return' || prevWord === 'throw' || prevWord === 'case' || prevWord === 'typeof' || prevWord === 'void' || prevWord === 'delete' || prevWord === 'in' || prevWord === 'instanceof') {
      return true;
    }
    return false;
  }

  while (i < len) {
    const ch = src[i];
    const next = src[i + 1];

    // Single-line comment
    if (ch === '/' && next === '/') {
      while (i < len && src[i] !== '\n') i += 1;
      code += '\n';
      continue;
    }
    // Multi-line comment
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < len && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n') code += '\n';
        i += 1;
      }
      i += 2;
      continue;
    }
    // String literal
    if (ch === "'" || ch === '"') {
      const q = ch;
      i += 1;
      while (i < len) {
        if (src[i] === '\\') {
          i += 2;
          continue;
        }
        if (src[i] === q) {
          i += 1;
          break;
        }
        i += 1;
      }
      code += '""';
      prevSig = '"';
      prevWord = '';
      continue;
    }
    // Template literal backtick (forbidden in ES5)
    if (ch === '`') {
      return { code: src, regexLiterals, hasBacktick: true };
    }
    // Regex literal
    if (ch === '/' && canStartRegex()) {
      let body = '';
      let inClass = false;
      i += 1;
      while (i < len) {
        const rc = src[i];
        if (rc === '\\') {
          body += rc + (src[i + 1] || '');
          i += 2;
          continue;
        }
        if (rc === '[') {
          inClass = true;
          body += rc;
          i += 1;
          continue;
        }
        if (rc === ']') {
          inClass = false;
          body += rc;
          i += 1;
          continue;
        }
        if (rc === '/' && !inClass) {
          i += 1;
          break;
        }
        body += rc;
        i += 1;
      }
      let flags = '';
      while (i < len && /[a-z]/i.test(src[i])) {
        flags += src[i];
        i += 1;
      }
      regexLiterals.push({ body, flags });
      code += '/re/' + flags;
      prevSig = '/';
      prevWord = '';
      continue;
    }

    if (/[A-Za-z0-9_$]/.test(ch)) {
      let word = '';
      while (i < len && /[A-Za-z0-9_$]/.test(src[i])) {
        word += src[i];
        i += 1;
      }
      code += word;
      prevSig = word[word.length - 1];
      prevWord = word;
      continue;
    }

    if (!/\s/.test(ch)) {
      prevSig = ch;
      prevWord = '';
    }
    code += ch;
    i += 1;
  }

  return { code, regexLiterals, hasBacktick: false };
}

function checkEs5Source(label, src) {
  try {
    // eslint-disable-next-line no-new-func
    new Function(src);
  } catch (err) {
    recordFail(label, 'Syntax error: ' + err.message);
    return;
  }
  const scanned = scanJsForEs5(src);
  const issues = [];
  if (scanned.hasBacktick) issues.push('template literal backtick');
  if (/\bconst\b/.test(scanned.code)) issues.push('const keyword');
  if (/\blet\b/.test(scanned.code)) issues.push('let keyword');
  if (/=>/.test(scanned.code)) issues.push('arrow function (=>)');
  if (/\bfetch\s*\(/.test(scanned.code)) issues.push('fetch() call');
  for (let i = 0; i < scanned.regexLiterals.length; i++) {
    const r = scanned.regexLiterals[i];
    if (r.flags.indexOf('u') !== -1) issues.push('regex /u flag: /' + r.body + '/' + r.flags);
    if (/\\p\{/.test(r.body)) issues.push('regex \\p{...} escape: /' + r.body + '/');
  }
  if (issues.length > 0) {
    recordFail(label, issues.join(', '));
  } else {
    recordPass(label);
  }
}

async function run() {
  // 1. Strict PW3 ES5 checks (public/app.js + UNLOCK_PAGE_HTML script)
  checkEs5Source('PW3 ES5: public/app.js', readText('public/app.js'));

  const workerMod = await import('file://' + path.join(ROOT, 'cloud/worker.js').replace(/\\/g, '/'));
  const unlockHtml = String(workerMod.UNLOCK_PAGE_HTML || '');
  const unlockScriptMatch = unlockHtml.match(/<script[^>]*>([\s\S]*?)<\/script>/i);
  if (!unlockScriptMatch) {
    recordFail('PW3 ES5: UNLOCK_PAGE_HTML <script>', 'Could not locate inline <script>');
  } else {
    checkEs5Source('PW3 ES5: UNLOCK_PAGE_HTML <script>', unlockScriptMatch[1]);
  }

  // Also verify SETTINGS_PAGE_HTML inline script parses cleanly
  const settingsHtml = String(workerMod.SETTINGS_PAGE_HTML || '');
  const settingsScriptMatch = settingsHtml.match(/<script[^>]*>([\s\S]*?)<\/script>/i);
  if (!settingsScriptMatch) {
    recordFail('SETTINGS_PAGE_HTML <script> syntax', 'Could not locate inline <script>');
  } else {
    try {
      // eslint-disable-next-line no-new-func
      new Function(settingsScriptMatch[1]);
      recordPass('SETTINGS_PAGE_HTML <script> syntax');
    } catch (err) {
      recordFail('SETTINGS_PAGE_HTML <script> syntax', err.message);
    }
  }

  // 2. PW3 monochrome & legacy CSS check (public/style.css)
  const rawCss = readText('public/style.css');
  const css = rawCss.replace(/\/\*[\s\S]*?\*\//g, '');
  const cssIssues = [];
  const forbiddenCss = [
    ['display: grid', /display\s*:\s*grid\b/i],
    ['CSS var(--...)', /var\s*\(--/i],
    ['calc()', /\bcalc\s*\(/i],
    ['rgb()/rgba()', /\brgba?\s*\(/i],
    ['hsl()/hsla()', /\bhsla?\s*\(/i],
    ['linear-gradient', /linear-gradient/i],
    ['radial-gradient', /radial-gradient/i],
    ['box-shadow', /\bbox-shadow\s*:/i],
    ['transition:', /\btransition\s*:/i],
    ['animation:', /\banimation\s*:/i],
    ['@keyframes', /@keyframes\b/i],
  ];
  for (let i = 0; i < forbiddenCss.length; i++) {
    if (forbiddenCss[i][1].test(css)) cssIssues.push(forbiddenCss[i][0]);
  }
  const allowedHex = new Set(['#000', '#000000', '#FFF', '#FFFFFF', '#E0E0E0']);
  const hexMatches = css.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
  const badHex = Array.from(new Set(hexMatches.map((h) => h.toUpperCase()).filter((h) => !allowedHex.has(h))));
  if (badHex.length > 0) cssIssues.push('non-monochrome hex colors: ' + badHex.join(', '));
  if (cssIssues.length > 0) {
    recordFail('PW3 Monochrome CSS: public/style.css', cssIssues.join('; '));
  } else {
    recordPass('PW3 Monochrome CSS: public/style.css');
  }

  // 3. Privacy, wording & aniconic UI check
  const uiFiles = ['public/index.html', 'public/app.js', 'public/style.css'];
  const uiIssues = [];
  for (let i = 0; i < uiFiles.length; i++) {
    const f = uiFiles[i];
    const txt = readText(f);
    const lines = txt.split(/\r?\n/);
    for (let li = 0; li < lines.length; li++) {
      const ln = lines[li];
      if (!/\bswic\b|south\s+woodford/i.test(ln)) continue;
      // Allow explicit client-side defensive scrubber lines that strip upstream names.
      if (f === 'public/app.js' && (/\.replace\s*\([^)]*,\s*''\s*\)/.test(ln) || /\.indexOf\s*\(/.test(ln))) {
        continue;
      }
      uiIssues.push(f + ':' + (li + 1) + ' contains upstream mosque name');
    }
    if (/[\uD83C-\uD83E][\uDC00-\uDFFF]/.test(txt)) {
      uiIssues.push(f + ' contains astral emoji character');
    }
  }
  if (/\bswic\b|south\s+woodford/i.test(settingsHtml) || /[\uD83C-\uD83E][\uDC00-\uDFFF]/.test(settingsHtml)) {
    uiIssues.push('SETTINGS_PAGE_HTML contains upstream mosque name or astral emoji');
  }
  if (uiIssues.length > 0) {
    recordFail('Privacy & Aniconic UI', uiIssues.join('; '));
  } else {
    recordPass('Privacy & Aniconic UI');
  }

  // 4. WebLaunch iframe safety (must NOT set X-Frame-Options or frame-ancestors in applySecurityHeaders)
  const workerSrc = readText('cloud/worker.js');
  const secFnMatch = workerSrc.match(/function\s+applySecurityHeaders\s*\([^)]*\)\s*\{([\s\S]*?)\n\}/);
  if (!secFnMatch) {
    recordFail('WebLaunch iframe safety', 'Could not locate applySecurityHeaders');
  } else {
    const secBody = secFnMatch[1].replace(/\/\/.*$/gm, '');
    if (/x-frame-options|frame-ancestors/i.test(secBody)) {
      recordFail('WebLaunch iframe safety', 'applySecurityHeaders must not set X-Frame-Options or frame-ancestors');
    } else {
      recordPass('WebLaunch iframe safety');
    }
  }

  // 5. Secret & repo hygiene (.gitignore + source scan)
  const hygieneIssues = [];
  const gitignore = readText('.gitignore');
  if (!/^\.env\s*$/m.test(gitignore)) hygieneIssues.push('.gitignore missing .env');
  if (!/^cloud\/wrangler\.toml\s*$/m.test(gitignore)) hygieneIssues.push('.gitignore missing cloud/wrangler.toml');

  const scanFiles = [
    'cloud/worker.js',
    'server.js',
    'public/index.html',
    'public/app.js',
    'public/style.css',
    'lib/screentime.js',
    'scripts/check_guardrails.js',
    'scripts/kindle_agent_hook.js',
    'scripts/install_global_hook.js',
  ];
  for (let i = 0; i < scanFiles.length; i++) {
    const f = scanFiles[i];
    if (!fs.existsSync(path.join(ROOT, f))) continue;
    const txt = readText(f);
    if (/\/private-[a-f0-9]{16,}/i.test(txt)) {
      hygieneIssues.push(f + ' contains private Google Calendar URL token');
    }
    if (/AIzaSy[A-Za-z0-9_-]{20,}/.test(txt)) {
      hygieneIssues.push(f + ' contains Google API key');
    }
  }
  if (hygieneIssues.length > 0) {
    recordFail('Secret & repo hygiene', hygieneIssues.join('; '));
  } else {
    recordPass('Secret & repo hygiene');
  }

  // 6. HTML unique IDs (public/index.html)
  const indexHtml = readText('public/index.html');
  const seenIds = {};
  const dupIds = [];
  const idRe = /\bid\s*=\s*"([^"]+)"/g;
  let idMatch;
  while ((idMatch = idRe.exec(indexHtml)) !== null) {
    const idVal = idMatch[1];
    seenIds[idVal] = (seenIds[idVal] || 0) + 1;
    if (seenIds[idVal] === 2) dupIds.push(idVal);
  }
  if (dupIds.length > 0) {
    recordFail('HTML unique IDs: public/index.html', 'Duplicate IDs: ' + dupIds.join(', '));
  } else {
    recordPass('HTML unique IDs: public/index.html');
  }

  // 7. PW3 WebKit CSS safety (no overflow: hidden on table-cell without text-overflow: ellipsis)
  const cssForPw3 = readText('public/style.css');
  const pw3CssIssues = [];
  const ruleRe = /([^{}]+)\{([^}]*)\}/g;
  let ruleMatch;
  while ((ruleMatch = ruleRe.exec(cssForPw3)) !== null) {
    const sel = ruleMatch[1].replace(/\/\*[\s\S]*?\*\//g, '').trim();
    const body = ruleMatch[2];
    if (sel === '.ev-left') continue;
    if (/display\s*:\s*table-cell/i.test(body) && /overflow\s*:\s*hidden/i.test(body) && !/text-overflow\s*:\s*ellipsis/i.test(body)) {
      pw3CssIssues.push(sel + ': overflow:hidden on display:table-cell without text-overflow:ellipsis');
    }
  }
  if (pw3CssIssues.length > 0) {
    recordFail('PW3 WebKit CSS safety: public/style.css', pw3CssIssues.join('; '));
  } else {
    recordPass('PW3 WebKit CSS safety: public/style.css');
  }

  if (failures.length > 0) {
    console.error('\nGuardrails FAILED (' + failures.length + '):');
    for (let i = 0; i < failures.length; i++) console.error('  - ' + failures[i]);
    process.exit(1);
  }
  console.log('\nAll 7 guardrail checks passed.');
}

run().catch((err) => {
  console.error('Guardrails crashed:', err);
  process.exit(1);
});
