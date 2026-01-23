---
created: 2026-01-23T21:08
title: Add action icons to video list overview page
area: ui
files:
  - src/App.tsx
---

## Problem

Currently, to access video actions (Open File, Copy File, Share to Cloudflare, Delete), users must click into the detail view. This adds unnecessary friction for common actions.

The overview/list page only shows:
- Thumbnail with duration
- Filename
- Date and file size
- X button to delete

Users want quick access to actions directly from the list without navigating to the detail view.

## Solution

Add icon buttons to each video row in the list view:
1. Open File icon
2. Copy File icon
3. Copy Transcription icon (new - copies transcript text to clipboard)
4. Share to Cloudflare icon
5. Delete icon (already exists as X)

Also: Replace the "Transcribe" button with "Copy Transcription" since auto-transcription will happen automatically (see related todo). The transcribe action becomes implicit, copy becomes the explicit user action.
