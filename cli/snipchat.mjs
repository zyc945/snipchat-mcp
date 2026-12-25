#!/usr/bin/env node
import { linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { argv, env, exit, stdin, stdout, stderr } from 'node:process';

const DEFAULT_BASE_URL = (env.SNIPCHAT_BASE_URL || 'https://snip.chat').replace(/\/+$/, '');

function printHelp() {
  stdout.write(`Snip.Chat CLI — AI Agent & automation interface

Usage:
  snipchat draft [options]      Mode 1 (default, free): create an editable draft link
  snipchat render [options]     Mode 2 (requires SNIPCHAT_API_KEY): render PNG directly
  snipchat render-batch --input <manifest.json> --out <directory> [--resume] [--json]
  snipchat platforms            List all 19 supported platforms

Options:
  --platform <id>       Target platform (whatsapp, wechat, imessage, slack, etc.)
  --dialogue <text>     Multi-line dialogue ("Alex: Hi\\nMe: Hey!") (alias: --script)
  --input <file>        Read AgentChatInput or a render-batch manifest ("-" for stdin)
  --contact <name>      Contact display name
  --user <name>         Current user display name
  --lang <code>         Language for editUrl (en, zh, ja, etc.)
  --dark                Enable dark mode
  --group               Enable group chat mode (where supported)
  --inline              Mode 1 offline: build stateless #agent= URL without API call
  --scale <1|2|3>       Mode 2 PNG pixel scale (default 2)
  --frame               Mode 2 include outer phone bezel frame
  --long-chat           Mode 2 export full scrollable conversation height
  -o, --out <file>      Mode 2 output PNG file path (default: snipchat.png)
  --resume              Render-batch: skip existing PNGs and retry missing ones
  --json                Print the JSON response or batch results
  --base-url <url>      Override API origin (default: https://snip.chat)
  --api-key <key>       Single draft/render API key (or set SNIPCHAT_API_KEY)
  -h, --help            Show this help
`);
}

function parseArgs(rawArgs) {
  const positionals = [];
  const flags = Object.create(null);
  for (let i = 0; i < rawArgs.length; i += 1) {
    const arg = rawArgs[i];
    if (arg === '-h' || arg === '--help') {
      flags.help = true;
    } else if (['--dark', '--group', '--inline', '--frame', '--long-chat', '--json', '--resume'].includes(arg)) {
      flags[arg.slice(2)] = true;
    } else if (arg === '-o' || arg === '--out') {
      flags.out = rawArgs[++i];
    } else if (arg.startsWith('--') && arg.includes('=')) {
      const eq = arg.indexOf('=');
      flags[arg.slice(2, eq)] = arg.slice(eq + 1);
    } else if (arg.startsWith('--')) {
      flags[arg.slice(2)] = rawArgs[++i];
    } else {
      positionals.push(arg);
    }
  }
  return { command: positionals[0] || 'help', flags, extraArgs: positionals.slice(1) };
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
const SUPPORTED_PLATFORMS = new Set([
  'whatsapp', 'telegram', 'slack', 'wechat', 'instagram', 'imessage', 'messenger',
  'tinder', 'discord', 'snapchat', 'tiktok', 'qq', 'line', 'x', 'chatgpt', 'claude',
  'gemini', 'teams', 'linkedin',
]);
const SUPPORTED_LANGUAGES = new Set([
  'en', 'zh', 'es', 'fr', 'pt-BR', 'ja', 'ar', 'hi', 'id', 'ru', 'vi', 'th', 'ms',
]);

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
  } else if (!stdin.isTTY && !flags.script && !flags.dialogue && !flags.platform) {
    const raw = (await readStdinText()).trim();
    if (raw) payload = JSON.parse(raw);
  }

  if (flags.platform) payload.platform = flags.platform;
  if (flags.dialogue) payload.dialogue = flags.dialogue;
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
  if (flags['long-chat']) payload.longChat = true;
  return payload;
}

function requestRender(baseUrl, apiKey, payload, options = {}) {
  return fetch(`${baseUrl}/api/agent/render`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(payload),
    ...options,
  });
}

