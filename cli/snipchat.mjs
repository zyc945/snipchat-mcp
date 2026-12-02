#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { argv, env, exit, stdin, stdout, stderr } from 'node:process';

const DEFAULT_BASE_URL = (env.SNIPCHAT_BASE_URL || 'https://snip.chat').replace(/\/+$/, '');

function printHelp() {
  stdout.write(`Snip.Chat CLI — AI Agent & automation interface

Usage:
  snipchat draft [options]      Mode 1 (default, free): create an editable draft link
  snipchat render [options]     Mode 2 (requires SNIPCHAT_API_KEY): render PNG directly
  snipchat platforms            List all 19 supported platforms

Options:
  --platform <id>       Target platform (whatsapp, wechat, imessage, slack, etc.)
  --script <text>       Multi-line dialogue ("Alex: Hi\\nMe: Hey!")
  --input <file>        Read AgentChatInput JSON from file (or "-" for stdin)
  --contact <name>      Contact display name
  --user <name>         Current user display name
  --lang <code>         Language for editUrl (en, zh, ja, etc.)
  --dark                Enable dark mode
  --group               Enable group chat mode (where supported)
  --inline              Mode 1 offline: build stateless #agent= URL without API call
  --scale <1|2|3>       Mode 2 PNG pixel scale (default 2)
  --frame               Mode 2 include outer phone bezel frame
  -o, --out <file>      Mode 2 output PNG file path (default: snipchat.png)
  --json                Print raw JSON response
  --base-url <url>      Override API origin (default: ${DEFAULT_BASE_URL})
  --api-key <key>       API key (or set SNIPCHAT_API_KEY)
  -h, --help            Show this help
`);
}

function parseArgs(rawArgs) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < rawArgs.length; i += 1) {
    const arg = rawArgs[i];
    if (arg === '-h' || arg === '--help') {
      flags.help = true;
    } else if (arg === '--dark' || arg === '--group' || arg === '--inline' || arg === '--frame' || arg === '--json') {
      flags[arg.slice(2)] = true;
    } else if (arg === '-o' || arg === '--out') {
      flags.out = rawArgs[++i];
    } else if (arg.startsWith('--')) {
      flags[arg.slice(2)] = rawArgs[++i];
    } else {
      positionals.push(arg);
    }
  }
  return { command: positionals[0] || 'help', flags };
}

