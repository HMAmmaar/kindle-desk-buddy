'use strict';

// Optional helper for the USER to install Kindle AI Agent Input Alerts globally
// across all Antigravity workspaces (merges safely into ~/.gemini/config/hooks.json).
// Run in your terminal: node scripts/install_global_hook.js

const fs = require('fs');
const os = require('os');
const path = require('path');

const hookScript = path.resolve(__dirname, 'kindle_agent_hook.js');
const configDir = path.join(os.homedir(), '.gemini', 'config');
const hooksPath = path.join(configDir, 'hooks.json');

let existing = {};
if (fs.existsSync(hooksPath)) {
  const raw = fs.readFileSync(hooksPath, 'utf8').trim();
  if (raw) {
    existing = JSON.parse(raw);
    if (!existing || typeof existing !== 'object' || Array.isArray(existing)) {
      throw new Error('Existing hooks.json is not a JSON object; aborting.');
    }
  }
}

const cmd = 'node "' + hookScript.replace(/"/g, '\\"') + '"';

existing['kindle-agent-alerts'] = {
  enabled: true,
  PreToolUse: [
    {
      matcher: 'ask_question|write_file|edit_file|read_file|run_command|update_focus|update_steps|invoke_subagent|exit_plan_mode|search_web',
      hooks: [
        {
          type: 'command',
          command: cmd,
          timeout: 5,
        },
      ],
    },
  ],
  Stop: [
    {
      type: 'command',
      command: cmd,
      timeout: 5,
    },
  ],
  PreInvocation: [
    {
      type: 'command',
      command: cmd,
      timeout: 5,
    },
  ],
};

fs.mkdirSync(configDir, { recursive: true });
fs.writeFileSync(hooksPath, JSON.stringify(existing, null, 2) + '\n', 'utf8');
console.log('Installed global kindle-agent-alerts hook into: ' + hooksPath);
console.log('Script target: ' + hookScript);