const BATCH_FLAGS = ['input', 'out', 'resume', 'json', 'base-url'];
const RENDER_FIELDS = ['platform', 'messages', 'dialogue', 'script', 'contact', 'user', 'device', 'settings', 'language', 'title', 'scale', 'includeFrame', 'longChat'];
const PNG_SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');
const PNG_END = Buffer.from('0000000049454e44ae426082', 'hex');

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function hasOnlyFields(object, fields) {
  return isRecord(object) && Object.keys(object).every((key) => fields.includes(key));
}

function buildBatchPayload(defaults, job) {
  const input = job.input === undefined ? {} : job.input;
  if (!hasOnlyFields(input, RENDER_FIELDS)) throw new Error(`${job.id}: input must contain render fields only.`);
  const inputHasTextDialogue = Object.hasOwn(input, 'script') || Object.hasOwn(input, 'dialogue');
  if (inputHasTextDialogue && Object.hasOwn(input, 'messages')) {
    throw new Error(`${job.id}: provide either dialogue/script or messages.`);
  }
  const payload = { ...defaults, ...input };
  if (inputHasTextDialogue) delete payload.messages;
  if (Object.hasOwn(input, 'dialogue')) delete payload.script;
  if (Object.hasOwn(input, 'script') && !Object.hasOwn(input, 'dialogue')) delete payload.dialogue;
  if (Object.hasOwn(input, 'messages')) {
    delete payload.script;
    delete payload.dialogue;
  }

  const text = job.text === undefined ? {} : job.text;
  if (!isRecord(text) || Object.values(text).some((value) =>
    typeof value !== 'string' || /[\r\n]/.test(value) || !value.trim())) {
    throw new Error(`${job.id}: text must map placeholders to non-empty, single-line strings.`);
  }
  const usedText = new Set();
  const interpolate = (source) => source.replace(/\{\{([a-zA-Z][a-zA-Z0-9_]*)\}\}/g, (_, key) => {
    if (!Object.hasOwn(text, key)) throw new Error(`${job.id}: missing text for a dialogue placeholder.`);
    usedText.add(key);
    return text[key];
  });
  if (typeof payload.dialogue === 'string') payload.dialogue = interpolate(payload.dialogue);
  if (typeof payload.script === 'string') payload.script = interpolate(payload.script);
  if (usedText.size !== Object.keys(text).length) throw new Error(`${job.id}: unused text placeholder.`);

  if (typeof payload.platform !== 'string' || !payload.platform.trim()) {
    throw new Error(`${job.id}: platform is required.`);
  }
  const hasDialogue = (typeof payload.dialogue === 'string' && payload.dialogue.trim())
    || (typeof payload.script === 'string' && payload.script.trim());
  if (!hasDialogue && !(Array.isArray(payload.messages) && payload.messages.length)) {
    throw new Error(`${job.id}: non-empty dialogue/script or messages are required.`);
  }
  if (Object.hasOwn(payload, 'scale') && ![1, 2, 3].includes(payload.scale)) {
    throw new Error(`${job.id}: API scale must be 1, 2 or 3.`);
  }
  return payload;
}

async function loadBatch(inputPath) {
  let manifest;
  try {
    const raw = inputPath === '-' ? await readStdinText() : readFileSync(inputPath, 'utf8');
    manifest = JSON.parse(raw);
  } catch {
    throw new Error('Cannot read the batch manifest as JSON.');
  }
  if (!hasOnlyFields(manifest, ['defaults', 'jobs']) || !Array.isArray(manifest.jobs) || !manifest.jobs.length) {
    throw new Error('The batch manifest must contain a non-empty jobs array.');
  }
  const defaults = manifest.defaults === undefined ? {} : manifest.defaults;
  const defaultsHasDialogue = Object.hasOwn(defaults, 'script') || Object.hasOwn(defaults, 'dialogue');
  if (!hasOnlyFields(defaults, RENDER_FIELDS) || (defaultsHasDialogue && Object.hasOwn(defaults, 'messages'))) {
    throw new Error('Batch defaults must contain render fields only, with either dialogue/script or messages.');
  }
  const ids = new Set();
  return manifest.jobs.map((job, index) => {
    if (!hasOnlyFields(job, ['id', 'input', 'text']) || typeof job.id !== 'string' ||
        !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(job.id) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/.test(job.id)) {
      throw new Error(`Job ${index + 1}: use a portable filename ID with lowercase letters, digits, hyphens or underscores.`);
    }
    if (ids.has(job.id)) throw new Error(`${job.id}: duplicate job ID.`);
    ids.add(job.id);
    return { id: job.id, file: `${job.id}.png`, payload: buildBatchPayload(defaults, job) };
  });
}

