# Install Screencast 2 via NSIS Installer

Download and run the latest NSIS installer from GitHub Actions.
Fallback when /swap exe swapping doesn't work.

---

## Steps

1. Download the latest build artifact containing the NSIS installer
2. Execute the installer

## Commands

```powershell
Remove-Item -Recurse -Force "$env:TEMP\sc2-nsis" -ErrorAction SilentlyContinue; gh run download (gh run list -L1 --json databaseId -q '.[0].databaseId' --repo valentinyeo/screencast2-tauri) -D "$env:TEMP\sc2-nsis" --repo valentinyeo/screencast2-tauri; Start-Process (Get-ChildItem "$env:TEMP\sc2-nsis" -Recurse -Filter '*.exe' | Where-Object { $_.Name -like '*setup*' -or $_.Name -like '*installer*' -or $_.Directory.Name -like '*nsis*' } | Select-Object -First 1).FullName
```

Run this command. The NSIS installer will launch for manual installation.
