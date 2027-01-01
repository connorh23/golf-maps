// The private dashboard. It reads the app's database, Stripe and Clerk, and changes only three things: gifts of Pro, deadlines, and its own log. Money is moved in Stripe, never here.
// Who may come in is decided by Cloudflare Access, which is set in Cloudflare's dashboard. Without it ctx.access is missing and every request is refused.
// Its secrets, each optional: STRIPE_READ_KEY (a Stripe key that can only read) and CLERK_SECRET_KEY (to find players by email).
import { createClerkClient } from '@clerk/backend';
import { stripeAt } from './index.js';
import page from './office.html';

const DAY = 86400, now = () => Math.floor(Date.now() / 1000), ZONE = 'America/Los_Angeles';
const reply = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' } });
const fail = (status, error) => reply({ error }, status);
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: ZONE });
const isDay = d => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;
// The first moment of this month in Washington, in seconds.
function monthStart() {
  const at = Date.parse(today().slice(0, 7) + '-01T00:00:00Z'), shown = new Date(at + 12 * 3600e3).toLocaleString('en-US', { timeZone: ZONE, timeZoneName: 'longOffset' });
  return at / 1000 - Number(/GMT([+-]\d\d)/.exec(shown)[1]) * 3600;
}
export function next(due, every) { // the same day a month, quarter or year later, or the last day of a shorter month
  const [y, m, d] = due.split('-').map(Number), to = m - 1 + { month: 1, quarter: 3, year: 12 }[every], last = new Date(Date.UTC(y, to + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, to, Math.min(d, last))).toISOString().slice(0, 10);
}
const note = (env, who, what, user = null) => env.DB.prepare('INSERT INTO office_log (at, who, what, user_id) VALUES (?, ?, ?, ?)').bind(now(), who, what, user);

// ---- Stripe ----
async function all(list, max = 1000) { const out = []; for await (const x of list) { out.push(x); if (out.length >= max) break; } return { out, cut: out.length >= max }; }
const idOf = x => typeof x === 'string' ? x : x?.id, sum = (l, f) => l.reduce((n, x) => n + f(x), 0);
async function money(env) {
  const key = env.STRIPE_READ_KEY; if (!key) return { off: true };
  const s = stripeAt(env, key), since = monthStart(), test = !/_live_/.test(key), at = `https://dashboard.stripe.com/${test ? 'test/' : ''}`;
  const [subs, moves, bills, rows] = await Promise.all([
    all(s.subscriptions.list({ status: 'all', limit: 100, expand: ['data.customer'] })), all(s.balanceTransactions.list({ created: { gte: since }, limit: 100 })),
    all(s.invoices.list({ status: 'paid', created: { gte: since }, limit: 100 })), all(s.disputes.list({ limit: 100 }), 100)]);
  const mine = subs.out.filter(x => x.metadata?.user_id), on = mine.filter(x => ['active', 'trialing', 'past_due'].includes(x.status)), by = (...t) => moves.out.filter(m => t.includes(m.type)), every = x => x.items.data[0]?.price?.recurring?.interval;
  const person = x => ({ user: x.metadata.user_id, email: x.customer?.email ?? null, url: `${at}subscriptions/${x.id}` });
  return {
    test, url: at, cut: subs.cut || moves.cut || bills.cut,
    sales: sum(by('charge', 'payment'), m => m.amount), refunds: -sum(by('refund', 'payment_refund'), m => m.amount), tax: sum(bills.out, b => sum(b.total_taxes ?? [], t => t.amount)),
    kept: sum(moves.out.filter(m => !m.type.startsWith('payout')), m => m.net),
    year: on.filter(x => every(x) === 'year').length, month: on.filter(x => every(x) === 'month').length,
    failed: mine.filter(x => ['past_due', 'unpaid'].includes(x.status)).map(person),
    ending: on.filter(x => x.cancel_at || x.cancel_at_period_end).length,
    disputes: rows.out.filter(d => ['needs_response', 'warning_needs_response'].includes(d.status)).map(d => ({ amount: d.amount, by: d.evidence_details?.due_by ?? null, url: `${at}payments/${idOf(d.payment_intent) ?? idOf(d.charge)}` })),
    starts: mine.filter(x => !['incomplete', 'incomplete_expired'].includes(x.status)).map(x => x.created),
  };
}

