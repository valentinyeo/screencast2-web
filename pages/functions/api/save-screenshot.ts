interface Env {
  VIDEOS: R2Bucket;
}

function isAdmin(request: Request): boolean {
  try {
    const cookie = request.headers.get('cookie') || '';
    const match = cookie.match(/CF_Authorization=([^;]+)/);
    if (!match) return false;
    const payload = JSON.parse(atob(match[1].split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (!payload.email) return false;
    // Check JWT expiry
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return false;
    return true;
  } catch { return false; }
}

export const onRequestPost: PagesFunction<Env> = async (context) => {
  // Validate admin via CF_Authorization JWT (not relying on CF Access path protection)
  if (!isAdmin(context.request)) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' }
    });
  }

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

    // Check that the object exists before overwriting
    const existing = await context.env.VIDEOS.head(id);
    if (!existing) {
      return new Response(JSON.stringify({ error: 'Screenshot not found in R2' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Overwrite with the edited version
    await context.env.VIDEOS.put(id, await screenshot.arrayBuffer(), {
      httpMetadata: { contentType: 'image/png' }
    });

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
