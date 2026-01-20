# Screencast 2 - Development Instructions

## ⚠️ CRITICAL - VERSION BUMPING REQUIRED FOR EVERY BUILD ⚠️

**ALWAYS bump the version number before pushing ANY change!**

Files to update (ALL must be in sync):
1. `src-tauri/Cargo.toml` - `version = "x.y.z"`
2. `src-tauri/tauri.conf.json` - `"version": "x.y.z"`
3. `package.json` - `"version": "x.y.z"`
4. `CHANGELOG.md` - Add new version entry at the top with today's date and changes
5. `CLAUDE.md` - Update "Current Version" below

Use semantic versioning: `0.1.X` where X increments for each change.

**Current Version:** 0.1.1

---

## ⚠️ AFTER EVERY BUILD - SWAP EXE DIRECTLY ⚠️

**DO NOT use the NSIS installer - direct exe replacement is faster!**

```bash
# 1. Download the artifact
gh run download <run-id> --dir build-output

# 2. Kill the running app, replace exe, and restart
cmd /c "taskkill /IM screencast2.exe /F 2>nul & taskkill /IM \"Screencast 2.exe\" /F 2>nul & copy /Y \"C:\Users\valen\Documents\GitHub\screencast2-tauri\build-output\windows-build\screencast2.exe\" \"C:\Users\valen\AppData\Local\Programs\Screencast 2\Screencast 2.exe\" & start \"\" \"C:\Users\valen\AppData\Local\Programs\Screencast 2\Screencast 2.exe\""
```

---

## Build Process

**IMPORTANT: Builds run via GitHub Actions only. No local Rust environment.**

- Do NOT suggest `cargo build` or `cargo check` - Rust is not installed locally
- Always push to GitHub and let the CI build

```bash
git add . && git commit -m "message" && git push   # Triggers Build workflow
gh run watch                                        # Watch the build progress
```

## Key Files

- `src/App.tsx` - Main React UI and recording logic
- `src-tauri/src/lib.rs` - Rust backend (tray, hotkeys, commands)
- `src-tauri/tauri.conf.json` - Tauri/NSIS configuration
- `src-tauri/capabilities/default.json` - Plugin permissions

## Features

- **AV1 encoding** with VP9 fallback for small file sizes
- **System tray** with menu (Start/Stop, Show Window, Settings, Restart, Quit)
- **Global hotkey** Ctrl+Shift+R to toggle recording
- **X button minimizes to tray** (not close)
- **Single instance lock** via file lock
- **Auto-open folder** after recording saves

## Architecture

**Tauri 2.x app**: Rust backend + React frontend

### Recording Flow
1. User clicks Record or presses Ctrl+Shift+R
2. getDisplayMedia() captures screen + audio
3. MediaRecorder encodes to WebM with AV1/VP9
4. On stop: save to Downloads, open folder

### Known Limitations
- WebM files from MediaRecorder lack seeking metadata (Cues)
- VLC can't seek in recordings - future: add FFmpeg post-processing
