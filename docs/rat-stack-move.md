# Move screencast2.com to Rat Stack

Plan for [SOFT-2017](https://app.hypertask.ai/detail/project-2060/2017). Written by RUNNER 8.
This document plans the move. It ships no app code. The current Pages site keeps serving
until the last slice has been proved on a preview and the cutover step runs.

## 1. Pin

Rat Stack is pinned at:

```
joelhooks/rat-stack @ 10152920820e717f889628d4c4793fd38967dbd5
```

Read in full before building any slice: `AGENTS.md`, `VISION.md`, `README.md`,
`skills/rat-stack-mode/SKILL.md`, `skills/learn-rat-stack/SKILL.md`, `skills/keep-or-cut/SKILL.md`.

## 2. Diff

`scripts/rat-diff` against the pin, run on this repo at `49b6d7c`:

| Section | Count | Detail |
|---|---|---|
| KEEP | 1 | `typescript` |
| BUMP | 2 | `@cloudflare/workers-types 5.20261016.1 -> 5.20261108.1`, `@types/node 22.20.5 -> 24.19.2` |
| DROP | 2 | `tsx` (node >= 24 runs `.ts`), `wrangler` (Alchemy declares the Worker) |
| ADD core | 34 | every Rat Stack core pin, exact versions |
| ADD by cartridge | 26 | taken only with the cartridge that needs them (this site needs none of `database`, `auth`, `flags`, `events`) |
| LAYOUT missing | 12 | `AGENTS.md`, `VISION.md`, `pnpm-workspace.yaml`, `lefthook.yml`, `.env.schema`, `oxlint.config.ts`, `oxfmt.config.ts`, `tsconfig.base.json`, `apps/infra`, `apps/web`, `packages/core`, `.github/workflows/ci.yml` |
| FOREIGN files | 2 | `pages/package-lock.json` (npm), `pages/wrangler.toml` |
| NON-JS manifests | 0 | |
| LOOSE non-JS files | 0 | |
| CDN tags | 3 | `cdn.plyr.io` (plyr css), `esm.sh` + `unpkg.com` (ffmpeg.wasm), `cdn.vercel.com` (Geist font) |
| SELF-HOSTED CI | 0 | checks already moved to GitHub-hosted runners in `49b6d7c` |
| PAGES markers | 37 | 35 Pages Functions files, `pages/package.json` (`wrangler pages`), `pages/wrangler.toml` (`pages_build_output_dir`) |

The script cannot see inside the code. Reading it found two things the sections miss:
every AI call goes through one helper with a three-model fallback (`_gemini.ts`), and the
`/api/admin/*` tree is gated by a real RS256 Cloudflare Access check (`_access.ts`), not
the cookie-only check the repo notes describe.

## 3. Repo choice

**A new private repo from the template: `valentinyeo/screencast2-web-rs`.**
(`gh repo create valentinyeo/screencast2-web-rs --template joelhooks/rat-stack --private`.)

Two reasons, both from the Rat Stack rules:

- Hosting changes. Today the site is a Cloudflare Pages project with Pages Functions.
  Rat Stack deploys Workers through Alchemy, and `Website` serves the static files and
  server rendering. A Pages app cannot become a Worker in place.
- The layout differs a lot. Pages routes are file-path functions under `pages/functions/`.
  Rat Stack puts contracts in `packages/core`, capabilities beside their data, and screens
  in `apps/web/src/features/`. There is no shared folder that survives the move except
  `pages/public`.

The old repo keeps `master` serving the live site. After the cutover slice it holds a
pointer to the new repo and nothing else.

## 4. Inventory

Numbers are used by the slice tickets and by the coverage table in section 6.

### Pages users see

| # | What it is | Notes from the code |
|---|---|---|
| 1 | Landing page `/` | one static file, 18 lines, dark background |
| 2 | Media page `/{id}` | browser visit gets the page; any other request gets the raw file; bot and crawler user agents get a lean answer |
| 3 | Screenshot page | image, title, date, size, topics, markup entry point, admin delete and process |
| 4 | Video page | player, versions panel, scenes and keyframes tabs, chat pane, transcript, tab key cycling |
| 5 | Video stream `/video/{id}` | range requests, active version, `faststart` friendly |
| 6 | Topic hubs `/hubs` | topics sorted by count, total item count |
| 7 | Topic hub `/hubs/{topic}` | one topic, cached 30s with stale-while-revalidate |
| 8 | Screenshot editor `/edit/{id}` | standalone editor, also reachable from the page with `?edit=1` |
| 9 | Video editor `/edit/video/{id}` | timeline, cut zones, frame thumbnails, waveform, in/out keys, ffmpeg.wasm export |
| 10 | Admin dashboard `/admin` | video grid, screenshot grid, topic grid, selection, load more, drag-drop upload, process, classify all, rebuild topics, delete, log drawer, three themes (day, dark, black) |
| 11 | Admin edit redirect `/admin/edit/{id}` | Access gated, 302 to `/{id}?edit=1&login=1` |
| 12 | Settings `/settings` | Access gated, no store |
| 13 | API keys page `/api-keys` | Access gated, list, create, revoke, copy once |
| 14 | Shortcuts `/shortcuts` | public, cached one hour |

### Actions and endpoints

| # | Route | Auth |
|---|---|---|
| 15 | `POST /api/upload` | shared upload secret or a project key |
| 16 | `POST /api/upload-screenshot` | shared upload secret or a project key |
| 17 | `POST /api/process` and `POST /api/admin/process` | Bearer upload secret |
| 18 | `POST /api/chat` | open, per-video question |
| 19 | `GET /api/list-screenshots` | Bearer upload secret |
| 20 | `POST /api/delete` | Bearer upload secret |
| 21 | `POST /api/admin/upload`, `POST /api/admin/upload-screenshot` | Access, proxied to 15 and 16 |
| 22 | `POST /api/admin/save-screenshot` | Access |
| 23 | `POST /api/admin/save-video` | Access |
| 24 | `POST /api/admin/revert-video` | Access |
| 25 | `POST /api/admin/delete`, `POST /api/admin/delete-screenshots` | Access |
| 26 | `GET` and `POST /api/admin/api-keys` plus `OPTIONS` | Bearer upload secret, CORS |
| 27 | `POST /api/admin/rebuild-topics`, `POST /api/admin/backfill-listing-meta` | Bearer upload secret, cursor paging |
| 28 | `OPTIONS` on the public API routes | CORS headers |

### Storage

| # | Thing | Name |
|---|---|---|
| 29 | Videos, originals and edit copies | `{id}.mp4`, `{id}.webm`, `{id}_edit_{unix}.{ext}` |
| 30 | Screenshots | `{id}.png` |
| 31 | Metadata | `{id}.json` with `filename`, `summary`, `transcript`, `scenes`, `keyframes`, `topics`, `versions`, `activeVersion`, `source` |
| 32 | Topic index | `_topics-index.json` |
| 33 | Project keys, hashed | `_api-keys.json` |
| 34 | Cheap listing facts | R2 custom metadata `title` (512) and `summary` (1024) |
| 35 | Bucket | `screencast2-videos`, binding `VIDEOS` |

### Settings, secrets, platform

| # | Name | Notes |
|---|---|---|
| 36 | `UPLOAD_SECRET` | shared upload and admin Bearer |
| 37 | `GEMINI_API_KEY` | text and vision |
| 38 | Workers AI binding `AI` | `@cf/openai/whisper-large-v3-turbo` transcription |
| 39 | Cloudflare Access app | team `vwo-analyzer.cloudflareaccess.com`, RS256 JWT, audience check, `/api/admin/*` middleware |
| 40 | Fathom site id | new: the site has no visitor stats today |
| 41 | Pages project `screencast2`, domain `screencast2.com` | must be reused at cutover |

### Outside calls

| # | Call | Home in Rat Stack |
|---|---|---|
| 42 | Gemini OpenAI-compatible chat completions, three-model fallback on 429 and 404 | Effect `HttpClient` behind one capability |
| 43 | Access certs endpoint (JWKS), cached 10 minutes | Effect `HttpClient` behind the Access adapter |
| 44 | `cdn.vercel.com` Geist font | self-hosted asset |
| 45 | `cdn.plyr.io` player css | cut, native player styled with StyleX |
| 46 | `esm.sh` and `unpkg.com` ffmpeg.wasm | pnpm packages `@ffmpeg/ffmpeg`, `@ffmpeg/core`, `@ffmpeg/util` |

### Helpers, CI, agent files, tests

| # | Thing | Fate |
|---|---|---|
| 47 | `scripts/manage-api-keys.ts` (bun) | becomes a command in `apps/cli` over the key capability |
| 48 | `scripts/live-check.ts` | stays as the post-deploy smoke check |
| 49 | `tools/check-admin-auth.mjs`, `check-editor-workers.mjs`, `check-video-cuts.mjs`, `editor-contract.mjs`, `correction-source.mjs`, `strip-comments.mjs` | the three contracts become behaviour tests; `strip-comments` is replaced by Rat Stack's no-comments lint rule; `correction-source` is a one-off and goes |
| 50 | `.github/workflows/checks.yml`, `deploy.yml`, `gitleaks.yml` | `ci.yml` replaces the first two; gitleaks stays with a written reason; deploy moves to Alchemy from a GitHub workflow |
| 51 | `CLAUDE.md`, `.serena/project.yml`, `.claude/commands/swap.md` | `CLAUDE.md` is stale (Groq and OpenRouter are gone). Replaced by `AGENTS.md` and `VISION.md`; `.serena` and the desktop swap command are cut |
| 52 | `pages/test/*.test.ts` (11 files) | each behaviour becomes an `@effect/vitest` test in its slice |
| 53 | `pages/package-lock.json`, `pages/wrangler.toml` | deleted: pnpm and Alchemy |

## 5. Map onto Rat Stack nouns

| Today | Rat Stack home |
|---|---|
| 15, 16, 17, 18, 19, 20, 22, 23, 24, 25, 26, 27 | Contract in `packages/core/src/contracts.ts` plus a capability per group, projected with `toHttpApi` |
| 21, 28 | Route middleware and CORS in the same projection; no separate form endpoint |
| 10, 12, 13 | Foldkit Features, commands call capabilities over RPC |
| 1, 2, 3, 4, 6, 7, 8, 9, 14 | Foldkit Features and Clients in `apps/web/src/` |
| 5 | Capability that streams bytes; range headers kept |
| 17 processing, 27 bucket walks | XState machine in `packages/core`, started with `createEffectActor` |
| 29 to 35 | `packages/store` media cartridge: one port, one R2 adapter (no cross-layer adapter imports), Alchemy resource in `apps/infra/alchemy.run.ts` |
| 36 to 38, 40 | `.env.schema` (varlock) |
| 39 | Access stays in front. A small Effect adapter reads the JWT (written reason on SOFT-2040) |
| 41 | Alchemy resource in `apps/infra` |
| 42, 43 | Effect `HttpClient` behind a capability, no vendor SDK |
| 44 | Self-hosted font asset |
| 45 | Cut |
| 46 | pnpm packages, code-split in the editor client |
| 47 | `apps/cli` command over the same capability |
| 48 | GitHub workflow step after deploy |
| 49, 50 | Rat Stack `ci.yml`, secret scan kept, Alchemy deploy |
| 51 | `AGENTS.md` project law + `VISION.md` |
| 52 | `@effect/vitest` tests where the behaviour lives |
| 53 | Deleted |

No inventory item is left without a home. No Rat Stack pattern is invented here: every
home above is named in Rat Stack's `AGENTS.md` noun table, in `skills/keep-or-cut`, or in
`skills/learn-alchemy`.

## 6. Slices

Ordered. Each is live on its own: slices 1 to 15 deploy to the new Worker's preview
address, the cutover slice puts it on `screencast2.com`, and the last slice deletes the
old code. `pnpm check` and `pnpm test` green in GitHub Actions is the bar for every slice.

| # | Ticket | Owns inventory | Rat Stack skill |
|---|---|---|---|
| 1 | [SOFT-2036](https://app.hypertask.ai/detail/project-2060/2036) Scaffold the new repo and pass its checks | layout, pins, core adds, npm lockfile, test suite start | `rat-stack-mode`, `keep-or-cut`, `ship` |
| 2 | [SOFT-2037](https://app.hypertask.ai/detail/project-2060/2037) Project law and agent files | 51 | `keep-or-cut`, `write-a-wiki-page` |
| 3 | [SOFT-2038](https://app.hypertask.ai/detail/project-2060/2038) Live resources and settings, plan only | 29 to 41 names, deploy half of 50 | `learn-alchemy` |
| 4 | [SOFT-2039](https://app.hypertask.ai/detail/project-2060/2039) Media store port and bucket adapter | 29, 30, 31, 32, 34, 35 | `add-a-store` |
| 5 | [SOFT-2040](https://app.hypertask.ai/detail/project-2060/2040) Access check for admin | 39, 43 | `security-audit`, `add-a-capability` |
| 6 | [SOFT-2041](https://app.hypertask.ai/detail/project-2060/2041) Uploads and project keys | 15, 16, 21, 26, 33 | `add-a-capability` |
| 7 | [SOFT-2042](https://app.hypertask.ai/detail/project-2060/2042) Read and stream media | 2, 5, 19 | `add-a-capability` |
| 8 | [SOFT-2043](https://app.hypertask.ai/detail/project-2060/2043) Admin writes and versions | 20, 22, 23, 24, 25, 31 writes | `add-a-capability` |
| 9 | [SOFT-2044](https://app.hypertask.ai/detail/project-2060/2044) AI processing and chat | 17 contract, 18, 36, 37, 38, 42 | `add-a-capability` |
| 10 | [SOFT-2045](https://app.hypertask.ai/detail/project-2060/2045) Processing and bucket walk lifecycles | 17 lifecycle, 27 | `add-a-lifecycle-machine` |
| 11 | [SOFT-2046](https://app.hypertask.ai/detail/project-2060/2046) Public pages | 1, 2, 3, 4, 6, 7, 14, 44, 45 | `test-behaviour`, web feature blueprint |
| 12 | [SOFT-2047](https://app.hypertask.ai/detail/project-2060/2047) Both editors | 8, 9, 46 | `test-behaviour` |
| 13 | [SOFT-2048](https://app.hypertask.ai/detail/project-2060/2048) Admin screens | 10, 11, 12, 13 | `test-behaviour` |
| 14 | [SOFT-2049](https://app.hypertask.ai/detail/project-2060/2049) Visitor stats on every page | 40 | `keep-or-cut` with a written reason |
| 15 | [SOFT-2050](https://app.hypertask.ai/detail/project-2060/2050) Helpers, checks and publishing | 47, 48, 49, 50, DROP `tsx` | `ship`, `test-behaviour` |
| 16 | [SOFT-2051](https://app.hypertask.ai/detail/project-2060/2051) Preview parity check | every item 1 to 46, before and after screenshots | `ship` |
| 17 | [SOFT-2052](https://app.hypertask.ai/detail/project-2060/2052) Cutover and rollback | 41, Pages markers, `wrangler.toml`, DROP `wrangler` | `ship`, `learn-alchemy` |
| 18 | [SOFT-2053](https://app.hypertask.ai/detail/project-2060/2053) Delete the old code | old repo files, leftovers of 49, 51, 53 | `keep-or-cut`, `uncomplect` |

### Coverage self-check

- Every inventory number 1 to 53 appears in exactly one row above, except items with a
  named second owner: 2 (7 reads, 11 renders), 17 (9 contract, 10 lifecycle), 31 (4 shape,
  8 versions), 50 (3 deploy, 15 CI). Those are written on both tickets.
- Every rat-diff DROP line: `tsx` to slice 15, `wrangler` to slice 17.
- Every FOREIGN file: `pages/package-lock.json` to slice 1, `pages/wrangler.toml` to slice 17.
- Every CDN tag: plyr to slice 11, ffmpeg to slice 12, Geist font to slice 11.
- Every Pages marker, all 37: slice 17 retires the Pages project, slice 18 deletes the files.
- LAYOUT missing, 12 items: slice 1.
- No loose scripts, no non-JS manifests, no self-hosted CI in this repo.

## 7. Cutover and rollback

Cutover is slice 17, on its own, after slice 16 proves parity on a preview.

1. `pnpm infra:deploy` on the new repo with the live domain in the Stack.
2. Prove `https://screencast2.com` serves the new Worker: landing page, one old screenshot
   link, one old video link with seeking, admin dashboard behind Access, one test upload.
3. Watch for an hour: 5xx rate, upload failures, Access rejections.

Rollback: the Pages project and its last production deployment stay untouched until slice
18. If the Worker misbehaves, point `screencast2.com` back at the Pages project and the
live site is back on the code that serves it today. The Worker version history is the second
line of defence (`pnpm deploy:rollback`).

## 8. Stops and risks

- **Worker size.** Slice 1 measures the built Worker. Over the free limit is a Question on
  SOFT-2017. Under it, nothing is asked.
- **Media stays put.** Alchemy adopts the live bucket. No copy, no delete, no migration.
- **Access stays in front.** No change to the Zero Trust app in this move.
- **Model cost.** Same two providers, same three-model fallback. No new paid call.
- **Old links.** Content negotiation at `/{id}` is the one behaviour most likely to break
  silently. Slice 7 tests both branches, slice 16 walks real old links on the preview.
- **Nothing is built on our server.** CI and deploy run in GitHub Actions only.