// ---- Players ----
const clerk = env => createClerkClient({ secretKey: env.CLERK_SECRET_KEY, ...(env.CLERK_TEST_URL ? { apiUrl: env.CLERK_TEST_URL } : {}) });
async function find(env, q) {
  let people = [];
  if (env.CLERK_SECRET_KEY) { const l = await clerk(env).users.getUserList({ query: q, limit: 10 }); people = l.data.map(u => ({ id: u.id, email: u.emailAddresses.find(e => e.id === u.primaryEmailAddressId)?.emailAddress ?? u.emailAddresses[0]?.emailAddress ?? null, name: [u.firstName, u.lastName].filter(Boolean).join(' ') || null })); }
  if (!people.length && await env.DB.prepare('SELECT 1 FROM players WHERE user_id = ?1 UNION SELECT 1 FROM entitlements WHERE user_id = ?1').bind(q).first()) people = [{ id: q, email: null, name: null }];
  const at = `https://dashboard.stripe.com/${/_live_/.test(env.STRIPE_READ_KEY ?? '') ? '' : 'test/'}customers/`;
  return Promise.all(people.map(async p => {
    const [seen, plans, rounds, pro] = await env.DB.batch(['SELECT at FROM players WHERE user_id = ?', "SELECT COUNT(*) AS n FROM items WHERE user_id = ? AND key LIKE 'plan.%'", 'SELECT COUNT(*) AS n FROM rounds WHERE user_id = ? AND gone = 0', 'SELECT source, status, pro_until, customer_id FROM entitlements WHERE user_id = ?'].map(s => env.DB.prepare(s).bind(p.id)));
    return { ...p, since: seen.results[0]?.at ?? null, plans: plans.results[0].n, rounds: rounds.results[0].n, pro: pro.results.filter(r => r.pro_until > now()).map(r => ({ source: r.source, until: r.pro_until })), stripe: pro.results.find(r => r.customer_id) ? at + pro.results.find(r => r.customer_id).customer_id : null };
  }));
}
// days: how long the gift lasts from today. 0 ends it. What a player bought is never touched.
async function gift(env, who, { user, days }) {
  if (typeof user !== 'string' || !/^[\w-]{1,100}$/.test(user) || !Number.isInteger(days) || days < 0 || days > 3660) return fail(400, 'gift');
  if (!await env.DB.prepare('SELECT 1 FROM players WHERE user_id = ?1 UNION SELECT 1 FROM entitlements WHERE user_id = ?1').bind(user).first()) return fail(404, 'no-player');
  const set = days ? env.DB.prepare("INSERT INTO entitlements (user_id, source, status, pro_until) VALUES (?1, 'gift', 'active', ?2) ON CONFLICT DO UPDATE SET status = 'active', pro_until = excluded.pro_until").bind(user, now() + days * DAY)
    : env.DB.prepare("UPDATE entitlements SET status = 'ended', pro_until = 0 WHERE user_id = ? AND source = 'gift'").bind(user);
  await env.DB.batch([set, note(env, who, days ? `Gave Pro for ${days} days` : 'Ended a gift of Pro', user)]);
  return reply({ ok: true });
}

// ---- Deadlines ----
async function addDeadlines(env, who, { list }) {
  if (!Array.isArray(list) || !list.length || list.length > 100) return fail(400, 'deadlines');
  for (const d of list) if (!d || typeof d.title !== 'string' || !d.title.trim() || d.title.length > 200 || !isDay(d.due) || !['', 'month', 'quarter', 'year'].includes(d.every ?? '')) return fail(400, 'deadline');
  await env.DB.batch([...list.map(d => env.DB.prepare('INSERT INTO deadlines (title, due, every) VALUES (?, ?, ?)').bind(d.title.trim(), d.due, d.every ?? '')), note(env, who, list.length > 1 ? `Added ${list.length} deadlines` : `Added the deadline “${list[0].title.trim()}”`)]);
  return reply({ ok: true });
}
async function changeDeadline(env, who, { id, to, due }) {
  const d = Number.isInteger(id) && await env.DB.prepare('SELECT * FROM deadlines WHERE id = ?').bind(id).first(); if (!d) return fail(404, 'deadline');
  // `due` is the day the page showed, so that a double press can't tick off two periods.
  const set = to === 'done' ? (d.done || d.due !== due ? null : d.every ? env.DB.prepare('UPDATE deadlines SET was = due, due = ?2 WHERE id = ?1 AND due = ?3').bind(id, next(d.due, d.every), due) : env.DB.prepare('UPDATE deadlines SET was = due, done = ?2 WHERE id = ?1').bind(id, now()))
    : to === 'undo' ? (d.was ? env.DB.prepare('UPDATE deadlines SET due = was, was = NULL, done = NULL WHERE id = ?1').bind(id) : null)
    : to === 'gone' ? env.DB.prepare('DELETE FROM deadlines WHERE id = ?1').bind(id) : undefined;
  if (set === undefined) return fail(400, 'to'); if (!set) return fail(409, 'changed');
  await env.DB.batch([set, note(env, who, `${{ done: 'Ticked off', undo: 'Took back', gone: 'Deleted' }[to]} “${d.title}” (${d.due})`)]);
  return reply({ ok: true });
}

