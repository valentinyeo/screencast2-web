import type { Ai } from '@cloudflare/workers-types';
import { processMedia } from './process';
import { checkUploadAuth, corsHeaders } from '../_api-keys';

interface Env {
  VIDEOS: R2Bucket;
  UPLOAD_SECRET: string;
  AI: Ai;
  GEMINI_API_KEY: string;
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
    const screenshot = formData.get('screenshot') as File | null;
    let id = formData.get('id') as string | null;

    if (!screenshot) {
      return new Response(JSON.stringify({ error: 'Missing screenshot' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', ...corsHeaders }
      });
    }

    // If no id provided, generate one. If an id is provided but already exists
    // (photos taken by projects with API keys), generate a fresh one rather
    // than overwriting an existing image.
    if (!id) {
      id = generateId();
    } else {
      const existing = await context.env.VIDEOS.head(`${id}.png`);
      if (existing && auth.project) {
        id = generateId();
      }
    }

    // Upload screenshot as PNG
    await context.env.VIDEOS.put(`${id}.png`, screenshot.stream(), {
      httpMetadata: {
        contentType: 'image/png'
      }
    });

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

    const url = `https://screencast2.com/${id}.png`;

    // Auto-trigger AI processing in the background
    context.waitUntil(processMedia(context.env, id));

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