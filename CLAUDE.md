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

### CSS Variables (use these, don't hardcode colors)

The admin dashboard (`admin.ts`) uses a CSS variable system. All new pages should adopt it:

```css
--bg: #000000;          --bg-secondary: #0a0a0a;    --bg-tertiary: #111111;
--border: #222222;      --border-hover: #444444;
--fg: #ffffff;          --fg-secondary: #888888;     --fg-tertiary: #666666;
--accent: #0070f3;      --accent-hover: #005cc5;
--success: #22c55e;     --warning: #f59e0b;          --danger: #ff4444;
```

### UI Patterns
- **Dashboard stats**: Use 28px font-weight-600 numbers with 12px uppercase labels
- **Primary CTAs**: Use `.btn-primary` (white bg, black text, Geist style) — not ghost buttons
- **Process/batch logs**: Use the collapsible bottom log drawer pattern (slides up from bottom, monospace, color-coded entries)
- **Content grids**: YouTube-style — fixed 280px card width (`repeat(auto-fill, 280px)`), never stretchy `1fr`. Cards: 16:9 thumbnail, title (2-line clamp), date + size meta below
- **Thumbnails**: Always show actual content previews (video frames, image thumbs), never placeholder icons. Hover actions as circular icon buttons on the thumbnail
- **Pagination**: Client-side, 12 items per page with "Load More" button. Embed all data as JSON, render progressively
- **Video editor timeline** (`edit/video/[id].ts`): Uses stacked canvas layers for the timeline:
  - Layer 1 (z:1): Video frame thumbnails at 35% opacity
  - Layer 2 (z:2): Audio waveform visualization (Web Audio API, skipped for files > 150 MB)
  - Layer 3+: Progress bar, playhead, cut zones (with resize handles), drag preview
  - Primary interaction: drag-to-select on timeline to create cut zones
  - Power-user fallback: I/O keys to set in/out points; `?` key opens keyboard shortcuts panel
  - **ffmpeg.wasm export**: Uses trim+concat filter with re-encoding (libx264 ultrafast CRF 23 for MP4, libvpx VP8 for WebM). Re-encoding ensures precise frame-accurate cuts and correct file sizes. Falls back to video-only if no audio track

### Performance Rules
- **Never read individual R2 objects in list views** — use `list()` metadata only (key, size, uploaded date). Check `.json` existence from the listing, don't GET each one
- **Caching**: Admin page uses `s-maxage=30, stale-while-revalidate=60` for CDN edge caching. New uploads appear within ~30-90s

### Admin Authentication (CF Access)

Public pages (`[id].ts`) detect admin users via the `CF_Authorization` cookie set by Cloudflare Zero Trust:

- **Admin detection**: `functions/_access.ts` verifies the JWT signature against the team certs plus audience, issuer and expiry. Never decode the cookie without it.
- **Admin-only features**: Delete button, Process/Reprocess button, Versions panel (video pages), with `Cache-Control: private, no-store`
- **Public view**: No admin controls visible, normal caching applies
- **Auth for API calls**: everything under `/api/admin/` is behind Zero Trust and `api/admin/_middleware.ts`. The admin page calls `/api/admin/upload`, `/api/admin/upload-screenshot` and `/api/admin/process`, which add `UPLOAD_SECRET` on the server, so the key never reaches a browser
- **Chat**: `/api/chat` takes a recording `id` and reads its transcript from R2; it never takes a transcript or prompt from the browser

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
    [id].ts                 # Video page + screenshot editor (content-negotiated, admin controls via CF Access)
    video/[id].ts           # Video stream endpoint (range requests)
    admin.ts                # Admin dashboard
    edit/
      [id].ts               # Standalone screenshot editor
      video/[id].ts         # Video editor (drag-to-select timeline cutting, waveform, frame thumbnails, ffmpeg.wasm export)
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
        save-video.ts       # Save edited video as new version (never overwrites original)
        revert-video.ts     # Switch active video version
        delete.ts           # Admin delete (all versions + original + metadata)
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
- Videos: `{id}.webm` or `{id}.mp4` (original, never overwritten after upload)
- Video edits: `{id}_edit_{timestamp}.{ext}` (each edit saved as separate file)
- Screenshots: `{id}.png`
- Metadata: `{id}.json` (transcript, summary, scenes, keyframes, version history)

### Video Versioning

Editing a video never overwrites the original. Each edit is saved as `{id}_edit_{unix_timestamp}.{ext}`.

Metadata JSON tracks versions:
```json
{
  "activeVersion": "edit_1739000000",
  "versions": [
    { "key": "original", "date": "...", "size": 22900000 },
    { "key": "edit_1739000000", "date": "...", "size": 3800000 }
  ]
}
```

- `activeVersion`: `null`/missing = serve original. Otherwise the version key suffix
- `video/[id].ts` reads `activeVersion` from metadata to serve the correct file. Supports `?version=original` and `?version=edit_xxx` query params
- `api/admin/revert-video.ts`: POST `{ id, version }` — switches active version without copying files
- `api/admin/delete.ts`: Deletes all versioned files + original + metadata
- Admin users see a "Versions" panel on the video page to switch between versions

