---
created: 2026-01-24T00:40
title: Switch transcription from OpenAI Whisper to Groq Whisper
area: api
files:
  - src/App.tsx
---

## Problem

Currently using OpenAI Whisper API for transcription, but user wants to switch to Groq Whisper instead. Need to:

1. Hide the OpenAI API key field in settings
2. Replace it with a Groq Whisper API key field
3. Update the transcription endpoint/URL to use Groq's API instead of OpenAI's

## Solution

**Settings UI changes (src/App.tsx):**
- Remove/hide "OpenAI API Key" input field
- Add "Groq Whisper API Key" input field
- Update localStorage key from `sc2-apikey` to `sc2-groq-apikey`

**API endpoint changes:**
- OpenAI Whisper endpoint: `https://api.openai.com/v1/audio/transcriptions`
- Groq Whisper endpoint: `https://api.groq.com/openai/v1/audio/transcriptions` (compatible with OpenAI format)

**Code changes:**
- Update the transcription function to use Groq endpoint
- Update Authorization header to use Groq API key
- Model name may need adjustment (Groq uses `whisper-large-v3` or similar)

Groq's Whisper API is OpenAI-compatible, so minimal changes needed beyond endpoint URL and API key.
