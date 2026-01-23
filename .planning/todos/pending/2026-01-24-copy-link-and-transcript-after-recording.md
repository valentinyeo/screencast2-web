---
created: 2026-01-24T00:10
title: Copy share link AND transcript to clipboard after recording
area: ui
files:
  - src/App.tsx
---

## Problem

Currently after recording, only the share URL is copied to clipboard. User wants BOTH the share link AND the transcript copied to clipboard after recording ends.

The transcript may take time to generate (transcription is async), so:
1. Copy share link immediately
2. Wait for transcription to complete
3. Copy both link + transcript together
4. Play a confirmation sound when the copy is complete

This way the user knows they can paste the full content (link + transcript) once they hear the confirmation sound.

## Solution

1. After recording stops, copy share URL immediately (already done)
2. Wait for auto-transcription to complete
3. Once transcript is ready, copy formatted text: `{share_url}\n\n{transcript}`
4. Play a distinct "confirmation" sound (different from start/stop sounds) to signal clipboard is ready
5. Consider: should this replace the current clipboard or append? Probably replace with combined content.
