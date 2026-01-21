interface Env {
  VIDEOS: R2Bucket;
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const id = context.params.id as string;

  // Try webm first, then mp4
  let video = await context.env.VIDEOS.get(`${id}.webm`);
  let contentType = 'video/webm';

  if (!video) {
    video = await context.env.VIDEOS.get(`${id}.mp4`);
    contentType = 'video/mp4';
  }

  if (!video) {
    return new Response('Video not found', { status: 404 });
  }

  const headers = new Headers();
  headers.set('Content-Type', contentType);
  headers.set('Accept-Ranges', 'bytes');

  if (video.size) {
    headers.set('Content-Length', video.size.toString());
  }

  // Handle range requests for video seeking
  const range = context.request.headers.get('Range');
  if (range && video.size) {
    const [start, end] = range.replace('bytes=', '').split('-').map(Number);
    const chunkEnd = end || video.size - 1;
    const chunkSize = chunkEnd - start + 1;

    headers.set('Content-Range', `bytes ${start}-${chunkEnd}/${video.size}`);
    headers.set('Content-Length', chunkSize.toString());

    // R2 supports range requests natively
    const rangedVideo = await context.env.VIDEOS.get(`${id}.${contentType === 'video/mp4' ? 'mp4' : 'webm'}`, {
      range: { offset: start, length: chunkSize }
    });

    if (rangedVideo) {
      return new Response(rangedVideo.body, { status: 206, headers });
    }
  }

  return new Response(video.body, { headers });
};
