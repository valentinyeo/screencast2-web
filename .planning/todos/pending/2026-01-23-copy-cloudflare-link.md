---
created: 2026-01-23T23:35
title: Add copy Cloudflare link button to video list
area: ui
files:
  - src/App.tsx
---

## Problem

In the video list overview, there's no quick way to copy the Cloudflare share URL (screencast2.com link) to clipboard. Users have to go into detail view to get the link.

## Solution

Add a "Copy Link" action icon to each video item in the list (next to Open, Copy File, Share, Delete). Only show for videos that have been shared to Cloudflare.
