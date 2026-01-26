# AGENTS.md - Screencast2 App

This file provides guidelines for AI coding agents working on the Screencast2 repository.

## Repository Overview

Screencast2 is a Tauri desktop application for lightweight screen recording:
- **Backend**: Rust (Tauri) in `src-tauri/`
- **Frontend**: React + TypeScript in `src/`
- **Deployment**: Cloudflare Pages for video sharing

## Build & Development Commands

### Frontend (React/TypeScript)
```bash
npm run dev          # Start dev server
npm run build        # Production build
npm run tauri dev    # Full app dev mode
```

- **No tests/linting**: Manual testing only
- **Testing**: Use Ctrl+Shift+R (browser) and Ctrl+Alt+R (FFmpeg) recording

### Backend (Tauri/Rust)
```bash
npm run tauri dev    # Development build
npm run tauri build  # Release build
```

- **NEVER run local Rust builds** - use GitHub Actions
- **Deployment**: Push with version bump triggers build

## Code Style Guidelines

### Frontend (React/TypeScript)

#### Imports
```typescript
// External libraries first
import { useState, useEffect } from 'react';
import { invoke } from '@tauri-apps/api/core';

// Third-party components
import Plyr from 'plyr-react';

// Local files last
import './App.css';
```

#### Component Structure
```typescript
export default function Component() {
  // State hooks at top
  const [state, setState] = useState(initialValue);

  // useEffect for side effects
  useEffect(() => { /* ... */ }, [deps]);

  // Event handlers (alphabetical preferred)
  const handleClick = async () => {
    const result = await invoke('command_name');
  };

  // Render (JSX at bottom)
  return <div className="component">{/* JSX */}</div>;
}
```

#### Naming & State
- **Components**: PascalCase (`VideoPlayer`, `SettingsPanel`)
- **Functions/Variables**: camelCase (`videoUrl`, `isRecording`)
- **CSS classes**: kebab-case in JSX (`video-tile`)
- **localStorage**: Use `sc2-` prefix (`sc2-videos`, `sc2-codec`)
- **Tauri calls**: `await invoke('command_name', { args })`

#### Error Handling
```typescript
try {
  const result = await invoke('command');
} catch (e) {
  console.error("Detailed error:", e);
}
```

### Backend (Rust/Tauri)

#### Command Structure
```rust
#[tauri::command]
async fn command_name(arg: String) -> Result<String, String> {
    // Implementation
    Ok("success".to_string())
}
```

- **FFmpeg**: CRF 45-50 VP9, 16-24kbps Opus audio
- **Security**: Never commit API keys
- **Files**: Use Tauri FS APIs, avoid blocking operations

## Version Management

### Update Process (MANDATORY)
```bash
# Bump version in ALL files:
package.json          # "version": "x.y.z"
src-tauri/Cargo.toml  # version = "x.y.z"
src-tauri/tauri.conf.json  # "version": "x.y.z"
CHANGELOG.md          # Add entry
CLAUDE.md             # Update "Current Version"

# Deploy
git add . && git commit -m "v0.1.X: description" && git push
```

- Use `0.1.X` versioning
- **CRITICAL**: Bump version BEFORE every push

## Development Workflow

### Testing Changes
1. **Frontend**: `npm run dev` + manual testing
2. **Full App**: `npm run tauri dev` + test recordings
3. **Verify**: Upload videos, generate transcripts, check settings

### File Organization
```
/src                    # React frontend
  App.tsx              # Main single-file app
  App.css              # Styles
  main.tsx             # React entry point

/src-tauri              # Rust backend
  src/lib.rs           # Main Rust code
  Cargo.toml           # Dependencies
  tauri.conf.json      # App config

/pages                  # Cloudflare Pages
  functions/           # Serverless
```

## Common Patterns

### Video Handling
- Videos stored as JSON with: `id`, `title`, `path`, `date`, `transcript`
- Upload: `fetch()` to Cloudflare R2 via `/api/upload`
- AI: Groq Whisper transcription, OpenRouter summaries

### Settings Persistence
- **localStorage** with `sc2-` prefix
- Settings migrate to Tauri persistent store
- Persist across app restarts

### Hotkeys & Tray
- **Global shortcuts**: Rust backend via `tauri-plugin-global-shortcut`
- **Tray menu**: Dynamic based on recording state
- **Shortcuts**: Ctrl+Alt+R (FFmpeg), Ctrl+Alt+S (screenshot)

## Project Principles

### Core Philosophy
- **SPEED > LATENCY > SMALL FILE SIZES > QUALITY**
- Instant recording start, minimal file sizes
- Intelligibility prioritized over audio fidelity

### Recording Guidelines
- **VP9 CRF**: 45-50 (aggressive compression)
- **Audio**: Opus 16-24kbps, AAC 32-48kbps minimum
- Increase quality only if users report issues