// Everything the page shows. Each outside service can fail without taking the rest with it.
async function everything(env, who) {
  const safe = p => p.catch(e => { console.error(JSON.stringify({ path: '/api/all', error: String(e?.message ?? e) })); return { error: String(e?.message ?? e).slice(0, 300) }; }), t = now();
  const [cash, rows] = await Promise.all([safe(money(env)), env.DB.batch([
    env.DB.prepare('SELECT COUNT(*) AS n FROM players'), env.DB.prepare('SELECT at FROM players WHERE at > ?').bind(t - 57 * DAY), env.DB.prepare('SELECT source, COUNT(*) AS n FROM entitlements WHERE pro_until > ? GROUP BY source').bind(t),
    env.DB.prepare('SELECT COUNT(DISTINCT user_id) AS n FROM entitlements WHERE pro_until > ?').bind(t), env.DB.prepare('SELECT * FROM deadlines WHERE done IS NULL OR done > ? ORDER BY due, id').bind(t - 30 * DAY), env.DB.prepare('SELECT at, who, what, user_id FROM office_log ORDER BY id DESC LIMIT 20')])]);
  const [players, joined, sources, pro, deadlines, log] = rows.map(r => r.results), { starts, ...shown } = cash;
  // The last eight weeks, each ending now, 7 days ago and so on.
  const weeks = Array.from({ length: 8 }, (_, i) => { const to = t - i * 7 * DAY, inside = x => x > to - 7 * DAY && x <= to; return { from: new Date((to - 6 * DAY) * 1000).toLocaleDateString('en-CA', { timeZone: ZONE }), joined: joined.filter(p => inside(p.at)).length, bought: starts ? starts.filter(inside).length : null }; });
  return reply({ who, today: today(), money: shown, clerk: !!env.CLERK_SECRET_KEY, players: players[0].n, pro: pro[0].n, sources, weeks, deadlines, log });
}

const LOCKED = `<!DOCTYPE html><html lang="en"><meta name="viewport" content="width=device-width"><title>Closed</title><body style="font:16px/1.5 system-ui;max-width:34rem;margin:15vh auto;padding:0 1rem"><h1>This page is closed</h1><p>It opens once Cloudflare Access is switched on for it, and then only for the people allowed there.</p>`;
export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url), web = !url.pathname.startsWith('/api/');
    let who = null; try { who = (await ctx.access?.getIdentity())?.email; } catch {}
    if (!who) return web ? new Response(LOCKED, { status: 403, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } }) : fail(403, 'closed');
    try {
      if (request.method === 'GET' && url.pathname === '/') return new Response(page, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noindex', 'referrer-policy': 'no-referrer',
        'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" } });
      if (request.method === 'GET' && url.pathname === '/api/all') return await everything(env, who);
      if (request.method === 'GET' && url.pathname === '/api/players') { const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100); return q ? reply({ players: await find(env, q) }) : fail(400, 'q'); }
      if (request.method === 'POST') {
        if (request.headers.get('origin') !== url.origin || !request.headers.get('content-type')?.startsWith('application/json')) return fail(403, 'origin'); // only from this page
        const body = await request.json().catch(() => null); if (!body || typeof body !== 'object') return fail(400, 'json');
        if (url.pathname === '/api/gift') return await gift(env, who, body);
        if (url.pathname === '/api/deadlines') return await addDeadlines(env, who, body);
        if (url.pathname === '/api/deadline') return await changeDeadline(env, who, body);
      }
      return fail(404, 'not-found');
    } catch (e) { console.error(JSON.stringify({ path: url.pathname, error: String(e?.message ?? e) })); return fail(500, 'server'); }
  },
};
