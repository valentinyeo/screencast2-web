import assert from 'node:assert/strict';
import { source } from './correction-source.mjs';
import { saveContract } from './editor-contract.mjs';

const file = 'pages/functions/edit/video/[id].ts';
const fixes = ['19b6874', '2921370', 'd7e2e98', '9c44bdf'];
const kept = [[0, 2.25], [3.5, 6], [7, 10]];

function verify({ commands }, extension, noAudio) {
  assert.equal(commands.length, noAudio ? 2 : 1, 'Video cutting contract: encode one trim/concat graph, with one video-only retry if audio is absent');
  for (const [index, args] of commands.entries()) {
    assert.ok(!args.includes('copy') && !args.includes('-to'), 'Video cutting contract: never stream-copy arbitrary cuts or seek with an absolute end');
    assert.deepEqual(args.slice(0, 2), ['-i', 'input.' + extension]);
    const graph = args[args.indexOf('-filter_complex') + 1];
    const audio = index === 0;
    const filters = kept.flatMap(([start, end], i) => {
      const range = start.toFixed(4) + ':' + end.toFixed(4);
      return [
        `[0:v]trim=${range},setpts=PTS-STARTPTS[v${i}]`,
        ...(audio ? [`[0:a]atrim=${range},asetpts=PTS-STARTPTS[a${i}]`] : []),
      ];
    });
    filters.push(kept.map((_, i) => `[v${i}]` + (audio ? `[a${i}]` : '')).join('') + `concat=n=3:v=1:a=${audio ? 1 : 0}[outv]` + (audio ? '[outa]' : ''));
    assert.equal(graph, filters.join(';'), 'Video cutting contract: preserve exact kept intervals and reset timestamps before concatenation');
    assert.equal(args[args.indexOf('-c:v') + 1], extension === 'mp4' ? 'libx264' : 'libvpx');
    assert.ok(args.includes('[outv]'));
    if (audio) {
      assert.ok(args.includes('[outa]'));
      assert.equal(args[args.indexOf('-c:a') + 1], extension === 'mp4' ? 'aac' : 'libvorbis');
    } else assert.ok(args.includes('-an'));
    assert.equal(args.at(-1), 'output.' + extension);
  }
}

for (const extension of ['webm', 'mp4']) {
  for (const noAudio of [false, true]) verify(await saveContract(source(file), { extension, noAudio }), extension, noAudio);
}
for (const fix of fixes) {
  const result = await saveContract(source(file, fix + '^'));
  assert.throws(() => verify(result, 'webm', false), /Video cutting contract/, `${fix}^ must reject the real broken cutting pipeline`);
  console.log(`${fix}^: rejected broken cutting pipeline`);
}
console.log('Video cuts: current contract and all historical controls passed');