async function readStdinText() {
  const chunks = [];
  for await (const chunk of stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

const PLATFORM_ALIASES = {
  wa: 'whatsapp', 'whats-app': 'whatsapp', tg: 'telegram',
  wx: 'wechat', weixin: 'wechat', '微信': 'wechat',
  ig: 'instagram', 'instagram-dm': 'instagram', imsg: 'imessage', sms: 'imessage',
  fb: 'messenger', 'fb-messenger': 'messenger', 'facebook-messenger': 'messenger',
  twitter: 'x', 'twitter-dm': 'x', 'x-dm': 'x',
  gpt: 'chatgpt', openai: 'chatgpt', 'ms-teams': 'teams', 'microsoft-teams': 'teams', 'tiktok-dm': 'tiktok',
};

function normalizeCliPlatform(raw) {
  const key = String(raw || '').trim().toLowerCase();
  return PLATFORM_ALIASES[key] || key;
}

function toBase64Url(str) {
  return Buffer.from(str, 'utf8')
    .toString('base64')
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}

async function loadPayload(flags) {
  let payload = {};
  if (flags.input) {
    const raw = flags.input === '-' ? await readStdinText() : readFileSync(flags.input, 'utf8');
    payload = JSON.parse(raw);
  } else if (!stdin.isTTY && !flags.script && !flags.platform) {
    const raw = (await readStdinText()).trim();
    if (raw) payload = JSON.parse(raw);
  }

  if (flags.platform) payload.platform = flags.platform;
  if (flags.script) payload.script = flags.script;
  if (flags.contact) payload.contact = flags.contact;
  if (flags.user) payload.user = flags.user;
  if (flags.lang) payload.language = flags.lang;
  if (flags.dark || flags.group) {
    payload.settings = {
      ...(payload.settings || {}),
      ...(flags.dark ? { darkMode: true } : {}),
      ...(flags.group ? { groupChat: true } : {}),
    };
  }
  if (flags.scale) payload.scale = Number(flags.scale);
  if (flags.frame) payload.includeFrame = true;
  return payload;
}

async function main() {
  const { command, flags } = parseArgs(argv.slice(2));
  if (flags.help || command === 'help') {
    printHelp();
    return;
  }

  const baseUrl = (flags['base-url'] || DEFAULT_BASE_URL).replace(/\/+$/, '');
  const apiKey = flags['api-key'] || env.SNIPCHAT_API_KEY || '';

  if (command === 'platforms') {
    const res = await fetch(`${baseUrl}/api/agent/platforms`);
    const data = await res.json();
    if (!res.ok) {
      stderr.write(`Error (${res.status}): ${data.error || 'Failed to fetch platforms'}\n`);
      exit(1);
    }
    if (flags.json) {
      stdout.write(`${JSON.stringify(data, null, 2)}\n`);
      return;
    }
    for (const p of data.platforms || []) {
      stdout.write(`${p.id.padEnd(12)} ${p.name.padEnd(18)} ${p.free ? 'free' : 'pro '}\t[${p.category}]\n`);
    }
    return;
  }

  if (command === 'draft') {
    const payload = await loadPayload(flags);
    if (!payload.platform) {
      stderr.write('Error: --platform is required (or provide it inside --input JSON).\n');
      exit(1);
    }
    if (flags.inline) {
      const hasMessages = Array.isArray(payload.messages) && payload.messages.length > 0;
      const hasScript = typeof payload.script === 'string' && payload.script.trim().length > 0;
      if (!hasMessages && !hasScript) {
        stderr.write('Error: --script or --input with messages/script is required for --inline.\n');
        exit(1);
      }
      const canonicalPlatform = normalizeCliPlatform(payload.platform);
      const canonicalLang = payload.language === 'jp' ? 'ja' : payload.language;
      payload.platform = canonicalPlatform;
      if (canonicalLang) payload.language = canonicalLang;
      const langPrefix = canonicalLang && canonicalLang !== 'en' ? `/${canonicalLang}` : '';
      const url = `${baseUrl}${langPrefix}/${canonicalPlatform}/#agent=${toBase64Url(JSON.stringify(payload))}`;
      if (flags.json) stdout.write(`${JSON.stringify({ inlineUrl: url }, null, 2)}\n`);
      else stdout.write(`${url}\n`);
      return;
    }

    const headers = { 'Content-Type': 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

    const res = await fetch(`${baseUrl}/api/agent/drafts`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      stderr.write(`Error (${res.status}): ${data.error || 'Failed to create draft'}\n`);
      exit(1);
    }
    if (flags.json) {
      stdout.write(`${JSON.stringify(data, null, 2)}\n`);
    } else {
      stdout.write(`Edit URL: ${data.editUrl}\n`);
      if (data.inlineUrl) stdout.write(`Inline URL: ${data.inlineUrl}\n`);
    }
    return;
  }

  if (command === 'render') {
    if (!apiKey) {
      stderr.write('Error: SNIPCHAT_API_KEY (or --api-key) is required for Mode 2 PNG rendering.\nTip: use "snipchat draft" for free Mode 1 editable links without an API key.\n');
      exit(1);
    }
    const payload = await loadPayload(flags);
    if (flags.json) payload.format = 'json';

    const res = await fetch(`${baseUrl}/api/agent/render`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      stderr.write(`Error (${res.status}): ${errData.error || 'Render failed'}\n`);
      exit(1);
    }

    if (flags.json) {
      const data = await res.json();
      stdout.write(`${JSON.stringify(data, null, 2)}\n`);
      return;
    }

    const outPath = flags.out || 'snipchat.png';
    const bytes = Buffer.from(await res.arrayBuffer());
    writeFileSync(outPath, bytes);
    const editUrl = res.headers.get('X-SnipChat-Edit-Url');
    stdout.write(`Saved PNG (${bytes.byteLength} bytes) -> ${outPath}\n`);
    if (editUrl) stdout.write(`Edit URL: ${editUrl}\n`);
    return;
  }

  stderr.write(`Unknown command: ${command}\n`);
  printHelp();
  exit(1);
}

main().catch((error) => {
  stderr.write(`Fatal: ${error instanceof Error ? error.message : String(error)}\n`);
  exit(1);
});
