---
created: 2026-01-23T11:46
title: Normalize design across web and desktop interfaces
area: ui
files:
  - src/index.html
  - src/styles.css
---

## Problem

The web interface and desktop app (main screen + settings) have inconsistent visual design. User wants everything to match the Vercel-like dark theme currently used on the web interface for a cohesive look and feel.

## Solution

Update desktop app CSS (src/styles.css) to match the web interface design system:
- Colors, spacing, typography
- Button styles and form elements
- Dark theme palette consistency
- Overall visual hierarchy

May need to extract shared design tokens or create a unified stylesheet that both web and desktop can reference.
