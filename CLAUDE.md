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

## 📋 Shared Task List

This project uses Claude Code's Task system for multi-session coordination.

**Task List ID:** `5f8ab948-5214-41c0-9e69-83d6ee52992f`

**Start Claude with this task list:**
```bash
CLAUDE_CODE_TASK_LIST_ID=5f8ab948-5214-41c0-9e69-83d6ee52992f claude
```

### Hypertask Board Sync

**Board URL:** https://app.hypertask.ai/share/project?id=29e74e8f-8820-4f19-89e9-6ecd3d7bfd48

Tasks are synced from the Hypertask board. Each task has a `NCAS-X` ID for cross-reference.

**IMPORTANT: Always update ticket status on Hypertask when working:**
1. **Starting work** → Move ticket to 🔧 Doing section
2. **Code complete** → Move ticket to 🔍 Review section
3. **Verified working** → Move ticket to ✅ Done section

Use `hypertask_update_task` with `sectionId` to move tickets between sections.

**Last Sync: 2026-01-29 21:00**

| Hypertask ID | Section | Priority | Description |
|--------------|---------|----------|-------------|
| NCAS-18 | 🔍 Review | - | MCP server for screenshot uploads (v0.1.123) |
| NCAS-17 | 🔍 Review | - | Edited screenshots auto-upload to Cloudflare (v0.1.124) |
| NCAS-16 | ✅ Done | - | ESC key navigation (v0.1.120) |
| NCAS-15 | 📋 Todo | - | Big screenshot detail view (like video page) |
| NCAS-14 | ✅ Done | 🔴 Urgent | Active window screenshot (exclude taskbar) (v0.1.122) |
| NCAS-13 | ✅ Done | 🔴 Urgent | Tray icon red dot when recording (v0.1.53) |
| NCAS-12 | ✅ Done | - | Remove all confirmation toasts (v0.1.116) |
| NCAS-11 | ✅ Done | - | Open app after recording (v0.1.114) |
| NCAS-10 | ✅ Done | 🔴 Urgent | FFmpeg orphan cleanup (v0.1.112-113) |
| NCAS-9 | ✅ Done | - | Ctrl+Alt+D opens editor (was typo - v0.1.106) |
| NCAS-8 | ✅ Done | 🟡 High | Cloudflare admin link (v0.1.116) |
| NCAS-7 | ✅ Done | - | Remove cleanup double popup (v0.1.116) |
| NCAS-6 | ✅ Done | - | Instant screenshot capture (v0.1.117) |
| NCAS-5 | ✅ Done | - | Ctrl+Alt+F copy file (v0.1.106) |
| NCAS-4 | ✅ Done | - | Ctrl+Alt+D editor after screenshot (v0.1.106) |
| NCAS-3 | ✅ Done | - | Softer confirmation sounds (v0.1.106) |
| NCAS-2 | ✅ Done | - | Copy file button per screenshot (v0.1.110) |
| NCAS-1 | ✅ Done | 🔴 Urgent | AI-powered screenshot naming - fixed call stack overflow (v0.1.122) |

**Section Legend:** 📋 Todo | 🔧 Doing | 🔍 Review | ✅ Done

### Hypertask Comments (HTML Format Required)

When adding comments to Hypertask tickets, use **HTML formatting** (not Markdown):

```html
<p><strong>Status:</strong> Fixed in v0.1.124</p>
<p><strong>Changes:</strong></p>
<ul>
  <li>First change</li>
  <li>Second change</li>
</ul>
<p><strong>Testing:</strong> How to verify</p>
```

All Claude sessions on this project will share the same tasks and see real-time updates. Subagents automatically inherit the parent session's task list.

**View tasks:**
```bash
TaskList          # See all tasks
TaskGet <id>      # Get details on task
TaskUpdate <id>   # Mark in_progress or completed
```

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

See `/home/valentin/.claude/CLAUDE.md` for detailed task system documentation.

## Version Management

