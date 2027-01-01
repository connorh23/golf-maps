// Puts the site on Cloudflare: node server/deploy.mjs staging | production, or with "rollback" after it.
// Needs CLOUDFLARE_API_TOKEN. It makes the database and the storage the first time, sends only the map files that changed, and goes back to the version before if the new one doesn't answer as it should.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TARGETS, build, buildOffice, clerkKey, files, isMapFile, root } from './build.mjs';

const [target, action] = process.argv.slice(2), token = process.env.CLOUDFLARE_API_TOKEN, API = process.env.CLOUDFLARE_API_BASE_URL || 'https://api.cloudflare.com/client/v4';
if (!TARGETS[target] || !token) { console.error('Usage: CLOUDFLARE_API_TOKEN=… node server/deploy.mjs staging|production [rollback]'); process.exit(1); }
const { name, all } = TARGETS[target], pause = ms => new Promise(r => setTimeout(r, ms));

async function call(method, path, { body, type, missing } = {}) {
  for (let tries = 0; ; tries++) {
    const r = await fetch(API + path, { method, body, headers: { authorization: `Bearer ${token}`, ...(type ? { 'content-type': type } : {}) } }).catch(e => ({ status: 0, text: async () => String(e) }));
    if (r.ok) return r;
    if (r.status === 404 && missing) return null;
    if ((r.status === 0 || r.status === 429 || r.status >= 500) && tries < 5) { await pause(2000 * 2 ** tries); continue; }
    const why = (await r.text()).slice(0, 500);
    throw Error(`Cloudflare refused ${method} ${path.replace(/\/accounts\/\w+/, '')} (${r.status}): ${why}${r.status === 403 || r.status === 401 ? '\nThe API token needs these permissions on the account: Workers Scripts Edit, Workers R2 Storage Edit, D1 Edit and Account Settings Read. R2 also has to be turned on once in the dashboard.' : ''}`);
  }
}
const json = async (...a) => { const r = await call(...a); return r && (await r.json()).result; };
const post = (path, o) => json('POST', path, { body: JSON.stringify(o), type: 'application/json' });

let account = process.env.CLOUDFLARE_ACCOUNT_ID;
if (!account) { const l = await json('GET', '/accounts'); if (l.length !== 1) throw Error(`The token can see ${l.length} accounts. Set CLOUDFLARE_ACCOUNT_ID to the one to use.`); account = l[0].id; }
const at = `/accounts/${account}`, wrangler = (...a) => execFileSync(join(import.meta.dirname, 'node_modules/.bin/wrangler'), a, { stdio: 'inherit', env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: account, WRANGLER_SEND_METRICS: 'false', CI: '1' } });
const sub = (await json('GET', `${at}/workers/subdomain`, { missing: true }))?.subdomain;
if (!sub) throw Error('This Cloudflare account has no workers.dev address yet. Open Workers & Pages in the dashboard once, and it is made.');
const home = `https://${name}.${sub}.workers.dev`;

// What a visitor should get. A new address can take a minute to work everywhere.
async function answers() {
  const sample = files().find(f => /^topo\/.*-sample\.json$/.test(f)), full = sample.replace('-sample', ''), locked = all || /^\s*pro:true/m.test(readFileSync(join(root, 'limits.js'), 'utf8'));
  const want = [['/', 200], ['/limits.js', 200], ['/states/wa.json', 200], ['/api/health', 200], ['/api/items', 401], ['/' + sample, 200], ['/' + full, locked ? 401 : 200], ['/' + full.replace('topo', 'scene').replace('.json', '.png'), locked ? 401 : 200], ['/server/index.js', 404]];
  let bad;
  for (let i = 0; i < 20; i++) {
    const got = await Promise.all(want.map(([p]) => fetch(home + p, { redirect: 'manual' }).then(async r => { await r.arrayBuffer(); return r.status; }, () => 0)));
    bad = want.map(([p, w], k) => got[k] === w ? null : `${p}: ${got[k]}, not ${w}`).filter(Boolean); if (!bad.length) return [];
    await pause(5000);
  }
  return bad;
}
const tell = text => { console.log(text); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text + '\n'); };

if (action === 'rollback') {
  wrangler('rollback', '--name', name, '--message', 'Rolled back by hand', '--yes');
} else {
  if (!await json('GET', `${at}/r2/buckets/${name}`, { missing: true })) { await post(`${at}/r2/buckets`, { name }); console.log(`Made the storage ${name}`); }
  let db = (await json('GET', `${at}/d1/database?name=${name}`)).find(d => d.name === name);
  if (!db) { db = await post(`${at}/d1/database`, { name }); console.log(`Made the database ${name}`); }

  const object = p => `${at}/r2/buckets/${name}/objects/${p}`, maps = files().filter(isMapFile), sums = Object.fromEntries(maps.map(f => [f, createHash('sha256').update(readFileSync(join(root, f))).digest('hex')]));
  const there = await (await call('GET', object('manifest.json'), { missing: true }))?.json() ?? {}, todo = maps.filter(f => there[f] !== sums[f]), total = todo.length;
  await Promise.all(Array.from({ length: 6 }, async () => { for (let f; f = todo.pop();) await call('PUT', object(f), { body: readFileSync(join(root, f)), type: f.endsWith('.png') ? 'image/png' : 'application/json' }); }));
  if (total) await call('PUT', object('manifest.json'), { body: JSON.stringify(sums), type: 'application/json' }); // last, so that a stopped upload is picked up again
  console.log(`Sent ${total} of ${maps.length} map files`);

  const config = build(target, { jwtKey: await clerkKey(), databaseId: db.uuid });
  wrangler('d1', 'migrations', 'apply', name, '--remote', '--config', config); // these only ever add, so the version before keeps working
  wrangler('deploy', '--config', config);
}
const bad = await answers();
if (bad.length) {
  tell(`${home} does not answer as it should:\n- ${bad.join('\n- ')}`);
  if (action !== 'rollback') try { wrangler('rollback', '--name', name, '--message', 'The new version failed its checks', '--yes'); tell('Went back to the version before.'); } catch { tell('There was no version to go back to.'); }
  process.exit(1);
}
tell(`${target} is up at ${home}`);

// The dashboard must turn strangers away: with Cloudflare's sign-in page once Access is on, and with a refusal before that.
if (action !== 'rollback') {
  wrangler('deploy', '--config', buildOffice(target, { databaseId: (await json('GET', `${at}/d1/database?name=${name}`)).find(d => d.name === name).uuid }));
  const office = `https://${name}-office.${sub}.workers.dev`; let got = [];
  for (let i = 0; i < 20; i++) { got = await Promise.all(['/', '/api/all'].map(p => fetch(office + p, { redirect: 'manual' }).then(r => r.status, () => 0))); if (got.every(s => [302, 401, 403].includes(s))) break; await pause(5000); }
  if (got.some(s => s >= 200 && s < 300)) { await call('DELETE', `${at}/workers/scripts/${name}-office`); tell('The dashboard answered a stranger, so it was taken down.'); process.exit(1); }
  if (!got.every(s => [302, 401, 403].includes(s))) { tell(`The dashboard does not answer as it should: ${got.join(', ')}`); process.exit(1); }
  tell(`The dashboard is at ${office}, closed to strangers`);
}
