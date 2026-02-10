import { removeFromTopicsIndex } from '../../_topics-utils';

interface Env {
  VIDEOS: R2Bucket;
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  try {
    const { id, ext } = await context.request.json() as { id: string; ext: string };

    if (!id) {
      return new Response(JSON.stringify({ error: 'Missing id' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Remove from topics index
    await removeFromTopicsIndex(context.env.VIDEOS, id).catch(() => {});

    // Read metadata to find all versioned files
    try {
      const metaObj = await context.env.VIDEOS.get(`${id}.json`);
      if (metaObj) {
        const meta = await metaObj.json() as { versions?: { key: string }[] };
        if (meta.versions && Array.isArray(meta.versions)) {
          for (const ver of meta.versions) {
            if (ver.key === 'original') continue; // deleted below with base files
            // Delete versioned files for both extensions
            await context.env.VIDEOS.delete(`${id}_${ver.key}.webm`).catch(() => {});
            await context.env.VIDEOS.delete(`${id}_${ver.key}.mp4`).catch(() => {});
          }
        }
      }
    } catch {}

    // Delete base video files
    await context.env.VIDEOS.delete(`${id}.${ext || 'webm'}`);

    // Also try to delete the other format
    if (ext !== 'mp4') {
      await context.env.VIDEOS.delete(`${id}.mp4`).catch(() => {});
    }
    if (ext !== 'webm') {
      await context.env.VIDEOS.delete(`${id}.webm`).catch(() => {});
    }

    // Delete metadata
    await context.env.VIDEOS.delete(`${id}.json`).catch(() => {});

    return new Response(JSON.stringify({ success: true }), {
      headers: { 'Content-Type': 'application/json' }
    });

  } catch (error) {
    return new Response(JSON.stringify({ error: String(error) }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
};;