**Current Version:** 0.1.138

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
     destPath: "C:\\Users\\valen\\AppData\\Local\\Screencast 2\\screencast2.exe"
   })
   ```

This is fully automatic - no manual steps needed!

**DO NOT use base64 encoding or local_write_file for large files - it will crash the session!**

### If running on Windows:

Run `/swap` to replace the exe locally.

---

## Local Helper MCP Reference

**Available when Claude Code runs on VPS (check: `uname -s` returns "Linux")**

| Tool | Purpose |
|------|---------|
| `local_status` | Check if Windows agent is connected |
| `local_gh_run_download` | Download GitHub Actions artifacts (for CI builds) |
| `local_swap_exe` | Stop app, replace exe, restart (use after download) |
| `local_gh_download` | Download GitHub Releases (for tagged versions) |
| `local_read_file` | Read files from Windows |
| `local_list_dir` | List directories on Windows |
| `local_write_file` | Write small text files (NOT for large binaries!) |

**For CI/CD builds, use `local_gh_run_download`. Never base64 encode large files!**

**Allowed paths:**
- `C:\Users\valen\AppData\Local` (Screencast 2 install location)
- `C:\Users\valen\Downloads`
- `C:\Users\valen\Documents\GitHub`

**If not connected:** Tell user to run `local-helper.exe` from `C:\Users\valen\AppData\Local\WindowsBridge\`

## Architecture

**Tauri 2.x desktop app**: Rust backend + React frontend

```
src/
  App.tsx           # Main UI, recording logic, all views (single-file React app)
  main.tsx          # React entry point

src-tauri/
  src/lib.rs        # Rust backend: tray menu, hotkeys, file operations, FFmpeg recording
  tauri.conf.json   # App config, window settings, NSIS installer
  capabilities/     # Plugin permissions (fs, shell, dialog, shortcuts)
  Cargo.toml        # Rust dependencies

pages/              # Cloudflare Pages for video sharing
  functions/        # Serverless functions
    api/upload.ts   # R2 upload endpoint
    [id].ts         # Video page renderer
    video/[id].ts   # Video stream endpoint
```

### Frontend-Backend Communication

- **Tauri commands** in `lib.rs` exposed via `#[tauri::command]` macro
- Called from React using `invoke('command_name', { args })`
- **Events** emitted from Rust with `app.emit("event-name", payload)`
- Listened in React with `listen('event-name', callback)`

### Two Recording Modes

1. **Browser-based** (Ctrl+Shift+R): Uses `getDisplayMedia()` + `MediaRecorder` in React
   - Supports pause/resume, screen picker, mic audio
   - Encodes to WebM (AV1/VP9) or MP4 (H.264)

2. **FFmpeg-based** (Ctrl+Alt+R): Rust spawns FFmpeg process with gdigrab
   - Instant full-screen capture, no picker dialog
   - Smaller files using CRF encoding (H.264 CRF 28, VP9 CRF 35)
   - No pause support, no audio capture currently

### Video Sharing (Cloudflare R2)

- **Cloudflare Account**: Yeo UX (`7865043d9ae730882b77f3d5d670c158`)
- **Production URL**: `screencast2.com/{id}` (custom domain)
- **Fallback URL**: `screencast2.pages.dev/{id}`
- Videos uploaded to R2 bucket via `pages/functions/api/upload.ts`
- Metadata (transcript, summary, keyframes) stored as `{id}.json`
- **Deploy**: `cd pages && CLOUDFLARE_ACCOUNT_ID=7865043d9ae730882b77f3d5d670c158 npx wrangler pages deploy public --project-name screencast2 --branch main`
- **Note**: Wrangler deployment URLs (like `fc500eb8.screencast2.pages.dev`) are temporary preview URLs - use `screencast2.com` for production

## Key Commands (Rust)

| Command | Purpose |
|---------|---------|
| `set_recording_state` | Sync recording state to tray menu |
| `start_ffmpeg_recording` | Start FFmpeg screen capture |
| `stop_ffmpeg_recording` | Stop FFmpeg and return output path |
| `check_ffmpeg` / `install_ffmpeg` | FFmpeg detection and winget install |
| `open_folder` / `open_file` | Explorer/default player operations |
| `read_file_bytes` / `delete_file` | File I/O for uploads |
| `copy_file_to_clipboard` | Windows clipboard (CF_HDROP) for pasting |
| `fix_video_seeking` | FFmpeg remux to add Cues metadata |

## State Management

- Recording state: `AtomicBool` in Rust + React state
- Video list: localStorage (`sc2-videos`)
- Settings: localStorage (`sc2-codec`, `sc2-bitrate`, `sc2-savelocation`, etc.)
- API keys: localStorage (`sc2-apikey`, `sc2-openrouter`, `sc2-upload-secret`)

## Global Hotkeys

- **Ctrl+Shift+R**: Toggle browser-based recording (with screen picker)
- **Ctrl+Alt+R**: Quick full-screen FFmpeg recording (no picker)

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
