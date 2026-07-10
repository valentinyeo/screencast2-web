import { listingMeta } from '../../_listing-meta';

interface Env {
  VIDEOS: R2Bucket;
  UPLOAD_SECRET?: string;
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  try {
    const { id, version } = await context.request.json() as { id: string; version: string };

    if (!id || !version) {
      return new Response(JSON.stringify({ error: 'Missing id or version' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const metaKey = `${id}.json`;
    const metaObj = await context.env.VIDEOS.get(metaKey);
    if (!metaObj) {
      return new Response(JSON.stringify({ error: 'Metadata not found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const meta = await metaObj.json() as Record<string, any>;

    // Validate that the requested version exists
    if (version !== 'original' && meta.versions) {
      const found = meta.versions.find((v: { key: string }) => v.key === version);
      if (!found) {
        return new Response(JSON.stringify({ error: 'Version not found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json' }
        });
      }
    }

    // Update active version (null means original)
    meta.activeVersion = version === 'original' ? null : version;

    // Clear AI metadata so it can be reprocessed for the active version
    delete meta.transcript;
    delete meta.transcriptSegments;
    delete meta.summary;
    delete meta.scenes;
    delete meta.keyframes;

    await context.env.VIDEOS.put(metaKey, JSON.stringify(meta), {
      httpMetadata: { contentType: 'application/json' },
      customMetadata: listingMeta(meta),
    });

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
        }).catch(err => console.error('Re-processing after revert failed:', err))
      );
    }

    return new Response(JSON.stringify({ success: true, activeVersion: meta.activeVersion }), {
      headers: { 'Content-Type': 'application/json' }
    });

  } catch (error) {
    return new Response(JSON.stringify({ error: String(error) }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
};