function parseUrl(value) {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function getBatchOrigin(baseUrl) {
  const url = parseUrl(baseUrl);
  const isLoopback = url && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (!url || url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
      !(url.protocol === 'https:' || (isLoopback && url.protocol === 'http:'))) {
    throw new Error('Use an HTTPS API origin, or a local loopback HTTP origin for testing.');
  }
  return url.origin;
}

function hasPngBytes(bytes) {
  return bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE) &&
    bytes.subarray(-PNG_END.length).equals(PNG_END);
}

function shouldSkipBatchFile(path, file, resume) {
  try {
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (!stat) return false;
    if (resume && stat.isFile() && hasPngBytes(readFileSync(path))) return true;
  } catch {
    throw new Error(`Cannot inspect output file ${file}.`);
  }
  throw new Error(resume
    ? `Output ${file} exists and is not a regular PNG file. Move it before retrying.`
    : `Output ${file} already exists. Use --resume with the same manifest or choose a new directory.`);
}

async function renderBatchJob(job, baseUrl, apiKey, outDir, stagingDir) {
  let response;
  let bytes;
  try {
    response = await requestRender(baseUrl, apiKey, job.payload, {
      redirect: 'error',
      signal: AbortSignal.timeout(120_000),
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      const hint = {
        400: ' Check the scene input.',
        401: ' Check SNIPCHAT_API_KEY.',
        403: ' Check your plan and the requested platform.',
        413: ' Reduce the scene input size.',
        429: ' The render quota or rate limit was reached.',
      }[response.status] || '';
      return { status: 'failed', httpStatus: response.status, error: `Render API returned HTTP ${response.status}.${hint}` };
    }
    bytes = Buffer.from(await response.arrayBuffer());
  } catch {
    return { status: 'failed', error: 'Could not receive the render response. The server may have used one render.' };
  }
  if (response.headers.get('content-type')?.split(';')[0].trim() !== 'image/png' || !hasPngBytes(bytes)) {
    return { status: 'failed', error: 'The Render API did not return a complete PNG.' };
  }

  const url = parseUrl(response.headers.get('X-SnipChat-Edit-Url'));
  const editUrl = url?.origin === baseUrl && !url.username && !url.password && !url.href.includes(apiKey) ? url.href : null;
  try {
    const stagingPath = join(stagingDir, job.file);
    writeFileSync(stagingPath, bytes, { flag: 'wx', mode: 0o600 });
    linkSync(stagingPath, join(outDir, job.file));
  } catch {
    return { status: 'failed', reason: 'output', editUrl, error: 'Could not save the PNG. The server completed and counted this render.' };
  }
  return { status: 'saved', editUrl };
}

async function runBatch(flags, extraArgs, baseUrl, apiKey) {
  if (extraArgs.length || !Object.keys(flags).every((key) => BATCH_FLAGS.includes(key)) ||
      !flags.input || !flags.out || flags.input.startsWith('--') || flags.out.startsWith('--') ||
      (Object.hasOwn(flags, 'base-url') && !flags['base-url'])) {
    throw new Error('Usage: snipchat render-batch --input <manifest.json> --out <directory> [--resume] [--json]');
  }
  if (!apiKey) throw new Error('Set SNIPCHAT_API_KEY to run the batch.');
  const origin = getBatchOrigin(baseUrl);
  const jobs = await loadBatch(flags.input);

  let outDir;
  try {
    mkdirSync(flags.out, { recursive: true });
    outDir = realpathSync(flags.out);
  } catch {
    throw new Error('Cannot open the batch output directory.');
  }
  const skip = jobs.map(({ file }) => shouldSkipBatchFile(join(outDir, file), file, flags.resume));
  let stagingDir = null;
  const results = [];
  let stop = false;
  try {
    if (!skip.every(Boolean)) {
      try {
        stagingDir = mkdtempSync(join(outDir, '.snipchat-'));
        const probe = join(stagingDir, 'probe');
        writeFileSync(probe, 'test', { flag: 'wx', mode: 0o600 });
        linkSync(probe, join(stagingDir, 'probe-link'));
      } catch {
        throw new Error('Choose a writable output directory on a filesystem that supports hard links.');
      }
    }
    for (const [index, job] of jobs.entries()) {
      let result = { status: 'skipped' };
      if (!skip[index]) {
        result = stop ? { status: 'pending' } : await renderBatchJob(job, origin, apiKey, outDir, stagingDir);
      }
      if (result.httpStatus === 401 || result.httpStatus === 429 || result.reason === 'output') stop = true;
      results.push({ id: job.id, file: job.file, ...result });
      if (!flags.json) {
        const stream = result.status === 'failed' ? stderr : stdout;
        stream.write(`${job.file}: ${result.error || result.status}\n`);
        if (result.editUrl) stream.write(`Edit URL: ${result.editUrl}\n`);
      }
    }
  } finally {
    try {
      if (stagingDir) rmSync(stagingDir, { recursive: true, force: true });
    } catch {
      stderr.write('Could not remove the temporary batch files.\n');
    }
  }
  if (flags.json) stdout.write(`${JSON.stringify({ results }, null, 2)}\n`);
  if (results.some(({ status }) => status === 'failed')) {
    stderr.write('Batch incomplete. Fix the reported issue, then rerun with --resume.\n');
    process.exitCode = 1;
  }
}

async function main() {
  const { command, flags, extraArgs } = parseArgs(argv.slice(2));
  if (flags.help || command === 'help') {
    printHelp();
    return;
  }

  const baseUrl = (flags['base-url'] || DEFAULT_BASE_URL).replace(/\/+$/, '');
  const apiKey = flags['api-key'] || env.SNIPCHAT_API_KEY || '';

  if (command === 'render-batch') {
    await runBatch(flags, extraArgs, baseUrl, apiKey);
    return;
  }

  if (command === 'platforms') {
    const res = await fetch(`${baseUrl}/api/agent/platforms`);
    const data = await res.json().catch(() => ({ error: `Unexpected non-JSON response (HTTP ${res.status})` }));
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
      const hasDialogue = (typeof payload.dialogue === 'string' && payload.dialogue.trim().length > 0)
        || (typeof payload.script === 'string' && payload.script.trim().length > 0);
      if (!hasMessages && !hasDialogue) {
        stderr.write('Error: --dialogue/--script or --input with messages/dialogue is required for --inline.\n');
        exit(1);
      }
      const canonicalPlatform = normalizeCliPlatform(payload.platform);
      if (!SUPPORTED_PLATFORMS.has(canonicalPlatform)) {
        stderr.write(`Error: Unsupported platform "${payload.platform}".\n`);
        exit(1);
      }
      const canonicalLang = payload.language === 'jp' ? 'ja' : payload.language;
      if (canonicalLang && !SUPPORTED_LANGUAGES.has(canonicalLang)) {
        stderr.write(`Error: Unsupported language "${payload.language}".\n`);
        exit(1);
      }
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
    const data = await res.json().catch(() => ({ error: `Unexpected non-JSON response (HTTP ${res.status})` }));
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

    const res = await requestRender(baseUrl, apiKey, payload, {
      redirect: 'error',
      signal: AbortSignal.timeout(90_000),
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      stderr.write(`Error (${res.status}): ${errData.error || 'Render failed'}\n`);
      exit(1);
    }

    if (flags.json) {
      const data = await res.json().catch(() => ({ error: `Unexpected non-JSON response (HTTP ${res.status})` }));
      stdout.write(`${JSON.stringify(data, null, 2)}\n`);
      return;
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const bytes = Buffer.from(await res.arrayBuffer());
    if (!contentType.includes('image/png') || !hasPngBytes(bytes)) {
      stderr.write('Error: Render API did not return a valid PNG image.\n');
      exit(1);
    }

    const outPath = flags.out || 'snipchat.png';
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
