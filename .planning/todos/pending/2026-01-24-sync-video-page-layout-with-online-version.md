---
created: 2026-01-24T00:20
title: Sync desktop video page layout with online YouTube-style version
area: ui
files:
  - src/App.tsx
  - pages/functions/[id].ts
---

## Problem

The desktop app's video detail view has a different layout than the online video page at screencast2.pages.dev. The layouts should be synchronized for consistency:

**Desired layout (YouTube-style):**
- Big video player on the left side
- Title displayed below the video
- Transcript and action buttons in a right sidebar

**Current state:**
- Desktop app has a different arrangement
- Online page already uses the desired YouTube-style layout
- Need to keep layouts in sync, though online page will have fewer options (since it's anonymous/public)

## Solution

Refactor the desktop app's video detail view in `src/App.tsx` to match the online page layout:

1. Create a two-column layout (main content + sidebar)
2. Main column: video player + title below
3. Right sidebar: transcript, summary, action buttons
4. Extract shared layout components if possible to maintain consistency
5. Online page can hide certain actions (delete, local operations) that don't apply to anonymous viewers

Consider creating a shared CSS/style definition or component structure that both desktop and online versions can reference.
