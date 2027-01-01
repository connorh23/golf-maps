// Runs the Worker on this computer with a pretend Stripe, a pretend Clerk key and pretend course files. Needs no accounts.
import { createServer } from 'node:http';
import { createHmac, generateKeyPairSync, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { root } from './build.mjs';
import { signer, start } from './local.mjs';

const PORT = 8799, SPORT = 8798, URL_ = `http://localhost:${PORT}`, token = signer(URL_), T = () => Math.floor(Date.now() / 1000);
const other = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey, WH = 'whsec_test', CWH = 'whsec_' + randomBytes(24).toString('base64');

const subs = {}, sessions = {}, calls = [], charges = {}, invoices = {};
const mock = createServer((q, r) => { let b = ''; q.on('data', d => b += d).on('end', () => { calls.push([q.method, q.url, b]); const id = q.url.split('/').pop(); let out = { url: 'https://pay.example/' + q.url };
  const cs = /^\/v1\/checkout\/sessions(?:\/(\w+))?(\/expire)?$/.exec(q.url); if (cs) { const id = cs[1] ?? 'cs_' + (Object.keys(sessions).length + 1); out = sessions[id] ??= { id, status: 'open', url: 'https://pay.example/' + id }; if (cs[2]) out.status = 'expired'; }
  if (q.url.startsWith('/v1/subscriptions/')) { if (q.method === 'DELETE') subs[id].status = 'canceled'; out = subs[id]; }
  if (q.url.startsWith('/v1/charges/')) out = charges[id]; if (q.url.startsWith('/v1/invoices/')) out = invoices[id];
  if (q.url.startsWith('/v1/invoice_payments')) out = { object: 'list', data: Object.keys(invoices).filter(i => decodeURIComponent(q.url).includes('payment[payment_intent]=pi_' + i)).map(i => ({ invoice: i })) }; r.writeHead(out ? 200 : 404, { 'content-type': 'application/json' }); r.end(JSON.stringify(out ?? { error: { code: 'resource_missing' } })); }); }).listen(SPORT);

const local = await start({ port: PORT, maps: Object.fromEntries(['scene/paid-course-sample.png', 'topo/paid-course.json', 'scene/paid-course.json', 'scene/paid-course.png'].map(f => [f, Buffer.from(f)])),
  vars: { TRIAL_PAY: null, STRIPE_PRICE: 'price_1', STRIPE_PRICE_MONTH: 'price_2', STRIPE_SECRET_KEY: 'x', STRIPE_WEBHOOK_SECRET: WH, CLERK_WEBHOOK_SECRET: CWH, STRIPE_TEST_HOST: 'localhost', STRIPE_TEST_PORT: String(SPORT) } });

const go = (method, path, { user, tok = user && token(user), body, headers = {} } = {}) => fetch(URL_ + path, { method, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body), headers: { ...(tok ? { authorization: `Bearer ${tok}` } : {}), ...headers } });
let bad = 0, n = 0; const is = (what, got, want) => { n++; const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${ok ? '' : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`); };
const st = async (...a) => (await go(...a)).status;
const hook = (type, sub, id, secret = WH) => { const p = JSON.stringify({ id, object: 'event', type, data: { object: { id: sub } } }), t = T(); return go('POST', '/api/stripe-webhook', { body: p, headers: { 'stripe-signature': `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${p}`).digest('hex')}` } }); };
const sub = (id, user, status, end) => subs[id] = { id, object: 'subscription', status, customer: 'cus_' + user, metadata: { user_id: user }, items: { data: [{ current_period_end: end }] } };
const YEAR = 365 * 86400;

