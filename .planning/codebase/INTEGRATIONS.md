# Integrations

## External APIs

### OpenAI API
- **Endpoint**: `https://api.openai.com/*`
- **Purpose**: Video transcription (Whisper)
- **Auth**: API key in localStorage (`sc2-apikey`)
- **Used in**: `src/App.tsx` - transcription feature

### OpenRouter API
- **Endpoint**: `https://openrouter.ai/*`
- **Purpose**: Alternative AI transcription/summarization
- **Auth**: API key in localStorage (`sc2-openrouter`)
- **Used in**: `src/App.tsx` - transcription with model selection

## Cloud Storage

### Cloudflare R2
- **Bucket**: `screencast2-videos`
- **Binding**: `VIDEOS`
- **Purpose**: Video file storage for sharing
- **Config**: `pages/wrangler.toml`

### Cloudflare Pages
- **URL**: `https://screencast2.pages.dev/*`
- **Purpose**: Video sharing backend, serverless functions
- **Auth**: Upload secret (`UPLOAD_SECRET` env var, `sc2-upload-secret` in app)

**Functions:**
- `/api/upload` - Video upload endpoint
- `/[id]` - Video page renderer (transcript + summary)
- `/video/[id]` - Video file server (range requests)

## Local Services

### FFmpeg
- **Purpose**: Video remuxing for VLC compatibility
- **Used in**: `src-tauri/src/lib.rs` - `remux_video` command
- **Optional**: Auto-detected, graceful degradation

## Authentication

All API keys stored in browser localStorage:
- `sc2-apikey` - OpenAI API key
- `sc2-openrouter` - OpenRouter API key
- `sc2-upload-secret` - Cloudflare upload authorization

## Allowed Origins (capabilities/default.json)

```json
[
  "https://screencast2.pages.dev/*",
  "https://api.openai.com/*",
  "https://openrouter.ai/*"
]
```

## Data Flow

```
Recording → Local Save → (Optional) Transcribe → (Optional) Summarize
                              ↓                        ↓
                         OpenAI API              OpenRouter API

Upload to Share → Cloudflare R2 → Pages Functions → Shareable URL
```
