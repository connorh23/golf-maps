import { verifyToken } from '@clerk/backend';
import { verifyWebhook } from '@clerk/backend/webhooks';
import Stripe from 'stripe';
import '../limits.js'; // the same numbers and switches the app reads

// Where it runs is set by deploy.mjs: SWITCHES is "all" on the staging copy, which tries out everything, and TRIAL_PAY gives Pro there without a payment.
const L = globalThis.golfLimits, switches = env => env.SWITCHES === 'all' ? { limits: true, pro: true } : L.on;

const KEY = /^(bag|set\.\w+|fav\.[a-z0-9-]+(\/\d+\/\w+)?|plan\.[a-z0-9-]+\/\d+\/\w+)$/; // same as sync.js
const MAX_ITEMS = 5000, MAX_VALUE = 2000, MAX_BODY = 1_000_000, MAX_CHANGES = 1000;
const GRACE = 3 * 86400; // Pro stays on for three days after a period ends, while a renewal goes through
const now = () => Math.floor(Date.now() / 1000);
const reply = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'private, no-store' } });
const fail = (status, error) => reply({ error }, status);

// The Clerk user id, or null. Clerk's public key is in the settings, so this makes no request to Clerk. A sign-in made on another site is refused.
async function whoIs(request, env) {
  const token = request.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return null;
  try { return (await verifyToken(token, { jwtKey: env.CLERK_JWT_KEY, authorizedParties: [new URL(request.url).origin] })).sub; } catch { return null; }
}
const proUntil = async (env, user) => (await env.DB.prepare('SELECT MAX(pro_until) AS t FROM entitlements WHERE user_id = ?').bind(user).first())?.t ?? 0;
const hasPro = async (env, user) => await proUntil(env, user) + GRACE >= now();

// ---- Course data: /topo/<id>.json, /scene/<id>.json and /scene/<id>.png ----
async function courseFile(request, env, url) {
  if (request.method !== 'GET') return fail(405, 'method');
  const m = /^\/(topo|scene)\/([a-z0-9-]+)\.(json|png)$/.exec(url.pathname);
  if (!m) return fail(404, 'not-found');
  // <id>-sample files hold only the free sample holes.
  // scene/<id>.json holds OpenStreetMap shapes, so it stays open to everyone. Contours and the height grid are Pro.
  const open = (m[1] === 'scene' && m[3] === 'json') || m[2].endsWith('-sample') || !switches(env).pro;
  if (!open) { // always decided before anything is read from the cache
    const user = await whoIs(request, env);
    if (!user) return fail(401, 'sign-in');
    if (!await hasPro(env, user)) return fail(403, 'pro');
  }
  const headers = { 'content-type': m[3] === 'png' ? 'image/png' : 'application/json', 'cache-control': open ? 'public, max-age=3600' : 'private, max-age=3600' };
  const object = await env.DATA.get(url.pathname.slice(1), { onlyIf: request.headers });
  if (!object) return fail(404, 'not-found');
  headers.etag = object.httpEtag;
  return object.body ? new Response(object.body, { headers }) : new Response(null, { status: 304, headers });
}

