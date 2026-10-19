export const onRequestGet: PagesFunction = async (context) => {
  const id = context.params.id as string;

  if (!/^[A-Za-z0-9_-]+\.png$/.test(id)) {
    return new Response('Not a screenshot', { status: 400 });
  }

  return new Response(null, {
    status: 302,
    headers: {
      'Location': `/${id}?edit=1&login=1`,
      'Cache-Control': 'private, no-store'
    }
  });
};
