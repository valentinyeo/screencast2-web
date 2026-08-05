// Admin API key management endpoints
// GET  /api/admin/api-keys           — list all keys (no plaintext shown)
// POST /api/admin/api-keys           — create/revoke keys
//   { action: "create", project: "name" } → returns { key: "sc2_live_..." }
//   { action: "revoke", project: "name" }  → returns { revoked: number }
// Auth: Bearer UPLOAD_SECRET

import { createApiKey, revokeApiKey, listApiKeys, corsHeaders } from '../../_api-keys';

interface Env {
  VIDEOS: R2Bucket;
  UPLOAD_SECRET: string;
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  // Auth: UPLOAD_SECRET only (admin operation)
  const authHeader = context.request.headers.get('Authorization');
  if (authHeader !== `Bearer ${context.env.UPLOAD_SECRET}`) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json', ...corsHeaders }
    });
  }

  try {
    const keys = await listApiKeys(context.env);
    // Return metadata without the hash (not useful externally)
    const safe = keys.map(({ hash: _hash, ...rest }) => rest);
    return new Response(JSON.stringify({ success: true, keys: safe }), {
      headers: { 'Content-Type': 'application/json', ...corsHeaders }
    });
  } catch (error) {
    return new Response(JSON.stringify({ error: String(error) }), {
      status: 500,
      headers: { 'Content-Type': 'application/json', ...corsHeaders }
    });
  }
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  // Auth: UPLOAD_SECRET only (admin operation)
  const authHeader = context.request.headers.get('Authorization');
  if (authHeader !== `Bearer ${context.env.UPLOAD_SECRET}`) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json', ...corsHeaders }
    });
  }

  try {
    const body = await context.request.json() as { action: string; project: string };

    if (!body.project || !body.project.trim()) {
      return new Response(JSON.stringify({ error: 'Missing project name' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json', ...corsHeaders }
      });
    }

    const project = body.project.trim();

    if (body.action === 'create') {
      const key = await createApiKey(context.env, project);
      return new Response(JSON.stringify({
        success: true,
        project,
        key,
        note: 'Save this key — it will never be shown again.'
      }), {
        headers: { 'Content-Type': 'application/json', ...corsHeaders }
      });
    }

    if (body.action === 'revoke') {
      const revoked = await revokeApiKey(context.env, project);
      return new Response(JSON.stringify({
        success: true,
        project,
        revoked
      }), {
        headers: { 'Content-Type': 'application/json', ...corsHeaders }
      });
    }

    return new Response(JSON.stringify({ error: 'Invalid action. Use "create" or "revoke".' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', ...corsHeaders }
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