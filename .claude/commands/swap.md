---
allowed-tools: Bash, mcp__local-helper__local_status, mcp__local-helper__local_write_file, mcp__local-helper__local_read_file, mcp__local-helper__local_list_dir
description: Swap Screencast 2 with latest GitHub Actions build
---

# Swap Screencast 2 Exe

Download the latest build artifact from GitHub Actions and install it.

---

## First: Detect Platform

Run `uname -s` to check where Claude Code is running:
- **Linux** → You're on the VPS, use **Method A** (local-helper MCP)
- **MINGW/MSYS/Windows** → You're on Windows, use **Method B** (direct)

---

## Method A: VPS → Windows (via local-helper MCP)

### 1. Check Windows agent is connected

```
Use mcp__local-helper__local_status to verify Windows is connected
```

If not connected, tell user to run `local-helper.exe` on Windows.

### 2. Download latest build artifact on VPS

```bash
cd ~/projects/screencast2
rm -rf /tmp/sc2-build
gh run download $(gh run list -L1 --json databaseId -q '.[0].databaseId' --repo valentinyeo/screencast2-tauri) -D /tmp/sc2-build --repo valentinyeo/screencast2-tauri
```

### 3. Push exe to Windows

```
Use mcp__local-helper__local_write_file to push the exe:
- Read /tmp/sc2-build/windows-build/screencast2.exe as base64
- Write to C:\Users\valen\Downloads\screencast2.exe (staging location)
```

### 4. Notify user

Tell the user:
1. New build is at `C:\Users\valen\Downloads\screencast2.exe`
2. Close the running Screencast 2 (right-click tray icon → Exit)
3. Copy the new exe to `C:\Users\valen\AppData\Local\Screencast 2\`
4. Start the app

Or give them this PowerShell one-liner:
```powershell
Stop-Process -Name 'Screencast 2' -Force -ErrorAction SilentlyContinue; Stop-Process -Name 'screencast2' -Force -ErrorAction SilentlyContinue; Start-Sleep 1; Copy-Item -Force 'C:\Users\valen\Downloads\screencast2.exe' 'C:\Users\valen\AppData\Local\Screencast 2\screencast2.exe'; Start-Process 'C:\Users\valen\AppData\Local\Screencast 2\screencast2.exe'
```

---

## Method B: Direct on Windows

Run this PowerShell command directly:

```powershell
Stop-Process -Name 'Screencast 2' -Force -ErrorAction SilentlyContinue; Stop-Process -Name 'screencast2' -Force -ErrorAction SilentlyContinue; Start-Sleep 1; Remove-Item -Recurse -Force 'C:\Users\valen\Documents\GitHub\screencast2-tauri\build-output' -ErrorAction SilentlyContinue; gh run download (gh run list -L1 --json databaseId -q '.[0].databaseId' --repo valentinyeo/screencast2-tauri) -D 'C:\Users\valen\Documents\GitHub\screencast2-tauri\build-output' --repo valentinyeo/screencast2-tauri; Copy-Item -Force 'C:\Users\valen\Documents\GitHub\screencast2-tauri\build-output\windows-build\screencast2.exe' 'C:\Users\valen\AppData\Local\Screencast 2\screencast2.exe'; Start-Process 'C:\Users\valen\AppData\Local\Screencast 2\screencast2.exe'; Write-Host 'Swapped and started Screencast 2'
```

This will:
1. Stop the running app
2. Download the latest build artifact
3. Replace the exe
4. Restart the app
