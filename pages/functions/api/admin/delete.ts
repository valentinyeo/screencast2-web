import { removeManyFromTopicsIndex } from '../../_topics-utils';

interface Env {
  VIDEOS: R2Bucket;
}

interface DeleteItem {
  id: string;
  ext?: string;
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  try {
    const body = await context.request.json() as { id?: string; ext?: string; items?: DeleteItem[] };
    const items: DeleteItem[] = Array.isArray(body.items) && body.items.length > 0
      ? body.items.filter(item => item && typeof item.id === 'string' && item.id.trim().length > 0)
      : (body.id ? [{ id: body.id, ext: body.ext }] : []);

    if (items.length === 0) {
      return new Response(JSON.stringify({ error: 'Missing id' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' }
      });
    }

    const keysToDelete = new Set<string>();
    const idsToUnindex: string[] = [];

    for (const item of items) {
      const id = item.id.trim();
      idsToUnindex.push(id);
      try {
        const metaObj = await context.env.VIDEOS.get(`${id}.json`);
        if (metaObj) {
          const meta = await metaObj.json() as { versions?: { key: string }[] };
          if (meta.versions && Array.isArray(meta.versions)) {
            for (const ver of meta.versions) {
              if (ver.key === 'original') continue;
              keysToDelete.add(`${id}_${ver.key}.webm`);
              keysToDelete.add(`${id}_${ver.key}.mp4`);
            }
          }
        }
      } catch {}

      keysToDelete.add(`${id}.mp4`);
      keysToDelete.add(`${id}.webm`);
      keysToDelete.add(`${id}.json`);
    }

    await removeManyFromTopicsIndex(context.env.VIDEOS, idsToUnindex).catch(() => {});

    const allKeys = [...keysToDelete];
    const chunkSize = 500;
    for (let i = 0; i < allKeys.length; i += chunkSize) {
      const chunk = allKeys.slice(i, i + chunkSize);
      await context.env.VIDEOS.delete(chunk);
    }

    return new Response(JSON.stringify({ success: true, deleted: items.length, freedKeys: allKeys.length }), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' }
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: String(error) }), {
      status: 500,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' }
    });
  }
};
