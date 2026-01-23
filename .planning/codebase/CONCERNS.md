# Codebase Concerns

**Analysis Date:** 2026-01-23

## Tech Debt

**Monolithic App.tsx (1755 lines):**
- Issue: All frontend logic, UI components, and styling consolidated into single file
- Files: `src/App.tsx`
- Impact: Difficult to maintain, test, or refactor individual features. Changes require navigating large file. No component reusability.
- Fix approach: Extract into separate modules:
  - Components: `RecordButton`, `VideoList`, `VideoDetail`, `Settings`, `DebugLog`
  - Hooks: `useRecording`, `useVideos`, `useSettings`, `useCloudflare`
  - Styles: Move to separate CSS/styled-components files
  - Types: Extract interfaces to `types.ts`

**Inline styles object (500+ lines):**
- Issue: All CSS defined as JavaScript object at bottom of App.tsx
- Files: `src/App.tsx` (lines 1233-1755)
- Impact: No CSS tooling benefits (syntax highlighting, autocomplete), large bundle, no CSS caching
- Fix approach: Migrate to CSS modules, Tailwind, or styled-components

**Empty catch blocks swallowing errors:**
- Issue: Multiple `catch {}` blocks silently ignore errors
- Files: `src/App.tsx` (lines 247, 326, 547)
- Impact: Failed operations appear successful; debugging production issues difficult
- Fix approach: Add proper error handling with user feedback or logging

**Hardcoded API endpoints:**
- Issue: API URLs hardcoded throughout the codebase
- Files: `src/App.tsx` (lines 526, 619, 674, etc.)
- Impact: Cannot easily switch between dev/staging/production environments
- Fix approach: Move to environment variables or config file

**Multiple useEffect hooks for settings:**
- Issue: 5+ separate useEffect hooks loading individual localStorage values
- Files: `src/App.tsx` (lines 241-286)
- Impact: Multiple re-renders on mount, scattered initialization logic
- Fix approach: Consolidate into single useEffect or custom hook

## Known Bugs

**WebM seeking not working without FFmpeg:**
- Symptoms: Videos recorded as WebM cannot seek in VLC or web player
- Files: `src/App.tsx` (line 391-392), `src-tauri/src/lib.rs` (lines 211-250)
- Trigger: Any WebM recording played without FFmpeg post-processing
- Workaround: FFmpeg remux runs automatically if installed; otherwise users cannot seek

**Log path uses APPDATA instead of LOCALAPPDATA:**
- Symptoms: Log path resolves to Roaming instead of Local on Windows
- Files: `src-tauri/src/lib.rs` (lines 16-33)
- Trigger: Code uses `APPDATA` env var but path string says "AppData/Local"
- Workaround: Logs still work but in unexpected location

## Security Considerations

**API keys stored in localStorage:**
- Risk: XSS attacks could exfiltrate API keys (OpenAI, OpenRouter, Upload Secret)
- Files: `src/App.tsx` (lines 280-286, 1093, 1109, 1129)
- Current mitigation: Tauri app context limits XSS surface; CSP is null (disabled)
- Recommendations: Store keys in Tauri secure storage or OS keychain; enable CSP

**CSP disabled:**
- Risk: No Content Security Policy protection against XSS
- Files: `src-tauri/tauri.conf.json` (line 27: `"csp": null`)
- Current mitigation: Desktop app with limited input surfaces
- Recommendations: Enable restrictive CSP for embedded webview

**Asset protocol scope too broad:**
- Risk: Asset protocol allows reading any file (`"scope": ["**"]`)
- Files: `src-tauri/tauri.conf.json` (lines 28-31)
- Current mitigation: Only used for video playback
- Recommendations: Restrict to specific directories (Downloads, save location)

**Upload secret committed to wrangler.toml:**
- Risk: Dummy secret visible in version control
- Files: `pages/wrangler.toml` (line 6)
- Current mitigation: Value is placeholder ("ouasdfoluiasdf")
- Recommendations: Use Cloudflare dashboard secrets; add wrangler.toml to gitignore or use vars.example

