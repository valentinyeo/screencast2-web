import { removeFromTopicsIndex } from '../../_topics-utils';

interface Env {
  VIDEOS: R2Bucket;
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  // Auth: /api/admin/* is protected by Cloudflare Access, same as the other admin endpoints
  try {
    const body = await context.request.json() as { ids: string[] };
    const { ids } = body;

    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return new Response(JSON.stringify({ error: 'Missing screenshot ids' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Delete each screenshot and track verification
    const stillExists: string[] = [];

    for (const id of ids) {
      // Extract base ID for topics index cleanup
      const baseId = id.replace(/\.(png|json)$/, '');
      await removeFromTopicsIndex(context.env.VIDEOS, baseId).catch(() => {});

      // Screenshots are stored as {id}.png; callers send ids with or without the extension
      await context.env.VIDEOS.delete(`${baseId}.png`);

      // Verify deletion
      const stillThere = await context.env.VIDEOS.head(`${baseId}.png`);
      if (stillThere) {
        stillExists.push(`${baseId}.png`);
      }
    }

    if (stillExists.length > 0) {
      return new Response(JSON.stringify({
        error: 'Delete verification failed',
        stillExists,
        attempted: ids.length
      }), {
        status: 500,
        headers: {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*'
        }
      });
    }

    return new Response(JSON.stringify({ success: true, deleted: ids.length, verified: true }), {
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*'
      }
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: String(error) }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
};

// Handle CORS preflight
export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, {
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization'
    }
  });
};
