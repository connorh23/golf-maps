// Makes the files that follow from others. Run `node tools/build.mjs` after changing anything in courses/, and commit what it writes.
// states/<state>.json: the short list the page opens with, one record per course, made from courses/<id>.json.
import {existsSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const at=path=>fileURLToPath(new URL('../'+path,import.meta.url));
const byName=c=>c.name.replace(/^The /,'');
export const readCourses=()=>readdirSync(at('courses')).filter(f=>f.endsWith('.json')).map(f=>JSON.parse(readFileSync(at('courses/'+f),'utf8')));
export function lists(courses){ // path -> text
  const by={};for(const c of courses)(by[c.state]??=[]).push(c);
  return Object.fromEntries(Object.entries(by).map(([state,cs])=>[`states/${state.toLowerCase()}.json`,
    '[\n'+cs.sort((a,b)=>byName(a).localeCompare(byName(b),'en')).map(({id,name,city,bbox,sets})=>JSON.stringify({id,name,city,bbox,holes:sets.reduce((n,s)=>n+s.holes.length,0)})).join(',\n')+'\n]\n']));
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  mkdirSync(at('states'),{recursive:true});
  for(const[path,text]of Object.entries(lists(readCourses())))if(!existsSync(at(path))||readFileSync(at(path),'utf8')!==text){writeFileSync(at(path),text);console.log('wrote '+path)}
}
