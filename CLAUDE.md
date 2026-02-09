# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Core Principles

**This app prioritizes: SPEED > LATENCY > SMALL FILE SIZES > QUALITY**

- Instant recording start (no loading, no dialogs)
- Smallest possible file sizes - always choose aggressive compression
- Low latency over high quality
- Voice intelligibility over audio fidelity
- Readable screencasts over pristine video

### Encoding Guidelines

When changing encoding settings, always start with the **most aggressive** (smallest files):
- **VP9 CRF**: Use 45-50 for screencasts (higher = smaller, 50 is very aggressive)
- **Audio (Opus)**: Use 16-24kbps for voice (phone call quality is fine)
- **Audio (AAC)**: Use 32-48kbps minimum
- Only increase quality if users report specific issues

## 🎨 Design System

**All UI must follow the Vercel/Geist design guidelines documented in `STYLEGUIDE.md`.**

Key points:
- Use theme tokens from `createThemedStyles()` - never hardcode colors
- Dark theme: pure black (#000) background, #0a0a0a for surfaces
- Buttons: 6px radius, 8px/16px padding, 13px font
- Active tabs: white underline or accent (#0070f3), NOT blue background
- Transitions: 200ms for color/border changes
- Spacing: multiples of 4px (8, 12, 16, 24, 32)

See `STYLEGUIDE.md` for complete component patterns, color values, and examples.

## 📋 Task Management (Hypertask)

**Board URL:** https://app.hypertask.ai/share/project?id=29e74e8f-8820-4f19-89e9-6ecd3d7bfd48

**Project ID:** 1407

**⛔ ALWAYS update ticket status on Hypertask when working:**
1. **BEFORE writing any code** → Move ticket to 🔧 Doing FIRST
2. **Code complete** → Move ticket to 🔍 Review section
3. **Verified working** → Move ticket to ✅ Done section

**Moving to Doing is mandatory** - it prevents duplicate work across sessions.

Use `hypertask_update_task` with `sectionId` to move tickets between sections.

### Task Naming Conventions

**ALL tasks MUST have a prefix indicating which part of the app they affect.**

Use granular prefixes to make it clear where the work happens:

**Frontend (Desktop App):**
- `DESKTOP/RECORDING` - Recording logic (start/stop, browser-based, FFmpeg)
- `DESKTOP/SCREENSHOT` - Screenshot capture functionality
- `DESKTOP/VIDEO-LIST` - Video list view and management
- `DESKTOP/VIDEO-DETAIL` - Individual video detail page
- `DESKTOP/SETTINGS` - Settings screen and preferences
- `DESKTOP/UPLOAD` - Upload logic and progress
- `DESKTOP/TRAY` - System tray menu and icons
- `DESKTOP/UI` - General UI/UX improvements

**Backend (Rust):**
- `BACKEND/RECORDING` - FFmpeg recording, audio/video capture
- `BACKEND/HOTKEYS` - Global keyboard shortcuts
- `BACKEND/FILES` - File I/O operations
- `BACKEND/TRAY` - Tray menu state and icons
- `BACKEND/FFMPEG` - FFmpeg integration

**Website (Cloudflare Pages):**
- `WEBSITE/VIDEO-PAGE` - Public video viewing page
- `WEBSITE/ADMIN` - Admin dashboard
- `WEBSITE/EMBED` - oEmbed and embedding features

**API (Cloudflare Functions):**
- `API/UPLOAD` - R2 upload endpoint
- `API/STREAMING` - Video streaming logic
- `API/METADATA` - Metadata storage/retrieval

**Examples:**
- ✅ `DESKTOP/VIDEO-LIST: Add cleanup button for Cloudflare videos`
- ✅ `BACKEND/RECORDING: Fix audio quality settings`
- ✅ `WEBSITE/VIDEO-PAGE: Add keyframes timeline`
- ❌ `Add cleanup button` (too vague)
- ❌ `DESKTOP: Fix bug` (not granular enough)

## Multi-Session Build Coordination

**When multiple Claude sessions are working on this project simultaneously:**

### The Problem
Multiple sessions editing code + pushing = version conflicts and broken builds.

### The Solution: One Build Coordinator

1. **Worker Sessions** (most sessions):
   - Work on assigned Hypertask tickets
   - Move tickets to 🔧 Doing when starting
   - Move tickets to 🔍 Review when code complete
   - **DO NOT push to GitHub** - just stage/commit locally if needed
   - Add detailed HTML comment to ticket explaining what was done

2. **Build Coordinator Session** (one session takes this role):
   - Monitors Hypertask for tickets in Review
   - When ready to build:
     1. Run `git pull` to get all changes
     2. Bump version in ALL 6 files (see Version Management below)
     3. Commit with format: `v0.1.X: Combined description of all Review tickets`
     4. Push to GitHub → triggers GitHub Actions build
     5. Wait for build to complete
     6. Deploy to Windows via Local Helper MCP
     7. Move all Review tickets to Done with version number in comment

### Coordination via Hypertask

Use ticket comments to coordinate:
- **Worker**: "Code complete, ready for build" → moves to Review
- **Build Coordinator**: "Building v0.1.X with this ticket" → starts build
- **Build Coordinator**: "Deployed v0.1.X to Windows" → moves to Done

### Before Pushing - Checklist

```
✓ All other sessions have moved their work to Review (not Doing)
✓ git pull shows no conflicts
✓ Version bumped in ALL 6 files
✓ CHANGELOG.md updated
✓ No other build currently running (check: gh run list -L 1)
```

## Version Management

**Current Version:** 0.1.182

**CRITICAL: Bump version before EVERY push!**

Files to update (ALL must be in sync):
1. `src-tauri/Cargo.toml` - `version = "x.y.z"`
2. `src-tauri/tauri.conf.json` - `"version": "x.y.z"`
3. `package.json` - `"version": "x.y.z"`
4. `CHANGELOG.md` - Add new version entry
5. `CLAUDE.md` - Update "Current Version" above
6. `src/App.tsx` - Add entry to `CHANGELOG` array at top

Use semantic versioning: `0.1.X` where X increments for each change.

## Build Process

**Builds run via GitHub Actions only. No local Rust environment.**

```bash
# Trigger build
git add . && git commit -m "v0.1.X: description" && git push

# Watch build progress
gh run watch
```

Do NOT suggest `cargo build` or `cargo check` - Rust is not installed locally.

## Hot Reload After Build (CRITICAL)

**After EVERY successful GitHub Actions build, you MUST push the new exe to Windows:**

### If running on VPS (Linux):

1. Check connection: `mcp__local-helper__local_status`
2. Get the run ID: `gh run list -L 1 --repo valentinyeo/screencast2`
3. Download artifacts to Windows:
   ```
   mcp__local-helper__local_gh_run_download({
     repo: "valentinyeo/screencast2",
     runId: "<run-id>",
     path: "C:\\Users\\valen\\Downloads\\sc2-build"
   })
   ```
4. Swap the exe (stop, replace, restart):
   ```
   mcp__local-helper__local_swap_exe({
     processName: "screencast2",
     sourcePath: "C:\\Users\\valen\\Downloads\\sc2-build\\windows-build\\screencast2.exe",
     destPath: "C:\\Users\\valen\\AppData\\Local\\Screencast2\\screencast2.exe"
   })
   ```

**IMPORTANT:** The exe filename is `screencast2.exe` (lowercase, no space) - NOT `Screencast 2.exe`!

This is fully automatic - no manual steps needed!

**DO NOT use base64 encoding or local_write_file for large files - it will crash the session!**

### If running on Windows:

Run `/swap` to replace the exe locally.

---

## Windows MCP Reference

**Available when Claude Code runs on VPS (check: `uname -s` returns "Linux")**

Windows MCP (Model Context Protocol) allows remote control of the Windows laptop from VPS Claude sessions.

**MCP tool prefix:** `mcp__local-helper__*` (all tools prefixed with this)

| Tool | Purpose |
|------|---------|
| `local_status` | Check if Windows MCP is connected |
| `local_gh_run_download` | Download GitHub Actions artifacts (for CI builds) |
| `local_swap_exe` | Stop app, replace exe, restart (use after download) |
| `local_gh_download` | Download GitHub Releases (for tagged versions) |
| `local_read_file` | Read files from Windows (use `tail` param for logs!) |
| `local_list_dir` | List directories on Windows |
| `local_write_file` | Write small text files (NOT for large binaries!) |
| `local_get_app_info` | Get app version, status, and recent logs |
| `local_start_app` | Launch configured Windows apps remotely |

**For CI/CD builds, use `local_gh_run_download`. Never base64 encode large files!**

**Allowed paths:**
- `C:\Users\valen\AppData\Local` (Screencast2 install location)
- `C:\Users\valen\Downloads`
- `C:\Users\valen\Documents\GitHub`
- `C:\Users\valen\.screencast2` (logs)

**If not connected:** Tell user to launch VPS Manager from the system tray

## Architecture

**Two-part system**: Go desktop app (Windows) + Cloudflare Pages website

### Desktop App (Go) — `../screencast2-go/`

**IMPORTANT: The Tauri/Rust app is archived. The desktop app is now a Go app in a separate repo.**

- **Repo**: `/home/valentin/projects/screencast2-go/`
- **Version**: 1.0.0
- **Language**: Go with Fyne systray, golang.design/x/hotkey
- **Builds**: `build.ps1` on Windows (Go must be installed locally)

```
screencast2-go/
  main.go           # Entry point: systray, hotkey registration, menu handlers
  version.go        # Version constant
  capture/
    screenshot.go   # Screen capture (GDI), save, upload, open browser
    clipboard.go    # Copy image to Windows clipboard
    window.go       # Active window capture
    region.go       # Region selection (planned)
  upload/
    uploader.go     # HTTP multipart upload to Cloudflare R2
    id.go           # Random ID generation
  recorder/         # FFmpeg screen recording
  browser/
    browser.go      # Open URL in default browser (cmd /c start)
  config/           # YAML config loader (~/.screencast2-go/config.yaml)
```

**Hotkeys**: Ctrl+Alt+S (screenshot), Ctrl+Alt+W (window), Ctrl+Alt+R (recording), Ctrl+Alt+F (clipboard)

**Screenshot flow**: Capture → save temp PNG → upload to `/api/upload-screenshot` → get URL → copy to clipboard → open in browser

### Website (Cloudflare Pages) — `pages/`

```
pages/              # Cloudflare Pages for video/screenshot sharing
  functions/        # Serverless functions (Cloudflare Workers)
    [id].ts         # Video page + screenshot editor (content-negotiated)
    video/[id].ts   # Video stream endpoint
    api/
      upload.ts           # Video upload to R2
      upload-screenshot.ts # Screenshot upload to R2
      admin/
        save-screenshot.ts # Save annotated screenshot back to R2
    edit/[id].ts    # Standalone screenshot editor (legacy)
    admin.ts        # Admin dashboard
```

### Screenshot URL Content Negotiation

`screencast2.com/{id}.png` serves different content based on the requester:
- **Browser navigation** (`Sec-Fetch-Dest: document`) → HTML page with annotation widget (pen icon, arrow/rect/crop tools)
- **Everything else** (curl, AI tools, `<img>` tags) → raw PNG file

This means the same URL works for both humans (editor) and machines (raw image).

### Video Sharing (Cloudflare R2)

- **Cloudflare Account**: Yeo UX (`7865043d9ae730882b77f3d5d670c158`)
- **Production URL**: `screencast2.com/{id}` (custom domain)
- **Fallback URL**: `screencast2.pages.dev/{id}`
- Videos uploaded to R2 bucket via `pages/functions/api/upload.ts`
- Metadata (transcript, summary, keyframes) stored as `{id}.json`
- **Deploy**: `cd pages && CLOUDFLARE_ACCOUNT_ID=7865043d9ae730882b77f3d5d670c158 npx wrangler pages deploy public --project-name screencast2 --branch main`
- **Note**: Wrangler deployment URLs (like `fc500eb8.screencast2.pages.dev`) are temporary preview URLs - use `screencast2.com` for production

## Global Hotkeys (Go app)

- **Ctrl+Alt+S**: Full screen screenshot (upload + open in browser)
- **Ctrl+Alt+W**: Active window screenshot
- **Ctrl+Alt+R**: Start/stop FFmpeg recording
- **Ctrl+Alt+F**: Screenshot to clipboard (no upload)

## State Management

- Go app config: `~/.screencast2-go/config.yaml` (upload secret, API URL, output dir)
- Website state: Cloudflare R2 (videos, screenshots, metadata JSON)

## Screencast2 MCP Server

An MCP server is available to upload screenshots from Claude Code directly to Cloudflare R2.

**Location:** `/home/valentin/projects/screencast2/mcp-server/`

**Configuration (in `~/.mcp.json`):**
```json
{
  "mcpServers": {
    "screencast2": {
      "command": "/home/valentin/.bun/bin/bun",
      "args": ["run", "/home/valentin/projects/screencast2/mcp-server/src/index.ts"],
      "env": {
        "SC2_UPLOAD_SECRET": "your-upload-secret-here"
      }
    }
  }
}
```

**Get the upload secret from:**
- Screencast2 desktop app: Settings > Upload Secret
- Cloudflare Pages dashboard: screencast2 project > Settings > Environment Variables > UPLOAD_SECRET

**Available MCP Tools:**
| Tool | Description |
|------|-------------|
| `upload_screenshot` | Upload an image file to R2 and get a public URL |
| `upload_screenshot_base64` | Upload base64-encoded image data |
| `list_screenshots` | List all screenshots in R2 |
| `delete_screenshot` | Delete a screenshot from R2 |
| `get_screenshot_url` | Get the public URL for a screenshot ID |

**Usage example:**
```
Claude, upload the screenshot at /home/valentin/screenshots/example.png
```

## Known Limitations

- WebM files from MediaRecorder lack seeking metadata (Cues) - FFmpeg remux fixes this
- FFmpeg recording captures microphone audio only (no system audio without virtual audio cable)
- MP4 codec support varies by browser (Chromium-based only)
