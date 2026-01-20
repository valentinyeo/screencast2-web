# Screencast 2 - Development Instructions

## Version Management

When making releases:

1. **Update version in these files:**
   - `src-tauri/Cargo.toml` - `version = "x.y.z"`
   - `src-tauri/tauri.conf.json` - `"version": "x.y.z"`
   - `package.json` - `"version": "x.y.z"`

2. **Update CHANGELOG.md** with:
   - New version header with date
   - Added/Changed/Fixed/Removed sections as appropriate
   - Keep entries concise and user-focused

3. **Commit message format:**
   ```
   chore: release v0.2.0
   ```

## Build Process

- Builds run via GitHub Actions on push to master
- Artifacts: NSIS installer (`Screencast 2_x.y.z_x64-setup.exe`)
- Download from: `gh run download <run-id> --dir build-output`

## Key Files

- `src/App.tsx` - Main React UI and recording logic
- `src-tauri/src/lib.rs` - Rust backend (tray, hotkeys, commands)
- `src-tauri/tauri.conf.json` - Tauri/NSIS configuration
- `src-tauri/capabilities/default.json` - Plugin permissions

## Features to Maintain

- Single instance lock (file lock in temp dir)
- X button minimizes to tray (not close)
- Global hotkey Ctrl+Shift+R
- AV1 encoding with VP9 fallback
