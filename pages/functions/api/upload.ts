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
    const video = formData.get('video') as File | null;
    const metadata = formData.get('metadata') as string | null;
    const id = formData.get('id') as string | null;

    if (!video || !id) {
      return new Response(JSON.stringify({ error: 'Missing video or id' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Determine file extension
    const ext = video.name.endsWith('.mp4') ? 'mp4' : video.name.endsWith('.png') ? 'png' : 'webm';

    // Upload video/screenshot
    const contentType = ext === 'png' ? 'image/png' : video.type || `video/${ext}`;
    await context.env.VIDEOS.put(`${id}.${ext}`, video.stream(), {
      httpMetadata: { contentType }
    });

    // Upload metadata if provided
    if (metadata) {
      await context.env.VIDEOS.put(`${id}.json`, metadata, {
        httpMetadata: {
          contentType: 'application/json'
        }
      });
    }

    const url = `https://screencast2.com/${id}`;

    // Check if metadata already has transcript — if so, skip server-side processing
    let hasTranscript = false;
    if (metadata) {
      try {
        const parsed = JSON.parse(metadata);
        hasTranscript = !!parsed.transcript;
      } catch {}
    }

    // Trigger server-side AI processing in background if no transcript exists
    if (!hasTranscript && (context.env.GROQ_API_KEY || context.env.OPENROUTER)) {
      const processUrl = new URL('/api/process', context.request.url).toString();
      context.waitUntil(
        fetch(processUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${context.env.UPLOAD_SECRET}`
          },
          body: JSON.stringify({ id })
        }).catch(err => console.error('Background processing failed:', err))
      );
    }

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
