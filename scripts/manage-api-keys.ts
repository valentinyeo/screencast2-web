#!/usr/bin/env bun
/**
 * Screencast2 API Key Manager
 *
 * CLI to create, revoke, and list per-project API keys for external uploads.
 *
 * Usage:
 *   SC2_UPLOAD_SECRET=xxx bun run scripts/manage-api-keys.ts list
 *   SC2_UPLOAD_SECRET=xxx bun run scripts/manage-api-keys.ts create my-project
 *   SC2_UPLOAD_SECRET=xxx bun run scripts/manage-api-keys.ts revoke my-project
 *
 * Environment:
 *   SC2_UPLOAD_SECRET  — required, the internal upload secret for auth
 *   SC2_API_BASE       — optional, defaults to https://screencast2.com
 */

const API_BASE = process.env.SC2_API_BASE || 'https://screencast2.com';
const SECRET = process.env.SC2_UPLOAD_SECRET;

if (!SECRET) {
  console.error('❌ SC2_UPLOAD_SECRET environment variable is required');
  console.error('');
  console.error('Usage:');
  console.error('  SC2_UPLOAD_SECRET=xxx bun run scripts/manage-api-keys.ts list');
  console.error('  SC2_UPLOAD_SECRET=xxx bun run scripts/manage-api-keys.ts create my-project');
  console.error('  SC2_UPLOAD_SECRET=xxx bun run scripts/manage-api-keys.ts revoke my-project');
  process.exit(1);
}

const [command, ...args] = process.argv.slice(2);

async function main() {
  switch (command) {
    case 'list': {
      const res = await fetch(`${API_BASE}/api/admin/api-keys`, {
        headers: { Authorization: `Bearer ${SECRET}` },
      });
      if (!res.ok) {
        console.error(`❌ Failed: ${res.status} ${await res.text()}`);
        process.exit(1);
      }
      const data = await res.json() as { keys: Array<{ project: string; created: string; revoked?: boolean; lastUsed?: string }> };
      if (data.keys.length === 0) {
        console.log('No API keys configured.');
        return;
      }
      console.log('API Keys:');
      for (const key of data.keys) {
        const status = key.revoked ? '🔴 revoked' : '🟢 active';
        const lastUsed = key.lastUsed ? ` (last used: ${key.lastUsed.slice(0, 10)})` : '';
        console.log(`  ${status}  ${key.project}  — created ${key.created.slice(0, 10)}${lastUsed}`);
      }
      break;
    }

    case 'create': {
      const project = args[0];
      if (!project) {
        console.error('❌ Usage: create <project-name>');
        process.exit(1);
      }
      const res = await fetch(`${API_BASE}/api/admin/api-keys`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${SECRET}`,
        },
        body: JSON.stringify({ action: 'create', project }),
      });
      if (!res.ok) {
        console.error(`❌ Failed: ${res.status} ${await res.text()}`);
        process.exit(1);
      }
      const data = await res.json() as { key: string; project: string };
      console.log('');
      console.log(`✅ API key created for "${data.project}"`);
      console.log('');
      console.log(`   ${data.key}`);
      console.log('');
      console.log('   ⚠️  Save this key — it will never be shown again.');
      console.log('   The client uses it as a Bearer token:');
      console.log(`   Authorization: Bearer ${data.key}`);
      break;
    }

    case 'revoke': {
      const project = args[0];
      if (!project) {
        console.error('❌ Usage: revoke <project-name>');
        process.exit(1);
      }
      const res = await fetch(`${API_BASE}/api/admin/api-keys`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${SECRET}`,
        },
        body: JSON.stringify({ action: 'revoke', project }),
      });
      if (!res.ok) {
        console.error(`❌ Failed: ${res.status} ${await res.text()}`);
        process.exit(1);
      }
      const data = await res.json() as { revoked: number; project: string };
      if (data.revoked === 0) {
        console.log(`ℹ️  No active keys found for "${data.project}".`);
      } else {
        console.log(`✅ Revoked ${data.revoked} key(s) for "${data.project}".`);
      }
      break;
    }

    default:
      console.error('❌ Unknown command. Use: list, create <project>, revoke <project>');
      process.exit(1);
  }
}

main().catch((err) => {
  console.error('❌ Error:', err.message);
  process.exit(1);
});