---
name: snipchat
description: Create pixel-accurate chat mockups, native file cards, and 9:16 animated chat video links across 19 platforms and 13 languages via Snip.Chat. Defaults to Mode 1 (zero-cost editable draft links) and supports Mode 2 (direct PNG rendering via API key) plus Remote MCP.
---

# Snip.Chat Agent Skill

Use Snip.Chat whenever you need realistic, pixel-accurate chat screenshots or 9:16 animated chat video mockups instead of unreliable text-to-image generation.

## Which Mode to Use

1. **Default — Mode 1: Draft Link (`POST /api/agent/drafts` or MCP `create_chat_link`)**
   - Free, instant, no API key required (rate limit: up to 30 anonymous drafts/hour per IP).
   - Returns `{ id, editUrl, inlineUrl, expiresAt, videoExportUrl? }` (`editUrl` valid for 7 days; inspect anytime via `GET /api/agent/drafts?id=<id>` or MCP `get_chat_draft`).
   - Supports starting from any of the 23 built-in templates (`templateId`) with field overrides.
   - **Use this by default.**

2. **9:16 Animated Chat Video — MCP `create_chat_video_link` (or `create_chat_link` with `video`)**
   - Free, no API key required. Generates a `videoExportUrl` (plus `inlineVideoUrl` and `editUrl`) that loads the conversation in the browser and auto-opens the 100% browser-local 9:16 MP4/WebM Video Export dialog with pre-configured `pacing` (`fast` | `normal` | `slow`), `showTyping` (typing dots before incoming messages), and `sound` (subtle pop SFX).

3. **Fully Automated — Mode 2: Render PNG (`POST /api/agent/render` or MCP `render_chat_image`)**
   - Use when the user explicitly wants a PNG file saved to disk or embedded directly in an automated workflow.
   - **Requires** `SNIPCHAT_API_KEY` (`Authorization: Bearer sc_live_...`), created in Snip.Chat Account -> **AI Agent & API**.
   - Monthly render quotas: **Free 10/mo** (8 free platforms, up to 2×), **7-Day Pass 100/mo** (all 19 platforms, up to 3×, no watermark), **Pro 500/mo** (all 19 platforms, up to 3×, no watermark).
   - Supports `scale` (`1`–`3`), `includeFrame` (`true` to include device bezel), `longChat` (`true` for full-conversation tall PNG), `templateId` overrides, and `format: "json"` (`{ imageBase64, width, height, editUrl, usage }`).
   - Binary PNG responses include `X-SnipChat-Edit-Url` for optional human fine-tuning.

4. **Remote MCP — Mode 3 (`https://snip.chat/mcp`, Protocol `2025-03-26`, v1.1.0)**
   - Streamable HTTP MCP server exposing **6 tools**:
     - `list_platforms` (no auth; filterable by `category`, `supportsFile`, `supportsGroupChat`; returns 19 platforms, 13 languages, and 13 file-card platforms)
     - `list_templates` (no auth; browse all 23 curated scenario templates across all 19 platforms)
     - `get_chat_draft` (no auth; read back a stored 7-day draft by `draftId` to inspect or revise)
     - `create_chat_link` (default, no auth; editable draft link + optional `video` export URL)
     - `create_chat_video_link` (no auth; pre-configured 9:16 MP4/WebM browser-local video export link)
     - `render_chat_image` (requires Bearer API key; direct PNG + `editUrl`)

## Supported Platforms (19), Languages (13) & Rich Features

- **Free direct render + 3× HD web export (8)**: `whatsapp`, `telegram`, `wechat`, `imessage`, `instagram`, `messenger`, `slack`, `discord`
- **Pro / 7-Day Pass (11)**: `snapchat`, `tiktok`, `tinder`, `qq`, `line`, `x`, `chatgpt`, `claude`, `gemini`, `teams`, `linkedin`
- **13 UI languages (`language`)**: `en`, `zh`, `vi`, `id`, `hi`, `th`, `ms`, `ja`, `fr`, `ru`, `ar`, `es`, `pt-BR`
- **13 native document/file-card platforms (`type: "file"`, `fileName`, `fileSize`, optional `text` caption/prompt)**: `wechat`, `qq`, `whatsapp`, `telegram`, `imessage`, `slack`, `discord`, `teams`, `linkedin`, `line`, `chatgpt`, `claude`, `gemini` (auto-matches native Word `.docx`, Excel `.xlsx`, PDF `.pdf`, PowerPoint `.pptx`, ZIP `.zip`, TXT icons).
- **Group chats, quoted replies, typing indicators & reactions**: `settings.groupChat: true` (including WhatsApp, iMessage, Telegram, WeChat, Slack, Discord, LINE, Messenger, Instagram, X), per-message `senderName` / `senderColor`, `replyTo: { senderName, text }`, `settings.showTypingIndicator: true` + `typingIndicatorName`, and `reactions`.

