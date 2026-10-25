import assert from 'node:assert/strict';
import { Script, createContext } from 'node:vm';
import { editorSave, nodes, parse, ts } from './correction-source.mjs';

export async function saveContract(text, { extension = 'webm', noAudio = false } = {}) {
  const commands = [], writes = [], uploads = [], workers = [], workerViolations = [];
  const blobs = new Map();
  const ui = () => ({ style: {}, classList: { add() {}, remove() {} } });
  class Blob {
    constructor(parts, options) { this.parts = parts; this.type = options?.type; this.size = 1; }
  }
  class URL extends globalThis.URL {
    static createObjectURL(blob) {
      const url = 'blob:contract-' + blobs.size;
      blobs.set(url, blob.parts.join(''));
      return url;
    }
  }
  class Worker {
    constructor(url) {
      const address = String(url);
      workers.push(address);
      if (!blobs.has(address)) {
        workerViolations.push('cross-origin worker URL');
        return;
      }
      const worker = parse(blobs.get(address), 'worker.js');
      const relative = nodes(worker, n => (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) && n.moduleSpecifier && /^\./.test(n.moduleSpecifier.text)
        || ts.isCallExpression(n) && (n.expression.kind === ts.SyntaxKind.ImportKeyword || n.expression.getText(worker) === 'importScripts') && n.arguments.some(arg => /^\./.test(arg.text ?? '')));
      if (relative.length) workerViolations.push('relative import in blob worker');
    }
  }
  const context = createContext({
    cuts: [{ start: 2.25, end: 3.5 }, { start: 6, end: 7 }], duration: 10,
    VIDEO_ID: 'contract-video', VIDEO_EXT: extension,
    saveBtn: ui(), processingLog: ui(), processingOverlay: ui(), processingStatus: ui(), progressFill: ui(),
    logStep() {}, alert(message) { throw new Error(message); }, console: { error() {} },
    Blob, URL, Worker,
    FormData: class { append() {} },
    XMLHttpRequest: class {
      upload = {};
      status = 200;
      responseText = '{}';
      open(method, url) { uploads.push({ method, url }); }
      send() { this.onload(); }
    },
    setTimeout() {}, window: { location: {} },
    async fetch(url, options) {
      uploads.push({ method: options.method, url });
      return { ok: true, status: 200, json: async () => ({}) };
    },
    async importModule(url) {
      if (/\/util@/.test(url)) return {
        fetchFile: async () => new Uint8Array([1, 2, 3, 4]),
        toBlobURL: async url => {
          if (!/\/ffmpeg-core\.(?:js|wasm)(?:\?|$)/.test(url)) workerViolations.push('downloaded worker bootstrap');
          return URL.createObjectURL(new Blob([''], { type: 'application/wasm' }));
        },
      };
      assert.match(url, /\/@ffmpeg\/ffmpeg@/, 'only FFmpeg and its utility module may be imported');
      return { FFmpeg: class {
        constructor() { new context.Worker(new URL('https://cdn.invalid/ffmpeg/worker.js')); }
        on() {}
        async load() { new context.Worker(new URL('https://cdn.invalid/ffmpeg/worker.js')); }
        async writeFile(name, data) { writes.push({ name, size: data.byteLength }); }
        async exec(args) { commands.push(Array.from(args)); return noAudio && commands.length === 1 ? 1 : 0; }
        async readFile() { return new Uint8Array([1]); }
      } };
    },
  });
  const run = new Script('(' + editorSave(text) + ')()').runInContext(context, { timeout: 1000 });
  await run;
  assert.ok(!String(context.processingStatus.textContent).startsWith('Error:'), `editor harness failed: ${context.processingStatus.textContent}`);
  assert.deepEqual(uploads, [{ method: 'POST', url: '/api/admin/save-video' }], 'save must reach the guarded upload');
  assert.deepEqual(writes[0], { name: 'input.' + extension, size: 4 }, 'save must process the input media');
  return { commands, workers, workerViolations, restoredWorker: context.Worker === Worker };
}
