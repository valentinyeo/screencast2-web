import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';

export const root = fileURLToPath(new URL('../', import.meta.url));
export const ts = createRequire(new URL('../pages/package.json', import.meta.url))('typescript');

export function source(file, revision) {
  return revision
    ? execFileSync('git', ['show', `${revision}:${file}`], { cwd: root, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 })
    : readFileSync(new URL('../' + file, import.meta.url), 'utf8');
}

export function parse(text, file = 'contract.ts') {
  const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  assert.equal(tree.parseDiagnostics.length, 0, `${file}: contract source must parse`);
  return tree;
}

export function nodes(tree, predicate) {
  const found = [];
  function visit(node) {
    if (predicate(node)) found.push(node);
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return found;
}

export function loadHandler(text, imports = {}) {
  parse(text);
  const output = ts.transpileModule(text, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  new Script(output).runInNewContext({ exports, require: name => {
    assert.ok(Object.hasOwn(imports, name), `unmocked contract import: ${name}`);
    return imports[name];
  }, Request, Response, URL, Date, TextEncoder, atob, console }, { timeout: 1000 });
  return exports;
}

export function editorSave(text) {
  const tree = parse(text);
  const html = nodes(tree, n => ts.isVariableDeclaration(n) && n.name.getText(tree) === 'html')[0]?.initializer;
  assert.ok(html && ts.isTemplateExpression(html), 'video editor must render its HTML template');
  const rendered = html.head.text + html.templateSpans.map(span => 'contract-value' + span.literal.text).join('');
  const scripts = [...rendered.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)].map(m => m[1]).join('\n');
  const browser = parse(scripts, 'editor.js');
  const listeners = nodes(browser, n => ts.isCallExpression(n) && n.expression.getText(browser) === 'saveBtn.addEventListener' && n.arguments[0]?.text === 'click');
  assert.equal(listeners.length, 1, 'video editor must have one save listener');
  const callback = listeners[0].arguments[1];
  assert.ok(ts.isArrowFunction(callback) || ts.isFunctionExpression(callback));
  let code = callback.getText(browser);
  const offset = callback.getStart(browser);
  const imports = nodes(callback, n => ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword);
  for (const call of imports.reverse()) {
    const start = call.expression.getStart(browser) - offset;
    code = code.slice(0, start) + 'importModule' + code.slice(start + 'import'.length);
  }
  return code;
}
