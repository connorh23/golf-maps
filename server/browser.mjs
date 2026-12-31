// Opens the app in Chrome with its real server on this computer, and a stand-in for Clerk: one account on two devices, the limits, going Pro, Pro ending and leaving.
import { createRequire } from 'node:module';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { root } from './build.mjs';
import { signer, start } from './local.mjs';
const puppeteer = createRequire(join(root, '.github/checks/x.js'))('puppeteer-core');

const [one, two] = readdirSync(join(root, 'courses')).map(f => JSON.parse(readFileSync(join(root, 'courses', f), 'utf8'))).filter(c => c.sample?.join() === '1,2,3' && c.sets[0].holes.length >= 9);
const maps = Object.fromEntries([one, two].flatMap(c => [`topo/${c.id}.json`, `topo/${c.id}-sample.json`, `scene/${c.id}.json`, `scene/${c.id}.png`, `scene/${c.id}-sample.png`]).map(f => [f, join(root, f)]));
const PORT = 8797, local = await start({ port: PORT, maps }), sign = signer(local.home), proxy = process.env.HTTPS_PROXY;
const browser = await (puppeteer.default ?? puppeteer).launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', ...(proxy ? [`--proxy-server=${proxy}`, '--proxy-bypass-list=localhost'] : [])] });
const SLOW = 60000; // without a graphics card, drawing a map can stop the page for half a minute
const READY = { waitUntil: 'domcontentloaded', timeout: SLOW }; // every step then waits for what it needs, not for fonts from another site
const problems = [], key = c => `${c.id}/0/`, holeOf = (c, n) => `#${c.id}-hole-${n}`;

// Clerk's part: who is signed in is kept in this browser, and a token is signed when asked for.
const CLERK = `window.Clerk={load:()=>new Promise(r=>setTimeout(r,+localStorage.getItem('slow')||0)),addListener:f=>{Clerk.tell=f;f({user:localStorage.getItem('in')?Clerk.person:null})},
 person:{id:'user_1',fullName:'Test golfer',unsafeMetadata:{fav:{'${two.id}':'1'}},delete:async()=>{localStorage.removeItem('in')}},
 get user(){return localStorage.getItem('in')?Clerk.person:null},get session(){return Clerk.user&&{getToken:()=>clerkToken('user_1')}},
 openSignIn:()=>{localStorage.setItem('in','1');Clerk.tell({user:Clerk.person})},mountUserButton:e=>{e.textContent='Test golfer'},unmountUserButton:e=>{e.textContent=''}}`;
