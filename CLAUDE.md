# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What Is This Repo

**Screencast2 Website** — A Cloudflare Pages app for sharing screenshots and screencasts.

Users capture screenshots/videos with the desktop app (`screencast2-go`, separate repo), which uploads them here. This repo handles viewing, editing, AI processing, and sharing.

**⚠️ Desktop app changes (hotkeys, capture, upload, recording) belong in `/home/valentin/projects/screencast2-go/`, NOT this repo. If a task is about the desktop app, alert the user they're in the wrong repo.**

**Production URL:** https://screencast2.com

## 🎨 Design System

**All UI must follow the Vercel/Geist design guidelines.**

Key points:
- Dark theme: pure black (#000) background, #0a0a0a for surfaces
- Accent color: #0070f3
- Buttons: 6px radius, 8px/16px padding, 13px font
- Transitions: 200ms for color/border changes
- Spacing: multiples of 4px (8, 12, 16, 24, 32)

## 📋 Task Management (Hypertask)

**Board URL:** https://app.hypertask.ai/share/project?id=29e74e8f-8820-4f19-89e9-6ecd3d7bfd48

**Project ID:** 1407

**⛔ ALWAYS update ticket status on Hypertask when working:**
1. **BEFORE writing any code** → Move ticket to Doing FIRST
2. **Code complete** → Move ticket to Build section
3. **Deployed** → Move ticket to Done section

**Moving to Doing is mandatory** — it prevents duplicate work across sessions.

### Task Naming Conventions

**ALL tasks MUST have a prefix:**

**Website (Pages/UI):**
- `WEBSITE/VIDEO-PAGE` - Public video viewing page
- `WEBSITE/SCREENSHOT` - Screenshot viewing/editing page
- `WEBSITE/ADMIN` - Admin dashboard
- `WEBSITE/EMBED` - oEmbed and embedding features
- `WEBSITE/AI` - AI processing (transcription, scenes, summaries)

**API (Cloudflare Functions):**
- `API/UPLOAD` - Upload endpoints (video + screenshot)
- `API/STREAMING` - Video streaming logic
- `API/METADATA` - Metadata storage/retrieval
- `API/PROCESS` - Server-side AI processing pipeline

**Examples:**
- ✅ `WEBSITE/VIDEO-PAGE: Add keyframes timeline`
- ✅ `API/PROCESS: Add Whisper transcription`
- ❌ `Add button` (too vague)

## Architecture

**Cloudflare Pages** with serverless functions (Workers).

```
pages/
  public/
    index.html              # Landing page
  functions/                # Cloudflare Workers (serverless)
    [id].ts                 # Video page + screenshot editor (content-negotiated)
    video/[id].ts           # Video stream endpoint (range requests)
    admin.ts                # Admin dashboard
    edit/
      [id].ts               # Standalone screenshot editor
      video/[id].ts         # Video editor
    api/
      upload.ts             # Video upload to R2
      upload-screenshot.ts  # Screenshot upload to R2
      process.ts            # Server-side AI processing pipeline
      chat.ts               # AI chat endpoint (OpenRouter)
      list-screenshots.ts   # List screenshots in R2
      delete.ts             # Delete video
      delete-screenshots.ts # Delete screenshot
      admin/
        save-screenshot.ts  # Save annotated screenshot
        save-video.ts       # Save video metadata
        delete.ts           # Admin delete
        delete-screenshots.ts # Admin delete screenshot
  wrangler.toml             # Cloudflare config (R2 bindings, env vars)
```

### Screenshot URL Content Negotiation

`screencast2.com/{id}.png` serves different content based on the requester:
- **Browser navigation** (`Sec-Fetch-Dest: document`) → HTML page with annotation widget
- **Everything else** (curl, AI tools, `<img>` tags) → raw PNG file

### Video/Screenshot Storage (Cloudflare R2)

- **Cloudflare Account**: Yeo UX (`7865043d9ae730882b77f3d5d670c158`)
- **R2 Bucket**: `screencast2` (bound as `VIDEOS` in wrangler.toml)
- Videos: `{id}.webm` or `{id}.mp4`
- Screenshots: `{id}.png`
- Metadata: `{id}.json` (transcript, summary, scenes, keyframes)

### Server-Side AI Processing (`api/process.ts`)

POST `/api/process` with `{ id, force? }` — auth via `UPLOAD_SECRET` Bearer token.

**Videos:** Groq Whisper transcription → title generation → summary generation → scene detection → write metadata JSON to R2

**Screenshots:** Gemini Flash vision model → title + description

**Required env vars:**
- `UPLOAD_SECRET` - Auth token
- `GROQ_API_KEY` - Groq Whisper transcription
- `OPENROUTER` - OpenRouter API key for title/summary/scene generation

## Deploy

```bash
cd pages && CLOUDFLARE_ACCOUNT_ID=7865043d9ae730882b77f3d5d670c158 npx wrangler pages deploy public --project-name screencast2 --branch main
```

Wrangler deployment URLs (like `fc500eb8.screencast2.pages.dev`) are temporary preview URLs — use `screencast2.com` for production.

## Multi-Session Build Coordination

**When multiple Claude sessions are working simultaneously:**

1. **Worker Sessions**: Pick ticket → move to Doing → implement → move to Build → add comment. **DO NOT deploy.**
2. **Build Coordinator Session**: Monitor Build section → deploy via wrangler → move to Done.

## Screencast2 MCP Server

Upload screenshots from Claude Code directly to R2.

**Location:** `mcp-server/`

| Tool | Description |
|------|-------------|
| `upload_screenshot` | Upload an image file to R2 and get a public URL |
| `upload_screenshot_base64` | Upload base64-encoded image data |
| `list_screenshots` | List all screenshots in R2 |
| `delete_screenshot` | Delete a screenshot from R2 |
| `get_screenshot_url` | Get the public URL for a screenshot ID |

## Legacy Archive

The original Tauri/Rust desktop app has been archived to `tauri-archive.tar.gz`. The desktop app is now a separate Go project at `/home/valentin/projects/screencast2-go/`.
