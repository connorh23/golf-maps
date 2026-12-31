// Opens the app without a signal. The browser runs this next to the page, and only for people who saved a course: offline.js starts it.
// Two stores: dogleg-app holds the app itself, dogleg-courses the files of saved courses. offline.js fills both.
// Each time the app is opened it comes from the site when that answers within a few seconds, so a new version arrives by itself, and all of its files then come from the same place. Otherwise all of them come from the store.
const APP='dogleg-app',COURSES='dogleg-courses',PATIENCE=4000,FONTS=/^https:\/\/fonts\.(googleapis|gstatic)\.com\//,ANY={ignoreVary:true};
const stored=new Set(); // the open pages that came from the store
const home=new URL('./',location).href;
const late=(p,ms)=>new Promise((done,fail)=>{const t=setTimeout(()=>fail(Error('slow')),ms);p.then(r=>{clearTimeout(t);done(r)},e=>{clearTimeout(t);fail(e)})});

async function openPage(e){
 const app=await caches.open(APP),old=await app.match(home,ANY),net=fetch(e.request);
 try{const r=await(old?late(net,PATIENCE):net);if(r.ok||!old){if(r.ok&&old)e.waitUntil(app.put(home,r.clone()));stored.delete(e.resultingClientId);return r}}catch(x){net.catch(()=>{});if(!old)throw x}
 stored.add(e.resultingClientId);return old;
}
async function file(e){
 const url=e.request.url.split(/[?#]/)[0],key=FONTS.test(e.request.url)?e.request.url:url;
 // The photos and terrain of a saved course are large and hardly ever change. offline.js fetches them again now and then.
 const saved=await(await caches.open(COURSES)).match(key,ANY);if(saved)return saved;
 const app=await caches.open(APP),old=await app.match(key,ANY);if(!old)return fetch(e.request);
 if(stored.has(e.clientId))return old;
 try{const r=await late(fetch(e.request),2*PATIENCE);if(r.ok&&r.type!=='opaque')e.waitUntil(app.put(key,r.clone()));return r.ok||r.type==='opaque'?r:old}catch{stored.add(e.clientId);return old}
}
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{
 const r=e.request,mine=r.url.startsWith(home);if(r.method!=='GET'||!mine&&!FONTS.test(r.url)||mine&&r.url.slice(home.length).startsWith('api/')||r.headers.has('range')||r.cache==='reload')return; // offline.js wants the site's own copy
 if(r.mode==='navigate'&&!/^(index\.html)?([?#]|$)/.test(r.url.slice(home.length)))return; // some other page
 e.respondWith(r.mode==='navigate'?openPage(e):file(e));
});
