---
allowed-tools: Bash
description: Swap Screencast 2 with latest GitHub Actions build
---

# Swap Screencast 2 Exe

Download the latest build artifact from GitHub Actions and replace the running exe.

## Swap Command

```powershell
powershell -Command "Stop-Process -Name 'Screencast 2' -Force -ErrorAction SilentlyContinue; Stop-Process -Name 'screencast2' -Force -ErrorAction SilentlyContinue; Start-Sleep 1; Remove-Item -Recurse -Force 'C:\Users\valen\Documents\GitHub\screencast2-tauri\build-output' -ErrorAction SilentlyContinue; gh run download (gh run list -L1 --json databaseId -q '.[0].databaseId' --repo valentinyeo/screencast2-tauri) -D 'C:\Users\valen\Documents\GitHub\screencast2-tauri\build-output' --repo valentinyeo/screencast2-tauri; Copy-Item -Force 'C:\Users\valen\Documents\GitHub\screencast2-tauri\build-output\windows-build\screencast2.exe' 'C:\Users\valen\AppData\Local\Screencast 2\screencast2.exe'; Start-Process 'C:\Users\valen\AppData\Local\Screencast 2\screencast2.exe'; Write-Host 'Swapped and started Screencast 2'"
```
