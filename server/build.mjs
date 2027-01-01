// Puts together what one deployment needs, in server/.build/<name>: the site's files, and the Cloudflare settings that go with them.
import { execFileSync } from 'node:child_process';
import { createPublicKey } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export const root = resolve(import.meta.dirname, '..');
export const files = () => execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
export const isMapFile = f => /^(topo|scene)\//.test(f); // these go in private storage, and the server hands them out
const isSite = f => !isMapFile(f) && !/^(server|tools|\.github)\//.test(f) && !/^(README\.md|\.nojekyll|\.gitignore)$/.test(f);

export const TARGETS = {
  staging: { name: 'dogleg-staging', all: true }, // everything switched on, with a pretend payment
  production: { name: 'dogleg', all: false },     // the switches in limits.js
};

// The public half of Clerk's signing key, from the Clerk application that account.js names.
export async function clerkKey() {
  const key = /^const CLERK_KEY='(.*)';$/m.exec(readFileSync(join(root, 'account.js'), 'utf8'))[1], host = atob(key.split('_')[2]).replace(/\$$/, '');
  const r = await fetch(`https://${host}/.well-known/jwks.json`); if (!r.ok) throw Error(`Clerk did not give its public key (${r.status})`);
  return createPublicKey({ key: (await r.json()).keys[0], format: 'jwk' }).export({ type: 'spki', format: 'pem' }).trim();
}

export function build(target, { jwtKey, databaseId = 'local', dir = join(import.meta.dirname, '.build', target), siteFiles = files().filter(isSite) }) {
  const { name, all } = TARGETS[target], site = join(dir, 'site');
  rmSync(dir, { recursive: true, force: true }); mkdirSync(site, { recursive: true });
  for (const f of siteFiles) { mkdirSync(dirname(join(site, f)), { recursive: true }); cpSync(join(root, f), join(site, f)); }
  // This copy has a server, so the app saves to it. Staging also turns every switch on.
  writeFileSync(join(site, 'limits.js'), readFileSync(join(root, 'limits.js'), 'utf8') + `golfLimits.api='api/';\n` + (all ? 'for(const k in golfLimits.on)golfLimits.on[k]=true;golfLimits.staging=true;\n' : ''));
  writeFileSync(join(site, '_headers'), `/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n${all ? '  X-Robots-Tag: noindex\n' : ''}`);
  const config = {
    name, main: join(import.meta.dirname, 'index.js'), compatibility_date: '2026-12-01', compatibility_flags: ['nodejs_compat'], workers_dev: true, preview_urls: false,
    assets: { directory: site, binding: 'ASSETS', run_worker_first: ['/api/*', '/topo/*', '/scene/*'] }, // only these run code; every other file is free to serve
    d1_databases: [{ binding: 'DB', database_name: name, database_id: databaseId, migrations_dir: join(import.meta.dirname, 'migrations') }],
    r2_buckets: [{ binding: 'DATA', bucket_name: name }], // private: no public address
    observability: { enabled: true },
    vars: { CLERK_JWT_KEY: jwtKey, ...(all ? { SWITCHES: 'all', TRIAL_PAY: '1' } : {}) },
  };
  const path = join(dir, 'wrangler.json'); writeFileSync(path, JSON.stringify(config, null, 1));
  return path;
}

// The private dashboard: a program of its own beside the app, with the same database. It answers only people Cloudflare Access let in, so until Access is switched on for it, it answers nobody.
export function buildOffice(target, { databaseId = 'local', dir = join(import.meta.dirname, '.build', target + '-office'), access } = {}) {
  const { name } = TARGETS[target]; mkdirSync(dir, { recursive: true });
  const path = join(dir, 'wrangler.json'); writeFileSync(path, JSON.stringify({
    name: name + '-office', main: join(import.meta.dirname, 'office.js'), compatibility_date: '2026-12-01', compatibility_flags: ['nodejs_compat'], workers_dev: true, preview_urls: false,
    d1_databases: [{ binding: 'DB', database_name: name, database_id: databaseId, migrations_dir: join(import.meta.dirname, 'migrations') }],
    observability: { enabled: true }, ...(access ? { access } : {}),
  }, null, 1));
  return path;
}
