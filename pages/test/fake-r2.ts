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
      json: async () => JSON.parse(body),
      text: async () => body,
    };
  }

  async head(name: string) {
    return this.objects.has(name) ? { key: name } : null;
  }

  async put(name: string, value: string | ReadableStream | Blob) {
    const body = typeof value === 'string' ? value : await new Response(value).text();
    this.objects.set(name, body);
    return { key: name };
  }
}

export function makeEnv(bucket = new FakeBucket()) {
  return { VIDEOS: bucket as unknown as R2Bucket, UPLOAD_SECRET: 'internal-test-secret', GROQ_API_KEY: '', OPENROUTER: '' };
}

export function makeContext(request: Request, env: ReturnType<typeof makeEnv>) {
  return { request, env, waitUntil: (p: Promise<unknown>) => { p.catch(() => {}); } } as unknown as EventContext<typeof env, any, Record<string, unknown>>;
}
