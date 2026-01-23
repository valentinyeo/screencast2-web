# Testing

## Current State

**No automated tests exist in this codebase.**

The project relies on:
- Manual testing during development
- GitHub Actions build verification
- Hot-swap deployment for quick iteration

## Framework

None configured. If tests were added:
- Frontend: Vitest (compatible with Vite)
- Rust: Built-in `cargo test`

## Structure

N/A - No test files exist.

## Mocking

N/A - No tests to mock.

## Coverage

0% - No automated tests.

## Build Verification

The only automated check is the GitHub Actions build:
- TypeScript compilation (`tsc`)
- Vite build
- Cargo build (Rust)
- NSIS installer creation

If build succeeds, `/swap` command deploys it.

## Manual Testing Workflow

1. Make changes
2. Push to GitHub
3. `gh run watch` - Wait for build
4. `/swap` - Replace running exe
5. Test manually in app

## Debug Logging

In-app debug log accessible via Settings > Debug Logs:
- Records all operations with timestamps
- Persisted to `AppData\Local\Screencast 2\logs.txt`
- Helpful for troubleshooting cloud uploads

## Recommendations

If tests were to be added:
1. **Unit tests** for utility functions (time formatting, etc.)
2. **Integration tests** for Tauri commands
3. **E2E tests** with Playwright for UI flows
