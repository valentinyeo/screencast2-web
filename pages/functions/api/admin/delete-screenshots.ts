interface Env {
  VIDEOS: R2Bucket;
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