async function device(name) {
  const page = await (await browser.createBrowserContext()).newPage(); await page.setViewport({ width: 1300, height: 800 });
  page.on('pageerror', e => problems.push(`${name}: ${e.message}`)); page.on('dialog', d => d.dismiss());
  const files = []; page.on('response', r => { const p = new URL(r.url()).pathname; if (/^\/(topo|scene|api)\//.test(p)) files.push(`${r.status()} ${p}`); });
  // What the app did, with times, for the message when something does not reach the server.
  const seen = []; page.on('console', m => { if (m.type() === 'warn') seen.push(`${Math.round(performance.now())} warning ${m.text()}`); }); page.on('requestfailed', r => seen.push(`${Math.round(performance.now())} failed ${r.url()} ${r.failure()?.errorText}`));
  for (const what of ['request', 'response']) page.on(what, r => { if (r.url().includes('/api/')) seen.push(`${Math.round(performance.now())} ${what === 'request' ? r.method() : r.status()} ${new URL(r.url()).pathname}`); });
  const state = async () => `${JSON.stringify(seen.slice(-12))} ${await page.evaluate(() => JSON.stringify({ plans: Object.keys(JSON.parse(localStorage.getItem('plans')) || {}), synced: Object.keys(JSON.parse(localStorage.getItem('synced'))?.items || {}), save: document.getElementById('save').textContent, note: document.getElementById('sync-note').textContent, tier: tiers.tier })).catch(e => e.message)} now ${Math.round(performance.now())}`;
  await page.exposeFunction('clerkToken', id => sign(id)); await page.setRequestInterception(true);
  page.on('request', r => { const u = new URL(r.url()); if (/clerk/.test(u.hostname)) r.respond({ contentType: 'text/javascript', headers: { 'access-control-allow-origin': '*' }, body: u.pathname.includes('clerk-js') ? CLERK : '' }); else r.continue(); });
  const until = async (what, fn, ...a) => { try { await page.waitForFunction(fn, { timeout: SLOW, polling: 100 }, ...a); } catch { throw Error(`${name}: timed out waiting for ${what}. Window: "${await page.$eval('#ask', e => e.textContent).catch(() => '')}", files: ${files.slice(-12)}`); } };
  return { page, files, until, state,
    open: async (c, n) => { await page.goto(`${local.home}/${holeOf(c, n)}`, READY); await until(`hole ${n}`, h => location.hash === h && document.querySelectorAll('.spot').length, holeOf(c, n)); await until('sign-in', () => !document.getElementById('account').hidden && tiers.account); },
    press: async t => { await until(`the button "${t}"`, t => [...document.querySelectorAll('#ask[open] button,#toast button')].some(b => b.textContent === t), t); await page.evaluate(t => [...document.querySelectorAll('#ask[open] button,#toast button')].find(b => b.textContent === t).click(), t); },
    click: id => page.$eval('#' + id, b => b.click()),
    plans: keys => until(`the plans ${keys}`, k => Object.keys(JSON.parse(localStorage.getItem('plans')) || {}).sort().join() === k, [...keys].sort().join()) };
}
const held = async () => Object.keys((await (await fetch(local.home + '/api/data', { headers: { authorization: `Bearer ${sign('user_1')}` } })).json()).items);
const server = async (what, test, from) => { for (let i = 0; ; i++) { const h = await held(); if (test(h)) return; if (i > 240) throw Error(`The server should hold ${what}, and has: ${h}. ${from ? await from.state() : ''}`); await new Promise(r => setTimeout(r, 250)); } };
const has = c => h => h.filter(k => k.startsWith('plan.')).join() === c.map(([c, n]) => `plan.${key(c)}${n}`).join();
try {
  const a = await device('First device');
  await a.open(one, 1); await a.until('heights on a sample hole', () => /plays like/.test(document.getElementById('shots').textContent));
  await a.click('sign-in'); await a.until('the favorite Clerk held', id => document.querySelector(`#list .star[data-k="${id}"]`)?.getAttribute('aria-pressed') === 'true', two.id);
  await a.click('save'); await server('the first plan', has([[one, 1]]), a); await a.page.close(); // two maps drawn at once are slow without a graphics card
  console.log('✓ Saving to the account');

  const b = await device('Second device');
  await b.open(two, 1); await b.click('save'); await b.click('sign-in');
  await b.until('word that the plan is only here', () => /only in this browser/.test(document.querySelector('#ask[open]')?.textContent));
  await b.plans([key(one) + 1, key(two) + 1]); await server('only the first course', has([[one, 1]]));
  await b.press(`Delete the plan at ${one.name}`); await b.press('Delete'); await b.plans([key(two) + 1]); await server('only the second course', has([[two, 1]]));
  console.log('✓ One course at a time on two devices');

  // A round goes from one device to another, a change made on both is put together, and a deletion arrives.
  const c = await device('Third device'), kept = async (d, want, test) => { for (let i = 0; ; i++) { const l = await d.page.evaluate(async () => { try { await golfRounds.sync(); return (await golfRounds.kept()).map(r => ({ name: r.name, total: r.total, holes: r.holes.map(h => h.score) })); } catch (e) { return String(e); } }); if (Array.isArray(l) && test(l)) return; if (i > 60) throw Error(`Expected ${want}, got ${JSON.stringify(l)}`); await new Promise(r => setTimeout(r, 250)); } };
  const rounds = async d => { await d.until('the button', () => !document.getElementById('my-rounds').hidden && document.querySelectorAll('#list li').length > 9); await d.click('my-rounds'); await d.until('My rounds', () => document.querySelector('.handicap-row')); };
  const inRounds = async (d, t) => { await d.until(`the button "${t}"`, t => { const x = [...document.querySelectorAll('#rounds button')].find(b => (b.textContent === t || b.querySelector('b')?.textContent === t) && !b.disabled); x?.click(); return !!x; }, t); };
  const type = (d, name, value) => d.until(`the box for ${name}`, (n, v) => { const e = document.querySelector(`#rounds[open] [aria-label="${n}"]`); if (!e) return false; e.value = v; e.dispatchEvent(new Event('input')); return true; }, name, value);
  await c.page.goto(local.home + '/', READY); await c.until('sign-in', () => tiers.account); await c.click('sign-in'); await c.until('the account', () => tiers.user);
  await rounds(b); await inRounds(b, 'Add a past round'); await inRounds(b, 'Fill in the scorecard'); await type(b, 'Hole 1, score', '5');
  await kept(b, 'the round on this device', l => l.length === 1 && l[0].holes[0] === 5); await rounds(c); await kept(c, 'the round on the other device', l => l.length === 1 && l[0].holes[0] === 5);
  await c.page.evaluate(() => golfRounds.kept().then(l => golfRounds.card(l[0]))); await c.page.setOfflineMode(true); await type(c, 'Hole 2, score', '6'); await type(b, 'Hole 3, score', '7'); await kept(b, 'the third hole', l => l[0].holes[2] === 7);
  await c.page.setOfflineMode(false); await kept(c, 'both changes', l => l[0].holes.slice(0, 3).join() === '5,6,7'); await kept(b, 'both changes', l => l[0].holes.slice(0, 3).join() === '5,6,7');
  await c.until('word of the other change', () => /another device/.test(document.querySelector('.say')?.textContent)); await inRounds(c, 'Delete'); await c.until('the round gone', () => document.querySelector('.rounds-list') === null && document.querySelector('.handicap-row'));
  await kept(c, 'no rounds', l => !l.length); await kept(b, 'no rounds', l => !l.length); await b.page.evaluate(() => document.getElementById('rounds').close()); await c.page.close();
  console.log('✓ Rounds on two devices');

  // The window about plans that are only here comes once. Deleting the old course's plans above made room, so a refusal is acted out.
  const windowOpen = () => !!document.querySelector('#ask[open]'), refuse = () => dispatchEvent(new CustomEvent('account-refused', { detail: ['other-course/0/1'] }));
  await b.page.evaluate(refuse); await b.press('Keep it this way'); await b.page.evaluate(refuse); await new Promise(r => setTimeout(r, 300));
  if (await b.page.evaluate(windowOpen)) throw Error('The same refused plans opened the window twice');

  await b.open(two, 5); await b.until('the free plan', () => tiers.tier === 'free');
  // Cancelling on the payment page: back to the hole, and no payment opens again.
  await b.click('art'); await b.press('Upgrade to Pro'); await b.until('the payment window', () => /takes no money/.test(document.querySelector('#ask[open]')?.textContent));
  await b.page.evaluate(() => localStorage.setItem('back', JSON.stringify(location.hash))); await b.page.goto(local.home + '/?pro=cancelled');
  await b.until('the hole and a note after cancelling', h => location.hash === h && !location.search && /No payment was made/.test(document.getElementById('toast')?.textContent) && tiers.tier === 'free', holeOf(two, 5));
  await new Promise(r => setTimeout(r, 2500)); if (await b.page.evaluate(windowOpen)) throw Error('Cancelling a payment opened another window');
  await b.click('art'); await b.press('Upgrade to Pro'); await Promise.all([b.page.waitForNavigation(READY), b.press('Pretend to pay')]);
  await b.until('Pro', () => tiers.tier === 'pro' && !document.querySelector('[data-pro]') && /plays like/.test(document.getElementById('shots').textContent) && !location.search && /You have Pro/.test(document.getElementById('toast')?.textContent));
  for (const f of [`/topo/${two.id}.json`, `/scene/${two.id}.png`]) if (!b.files.includes('200 ' + f)) throw Error(`Pro did not load ${f}: ${b.files}`);
  await b.open(two, 5); await b.until('Pro after opening the app again', () => tiers.tier === 'pro' && /plays like/.test(document.getElementById('shots').textContent));
  if (a.files.some(f => /\.(json|png)$/.test(f) && !/-sample\.|scene\/.*json/.test(f) && !f.includes('/api/'))) throw Error(`Pro files were asked for without Pro: ${a.files}`);
  console.log('✓ Going Pro');

  await b.click('my-data'); await Promise.all([b.page.waitForNavigation(READY), b.press('End Pro (test site only)')]);
  await b.until('word that Pro has ended', () => tiers.tier === 'free' && /Pro has ended.*saved plan still opens/.test(document.querySelector('#ask[open]')?.textContent)); await b.press('Not now');
  console.log('✓ Pro ending');

  await b.click('my-data'); await b.press('Delete my account'); await Promise.all([b.page.waitForNavigation(READY), b.press('Delete my account')]); await b.plans([]); await server('nothing', h => !h.length);
  console.log('✓ Deleting the account');
  await b.page.close();
  // Sign-in that takes longer than the hole to load: a guest who opens a link to a locked hole still gets the note about terrain.
  const g = await device('Slow sign-in'); await g.page.setViewport({ width: 900, height: 500 }); await g.page.goto(local.home + '/limits.js', READY); await g.page.evaluate(() => localStorage.setItem('slow', '8000'));
  await g.open(one, 4); await g.until('the note at a locked hole', () => /Terrain is free on holes 1, 2 and 3/.test(document.getElementById('toast')?.textContent)); await g.page.close();
  console.log('✓ A link to a locked hole with a slow sign-in');
  const failed = [...a.files, ...b.files].filter(f => !/^(200|304)/.test(f) && !/^404 \/api\/items/.test(f)); if (failed.length) problems.push(`Requests that failed: ${failed}`);
} catch (e) { problems.push(e.message, local.log().split('\n').filter(l => /error/i.test(l)).slice(-5).join('\n')); }
await browser.close(); local.stop();
if (problems.length) { console.error(problems.filter(Boolean).map(p => `✗ ${p}`).join('\n')); process.exitCode = 1; }
