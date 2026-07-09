import { listAllR2Objects } from '../_r2-list';

interface Env {
  VIDEOS: R2Bucket;
  UPLOAD_SECRET: string;
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  // Simple auth check (optional for listing)
  const authHeader = context.request.headers.get('Authorization');
  const expectedAuth = `Bearer ${context.env.UPLOAD_SECRET}`;

  if (authHeader !== expectedAuth) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' }
    });
  }

  try {
    const objects = await listAllR2Objects(context.env.VIDEOS);

    // Filter for screenshots (PNG files)
    const screenshots: Array<{
      id: string;
      filename: string;
      date: string;
      size: number;
      url: string;
    }> = [];

    for (const obj of objects) {
      if (obj.key.endsWith('.png')) {
        const id = obj.key.replace('.png', '');
        screenshots.push({
          id: obj.key,
          filename: obj.key,
          date: obj.uploaded.toISOString(),
          size: obj.size,
          url: `https://screencast2.com/${obj.key}`
        });
      }
    }

    // Sort by date (newest first)
    screenshots.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    return new Response(JSON.stringify({
      success: true,
      count: screenshots.length,
      screenshots
    }), {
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
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization'
    }
  });
};
