---
created: 2026-01-23T22:15
title: Minimize app when starting to record
area: ui
files:
  - src/App.tsx
---

## Problem

When starting a recording, the app window stays visible and can get in the way of the content being recorded. Users need to manually minimize it after hitting record.

## Solution

Auto-minimize (or hide to tray) the main window when recording starts:
1. Browser-based recording: minimize after screen picker selection confirms
2. FFmpeg recording: minimize immediately when Ctrl+Alt+R triggers

Consider:
- Should it restore automatically when recording stops?
- Or stay minimized until user explicitly shows it?
