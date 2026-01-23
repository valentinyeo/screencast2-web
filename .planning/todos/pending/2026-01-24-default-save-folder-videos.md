---
created: 2026-01-24T00:12
title: Change default save folder to Videos/Screencast2
area: backend
files:
  - src/App.tsx
  - src-tauri/src/lib.rs
---

## Problem

Currently the default save location for recordings is the Downloads folder. User wants recordings saved to `Videos/Screencast2` by default instead.

## Solution

1. Change the default save location from Downloads to Videos/Screencast2
2. Create the folder if it doesn't exist on first recording
3. Update anywhere that references the default path
