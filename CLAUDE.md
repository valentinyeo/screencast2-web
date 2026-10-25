# CLAUDE.md

Screencast2 website (https://screencast2.com): a Cloudflare Pages app that stores, shows, edits and AI-labels the screenshots and videos the desktop app uploads. The desktop app is the separate repo valentinyeo/screencast2-go; hotkey, capture and recording work belongs there.

Tickets: Hypertask board 8780 (prefix SCRE), https://app.hypertask.ai/project?id=8780. Columns are Todo, Doing, Done.

## Build, test, ship

- All commands run in `pages/`: `npm ci`, then `npm run typecheck`, `npm test`, `npm run build`. Use npm and npx; bun is not installed.
- Tests live in `pages/test/` and use a fake R2 bucket (`pages/test/fake-r2.ts`). `pages/test/claude-md.test.ts` keeps this file short and true. `pages/test/repo-hygiene.test.ts` fails on anything that needs bun and on new code comments (`pages/test/comment-baseline.json` may only go down).
- `.github/workflows/checks.yml` runs on every PR. A push to master runs it again, then `.github/workflows/deploy.yml` deploys with the wrangler pinned in `pages/package.json`.
- Deploy then runs `scripts/live-check.ts`, failing the run unless screencast2.com serves that commit, every file in `pages/public` as committed, and each route as expected.
- `.github/workflows/gitleaks.yml` scans every push and PR for keys, plus every branch each Monday. Known placeholders go in `.gitleaks.toml`.

## Enforced correction rules

| Rule | Enforced by |
| --- | --- |
| Access owns browser admin auth; page handlers never read app credentials. | `tools/check-admin-auth.mjs` / Admin auth contract |
| FFmpeg uses a self-contained blob worker through construction and load. | `tools/check-editor-workers.mjs` / Editor worker contract |
| Video cuts re-encode exact kept intervals, with a video-only fallback. | `tools/check-video-cuts.mjs` / Video cutting contract |
| Every workflow job runs on our own runner, never a GitHub-hosted one. | `pages/test/repo-hygiene.test.ts` / own-runner test |

## Layout

- `pages/functions/[id].ts`: public page for a video or screenshot. A browser gets HTML; anything else gets the raw file.
- `pages/functions/admin.ts`: admin dashboard. `pages/functions/edit/video/[id].ts`: video editor.
- `pages/functions/api/process.ts`: the AI pipeline. `pages/functions/api/chat.ts`: viewer chat about a video.
- `pages/functions/api/admin/`: admin actions, behind Cloudflare Zero Trust and `pages/functions/api/admin/_middleware.ts`.
- `pages/functions/_access.ts`: checks the Zero Trust login cookie's signature, audience, issuer and expiry. Never trust the cookie without it.
- `scripts/manage-api-keys.ts`: per-project upload keys, run as `SC2_UPLOAD_SECRET=... npx tsx ../scripts/manage-api-keys.ts list` from `pages/`.

## Storage

- R2 bucket `screencast2-videos`, bound as `VIDEOS` in `pages/wrangler.toml`, on the Yeo UX Cloudflare account.
- Per item: `{id}.webm` or `{id}.mp4` or `{id}.png`, plus `{id}.json` for metadata. An edited video is saved as a new `{id}_edit_<unix time>` file and `activeVersion` in the metadata picks which one plays; the original is never overwritten.
- List views read R2 listings only (key, size, date), never each object.

## AI

- Videos: Cloudflare Workers AI Whisper (whisper-large-v3-turbo) writes the transcript through the Pages AI binding (free daily allowance), skipped above 25 MB; then Google Gemini 3 Flash directly writes titles, summaries, scenes and topics.
- Screenshots: Gemini 3 Flash writes the title, description and topics.
- Settings on the Pages project, never in the repo: `UPLOAD_SECRET`, `GEMINI_API_KEY`. The latter is the Google AI Studio key for titles, summaries, scenes, topics, screenshot titles and chat: 1Password vault "Yeo UX Agents", item "Google Gemini Screencast2 Free API".

## Upload keys

Other projects upload with their own `sc2_live_` key, stored hashed in R2 (`pages/functions/_api-keys.ts`). Each upload records which project sent it. Keys are managed at https://screencast2.com/api-keys, behind Zero Trust.

## UI

Dark Vercel/Geist style. Reuse the colour variables at the top of `pages/functions/admin.ts` instead of hard-coded colours. Content grids use fixed 280px cards with real thumbnails.