**Shell execute permission:**
- Risk: `shell:allow-execute` permission grants ability to run any command
- Files: `src-tauri/capabilities/default.json` (line 12)
- Current mitigation: Not actively exploited in current code
- Recommendations: Review if truly needed; restrict to specific commands

## Performance Bottlenecks

**Full video file read into memory:**
- Problem: Entire video file read as byte array before upload
- Files: `src/App.tsx` (lines 505-508), `src-tauri/src/lib.rs` (lines 198-199)
- Cause: `read_file_bytes` loads entire file into memory, then converts to Uint8Array in JS
- Improvement path: Stream file directly from Rust to HTTP request; avoid JS memory

**Video list capped at 50 but no pagination:**
- Problem: All 50 videos rendered simultaneously
- Files: `src/App.tsx` (line 383)
- Cause: Simple slice without virtualization
- Improvement path: Implement virtual list or pagination for video list view

**localStorage sync on every video update:**
- Problem: Full video array serialized and written to localStorage on every change
- Files: `src/App.tsx` (lines 385, 464, 475, 560, 604, 638, 652, 718)
- Cause: No debouncing or selective updates
- Improvement path: Debounce localStorage writes; consider IndexedDB for video metadata

## Fragile Areas

**Recording flow relies on global state sync:**
- Files: `src/App.tsx` (lines 308-417), `src-tauri/src/lib.rs` (lines 11, 161-165)
- Why fragile: Recording state tracked in both React state and Rust AtomicBool; must stay in sync
- Safe modification: Always update both states together; add sync verification
- Test coverage: No automated tests for recording state transitions

**Version management across 6 files:**
- Files: `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `package.json`, `CHANGELOG.md`, `CLAUDE.md`, `src/App.tsx`
- Why fragile: Version must be updated in all 6 files for each release
- Safe modification: Update all files atomically; version check in CI would catch drift
- Test coverage: No automated version consistency check

**Tray menu state depends on recording state:**
- Files: `src-tauri/src/lib.rs` (lines 128-159)
- Why fragile: Menu rebuilt on every state change; any menu item order change requires full review
- Safe modification: Menu builder has single source of truth; be careful with item IDs
- Test coverage: No tests for menu behavior

## Scaling Limits

**localStorage limit (~5MB):**
- Current capacity: ~50 videos with transcripts
- Limit: localStorage has ~5MB limit; long transcripts fill quickly
- Scaling path: Migrate to IndexedDB or SQLite via Tauri; store transcripts separately

**Single-threaded video processing:**
- Current capacity: One video at a time
- Limit: No queuing or parallel processing for transcription/upload
- Scaling path: Add job queue; show progress for multiple videos

## Dependencies at Risk

**No package vulnerability scanning:**
- Risk: No automated security audits in CI
- Impact: Vulnerable dependencies may go unnoticed
- Migration plan: Add `npm audit` or Dependabot to CI pipeline

**Tauri 2.x still evolving:**
- Risk: Breaking changes between minor versions
- Impact: Updates may require migration effort
- Migration plan: Pin exact versions; review changelogs before updating

## Missing Critical Features

**No error recovery for failed uploads:**
- Problem: Upload failures require manual retry
- Blocks: Reliable sharing workflow; offline-first experience

**No video cleanup/expiration:**
- Problem: R2 bucket will grow indefinitely
- Blocks: Cost control for shared videos

**No progress indicator for large uploads:**
- Problem: Users see only "Uploading..." with no progress
- Blocks: Confidence in upload status for large files

## Test Coverage Gaps

**Zero automated tests:**
- What's not tested: Entire application (frontend and backend)
- Files: All of `src/` and `src-tauri/src/`
- Risk: Regressions go unnoticed; refactoring is high-risk
- Priority: High

**Cloudflare Pages functions untested:**
- What's not tested: Upload, video serving, and page rendering
- Files: `pages/functions/api/upload.ts`, `pages/functions/[id].ts`, `pages/functions/video/[id].ts`
- Risk: API changes break production silently
- Priority: Medium

**Recording flow untested:**
- What's not tested: MediaRecorder integration, file saving, state transitions
- Files: `src/App.tsx` (lines 308-417)
- Risk: Browser API changes or codec issues undetected
- Priority: High

---

*Concerns audit: 2026-01-23*
