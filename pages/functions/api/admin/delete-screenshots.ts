import { removeFromTopicsIndex } from '../../_topics-utils';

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
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const stillExists: string[] = [];

    for (const id of ids) {
      const baseId = id.replace(/\.(png|json)$/, '');
      await removeFromTopicsIndex(context.env.VIDEOS, baseId).catch(() => {});

      await context.env.VIDEOS.delete(`${baseId}.png`);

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

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, {
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization'
    }
  });
};
