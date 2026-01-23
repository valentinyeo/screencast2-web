---
created: 2026-01-23T23:35
title: Copy share URL to clipboard immediately after recording
area: ui
files:
  - src/App.tsx
---

## Problem

After recording ends, users want to immediately paste the share URL (screencast2.com/xxx) somewhere, but have to wait for upload to complete before they can get the URL.

## Solution

1. Generate the video ID immediately when recording stops (before upload)
2. Copy the URL (screencast2.com/{id}) to clipboard right away
3. Then start the upload in background
4. The URL will work once upload completes

This gives users instant access to the URL they can paste while upload is still happening.
