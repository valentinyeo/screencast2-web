# IGSH-629: three repeated agent mistakes fail PR checks (/correct pass)

Ticket: https://app.hypertask.ai/detail/project-2060/629

## Evidence

Counts are distinct corrective incidents, deduplicating branch/squash copies (for example f5abc90 / 8e5a2df). The complete `git log --oneline --all` and matching `git log -p --all -i --extended-regexp --grep='fix|revert|again|broken|forgot|missing'` were consulted, plus the security corrections whose titles do not say “fix”. Rank the remaining web contracts, not the removed Tauri desktop implementation: abbd35c archived that implementation, and 5005f80 explicitly moved desktop work elsewhere. Existing type/build, secret, bun, comment and CLAUDE.md checks remain in place. R2 listing corrections (e96957b, 3f22c60, b218a28, 8fb6f11) tie the third group at four; this pass selects cutting.

| Rank | Mistake group | Repeat count | Corrective commits | New check |
| --- | --- | ---: | --- | --- |
| 1 | Confusing browser Access auth with upload credentials: broken save/delete, unsigned cookies, keys in HTML, missing login hop | 6 | cb46575, 97452e3, 8308e53, 7e850cf, 76eb075, 8e5a2df | `tools/check-admin-auth.mjs` / Admin auth contract |
| 2 | Breaking browser FFmpeg worker startup: cross-origin worker, early restore, wrong option, relative imports from a blob | 5 | 4a6c53d, b99e48c, 0ab8b70, d3b979d, 39ffbe6 | `tools/check-editor-workers.mjs` / Editor worker contract |
| 3 | Guessing FFmpeg cut/seek flags with stream copy: wrong duration, imprecise cuts, black video, larger output | 4 | 19b6874, 2921370, d7e2e98, 9c44bdf | `tools/check-video-cuts.mjs` / Video cutting contract |

### Exact historical controls, not invented fixtures

The workflow fetches history. Each command checks current code and loads the actual historical file with `git show` in memory; missing history, invalid source, an unexpected harness error, or a historical case that is no longer rejected fails CI. Nothing checks out an old tree or writes historical credentials.

- Auth: `cb46575^:pages/functions/[id].ts` must reject duplicate cookie ownership; `97452e3:pages/functions/[id].ts` and `7e850cf^:pages/functions/edit/[id].ts` must reject page credential reads; `8308e53^:pages/functions/api/admin/delete-screenshots.ts` must reject the browser bearer requirement; `76eb075^:pages/functions/admin.ts` must reject the admin-page credential read; `8e5a2df^:pages/functions/[id].ts` must reject the missing login redirect. 97452e3 is deliberately the post-commit snapshot: that attempted fix introduced the embedded credential.
- Workers: the video editor before each of 4a6c53d, b99e48c, 0ab8b70, d3b979d and 39ffbe6 must reject its broken bootstrap. The actual save callback runs with offline FFmpeg/Worker doubles; both construction and load exercise the URL boundary. Downloaded bootstraps are forbidden rather than pretending a remote worker bundle is self-contained.
- Cuts: the video editor before each of 19b6874, 2921370, d7e2e98 and 9c44bdf must reject the old stream-copy pipeline. The actual save callback generates the commands; current controls require exact fractional kept intervals, timestamp reset, concat, codecs and output mapping for MP4/WebM, with and without audio. This is a command contract, not a claim to have encoded real media.

Level: enforce the existing Access owner and test the emitted browser behavior/FFmpeg command boundary. Types cannot prove authentication flow or the semantics of JavaScript strings and FFmpeg arguments. No product refactor or new npm dependency is needed.

## Integration and verification

- Three steps added to the existing `typecheck-and-test` job; no existing job, command or check renamed or weakened.
- Both check workflows use `[self-hosted, contabo, screencast]`, matching screencast2-go PR 16. This setting arrived in 2e71d5f while this work was underway and was preserved. deploy.yml is untouched.
- CLAUDE.md has one Rule / Enforced by row per new check and remains below 5,000 bytes.
- Shape follows endless-testing PR 50. The ticket URL returned the sign-in page, so authenticated ticket contents were unavailable; no HyperTask writes were attempted.
- CODEX restriction: no local builds, tests, test copies, or guard commands were run. Source review is not runtime proof. The three executable gates in GATES.md still require GitHub Actions after the operator publishes these uncommitted changes. No commit, push or PR was made by this session.
