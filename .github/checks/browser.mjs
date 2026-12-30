// Serves the site under /golf-maps/, as GitHub Pages does, and opens it in Chrome: the course list, a hole in both views, saving a plan, and a phone-sized screen.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname,join,normalize,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import puppeteer from 'puppeteer-core';

const root=fileURLToPath(new URL('../../',import.meta.url));
const TYPES={'.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png','.jpg':'image/jpeg'};
const server=createServer(async(req,res)=>{
  const path=decodeURIComponent(new URL(req.url,'http://x').pathname);
  if(path==='/favicon.ico')return res.writeHead(204).end();
  const file=normalize(join(root,path.replace(/^\/golf-maps\//,'')||'index.html'));
  try{
    if(!path.startsWith('/golf-maps/')||!file.startsWith(normalize(root+sep)))throw 0;
    const body=await readFile(file);res.writeHead(200,{'content-type':TYPES[extname(file)]??'application/octet-stream'}).end(body);
  }catch{res.writeHead(404).end()}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base=`http://127.0.0.1:${server.address().port}/golf-maps/`;
const courses=JSON.parse(await readFile(join(root,'courses.json'),'utf8'));
const course=courses.find(c=>c.sets.some(s=>s.holes.length>=9)),hole=course.sets.find(s=>s.holes.length>=9).holes[0];

const proxy=process.env.HTTPS_PROXY;
const browser=await puppeteer.launch({executablePath:process.env.CHROME_PATH??'/usr/bin/google-chrome',args:['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader',...(proxy?[`--proxy-server=${proxy}`]:[])]});
const problems=[];
async function visit(size,label){
  const page=await browser.newPage();
  await page.setViewport(size);
  page.on('pageerror',e=>problems.push(`${label}: ${e.message}`));
  page.on('response',r=>{if(r.status()>=400)problems.push(`${label}: ${r.status()} ${r.url()}`)});
  page.on('requestfailed',r=>{if(r.failure()?.errorText!=='net::ERR_ABORTED')problems.push(`${label}: ${r.url()} ${r.failure()?.errorText}`)});
  const until=async(what,fn,...args)=>{
    try{await page.waitForFunction(fn,{timeout:45000},...args)}
    catch{throw Error(`${label}: timed out waiting for ${what}. Page status: "${await page.$eval('#load',e=>e.hidden?'':e.textContent).catch(()=>'')}"`)}
  };
  const loaded=()=>document.getElementById('load').hidden;
  await page.goto(base,{waitUntil:'load'});
  await until('the course list',names=>names.every(n=>document.body.textContent.includes(n)),courses.map(c=>c.name));
  await page.evaluate(name=>[...document.querySelectorAll('button')].find(b=>b.querySelector('b')?.textContent===name).click(),course.name);
  await until('the course to open',id=>location.hash.startsWith('#'+id),course.id);
  await page.goto(`${base}#${course.id}-hole-${hole.n}`);
  await until(`hole ${hole.n} with its shot markers`,n=>document.body.innerText.includes('Hole '+n)&&document.querySelectorAll('.maplibregl-marker').length>=2,hole.n);
  await until('the hole to finish loading',loaded);
  await page.$eval('#save',b=>b.click());
  await page.reload({waitUntil:'load'});
  await until('the saved plan to load again',()=>document.getElementById('save').textContent.includes('Saved'));
  await until('the hole to finish loading',loaded);
  await page.evaluate(()=>localStorage.clear());
  await until('the rendered view',()=>document.getElementById('art').getAttribute('aria-pressed')==='true'&&document.getElementById('load').hidden);
  await page.$eval('#photo',b=>b.click());
  await until('the satellite view alone',()=>document.getElementById('art').getAttribute('aria-pressed')==='false'&&document.getElementById('load').hidden);
  await page.close();
  console.log(`✓ ${label}`);
}
try{
  await visit({width:1300,height:800},'Desktop');
  await visit({width:390,height:844,isMobile:true,hasTouch:true},'Phone');
}catch(e){problems.push(e.message)}
await browser.close();server.close();
if(problems.length){console.error(problems.map(p=>`✗ ${p}`).join('\n'));process.exit(1)}
