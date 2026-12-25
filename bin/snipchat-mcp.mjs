#!/usr/bin/env node
import { createInterface } from 'node:readline';
import { env, stdin, stdout, stderr } from 'node:process';

const MCP_URL = (env.SNIPCHAT_MCP_URL || 'https://snip.chat/mcp').trim();
const API_KEY = (env.SNIPCHAT_API_KEY || '').trim();

let sessionId = null;

function writeMessage(payload) {
  stdout.write(`${JSON.stringify(payload)}\n`);
}

async function handleLine(line) {
  const trimmed = line.trim();
  if (!trimmed) return;

  let request;
  try {
    request = JSON.parse(trimmed);
  } catch (error) {
    writeMessage({
      jsonrpc: '2.0',
      id: null,
      error: {
        code: -32700,
        message: `Parse error: ${error instanceof Error ? error.message : String(error)}`,
      },
    });
    return;
  }

  const isNotification = Boolean(request && typeof request === 'object' && !Array.isArray(request) && !('id' in request));
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  };
  if (API_KEY) {
    headers.Authorization = `Bearer ${API_KEY}`;
  }
  if (sessionId) {
    headers['Mcp-Session-Id'] = sessionId;
  }

  try {
    const response = await fetch(MCP_URL, {
      method: 'POST',
      headers,
      signal: AbortSignal.timeout(90_000),
      body: JSON.stringify(request),
    });

    const nextSessionId = response.headers.get('mcp-session-id');
    if (nextSessionId) sessionId = nextSessionId;

    if (response.status === 202 || response.status === 204) {
      return;
    }

    const contentType = response.headers.get('content-type') || '';
    const bodyText = await response.text();

    if (!bodyText.trim()) {
      return;
    }

    if (contentType.includes('text/event-stream')) {
      for (const chunk of bodyText.split('\n')) {
        const clean = chunk.trim();
        if (!clean.startsWith('data:')) continue;
        const jsonPart = clean.slice(5).trim();
        if (!jsonPart || jsonPart === '[DONE]') continue;
        stdout.write(`${jsonPart}\n`);
      }
      return;
    }

    if (isNotification) {
      return;
    }

    try {
      const parsed = JSON.parse(bodyText);
      const isValidJsonRpc = parsed && typeof parsed === 'object'
        && (Array.isArray(parsed) || parsed.jsonrpc === '2.0');
      if (isValidJsonRpc) {
        writeMessage(parsed);
      } else {
        const msg = parsed && typeof parsed === 'object' && typeof parsed.error === 'string'
          ? parsed.error
          : bodyText.slice(0, 300);
        writeMessage({
          jsonrpc: '2.0',
          id: request.id ?? null,
          error: {
            code: -32603,
            message: `Upstream HTTP ${response.status}: ${msg}`,
          },
        });
      }
    } catch {
      writeMessage({
        jsonrpc: '2.0',
        id: request.id ?? null,
        error: {
          code: -32603,
          message: `Upstream HTTP ${response.status}: ${bodyText.slice(0, 300)}`,
        },
      });
    }
  } catch (error) {
    if (isNotification) {
      stderr.write(`[snipchat-mcp] Notification error: ${error instanceof Error ? error.message : String(error)}\n`);
      return;
    }
    writeMessage({
      jsonrpc: '2.0',
      id: request.id ?? null,
      error: {
        code: -32603,
        message: `Upstream request failed: ${error instanceof Error ? error.message : String(error)}`,
      },
    });
  }
}

const rl = createInterface({ input: stdin, crlfDelay: Infinity });
let chain = Promise.resolve();

rl.on('line', (line) => {
  chain = chain.then(() => handleLine(line));
});

rl.on('close', () => {
  void chain;
});
