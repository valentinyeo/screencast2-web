import { removeFromTopicsIndex } from '../../_topics-utils';

interface Env {
  VIDEOS: R2Bucket;
  UPLOAD_SECRET: string;
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  // Simple auth check
  const authHeader = context.request.headers.get('Authorization');
  const expectedAuth = `Bearer ${context.env.UPLOAD_SECRET}`;

  if (authHeader !== expectedAuth) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' }
    });
  }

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

      // Screenshots are stored as {id}.png
      await context.env.VIDEOS.delete(`${id}.png`);

      // Verify deletion
      const stillThere = await context.env.VIDEOS.head(`${id}.png`);
      if (stillThere) {
        stillExists.push(`${id}.png`);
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
