import { processMedia } from './process';

interface Env {
  VIDEOS: R2Bucket;
  UPLOAD_SECRET: string;
  GROQ_API_KEY: string;
  OPENROUTER: string;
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
    const formData = await context.request.formData();
    const screenshot = formData.get('screenshot') as File | null;
    const id = formData.get('id') as string | null;

    if (!screenshot || !id) {
      return new Response(JSON.stringify({ error: 'Missing screenshot or id' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Upload screenshot as PNG
    await context.env.VIDEOS.put(`${id}.png`, screenshot.stream(), {
      httpMetadata: {
        contentType: 'image/png'
      }
    });

    const url = `https://screencast2.com/${id}.png`;

    // Auto-trigger AI processing in the background
    context.waitUntil(processMedia(context.env, id));

    return new Response(JSON.stringify({ success: true, url, id }), {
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
