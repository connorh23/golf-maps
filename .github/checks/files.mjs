// Checks the site without a browser: scripts parse, course data is sound, every file the app loads exists, and the site fits GitHub Pages.
import {execFileSync} from 'node:child_process';
import {existsSync,readFileSync,statSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {syncProblems} from './sync.mjs';

process.chdir(fileURLToPath(new URL('../..',import.meta.url)));
const problems=[];
const check=(ok,message)=>{if(!ok)problems.push(message)};
const json=path=>{try{return JSON.parse(readFileSync(path,'utf8'))}catch(e){problems.push(`${path}: ${e.message}`)}};
const point=p=>Array.isArray(p)&&p.length===2&&p[0]>-123&&p[0]<-121&&p[1]>46.9&&p[1]<48;

// Scripts parse
for(const file of['app.js','render.js','contour.js','account.js','sync.js']){
  try{execFileSync(process.execPath,['--check',file],{stdio:'pipe'})}catch(e){problems.push(`${file} does not parse:\n${e.stderr}`)}
}

// Local files used by index.html exist, and are relative because the site is served under /golf-maps/
const html=readFileSync('index.html','utf8');
for(const [,url] of html.matchAll(/<(?:script|link|img)\b[^>]*?\b(?:src|href)="([^"]+)"/g)){
  if(/^(https:|data:|#)/.test(url))continue;
  check(!url.startsWith('/')&&!url.startsWith('http:'),`index.html: use a relative path or https for ${url}`);
  check(existsSync(url.split(/[?#]/)[0]),`index.html: ${url} is missing`);
}

// Map data credits stay on the map
const app=readFileSync('app.js','utf8');
for(const credit of['openstreetmap.org/copyright','OpenStreetMap contributors','Overture Maps Foundation','OpenGolfAPI','USGS'])check(app.includes(credit),`app.js: the map credit "${credit}" is missing`);

// Clerk: account.js holds a publishable key or nothing, and no tracked file holds a secret key. This repository is public.
const key=readFileSync('account.js','utf8').match(/^const CLERK_KEY='(.*)';$/m)?.[1];
check(key!==undefined,"account.js: the CLERK_KEY line is missing");
check(!key||(/^pk_(test|live)_[\w=-]+$/.test(key)&&/^[a-z0-9.-]+\$$/.test(Buffer.from(key.split('_')[2],'base64').toString())),'account.js: CLERK_KEY is not a Clerk publishable key (pk_test_… or pk_live_…)');
try{const found=execFileSync('git',['grep','-lIE','sk_(test|live)_[A-Za-z0-9]{10}'],{encoding:'utf8'}).trim();problems.push(`Clerk secret key found in ${found}. Remove it and roll the key in the Clerk dashboard`)}catch(e){if(e.status!==1)throw e}

// Courses, holes and the files each course loads
const courses=json('courses.json')??[];
check(courses.length>0,'courses.json: no courses');
check(new Set(courses.map(c=>c.id)).size===courses.length,'courses.json: two courses share an id');
let holes=0;
for(const c of courses){
  const at=`courses.json: ${c.id}`;
  check(/^[a-z0-9-]+$/.test(c.id),`${at}: bad id`);
  check(c.name,`${at}: no name`);
  for(const k of['bbox','img','wide']){const b=c[k];check(Array.isArray(b)&&b.length===4&&point(b.slice(0,2))&&point(b.slice(2))&&b[0]<b[2]&&b[1]<b[3],`${at}: bad ${k}`)}
  for(const s of c.sets??[]){
    check(new Set(s.holes.map(h=>h.n)).size===s.holes.length,`${at}: two holes share a number in "${s.name}"`);
    for(const h of s.holes){
      holes++;
      check(h.yds>=30&&h.yds<=800,`${at} hole ${h.n}: ${h.yds} yards`);
      check(h.par===null||(h.par>=3&&h.par<=6),`${at} hole ${h.n}: par ${h.par}`);
      check(h.line?.length>=2&&h.line.every(point)&&point(h.green),`${at} hole ${h.n}: bad line or green`);
    }
  }
  for(const f of[`img/${c.id}.jpg`,`img/${c.id}-wide.jpg`,`scene/${c.id}.png`])check(existsSync(f)&&statSync(f).size>0,`${f} is missing or empty`);
  for(const f of[`geo/${c.id}.json`,`topo/${c.id}.json`,`scene/${c.id}.json`]){if(existsSync(f))json(f);else problems.push(`${f} is missing`)}
}
// Tees: every list belongs to a course, runs from longest to shortest, and has a place for each tee on every hole, near that hole
for(const [id,sets] of Object.entries(json('tees.json')??{})){
  const c=courses.find(c=>c.id===id),at=`tees.json: ${id}`;
  if(!c||sets.length!==c.sets.length){problems.push(`${at}: doesn't match courses.json`);continue}
  sets.forEach((d,i)=>{
    if(!d)return;
    check(d.tees.length>0&&new Set(d.tees.map(t=>t.id)).size===d.tees.length&&d.tees.every((t,k)=>t.id&&t.name&&t.yds>0&&(!k||t.yds<=d.tees[k-1].yds)),`${at}: bad tee list`);
    for(const t of d.tees)for(const r of[t.men,t.women])check(!r||(r[0]>50&&r[0]<90&&r[1]>=55&&r[1]<=155),`${at}: bad rating for ${t.name}`);
    for(const h of c.sets[i].holes){
      const row=d.holes[h.n]??[];
      check(row.length===d.tees.length&&row.every(([y,...p])=>y>=20&&y<=800&&point(p.slice(0,2))&&Math.hypot((p[0]-h.green[0])*.675,p[1]-h.green[1])*121740<y+60),`${at} hole ${h.n}: a tee is missing or misplaced`);
    }
  });
}
check(existsSync('img/county.jpg'),'img/county.jpg is missing');

// GitHub refuses files over 100 MB, and a Pages site can be at most 1 GB. Fail early enough to act on it.
let total=0;
for(const f of execFileSync('git',['ls-files','-z'],{encoding:'utf8'}).split('\0').filter(f=>f&&existsSync(f))){
  const {size}=statSync(f);total+=size;
  check(size<=25e6,`${f} is ${(size/1e6).toFixed(1)} MB; keep files under 25 MB`);
}
check(total<=900e6,`The site is ${Math.round(total/1e6)} MB; GitHub Pages allows 1 GB`);

problems.push(...await syncProblems());

if(problems.length){console.error(problems.map(p=>`✗ ${p}`).join('\n'));process.exit(1)}
console.log(`✓ ${courses.length} courses, ${holes} holes, ${Math.round(total/1e6)} MB`);
