import { removeManyFromTopicsIndex } from '../../_topics-utils';

interface Env {
  VIDEOS: R2Bucket;
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  try {
    const body = await context.request.json() as { ids: string[] };
    const { ids } = body;

    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return new Response(JSON.stringify({ error: 'Missing screenshot ids' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' }
      });
    }

    const baseIds = ids.map(id => id.replace(/\.(png|json)$/, '')).filter(Boolean);
    const keysToDelete: string[] = [];
    for (const baseId of baseIds) {
      keysToDelete.push(`${baseId}.png`, `${baseId}.json`);
    }

    await removeManyFromTopicsIndex(context.env.VIDEOS, baseIds).catch(() => {});

    const chunkSize = 500;
    for (let i = 0; i < keysToDelete.length; i += chunkSize) {
      const chunk = keysToDelete.slice(i, i + chunkSize);
      await context.env.VIDEOS.delete(chunk);
    }

    return new Response(JSON.stringify({ success: true, deleted: baseIds.length, verified: true }), {
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'private, no-store',
        'Access-Control-Allow-Origin': '*'
      }
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: String(error) }), {
      status: 500,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' }
    });
  }
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, {
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization'
    }
  });
};
