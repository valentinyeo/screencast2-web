import { removeFromTopicsIndex } from '../_topics-utils';

interface Env {
  VIDEOS: R2Bucket;
  UPLOAD_SECRET: string;
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  try {
    const { ids } = await context.request.json() as { ids: string[] };

    if (!ids || !Array.isArray(ids) || ids.length === 0) {
      return new Response(JSON.stringify({ error: 'Missing or invalid ids array' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Remove from topics index for each item
    for (const id of ids) {
      const baseId = id.replace(/\.(png|webm|mp4|json)$/, '');
      await removeFromTopicsIndex(context.env.VIDEOS, baseId).catch(() => {});
    }

    // Delete all screenshots in parallel
    const deletePromises = ids.map(id =>
      context.env.VIDEOS.delete(id).catch(err => {
        console.error(`Failed to delete ${id}:`, err);
        return null;
      })
    );

    await Promise.all(deletePromises);

    return new Response(JSON.stringify({
      success: true,
      deleted: ids.length
    }), {
      headers: { 'Content-Type': 'application/json' }
    });

  } catch (error) {
    return new Response(JSON.stringify({ error: String(error) }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' }
    });
  }
};
