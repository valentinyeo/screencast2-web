import type { PagesFunction } from '@cloudflare/workers-types';

export interface ApiKeyEntry {
  project: string;
  created: string;
  revoked?: boolean;
  lastUsed?: string;
}

interface ApiKeysFile {
  version: number;
  keys: Record<string, ApiKeyEntry>;
}

const KEYS_FILE = '_api-keys.json';
const KEY_PREFIX = 'sc2_live_';

export interface Env {
  VIDEOS: R2Bucket;
  UPLOAD_SECRET: string;
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
}

function randomHex(bytes: number): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr).map(b => b.toString(16).padStart(2, '0')).join('');
}

export function generateApiKey(): string {
  return KEY_PREFIX + randomHex(16);
}

async function readKeysFile(env: Env): Promise<ApiKeysFile> {
  try {
    const obj = await env.VIDEOS.get(KEYS_FILE);
    if (!obj) return { version: 1, keys: {} };
    const data = await obj.json() as ApiKeysFile;
    return { version: 1, keys: data.keys || {} };
  } catch {
    return { version: 1, keys: {} };
  }
}

async function writeKeysFile(env: Env, file: ApiKeysFile): Promise<void> {
  await env.VIDEOS.put(KEYS_FILE, JSON.stringify(file, null, 2), {
    httpMetadata: { contentType: 'application/json' },
  });
}

export async function createApiKey(env: Env, project: string): Promise<string> {
  const key = generateApiKey();
  const hash = await sha256Hex(key);
  const file = await readKeysFile(env);
  file.keys[hash] = { project, created: new Date().toISOString() };
  await writeKeysFile(env, file);
  return key;
}

export async function revokeApiKey(env: Env, project: string): Promise<number> {
  const file = await readKeysFile(env);
  let revoked = 0;
  for (const [hash, entry] of Object.entries(file.keys)) {
    if (entry.project === project && !entry.revoked) {
      file.keys[hash] = { ...entry, revoked: true };
      revoked++;
    }
  }
  if (revoked > 0) await writeKeysFile(env, file);
  return revoked;
}

export async function listApiKeys(env: Env): Promise<Array<ApiKeyEntry & { hash: string }>> {
  const file = await readKeysFile(env);
  return Object.entries(file.keys).map(([hash, entry]) => ({ ...entry, hash }));
}

export async function validateApiKey(env: Env, token: string): Promise<string | null> {
  if (!token.startsWith(KEY_PREFIX)) return null;
  const hash = await sha256Hex(token);
  const file = await readKeysFile(env);
  const entry = file.keys[hash];
  if (!entry || entry.revoked) return null;
  if (entry.lastUsed !== new Date().toISOString().slice(0, 10)) {
    file.keys[hash] = { ...entry, lastUsed: new Date().toISOString() };
    writeKeysFile(env, file).catch(() => {});
  }
  return entry.project;
}

export async function checkUploadAuth(
  request: Request,
  env: Env
): Promise<{ authorized: boolean; project?: string; internal?: boolean }> {
  const authHeader = request.headers.get('Authorization');
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  if (!token) return { authorized: false };

  if (env.UPLOAD_SECRET && token === env.UPLOAD_SECRET) {
    return { authorized: true, internal: true };
  }

  const project = await validateApiKey(env, token);
  if (project) return { authorized: true, project };

  return { authorized: false };
}

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export type { PagesFunction };