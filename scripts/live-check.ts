import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const defaultPublic = fileURLToPath(new URL('../pages/public/', import.meta.url));
const defaultApi = 'https://api.cloudflare.com/client/v4';
export const cloudflareLink = /<a href="[^"]*\/cdn-cgi\/content\?id=[^"]*" aria-hidden="true" rel="nofollow noopener" style="display: none !important; visibility: hidden !important"><\/a>/g;
const deployments ='/accounts/7865043d9ae730882b77f3d5d670c158/pages/projects/screencast2/deployments?env=production&per_page=1';

type Options = {
  publicDir?: string;
  commit?: string;
  token?: string;
  apiBase?: string;
};

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(dir, entry.name)).map((name) => join(entry.name, name)) : [entry.name]);
}

export async function check(base: string, options: Options = {}, fetchImpl = fetch): Promise<string[]> {
  const problems: string[] = [];
  const publicDir = options.publicDir ?? defaultPublic;
  const version = options.commit ?? String(Date.now());
  const token = options.token ?? process.env.CLOUDFLARE_API_TOKEN;
  const request = async (url: string, label: string, authorization?: string) => {
    try {
      return await fetchImpl(url, {
        headers: { 'Cache-Control': 'no-cache', ...(authorization ? { Authorization: `Bearer ${authorization}` } : {}) },
        redirect: 'manual',
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      problems.push(`${label}: request failed`);
      return undefined;
    }
  };

  let names: string[];
  try {
    names = files(publicDir);
  } catch {
    return ['Could not read public directory'];
  }
  for (const name of names) {
    const path = name === 'index.html' ? '/' : `/${name.split(sep).map(encodeURIComponent).join('/')}`;
    const url = new URL(path, base);
    url.searchParams.set('v', version);
    const response = await request(url.href, path);
    if (!response) continue;
    try {
      const raw = Buffer.from(await response.arrayBuffer());
      const actual = name.endsWith('.html') ? Buffer.from(raw.toString('utf8').replace(cloudflareLink, '')) : raw;
      if (response.status !== 200 || !actual.equals(readFileSync(join(publicDir, name)))) {
        problems.push(`${path}: static file ${name} differs from ${publicDir} (HTTP ${response.status})`);
      }
    } catch {
      problems.push(`${path}: could not compare static file ${name}`);
    }
  }

  for (const path of ['/hubs', '/shortcuts', '/admin', '/api/list-screenshots', '/zzzzz']) {
    const response = await request(new URL(path, base).href, path);
    if (!response) continue;
    if (path === '/hubs' || path === '/shortcuts') {
      if (response.status !== 200 || !/^text\/html(?:\s*;|\s*$)/i.test(response.headers.get('content-type') ?? '')) {
        problems.push(`${path}: expected 200 text/html, got ${response.status} ${response.headers.get('content-type') ?? '(no content type)'}`);
      }
    } else if (path === '/zzzzz') {
      if (response.status !== 404) problems.push(`${path}: expected 404, got ${response.status}`);
    } else if (response.status === 200) {
      problems.push(`${path}: must not answer 200`);
    }
  }

  if (options.commit) {
    if (!token?.trim()) {
      problems.push('CLOUDFLARE_API_TOKEN is required with --commit');
    } else {
      const response = await request(`${options.apiBase ?? defaultApi}${deployments}`, 'Cloudflare deployment', token);
      if (response) {
        try {
          const data = await response.json() as {
            result?: { deployment_trigger?: { metadata?: { commit_hash?: string } }; latest_stage?: { status?: string } }[];
          };
          const live = data.result?.[0];
          const hash = live?.deployment_trigger?.metadata?.commit_hash ?? '(missing)';
          const status = live?.latest_stage?.status ?? '(missing)';
          if (response.status !== 200 || hash !== options.commit || status !== 'success') {
            problems.push(`Cloudflare deployment: expected commit ${options.commit} with success, live commit ${hash}, stage ${status} (HTTP ${response.status})`);
          }
        } catch {
          problems.push(`Cloudflare deployment: invalid response for expected commit ${options.commit}, live commit (unknown)`);
        }
      }
    }
  }
  return problems;
}

async function main() {
  let base: URL;
  let options: Options;
  let tries: number;
  let wait: number;
  try {
    const { values, positionals } = parseArgs({
      allowPositionals: true,
      options: {
        public: { type: 'string' },
        commit: { type: 'string' },
        tries: { type: 'string', default: '6' },
        wait: { type: 'string', default: '10000' },
      },
    });
    base = new URL(positionals[0]);
    tries = Number(values.tries);
    wait = Number(values.wait);
    if (positionals.length !== 1 || !['http:', 'https:'].includes(base.protocol) ||
        !Number.isSafeInteger(tries) || tries < 1 || !Number.isSafeInteger(wait) || wait < 0 ||
        (values.commit !== undefined && (!values.commit.trim() || !process.env.CLOUDFLARE_API_TOKEN?.trim()))) {
      throw new Error('usage');
    }
    options = { publicDir: values.public, commit: values.commit };
  } catch {
    console.error('Usage: npx tsx ../scripts/live-check.ts <url> [--public <dir>] [--commit <sha>] [--tries <n>] [--wait <ms>]. CLOUDFLARE_API_TOKEN is required with --commit.');
    process.exitCode = 2;
    return;
  }

  for (let attempt = 1; attempt <= tries; attempt++) {
    let problems: string[];
    try {
      problems = await check(base.href, options);
    } catch {
      problems = ['Could not read public directory or complete live check'];
    }
    if (problems.length === 0) {
      console.log(`Live check passed: ${base.host} serves${options.commit ? ` commit ${options.commit}` : ' the live site'}, ${files(options.publicDir ?? defaultPublic).length} static file(s) match pages/public, routes answer as expected.`);
      return;
    }
    if (attempt < tries) {
      console.log(`Attempt ${attempt}/${tries}: ${problems.length} problem(s), retrying`);
      await new Promise((done) => setTimeout(done, wait));
    } else {
      for (const problem of problems) console.error(problem);
      process.exitCode = 1;
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(() => {
    console.error('Live check failed unexpectedly');
    process.exitCode = 1;
  });
}
