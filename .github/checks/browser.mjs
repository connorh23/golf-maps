// Serves the site under /golf-maps/, as GitHub Pages does, and opens it in Chrome: the course list, a hole in both views, saving a plan and a favorite, a phone-sized screen, and signing in and out with a stand-in for Clerk, what a guest, a free account and Pro can do in a trial run, and that work is not lost.
import {createServer} from 'node:http';
import {readFile,readdir} from 'node:fs/promises';
import {extname,join,normalize,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import puppeteer from 'puppeteer-core';

// The checks never contact Clerk: account.js is served without its key, or with a made-up one that points at the stand-in below.
const CLERK_HOST='clerk.example.com',KEY_LINE=/^const CLERK_KEY='.*';$/m;
const FAKE_KEY='pk_test_'+Buffer.from(CLERK_HOST+'$').toString('base64');

const root=fileURLToPath(new URL('../../',import.meta.url));
const TYPES={'.html':'text/html','.css':'text/css','.js':'text/javascript','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml'};
let down=false,release='',allOn=false; // down: the site can't be reached. release: text added to app.js, as a new version would. allOn: the switches in limits.js are on
const server=createServer(async(req,res)=>{
  if(down){req.socket.destroy();return}
  const path=decodeURIComponent(new URL(req.url,'http://x').pathname);
  if(path==='/favicon.ico')return res.writeHead(204).end();
  const file=normalize(join(root,path.replace(/^\/golf-maps\//,'')||'index.html'));
  try{
    if(!path.startsWith('/golf-maps/')||!file.startsWith(normalize(root+sep)))throw 0;
    let body=await readFile(file);if(file.endsWith('account.js'))body=body.toString().replace(KEY_LINE,`const CLERK_KEY='${req.headers['x-fake-clerk']?FAKE_KEY:''}';`);if(file.endsWith('limits.js')&&(allOn||req.headers['x-fake-clerk']))body=body.toString().replace(/\b(limits|prompts|data|rounds|estimate|auto):false/g,'$1:true');if(release&&file.endsWith('app.js'))body+=release;res.writeHead(200,{'content-type':TYPES[extname(file)]??'application/octet-stream'}).end(body);
  }catch{res.writeHead(404).end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base=`http://127.0.0.1:${server.address().port}/golf-maps/`;
const courses=await Promise.all((await readdir(join(root,'courses'))).map(async f=>JSON.parse(await readFile(join(root,'courses',f),'utf8'))));
const course=courses.find(c=>c.sets.some(s=>s.holes.length>=9)),hole=course.sets.find(s=>s.holes.length>=9).holes[0];

const FAKE_CLERK=`window.Clerk={load:async o=>{Clerk.options=o},addListener:f=>{Clerk.tell=f;f({user:null})},user:{id:'user_1',unsafeMetadata:{fav:{'${course.id}':'1'}},reload:async()=>{},updateMetadata:async({unsafeMetadata:m})=>{Clerk.sent=m}},openSignIn:()=>Clerk.tell({user:Clerk.user}),
 mountUserButton:e=>{e.textContent='Test golfer'},unmountUserButton:e=>{e.textContent=''}}`;

const proxy=process.env.HTTPS_PROXY;
const browser=await puppeteer.launch({executablePath:process.env.CHROME_PATH??'/usr/bin/google-chrome',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader',...(proxy?[`--proxy-server=${proxy}`]:[])]});
const problems=[];
const SLOW=+process.env.SLOW||60000; // without a graphics card, drawing a map can stop the page for half a minute
// Every wait looks ten times a second (polling:100). The usual way, once for each drawn frame, can miss things: without a graphics card, Chrome sometimes stops drawing for a while.
const READY={waitUntil:'domcontentloaded',timeout:SLOW}; // every step then waits for what it needs, not for fonts from another site
async function visit(size,label){
  const page=await browser.newPage();
  await page.setViewport(size);
  page.on('pageerror',e=>problems.push(`${label}: ${e.message}`));
  page.on('response',r=>{if(r.status()>=400)problems.push(`${label}: ${r.status()} ${r.url()}`)});
  const files=[];page.on('request',r=>{const p=new URL(r.url()).pathname;if(p.includes('/courses/'))files.push(p)});
  page.on('requestfailed',r=>{if(r.failure()?.errorText!=='net::ERR_ABORTED')problems.push(`${label}: ${r.url()} ${r.failure()?.errorText}`)});
  const until=async(what,fn,...args)=>{
    try{await page.waitForFunction(fn,{timeout:SLOW,polling:100},...args)}
    catch{throw Error(`${label}: timed out waiting for ${what}. Page status: "${await page.$eval('#load',e=>e.hidden?'':e.textContent).catch(()=>'')}"`)}
  };
  const loaded=()=>document.getElementById('load').hidden;
  await page.evaluateOnNewDocument(()=>{try{localStorage.setItem('hinted','1')}catch{}}); // the first-time hint takes room on the map
  await page.goto(base,READY);
  await until('the course list',names=>names.every(n=>document.body.textContent.includes(n)),courses.map(c=>c.name));
  if(files.length)throw Error(`${label}: the list alone loaded ${files}`);
  if(await page.$eval('#account',e=>!!e.offsetParent))throw Error(`${label}: the account row shows without a Clerk key`);
  await page.evaluate(name=>[...document.querySelectorAll('button')].find(b=>b.querySelector('b')?.textContent===name).click(),course.name);
  await until('the course to open',id=>location.hash.startsWith('#'+id),course.id);
  await page.goto(`${base}#${course.id}-hole-${hole.n}`,READY);
  await until(`hole ${hole.n} with its shot markers`,n=>document.body.innerText.includes('Hole '+n)&&document.querySelectorAll('.maplibregl-marker').length>=2,hole.n);
  await until('the hole to finish loading',loaded);
  const spots={3:2,4:3,5:4}[hole.par];
  if(spots)await until(`${spots-1} target points on a par ${hole.par}`,n=>document.querySelectorAll('.spot').length===n,spots);
  const lists=await page.$$eval('#tee option',l=>l.map(o=>o.value).filter(v=>v!=='hand'));
  if(lists.length>1){
    const bar=()=>page.$eval('#pick',e=>e.textContent),was=await bar(),shots=await page.$eval('#shots',e=>e.textContent);
    await page.select('#tee',lists.at(-1));
    await until('the hole from other tees',(was,shots)=>document.getElementById('pick').textContent!==was&&document.getElementById('shots').textContent!==shots,was,shots);
    if(!await page.evaluate(v=>localStorage.getItem('tees').includes(v),lists.at(-1)))throw Error(`${label}: the tees picked were not kept`);
    await page.select('#tee',lists[0]);
  }
  const middle=s=>page.$eval(s,e=>{const r=e.getBoundingClientRect();return[r.x+r.width/2,r.y+r.height/2]}),gripFrom=await middle('.bend'),teeAt=await middle('.spot.tee'),gripTo=gripFrom.map((v,i)=>(v+teeAt[i])/2);
  await page.mouse.move(...gripFrom);await page.mouse.down();await page.mouse.move(...gripTo,{steps:5});await page.mouse.up();
  const slid=await middle('.bend');if(Math.hypot(slid[0]-gripTo[0],slid[1]-gripTo[1])>4||/draw|fade/.test(await page.$eval('#shots',e=>e.textContent)))throw Error(`${label}: the aim handle did not slide along its line`);
  await page.$eval('.bend',b=>{b.focus();b.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))});
  await until('a shaped shot',()=>/\d+ yd (draw|fade)/.test(document.getElementById('shots').textContent));
  await page.$eval('.bend',b=>{for(const key of ['ArrowUp','Enter'])b.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true}))});
  await page.type('.aim-name input','Tall fir');
  await page.keyboard.press('Enter');
  await until('the name of the aim point',()=>document.querySelector('.bend-tag b')?.textContent==='Tall fir'&&!document.querySelector('.aim-name'));
  const cardAt=()=>page.$eval('.yds',e=>{const r=e.getBoundingClientRect();return[r.x+r.width/2,r.y+r.height/2]}),[cardX,cardY]=await cardAt(),down=cardY<400?120:-120;
  await page.mouse.move(cardX,cardY);await page.mouse.down();await page.mouse.move(cardX,cardY+down,{steps:5});await page.mouse.up();
  const dropped=await cardAt();if(Math.abs(dropped[1]-cardY-down)>3)throw Error(`${label}: a shot card dragged by ${down} moved by ${dropped[1]-cardY}`);
  await page.$eval('#save',b=>b.click());
  await page.$eval('#fav',b=>b.click());
  await page.reload(READY);
  await until('the favorite hole in the list',name=>[...document.querySelectorAll('#list b')].some(b=>b.textContent===name),`${course.name}, hole ${hole.n}`);
  await until('the yards of the favorite hole',()=>/ yds$/.test(document.querySelector('#list .group+li span').textContent));
  if(new Set(files).size>1)throw Error(`${label}: one course needs one file, not ${[...new Set(files)]}`);
  await until('the saved plan to load again',()=>document.getElementById('save').textContent.includes('Saved'));
  await until('the saved aim point',()=>document.getElementById('shots').textContent.includes('aim at Tall fir'));
  await until('the shot card where it was dropped',([x,y])=>{const r=document.querySelector('.yds').getBoundingClientRect();return Math.hypot(r.x+r.width/2-x,r.y+r.height/2-y)<4},dropped);
  await until('the saved shot shape',()=>/\d+ yd (draw|fade)/.test(document.getElementById('shots').textContent));
  await until('the hole to finish loading',loaded);
  await page.evaluate(()=>localStorage.clear());
  await until('the rendered view',()=>document.getElementById('art').getAttribute('aria-pressed')==='true'&&document.getElementById('load').hidden);
  await page.$eval('#next',b=>b.click());
  await until('the next hole in the rendered view',h=>location.hash===h&&document.getElementById('load').hidden,`#${course.id}-hole-${course.sets.find(s=>s.holes.length>=9).holes[1].n}`);
  await page.$eval('#photo',b=>b.click());
  await until('the satellite view alone',()=>document.getElementById('art').getAttribute('aria-pressed')==='false'&&document.getElementById('load').hidden);
  // A drive from these tees has tall trees right in front of it.
  await page.goto(`${base}#jackson-park-golf-course-hole-5`,READY);
  await until('the red outline and warning about trees in the way of a shot',()=>golfApp.at().key==='jackson-park-golf-course/0/5'&&document.querySelector('.yds.bad .brief')&&/in the way/.test(document.getElementById('shots').textContent));
  if(!await page.evaluate(()=>[...document.querySelectorAll('.yds')].every(e=>e.querySelector('.brief .num').textContent===/(\d+) yards/.exec(e.getAttribute('aria-label'))[1])))throw Error(`${label}: a small shot card does not show the actual distance`);
  const off=await page.evaluate(()=>[...document.querySelectorAll('.yds')].map(e=>{const s=e.getAttribute('aria-label'),m=/(\d+) yds (over stock|under stock|past your)/.exec(s);return{s,want:m?(m[2]==='under stock'?'\u2212':'+')+m[1]:/Stock \d+ yds/.test(s)?'':'a stock distance',shown:e.querySelector('.over')?.textContent||''}}).filter(c=>c.want!==c.shown));
  if(off.length)throw Error(`${label}: a shot card does not show how far the shot is from the club's stock distance: ${JSON.stringify(off)}`);
  const marks=await page.evaluate(()=>{const want=[...document.querySelectorAll('.yds')].map(e=>/(\d+) yards, plays like (\d+)/.exec(e.getAttribute('aria-label'))).filter(m=>m&&Math.abs(m[2]-m[1])>=3).map(m=>`${+m[2]>+m[1]?'\u25b2':'\u25bc'} plays ${m[2]}`);return{want:want.sort(),shown:[...document.querySelectorAll('.plays:not([hidden]) span')].map(e=>e.textContent).sort()}});
  if(!marks.want.length||String(marks.want)!==String(marks.shown))throw Error(`${label}: the plays-like marks do not match the shots: ${JSON.stringify(marks)}`);
  // The elevation widget opens by default on a wide screen only, has a mark for the start and each target, and folds away.
  const chart=()=>page.evaluate(()=>{const s=document.querySelector('#profile-view svg');return{open:document.getElementById('profile-fold').getAttribute('aria-expanded')==='true',seen:!!document.getElementById('profile').offsetWidth,marks:s?.querySelectorAll('.mark').length,want:document.querySelectorAll('.yds').length+1,says:s?.getAttribute('aria-label')||''}});
  const before=await chart();if(!before.seen||before.open===!!size.isMobile)throw Error(`${label}: the elevation widget is not as expected when a hole opens: ${JSON.stringify(before)}`);
  if(!before.open)await page.$eval('#profile-fold',b=>b.click());
  const drawn=await chart();if(!drawn.open||drawn.marks!==drawn.want||!/Driver point, \d+ yards from the start: (\d+ feet (above|below) it|level)/.test(drawn.says))throw Error(`${label}: the elevation widget does not show every target: ${JSON.stringify(drawn)}`);
  await page.$eval('#profile-fold',b=>b.click());if((await chart()).open||await page.$eval('#profile-view',e=>e.offsetHeight))throw Error(`${label}: the elevation widget does not fold away`);
  await page.$eval('.yds.bad',b=>b.click());
  await until('the scorecard a pressed shot card opens into',()=>/ ft trees? in the way$/.test(document.querySelector('.yds.open .strip.hit')?.textContent)&&document.querySelectorAll('.yds.open').length===1);
  // Bent a little more at a time, the drive comes to pass just over a tree.
  await page.$eval('.yds.open',b=>b.click());
  const free=()=>page.evaluate(()=>golfApp.trees().find(t=>t.clear&&document.elementFromPoint(t.x,t.y)?.matches('canvas')));
  await until('the map to stand still',()=>{const r=document.querySelector('.spot.green').getBoundingClientRect(),at=r.x+','+r.y,n=window.still?.at===at?window.still.n+1:0;window.still={at,n};return n>5});
  let tree;for(let i=0;i<40&&!(tree=await free());i++)await page.$eval('.bend',b=>{b.focus();b.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))});
  if(!tree)throw Error(`${label}: no tree that a bent drive clears. ${await page.evaluate(()=>JSON.stringify({drive:document.querySelector('.bend')?.getAttribute('aria-label').slice(0,40),shots:document.getElementById('shots').textContent.slice(0,200),trees:golfApp.trees().map(t=>[Math.round(t.x),Math.round(t.y),t.clear,document.elementFromPoint(t.x,t.y)?.outerHTML.slice(0,60)])}))}`);
  await page.mouse.click(tree.x,tree.y);
  await until('the note about a cleared tree',()=>/^\d+ ft tree.*clears it by about \d+ ft/.test(document.querySelector('.tree-tip')?.textContent));
  await page.$eval('.tree-tip .dim',b=>b.click());
  await until('its circle to dim',()=>document.querySelector('.tree-tip .dim').textContent==='Brighten circle'&&JSON.parse(localStorage.getItem('dimmed')).length===1);
  await page.$eval('.tree-tip .shut',b=>b.click());
  await page.evaluate(()=>localStorage.removeItem('dimmed')); // the next window starts with every circle bright
  if(await page.$('.tree-tip'))throw Error(`${label}: the note about a tree does not close`);
  await page.$eval('#cards',b=>b.click());
  await until('every shot card open',()=>document.querySelectorAll('.yds.open').length===document.querySelectorAll('.yds').length);
  await page.reload(READY);
  await until('the shot cards still open after a reload',()=>document.querySelector('.yds.open')&&!document.querySelector('.yds .brief'));
  await page.$eval('#cards',b=>b.click());
  await until('every shot card small again',()=>document.querySelector('.yds')&&!document.querySelector('.yds.open'));
  await page.close();
  console.log(`✓ ${label}`);
}
async function account(){
  const page=await browser.newPage();
  page.on('pageerror',e=>problems.push(`Account: ${e.message}`));
  await page.setRequestInterception(true);
  page.on('request',r=>{
    const {hostname,pathname}=new URL(r.url());
    if(hostname===CLERK_HOST)r.respond({contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},body:pathname.includes('clerk-js')?FAKE_CLERK:''});
    else r.continue(/\/(account|limits)\.js$/.test(pathname)?{headers:{...r.headers(),'x-fake-clerk':'1'}}:{});
  });
  const shown=id=>page.waitForFunction(id=>document.getElementById(id)?.offsetParent,{timeout:SLOW,polling:100},id).catch(()=>{throw Error(`Account: #${id} did not show`)});
  await page.goto(base,READY);
  await shown('sign-in');
  if(await page.evaluate(()=>Clerk.options.afterSignOutUrl)!=='/golf-maps/')throw Error('Account: signing out leaves the site');
  await page.$eval('#sign-in',b=>b.click());
  await shown('user');
  await page.waitForFunction(id=>document.querySelector(`#list .star[data-k="${id}"]`)?.getAttribute('aria-pressed')==='true',{timeout:SLOW,polling:100},course.id).catch(()=>{throw Error('Account: a favorite in the account did not show')});
  await page.$eval('#list .star[aria-pressed=false]',b=>b.click());
  await page.waitForFunction(()=>Object.keys(Clerk.sent?.fav??{}).length===1,{timeout:SLOW,polling:100}).catch(()=>{throw Error('Account: a new favorite was not saved to the account')});
  await page.evaluate(()=>Clerk.tell({user:null}));
  await shown('sign-in');
  await page.waitForFunction(()=>/signed out/.test(document.querySelector('#ask[open]')?.textContent),{timeout:SLOW,polling:100}).catch(()=>{throw Error('Account: signing out did not ask what to keep')});
  await Promise.all([page.waitForNavigation(READY),page.evaluate(()=>[...document.querySelectorAll('#ask button')].find(b=>b.textContent.startsWith('Remove')).click())]);
  await shown('sign-in');
  if(await page.evaluate(()=>['favorites','plans','bag','synced'].some(k=>localStorage.getItem(k))))throw Error('Account: things were left behind after signing out');
  await page.$eval('#sign-in',b=>b.click());
  await page.waitForFunction(id=>document.querySelector(`#list .star[data-k="${id}"]`)?.getAttribute('aria-pressed')==='true',{timeout:SLOW,polling:100},course.id).catch(()=>{throw Error('Account: signing in again did not bring the favorite back')});
  await page.close();
  console.log('✓ Account');
}
// The limits in limits.js, tried in a trial run (?try=guest), which keeps pretend data in the tab.
async function tiers(){
  const page=await browser.newPage();await page.setViewport({width:1300,height:800});
  page.on('pageerror',e=>problems.push(`Limits: ${e.message}`));
  // Every note that shows, with its time, for the message when a step times out.
  await page.evaluateOnNewDocument(()=>{window.NOTES=[];let was='';new MutationObserver(()=>{const t=document.getElementById('toast')?.textContent||'';if(t!==was)NOTES.push([Math.round(performance.now()),was=t])}).observe(document,{childList:true,subtree:true})});
  const files=[];page.on('request',r=>{const p=new URL(r.url()).pathname;if(/\/(topo\/.*|scene\/.*\.png)$/.test(p))files.push(p)});
  const two=courses.filter(c=>c.sample&&c.sets[0].holes.length>=9&&c.sample.join()==='1,2,3').slice(0,2),holeOf=(c,n)=>`#${c.id}-hole-${n}`;
  const until=async(what,fn,...a)=>{try{await page.waitForFunction(fn,{timeout:SLOW,polling:100},...a)}catch{throw Error(`Limits: timed out waiting for ${what}. Window: "${await page.$eval('#ask',e=>e.textContent).catch(()=>'')}" Notes so far: ${await page.evaluate(()=>JSON.stringify([NOTES,golfApp.at(),localStorage.getItem('lockTold'),Math.round(performance.now())])).catch(()=>'')}`)}};
  const press=text=>page.evaluate(t=>{const b=[...document.querySelectorAll('#ask[open] button'),...document.querySelectorAll('#toast button')].find(b=>b.textContent===t);if(!b)throw Error(`Limits: no button "${t}"`);b.click()},text);
  const count=n=>until(`${n} saved plans`,n=>Object.keys(JSON.parse(localStorage.getItem('plans'))||{}).length===n,n);
  const at=async(c,n)=>{await page.evaluate(h=>{location.hash=h},holeOf(c,n));await until(`hole ${n}`,key=>golfApp.at().key===key&&document.querySelectorAll('.spot').length,`${c.id}/0/${n}`)};
  const save=()=>page.$eval('#save',b=>b.click()),asks=(what,text)=>until(what,t=>document.querySelector('#ask[open]')?.textContent.includes(t),text);
  const shots=()=>page.$eval('#shots',e=>e.textContent);
  // The arcs go away 2.5 seconds after the last key, and drawing a map can stop the page for longer than that. So the key is pressed and the arcs are read in one go, again until they are there.
  const arcs=who=>until(`club arcs for ${who}`,()=>{const s=document.querySelector('.spot:not(.tee)');if(!s)return false;s.focus();s.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));const t=[...document.querySelectorAll('.arc-tag')].map(e=>e.textContent);return t.length>1&&t.every(t=>/^[A-Z\d].* \d+$/.test(t))});
  await page.goto(`${base}?try=guest${holeOf(two[0],1)}`,READY);
  await until('heights on a sample hole',()=>/plays like/.test(document.getElementById('shots').textContent));
  if(/iron|wood|wedge|hybrid|Driver,/.test(await shots()))throw Error(`Limits: a guest is shown a club: ${await shots()}`);
  await arcs('a guest');
  for(const n of[1,2,3]){await at(two[0],n);await save();await count(n)}
  await at(two[0],4);
  if(await page.$eval('#tilt',b=>b.hidden||b.dataset.pro!=='terrain'))throw Error('Limits: the tilted view is not locked on a locked hole');
  if(/plays like|hill/.test(await shots())||await page.$eval('#art',b=>b.getAttribute('aria-pressed')==='true'||b.dataset.pro!=='terrain'))throw Error('Limits: a guest gets terrain on a locked hole');
  await arcs('a guest on a locked hole');
  await until('the note at the first locked hole',()=>/Terrain is free on holes 1, 2 and 3/.test(document.getElementById('toast')?.textContent));await press('See what Pro adds');await asks('the Pro window','First you make a free account');
  await press('$4.99 a month');if(await page.evaluate(()=>[...document.querySelectorAll('#ask .seg [aria-pressed=true]')].map(b=>b.textContent).join())!=='$4.99 a month')throw Error('Limits: the monthly price was not picked');await press('$29.99 a year');await press('Not now');
  await page.$eval('#clubs',b=>b.click());await asks('the Pro window from Clubs','Your clubs are part of Pro');await press('Set right- or left-handed');await until('the choice of hand',()=>document.querySelector('#bag[open]')&&document.getElementById('hand').offsetParent);await page.$eval('#bag-done',b=>b.click());
  await save();await asks('the sign-up window at a 4th plan','free account');
  await press('Create a free account');await press('Pretend to sign in');await count(4);
  await arcs('a free account');
  await at(two[1],1);await save();await asks('the second-course window',two[0].name);
  await press('Cancel');await count(4);
  await save();await press('Delete the 4 old plans');await press('Delete and save');await count(1);
  await press('Undo');await count(4);
  const locked=files.filter(f=>!f.includes('-sample.'));if(locked.length)throw Error(`Limits: Pro files were loaded without Pro: ${locked}`);
  await save();await press('Upgrade to Pro');await press('Pretend to pay');await count(5);
  await until('Pro to open the terrain and clubs',()=>!document.querySelector('[data-pro]')&&/plays like \d+ yds, [A-Z\d]/.test(document.getElementById('shots').textContent));
  await arcs('Pro');
  if(!files.some(f=>f.endsWith(`/scene/${two[1].id}.png`)))throw Error('Limits: Pro did not load the full terrain');
  await page.$eval('#my-data',b=>b.click());await asks('the Account page',"Trial player");
  await press('Delete my account');await Promise.all([page.waitForNavigation(READY),press('Delete my account')]);await count(0);
  if(await page.evaluate(()=>sessionStorage.getItem('try.account')))throw Error('Limits: the account was not emptied');
  await page.goto(base,READY);if(await page.evaluate(()=>tiers.trying||localStorage.getItem('plans')))throw Error('Limits: a trial run left something behind');
  await page.close();
  console.log('✓ Limits');
}
// Things that keep a player's work and advice right: unsaved shots after a reload, Undo, the Back button, search, and shots no club reaches.
async function safety(){
 const page=await browser.newPage();await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true});
 page.on('pageerror',e=>problems.push(`Safety: ${e.message}`));
 const until=async(what,fn,...a)=>{try{await page.waitForFunction(fn,{timeout:SLOW,polling:100},...a)}catch{throw Error(`Safety: timed out waiting for ${what}`)}};
 const shots=()=>page.$eval('#shots',e=>e.textContent),press=s=>page.$eval(s,b=>b.click()),undo=()=>page.evaluate(()=>[...document.querySelectorAll('#toast button')].find(b=>b.textContent==='Undo').click());
 const same=(what,text)=>until(what,t=>document.getElementById('shots').textContent===t,text),at=(what,hash)=>until(what,h=>location.hash===h&&document.getElementById('load').hidden,hash);
 const id='druids-glen',on=n=>until(`hole ${n}`,k=>golfApp.at().key===k&&/plays like/.test(document.getElementById('shots').textContent),`${id}/0/${n}`);
 await page.goto(base,READY);await until('the course list',()=>document.querySelectorAll('#list li').length>9);
 const find=q=>page.evaluate(q=>{const e=document.getElementById('q');e.value=q;e.dispatchEvent(new Event('input'));return[...document.querySelectorAll('#list b')].map(b=>b.textContent)},q);
 for(const[q,name]of[['druids',"Druid's Glen"],['Tam o\u2019Shanter',"Tam o'Shanter Golf & Country Club"],['snoqualmie ridge club','The Club at Snoqualmie Ridge']])if(!(await find(q)).includes(name))throw Error(`Safety: searching for "${q}" does not find ${name}`);
 if((await find('zzz')).length)throw Error('Safety: a search for nonsense finds a course');
 await find('druids');await page.$eval('#q',e=>e.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})));await at('Enter to open the only course found','#'+id);
 await page.evaluate(()=>document.querySelectorAll('#holes button')[1].click());await on(2);
 await press('#next');await on(3);await page.evaluate(()=>history.back());await at('Back to go from a hole to its course','#'+id);
 await page.evaluate(()=>history.back());await at('Back to go from a course to the county','#all');
 await page.evaluate(h=>{location.hash=h},`#${id}-hole-2`);await on(2);
 const cut=await page.evaluate(()=>[...document.querySelectorAll('.yds:not(.open)')].filter(e=>{const r=document.createRange();r.selectNodeContents(e.querySelector('.num'));return r.getBoundingClientRect().right>e.getBoundingClientRect().right-3}).map(e=>e.textContent));
 if(cut.length)throw Error(`Safety: a shot card cuts off its text: ${cut}`);
 const fresh=await shots();if(/past your/.test(fresh))throw Error('Safety: a drive the player can hit is marked as out of reach');
 // One key press at a time, because how far each one moves the shot depends on the zoom, which may still be changing
 await until('the warning that a drive is out of reach',()=>{if(/yds past your Driver/.test(document.getElementById('shots').textContent)&&document.querySelector('.yds.near .over'))return true;document.querySelector('.spot.drive').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',bubbles:true}))});
 await page.$eval('#plan-note',e=>{e.value='Miss left';e.dispatchEvent(new Event('input'))});const far=await shots();
 await page.reload(READY);await on(2);await same('unsaved shots after a reload',far);
 if(await page.$eval('#plan-note',e=>e.value)!=='Miss left')throw Error('Safety: an unsaved note was lost in a reload');
 await press('#reset');await same('the reset shots',fresh);await undo();await same('Undo to bring reset shots back',far);
 await press('#clubs-2');await page.$eval('#yds-0',e=>{e.value=300;e.dispatchEvent(new Event('input'))});const long=await shots();
 const driver=()=>page.$eval('#yds-0',e=>e.value);
 await press('#bag-reset');if(await driver()!=='250')throw Error('Safety: Start over did not reset the clubs');await press('#bag-reset');if(await driver()!=='300')throw Error('Safety: Start over could not be undone');
 await same('the shots from before starting over',long);await press('#bag-reset');await press('#bag-done');await until('the note about the clubs',()=>document.querySelector('#toast'));await undo();await same('the clubs back after closing the window',long);
 await press('#save');await until('the plan to be saved',()=>document.getElementById('save').textContent.includes('Saved'));
 await press('#unplan');await until('the plan to be deleted',()=>!Object.keys(JSON.parse(localStorage.getItem('plans'))).length&&document.getElementById('plan-note').value==='');
 await undo();await until('Undo to bring a deleted plan back',()=>Object.keys(JSON.parse(localStorage.getItem('plans'))).length===1&&document.getElementById('plan-note').value==='Miss left'&&document.getElementById('save').textContent.includes('Saved'));await same('its shots',long);
 await page.waitForFunction(()=>!localStorage.getItem('drafts'),{timeout:SLOW,polling:100}).catch(async()=>{throw Error(`Safety: a saved plan is still kept as a draft: ${await page.evaluate(()=>localStorage.getItem('drafts'))}`)}); // looks on a timer, because the frames other waits count can stall on a slow machine
 await page.evaluate(()=>localStorage.clear());await page.close();
 console.log('✓ Safety');
}
// The tilted view, on the steepest hole there is: the 3D button raises the ground, the next hole stays tilted, a green is seen from above, and going back leaves the flat map as it was.
async function tilted(){
 const page=await browser.newPage();await page.setViewport({width:480,height:420});
 page.on('pageerror',e=>problems.push(`Tilted: ${e.message}`));
 const until=async(what,fn,...a)=>{try{await page.waitForFunction(fn,{timeout:SLOW,polling:100},...a)}catch{throw Error(`Tilted: timed out waiting for ${what}. ${await page.evaluate(()=>JSON.stringify(golfApp.tilt())).catch(()=>'')}`)}};
 const press=s=>page.$eval(s,b=>b.click()),up=n=>until(`hole ${n} with raised ground and trees`,n=>{const t=golfApp.tilt();return golfApp.at().key==='the-club-at-snoqualmie-ridge/0/'+n&&t.pitch>59&&t.ground&&t.trees>50&&Math.abs(t.height-3)<.01&&!t.moving&&document.getElementById('load').hidden},n);
 const topo=()=>page.$eval('#topo',b=>b.getAttribute('aria-pressed'));
 await page.evaluateOnNewDocument(()=>{try{localStorage.setItem('hinted','1')}catch{}});
 await page.goto(`${base}#the-club-at-snoqualmie-ridge-hole-15`,READY);await until('the hole',()=>golfApp.at().key==='the-club-at-snoqualmie-ridge/0/15'&&document.getElementById('load').hidden&&document.querySelector('.spot.green'));
 if((await page.evaluate(()=>golfApp.tilt())).ground||await topo()!=='true')throw Error('Tilted: the flat view is not as before');
 const view=()=>page.evaluate(()=>golfApp.tilt()),kept=async(what,was)=>{const now=await view(),off=Math.hypot((now.at[0]-was.at[0])*75000,(now.at[1]-was.at[1])*111195);if(off>4||Math.abs(now.zoom-was.zoom)>.05||Math.abs(now.bearing-was.bearing)>.1)throw Error(`Tilted: ${what} moved the map by ${off.toFixed(1)} m and ${(now.zoom-was.zoom).toFixed(2)} zoom`)};
 const calm=()=>until('the map to stand still',()=>{const t=golfApp.tilt(),k=String([t.at,t.zoom]),n=window.rest?.k===k&&!t.moving?window.rest.n+1:0;window.rest={k,n};return n>8});
 await page.mouse.move(150,300);await page.mouse.down();await page.mouse.move(210,250,{steps:4});await page.mouse.up();await page.$eval('.maplibregl-ctrl-zoom-in',b=>b.click());
 await calm();
 const before=await view();await press('#tilt');await up(15);await new Promise(r=>setTimeout(r,600));await kept('turning 3D on',before);
 if(await topo()!=='false')throw Error('Tilted: contours are not off at first');
 await press('#heights [data-t="5"]');await until('ground at 5 times its height',()=>Math.abs(golfApp.tilt().height-5)<.01&&localStorage.getItem('height3d')==='5');await new Promise(r=>setTimeout(r,1500));await kept('changing the height',before);
 await press('#heights [data-t="3"]');await press('#prev');await up(14);
 await new Promise(r=>setTimeout(r,1500));
 const off=await page.evaluate(()=>{const b=document.getElementById('map').getBoundingClientRect();return[...document.querySelectorAll('.spot')].filter(e=>{const r=e.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2;return x<b.left||x>b.right||y<b.top||y>b.bottom}).length});
 if(off)throw Error(`Tilted: ${off} points of the hole are off the map`);
 await press('.maplibregl-ctrl-zoom-in');await calm();const near=await view();
 await press('.spot.green');await until('the green from above',()=>document.body.classList.contains('on-green')&&!golfApp.tilt().moving&&golfApp.tilt().pitch<.01);
 await press('#green-back');await until('the tilted hole after its green',()=>!golfApp.tilt().moving&&golfApp.tilt().pitch>59&&golfApp.tilt().ground);await new Promise(r=>setTimeout(r,600));await kept('coming back from the green',near);
 const tilted=await view();await press('#tilt');await until('the flat map again',()=>{const t=golfApp.tilt();return t.pitch<.01&&!t.ground&&!t.moving});await kept('turning 3D off',tilted);
 await calm();const flat=await view();await press('.spot.green');await until('the green from the flat map',()=>document.body.classList.contains('on-green')&&!golfApp.tilt().moving&&golfApp.tilt().zoom>18);
 await press('#green-back');await calm();await kept('coming back to the flat map from the green',flat);
 if(await topo()!=='true')throw Error('Tilted: contours did not come back');
 await page.evaluate(()=>localStorage.clear());await page.close();
 console.log('✓ Tilted');
}
// Finding your way around: the hole row, the first-time hint, names for screen readers, keyboard focus, and what happens when files do not load.
async function ease(){
 const page=await browser.newPage();await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true});
 let broken=null;page.on('pageerror',e=>{if(!broken)problems.push(`Ease: ${e.message}`)});
 await page.setRequestInterception(true);page.on('request',r=>broken?.test(r.url())?r.abort():r.continue());
 const until=async(what,fn,...a)=>{try{await page.waitForFunction(fn,{timeout:SLOW,polling:100},...a)}catch{throw Error(`Ease: timed out waiting for ${what}`)}};
 const must=async(what,fn,...a)=>{if(!await page.evaluate(fn,...a))throw Error(`Ease: ${what}`)},press=s=>page.$eval(s,b=>b.click());
 const again=()=>page.evaluate(()=>[...document.querySelectorAll('#toast button,#load button')].find(b=>b.textContent==='Try again').click());
 broken=/maplibre-gl\.js/;await page.goto(base,READY);await until('the note that the map could not start',()=>/could not start/.test(document.getElementById('load').textContent)&&document.querySelector('#load button'));
 broken=null;await Promise.all([page.waitForNavigation(READY),again()]);await until('the course list',()=>document.querySelectorAll('#list li').length>9);
 await press('#menu');await must('opening the course list does not move the keyboard to it',()=>!!document.activeElement.closest('aside'));
 broken=/courses\/druids-glen/;await page.evaluate(()=>[...document.querySelectorAll('#list button')].find(b=>/Druid/.test(b.textContent)).click());
 await until('the note that a course did not load',()=>/did not load/.test(document.querySelector('#toast.bad')?.textContent));
 broken=null;await again();await until('the course after trying again',()=>document.body.classList.contains('swipe')&&document.querySelectorAll('#holes button').length===18&&document.getElementById('load').hidden&&!document.querySelector('#toast.bad'));
 await must('the hole row does not swipe, or hides the course',()=>{const h=document.getElementById('holes');return h.scrollWidth>h.clientWidth&&h.clientHeight<70&&document.getElementById('dock').getBoundingClientRect().top>innerHeight*.55});
 await press('#all-holes');await must('All holes does not show every hole',()=>{const h=document.getElementById('holes');return h.scrollWidth<=h.clientWidth+1});
 await page.evaluate(()=>{const b=document.querySelectorAll('#holes button')[1];b.focus();b.click()});await until('hole 2',()=>golfApp.at().key==='druids-glen/0/2'&&document.querySelectorAll('.yds').length);
 await must('the keyboard is lost after picking a hole',()=>document.activeElement.id==='pick');
 await must('the page title does not name the hole',()=>/^Hole 2, Druid's Glen/.test(document.title));
 await must('the hole bar cuts off its text',()=>[...document.querySelectorAll('#pick *')].every(e=>e.scrollWidth<=e.clientWidth+1||getComputedStyle(e).display==='inline'));
 await must('a marker has no name of its own',()=>![...document.querySelectorAll('.maplibregl-marker')].some(e=>e.getAttribute('aria-label')==='Map marker')&&!!document.querySelector('.maplibregl-marker[aria-label="Hole 1"]'));
 await must('the first-time hint is missing',()=>!document.getElementById('hint').hidden&&/250/.test(document.getElementById('hint-bag').textContent));
 await press('#hint-done');await page.reload(READY);await until('hole 2 after a reload',()=>golfApp.at().key==='druids-glen/0/2'&&document.querySelectorAll('.yds').length);await must('the hint came back after it was closed',()=>document.getElementById('hint').hidden);
 await page.evaluate(()=>document.querySelectorAll('.yds:not(.open)').forEach(e=>e.click()));
 await until('open shot cards to be clear of the buttons and edges',()=>{const o=[...document.querySelectorAll('#menu,#layers,#bar')].map(e=>e.getBoundingClientRect());return[...document.querySelectorAll('.yds.open')].map(e=>e.getBoundingClientRect()).every(r=>r.left>=0&&r.right<=innerWidth&&!o.some(q=>q.left<r.right-3&&q.right>r.left+3&&q.top<r.bottom-3&&q.bottom>r.top+3))});
 await until('the map to stand still',()=>{const r=document.querySelector('.spot.green').getBoundingClientRect(),at=r.x+','+r.y,n=window.still?.at===at?window.still.n+1:0;window.still={at,n};return n>5});
 await page.tap('.spot.green');await until('the green a tap zooms in on, with its slope',()=>document.body.classList.contains('on-green')&&/downhill.*\d+%/.test(document.getElementById('green-text').textContent));
 await press('#slopes');await must('the slope lines do not turn off',()=>/off/.test(document.getElementById('green-text').textContent)&&localStorage.getItem('slopes')==='off');await press('#green-on');await must('the slope lines do not turn on again',()=>document.getElementById('slopes').getAttribute('aria-pressed')==='true');
 // The switch in the green view: colors for slope or height, each with its own key. The choice stays.
 const look=()=>page.evaluate(()=>({on:[...document.querySelectorAll('#green-views [aria-pressed=true]')].map(b=>b.id).join(),keys:['text','steep','high'].filter(k=>document.getElementById('green-'+k).offsetWidth).join(),colors:golfApp.greenColors(),rise:document.getElementById('green-rise').textContent,fits:[...document.querySelectorAll('#green-bar,#green-bar button:not([hidden]),#green-steep b')].every(e=>{const r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth})}));
 for(const[k,key]of[['slope','steep'],['height','high'],['arrows','text'],['height','high']]){await press('#green-'+k);const v=await look();if(v.on!=='green-'+k||v.keys!==key||v.colors!==(k!=='arrows')||!v.fits||key==='high'&&!/^\+\d+\.\d ft$/.test(v.rise))throw Error(`Ease: the green view does not switch to ${k}: ${JSON.stringify(v)}`)}
 await press('#green-back');await until('the hole after its green',()=>document.getElementById('green-bar').hidden&&!document.body.classList.contains('on-green')&&[...document.querySelectorAll('.yds')].some(e=>e.offsetParent)&&!golfApp.greenColors());if(await page.evaluate(()=>localStorage.getItem('greenLook'))!=='height')throw Error('Ease: the green view does not keep its colors');
 await press('#clubs-2');await page.$eval('#yds-0',e=>{e.value=900;e.dispatchEvent(new Event('input'));e.dispatchEvent(new Event('change'))});await must('a club distance out of range is not explained',()=>/Enter 10 to 400/.test(document.querySelector('#bag-list .limit').textContent)&&document.getElementById('yds-0').value==='250');
 await page.evaluate(()=>localStorage.clear());await page.close();
 console.log('✓ Ease');
}
// My rounds: a scorecard kept in the browser's database, its sums, two nines in one round, Undo and the limit.
async function rounds(){
 const page=await browser.newPage();await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true});page.on('pageerror',e=>problems.push(`Rounds: ${e.message}`));
 await page.goto(base,READY);if(await page.$eval('#my-rounds',b=>!b.hidden))throw Error('Rounds: the button shows while its switch is off');
 const files=[];await page.setRequestInterception(true);page.on('request',r=>{const p=new URL(r.url()).pathname;if(/rounds\.(js|css)$/.test(p))files.push(p);r.continue(p.endsWith('/limits.js')?{headers:{...r.headers(),'x-fake-clerk':'1'}}:{})});
 const until=async(what,fn,...a)=>{try{await page.waitForFunction(fn,{timeout:SLOW,polling:100},...a)}catch{throw Error(`Rounds: timed out waiting for ${what}. Window: "${await page.$eval('#rounds',e=>e.innerText).catch(()=>'')}"`)}};
 const press=async t=>until(`the button "${t}"`,t=>{const b=[...document.querySelectorAll('#rounds button')].find(b=>b.textContent===t&&!b.disabled);b?.click();return!!b},t);
 const open=async()=>{await until('the course list',()=>document.querySelectorAll('#list li').length>9);await page.$eval('#my-rounds',b=>b.click());await until('My rounds',()=>document.querySelector('#rounds[open]'))};
 const sum=()=>page.$$eval('#rounds .sum',l=>l.map(r=>[...r.querySelectorAll('td')].map(d=>d.textContent).join('|'))),is=(what,got,want)=>{if(JSON.stringify(got)!==JSON.stringify(want))throw Error(`Rounds: ${what}: got ${JSON.stringify(got)}, not ${JSON.stringify(want)}`)};
 const on=async date=>page.$eval('.rounds-form [type=date]',(e,d)=>{e.value=d},date);
 await page.evaluate(()=>localStorage.clear()); // whoever was signed in in the checks before
 await page.reload(READY);await until('the button',()=>!document.getElementById('my-rounds').hidden);is('files loaded before the window is opened',files,[]);
 await open();await press('Add a past round');await until('the form',()=>document.querySelector('.rounds-form'));await page.select('.rounds-form select','druids-glen');await on('2999-01-01');
 await press('Fill in the scorecard');await until('a refusal of a day to come',()=>/future/.test(document.querySelector('.say').textContent));
 await on('2026-06-07');await press('Fill in the scorecard');await until('the scorecard',()=>document.activeElement.getAttribute('aria-label')==='Hole 1, score');
 // Typing alone moves down the column. Par is 72.
 await page.keyboard.type('5'.repeat(18));await page.focus('#rounds [aria-label="Hole 1, putts"]');await page.keyboard.type('2'.repeat(18));
 is('sums',await sum(),['45|+9|18|','45|+9|18|','90|+18|36|']);
 await page.focus('#rounds [aria-label="Hole 3, score"]');await page.keyboard.type('2');await until('word of a score that can\u2019t be',()=>/^Hole 3:/.test(document.querySelector('.warn').textContent));
 await page.keyboard.press('Backspace');await page.keyboard.type('10');is('a score of ten',(await sum())[0],'50|+14|18|');is('the warning after it is put right',await page.$eval('.warn',e=>e.textContent),'');
 await until('the round to be saved',()=>!golfRounds.saving);await page.reload(READY);await open();await until('the round after a reload',()=>/Druid's Glen.*Jun 7, 2026.*18 holes, 36 putts.*95.*\+23/s.test(document.querySelector('.rounds-list')?.textContent));
 await page.$eval('.rounds-list button',b=>b.click());await until('the tees',()=>document.querySelector('.rounds-form select').options.length===4);
 const yds=()=>page.$eval('#rounds tbody small',e=>e.textContent),was=await yds();await page.select('.rounds-form select','gold');if(await yds()===was)throw Error('Rounds: other tees do not change the yards');
 await press('Delete');await press('Undo');await until('the round after Undo',()=>document.querySelectorAll('.rounds-list li').length===1);
 await press('Add a past round');await until('the window about more rounds',()=>/Keep more rounds/.test(document.querySelector('#ask[open]')?.textContent));
 // Two nines of different sets of holes, in a trial run with Pro
 await page.goto(`${base}?try=pro#jackson-park-golf-course`,READY);await until('the course',()=>window.golfApp?.at().id==='jackson-park-golf-course');await open();
 await press('Add a past round');await until('its nines',()=>document.querySelectorAll('.rounds-form select')[1]?.options.length===4);
 await page.evaluate(()=>{const s=document.querySelectorAll('.rounds-form select');s[1].value='1';s[1].dispatchEvent(new Event('change'));s[2].value='3'});await press('Fill in the scorecard');await until('its scorecard',()=>document.querySelector('#rounds table')&&localStorage.getItem('rounds'));
 is('two nines',await page.evaluate(()=>Object.values(JSON.parse(localStorage.getItem('rounds')))[0].holes.map(h=>h.k+'/'+h.n).join()),[...Array(18)].map((_,i)=>(i<9?'0/':'1/')+(i%9+1)).join());
 // Old scores with only a total, on a course that isn't in the app: one after another, then changed, then hole by hole
 const row=async(name,value)=>until(`the row "${name}"`,(name,value)=>{const l=[...document.querySelectorAll('#rounds label')].find(l=>l.firstChild.textContent===name&&!l.hidden&&!l.closest('[hidden]')),e=l?.querySelector('input,select');if(!e)return false;e.value=value;for(const t of['input','change'])e.dispatchEvent(new Event(t));return true},name,value);
 await press('Done');await press('Add a past round');await press('Just the total');await row('Course','other');await row('Name','Test Links');await row('Date','2025-07-04');await row('Total','19');await press('Save');
 await until('a refusal of a total that can\u2019t be',()=>/36 to 360/.test(document.querySelector('.say').textContent));
 await row('Total','91');await row('Rating','own');await row('Slope','500');await press('Save');await until('a refusal of a slope that can\u2019t be',()=>/55 to 155/.test(document.querySelector('.say').textContent));
 await row('Rating','own');await row('Slope','130');await page.$eval('#rounds .pair input',e=>{e.value='72.4';e.dispatchEvent(new Event('input'))});
 await press('Save, add more');await until('word that it is saved',()=>/^Saved 91 at Test Links/.test(document.querySelector('.say').textContent));
 await row('Date','2025-08-01');await row('Total','88');await press('Save');
 await until('three rounds',()=>document.querySelectorAll('.rounds-list li').length===3);
 const old=await page.$$eval('.rounds-list button',l=>l.slice(1).map(e=>[e.querySelector('b').textContent,...[...e.querySelectorAll('.total *')].map(x=>x.textContent)].join()));is('the old totals',old,['Test Links,88,+16','Test Links,91,+19']);
 is('the ratings kept',await page.evaluate(()=>Object.values(JSON.parse(localStorage.getItem('rounds'))).filter(r=>!r.course).map(r=>r.rating)),Array(2).fill({who:'own',cr:72.4,slope:130}));
 await page.evaluate(()=>document.querySelectorAll('.rounds-list button')[2].click());await row('Total','90');await press('Fill in each hole');
 if(await page.$eval('#rounds tbody th button',b=>!b.disabled))throw Error('Rounds: a hole of a course that is not in the app offers the map');
 await page.keyboard.type('4');await until('the total to keep counting',()=>/until every hole/.test(document.querySelector('#rounds').textContent));await page.keyboard.type('4'.repeat(17));await until('the holes to count instead',()=>/add up to 72/.test(document.querySelector('#rounds').textContent));
 await press('Done');await until('the list',()=>/^Test Links.*72E?/.test(document.querySelectorAll('.rounds-list button')[2]?.textContent));
 await page.close();
 console.log('✓ Rounds');
}
// The shots of a round on the map, in a trial run on a phone: presses, the score they make, Undo, a menu change, leaving by the Back button, and the plan afterwards.
async function shots(){
 const page=await browser.newPage();await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true});page.on('pageerror',e=>problems.push(`Shots: ${e.message}`));
 const until=async(what,fn,...a)=>{try{await page.waitForFunction(fn,{timeout:SLOW,polling:100},...a)}catch{throw Error(`Shots: timed out waiting for ${what}. Panel: "${await page.$eval('#shotlog',e=>e.textContent).catch(()=>'')}"`)}};
 const press=async(where,t)=>until(`the button "${t}"`,(w,t)=>{const b=[...document.querySelectorAll(w+' button')].find(b=>(b.getAttribute('aria-label')||b.textContent)===t&&!b.disabled);b?.click();return!!b},where,t);
 const held=()=>page.evaluate(()=>{const h=Object.values(JSON.parse(localStorage.getItem('rounds')))[0].holes[0];return[h.shots.length,h.score,h.putts,!!h.end].join()}),is=async want=>{const got=await held();if(got!==want)throw Error(`Shots: the hole holds ${got}, not ${want}`)};
 const still=()=>until('the map to stand still',()=>document.getElementById('load').hidden&&!golfApp.map.isMoving());
 const tap=async at=>{const[x,y]=await page.evaluate(at=>{const p=golfApp.map.project(at),b=golfApp.map.getContainer().getBoundingClientRect();return[p.x+b.x,p.y+b.y]},at);await page.mouse.click(x,y);await new Promise(r=>setTimeout(r,400))}; // two quick presses would zoom
 await page.goto(`${base}?try=pro#druids-glen-hole-1`,READY);await until('the hole',()=>window.golfApp?.at().key==='druids-glen/0/1'&&document.querySelectorAll('.spot').length);
 await page.$eval('#my-rounds',b=>b.click());await press('#rounds','Add a past round');await press('#rounds','Fill in the scorecard');await press('#rounds','Hole 1, add shots on the map');
 await until('the shot panel',()=>document.querySelector('#shotlog .log-top')&&!document.querySelector('.spot'));await still();
 await until('the outlines',()=>golfApp.log.onGreen([-122.069038,47.335921])&&golfApp.log.lie([-122.069038,47.335921])==='green');
 await tap([-122.0680,47.3352]);await is('2,,,false');await tap([-122.069038,47.335921]);await is('2,,,true');
 await press('#shotlog','Putts: one more');await is('2,4,2,true');
 await page.select('[aria-label="Change shot 2"]','again');await is('3,5,2,true');await press('#shotlog','Undo');await is('2,4,2,true');
 const at=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('rounds'))&&Object.values(JSON.parse(localStorage.getItem('rounds')))[0].holes[0].shots[1].at.join()),was=await at();
 await page.focus('.logspot.on');await page.keyboard.press('ArrowLeft');if(await at()===was)throw Error('Shots: the arrow keys do not move a shot');
 await press('#shotlog','Next hole');await until('hole 2',()=>golfApp.at().key==='druids-glen/0/2'&&/Hole 2/.test(document.getElementById('shotlog').textContent));
 await press('#shotlog','Scorecard');await until('the scorecard with the counted score',()=>document.querySelector('#rounds[open] [aria-label="Hole 1, score"]')?.value==='4');
 await page.focus('#rounds [aria-label="Hole 1, putts"]');await page.keyboard.type('3');await until('the score to follow the putts',()=>document.querySelector('[aria-label="Hole 1, score"]').value==='5');
 await press('#rounds','Hole 1, 2 shots on the map');await until('its shots again',()=>document.querySelectorAll('.logspot').length===3);
 await page.evaluate(()=>{location.hash='druids-glen-hole-3'});await until('the plan of another hole once the round is left',()=>golfApp.at().key==='druids-glen/0/3'&&!document.body.classList.contains('logging')&&!document.querySelector('.logspot')&&document.querySelectorAll('.spot').length);
 await page.close();
 console.log('\u2713 Shots');
}
// The handicap: the sums against cases worked out by hand, then the window with its chart, and no estimate where its switch is off.
async function handicap(){
 const page=await browser.newPage();await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true});page.on('pageerror',e=>problems.push(`Handicap: ${e.message}`));
 const until=async(what,fn,...a)=>{try{await page.waitForFunction(fn,{timeout:SLOW,polling:100},...a)}catch{throw Error(`Handicap: timed out waiting for ${what}. Window: "${await page.$eval('#rounds',e=>e.innerText).catch(()=>'')}"`)}};
 const is=(what,got,want)=>{if(JSON.stringify(got)!==JSON.stringify(want))throw Error(`Handicap: ${what}: got ${JSON.stringify(got)}, not ${JSON.stringify(want)}`)};
 const press=async t=>until(`the button "${t}"`,t=>{const b=[...document.querySelectorAll('#rounds button')].find(b=>b.textContent===t||b.querySelector('b')?.textContent===t);b?.click();return!!b},t);
 const open=async()=>{await until('the course list',()=>document.querySelectorAll('#list li').length>9);await page.$eval('#my-rounds',b=>b.click());await until('My rounds',()=>document.querySelector('.handicap-row'))};
 await page.goto(`${base}?try=pro`,READY);await open();await press('Handicap');await until('the window',()=>document.querySelector('.official-form'));
 if(/estimate/i.test(await page.$eval('#rounds',e=>e.textContent)))throw Error('Handicap: the estimate shows while its switch is off');
 await page.setRequestInterception(true);page.on('request',r=>r.continue(new URL(r.url()).pathname.endsWith('/limits.js')?{headers:{...r.headers(),'x-fake-clerk':'1'}}:{}));
 await page.goto(`${base}?try=pro&on`,READY);await open();
 const sums=await page.evaluate(()=>{
  const total=(day,total,n=18,rating={cr:72,slope:113})=>({id:day,played:day,at:1,total,rating,holes:Array.from({length:n},(_,i)=>({n:i+1,par:null,hcp:null,score:null}))}),value=l=>golfHandicap.work(l,r=>r.total).value;
  const d=n=>`2026-01-${String(n).padStart(2,'0')}`,many=l=>l.map((s,i)=>total(d(i+1),s));
  // Par 4s with the holes' order. Three rounds of 90 make a difference of 18 each, so 16 before the fourth: 16 strokes, and a 12 on the hardest hole counts as 7.
  const holes=(day,scores)=>({id:day,played:day,at:1,total:scores.reduce((a,b)=>a+b),rating:{cr:72,slope:113},holes:scores.map((score,i)=>({n:i+1,par:4,hcp:i+1,score}))}),w=l=>golfHandicap.work(l,r=>r.total);
  return[value(many([90,95])),value(many([90,95,88])),value(many([90,95,88,87])),value(many([90,95,88,87,86])),value(many([90,95,88,87,86,85])),value(many([...Array(12).fill(100),...Array(8).fill(82)])),value(many([82,...Array(20).fill(100)])),
   value([total(d(1),45,9),total(d(2),46,9),total(d(3),90),total(d(4),92)]),value([total(d(1),90),total(d(2),90),total(d(3),90,18,null)]),
   w([...many([90,90,90]),holes(d(4),[12,...Array(17).fill(4)])]).rounds[3].adjusted,w([holes(d(1),[12,...Array(17).fill(4)])]).rounds[0].adjusted,w([...many([90,90,90]),holes(d(4),[...Array(17).fill(4),12])]).rounds[3].adjusted,
   golfHandicap.read('+1.2'),golfHandicap.read('12.4'),golfHandicap.read('60'),golfHandicap.say(-1.2)];
 });
 // The nines make 45+46=91, so 19, 18 and 20: the lowest, 18, less 2.
 is('the sums',sums,[null,14,14,14,12.5,10,28,16,null,75,77,74,-1.2,12.4,null,'+1.2']);
 await page.evaluate(()=>{const holes=()=>Array.from({length:18},(_,i)=>({k:0,n:i+1,par:4,yds:400,hcp:i+1,score:null,putts:null,pen:0,shots:[],at:0})),all={};
  [90,95,88,84,86].forEach((total,i)=>{const id='r'+i;all[id]={v:1,id,course:'druids-glen',name:'Druid\u2019s Glen',played:`2026-0${i+3}-10`,tee:{id:'gold',name:'Gold'},mode:'past',done:true,at:i,total,par:null,rating:i<4?{who:'own',cr:72,slope:113}:null,holes:holes()}});localStorage.setItem('rounds',JSON.stringify(all))});
 await page.reload(READY);await open();is('the row',await page.$eval('.handicap-row',e=>e.textContent),'HandicapEstimated, not official11.0');
 await press('Handicap');await until('the chart',()=>document.querySelectorAll('.chart .pt').length===2);
 await press('Use men\u2019s ratings');await until('the round that now counts',()=>document.querySelectorAll('.chart .pt').length===3);
 await page.type('.official-form input','99');await press('Add');await until('a refusal',()=>/from 0 to 54/.test(document.querySelector('.say').textContent));
 await page.$eval('.official-form input',e=>{e.value='13.1'});await press('Add');await until('both lines',()=>document.querySelectorAll('.chart .line').length===2&&document.querySelector('.figures .num').textContent==='13.1');
 is('how it is kept',await page.evaluate(()=>/^[0-9a-z]+:3n$/.test(localStorage.getItem('handicap'))),true);
 const v=()=>page.$$eval('.figures .num',l=>l.at(-1).textContent),was=await v();
 await page.evaluate(()=>[...document.querySelectorAll('.handicap li button')].find(b=>/Jun 10/.test(b.textContent)).click());await press('Delete');await press('Handicap');await until('another estimate without that round',w=>document.querySelectorAll('.figures .num')[1]?.textContent!==w,was);
 await page.close();
 console.log('\u2713 Handicap');
}
// A course saved on the device opens while the site can't be reached, a round can be filled in then, and a new version of the app still arrives.
// A round of nine holes with a location that the test sets. The page is loaded again in the middle of a hole.
async function live(){
 const context=await browser.createBrowserContext();await context.overridePermissions(new URL(base).origin,['geolocation']);
 const page=await context.newPage();await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true});page.on('pageerror',e=>problems.push(`Live: ${e.message}`));
 const text=()=>page.evaluate(()=>['shotlog','rounds','toast'].map(id=>document.getElementById(id)?.textContent.slice(0,300)).join(' | ')).catch(()=>'');
 const until=async(what,fn,...a)=>{try{await page.waitForFunction(fn,{timeout:SLOW,polling:50},...a)}catch{throw Error(`Live: timed out waiting for ${what}. Page: "${await text()}"`)}};
 const press=async(where,t)=>until(`the button "${t}"`,(w,t)=>{const b=[...document.querySelectorAll(w+' button')].find(b=>(b.getAttribute('aria-label')||b.textContent)===t&&!b.disabled);b?.click();return!!b},where,t);
 const stand=([longitude,latitude],accuracy=5)=>page.setGeolocation({longitude,latitude,accuracy});
 const round=()=>page.evaluate(()=>Object.values(JSON.parse(localStorage.getItem('rounds')))[0]);
 const shots=()=>page.$eval('#shots',e=>e.textContent),marked=n=>until(`${n} marked shots`,n=>golfShots.on?.holes[golfShots.index].shots.length===n,n);
 const says=(what,re)=>until(what,re=>new RegExp(re).test(document.querySelector('.log-say')?.textContent),re);
 const on=n=>until(`hole ${n}`,n=>new RegExp(`Hole ${n}\\b`).test(document.querySelector('#shotlog .log-top b')?.textContent)&&golfShots.hole().n===n&&golfApp.log.onGreen(golfShots.hole().green),n);
 await page.goto(`${base}?try=pro#druids-glen-hole-1`,READY);await until('the hole',()=>window.golfApp?.at().key==='druids-glen/0/1'&&document.querySelectorAll('.spot').length);
 // Hole 2 has a saved plan with a name on its first target, which is used below.
 await page.evaluate(()=>{const h=[-122.0661,47.3352],m=[-122.0656,47.3341];localStorage.setItem('plans',JSON.stringify({'druids-glen/0/2':{tee:[-122.068178,47.336602],drive:h,mid:[m],green:[-122.065151,47.333302],note:'Left of the pond',at:1}}))});await page.reload(READY);await until('the hole',()=>window.golfApp?.at().key==='druids-glen/0/1'&&document.querySelectorAll('.spot').length);
 await page.$eval('#my-rounds',b=>b.click());await press('#rounds','Start a round');
 await until('the choice of holes',()=>{const s=[...document.querySelectorAll('#rounds label')].find(l=>l.textContent.startsWith('Holes'))?.querySelector('select'),o=[...s?.options||[]].find(o=>/1.*9/.test(o.textContent)&&!/18/.test(o.textContent));if(!o)return false;s.value=o.value;s.dispatchEvent(new Event('change',{bubbles:true}));return true});await press('#rounds','Rules of Golf');
 await press('#rounds','Start');await on(1);
 if(!await page.evaluate(()=>document.body.classList.contains('quiet')&&getComputedStyle(document.getElementById('plays')).display==='none'))throw Error('Live: slopes and heights are not off in a round by the Rules of Golf');
 if(await page.evaluate(()=>!!document.getElementById('profile').offsetWidth||!!document.querySelector('.plays:not([hidden])')))throw Error('Live: the elevation widget or a plays-like mark shows in a round by the Rules of Golf');
 if(!await page.$('.spot.drive'))throw Error('Live: the plan is not on the map');if(/plays like|iron|Driver,|stock/.test(await shots()))throw Error(`Live: a club is suggested in a round by the Rules of Golf: ${await shots()}`);
 await stand([-122.3,47.6]);await press('#shotlog','Mark tee shot');await says('a place far from the hole to be refused','yards from hole 1');
 await stand([-122.0680,47.3352],90);await press('#shotlog','Distance');await says('a poor location to be refused','only known to within 98 yards');await until('the shots, to press the map',()=>golfShots.view==='shots'&&!document.querySelector('.spot'));await press('#shotlog','Plan');
 let count=(await round()).holes.length;if(count!==9)throw Error(`Live: the round has ${count} holes, not 9`);
 for(let i=0;i<9;i++){
  await on(i+1);const{tee,mid,green}=await page.evaluate(()=>{const h=golfShots.hole(),a=h.line[0],g=h.green;return{tee:a,mid:a.map((x,k)=>x+(g[k]-x)*.6),green:g}});
  await stand(tee);await press('#shotlog','Mark tee shot');await marked(1);
  if(i===1){ // the saved plan, then what is left of it from a place past its first target. The saved one does not change
   if(await page.evaluate(()=>document.querySelectorAll('.spot').length)!==4||!/Left of the pond/.test(await page.$eval('#memo',e=>e.hidden?'':e.textContent)))throw Error('Live: the saved plan is not on the map');
   const before=await page.evaluate(()=>localStorage.getItem('plans'));await stand([-122.0659,47.3350]);await press('#shotlog','Distance');
   await until('the plan from the ball',()=>document.querySelectorAll('.spot').length===3&&/^Start to driver point 1\d\d yds/.test(document.getElementById('shots').textContent));
   await page.focus('.spot.drive');await page.keyboard.press('ArrowUp');await press('#shotlog','Reset');if(await page.evaluate(()=>localStorage.getItem('plans'))!==before)throw Error('Live: planning from the ball changed the saved plan');
   await press('#shotlog','Note');await page.focus('#plan-note');await page.keyboard.type('Wind. ');await press('#shotlog','Note');
   await until('the note to be kept with the saved plan, and nothing else changed',before=>{const a=JSON.parse(before)['druids-glen/0/2'],b=JSON.parse(localStorage.getItem('plans'))['druids-glen/0/2'];return/Wind\./.test(b.note)&&/Left of the pond/.test(b.note)&&JSON.stringify([a.tee,a.drive,a.mid,a.green])===JSON.stringify([b.tee,b.drive,b.mid,b.green])},before)}
  await stand(mid);if(!i){await press('#shotlog','Distance');await says('the distance to the green','Green: front \\d+, middle \\d+, back \\d+ yards')}
  await press('#shotlog','Mark shot');await marked(2);
  {const s=(await round()).holes[0].shots[0];if(!s.aim||s.aim.some(x=>!Number.isFinite(x))||Math.hypot(s.aim[0]-s.at[0],s.aim[1]-s.at[1])<.0003)throw Error(`Live: the tee shot did not keep the target of the plan: ${JSON.stringify(s)}`)}
  if(i===4){await page.reload(READY);await on(5);const h=(await round()).holes;if(h[4].shots.length!==2||h[3].score!==4)throw Error('Live: the reload lost something');if(!await page.evaluate(()=>document.body.classList.contains('quiet')))throw Error('Live: slopes came back with the reload')}
  await stand(green);await press('#shotlog','Mark shot');await until('the ball on the green',()=>/putts/.test(document.querySelector('.log-say')?.textContent));
  await press('#shotlog','Putts: one more');if(i===6){await page.evaluate(()=>{location.hash='druids-glen-hole-12'});await press('#toast','Back to it');await on(7)}
  await press('#shotlog',i<8?`Go to hole ${i+2}`:'Finish round');
 }
 await until('the finished scorecard',()=>/Round finished/.test(document.querySelector('#rounds[open] .say')?.textContent));
 const r=await round();if(r.done!==true||r.holes.some(h=>h.score!==4||h.shots.length!==2||h.shots[0].lie!=='tee'||h.shots[1].src!=='gps'||!h.end))throw Error(`Live: the round was not kept as played: ${JSON.stringify(r).slice(0,600)}`);
 if(await page.evaluate(()=>localStorage.getItem('playing')||document.body.classList.contains('quiet')))throw Error('Live: the round is over but the app still acts as if it were being played');
 await context.close();
 console.log('\u2713 Live');
}
// Shots found automatically. A made-up walk over nine holes goes in fix by fix, with the mistakes a phone makes, so the test needs no real time.
async function auto(){
 const context=await browser.createBrowserContext();await context.overridePermissions(new URL(base).origin,['geolocation']);
 const page=await context.newPage();await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true});page.on('pageerror',e=>problems.push(`Auto: ${e.message}`));
 const until=async(what,fn,...a)=>{try{await page.waitForFunction(fn,{timeout:SLOW,polling:50},...a)}catch{throw Error(`Auto: timed out waiting for ${what}. Page: "${await page.evaluate(()=>['shotlog','rounds'].map(id=>document.getElementById(id)?.textContent.slice(0,300)).join(' | ')).catch(()=>'')}"`)}};
 const press=async(where,t)=>until(`the button "${t}"`,(w,t)=>{const b=[...document.querySelectorAll(w+' button')].find(b=>(b.getAttribute('aria-label')||b.textContent)===t&&!b.disabled);b?.click();return!!b},where,t);
 allOn=true;
 try{
  await page.goto(`${base}#druids-glen-hole-1`,READY);await until('the hole',()=>window.golfApp?.at().key==='druids-glen/0/1'&&document.querySelectorAll('.spot').length);
  await page.$eval('#my-rounds',b=>b.click());await press('#rounds','Start a round');
  await until('the choices',()=>{const s=[...document.querySelectorAll('#rounds label')].find(l=>l.textContent.startsWith('Holes'))?.querySelector('select'),o=[...s?.options||[]].find(o=>/1.*9/.test(o.textContent)&&!/18/.test(o.textContent));if(!o)return false;s.value=o.value;s.dispatchEvent(new Event('change',{bubbles:true}));[...document.querySelectorAll('#rounds label')].find(l=>/automatically/.test(l.textContent)).querySelector('input').click();return true});
  await press('#rounds','Start');await until('the round',()=>golfShots.on&&golfApp.log.ready()&&golfLive.track);
  await until('the plan with clubs and heights',()=>/plays like \d+ yds, Driver/.test(document.getElementById('shots').textContent)&&!document.body.classList.contains('quiet'));
  const out=await page.evaluate(async()=>{
   let seed=7;const rnd=()=>(seed=seed*16807%2147483647)/2147483647,gauss=()=>Math.sqrt(-2*Math.log(rnd()))*Math.cos(6.2832*rnd());
   const yd=[1/(111320*1.09361*Math.cos(47.33*Math.PI/180)),1/(111195*1.09361)],move=(p,x,y)=>[p[0]+x*yd[0],p[1]+y*yd[1]];
   let t=1.8e9,at=null;const fix=async(p,acc=5)=>{t++;await golfLive.feed({at:move(p,gauss()*2.5,gauss()*2.5),acc,t})};
   const walk=async(to,speed=1.5)=>{const d=golfDetect.yards(at,to),n=Math.ceil(d/speed),from=at;for(let k=1;k<=n;k++)await fix(from.map((x,i)=>x+(to[i]-x)*k/n));at=to},stay=async s=>{for(let k=0;k<s;k++)await fix(at)};
   const c=await golfApp.rounds.load('druids-glen'),want=[];
   for(const h of c.sets[0].holes.slice(0,9)){
    const a=h.line[0],g=h.green,part=u=>a.map((x,i)=>x+(g[i]-x)*u),spots=[a,...(h.par===3?[]:h.par===4?[part(.6)]:[part(.45),part(.8)])];
    if(!at)at=a;else await walk(a);
    for(const p of spots){if(p!==a){await walk(part(.3).map((x,i)=>x+(p[i]-x)*.5));await stay(8);await walk(p)}await stay(35);await fix(move(at,90,0));await fix(move(at,200,50),60)} // a short pause that is no shot, one fix that jumps, and a poor one
    await walk(g);await stay(60);want.push(spots);
   }
   await walk(move(at,60,60));
   const r=Object.values(JSON.parse(localStorage.getItem('rounds')||'{}'))[0]||golfShots.on,now=golfShots.on;
   return{want:want.map(l=>l.length),got:now.holes.map(h=>h.shots.length),far:Math.max(...now.holes.flatMap((h,i)=>h.shots.map((s,k)=>want[i][k]?golfDetect.yards(s.at,want[i][k]):0))),ends:now.holes.filter(h=>h.end).length,
    guess:now.holes.every(h=>h.shots.every((s,k)=>!!s.guess===(k>0)&&s.src==='auto')),track:golfLive.track.length,kept:!!r};
  });
  if(out.got.join()!==out.want.join()||out.ends!==9||out.far>6||!out.guess)throw Error(`Auto: the walk was read wrong: ${JSON.stringify(out)}`);
  await until('the round to be written',()=>!golfRounds.saving);await page.reload(READY);await until('the round after a reload, with its track',()=>window.golfShots?.on&&golfLive.track?.length>100);
  await press('#shotlog','Dark');await page.mouse.click(200,400);await new Promise(r=>setTimeout(r,1000));if(!await page.$('#dim'))throw Error('Auto: one press ends the dark screen');await page.mouse.click(200,400,{count:2});if(await page.$('#dim'))throw Error('Auto: the dark screen stays');
  await press('#shotlog','Previous hole');await press('#shotlog','Scorecard');await press('#rounds','Finish round');await until('the finished scorecard',()=>/Round finished/.test(document.querySelector('#rounds[open] .say')?.textContent)&&/check/.test(document.getElementById('rounds').textContent));
  if(await page.evaluate(()=>localStorage.getItem('track')))throw Error('Auto: where the player walked is still kept after the round');
  await press('#rounds','Hole 9, 2 shots on the map');await press('#shotlog','Scorecard');await press('#rounds','Hole 1, 2 shots on the map');await press('#shotlog','Keep all');await until('the confirmed shots',()=>!document.querySelector('.logspot.guess')&&golfShots.on.holes[0].shots.every(s=>s.club&&!s.guess&&!s.guessClub));
  await press('#shotlog','Next hole');await until('hole 2',()=>golfShots.hole().n===2&&document.querySelector('.log-guess'));
 }finally{allOn=false}
 await context.close();
 console.log('\u2713 Auto');
}
// Averages, against two rounds worked out by hand, then the window, and the offer instead of it on a free account.
async function stats(){
 const page=await browser.newPage();await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true});page.on('pageerror',e=>problems.push(`Averages: ${e.message}`));
 const until=async(what,fn,...a)=>{try{await page.waitForFunction(fn,{timeout:SLOW,polling:100},...a)}catch{throw Error(`Averages: timed out waiting for ${what}. Page: "${await page.evaluate(()=>document.querySelector('dialog[open]')?.innerText).catch(()=>'')}"`)}};
 const press=async t=>until(`the button "${t}"`,t=>{const b=[...document.querySelectorAll('#rounds button')].find(b=>b.textContent===t||b.querySelector('b')?.textContent===t);b?.click();return!!b},t);
 const open=async()=>{await until('the course list',()=>document.querySelectorAll('#list li').length>9);await page.$eval('#my-rounds',b=>b.click());await until('My rounds',()=>document.querySelector('.handicap-row'))};
 await page.goto(`${base}?try=pro`,READY);await open();
 const got=await page.evaluate(()=>{
  // Shots go straight north. s(yards along, club, lie, more)
  const s=(y,club,lie,more)=>({at:[-122,47+y/121610],club,lie,...more}),h=(n,par,score,putts,pen,shots=[],end)=>({k:0,n,par,yds:400,hcp:n,score,putts,pen,shots,end:end&&[-122,47+end/121610],at:0});
  // Hole 1: green in 2 of par 4, fairway hit. 2: a penalty, so no distances, fairway missed. 3: par 3, green hit, 3 putts. 4: a guess, which does not count. 5: par 5 with the green in 3. 6-9: par 4s in 5 with 2 putts.
  const a=[h(1,4,4,2,0,[s(0,'Driver','tee'),s(250,'8 iron','fairway')],400),h(2,4,6,2,1,[s(0,'Driver','tee'),s(100,'8 iron','rough'),s(300,'8 iron','fairway')],400),h(3,3,4,3,0,[s(0,'8 iron','tee')],152),
   h(4,4,4,2,0,[s(0,'Driver','tee'),s(120,'8 iron','fairway',{guess:true})],400),h(5,5,5,2,0,[s(0,'Driver','tee'),s(260,'8 iron','rough'),s(414,'8 iron','fairway')],444),...[6,7,8,9].map(n=>h(n,4,5,2,0))];
  const b=[h(1,4,5,1,0,[s(0,'Driver','tee'),s(230,'8 iron','fairway')],376),...[2,3,4,5,6,7,8,9].map(n=>h(n,4,null,null,0))]; // not finished, so its holes count but its score does not
  const r=(id,holes,more)=>({v:1,id,course:null,name:id,played:'2026-05-01',at:1,mode:'past',done:true,total:null,par:null,rating:null,holes,...more}),rounds=[r('a',a),r('b',b),r('c',Array.from({length:18},(_,i)=>h(i+1,4,null,null,0)),{total:90})];
  localStorage.setItem('rounds',JSON.stringify(Object.fromEntries(rounds.map(r=>[r.id,r]))));
  const w=golfStats.work(rounds,golfRounds.result,golfApp.yards);
  return[w.scored.map(s=>[s.holes,s.n,s.value]),w.pars.map(p=>[p.par,p.n,p.value]),[w.putts.n,w.putts.value,w.putts.three],[w.greens.hit,w.greens.n],[w.fairways.hit,w.fairways.n],w.clubs.map(c=>[c.club,c.n,c.value,c.longest])];
 });
 // Putts: 19 on 9 holes and 1 on 1, so 20 / 10 * 18. Greens: holes 1, 3, 4 and 5 of the first round. Its scores: 4+6+4+4+5+4*5 = 43, the par 4s 39 with the 5 of the second, over 8. Fairways: hole 1 twice, of holes 1, 2, 5 and 1. 8 iron: 150, 152, 154 and 146, without the 30.
 const want=[[[18,1,90],[9,1,43]],[[3,1,4],[4,8,4.875],[5,1,5]],[10,36,1],[4,10],[2,4],[['Driver',3,250,260],['8 iron',4,151,154]]];
 if(JSON.stringify(got)!==JSON.stringify(want))throw Error(`Averages: got ${JSON.stringify(got)}, not ${JSON.stringify(want)}`);
 await press('Close');await open();await press('Averages');await until('the window',()=>/Usual/.test(document.getElementById('rounds').textContent)&&document.querySelectorAll('.figures>div').length===5);
 if(await page.$eval('#rounds',e=>e.scrollWidth>e.clientWidth))throw Error('Averages: the window is too wide for a phone');
 await page.evaluate(()=>sessionStorage.clear());await page.goto(`${base}?try=free`,READY);await page.evaluate(()=>{const holes=[{k:0,n:1,par:4,yds:400,hcp:1,score:4,putts:2,pen:0,shots:[],at:0}];localStorage.setItem('rounds',JSON.stringify({a:{v:1,id:'a',course:null,name:'A',played:'2026-05-01',at:1,mode:'past',done:true,holes}}))});
 await open();await press('Averages');await until('the offer',()=>/Dogleg Pro/.test(document.querySelector('dialog[open]:not(#rounds)')?.textContent));
 await page.close();
 console.log('\u2713 Averages');
}
async function offline(){
 const context=await browser.createBrowserContext(),page=await context.newPage();await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true});page.on('pageerror',e=>problems.push(`Offline: ${e.message}`));
 const until=async(what,fn,...a)=>{try{await page.waitForFunction(fn,{timeout:SLOW,polling:100},...a)}catch{throw Error(`Offline: timed out waiting for ${what}. Page: "${await page.evaluate(()=>[document.getElementById('offline')?.textContent,document.getElementById('toast')?.textContent,document.getElementById('load')?.textContent,location.href].join(' | ')).catch(()=>'')}"`)}};
 const id=course.id,at=h=>until(`hole ${h}`,(id,h)=>window.golfApp?.at().key===`${id}/0/${h}`&&document.querySelectorAll('.spot').length&&document.getElementById('load').hidden,id,h);
 allOn=true;
 const n=course.sets[0].holes.slice(0,2).map(h=>h.n);
 await page.goto(`${base}#${id}-hole-${n[0]}`,READY);await at(n[0]);
 if(await page.evaluate(()=>navigator.serviceWorker.getRegistrations().then(l=>l.length)))throw Error('Offline: something is installed before a course is saved');
 await page.$eval('#offline',b=>{if(b.hidden)throw Error('The button to save a course is not there');b.click()});await until('the course to be saved',()=>/^Saved/.test(document.getElementById('offline').textContent));
 down=true;
 try{
  const files=[];page.on('response',r=>{if(r.fromServiceWorker())files.push(new URL(r.url()).pathname)});
  await page.goto('about:blank');await page.goto(`${base}#${id}-hole-${n[1]}`,READY);await at(n[1]);
  if(!files.some(f=>f.endsWith('/app.js'))||!files.some(f=>f.endsWith(`/img/${id}.jpg`)))throw Error(`Offline: the app did not come from the store: ${files}`);
  await page.$eval('#my-rounds',b=>b.click());await until('My rounds',()=>document.querySelector('.handicap-row'));
 }finally{down=false}
 release='\nwindow.newer=true;';
 try{await page.goto('about:blank');await page.goto(`${base}#${id}-hole-${n[0]}`,READY);await until('the new version',()=>window.newer);
  down=true;await page.goto('about:blank');await page.goto(`${base}#${id}-hole-${n[0]}`,READY);await until('the new version from the store',()=>window.newer);await at(n[0])}finally{down=false;release=''}
 // A copy that is a week old is renewed when the course opens.
 await page.evaluate(()=>{const o=JSON.parse(localStorage.getItem('offline'));for(const c of Object.values(o))c.at=1;localStorage.setItem('offline',JSON.stringify(o))});await page.reload(READY);await at(n[0]);await until('the old copy to be renewed',()=>Object.values(JSON.parse(localStorage.getItem('offline'))).every(c=>c.at>1));
 await page.$eval('#offline',b=>b.click());await until('the course to be removed',()=>/^Save to/.test(document.getElementById('offline').textContent));
 if(await page.evaluate(()=>caches.keys().then(l=>l.length)))throw Error('Offline: files stay behind after the last course is removed');
 allOn=false;await context.close();
 console.log('\u2713 Offline');
}
// The club pages against shots worked out by hand, the 20 test rounds, and the shots around the targets on the map.
async function clubs(){
 const page=await browser.newPage();await page.setViewport({width:390,height:844,isMobile:true,hasTouch:true});page.on('pageerror',e=>problems.push(`Clubs: ${e.message}`));
 const until=async(what,fn,...a)=>{try{await page.waitForFunction(fn,{timeout:SLOW,polling:100},...a)}catch{throw Error(`Clubs: timed out waiting for ${what}. Page: "${await page.evaluate(()=>document.querySelector('dialog[open]')?.innerText).catch(()=>'')}"`)}};
 const press=async t=>until(`the button "${t}"`,t=>{const b=[...document.querySelectorAll('#rounds button')].find(b=>b.textContent===t||b.querySelector('b')?.textContent===t);b?.click();return!!b},t);
 await page.goto(`${base}?try=pro#west-seattle-golf-course-hole-12`,READY);await until('the hole',()=>/plays like/.test(document.getElementById('shots').textContent));
 if(await page.$eval('#pattern',b=>b.hidden||b.getAttribute('aria-pressed')!=='false'))throw Error('Clubs: the switch for tracked shots is not there, or on at first');
 await page.$eval('#my-rounds',b=>b.click());await until('My rounds',()=>document.querySelector('.handicap-row'));
 // Shots north at a target 150 yards away. x yards right of it and y past it; then the same after the round went through the account's short form.
 const got=await page.evaluate(async()=>{
  const at=(x,y)=>[-122+x/121610/Math.cos(47*Math.PI/180),47+y/121610],hole=(x,y,pen=0)=>({k:0,n:1,par:3,yds:150,hcp:1,score:3,putts:2,pen,at:0,auto:true,shots:[{at:at(0,0),club:'8 iron',lie:'tee',own:false,src:'tap',aim:at(0,150)}],end:at(x,150+y)});
  const r={v:1,id:'x',course:null,name:'x',played:'2026-05-01',at:1,mode:'past',done:true,total:null,par:null,rating:null,holes:[hole(4,-6),hole(-8,3),hole(2,0),hole(0,-100),hole(30,0,1)]};
  const see=async r=>(await golfClubs.measure(golfClubs.shotsOf([r]))).get('8 iron').map(s=>[Math.round(s.right)+0,Math.round(s.far)+0,s.why||'']);return[await see(r),await see(golfRoundSync.unpack(golfRoundSync.pack(r)))]});
 const want=[[4,-6,''],[-8,3,''],[2,0,''],[0,-100,'part swing'],[30,0,'hole with a penalty']];if(got.some(g=>JSON.stringify(g)!==JSON.stringify(want)))throw Error(`Clubs: got ${JSON.stringify(got)}, not ${JSON.stringify(want)} twice`);
 await press('Add 20 test rounds');await until('the test rounds',()=>/^20 test rounds added/.test(document.querySelector('.say')?.textContent));
 const made=await page.evaluate(async()=>{const l=await golfRounds.kept();return{n:l.length,handicap:golfHandicap.work(l,r=>golfRounds.result(r).score).value,sound:l.every(r=>r.test&&r.holes.length===18&&r.holes.every(h=>h.score===h.shots.length+h.putts+h.pen&&h.end&&h.shots.every(s=>s.aim&&s.club))),
  off:golfStats.work(l,golfRounds.result,golfApp.yards).clubs.filter(c=>c.club!=='Sand wedge').map(c=>Math.abs(c.value-golfApp.log.bag().find(b=>b.club===c.club).yds)).reduce((a,b)=>Math.max(a,b))}});
 if(made.n!==20||made.handicap!==3||!made.sound||made.off>12)throw Error(`Clubs: the test rounds are not as they should be: ${JSON.stringify(made)}`);
 await press('Your clubs');await until('the chart',()=>document.querySelectorAll('.spread .shot').length>100&&document.querySelector('.spread .oval'));
 if(await page.$eval('#rounds',e=>e.scrollWidth>e.clientWidth))throw Error('Clubs: the window is too wide for a phone');
 await page.$eval('.clubs select',e=>{e.value='7 iron';e.dispatchEvent(new Event('change'))});await until('the 7 iron',()=>{const n=document.querySelectorAll('.spread .shot').length;return n>5&&n<100});
 await page.$eval('.clubs li button',b=>b.click());await until('the shot on the map',()=>golfShots.on&&/7 iron/.test(document.querySelector('.log-shots [aria-pressed=true]')?.textContent));await page.evaluate(()=>golfShots.shut());
 const drawn=()=>page.evaluate(()=>golfApp.pattern());
 await page.evaluate(()=>{location.hash='west-seattle-golf-course-hole-12'});await until('the hole again',()=>golfApp.at().key==='west-seattle-golf-course/0/12'&&document.querySelectorAll('.yds').length);
 if(await drawn())throw Error('Clubs: tracked shots show before they are switched on');
 await page.$eval('#pattern',b=>b.click());await until('the tracked shots on the map',()=>golfApp.pattern()>20);
 await page.$eval('#pattern',b=>b.click());if(await drawn())throw Error('Clubs: tracked shots do not switch off');
 await page.$eval('#my-rounds',b=>b.click());await press('Remove 20 test rounds');await until('no rounds',()=>/removed/.test(document.querySelector('.say')?.textContent)&&!document.querySelector('.rounds-list'));
 await page.evaluate(()=>sessionStorage.clear());await page.close();
 console.log('\u2713 Clubs');
}
try{
  const parts={desktop:()=>visit({width:1300,height:800},'Desktop'),phone:()=>visit({width:390,height:844,isMobile:true,hasTouch:true},'Phone'),account,tiers,safety,ease,tilted,rounds,shots,handicap,live,auto,stats,clubs,offline},only=process.argv.slice(2); // name some to run just those
  for(const[name,run]of Object.entries(parts))if(!only.length||only.includes(name))await run();
}catch(e){problems.push(e.message)}
await browser.close();server.close();
if(problems.length){console.error(problems.map(p=>`✗ ${p}`).join('\n'));process.exit(1)}
