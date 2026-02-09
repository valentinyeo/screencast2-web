interface Env {
  VIDEOS: R2Bucket;
  UPLOAD_SECRET: string;
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  try {
    const formData = await context.request.formData();
    const video = formData.get('video') as File | null;
    const id = formData.get('id') as string | null;
    const ext = formData.get('ext') as string | null;

    if (!video || !id || !ext) {
      return new Response(JSON.stringify({ error: 'Missing video, id, or ext' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    if (!['webm', 'mp4'].includes(ext)) {
      return new Response(JSON.stringify({ error: 'Invalid extension: must be webm or mp4' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const key = `${id}.${ext}`;

    // Check that the original video exists
    const existing = await context.env.VIDEOS.head(key);
    if (!existing) {
      return new Response(JSON.stringify({ error: 'Video not found in R2' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const contentType = ext === 'mp4' ? 'video/mp4' : 'video/webm';

    // Overwrite with the edited version
    await context.env.VIDEOS.put(key, video.stream(), {
      httpMetadata: { contentType }
    });

    // Clear AI metadata so it can be reprocessed with new content
    try {
      const metaKey = `${id}.json`;
      const metaObj = await context.env.VIDEOS.get(metaKey);
      if (metaObj) {
        const meta = await metaObj.json() as Record<string, any>;
        // Keep filename and date, clear everything else
        const cleaned = {
          filename: meta.filename,
          date: meta.date
        };
        await context.env.VIDEOS.put(metaKey, JSON.stringify(cleaned), {
          httpMetadata: { contentType: 'application/json' }
        });
      }
    } catch {}

    // Trigger re-processing if configured
    if (context.env.UPLOAD_SECRET) {
      const processUrl = new URL('/api/process', context.request.url).toString();
      context.waitUntil(
        fetch(processUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${context.env.UPLOAD_SECRET}`
          },
          body: JSON.stringify({ id })
        }).catch(err => console.error('Re-processing after edit failed:', err))
      );
    }

    return new Response(JSON.stringify({ success: true }), {
      headers: { 'Content-Type': 'application/json' }
    });

  } catch (error) {
    return new Response(JSON.stringify({ error: String(error) }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
};
