---
allowed-tools: Bash
description: Swap the Screencast 2 exe with the latest build from GitHub Actions
---

# Swap Screencast 2 Exe

Download the latest build artifact and replace the running exe.

## Pre-swap Checklist (MUST have done before committing)

When making changes, ALL version files must be updated in sync:
1. `src-tauri/tauri.conf.json` - `version`
2. `src-tauri/Cargo.toml` - `version`
3. `package.json` - `version`
4. `CLAUDE.md` - `Current Version`
5. `CHANGELOG.md` - Add new version entry
6. `src/App.tsx` - Update `CHANGELOG` constant

## Swap Command

Always downloads the latest build and installs it (force swap).

```powershell
powershell -Command "Stop-Process -Name 'Screencast 2' -Force -ErrorAction SilentlyContinue; Stop-Process -Name 'screencast2' -Force -ErrorAction SilentlyContinue; Start-Sleep 1; Remove-Item -Recurse -Force 'C:\Users\valen\Documents\GitHub\screencast2-tauri\build-output' -ErrorAction SilentlyContinue; gh run download (gh run list -L1 --json databaseId -q '.[0].databaseId') -n windows-build -D 'C:\Users\valen\Documents\GitHub\screencast2-tauri\build-output'; Copy-Item -Force 'C:\Users\valen\Documents\GitHub\screencast2-tauri\build-output\screencast2.exe' 'C:\Users\valen\AppData\Local\Programs\Screencast 2\Screencast 2.exe'; Start-Process 'C:\Users\valen\AppData\Local\Programs\Screencast 2\Screencast 2.exe'; Write-Host 'Swapped and started Screencast 2'"
```
