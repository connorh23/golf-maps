// Runs the private dashboard on this computer with a pretend Stripe, a pretend Clerk and a pretend Cloudflare Access. Needs no accounts.
// node server/office-test.mjs show   keeps it open at http://localhost:8795 with made-up players, to look at.
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildOffice } from './build.mjs';

const PORT = 8795, MOCK = 8796, HOME = `http://localhost:${PORT}`, T = Math.floor(Date.now() / 1000), DAY = 86400, show = process.argv[2] === 'show';
const day = n => new Date((T + n * DAY) * 1000).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
const people = [['user_ann', 'ann@example.com', 'Ann', 'Lee'], ['user_bo', 'bo@example.com', 'Bo', 'Diaz']];
const sub = (id, user, status, interval, ago, more = {}) => ({ id, object: 'subscription', status, created: T - ago * DAY, metadata: { user_id: user }, customer: { id: 'cus_' + user, email: user.slice(5) + '@example.com' }, items: { data: [{ current_period_end: T + 300 * DAY, price: { recurring: { interval } } }] }, ...more });
const stripe = {
  subscriptions: [sub('sub_1', 'user_ann', 'active', 'year', 3), sub('sub_2', 'user_cy', 'past_due', 'month', 35), sub('sub_3', 'user_di', 'active', 'year', 12, { cancel_at: T + 9 * DAY }), sub('sub_4', 'user_ed', 'canceled', 'year', 20), { ...sub('sub_5', 'user_zz', 'active', 'year', 1), metadata: {} }],
  balance_transactions: [{ id: 'txn_1', type: 'charge', amount: 3315, net: 3176 }, { id: 'txn_2', type: 'charge', amount: 552, net: 500 }, { id: 'txn_3', type: 'refund', amount: -552, net: -552 }, { id: 'txn_4', type: 'payout', amount: -2000, net: -2000 }],
  invoices: [{ id: 'in_1', total_taxes: [{ amount: 316 }] }, { id: 'in_2', total_taxes: [{ amount: 53 }] }], disputes: [{ id: 'dp_1', status: 'needs_response', amount: 3315, charge: 'ch_1', payment_intent: 'pi_1', evidence_details: { due_by: T + 6 * DAY } }, { id: 'dp_2', status: 'won', amount: 1 }],
};
let broken = false; const wrote = [];
const mock = createServer((q, r) => { const url = new URL(q.url, 'http://x'), what = url.pathname.split('/')[2]; if (q.method !== 'GET') wrote.push(q.url);
  const find = url.searchParams.get('query'), out = what === 'users' ? (url.pathname.endsWith('/count') ? { object: 'total_count', total_count: 1 } : people.filter(p => p.join(' ').toLowerCase().includes(find.toLowerCase())).map(([id, email, first_name, last_name]) => ({ id, object: 'user', first_name, last_name, primary_email_address_id: 'e', email_addresses: [{ id: 'e', email_address: email, linked_to: [] }], phone_numbers: [], web3_wallets: [], external_accounts: [] }))) : { object: 'list', has_more: false, url: url.pathname, data: stripe[what] };
  r.writeHead(broken ? 401 : 200, { 'content-type': 'application/json' }); r.end(JSON.stringify(broken ? { error: { type: 'invalid_request_error', message: 'Invalid API Key' } } : out)); }).listen(MOCK);

