import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tokenize, languageFor } from '/home/valentin/projects/multiprompt/tools/strip-comments.mjs';

const require = createRequire(new URL('../pages/package.json', import.meta.url));
const ts = require('typescript');

function templateText(source, start, end) {
  let text = '';
  const positions = [];
  for (let i = start; i < end;) {
    const offset = i;
    let value = source[i++];
    if (value === '\\') {
      const escape = source[i++];
      if (escape === '\r' || escape === '\n') {
        if (escape === '\r' && source[i] === '\n') i++;
        continue;
      }
      const simple = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', 0: '\0' };
      if (escape === 'x' || escape === 'u') {
        const braced = source[i] === '{';
        const stop = braced ? source.indexOf('}', i) : i + (escape === 'x' ? 2 : 4);
        value = String.fromCodePoint(parseInt(source.slice(i + (braced ? 1 : 0), stop), 16));
        i = stop + (braced ? 1 : 0);
      } else value = simple[escape] ?? escape;
    } else if (value === '\r') {
      if (source[i] === '\n') i++;
      value = '\n';
    }
    text += value;
    for (let j = 0; j < value.length; j++) positions.push([offset, i]);
  }
  return { text, positions };
}

export function commentsIn(file, source) {
  const comments = [];
  function collect(text, language, positions) {
    for (const comment of tokenize(text, language).comments) {
      if (comment.reason === 'shebang' || comment.reason === 'license/copyright header') continue;
      if (file === '.github/workflows/gitleaks.yml' && comment.reason === 'tool directive' && /^# v\d+$/.test(text.slice(comment.start, comment.end))) continue;
      const start = positions ? positions[comment.start][0] : comment.start;
      const end = positions ? positions[comment.end - 1][1] : comment.end;
      comments.push({ start, end });
    }
  }
  const language = languageFor(file, source);
  if (language) collect(source, language);
  if (/\.[cm]?[jt]sx?$/.test(file)) {
    const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
    function visit(node, context) {
      if (ts.isTemplateExpression(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
        const literals = ts.isTemplateExpression(node) ? [node.head, ...node.templateSpans.map(span => span.literal)] : [node];
        let text = '';
        const positions = [];
        for (const literal of literals) {
          const start = literal.getStart(ast) + 1;
          const end = literal.end - (literal.kind === ts.SyntaxKind.TemplateHead || literal.kind === ts.SyntaxKind.TemplateMiddle ? 2 : 1);
          const part = templateText(source, start, end);
          if (part.text !== literal.text) throw new Error(`${file}: template decoding mismatch at ${start}`);
          text += part.text;
          positions.push(...part.positions);
          if (literal !== literals.at(-1)) {
            text += '0';
            positions.push([end, end]);
          }
        }
        const embedded = /<(?:!DOCTYPE|[a-z][\w-]*[\s>])/i.test(text) ? 'html' : context;
        if (embedded) collect(text, embedded, positions);
        if (ts.isTemplateExpression(node)) {
          for (let i = 0; i < node.templateSpans.length; i++) {
            const start = i ? node.templateSpans[i - 1].literal.end : node.head.end;
            const end = node.templateSpans[i].literal.getStart(ast);
            const expression = source.slice(start, end);
            collect(expression, 'typescript', expression.split('').map((_, j) => [start + j, start + j + 1]));
            const prefix = source.slice(node.getStart(ast), start).toLowerCase();
            const childContext = embedded === 'html'
              ? prefix.lastIndexOf('<script') > prefix.lastIndexOf('</script') ? 'javascript'
                : prefix.lastIndexOf('<style') > prefix.lastIndexOf('</style') ? 'css' : 'html'
              : embedded;
            visit(node.templateSpans[i].expression, childContext);
          }
        }
        return;
      }
      ts.forEachChild(node, child => visit(child, context));
    }
    visit(ast);
  }
  if (/\.html$/.test(file) && !language) collect(source, 'html');
  if (/\.jsonc?$/.test(file)) collect(source, 'typescript');
  if (path.basename(file) === '.gitignore') {
    for (const match of source.matchAll(/^[ \t]*#[^\r\n]*/gm)) comments.push({ start: match.index, end: match.index + match[0].length });
  }
  if (/\.ya?ml$/.test(file)) {
    for (const match of source.matchAll(/^( +)run: *\|[^\n]*\n((?:(?:\1 +[^\n]*| *)\n)*)/gm)) {
      const body = match[2];
      const start = match.index + match[0].length - body.length;
      collect(body, 'shell', body.split('').map((_, j) => [start + j, start + j + 1]));
    }
  }
  return [...new Map(comments.map(comment => [`${comment.start}:${comment.end}`, comment])).values()].sort((a, b) => a.start - b.start);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(process.argv[2] || '.');
  const files = execFileSync('git', ['-C', root, 'ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
  let count = 0;
  for (const file of files) {
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    if (source.includes('\0')) continue;
    for (const comment of commentsIn(file, source)) {
      console.error(`${file}:${source.slice(0, comment.start).split('\n').length}: ${source.slice(comment.start, comment.end).split('\n')[0]}`);
      count++;
    }
  }
  if (count) {
    console.error(`${count} code comment(s) found, including embedded code and configuration.`);
    process.exitCode = 1;
  } else console.log('No code comments found, including embedded code and configuration.');
}
