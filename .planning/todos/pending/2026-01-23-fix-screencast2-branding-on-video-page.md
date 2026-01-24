---
created: 2026-01-23T11:50
title: Fix Screencast2 branding on video page
area: ui
files:
  - pages/functions/[id].ts
---

## Problem

On the video page at screencast2.com, the brand name is displayed as "screencast 2" (with a space) but should be "Screencast2" (no space, capitalized).

This is a branding consistency issue that needs to be corrected across the video page UI.

## Solution

Find and update all instances of "screencast 2" to "Screencast2" on the video page template/component. This likely involves updating HTML content or component text.
