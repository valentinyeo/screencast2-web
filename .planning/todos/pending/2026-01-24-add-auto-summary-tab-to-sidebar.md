---
created: 2026-01-24T00:35
title: Add auto-generated summary tab to right sidebar
area: ui
files:
  - src/App.tsx
  - pages/functions/[id].ts
---

## Problem

The video detail view needs a "Summary" tab in the right sidebar that auto-generates a concise summary of the video content. This should be the first tab users see, giving them a quick overview before diving into the full transcript.

Currently, the sidebar shows transcript and options, but there's no quick summary view.

## Solution

Add a new "Summary" tab as the first tab in the right sidebar that:

1. **Auto-generates on upload/transcription** - When a video is transcribed, also generate a summary
2. **Appears as first tab** - Summary tab should be the default view (before Transcript)
3. **Uses specific formatting prompt** to ensure brevity and scannability:
   - Format as HTML (no markdown, no ```html blocks)
   - Maximum 2 sentences per paragraph
   - Maximum 20 words per sentence where possible
   - Default to bullet points for multi-part content
   - Bold key content (terms, actions, problems) not labels
   - Cut filler words and redundancy
   - Convert lists into bullet format
   - No hashtags, asterisks, semicolons

4. **Banned vocabulary** in summaries: delve, embark, enlightening, esteemed, shed light, craft, imagine, realm, game-changer, unlock, discover, revolutionize, etc.

5. **Implementation**:
   - Add summary generation to transcription flow (use OpenRouter API)
   - Store summary in video metadata alongside transcript
   - Add Summary tab component in App.tsx
   - Make it the default selected tab
   - Apply HTML rendering for the summary content

The summary should maximize brevity while preserving the human voice and context of the video content.
