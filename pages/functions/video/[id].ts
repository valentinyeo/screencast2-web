interface Env {
  VIDEOS: R2Bucket;
}

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const id = context.params.id as string;
  const url = new URL(context.request.url);
  const downloadFilename = url.searchParams.get('download');

  // Try webm first, then mp4
  let video = await context.env.VIDEOS.get(`${id}.webm`);
  let contentType = 'video/webm';
  let ext = 'webm';

  if (!video) {
    video = await context.env.VIDEOS.get(`${id}.mp4`);
    contentType = 'video/mp4';
    ext = 'mp4';
  }

  if (!video) {
    return new Response('Video not found', { status: 404 });
  }

  const headers = new Headers();
  headers.set('Content-Type', contentType);
  headers.set('Accept-Ranges', 'bytes');

  // If download param is set, force download with Content-Disposition
  if (downloadFilename) {
    const filename = downloadFilename.endsWith(`.${ext}`) ? downloadFilename : `${downloadFilename}.${ext}`;
    headers.set('Content-Disposition', `attachment; filename="${filename}"`);
  }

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
