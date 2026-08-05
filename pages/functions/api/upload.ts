import { checkUploadAuth, corsHeaders } from '../_api-keys';

interface Env {
  VIDEOS: R2Bucket;
  UPLOAD_SECRET: string;
  GROQ_API_KEY: string;
  OPENROUTER: string;
}

function generateId(length = 8): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  // Auth: internal UPLOAD_SECRET OR per-project API key
  const auth = await checkUploadAuth(context.request, context.env);
  if (!auth.authorized) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json', ...corsHeaders }
    });
  }

  try {
    const formData = await context.request.formData();
    const video = formData.get('video') as File | null;
    const metadata = formData.get('metadata') as string | null;
    let id = formData.get('id') as string | null;

    if (!video) {
      return new Response(JSON.stringify({ error: 'Missing video' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', ...corsHeaders }
      });
    }

    // If no id provided, generate one. If an id is provided but already exists
    // (from API-key projects), generate a fresh one rather than overwriting.
    if (!id) {
      id = generateId();
    } else {
      const extCheck = video.name.endsWith('.mp4') ? 'mp4' : 'webm';
      const existing = await context.env.VIDEOS.head(`${id}.${extCheck}`);
      if (existing && auth.project) {
        id = generateId();
      }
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

    // Record attribution in metadata so the dashboard shows which project uploaded it
    if (auth.project) {
      try {
        const existingMeta = await context.env.VIDEOS.get(`${id}.json`);
        const meta = existingMeta ? await existingMeta.json() as Record<string, unknown> : {};
        meta.source = auth.project;
        await context.env.VIDEOS.put(`${id}.json`, JSON.stringify(meta), {
          httpMetadata: { contentType: 'application/json' }
        });
      } catch {}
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
        ...corsHeaders
      }
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: String(error) }), {
      status: 500,
      headers: { 'Content-Type': 'application/json', ...corsHeaders }
    });
  }
};

// Handle CORS preflight
export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { headers: corsHeaders });
};