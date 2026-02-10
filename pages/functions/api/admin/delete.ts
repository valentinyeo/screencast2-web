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

    // Delete video file
    await context.env.VIDEOS.delete(`${id}.${ext || 'webm'}`);

    // Also try to delete mp4 version if exists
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
};