// ---- Saved items. The shape is the one sync.js already sends to Clerk: {bag, set:{}, fav:{}, plan:{course:{"set/hole"}}} ----
const flat = (o, at = '', out = {}) => { for (const [k, v] of Object.entries(o ?? {})) { const key = at + k; if (v !== null && typeof v === 'object') flat(v, at ? key + '/' : key + '.', out); else out[key] = v; } return out; };
function nest(rows) {
  const o = Object.create(null);
  for (const { key, value } of rows) {
    const i = key.indexOf('.'), kind = i < 0 ? key : key.slice(0, i), rest = key.slice(i + 1), j = rest.indexOf('/');
    const p = i < 0 ? [key] : kind === 'plan' ? [kind, rest.slice(0, j), rest.slice(j + 1)] : [kind, rest], end = p.pop();
    let at = o; for (const q of p) at = at[q] ??= Object.create(null); at[end] = value;
  }
  return o;
}
// A player's first visit answers 404 new-player, which tells client/store.js to bring over what Clerk held.
async function readItems(env, user) {
  const [seen, rows] = await env.DB.batch([env.DB.prepare('SELECT 1 FROM players WHERE user_id = ?').bind(user), env.DB.prepare('SELECT key, value FROM items WHERE user_id = ?').bind(user)]);
  return seen.results.length ? reply(nest(rows.results)) : fail(404, 'new-player');
}
// The new plans a player without Pro can't add: more than a free account holds, or on a second course. Plans saved already can always be changed, whatever they add up to.
async function refusedPlans(env, user, puts, drops) {
  const on = switches(env); if (!on.limits && !on.pro) return [];
  const plans = puts.filter(p => p[0].startsWith('plan.')); if (!plans.length || (on.pro && await hasPro(env, user))) return [];
  const { results } = await env.DB.prepare("SELECT key FROM items WHERE user_id = ? AND key LIKE 'plan.%'").bind(user).all();
  const had = new Set(results.map(r => r.key)), course = k => k.slice(5).split('/')[0], added = plans.filter(p => !had.has(p[0])).sort((a, b) => b[2] - a[2]); // newest first
  if (!added.length) return [];
  const kept = [...had].filter(k => !drops.includes(k)), courses = new Set(kept.map(course));
  if (on.pro && !courses.size) { // the first plans: the course with the most of them
    const n = {}; for (const [k] of added) n[course(k)] = (n[course(k)] ?? 0) + 1;
    courses.add(Object.keys(n).sort((a, b) => n[b] - n[a])[0]);
  }
  let room = L.plans.free - kept.length;
  return added.filter(([k]) => !((!on.pro || (courses.size === 1 && courses.has(course(k)))) && room-- > 0)).map(p => p[0]);
}
async function saveItems(request, env, user, first) {
  const text = await request.text();
  if (text.length > MAX_BODY) return fail(413, 'too-big');
  let changes; try { changes = Object.entries(flat(JSON.parse(text))); } catch { return fail(400, 'json'); }
  if (changes.length > MAX_CHANGES) return fail(413, 'too-many');
  for (const [k, v] of changes) if (!KEY.test(k) || k.length > 200 || !(v === null || (typeof v === 'string' && v.length <= MAX_VALUE))) return fail(400, 'item');
  let puts = changes.filter(c => c[1] !== null).map(([k, v]) => [k, v, k.startsWith('plan.') ? parseInt(v.split(';')[3], 36) || 0 : 0]), drops = changes.filter(c => c[1] === null).map(c => c[0]);
  // The one-time copy brings everything over, so nobody loses plans they had before the limits.
  const refused = first ? [] : await refusedPlans(env, user, puts, drops); puts = puts.filter(p => !refused.includes(p[0]));
  if (puts.length) {
    const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM items WHERE user_id = ?').bind(user).first();
    if (n + puts.length > MAX_ITEMS + MAX_CHANGES) return fail(409, 'full'); // the allowance lets a full account still change what it has
  }
  // One statement for each kind of change, however many items there are, because D1 limits the statements in one request.
  const unlessSeen = first ? 'AND NOT EXISTS (SELECT 1 FROM players WHERE user_id = ?1)' : '';
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO items (user_id, key, value, at) SELECT ?1, j.value->>0, j.value->>1, j.value->>2 FROM json_each(?2) AS j WHERE true ${unlessSeen}
      ON CONFLICT DO UPDATE SET value = excluded.value, at = excluded.at WHERE excluded.at >= items.at`).bind(user, JSON.stringify(puts)), // an older plan never replaces a newer one
    ...(first ? [] : [env.DB.prepare('DELETE FROM items WHERE user_id = ?1 AND key IN (SELECT value FROM json_each(?2))').bind(user, JSON.stringify(drops))]),
    env.DB.prepare('INSERT OR IGNORE INTO players (user_id, at) VALUES (?1, ?2)').bind(user, now()),
  ]);
  return reply({ ok: true, refused });
}

// ---- Rounds played: GET /api/rounds?since=<rev>, PUT and DELETE /api/rounds/<id> ----
// Every change takes the player's next number, so asking for what came after the last number seen gives exactly the changes from other devices.
const ROUND_ID = /^[a-z0-9-]{8,40}$/, MAX_ROUND = 16_000, MAX_ROUNDS = 5000, PAGE = 200;
const NEXT = '(SELECT COALESCE(MAX(rev), 0) + 1 FROM rounds WHERE user_id = ?1)';
const roundRow = (env, user, id) => env.DB.prepare('SELECT id, rev, gone, data FROM rounds WHERE user_id = ? AND id = ?').bind(user, id).first();
async function readRounds(env, user, since) {
  const { results } = await env.DB.prepare('SELECT id, rev, gone, data FROM rounds WHERE user_id = ? AND rev > ? ORDER BY rev LIMIT ?').bind(user, since, PAGE).all();
  return reply({ rounds: results, more: results.length === PAGE });
}
// base: the number of the change this one was made on, or 0 for a new round. If the round has changed since, nothing is saved and the answer holds what is there now, for the app to put the two together.
async function saveRound(request, env, user, id) {
  const text = await request.text(); if (text.length > MAX_ROUND + 1000) return fail(413, 'too-big');
  let r; try { r = JSON.parse(text); } catch { return fail(400, 'json'); }
  if (!(r && Number.isInteger(r.base) && r.base >= 0 && typeof r.data === 'string' && r.data && r.data.length <= MAX_ROUND && /^\d{4}-\d\d-\d\d$/.test(r.played) && (r.course === null || /^[a-z0-9-]{1,100}$/.test(r.course)))) return fail(400, 'round');
  const was = await roundRow(env, user, id); if ((was?.rev ?? 0) !== r.base) return was ? reply({ error: 'changed', round: was }, 409) : fail(400, 'base');
  if (!was || was.gone) {
    const { n } = await env.DB.prepare('SELECT COUNT(*) AS n FROM rounds WHERE user_id = ? AND gone = 0').bind(user).first();
    if (n >= MAX_ROUNDS) return fail(403, 'rounds-full');
    if (switches(env).limits && n >= L.rounds.free && !await hasPro(env, user)) return fail(403, 'rounds-full');
  }
  const saved = await env.DB.prepare(`INSERT INTO rounds (user_id, id, course, played, done, rev, at, gone, data) VALUES (?1, ?2, ?3, ?4, ?5, ${NEXT}, ?6, 0, ?7)
    ON CONFLICT DO UPDATE SET course = excluded.course, played = excluded.played, done = excluded.done, rev = excluded.rev, at = excluded.at, gone = 0, data = excluded.data WHERE rounds.rev = ?8 RETURNING rev`)
    .bind(user, id, r.course, r.played, r.done === false ? 0 : 1, now(), r.data, r.base).first();
  return saved ? reply({ rev: saved.rev }) : reply({ error: 'changed', round: await roundRow(env, user, id) }, 409); // another device was a moment earlier
}
async function dropRound(env, user, id) {
  const row = await env.DB.prepare(`UPDATE rounds SET gone = 1, data = '', rev = ${NEXT}, at = ?3 WHERE user_id = ?1 AND id = ?2 RETURNING rev`).bind(user, id, now()).first();
  return reply({ rev: row?.rev ?? 0 });
}

// ---- Payments ----
// The staging copy only ever talks to Stripe's test mode, so a live key put there by mistake is refused.
const stripe = env => { if (env.SWITCHES === 'all' && /_live_/.test(env.STRIPE_SECRET_KEY)) throw Error('Staging has a live Stripe key. Replace it with a test key, and roll the live one'); return stripeAt(env, env.STRIPE_SECRET_KEY); };
export const stripeAt = (env, key) => new Stripe(key, { httpClient: Stripe.createFetchHttpClient(), ...(env.STRIPE_TEST_HOST ? { host: env.STRIPE_TEST_HOST, port: env.STRIPE_TEST_PORT, protocol: 'http' } : {}) });
const customerOf = async (env, user) => (await env.DB.prepare("SELECT customer_id FROM entitlements WHERE user_id = ? AND source = 'stripe'").bind(user).first())?.customer_id;

// Keeps what Stripe says about a subscription. An old, ended one can't switch off a new one, and an ended one never brings back a deleted player.
function record(env, sub, user) {
  if (!['active', 'trialing', 'past_due'].includes(sub.status)) return env.DB.prepare("UPDATE entitlements SET status = ?1, pro_until = 0 WHERE user_id = ?2 AND source = 'stripe' AND ref = ?3").bind(sub.status, user, sub.id);
  const until = Math.max(...sub.items.data.map(i => i.current_period_end)), customer = typeof sub.customer === 'string' ? sub.customer : sub.customer.id;
  return env.DB.prepare(`INSERT INTO entitlements (user_id, source, status, pro_until, customer_id, ref) VALUES (?1, 'stripe', ?2, ?3, ?4, ?5)
    ON CONFLICT DO UPDATE SET status = excluded.status, pro_until = excluded.pro_until, customer_id = excluded.customer_id, ref = excluded.ref
    WHERE excluded.ref = entitlements.ref OR excluded.pro_until > entitlements.pro_until`).bind(user, sub.status, until, customer, sub.id);
}
// Looks at the last payment page this player was given, without waiting for Stripe's message. One that was paid counts now. One still open is closed when `shut` is set, so two can't both be paid.
async function settle(env, user, shut) {
  if (!env.STRIPE_SECRET_KEY) return;
  const id = (await env.DB.prepare('SELECT session_id FROM checkouts WHERE user_id = ?').bind(user).first())?.session_id; if (!id) return;
  let session = await stripe(env).checkout.sessions.retrieve(id);
  if (session.status === 'open' && shut) try { session = await stripe(env).checkout.sessions.expire(id); } catch { session = await stripe(env).checkout.sessions.retrieve(id); if (session.status === 'open') throw Error('The last payment page could not be closed'); } // paid a moment ago
  if (session.status !== 'complete' || !session.subscription) return;
  await record(env, await stripe(env).subscriptions.retrieve(typeof session.subscription === 'string' ? session.subscription : session.subscription.id), user).run();
}

// every: 'year' or 'month'
async function checkout(request, env, user, home) {
  const { every = 'year' } = await request.json().catch(() => ({}));
  if (every !== 'year' && every !== 'month') return fail(400, 'every');
  if (await proUntil(env, user) > now()) return fail(409, 'already-pro'); // never sell someone a second subscription
  if (env.TRIAL_PAY === '1' && !env.STRIPE_SECRET_KEY) { // staging, until it has a Stripe test key
    await env.DB.prepare("INSERT INTO entitlements (user_id, source, status, pro_until) VALUES (?1, 'trial', 'active', ?2) ON CONFLICT DO UPDATE SET status = 'active', pro_until = excluded.pro_until").bind(user, now() + 86400).run();
    return reply({ url: home + '/?pro=welcome' });
  }
  const price = every === 'month' ? env.STRIPE_PRICE_MONTH : env.STRIPE_PRICE;
  if (!env.STRIPE_SECRET_KEY || !price) return fail(503, 'not-on-sale');
  await settle(env, user, true);
  if (await proUntil(env, user) > now()) return fail(409, 'already-pro');
  const customer = await customerOf(env, user);
  const session = await stripe(env).checkout.sessions.create({
    mode: 'subscription', line_items: [{ price, quantity: 1 }], client_reference_id: user,
    automatic_tax: { enabled: true }, // needs Stripe Tax switched on, or Stripe refuses to open the page
    ...(customer ? { customer, customer_update: { address: 'auto' } } : {}), subscription_data: { metadata: { user_id: user } },
    success_url: `${home}/?pro=welcome`, cancel_url: `${home}/?pro=cancelled`,
  });
  await env.DB.prepare('INSERT INTO checkouts (user_id, session_id, at) VALUES (?1, ?2, ?3) ON CONFLICT DO UPDATE SET session_id = excluded.session_id, at = excluded.at').bind(user, session.id, now()).run();
  return reply({ url: session.url });
}
// Who has Pro. `ended`: they had it once. `billing`: there is a Stripe page to manage it on. paid: they are back from paying.
async function me(env, user, paid) {
  if (paid) try { await settle(env, user); } catch (e) { console.error(JSON.stringify({ path: '/api/me', error: String(e?.message ?? e) })); } // Stripe's own message is still coming
  const { t, n, c } = await env.DB.prepare('SELECT MAX(pro_until) AS t, COUNT(*) AS n, MAX(customer_id) AS c FROM entitlements WHERE user_id = ?').bind(user).first(), pro = (t ?? 0) + GRACE >= now();
  return reply({ pro, until: t || null, ended: n > 0 && !pro, billing: !!c });
}
async function portal(env, user, home) {
  const customer = await customerOf(env, user);
  if (!customer) return fail(404, 'no-subscription');
  return reply({ url: (await stripe(env).billingPortal.sessions.create({ customer, return_url: `${home}/?pro=billing` })).url });
}
// A full refund of the latest payment ends the subscription, and Pro with it. Stripe alone would keep it running and charge again. A part refund, or one for an earlier period, changes nothing.
async function refundedSub(env, id) {
  const s = stripe(env), charge = await s.charges.retrieve(id), pi = charge.payment_intent;
  if (!charge.refunded || !pi) return null;
  const paid = (await s.invoicePayments.list({ payment: { type: 'payment_intent', payment_intent: typeof pi === 'string' ? pi : pi.id }, limit: 1 })).data[0]; if (!paid) return null;
  const invoice = await s.invoices.retrieve(typeof paid.invoice === 'string' ? paid.invoice : paid.invoice.id), ref = invoice.parent?.subscription_details?.subscription; if (!ref) return null;
  const sub = await s.subscriptions.retrieve(typeof ref === 'string' ? ref : ref.id), last = sub.latest_invoice;
  if (!sub.metadata.user_id || (typeof last === 'string' ? last : last?.id) !== invoice.id) return null;
  return ['canceled', 'incomplete_expired'].includes(sub.status) ? sub : s.subscriptions.cancel(sub.id);
}
// Messages can come twice or out of order, so the message only says "look again": the subscription is always read fresh from Stripe.
async function stripeHook(request, env) {
  let event;
  try { event = await stripe(env).webhooks.constructEventAsync(await request.text(), request.headers.get('stripe-signature') ?? '', env.STRIPE_WEBHOOK_SECRET, undefined, Stripe.createSubtleCryptoProvider()); } catch { return fail(400, 'signature'); }
  const refund = event.type === 'charge.refunded';
  if (!refund && !event.type.startsWith('customer.subscription.')) return reply({ ok: true });
  if (await env.DB.prepare('SELECT 1 FROM events WHERE id = ?').bind(event.id).first()) return reply({ ok: true, repeat: true });
  const sub = refund ? await refundedSub(env, event.data.object.id) : await stripe(env).subscriptions.retrieve(event.data.object.id), user = sub?.metadata.user_id;
  if (!user) return reply({ ok: true });
  await env.DB.batch([ // both or neither, so a failure is retried by Stripe
    record(env, sub, user),
    env.DB.prepare('INSERT OR IGNORE INTO events (id, at) VALUES (?, ?)').bind(event.id, now()),
  ]);
  return reply({ ok: true });
}
// Ends the subscription at Stripe. An error means it may still be running.
async function stopPaying(env, user) {
  await settle(env, user, true);
  const row = await env.DB.prepare("SELECT ref, status FROM entitlements WHERE user_id = ? AND source = 'stripe'").bind(user).first();
  if (!row?.ref || row.status === 'canceled') return;
  try { await stripe(env).subscriptions.cancel(row.ref); } catch (e) { if (e?.code !== 'resource_missing') throw e; }
  await env.DB.prepare("UPDATE entitlements SET status = 'canceled', pro_until = 0 WHERE user_id = ?1 AND source = 'stripe' AND ref = ?2").bind(user, row.ref).run();
}
// Stops the payments first, then removes what we hold.
async function forget(env, user) {
  await stopPaying(env, user);
  await env.DB.batch([...['items', 'rounds', 'entitlements', 'players', 'checkouts'].map(t => env.DB.prepare(`DELETE FROM ${t} WHERE user_id = ?`).bind(user)), env.DB.prepare('UPDATE office_log SET user_id = NULL WHERE user_id = ?').bind(user)]);
  return reply({ ok: true });
}
// The app calls DELETE /api/data itself. This message from Clerk covers accounts deleted in other ways.
async function clerkHook(request, env) {
  let event; try { event = await verifyWebhook(request, { signingSecret: env.CLERK_WEBHOOK_SECRET }); } catch { return fail(400, 'signature'); }
  if (event.type !== 'user.deleted' || !event.data.id) return reply({ ok: true });
  return forget(env, event.data.id);
}

async function api(request, env, url) {
  const route = `${request.method} ${url.pathname}`;
  if (route === 'GET /api/health') { await env.DB.prepare('SELECT 1').first(); return reply({ ok: true }); }
  if (route === 'POST /api/stripe-webhook') return !env.STRIPE_WEBHOOK_SECRET ? fail(503, 'not-set-up') : stripeHook(request, env);
  if (route === 'POST /api/clerk-webhook') return !env.CLERK_WEBHOOK_SECRET ? fail(503, 'not-set-up') : clerkHook(request, env);
  const user = await whoIs(request, env);
  if (!user) return fail(401, 'sign-in');
  const round = /^\/api\/rounds\/([^/]+)$/.exec(url.pathname)?.[1];
  if (round) {
    if (!ROUND_ID.test(round)) return fail(400, 'round');
    return request.method === 'PUT' ? saveRound(request, env, user, round) : request.method === 'DELETE' ? dropRound(env, user, round) : fail(405, 'method');
  }
  switch (route) {
    case 'GET /api/rounds': return readRounds(env, user, Math.max(0, parseInt(url.searchParams.get('since')) || 0));
    case 'GET /api/me': return me(env, user, url.searchParams.has('paid'));
    case 'GET /api/items': return readItems(env, user);
    case 'PATCH /api/items': return saveItems(request, env, user, false);
    case 'POST /api/items': return saveItems(request, env, user, true); // the one-time copy from Clerk
    case 'GET /api/data': { // everything the database holds about this player
      const [items, pro, rounds] = await env.DB.batch([env.DB.prepare('SELECT key, value FROM items WHERE user_id = ?').bind(user), env.DB.prepare('SELECT source, status, pro_until FROM entitlements WHERE user_id = ?').bind(user), env.DB.prepare('SELECT id, course, played, data FROM rounds WHERE user_id = ? AND gone = 0 ORDER BY played').bind(user)]);
      return reply({ items: Object.fromEntries(items.results.map(r => [r.key, r.value])), pro: pro.results, rounds: rounds.results });
    }
    case 'DELETE /api/data': return forget(env, user);
    case 'POST /api/checkout': return checkout(request, env, user, url.origin);
    case 'POST /api/stop': await stopPaying(env, user); return reply({ ok: true }); // the first step of deleting an account
    case 'POST /api/trial-end': // staging only, to try out what happens when Pro ends
      if (env.TRIAL_PAY !== '1') return fail(404, 'not-found');
      await env.DB.prepare("UPDATE entitlements SET status = 'ended', pro_until = 0 WHERE user_id = ? AND source = 'trial'").bind(user).run(); return reply({ ok: true });
    case 'POST /api/portal': return portal(env, user, url.origin);
  }
  return fail(404, 'not-found');
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try { return url.pathname.startsWith('/api/') ? await api(request, env, url) : await courseFile(request, env, url); }
    catch (e) { console.error(JSON.stringify({ path: url.pathname, error: String(e?.message ?? e) })); return fail(500, 'server'); }
  },
};