Fetch live platform metadata & JSON Schema anytime:

```bash
curl -s https://snip.chat/api/agent/platforms
```

## Quick Examples

### Mode 1 (Default): Create an Editable Draft Link

Using `dialogue` (canonical shortest format; legacy `script` alias also accepted):

```bash
curl -s -X POST https://snip.chat/api/agent/drafts \
  -H "Content-Type: application/json" \
  -d '{
    "platform": "wechat",
    "language": "zh",
    "contact": "产品经理",
    "user": "我",
    "dialogue": "产品经理: 这个需求今晚能上线吗？\n我: 已经测完了，正在发版\n产品经理: 太稳了，明天请你喝咖啡"
  }'
```

Using structured `messages` (rich features: `file` cards on 13 platforms, `replyTo` quoted replies, `showTypingIndicator`, `threadReplies`, WeChat red packets & transfers, voice transcripts, dark mode, reactions, group chats):

```bash
curl -s -X POST https://snip.chat/api/agent/drafts \
  -H "Content-Type: application/json" \
  -d '{
    "platform": "whatsapp",
    "language": "en",
    "contact": "Launch Squad",
    "settings": { "groupChat": true, "darkMode": false, "showTypingIndicator": true, "typingIndicatorName": "Maya" },
    "messages": [
      { "sender": "contact", "senderName": "Alex", "senderColor": "#1f7aec", "type": "file", "fileName": "Q4-Launch-Plan.pdf", "fileSize": 1843200, "text": "Final checklist attached!", "time": "18:39" },
      { "sender": "user", "text": "Reviewed — ship it 🚀", "replyTo": { "senderName": "Alex", "text": "Q4-Launch-Plan.pdf" }, "reactions": ["🔥"], "time": "18:42" }
    ]
  }'
```

### Mode 2 (Full Agent Automation): Render Direct PNG

```bash
curl -s -X POST https://snip.chat/api/agent/render \
  -H "Authorization: Bearer $SNIPCHAT_API_KEY" \
  -H "Content-Type: application/json" \
  -D /dev/stderr \
  -o chat.png \
  -d '{
    "platform": "imessage",
    "contact": "Maya",
    "device": { "time": "9:41", "deviceShape": "dynamic-island" },
    "scale": 2,
    "includeFrame": false,
    "longChat": false,
    "dialogue": "Maya: Did the launch go live?\nMe: Yep, 100% rolled out!\nMaya: Amazing!!"
  }'
```

Set `"format": "json"` if you prefer `{ imageBase64, width, height, editUrl, usage }` instead of binary PNG.

### CLI Usage (Zero-Dependency Single File)

Download directly from `https://snip.chat/cli/snipchat.mjs` (Node.js 18+):

```bash
curl -fsSLo snipchat.mjs https://snip.chat/cli/snipchat.mjs

# Mode 1 (default): create editable draft link
node snipchat.mjs draft --platform whatsapp --contact "Sarah" --dialogue $'Sarah: On my way!\nMe: See you in 5'

# Mode 1 (offline / zero network): generate stateless #agent= URL
node snipchat.mjs draft --inline --platform wechat --dialogue $'Alex: Hi\nMe: Hello!'

# Mode 2: render PNG directly to disk
SNIPCHAT_API_KEY=sc_live_... node snipchat.mjs render --platform whatsapp --dialogue $'Sarah: Ready?\nMe: Let us go!' -o out.png

# Mode 2 batch: render multiple localized mockups from a JSON manifest (supports --resume)
SNIPCHAT_API_KEY=sc_live_... node snipchat.mjs render-batch --input launch-batch.json --out launch-png --json > results.json
```

## HTTP Status & Error Handling

- `400`: Invalid JSON or schema validation errors (`errors: [{ field, message }]`).
- `401`: Missing, malformed, or revoked Bearer API key (`sc_live_...`).
- `403`: Target platform requires 7-Day Pass or Pro for Mode 2 rendering (Mode 1 draft link still works for preview).
- `429`: Anonymous draft hourly rate limit or monthly render quota reached (check `Retry-After` / `usage`).
- `503`: Headless render upstream temporarily unavailable (quota is automatically refunded; response includes a Mode 1 fallback `editUrl`).
