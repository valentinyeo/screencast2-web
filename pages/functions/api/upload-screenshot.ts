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

    if (!id) {
      id = generateId();
    } else {
      const existing = await context.env.VIDEOS.head(`${id}.png`);
      if (existing && auth.project) {
        id = generateId();
      }
    }

    await context.env.VIDEOS.put(`${id}.png`, screenshot.stream(), {
      httpMetadata: {
        contentType: 'image/png'
      }
    });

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

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { headers: corsHeaders });
};