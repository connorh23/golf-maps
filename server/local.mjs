// Runs staging's version of the app and server on this computer, with a made-up Clerk key. For the checks.
import { execFileSync, spawn } from 'node:child_process';
import { createSign, generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, clerkKey } from './build.mjs';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const b64 = x => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url'), T = () => Math.floor(Date.now() / 1000);
// What Clerk would give the app for this player.
export const signer = home => (sub, { azp = home, exp = T() + 60, key = privateKey } = {}) => { const h = b64({ alg: 'RS256', typ: 'JWT', kid: 'k', cat: 'cl_B7d4PD111AAA' }) + '.' + b64({ sub, azp, exp, iat: T() - 100, nbf: T() - 100, iss: 'https://clerk.test', sid: 's' }); return h + '.' + createSign('RSA-SHA256').update(h).sign(key).toString('base64url'); };

// vars: settings to add, or null to leave out. maps: {path in storage: file or Buffer}.
export async function start({ port, vars = {}, maps = {}, realClerk = false }) {
  const dir = mkdtempSync(join(tmpdir(), 'golf-')), home = `http://localhost:${port}`;
  const config = build('staging', { jwtKey: realClerk ? await clerkKey() : publicKey.export({ type: 'spki', format: 'pem' }).trim(), dir: join(dir, 'app') });
  const settings = JSON.parse(readFileSync(config, 'utf8')); for (const [k, v] of Object.entries(vars)) if (v === null) delete settings.vars[k]; else settings.vars[k] = v; writeFileSync(config, JSON.stringify(settings));
  const wr = join(import.meta.dirname, 'node_modules/.bin/wrangler'), env = { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1', NO_PROXY: 'localhost,127.0.0.1', no_proxy: 'localhost,127.0.0.1' };
  const w = (...a) => execFileSync(wr, [...a, '--config', config], { cwd: dir, env, stdio: 'pipe' });
  w('d1', 'migrations', 'apply', settings.name, '--local');
  for (const [f, from] of Object.entries(maps)) { let file = from; if (typeof from !== 'string') writeFileSync(file = join(dir, 'x'), from); w('r2', 'object', 'put', `${settings.name}/${f}`, '--local', '--file', file); }
  let log = ''; const dev = spawn(wr, ['dev', '--config', config, '--port', String(port)], { cwd: dir, env, detached: true }); dev.stdout.on('data', d => log += d); dev.stderr.on('data', d => log += d);
  const stop = () => { try { process.kill(-dev.pid); } catch {} rmSync(dir, { recursive: true, force: true }); };
  for (let i = 0; ; i++) { try { if ((await fetch(home + '/api/health')).ok) break; } catch {} if (i > 60) { stop(); throw Error('The server did not start\n' + log); } await new Promise(r => setTimeout(r, 500)); }
  return { home, stop, log: () => log };
}
