import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';

export const root = fileURLToPath(new URL('../', import.meta.url));

export function source(file, revision) {
  return revision
    ? execFileSync('git', ['show', `${revision}:${file}`], { cwd: root, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 })
    : readFileSync(new URL('../' + file, import.meta.url), 'utf8');
}

export function loadHandler(text, imports = {}) {
  const output = text
    .replace(/^import\s+\{([^}]+)\}\s+from\s+(['"][^'"]+['"]);?[ \t]*$/gm, 'const {$1} = require($2);')
    .replace(/^([ \t]*)interface\s+\w+\s*\{[\s\S]*?^\1\};?/gm, '')
    .replace(/:\s*PagesFunction(?:<[^>]+>)?/g, '')
    .replace(/\s+as\s+(?:string|VideoPageMeta)\b/g, '')
    .replace(/(\(\s*\w+)\s*:\s*(?:string|number)(\s*\))/g, '$1$2')
    .replace(/\)\s*:\s*string(?=\s*=>)/g, ')')
    .replace(/^export const (\w+)/gm, 'exports.$1');
  const exports = {};
  new Script(output).runInNewContext({ exports, require: name => {
    assert.ok(Object.hasOwn(imports, name), `unmocked contract import: ${name}`);
    return imports[name];
  }, Request, Response, URL, Date, TextEncoder, atob, console }, { timeout: 1000 });
  return exports;
}

export function editorSave(text) {
  assert.match(text, /\bconst\s+html\s*=\s*`/, 'video editor must render its HTML template');
  const scripts = [...text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\s*>/gi)].map(m => m[1]).join('\n');
  const listeners = [...scripts.matchAll(/^([ \t]*)saveBtn\.addEventListener\(\s*['"]click['"]\s*,\s*([\s\S]*?^\1\})\s*\);/gm)];
  assert.equal(listeners.length, 1, 'video editor must have one save listener');
  const callback = listeners[0][2];
  assert.ok(/^(?:async\s*)?(?:\([^)]*\)\s*=>|function\s*\([^)]*\))\s*\{/.test(callback));
  const code = new Script('`' + callback + '`').runInNewContext({}, { timeout: 1000 });
  return code.replace(/^(\s*const\s+\{[^}\n]*\}\s*=\s*await\s+)import(?=\s*\()/gm, '$1importModule');
}
