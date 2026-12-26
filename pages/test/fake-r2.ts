import type { Ai } from '@cloudflare/workers-types';

export class FakeBucket {
  objects = new Map<string, string>();

  async list() {
    return {
      objects: [...this.objects].map(([key, body]) => ({ key, size: body.length, uploaded: new Date(0), customMetadata: {} })),
      truncated: false,
    };
  }

  async get(name: string) {
    const body = this.objects.get(name);
    if (body === undefined) return null;
    return {
      body,
      httpEtag: `"etag-${name}"`,
      json: async () => JSON.parse(body),
      text: async () => body,
      arrayBuffer: async () => new TextEncoder().encode(body).buffer,
    };
  }

  async head(name: string) {
    return this.objects.has(name) ? { key: name, size: this.objects.get(name)?.length ?? 0 } : null;
  }

  async put(name: string, value: string | ReadableStream | Blob) {
    const body = typeof value === 'string' ? value : await new Response(value).text();
    this.objects.set(name, body);
    return { key: name };
  }

  async delete(keys: string | string[]) {
    const list = Array.isArray(keys) ? keys : [keys];
    for (const key of list) {
      this.objects.delete(key);
    }
  }
}

export function makeEnv(bucket = new FakeBucket()) {
  const ai = {
    calls: [] as Array<{ model: string; input: unknown }>,
    async run(model: string, input: unknown) {
      this.calls.push({ model, input });
      return {
        text: ' hello world from the test',
        segments: [
          { start: 0, end: 1.5, text: ' hello world', words: [] },
          { start: 1.5, end: 3, text: ' from the test', words: [] },
        ],
      };
    },
  };
  return { VIDEOS: bucket as unknown as R2Bucket, UPLOAD_SECRET: 'internal-test-secret', AI: ai as unknown as Ai & typeof ai, GEMINI_API_KEY: '' };
}

export function makeContext(request: Request, env: ReturnType<typeof makeEnv>) {
  return { request, env, waitUntil: (p: Promise<unknown>) => { p.catch(() => {}); } } as unknown as EventContext<typeof env, any, Record<string, unknown>>;
}