### Server-Side AI Processing (`api/process.ts`)

POST `/api/process` with `{ id, force?, classifyOnly? }` — auth via `UPLOAD_SECRET` Bearer token.

**Videos:** Groq Whisper transcription → title generation → summary generation → scene detection → topic classification → write metadata JSON to R2

**Screenshots:** Gemini Flash vision model → title + description → topic classification

**Limits:**
- Groq Whisper has a **25MB file size limit**. Videos exceeding this skip transcription and store a `processingNote` in metadata explaining why. Users can trim the video first, then reprocess.
- `meta.filename` may be undefined if processing fails — always use `meta.filename || id` as fallback in templates

**Required env vars:**
- `UPLOAD_SECRET` - Auth token
- `GROQ_API_KEY` - Groq Whisper transcription
- `OPENROUTER` - OpenRouter API key for title/summary/scene generation

## Deploy

Deployment is automatic via GitHub Actions. Push to `master` to deploy:

```bash
git push origin master
```

The workflow (`.github/workflows/deploy.yml`) uses `cloudflare/wrangler-action@v3` to deploy to Cloudflare Pages automatically, after `.github/workflows/checks.yml` passes. That check also runs on every PR:

```bash
cd pages && npm ci && npm run typecheck && npm test && npm run build
```

Deploy uses the `wrangler` pinned in `pages/package.json`.

The type check is strict and covers `functions/`; tests live in `pages/test/` and use a fake R2 bucket.

Every push and PR runs `.github/workflows/gitleaks.yml` (gitleaks + trufflehog on the new commits), plus a full scan of every branch each Monday. Known placeholders go in `.gitleaks.toml` `[allowlist]`.

**Preview URLs** (like `fc500eb8.screencast2.pages.dev`) are temporary — use `screencast2.com` for production.

## Multi-Session Build Coordination

**When multiple Claude sessions are working simultaneously:**

1. **Worker Sessions**: Pick ticket → move to Doing → implement → move to Build → add comment. **DO NOT deploy.**
2. **Build Coordinator Session**: Monitor Build section → git pull → bump version → commit → push to master (GitHub Actions auto-deploys) → move to Done.

## Per-Project API Keys (External Uploads)

Other projects/services can upload images/videos to screencast2 using per-project API keys. Each key is a unique `sc2_live_` token that can be individually revoked.

### Management UI

Visit **https://screencast2.com/api-keys** (protected by Cloudflare Access) to:
- View all keys with status, created date, and last use
- Create new keys with a project name
- Revoke existing keys
- Copy new keys to clipboard (shown only once)

### How It Works

- **Storage**: Keys are stored SHA-256 hashed in R2 at `_api-keys.json` (never plaintext).
- **Auth**: The upload endpoints (`/api/upload-screenshot`, `/api/upload`) accept **either** the shared `UPLOAD_SECRET` (internal use) **or** a valid per-project API key.
- **Attribution**: Uploads made with an API key get `source: "<project-name>"` written into the metadata JSON, so the dashboard can show which project uploaded what.
- **ID safety**: API key uploads that collide with an existing object ID get a fresh random ID generated automatically.

### Manage Keys via CLI

```bash
SC2_UPLOAD_SECRET=xxx bun run scripts/manage-api-keys.ts list
SC2_UPLOAD_SECRET=xxx bun run scripts/manage-api-keys.ts create my-project
SC2_UPLOAD_SECRET=xxx bun run scripts/manage-api-keys.ts revoke my-project
```

### Manage Keys via API

Protected by UPLOAD_SECRET Bearer:
```bash
# List keys
curl -H "Authorization: Bearer xxx" https://screencast2.com/api/admin/api-keys

# Create
curl -X POST -H "Authorization: Bearer xxx" -H "Content-Type: application/json" \
  -d '{"action":"create","project":"my-app"}' https://screencast2.com/api/admin/api-keys

# Revoke
curl -X POST -H "Authorization: Bearer xxx" -H "Content-Type: application/json" \
  -d '{"action":"revoke","project":"my-app"}' https://screencast2.com/api/admin/api-keys
```

### Client Usage

Any HTTP client can upload images:
```bash
curl -X POST https://screencast2.com/api/upload-screenshot \
  -H "Authorization: Bearer sc2_live_xxx" \
  -F "screenshot=@image.png"
```
Returns `{ success: true, url: "https://screencast2.com/{id}.png", id }`.

### Key Format

Keys follow the format `sc2_live_` plus 32 random hex chars (128 bits of entropy). Example: `sc2_live_a1b2c3d4e5f6...`

### Implementation

- `pages/functions/_api-keys.ts` — Shared auth module (hash, validate, create, revoke, list)
- `pages/functions/api-keys.ts` — Web UI for key management (CF Access auth)
- `pages/functions/api/upload-screenshot.ts` — Accepts API keys, records attribution, ID collision safety
- `pages/functions/api/upload.ts` — Same for video file uploads
- `pages/functions/api/admin/api-keys.ts` — Admin CRUD endpoints (UPLOAD_SECRET auth)
- `scripts/manage-api-keys.ts` — CLI wrapper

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