const dir = mkdtempSync(join(tmpdir(), 'office-')), wr = join(import.meta.dirname, 'node_modules/.bin/wrangler'), env = { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1', NO_PROXY: 'localhost,127.0.0.1', no_proxy: 'localhost,127.0.0.1' };
let log = '', dev;
async function open(access, vars) {
  if (dev) { process.kill(-dev.pid); await new Promise(r => dev.once('exit', r)); }
  const config = buildOffice('staging', { dir, access }), c = JSON.parse(readFileSync(config, 'utf8')); c.vars = vars; writeFileSync(config, JSON.stringify(c));
  const w = (...a) => execFileSync(wr, [...a, '--config', config], { cwd: dir, env, stdio: 'pipe' }); w('d1', 'migrations', 'apply', c.d1_databases[0].database_name, '--local');
  dev = spawn(wr, ['dev', '--config', config, '--port', String(PORT)], { cwd: dir, env, detached: true }); dev.stdout.on('data', d => log += d); dev.stderr.on('data', d => log += d);
  for (let i = 0; ; i++) { try { await fetch(HOME); break; } catch {} if (i > 60) throw Error('The dashboard did not start'); await new Promise(r => setTimeout(r, 500)); }
  return sql => w('d1', 'execute', c.d1_databases[0].database_name, '--local', '--command', sql);
}
const get = async p => { const r = await fetch(HOME + p); return [r.status, await r.json()]; }, post = async (p, body, headers = {}) => { const r = await fetch(HOME + p, { method: 'POST', body: JSON.stringify(body), headers: { origin: HOME, 'content-type': 'application/json', ...headers } }); return [r.status, await r.json()]; };
let bad = 0, n = 0; const is = (what, got, want) => { n++; const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`); };
const access = { dev: { aud: 'test', identity: { email: 'owner@example.com' } } }, keys = { STRIPE_READ_KEY: 'rk_test_x', CLERK_SECRET_KEY: 'sk_test_x', CLERK_TEST_URL: `http://localhost:${MOCK}`, STRIPE_TEST_HOST: 'localhost', STRIPE_TEST_PORT: String(MOCK) };
const SEED = `INSERT INTO players VALUES ('user_ann', ${T - 3 * DAY}), ('user_bo', ${T - 10 * DAY}), ('user_cy', ${T - 90 * DAY}); INSERT INTO items VALUES ('user_ann', 'plan.x/0/1', 'x', 0), ('user_ann', 'bag', 'x', 0);
  INSERT INTO entitlements VALUES ('user_ann', 'stripe', 'active', ${T + 300 * DAY}, 'cus_user_ann', 'sub_1'), ('user_cy', 'stripe', 'past_due', ${T + 2 * DAY}, 'cus_user_cy', 'sub_2'), ('user_ed', 'stripe', 'canceled', 0, 'cus_user_ed', 'sub_4')`;

try {
  if (!show) {
    await open(undefined, keys);
    is('without Access nobody gets in', [(await fetch(HOME)).status, (await get('/api/all')), (await get('/api/players?q=ann'))[0], (await post('/api/gift', { user: 'user_ann', days: 9 }))[0]], [403, [403, { error: 'closed' }], 403, 403]);
    is('a made-up Access header does not help', (await fetch(HOME + '/api/all', { headers: { 'cf-access-authenticated-user-email': 'owner@example.com', 'cf-access-jwt-assertion': 'a.b.c' } })).status, 403);
    await open(access, {}); const [s, a] = await get('/api/all');
    is('it opens before Stripe and Clerk are connected', [s, a.who, a.money, a.clerk, a.players, a.weeks.length], [200, 'owner@example.com', { off: true }, false, 0, 8]);
  }
  const sql = await open(access, keys); sql(SEED);
  if (show) {
    await post('/api/deadlines', { list: [{ title: 'Renew the example license', due: day(-2), every: 'year' }, { title: 'File the example tax return', due: day(12), every: 'quarter' }, { title: 'Renew the example domain', due: day(200), every: 'year' }] });
    console.log(`Open ${HOME}. Ctrl+C stops it.`); await new Promise(r => process.once('SIGINT', r).once('SIGTERM', r));
  } else {
    const all = async () => (await get('/api/all'))[1], a = await all(), m = a.money;
    is('the page', [/Dogleg office/.test(await (await fetch(HOME)).text()), (await fetch(HOME)).headers.get('content-security-policy').includes("default-src 'none'")], [true, true]);
    is('money this month, without payouts', [m.sales, m.refunds, m.kept, m.tax, m.test], [3867, 552, 3124, 369, true]);
    is('subscriptions, only the app’s own', [m.year, m.month, m.ending, m.failed.map(f => f.email), m.disputes.map(d => d.amount)], [2, 1, 1, ['cy@example.com'], [3315]]);
    is('players and the weeks they came', [a.players, a.pro, a.weeks[0].joined, a.weeks[1].joined, a.weeks[0].bought, a.weeks[1].bought, a.weeks[2].bought], [3, 2, 1, 1, 1, 1, 1]);
    const ann = (await get('/api/players?q=ann'))[1].players; is('a player is found by email', ann.map(p => [p.email, p.plans, p.rounds, p.pro[0].source, p.stripe]), [['ann@example.com', 1, 0, 'stripe', 'https://dashboard.stripe.com/test/customers/cus_user_ann']]);
    is('and by ID when Clerk does not know them', (await get('/api/players?q=user_cy'))[1].players.map(p => p.id), ['user_cy']);

    const bo = async () => (await get('/api/players?q=bo@'))[1].players[0].pro.map(p => [p.source, Math.round((p.until - T) / DAY)]);
    is('a gift of Pro starts and ends', [(await post('/api/gift', { user: 'user_bo', days: 365 }))[0], await bo(), (await post('/api/gift', { user: 'user_bo', days: 0 }))[0], await bo()], [200, [['gift', 365]], 200, []]);
    await post('/api/gift', { user: 'user_ann', days: 30 }); await post('/api/gift', { user: 'user_ann', days: 0 });
    is('ending a gift leaves what was bought', (await get('/api/players?q=ann'))[1].players[0].pro.map(p => p.source), ['stripe']);
    is('gifts that make no sense', [(await post('/api/gift', { user: 'nobody', days: 5 }))[0], (await post('/api/gift', { user: 'user_bo', days: -1 }))[0], (await post('/api/gift', { user: 'user_bo', days: 99999 }))[0]], [404, 400, 400]);
    is('another site can’t press the buttons', [(await post('/api/gift', { user: 'user_bo', days: 5 }, { origin: 'https://evil.example' }))[0], (await post('/api/gift', { user: 'user_bo', days: 5 }, { 'content-type': 'text/plain' }))[0]], [403, 403]);

    is('deadlines are added', (await post('/api/deadlines', { list: [{ title: 'Return', due: '2027-01-31', every: 'month' }, { title: 'Once', due: '2027-02-01' }] }))[0], 200);
    const list = async () => (await all()).deadlines.map(d => [d.title, d.due, !!d.done]), press = async (id, to, due) => (await post('/api/deadline', { id, to, due }))[0];
    is('one that repeats moves on, and a second press does not move it again', [await press(1, 'done', '2027-01-31'), await press(1, 'done', '2027-01-31'), await list()], [200, 409, [['Once', '2027-02-01', false], ['Return', '2027-02-28', false]]]);
    is('and can be taken back', [await press(1, 'undo'), (await list())[0]], [200, ['Return', '2027-01-31', false]]);
    is('one that does not repeat is done', [await press(2, 'done', '2027-02-01'), (await list())[1], await press(2, 'undo'), (await list())[1], await press(2, 'gone'), (await list()).length], [200, ['Once', '2027-02-01', true], 200, ['Once', '2027-02-01', false], 200, 1]);
    is('dates that do not exist', [(await post('/api/deadlines', { list: [{ title: 'x', due: '2027-02-30' }] }))[0], (await post('/api/deadlines', { list: [] }))[0]], [400, 400]);
    const l = (await all()).log; is('every change is in the log, with who made it', [l.length, l[0].what, l.at(-1).what, l.at(-1).user_id, [...new Set(l.map(x => x.who))]], [10, 'Deleted “Once” (2027-02-01)', 'Gave Pro for 365 days', 'user_bo', ['owner@example.com']]);
    broken = true; const b = await all(); is('Stripe being down leaves the rest', [typeof b.money.error, b.players, b.weeks[0].bought], ['string', 3, null]);
    is('nothing was ever written to Stripe or Clerk', wrote, []);
    console.log(`\n${n - bad} of ${n} checks passed`);
  }
} catch (e) { bad++; console.error(e, log.slice(-3000)); }
finally { try { process.kill(-dev.pid); } catch {} mock.close(); mock.closeAllConnections(); rmSync(dir, { recursive: true, force: true }); process.exitCode = bad ? 1 : 0; }
