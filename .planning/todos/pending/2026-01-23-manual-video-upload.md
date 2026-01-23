---
created: 2026-01-23T23:15
title: Add manual video upload button
area: ui
files:
  - src/App.tsx
---

## Problem

Users want to upload existing video files (not recorded through the app) so they can be transcribed and shared via the Cloudflare page.

## Solution

1. Add "Upload Video" button to the main or videos view
2. Open file picker for video files (.mp4, .webm, etc.)
3. Add selected video to the videos list
4. Trigger transcription and allow sharing to Cloudflare
