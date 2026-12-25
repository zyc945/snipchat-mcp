# Snip.Chat MCP, CLI & Agent Skill

Turn structured chat JSON into authentic browser-rendered chat mockups across **19 messaging, social, workplace, and AI platforms** — without diffusion text garbling or Figma templates.

[![Snip.Chat for AI Agents](https://snip.chat/og/agents.png)](https://snip.chat/agents/)

- **Remote MCP Endpoint (Streamable HTTP)**: `https://snip.chat/mcp`
- **MCP Server Card**: `https://snip.chat/.well-known/mcp/server-card.json`
- **Agent Skill**: `https://snip.chat/skill.md`
- **Documentation & Live Editor**: [https://snip.chat/agents/](https://snip.chat/agents/) · [中文文档](https://snip.chat/zh/agents/)

> This public repository hosts the open-source MCP stdio bridge, CLI client, Agent Skill (`SKILL.md`), and registry manifests (`server.json`, `glama.json`) for the hosted [Snip.Chat](https://snip.chat/) service.

---

## Quick Start

### 1. Remote MCP (Recommended — Zero Install, No API Key Required)

Add `https://snip.chat/mcp` directly to **Claude Desktop**, **Cursor**, **Windsurf**, **VS Code**, or any Streamable HTTP MCP client:

```json
{
  "mcpServers": {
    "snipchat": {
      "url": "https://snip.chat/mcp"
    }
  }
}
```

> `list_platforms`, `list_templates`, `get_chat_draft`, `create_chat_link`, and `create_chat_video_link` work immediately with **no authentication**. `render_chat_image` (direct headless PNG output) **requires** a Bearer token (`sc_live_...`) created at [snip.chat](https://snip.chat/) → Account → **AI Agent & API**:

```json
{
  "mcpServers": {
    "snipchat": {
      "url": "https://snip.chat/mcp",
      "headers": {
        "Authorization": "Bearer sc_live_your_key_here"
      }
    }
  }
}
```

### 2. Stdio Bridge (For Stdio-Only MCP Clients)

Requires Node.js >= 18 and npm. This installs the bridge from a pinned public GitHub revision. The first run downloads the package, and npm caches it for later runs.

```json
{
  "mcpServers": {
    "snipchat": {
      "command": "npx",
      "args": [
        "--yes",
        "--package=https://codeload.github.com/zyc945/snipchat-mcp/tar.gz/06e3a86fb03509dfb7ff4fbb796cc61d64ec24e9",
        "snipchat-mcp"
      ]
    }
  }
}
```

Test this same bridge in a terminal:

```bash
npx --yes --package=https://codeload.github.com/zyc945/snipchat-mcp/tar.gz/06e3a86fb03509dfb7ff4fbb796cc61d64ec24e9 snipchat-mcp
```

The process waits for newline-delimited MCP JSON-RPC requests on standard input. A working installation answers `initialize` and `tools/list`; `create_chat_link` also works without an API key. Use the Remote MCP configuration above for clients that support Streamable HTTP.

Optional environment variables:
- `SNIPCHAT_API_KEY`: Personal API key (`sc_live_...`) for `render_chat_image`
- `SNIPCHAT_MCP_URL`: Override remote endpoint (defaults to `https://snip.chat/mcp`)

### 3. Install as an Agent Skill (Claude Code / Cursor / Codex)

```bash
npx skills add zyc945/snipchat-mcp
```

Or point your agent directly to `https://snip.chat/skill.md`.

### 4. CLI Usage

```bash
# List all 19 supported platforms
node cli/snipchat.mjs platforms

# Mode 1 (default, free, no API key): create a 7-day editable Snip.Chat link
node cli/snipchat.mjs draft \
  --platform slack \
  --dark \
  --contact "Maya" \
  --dialogue $'Maya: Remote MCP is live at https://snip.chat/mcp\nMe: Just tested create_chat_link from Claude!'

# Mode 1 offline (zero network): stateless #agent= URL
node cli/snipchat.mjs draft --inline --platform imessage --dialogue $'Alex: Ready?\nMe: On my way!'

# Mode 2 (requires SNIPCHAT_API_KEY): render PNG directly to disk
SNIPCHAT_API_KEY=sc_live_... node cli/snipchat.mjs render \
  --platform whatsapp \
  --contact "Sarah" \
  --dialogue $'Sarah: Did the launch go live?\nMe: Yep, 100% rolled out!' \
  -o chat.png

# Mode 2 batch rendering from a JSON manifest
SNIPCHAT_API_KEY=sc_live_... node cli/snipchat.mjs render-batch \
  --input launch-batch.json \
  --out launch-png --json > launch-results.json
```

---

## Available MCP Tools (6)

| Tool | Auth | Purpose |
| --- | --- | --- |
| `list_platforms` | None | Return all 19 supported platforms (filterable by `category`, `supportsFile`, `supportsGroupChat`), all 13 UI languages, and all 13 native file-card platforms. |
| `list_templates` | None | Browse all 23 curated scenario templates covering all 19 platforms (including WA/iMessage/TG group chats, quoted replies, typing indicators, reactions, and AI/B2B demos). Pass any `id` as `templateId`. |
| `get_chat_draft` | None | Read back an existing 7-day draft by `draftId` (`dr_...`) to inspect messages and settings. Edit the returned `input` and pass it back to a create or render tool. The saved UI language is preserved unless you specify `language`. Older drafts default to English. |
| `create_chat_link` *(default)* | None | Lowest-cost default mode: turn `dialogue`, structured `messages` (including native `type: "file"` cards on 13 platforms, `replyTo`, `showTypingIndicator`, `groupChat`, `reactions`), or a `templateId` + overrides into a 7-day editable link across all 13 UI languages (plus optional `video` export URL). |
| `create_chat_video_link` | None | Create a 9:16 animated chat video link (`videoExportUrl`) that opens the browser-local MP4/WebM Video Export dialog pre-configured with `pacing` (`fast`/`normal`/`slow`), `showTyping`, and `sound`. |
| `render_chat_image` | Required `Bearer sc_live_...` | Render a high-resolution PNG headlessly (Free: 10/mo at 2×; 7-Day Pass: 100/mo at 3×; Pro: 500/mo at 3×) and return both the image and an `editUrl` for optional human tweaks. |

---

## Supported Platforms (19)

- **Free Tier (8 platforms — free 3× HD web export & Mode 1 links)**:
  `whatsapp`, `telegram`, `wechat` *(red packets, transfers, voice transcripts, call records)*, `imessage`, `instagram`, `messenger`, `slack`, `discord`
- **Pro / 7-Day Pass (11 platforms — preview & Mode 1 draft links work anytime; export/render unlocked with $2.99 7-Day Pass or Pro)**:
  `snapchat`, `tiktok`, `tinder`, `qq`, `line`, `x`, `chatgpt`, `claude`, `gemini`, `teams`, `linkedin`

[![Snip.Chat 19 Platforms](https://snip.chat/og/home.png)](https://snip.chat/)

---

## License

MIT © [Snip.Chat](https://snip.chat/)
