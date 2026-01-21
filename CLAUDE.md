# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Version Management

**Current Version:** 0.1.16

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

After successful build, run `/swap` to install the new version.

Do NOT suggest `cargo build` or `cargo check` - Rust is not installed locally.

## Architecture

**Tauri 2.x desktop app**: Rust backend + React frontend

```
src/
  App.tsx           # Main UI, recording logic, all views (single-file React app)
  main.tsx          # React entry point

src-tauri/
  src/lib.rs        # Rust backend: tray menu, hotkeys, file operations, commands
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

### Recording Flow

1. `getDisplayMedia()` captures screen + optional mic audio
2. `MediaRecorder` encodes to WebM (AV1/VP9) or MP4 (H.264)
3. On stop: blob saved via download, metadata stored in localStorage
4. Optional: FFmpeg remux for seeking support (if installed)

### Video Sharing (Cloudflare R2)

- Videos uploaded to R2 bucket via `pages/functions/api/upload.ts`
- Shared at `screencast2.pages.dev/{id}`
- Metadata (transcript, summary) stored as `{id}.json`

## Key Commands (Rust → React)

| Command | Purpose |
|---------|---------|
| `set_recording_state` | Sync recording state to tray |
| `open_folder` | Explorer with file selected |
| `open_file` | Open video in default player |
| `read_file_bytes` | Read file for upload/transcription |
| `delete_file` | Remove video from disk |
| `fix_video_seeking` | FFmpeg remux for VLC compatibility |

## State Management

- Recording state: `AtomicBool` in Rust + React state
- Video list: localStorage (`sc2-videos`)
- Settings: localStorage (`sc2-codec`, `sc2-bitrate`, `sc2-savelocation`, etc.)
- API keys: localStorage (`sc2-apikey`, `sc2-openrouter`, `sc2-upload-secret`)

## Known Limitations

- WebM files from MediaRecorder lack seeking metadata (Cues)
- VLC can't seek without FFmpeg post-processing
- MP4 codec support varies by browser (Chromium-based only)
