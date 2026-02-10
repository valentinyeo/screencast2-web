import { removeFromTopicsIndex } from '../_topics-utils';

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
    const body = await context.request.json() as { id: string };
    const { id } = body;

    if (!id) {
      return new Response(JSON.stringify({ error: 'Missing video id' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Remove from topics index before deleting
    await removeFromTopicsIndex(context.env.VIDEOS, id).catch(() => {});

    // Delete video files (try both mp4 and webm)
    await context.env.VIDEOS.delete(`${id}.mp4`);
    await context.env.VIDEOS.delete(`${id}.webm`);

    // Delete metadata
    await context.env.VIDEOS.delete(`${id}.json`);

    // Verify deletion - check that files no longer exist
    const [mp4Still, webmStill, jsonStill] = await Promise.all([
      context.env.VIDEOS.head(`${id}.mp4`),
      context.env.VIDEOS.head(`${id}.webm`),
      context.env.VIDEOS.head(`${id}.json`)
    ]);

    const stillExists = [];
    if (mp4Still) stillExists.push(`${id}.mp4`);
    if (webmStill) stillExists.push(`${id}.webm`);
    if (jsonStill) stillExists.push(`${id}.json`);

    if (stillExists.length > 0) {
      return new Response(JSON.stringify({
        error: 'Delete verification failed',
        stillExists
      }), {
        status: 500,
        headers: {
          'Content-Type': 'application/json',
          'Access-Control-Allow-Origin': '*'
        }
      });
    }

    return new Response(JSON.stringify({ success: true, verified: true }), {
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
