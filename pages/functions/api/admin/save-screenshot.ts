interface Env {
  VIDEOS: R2Bucket;
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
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

    if (!id.endsWith('.png')) {
      return new Response(JSON.stringify({ error: 'Invalid key: must end with .png' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const existing = await context.env.VIDEOS.head(id);
    if (!existing) {
      return new Response(JSON.stringify({ error: 'Screenshot not found in R2' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    await context.env.VIDEOS.put(id, screenshot.stream(), {
      httpMetadata: { contentType: 'image/png' }
    });

    const origin = new URL(context.request.url).origin;
    const edgeCache = (globalThis as { caches?: { default?: Cache } }).caches?.default;
    if (edgeCache) {
      await Promise.allSettled([
        edgeCache.delete(new Request(`${origin}/${id}`)),
        edgeCache.delete(new Request(`${origin}/${id}?raw`))
      ]);
    }

    return new Response(JSON.stringify({ success: true }), {
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'private, no-store'
      }
    });

  } catch (error) {
    return new Response(JSON.stringify({ error: String(error) }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
};
