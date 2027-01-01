// Saves a course on this device, so that it opens without a signal. sw.js then hands the files out. Loads when a course is first saved, or when one was saved before.
{
// Everything is asked for with cache: reload, which sw.js lets through to the site.
const APP='dogleg-app',COURSES='dogleg-courses',WEEK=7*864e5,full=p=>new URL(p,document.baseURI).href;
const read=()=>{try{return JSON.parse(localStorage.getItem('offline'))||{}}catch{return{}}},write=o=>localStorage.setItem('offline',JSON.stringify(o)); // {course: {at, name: of its terrain files}}
const can='serviceWorker'in navigator&&'caches'in window&&isSecureContext;
// Files that load later than the page itself.
const LATER=['rounds.css','roundsync.js','rounds.js','shots.js','handicap.js','live.js','stats.js','clubs.js','testrounds.js','detect.js','offline.js','manifest.webmanifest','brand/logo.svg','brand/icon.svg','states/wa.json','img/region.jpg'];
const courseFiles=(c,name)=>[`courses/${c}.json`,`geo/${c}.json`,`img/${c}-wide.jpg`,`img/${c}.jpg`,`topo/${name}.json`,`scene/${c}.json`,`scene/${name}.png`];

async function fill(cache,list,get,done=()=>{}){ // a few at a time. Everything or nothing: the store changes once all of it is here
 const got=[],todo=[...list];await Promise.all([1,2,3].map(async()=>{for(let p;p=todo.shift();){const r=await get(p);if(!r.ok)throw Error(`${p} (${r.status})`);const body=await r.blob();got.push([p,new Response(body,{headers:{'content-type':r.headers.get('content-type')||body.type}})]);done(got.length)}}));
 for(const[p,r]of got)await cache.put(full(p),r);
}
async function saveApp(){
 await navigator.serviceWorker.register('sw.js');
 const own=[...document.querySelectorAll('script[src],link[rel=stylesheet]')].map(e=>e.src||e.href).filter(u=>u.startsWith(full('./'))||/^https:\/\/fonts\./.test(u)),font=own.find(u=>/fonts\.googleapis/.test(u));
 const cache=await caches.open(APP),fresh=p=>fetch(p,{cache:'reload',mode:'cors'});
 await fill(cache,[...new Set(['./',...own.filter(u=>u!==font),...LATER.map(full)])],fresh);
 if(font)try{const css=await(await fresh(font)).text();await fill(cache,[font,...new Set([...css.matchAll(/\/\* latin \*\/[^}]*?url\((https:[^)]+)\)/g)].map(m=>m[1]))],fresh)}catch(e){console.warn('The font was not saved.',e)} // the app works in another font
}
let busy=null;
// step(done, all) is told how far it is.
async function save(c,step=()=>{}){
 if(!can)throw Error('This browser cannot save courses.');if(busy)return busy;
 return busy=(async()=>{
  const name=golfApp.sceneName(c),list=courseFiles(c,name);step(0,list.length+1);await saveApp();step(1,list.length+1);
  await fill(await caches.open(COURSES),list,p=>tiers.file(p,{cache:'reload'}),n=>step(n+1,list.length+1));
  navigator.storage?.persist?.().catch(()=>{});write({...read(),[c]:{at:Date.now(),name}});
 })().finally(()=>{busy=null});
}
async function remove(c){
 const all=read(),name=all[c]?.name;delete all[c];write(all);const cache=await caches.open(COURSES);for(const p of courseFiles(c,name))await cache.delete(full(p));
 if(!Object.keys(all).length)await clear();
}
async function clear(){localStorage.removeItem('offline');await Promise.all([caches.delete(APP),caches.delete(COURSES)]);for(const r of await navigator.serviceWorker?.getRegistrations?.()||[])if(r.scope===full('./'))await r.unregister()}
// A saved course is fetched again when it is a week old, or when its terrain files are not the ones this player gets any more. The old copy stays until the new one is complete.
const refresh=c=>{const s=read()[c];if(s&&can&&navigator.onLine&&(s.name!==golfApp.sceneName(c)||Date.now()-s.at>WEEK))save(c).catch(e=>console.warn('The saved course was not renewed.',e))};
window.golfOffline={can,save,refresh,remove,clear,saved:c=>!!read()[c]};
}
