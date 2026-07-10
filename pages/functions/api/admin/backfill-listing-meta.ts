import { listingMeta } from '../../_listing-meta';

interface Env {
  VIDEOS: R2Bucket;
  UPLOAD_SECRET: string;
}

// One-time backfill: copy title/summary from each existing {id}.json body into
// the object's R2 custom metadata, so the admin list view needs no per-item GET.
// Cursor-paginated (small page → GET+PUT stays under the Worker subrequest cap).
// Re-runnable: already-backfilled objects are skipped via their custom metadata.
// POST /api/admin/backfill-listing-meta[?cursor=...]  (Bearer UPLOAD_SECRET)
export const onRequestPost: PagesFunction<Env> = async (context) => {
  if (context.request.headers.get('Authorization') !== `Bearer ${context.env.UPLOAD_SECRET}`) {
    return json({ error: 'Unauthorized' }, 401);
  }

  const url = new URL(context.request.url);
  const cursor = url.searchParams.get('cursor') || undefined;

  const listed = await context.env.VIDEOS.list({ limit: 200, cursor, include: ['customMetadata'] });

  let backfilled = 0;
  let skipped = 0;
  for (const obj of listed.objects) {
    if (!obj.key.endsWith('.json') || obj.key.startsWith('_')) continue;
    if (obj.customMetadata && (obj.customMetadata.title || obj.customMetadata.summary)) { skipped++; continue; }

    const full = await context.env.VIDEOS.get(obj.key);
    if (!full) continue;
    const meta = await full.json().catch(() => null) as { filename?: string; summary?: string } | null;
    if (!meta) continue;

    const cm = listingMeta(meta);
    if (!cm.title && !cm.summary) { skipped++; continue; } // unprocessed item, nothing to store

    await context.env.VIDEOS.put(obj.key, JSON.stringify(meta), {
      httpMetadata: { contentType: 'application/json' },
      customMetadata: cm,
    });
    backfilled++;
  }

  const nextCursor = listed.truncated ? listed.cursor : null;
  return json({ backfilled, skipped, nextCursor, done: nextCursor === null });
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
