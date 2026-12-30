// Makes the files that follow from others. Run `node tools/build.mjs` after changing anything in courses/, topo/ or scene/, and commit what it writes.
// states/<state>.json: the short list the page opens with, one record per course, made from courses/<id>.json.
// topo/<id>-sample.json and scene/<id>-sample.png: the terrain around each course's free sample holes. See samples.mjs.
import {existsSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {readPng,writePng} from './png.mjs';
import {sampleHeights,sampleLines} from './samples.mjs';

const at=path=>fileURLToPath(new URL('../'+path,import.meta.url));
const byName=c=>c.name.replace(/^The /,'');
export const readCourses=()=>readdirSync(at('courses')).filter(f=>f.endsWith('.json')).map(f=>JSON.parse(readFileSync(at('courses/'+f),'utf8')));
export function lists(courses){ // path -> text
  const by={};for(const c of courses)(by[c.state]??=[]).push(c);
  return Object.fromEntries(Object.entries(by).map(([state,cs])=>[`states/${state.toLowerCase()}.json`,
    '[\n'+cs.sort((a,b)=>byName(a).localeCompare(byName(b),'en')).map(({id,name,city,bbox,sets})=>JSON.stringify({id,name,city,bbox,holes:sets.reduce((n,s)=>n+s.holes.length,0)})).join(',\n')+'\n]\n']));
}
export function samples(course){ // the text of the lines and the pixels of the heights
  const read=(path,how)=>readFileSync(at(path),how),scene=JSON.parse(read(`scene/${course.id}.json`,'utf8'));
  return{lines:sampleLines(course,scene,JSON.parse(read(`topo/${course.id}.json`,'utf8'))),heights:sampleHeights(course,scene,readPng(read(`scene/${course.id}.png`)))};
}
const SCENE=['w','n','kx','ky','W','H','base','est','water','ways','bld','trees'];
// What is wrong with a course's terrain files. Contours and heights hold government elevation data only: numbers, and nothing drawn from OpenStreetMap.
export function terrainProblems(c){
  const bad=[],json=path=>JSON.parse(readFileSync(at(path),'utf8')),need=(ok,what)=>{if(!ok)bad.push(what)};
  const scene=json(`scene/${c.id}.json`),full=readPng(readFileSync(at(`scene/${c.id}.png`))),lines=json(`topo/${c.id}.json`);
  need(Object.keys(scene).every(k=>SCENE.includes(k)),`scene/${c.id}.json: unknown contents. This file is open to everyone, so heights can't go in it`);
  need(full.w===scene.W&&full.h===scene.H,`scene/${c.id}.png: its size doesn't match scene/${c.id}.json`);
  let blue=0;for(let i=2;i<full.rgb.length;i+=3)blue|=full.rgb[i];need(!blue,`scene/${c.id}.png: something other than heights is in the blue channel`);
  need(lines.every(l=>Array.isArray(l)&&l.length>4&&l.length%2&&l.every(Number.isInteger)),`topo/${c.id}.json: something other than contour lines`);
  if(!c.sample)return[...bad,...(c.sets.length?[`courses/${c.id}.json: no sample holes`]:[])];
  need(c.sample.length===3&&c.sample.every(n=>c.sets[0]?.holes.some(h=>h.n===n)),`courses/${c.id}.json: sample needs 3 holes of the first set`);
  const topo=`topo/${c.id}-sample.json`,png=`scene/${c.id}-sample.png`;
  if(!existsSync(at(topo))||!existsSync(at(png)))return[...bad,`${topo} or ${png} is missing. Run node tools/build.mjs`];
  need(readFileSync(at(topo),'utf8')===sampleLines(c,scene,lines)&&readPng(readFileSync(at(png))).rgb.equals(sampleHeights(c,scene,full).rgb),`The sample files of ${c.id} are out of date. Run node tools/build.mjs and commit what it writes`);
  return bad;
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  mkdirSync(at('states'),{recursive:true});
  for(const[path,text]of Object.entries(lists(readCourses())))if(!existsSync(at(path))||readFileSync(at(path),'utf8')!==text){writeFileSync(at(path),text);console.log('wrote '+path)}
  for(const c of readCourses().filter(c=>c.sample&&(!process.argv[2]||process.argv.includes(c.id)))){ // all of them, or the ones named on the command line
    const{lines,heights}=samples(c),topo=at(`topo/${c.id}-sample.json`),png=at(`scene/${c.id}-sample.png`);
    if(!existsSync(topo)||readFileSync(topo,'utf8')!==lines){writeFileSync(topo,lines);console.log(`wrote topo/${c.id}-sample.json`)}
    if(!existsSync(png)||!readPng(readFileSync(png)).rgb.equals(heights.rgb)){writeFileSync(png,writePng(heights));console.log(`wrote scene/${c.id}-sample.png`)}
  }
}
