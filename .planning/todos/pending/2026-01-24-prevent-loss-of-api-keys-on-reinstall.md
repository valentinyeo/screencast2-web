---
created: 2026-01-24T00:13
title: Prevent loss of API keys and secrets upon reinstall
area: backend
files:
  - src-tauri/src/lib.rs
---

## Problem

When users install a new .exe version of Screencast2, all API keys and secrets stored in localStorage are lost. This includes:
- OpenRouter API key
- Cloudflare upload secret
- Other user configuration data

This creates a poor user experience as they must re-enter all credentials after every update.

## Solution

Move API keys and secrets to persistent storage that survives app reinstalls:

**Option 1: Use Tauri's built-in store plugin**
- Store sensitive data in a JSON file outside the app directory
- Location: `%APPDATA%\Screencast2\config.json` on Windows
- Survives reinstalls since it's in user data directory

**Option 2: Windows Credential Manager**
- Use native Windows credential storage
- More secure but platform-specific

**Option 3: Keep localStorage but persist appdata**
- Store WebView2 user data in `%APPDATA%` instead of app directory
- Check Tauri config for `data_directory` setting

Recommended: Option 1 (Tauri store plugin) for cross-platform compatibility and ease of implementation.
