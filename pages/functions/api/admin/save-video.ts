import { listingMeta } from '../../_listing-meta';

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

    const originalKey = `${id}.${ext}`;

    const existing = await context.env.VIDEOS.head(originalKey);
    if (!existing) {
      return new Response(JSON.stringify({ error: 'Video not found in R2' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const contentType = ext === 'mp4' ? 'video/mp4' : 'video/webm';

    const versionKey = `edit_${Date.now()}`;
    const versionedR2Key = `${id}_${versionKey}.${ext}`;

    await context.env.VIDEOS.put(versionedR2Key, video.stream(), {
      httpMetadata: { contentType }
    });

    const versionHead = await context.env.VIDEOS.head(versionedR2Key);
    const versionSize = versionHead?.size || 0;

    const metaKey = `${id}.json`;
    const metaObj = await context.env.VIDEOS.get(metaKey);
    let meta: Record<string, any> = {};
    if (metaObj) {
      meta = await metaObj.json() as Record<string, any>;
    }

    if (!meta.versions || !Array.isArray(meta.versions)) {
      meta.versions = [{
        key: 'original',
        date: meta.date || new Date().toISOString(),
        size: existing.size || 0
      }];
    }

    meta.versions.push({
      key: versionKey,
      date: new Date().toISOString(),
      size: versionSize
    });

    meta.activeVersion = versionKey;

    delete meta.transcript;
    delete meta.transcriptSegments;
    delete meta.summary;
    delete meta.scenes;
    delete meta.keyframes;

    await context.env.VIDEOS.put(metaKey, JSON.stringify(meta), {
      httpMetadata: { contentType: 'application/json' },
      customMetadata: listingMeta(meta),
    });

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

    return new Response(JSON.stringify({ success: true, version: versionKey }), {
      headers: { 'Content-Type': 'application/json' }
    });

  } catch (error) {
    return new Response(JSON.stringify({ error: String(error) }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
};