try {
  is('the site is served', /Dogleg/.test(await (await go('GET', '/')).text()), true);
  is('the app knows it has a server', (await (await go('GET', '/limits.js')).text()).includes("golfLimits.api='api/'"), true);
  is('the server code is not on the site', await st('GET', '/server/index.js'), 404);
  is('sample holes are open', await st('GET', '/scene/paid-course-sample.png'), 200);
  is('OpenStreetMap shapes stay open', await st('GET', '/scene/paid-course.json'), 200);
  is('Pro contours, signed out', await st('GET', '/topo/paid-course.json'), 401);
  is('Pro heights, signed out', await st('GET', '/scene/paid-course.png'), 401);
  is('Pro contours, signed in without Pro', await st('GET', '/topo/paid-course.json', { user: 'a' }), 403);
  is('token signed by someone else', await st('GET', '/api/me', { tok: token('a', { key: other }) }), 401);
  is('token for another site', await st('GET', '/api/me', { tok: token('a', { azp: 'https://evil.example' }) }), 401);
  is('expired token', await st('GET', '/api/me', { tok: token('a', { exp: T() - 60 }) }), 401);
  is('path tricks', await st('GET', '/topo/..%2Fscene%2Fpaid-course.json'), 404);

  const P = (at, note) => `a,b;;1,1;${at.toString(36)};${note}`;
  is('save items', await st('PATCH', '/api/items', { user: 'a', body: { bag: 'Driver:250', set: { rings: '1' }, plan: { x: { '0/1': P(200, 'new') } } } }), 200);
  is('an older plan does not win', [await st('PATCH', '/api/items', { user: 'a', body: { plan: { x: { '0/1': P(100, 'old') } } } }), await (await go('GET', '/api/items', { user: 'a' })).json()], [200, { bag: 'Driver:250', plan: { x: { '0/1': P(200, 'new') } }, set: { rings: '1' } }]);
  is('players see only their own', await (await go('GET', '/api/items', { user: 'b' })).json(), { error: 'new-player' });
  is('unknown keys are refused', await st('PATCH', '/api/items', { user: 'a', body: { __proto__x: { y: '1' } } }), 400);
  const many = {}; for (let i = 1; i <= 1000; i++) many['0/' + i] = P(300, 'n'.repeat(80));
  is('1,000 plans in the first copy', await st('POST', '/api/items', { user: 'big', body: { plan: { y: many } } }), 200);
  is('and read back', Object.keys((await (await go('GET', '/api/items', { user: 'big' })).json()).plan.y).length, 1000);

  // The app's own sync.js on two pretend devices, talking to this Worker through client/store.js.
  const syncFile = join(root, 'sync.js');
  let who = 'sync', old = {};
    const clerk = { session: { getToken: async () => token(who) }, user: { get unsafeMetadata() { return old; } } };
    const { store } = new Function('fetch', 'golfLimits', 'window', 'Clerk', 'location', readFileSync(join(root, 'cloud.js'), 'utf8') + ';return cloud')((p, o) => fetch(`${URL_}/${p}`, o), { api: 'api/' }, { Clerk: clerk }, clerk, { href: URL_ });
    const device = (edit = x => x) => { const kept = new Map(), box = { localStorage: { getItem: k => kept.get(k) ?? null, setItem: (k, v) => void kept.set(k, String(v)), removeItem: k => void kept.delete(k) }, TextEncoder, setTimeout, clearTimeout, console, document: { addEventListener() {}, hidden: false }, addEventListener() {}, CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o?.detail; } }, dispatchEvent(e) { if (e.type === 'account-refused') told.push(...e.detail); } }, told = []; box.window = box; vm.runInNewContext(edit(readFileSync(syncFile, 'utf8')), box);
      return { kept, told, sync: async () => { box.accountSync.start(who, store); await new Promise(r => setTimeout(r, 600)); box.accountSync.stop(); } }; };
    const A = device(), B = device(), plan = { tee: [-122.1, 47.6], drive: [-122.2, 47.7], green: [-122.3, 47.8], note: 'left', at: 1.7e12 };
    A.kept.set('plans', JSON.stringify({ 'x/0/1': plan })); await A.sync(); await B.sync();
    is('sync.js: a plan reaches a second device', JSON.parse(B.kept.get('plans') ?? 'null')?.['x/0/1']?.note, 'left');
    B.kept.set('plans', '{}'); await B.sync(); await A.sync();
    is('sync.js: deleting it reaches the first device', A.kept.get('plans'), '{}');

    // The move itself: a device that was in step with Clerk meets an empty database.
    const packed = `${[-122100000, 47600000].map(x => x.toString(36)).join()};;-1,1;s44we;left`;
    const C = device(); C.kept.set('plans', JSON.stringify({ 'x/0/1': { ...plan, drive: null } }));
    who = 'mover'; old = { bag: 'Driver:250', plan: { x: { '0/2': packed } } }; await C.sync();
    is('move: the plan in this browser is kept', !!JSON.parse(C.kept.get('plans'))['x/0/1'], true);
    is('move: what Clerk held arrives', [!!JSON.parse(C.kept.get('plans'))['x/0/2'], C.kept.get('bag')], [true, '[{"club":"Driver","yds":250}]']);
    C.kept.set('plans', '{}'); C.kept.delete('bag'); await C.sync(); await C.sync();
    is('move: deleting everything afterwards sticks', [C.kept.get('plans'), C.kept.get('bag') ?? null], ['{}', null]);

    // From the test Clerk application to the live one, where the same person gets a new id.
    const begin = async (d) => { d.kept.set('plans', JSON.stringify({ 'x/0/1': plan })); who = 'test-id'; await d.sync(); };
    old = {}; const D = device(); await begin(D); who = 'live-id'; await D.sync();
    is('new Clerk id, sync.js unchanged: synced plans vanish from this browser (the trap)', D.kept.get('plans'), '{}');
    const live = x => x.replaceAll("'synced'", "'synced-live'");
    const E = device(); await begin(E); const F = device(live); for (const [k, v] of E.kept) F.kept.set(k, v); who = 'live-id2'; await F.sync();
    is('new Clerk id, renamed marker: the plan stays', !!JSON.parse(F.kept.get('plans'))['x/0/1'], true);

  // Limits for accounts without Pro. The app shows the window; the server has the last word.
  const packs = (course, from, to, t = 400) => ({ plan: { [course]: Object.fromEntries(Array.from({ length: to - from + 1 }, (_, i) => ['0/' + (from + i), P(t + i, 'x')])) } });
  const send = async (user, body, how = 'PATCH') => (await (await go(how, '/api/items', { user, body })).json()).refused, held = async user => Object.entries((await (await go('GET', '/api/items', { user })).json()).plan ?? {}).filter(([, p]) => Object.keys(p).length).map(([c, p]) => [c, Object.keys(p).length]);
  is('18 free plans on one course', [await send('free', packs('one', 1, 18)), await held('free')], [[], [['one', 18]]]);
  is('a 19th is refused', [await send('free', packs('one', 19, 19)), await held('free')], [['plan.one/0/19'], [['one', 18]]]);
  is('a second course is refused, the rest is saved', [await send('free', { bag: 'Driver:240', ...packs('two', 1, 1) }), (await (await go('GET', '/api/items', { user: 'free' })).json()).bag], [['plan.two/0/1'], 'Driver:240']);
  is('a saved plan can always be changed', await send('free', packs('one', 3, 3, 900)), []);
  is('deleting the old plans and saving a new one is one step', [await send('free', { plan: { one: Object.fromEntries(Array.from({ length: 18 }, (_, i) => ['0/' + (i + 1), null])), two: packs('two', 1, 1).plan.two } }), await held('free')], [[], [['two', 1]]]);
  is('plans from before the limits all come over', [await send('old', { plan: { ...packs('one', 1, 12).plan, ...packs('two', 1, 12).plan } }, 'POST'), await held('old')], [[], [['one', 12], ['two', 12]]]);
  is('they can be changed, but new ones wait', [await send('old', packs('one', 2, 2, 900)), await send('old', packs('one', 13, 13))], [[], ['plan.one/0/13']]);
  {
    const other = device(), plan = { tee: [-122.1, 47.6], drive: null, green: [-122.3, 47.8], note: '', at: 1.7e12 }; who = 'free'; old = {};
    other.kept.set('plans', JSON.stringify({ 'three/0/1': plan })); await other.sync();
    is('sync.js: a refused plan stays in the browser, and the app is told', [Object.keys(JSON.parse(other.kept.get('plans'))).sort(), other.told], [['three/0/1', 'two/0/1'], ['three/0/1']]);
    await other.sync();
    is('sync.js: and is still there after the next sync', Object.keys(JSON.parse(other.kept.get('plans'))).length, 2);
  }

  // Rounds
  const R = (n, base = 0, data = 'x') => [`round-000${n}`, { base, played: '2026-06-01', course: 'one', data }], put = async (user, n, base, data) => { const [id, body] = R(n, base, data), r = await go('PUT', '/api/rounds/' + id, { user, body }); return [r.status, await r.json()]; };
  const news = async (user, since = 0) => (await (await go('GET', '/api/rounds?since=' + since, { user })).json()).rounds.map(r => [r.id.at(-1), r.rev, r.gone, r.data].join());
  is('a round is saved, and changed', [await put('golfer', 1), await put('golfer', 2), await put('golfer', 1, 1, 'y')], [[200, { rev: 1 }], [200, { rev: 2 }], [200, { rev: 3 }]]);
  is('another device asks for what is new', [await news('golfer'), await news('golfer', 2), await news('golfer', 3)], [['2,2,0,x', '1,3,0,y'], ['1,3,0,y'], []]);
  is('a change made on an old copy is not saved, and shows what is there', await put('golfer', 1, 1, 'z'), [409, { error: 'changed', round: { id: 'round-0001', rev: 3, gone: 0, data: 'y' } }]);
  is('players see only their own rounds', await news('someone'), []);
  is('a deleted round tells the other devices, and holds nothing', [(await (await go('DELETE', '/api/rounds/round-0001', { user: 'golfer' })).json()).rev, await news('golfer', 3)], [4, ['1,4,1,']]);
  is('and can be brought back', await put('golfer', 1, 4, 'y'), [200, { rev: 5 }]);
  is('a free account holds 5 rounds', [(await put('golfer', 3))[0], (await put('golfer', 4))[0], (await put('golfer', 5))[0], await put('golfer', 6), (await put('golfer', 5, 8, 'w'))[0]], [200, 200, 200, [403, { error: 'rounds-full' }], 200]);
  is('rounds that make no sense are refused', [await st('PUT', '/api/rounds/round-0007', { user: 'golfer', body: { base: 0, played: 'June', course: null, data: 'x' } }), await st('PUT', '/api/rounds/round-0007', { user: 'golfer', body: { ...R(7)[1], data: 'x'.repeat(16001) } }), await st('PUT', '/api/rounds/..%2Fx', { user: 'golfer', body: R(7)[1] }), await st('GET', '/api/rounds')], [400, 400, 400, 401]);
  is('rounds are in the download and go with the account', [(await (await go('GET', '/api/data', { user: 'golfer' })).json()).rounds.length, await st('DELETE', '/api/data', { user: 'golfer' }), await news('golfer')], [5, 200, []]);

  {
    const box = {}; vm.runInNewContext(readFileSync(join(root, 'roundsync.js'), 'utf8'), Object.assign(box, { console })); const { pack, unpack, merge } = box.golfRoundSync;
    const shot = i => ({ at: [-122.065978 + i / 1e4, 47.333264 + i / 1e4].map(x => Math.round(x * 1e6) / 1e6), club: '7 iron', lie: 'fairway', own: false, src: 'tap', ...(i % 2 ? { t: 1782000000 + i, acc: 5 } : { guess: true }) }), hole = (n, score, at) => ({ k: 0, n, par: 4, yds: 400, hcp: n, score, putts: 2, pen: 0, auto: true, ownPar: false, at, shots: [shot(n), shot(n + 1), shot(n + 2)], end: [-122.07, 47.33] });
    const r = (at, scores, more = {}) => ({ v: 1, id: 'round-0001', course: 'one', name: 'One', played: '2026-06-01', tee: { id: 'gold', name: 'Gold' }, mode: 'past', done: true, at, total: null, par: null, rating: { who: 'own', cr: 72, slope: 113 }, ...more, holes: Array.from({ length: 18 }, (_, i) => hole(i + 1, ...(scores[i] ?? [4, 1.7e12]))) });
    const one = r(1.7e12, []), small = pack(one); is('a packed round comes back the same, and is small', [JSON.stringify(unpack(small)) === JSON.stringify(one), small.length < JSON.stringify(one).length / 3.5], [true, true]);
    const two = merge(r(1.8e12, [[7, 1.8e12]], { name: 'Old' }), r(1.9e12, [, [6, 1.9e12]], { name: 'New' })); is('two changed copies: the newer score of each hole, and the newer name', [two.name, two.holes[0].score, two.holes[1].score, two.holes[2].score], ['New', 7, 6, 4]);
  }
  is('checkout gives a Stripe page', (await (await go('POST', '/api/checkout', { user: 'a' })).json()).url?.startsWith('https://pay.example'), true);
  is('checkout carries the player', calls.at(-1)[2].includes('client_reference_id=a') && calls.at(-1)[2].includes('price_1') && decodeURIComponent(calls.at(-1)[2]).includes('subscription_data[metadata][user_id]=a'), true);
  is('checkout adds sales tax', decodeURIComponent(calls.at(-1)[2]).includes('automatic_tax[enabled]=true'), true);
  is('the monthly price can be chosen, and the page before it is closed', [await st('POST', '/api/checkout', { user: 'a', body: { every: 'month' } }), calls.at(-1)[2].includes('price_2'), sessions.cs_1.status, sessions.cs_2.status], [200, true, 'expired', 'open']);
  is('no other price', await st('POST', '/api/checkout', { user: 'a', body: { every: 'day' } }), 400);
  is('coming back without paying gives nothing', await (await go('GET', '/api/me?paid=1', { user: 'a' })).json(), { pro: false, until: null, ended: false, billing: false });
  // Paid, and Stripe's message is late
  await go('POST', '/api/checkout', { user: 'late' }); sub('sub_late', 'late', 'active', T() + YEAR); Object.assign(sessions.cs_3, { status: 'complete', subscription: 'sub_late' });
  is('paid, before any message: no second payment', await st('POST', '/api/checkout', { user: 'late' }), 409);
  await go('POST', '/api/checkout', { user: 'late2' }); sub('sub_late2', 'late2', 'active', T() + YEAR); Object.assign(sessions.cs_4, { status: 'complete', subscription: 'sub_late2' });
  const back = await (await go('GET', '/api/me?paid=1', { user: 'late2' })).json(); is('paid, before any message: Pro is on when they come back', [back.pro, back.billing], [true, true]);
  is('stopping the payments ends Pro', [await st('POST', '/api/stop', { user: 'late2' }), subs.sub_late2.status, await (await go('GET', '/api/me', { user: 'late2' })).json()], [200, 'canceled', { pro: false, until: null, ended: true, billing: true }]);
  await go('POST', '/api/checkout', { user: 'late3' }); sub('sub_late3', 'late3', 'active', T() + YEAR); Object.assign(sessions.cs_5, { status: 'complete', subscription: 'sub_late3' });
  is('deleting an account stops a payment no message came for', [await st('DELETE', '/api/data', { user: 'late3' }), subs.sub_late3.status], [200, 'canceled']);
  is('Pro can be ended by hand only on staging', await st('POST', '/api/trial-end', { user: 'late' }), 404);
  sub('sub_1', 'a', 'active', T() + YEAR);
  is('forged Stripe message', (await hook('customer.subscription.created', 'sub_1', 'evt_0', 'whsec_wrong')).status, 400);
  is('payment message', (await hook('customer.subscription.created', 'sub_1', 'evt_1')).status, 200);
  is('Pro contours open', await st('GET', '/topo/paid-course.json', { user: 'a' }), 200);
  const r = await go('GET', '/scene/paid-course.png', { user: 'a' });
  is('Pro has no limits', [await send('a', packs('p1', 1, 20)), await send('a', packs('p2', 1, 20))], [[], []]);
  is('Pro files are private', r.headers.get('cache-control').startsWith('private'), true);
  is('unchanged file is not sent twice', await st('GET', '/scene/paid-course.png', { user: 'a', headers: { 'if-none-match': r.headers.get('etag') } }), 304);
  is('still closed to others', await st('GET', '/topo/paid-course.json', { user: 'b' }), 403);
  is('no second subscription', await st('POST', '/api/checkout', { user: 'a' }), 409);
  is('repeat message', (await (await hook('customer.subscription.created', 'sub_1', 'evt_1')).json()).repeat, true);
  subs.sub_1.status = 'canceled'; await hook('customer.subscription.deleted', 'sub_1', 'evt_2');
  is('canceled: Pro closes', await st('GET', '/topo/paid-course.json', { user: 'a' }), 403);
  await hook('customer.subscription.updated', 'sub_1', 'evt_late');
  is('late message does not reopen it', await st('GET', '/topo/paid-course.json', { user: 'a' }), 403);
  sub('sub_2', 'a', 'active', T() + YEAR); await hook('customer.subscription.created', 'sub_2', 'evt_3'); await hook('customer.subscription.updated', 'sub_1', 'evt_4');
  is('old subscription does not close a new one', (await (await go('GET', '/api/me', { user: 'a' })).json()).pro, true);
  // Refunds
  const paid = (who, n, refunded = true) => { const i = `in${who}${n}`; invoices[i] = { id: i, parent: { subscription_details: { subscription: 'sub_' + who } } }; charges['ch_' + i] = { id: 'ch_' + i, refunded, payment_intent: 'pi_' + i }; return 'ch_' + i; }, pro = async user => (await (await go('GET', '/api/me', { user })).json()).pro;
  sub('sub_r', 'r', 'active', T() + YEAR); subs.sub_r.latest_invoice = 'inr2'; await hook('customer.subscription.created', 'sub_r', 'evt_r0');
  is('a part refund, or one for an earlier period, leaves Pro on', [(await hook('charge.refunded', paid('r', 2, false), 'evt_r1')).status, (await hook('charge.refunded', paid('r', 1), 'evt_r2')).status, subs.sub_r.status, await pro('r')], [200, 200, 'active', true]);
  is('a full refund ends the subscription and Pro', [(await hook('charge.refunded', paid('r', 2), 'evt_r3')).status, subs.sub_r.status, await pro('r')], [200, 'canceled', false]);
  is('the same refund again changes nothing', (await (await hook('charge.refunded', 'ch_inr2', 'evt_r3')).json()).repeat, true);
  charges.ch_other = { id: 'ch_other', refunded: true, payment_intent: 'pi_other' }; is('a refund that is not for Pro', (await hook('charge.refunded', 'ch_other', 'evt_r4')).status, 200);
  await st('POST', '/api/checkout', { user: 'r' }); is('coming back to Pro uses the new address for the tax', decodeURIComponent(calls.at(-1)[2]).includes('customer_update[address]=auto'), true);
  is('everything held about a player', Object.keys(await (await go('GET', '/api/data', { user: 'a' })).json()), ['items', 'pro', 'rounds']);
  is('a player deletes their data', [await st('DELETE', '/api/data', { user: 'free' }), await (await go('GET', '/api/data', { user: 'free' })).json()], [200, { items: {}, pro: [], rounds: [] }]);
  is('nobody deletes without signing in', await st('DELETE', '/api/data'), 401);
  is('billing page', await st('POST', '/api/portal', { user: 'a' }), 200);

  const body = JSON.stringify({ type: 'user.deleted', object: 'event', data: { id: 'a', deleted: true, object: 'user' } }), sid = 'msg_1', ts = String(T());
  const sig = 'v1,' + createHmac('sha256', Buffer.from(CWH.slice(6), 'base64')).update(`${sid}.${ts}.${body}`).digest('base64');
  is('forged Clerk message', await st('POST', '/api/clerk-webhook', { body, headers: { 'svix-id': sid, 'svix-timestamp': ts, 'svix-signature': 'v1,AAAA' } }), 400);
  is('account deleted', await st('POST', '/api/clerk-webhook', { body, headers: { 'svix-id': sid, 'svix-timestamp': ts, 'svix-signature': sig } }), 200);
  is('its subscription is canceled', subs.sub_2.status, 'canceled');
  await hook('customer.subscription.deleted', 'sub_2', 'evt_5');
  is('nothing is left', [await (await go('GET', '/api/items', { user: 'a' })).json(), await (await go('GET', '/api/me', { user: 'a' })).json()], [{ error: 'new-player' }, { pro: false, until: null, ended: false, billing: false }]);
  console.log(`\n${n - bad} of ${n} checks passed`);
} catch (e) { bad++; console.error(e, local.log().slice(-3000)); }
finally { local.stop(); mock.close(); mock.closeAllConnections(); process.exitCode = bad ? 1 : 0; }
