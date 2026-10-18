export const ACCESS_TEAM_DOMAIN = 'https://vwo-analyzer.cloudflareaccess.com';
export const ACCESS_AUD = 'cb2b40b860ee2cd7fa716d200b05161503d71029157863f2f62d4993f546b077';

type AccessKey = JsonWebKey & { kid: string };

let cachedKeys: AccessKey[] | undefined;
let keysExpireAt = 0;

export async function fetchAccessKeys(): Promise<AccessKey[]> {
  if (cachedKeys && Date.now() < keysExpireAt) return cachedKeys;

  const response = await fetch(`${ACCESS_TEAM_DOMAIN}/cdn-cgi/access/certs`);
  if (!response.ok) throw new Error('Failed to fetch Access keys');

  const { keys } = await response.json() as { keys: AccessKey[] };
  cachedKeys = keys;
  keysExpireAt = Date.now() + 10 * 60 * 1000;
  return keys;
}

export async function verifyAccessJwt(token: string, getKeys = fetchAccessKeys, now = Date.now()): Promise<boolean> {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return false;

    const decode = (value: string) => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    const header = JSON.parse(new TextDecoder().decode(decode(parts[0])));
    const payload = JSON.parse(new TextDecoder().decode(decode(parts[1])));
    if (header.alg !== 'RS256') return false;
    const audiences = typeof payload.aud === 'string' ? [payload.aud] : payload.aud;
    if (!Array.isArray(audiences) || !audiences.includes(ACCESS_AUD)) return false;
    if (payload.iss !== ACCESS_TEAM_DOMAIN) return false;
    if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || payload.exp * 1000 <= now) return false;

    const keys = await getKeys();
    const jwk = keys.find(key => key.kid === header.kid);
    if (!jwk) return false;
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    return await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, decode(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  } catch {
    return false;
  }
}

export function accessToken(request: Request): string | null {
  return request.headers.get('Cf-Access-Jwt-Assertion')
    ?? request.headers.get('cookie')?.match(/(?:^|;\s*)CF_Authorization=([^;]*)/)?.[1]
    ?? null;
}

export async function isAdmin(request: Request, getKeys = fetchAccessKeys): Promise<boolean> {
  const token = accessToken(request);
  return !!token && await verifyAccessJwt(token, getKeys);
}

export async function requireAccess(request: Request, getKeys = fetchAccessKeys): Promise<Response | null> {
  if (await isAdmin(request, getKeys)) return null;
  return new Response(JSON.stringify({ error: 'Login required' }), {
    status: 401,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
  });
}
