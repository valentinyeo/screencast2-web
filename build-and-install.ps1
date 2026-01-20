# Build and install Screencast 2 (Tauri)
# Run this from PowerShell as Administrator

$ErrorActionPreference = "Stop"

Write-Host "=== Screencast 2 Build Script ===" -ForegroundColor Cyan

# Check for VS Build Tools
$vsWhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
if (-not (Test-Path $vsWhere)) {
    Write-Host "Visual Studio Build Tools not found. Installing..." -ForegroundColor Yellow

    # Download and install Build Tools
    $installerUrl = "https://aka.ms/vs/17/release/vs_BuildTools.exe"
    $installerPath = "$env:TEMP\vs_BuildTools.exe"

    Invoke-WebRequest -Uri $installerUrl -OutFile $installerPath
    Start-Process -FilePath $installerPath -ArgumentList "--quiet", "--wait", "--add", "Microsoft.VisualStudio.Workload.VCTools", "--includeRecommended" -Wait

    Write-Host "Build Tools installed. Please restart PowerShell and run this script again." -ForegroundColor Green
    exit 0
}

# Build the app
Write-Host "Building Tauri app..." -ForegroundColor Cyan
Set-Location $PSScriptRoot
npm run tauri build

if ($LASTEXITCODE -eq 0) {
    Write-Host "Build successful!" -ForegroundColor Green

    # Find the installer
    $installer = Get-ChildItem -Path ".\src-tauri\target\release\bundle\nsis\*.exe" | Select-Object -First 1

    if ($installer) {
        Write-Host "Running installer: $($installer.Name)" -ForegroundColor Cyan
        Start-Process -FilePath $installer.FullName -Wait
    }
} else {
    Write-Host "Build failed!" -ForegroundColor Red
    exit 1
}
