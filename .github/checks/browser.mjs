// Serves the site under /golf-maps/, as GitHub Pages does, and opens it in Chrome: the course list, a hole in both views, saving a plan and a favorite, a phone-sized screen, and signing in and out with a stand-in for Clerk.
import {createServer} from 'node:http';
import {readFile,readdir} from 'node:fs/promises';
import {extname,join,normalize,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import puppeteer from 'puppeteer-core';

// The checks never contact Clerk: account.js is served without its key, or with a made-up one that points at the stand-in below.
const CLERK_HOST='clerk.example.com',KEY_LINE=/^const CLERK_KEY='.*';$/m;
const FAKE_KEY='pk_test_'+Buffer.from(CLERK_HOST+'$').toString('base64');

const root=fileURLToPath(new URL('../../',import.meta.url));
const TYPES={'.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png','.jpg':'image/jpeg'};
const server=createServer(async(req,res)=>{
  const path=decodeURIComponent(new URL(req.url,'http://x').pathname);
  if(path==='/favicon.ico')return res.writeHead(204).end();
  const file=normalize(join(root,path.replace(/^\/golf-maps\//,'')||'index.html'));
  try{
    if(!path.startsWith('/golf-maps/')||!file.startsWith(normalize(root+sep)))throw 0;
    let body=await readFile(file);if(file.endsWith('account.js'))body=body.toString().replace(KEY_LINE,`const CLERK_KEY='${req.headers['x-fake-clerk']?FAKE_KEY:''}';`);res.writeHead(200,{'content-type':TYPES[extname(file)]??'application/octet-stream'}).end(body);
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
async function visit(size,label){
  const page=await browser.newPage();
  await page.setViewport(size);
  page.on('pageerror',e=>problems.push(`${label}: ${e.message}`));
  page.on('response',r=>{if(r.status()>=400)problems.push(`${label}: ${r.status()} ${r.url()}`)});
  const files=[];page.on('request',r=>{const p=new URL(r.url()).pathname;if(p.includes('/courses/'))files.push(p)});
  page.on('requestfailed',r=>{if(r.failure()?.errorText!=='net::ERR_ABORTED')problems.push(`${label}: ${r.url()} ${r.failure()?.errorText}`)});
  const until=async(what,fn,...args)=>{
    try{await page.waitForFunction(fn,{timeout:45000},...args)}
    catch{throw Error(`${label}: timed out waiting for ${what}. Page status: "${await page.$eval('#load',e=>e.hidden?'':e.textContent).catch(()=>'')}"`)}
  };
  const loaded=()=>document.getElementById('load').hidden;
  await page.goto(base,{waitUntil:'load'});
  await until('the course list',names=>names.every(n=>document.body.textContent.includes(n)),courses.map(c=>c.name));
  if(files.length)throw Error(`${label}: the list alone loaded ${files}`);
  if(await page.$eval('#account',e=>!!e.offsetParent))throw Error(`${label}: the account row shows without a Clerk key`);
  await page.evaluate(name=>[...document.querySelectorAll('button')].find(b=>b.querySelector('b')?.textContent===name).click(),course.name);
  await until('the course to open',id=>location.hash.startsWith('#'+id),course.id);
  await page.goto(`${base}#${course.id}-hole-${hole.n}`);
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
  await page.$eval('.bend',b=>{b.focus();b.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))});
  await until('a shaped shot',()=>/\d+ yd (draw|fade)/.test(document.getElementById('shots').textContent));
  await page.$eval('.bend',b=>{for(const key of ['ArrowUp','Enter'])b.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true}))});
  await page.type('.aim-name input','Tall fir');
  await page.keyboard.press('Enter');
  await until('the name of the aim point',()=>document.querySelector('.bend-tag b')?.textContent==='Tall fir'&&!document.querySelector('.aim-name'));
  await page.$eval('#save',b=>b.click());
  await page.$eval('#fav',b=>b.click());
  await page.reload({waitUntil:'load'});
  await until('the favorite hole in the list',name=>[...document.querySelectorAll('#list b')].some(b=>b.textContent===name),`${course.name}, hole ${hole.n}`);
  await until('the yards of the favorite hole',()=>/ yds$/.test(document.querySelector('#list .group+li span').textContent));
  if(new Set(files).size>1)throw Error(`${label}: one course needs one file, not ${[...new Set(files)]}`);
  await until('the saved plan to load again',()=>document.getElementById('save').textContent.includes('Saved'));
  await until('the saved aim point',()=>document.getElementById('shots').textContent.includes('aim at Tall fir'));
  await until('the saved shot shape',()=>/\d+ yd (draw|fade)/.test(document.getElementById('shots').textContent));
  await until('the hole to finish loading',loaded);
  await page.evaluate(()=>localStorage.clear());
  await until('the rendered view',()=>document.getElementById('art').getAttribute('aria-pressed')==='true'&&document.getElementById('load').hidden);
  await page.$eval('#next',b=>b.click());
  await until('the next hole in the rendered view',h=>location.hash===h&&document.getElementById('load').hidden,`#${course.id}-hole-${course.sets.find(s=>s.holes.length>=9).holes[1].n}`);
  await page.$eval('#photo',b=>b.click());
  await until('the satellite view alone',()=>document.getElementById('art').getAttribute('aria-pressed')==='false'&&document.getElementById('load').hidden);
  // A drive from these tees has tall trees right in front of it.
  await page.goto(`${base}#jackson-park-golf-course-hole-5`);
  await until('the warning about trees in the way of a shot',()=>/ ft trees? in the way$/.test(document.querySelector('.tree-tag.hit')?.textContent)&&/in the way/.test(document.getElementById('shots').textContent));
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
    else r.continue(pathname.endsWith('/account.js')?{headers:{...r.headers(),'x-fake-clerk':'1'}}:{});
  });
  const shown=id=>page.waitForFunction(id=>document.getElementById(id)?.offsetParent,{timeout:20000},id).catch(()=>{throw Error(`Account: #${id} did not show`)});
  await page.goto(base,{waitUntil:'load'});
  await shown('sign-in');
  if(await page.evaluate(()=>Clerk.options.afterSignOutUrl)!=='/golf-maps/')throw Error('Account: signing out leaves the site');
  await page.$eval('#sign-in',b=>b.click());
  await shown('user');
  await page.waitForFunction(id=>document.querySelector(`#list .star[data-k="${id}"]`)?.getAttribute('aria-pressed')==='true',{timeout:20000},course.id).catch(()=>{throw Error('Account: a favorite in the account did not show')});
  await page.$eval('#list .star[aria-pressed=false]',b=>b.click());
  await page.waitForFunction(()=>Object.keys(Clerk.sent?.fav??{}).length===1,{timeout:20000}).catch(()=>{throw Error('Account: a new favorite was not saved to the account')});
  await page.evaluate(()=>Clerk.tell({user:null}));
  await shown('sign-in');
  await page.close();
  console.log('✓ Account');
}
try{
  await visit({width:1300,height:800},'Desktop');
  await visit({width:390,height:844,isMobile:true,hasTouch:true},'Phone');
  await account();
}catch(e){problems.push(e.message)}
await browser.close();server.close();
if(problems.length){console.error(problems.map(p=>`✗ ${p}`).join('\n'));process.exit(1)}
