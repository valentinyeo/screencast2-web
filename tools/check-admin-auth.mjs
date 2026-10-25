import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { loadHandler, nodes, parse, root, source, ts } from './correction-source.mjs';

function violations(file, text) {
  const tree = parse(text, file);
  const issues = [];
  const calls = nodes(tree, ts.isCallExpression);
  if (file !== 'pages/functions/_access.ts' && text.includes('CF_Authorization')) {
    issues.push('unsigned-cookie: _access.ts alone owns the authorization cookie; import isAdmin or requireAccess');
  }
  const secrets = new Set(['UPLOAD_SECRET', 'GEMINI_API_KEY']);
  const secretReads = n => ts.isPropertyAccessExpression(n) && secrets.has(n.name.text)
    || ts.isElementAccessExpression(n) && secrets.has(n.argumentExpression?.text);
  const rendersHtml = nodes(tree, n => ts.isTemplateExpression(n) && /<!doctype|<html/i.test(n.head.text)).length > 0;
  if (rendersHtml && nodes(tree, secretReads).length) issues.push('browser-credential: page handlers must leave credentials to server-side Access-gated proxies');
  if (/\/api\/admin\/(?:save-screenshot|delete-screenshots|rebuild-topics)\.ts$/.test(file)
    && nodes(tree, secretReads).length && calls.some(n => /\.headers\.get$/.test(n.expression.getText(tree)) && n.arguments[0]?.text === 'Authorization')) {
    issues.push('browser-bearer: browser admin actions use Access, not the upload bearer');
  }
  return issues;
}

function files(dir) {
  return readdirSync(root + dir, { withFileTypes: true }).flatMap(entry => {
    const file = dir + '/' + entry.name;
    return entry.isDirectory() ? files(file) : file.endsWith('.ts') ? [file] : [];
  });
}

async function editorRedirects(file, text) {
  const { onRequestGet } = loadHandler(text, {
    './_access': { isAdmin: async () => false },
    '../_access': { isAdmin: async () => false },
  });
  assert.equal(typeof onRequestGet, 'function');
  for (const cookie of ['', 'CF_Authorization=x.' + btoa(JSON.stringify({ email: 'forged@example.invalid' })) + '.x']) {
    for (const login of [false, true]) {
      const path = file.includes('/edit/') ? '/edit/shot.png' : '/shot.png?edit=1';
      const url = new URL(path, 'https://contract.invalid');
      if (login) url.searchParams.set('login', '1');
      const response = await onRequestGet({
        params: { id: 'shot.png' }, request: new Request(url, { headers: { cookie } }),
        env: { VIDEOS: { head: async () => ({ size: 4 }) } },
      });
      assert.equal(response.status, login ? 200 : 302, 'editor-login: send logged-out editors through Access, with a no-loop guard');
      if (!login) {
        assert.equal(response.headers.get('Location'), '/admin/edit/shot.png');
        assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
      } else assert.ok((await response.text()).includes('/api/admin/save-screenshot'));
    }
  }
}

for (const file of files('pages/functions')) assert.deepEqual(violations(file, source(file)), [], file);
for (const file of ['pages/functions/[id].ts', 'pages/functions/edit/[id].ts']) await editorRedirects(file, source(file));

for (const blocked of [false, true]) {
  const denied = new Response('denied', { status: 401 });
  const { onRequest } = loadHandler(source('pages/functions/api/admin/_middleware.ts'), {
    '../../_access': { requireAccess: async () => blocked ? denied : null },
  });
  let next = 0;
  const allowed = new Response('allowed');
  assert.equal(await onRequest({ request: new Request('https://contract.invalid'), next: () => { next++; return allowed; } }), blocked ? denied : allowed);
  assert.equal(next, blocked ? 0 : 1, 'Access middleware must guard every admin action');
}

const controls = [
  ['cb46575^', 'pages/functions/[id].ts', 'unsigned-cookie'],
  ['97452e3', 'pages/functions/[id].ts', 'browser-credential'],
  ['8308e53^', 'pages/functions/api/admin/delete-screenshots.ts', 'browser-bearer'],
  ['7e850cf^', 'pages/functions/edit/[id].ts', 'browser-credential'],
  ['76eb075^', 'pages/functions/admin.ts', 'browser-credential'],
];
for (const [revision, file, rule] of controls) {
  assert.ok(violations(file, source(file, revision)).some(issue => issue.startsWith(rule + ':')), `${revision}:${file} must reject ${rule}`);
  console.log(`${revision}: rejected ${rule}`);
}
await assert.rejects(() => editorRedirects('pages/functions/[id].ts', source('pages/functions/[id].ts', '8e5a2df^')), /editor-login/);
console.log('8e5a2df^: rejected missing editor login hop');
console.log('Admin auth: current contract and all historical controls passed');
