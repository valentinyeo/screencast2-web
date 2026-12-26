export const onRequestGet: PagesFunction = async (context) => {
  const id = context.params.id as string;

  if (!/^[A-Za-z0-9_-]+\.png$/.test(id)) {
    return new Response('Not a screenshot', { status: 400 });
  }

  const url = new URL(context.request.url);
  if (url.searchParams.get('popup') === '1') {
    const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>Signed in</title></head>
<body style="background:#111;color:#fff;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0">
<p>Signed in. Returning to editor...</p>
<script>
if (window.opener && !window.opener.closed) {
  window.opener.postMessage({ type: 'sc2-auth-ok' }, window.location.origin);
  window.close();
} else {
  window.location.replace('/${id}?edit=1&login=1');
}
</script>
</body>
</html>`;
    return new Response(html, {
      headers: {
        'Content-Type': 'text/html;charset=utf-8',
        'Cache-Control': 'private, no-store'
      }
    });
  }

  return new Response(null, {
    status: 302,
    headers: {
      'Location': `/${id}?edit=1&login=1`,
      'Cache-Control': 'private, no-store'
    }
  });
};
