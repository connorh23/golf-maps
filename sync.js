// Keeps clubs, saved plans, settings and favorites the same in this browser and in the person's account.
// The browser's own copy (localStorage) is always written first by app.js, so the map works offline and signed out. This file compares three copies of every item:
// the browser's, the account's, and the one both had after the last sync. Whichever side changed since then wins, so an item removed on one device is not brought back by another.
//
// Every item is one short string under a key: bag, set.<setting>, fav.<course or hole>, plan.<course/set/hole>.
// Where they are kept is up to `store`, which has read() and patch(changes), so moving from Clerk to a database means writing a new store and copying the same items over.
{
const LIMIT=8192-64; // Clerk keeps at most 8192 bytes for each person
const SETTINGS=['playsLike','rings','pattern','cards','contours','slopes','rendering','relief','height3d','elevation','hand','tees','rated','handicap']; // localStorage names. "side" is left out because it depends on the size of the screen.
const KEY=/^(bag|set\.\w+|fav\.[a-z0-9-]+(\/\d+\/\w+)?|plan\.[a-z0-9-]+\/\d+\/\w+)$/;
const get=k=>{try{return localStorage.getItem(k)}catch{return null}},json=k=>{try{const v=JSON.parse(get(k));return v&&typeof v==='object'?v:null}catch{return null}};
const b36=n=>Math.round(n).toString(36),int=s=>parseInt(s,36);
const short=v=>typeof v==='number'?Math.round(v*1e6)/1e6:Array.isArray(v)?v.map(short):v&&typeof v==='object'?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,short(x)])):v;

// A plan: tee, then driver point and green as steps from the tee, in millionths of a degree (10 cm), then the time it was saved, then the note. Anything else the plan holds follows the note as JSON.
function packPlan({tee,drive,green,note='',at=0,...more}){
 const m=p=>p.map(x=>Math.round(x*1e6)),t=m(tee),step=p=>p?m(p).map((x,i)=>b36(x-t[i])).join():'';
 const extra=Object.keys(more).length?'\n'+JSON.stringify(short(more)):'';
 return[t.map(b36).join(),step(drive),step(green),b36(Math.floor(at/1000)),note.replace(/\n/g,'\r')+extra].join(';');
}
function unpackPlan(s){
 const m=/^([^;]*);([^;]*);([^;]*);([^;]*);([^\n]*)(?:\n(.*))?$/.exec(s);if(!m)return null;
 const t=m[1].split(',').map(int),p=q=>q?q.split(',').map((x,i)=>(t[i]+int(x))/1e6):null;
 const plan={...(m[6]?JSON.parse(m[6]):{}),tee:t.map(x=>x/1e6),drive:p(m[2]),green:p(m[3]),note:m[5].replace(/\r/g,'\n'),at:int(m[4])*1000};
 return[plan.tee,plan.drive||[0,0],plan.green].every(q=>q?.length===2&&q.every(Number.isFinite))?plan:null;
}
const packBag=b=>b.map(c=>c.club+':'+c.yds).join(),unpackBag=s=>s.split(',').map(c=>{const[club,yds]=c.split(':');return{club,yds:+yds}});

function readLocal(){
 const items={},bag=json('bag');
 if(Array.isArray(bag))try{items.bag=packBag(bag)}catch{}
 for(const k of SETTINGS){const v=get(k);if(v!==null)items['set.'+k]=v}
 for(const[k,f]of Object.entries(json('favorites')||{}))if(f?.on)items['fav.'+k]='1';
 for(const[k,p]of Object.entries(json('plans')||{}))try{items['plan.'+k]=packPlan(p)}catch{}
 return items;
}
// Writes changes ({key: string, or null to remove}) to localStorage in the form app.js uses.
function writeLocal(changes){
 const favs=json('favorites')||{},plans=json('plans')||{},set=(k,v)=>v===null?localStorage.removeItem(k):localStorage.setItem(k,v);let f=false,p=false;
 for(const[key,v]of Object.entries(changes)){
  const i=key.indexOf('.'),kind=i<0?key:key.slice(0,i),k=key.slice(i+1);
  if(kind==='bag')set('bag',v===null?null:JSON.stringify(unpackBag(v)));
  else if(kind==='set'){if(SETTINGS.includes(k))set(k,v)}
  else if(kind==='fav'){f=true;if(v===null)delete favs[k];else favs[k]={on:true,at:Date.now()}}
  else{const plan=v===null?null:unpackPlan(v);if(plan){plans[k]=plan;p=true}else if(v===null){delete plans[k];p=true}}
 }
 if(f)set('favorites',JSON.stringify(favs));if(p)set('plans',JSON.stringify(plans));
}

// The account holds items as {bag, set:{…}, fav:{…}, plan:{<course>:{"<set/hole>":…}}}. Naming each course once saves room.
const path=k=>{const i=k.indexOf('.');if(i<0)return[k];const kind=k.slice(0,i),rest=k.slice(i+1),j=rest.indexOf('/');return kind==='plan'?[kind,rest.slice(0,j),rest.slice(j+1)]:[kind,rest]};
const nest=items=>{const o={};for(const[k,v]of Object.entries(items)){const p=path(k),end=p.pop();let at=o;for(const q of p)at=at[q]??={};at[end]=v}return o};
const flat=(o,at='',items={})=>{for(const[k,v]of Object.entries(o||{})){const key=at+k;if(typeof v==='string'){if(KEY.test(key))items[key]=v}else if(v&&typeof v==='object')flat(v,at?key+'/':key+'.',items)}return items};
const bytes=items=>{const t=JSON.stringify(nest(items));return new TextEncoder().encode(t).length+2*(t.match(/":/g)||[]).length+8}; // Clerk counts a space after each colon and comma
const planTime=s=>int(s?.split(';')[3])||0;

// What each side needs. L: browser, R: account, B: both after the last sync.
function merge(L,R,B){
 const down={},up={};
 for(const k of new Set([...Object.keys(L),...Object.keys(R),...Object.keys(B)])){
  const l=L[k],r=R[k],b=B[k];if(l===r)continue;
  const mine=l!==b&&(r===b||(k.startsWith('plan.')&&(r===undefined||(l!==undefined&&planTime(l)>planTime(r))))); // both changed: the newer plan wins, and for the rest the account does
  if(mine)up[k]=l??null;else if(r===undefined&&l!==b)up[k]=l;else down[k]=r??null;
 }
 return{down,up};
}
// The changes that fit in the account. Removals go first, then small things, then plans, newest first.
function fit(R,up,limit){
 const next={...R},send={},left=[];
 const rank=k=>up[k]===null?0:k.startsWith('plan.')?2:1;
 for(const k of Object.keys(up).sort((a,b)=>rank(a)-rank(b)||planTime(up[b])-planTime(up[a]))){
  const was=next[k];if(up[k]===null)delete next[k];else next[k]=up[k];
  if(up[k]!==null&&bytes(next)>limit){if(was===undefined)delete next[k];else next[k]=was;left.push(k)}else send[k]=up[k];
 }
 return{send,left};
}

let user=null,store=null,busy=false,again=false,timer=0,limit=LIMIT,left='',last=0;
const readBase=()=>{const b=json('synced');return b?.user===user?b.items||{}:{}};
const saveBase=items=>localStorage.setItem('synced',JSON.stringify({user,items}));
const say=(text,kind)=>dispatchEvent(new CustomEvent('account-note',{detail:{text,kind}}));
const changed=(L=readLocal())=>{const B=readBase();return[...new Set([...Object.keys(L),...Object.keys(B)])].filter(k=>L[k]!==B[k]).map(k=>k+'='+L[k]).sort().join('\n')};

async function sync(){
 if(!user)return;if(busy){again=true;return}
 busy=true;clearTimeout(timer);const me=user;
 try{
  const R=flat(await store.read());if(user!==me)return;
  const before=json('synced');
  if(before&&before.user!==me){ // someone else used this browser: what is safe in their account leaves with them
   const L=readLocal(),gone={};for(const[k,v]of Object.entries(before.items||{}))if(L[k]===v)gone[k]=null;
   writeLocal(gone);saveBase({});if(Object.keys(gone).length)dispatchEvent(new CustomEvent('account-data',{detail:Object.keys(gone)}));
  }
  const L=readLocal(),B=readBase(),{down,up}=merge(L,R,B),base={};
  writeLocal(down);const now=readLocal();for(const k in R)if(now[k]===R[k])base[k]=R[k]; // an item this version can't read is not counted as shared, so it is never deleted from the account
  for(const k in up)if(B[k]!==undefined)base[k]=B[k];
  saveBase(base);if(Object.keys(down).length)dispatchEvent(new CustomEvent('account-data',{detail:Object.keys(down)}));
  let f,refused=[];
  for(let tries=0;;tries++){
   f=fit(R,up,limit);if(!Object.keys(f.send).length)break;
   try{refused=(await store.patch(nest(f.send)))?.refused||[];break}catch(e){if(tries<6&&e?.errors?.[0]?.code==='form_param_exceeds_allowed_size')limit-=400;else throw e}
  }
  if(user!==me)return;
  for(const k of refused)delete f.send[k]; // over a limit: these stay in this browser only
  for(const[k,v]of Object.entries(f.send))if(v===null)delete base[k];else base[k]=v;
  saveBase(base);last=Date.now();
  const n=f.left.length;left=changed(now); // not what was saved here since `now` was read: that is still to be sent
  say(n?`Your account is full. ${n===1?'1 change is':n+' changes are'} saved only in this browser. Delete plans you no longer need to make room.`:refused.length?`${refused.length===1?'1 plan is':refused.length+' plans are'} saved only in this browser.`:'',n?'full':'refused');
  if(refused.length)dispatchEvent(new CustomEvent('account-refused',{detail:refused.map(k=>k.slice(5))}));
 }catch(e){console.warn('Saving to the account failed.',e);if(user===me){say('Your account can\u2019t be reached. Changes are saved in this browser and will be sent later.','offline');timer=setTimeout(sync,60000)}}
 finally{busy=false;if(user===me)dispatchEvent(new CustomEvent('account-synced'));if(again){again=false;soon()}}
}
const soon=(ms=1200)=>{clearTimeout(timer);timer=setTimeout(()=>{const c=user&&changed();if(c&&c!==left)sync()},ms)};
for(const e of['click','change','keyup','pointerup'])addEventListener(e,()=>{if(user)soon()},true); // app.js has just saved whatever this changed
document.addEventListener('visibilitychange',()=>{if(!user)return;if(document.hidden)soon(0);else if(Date.now()-last>30000)sync()});
// For the Account page.
const count=()=>{const k=Object.keys(readLocal()),n=t=>k.filter(x=>x.startsWith(t)).length,plans=n('plan.'),favorites=n('fav.'),clubs=k.includes('bag'),names=[plans&&`${plans} plan${plans===1?'':'s'}`,favorites&&`${favorites} favorite${favorites===1?'':'s'}`,clubs&&'your clubs'].filter(Boolean);
 return{plans,favorites,clubs,total:plans+favorites+clubs,text:names.length>1?names.slice(0,-1).join(', ')+' and '+names.at(-1):names[0]||''}};
// Changes the account did not have after the last sync, whoever was signed in.
const unsent=()=>{const L=readLocal(),B=json('synced')?.items||{};return[...new Set([...Object.keys(L),...Object.keys(B)])].filter(k=>!k.startsWith('set.')&&L[k]!==B[k]).length};
const everything=()=>({plans:json('plans')||{},unsavedPlans:json('drafts')||{},clubs:json('bag')||[],favorites:Object.entries(json('favorites')||{}).filter(([,f])=>f?.on).map(([k])=>k),settings:Object.fromEntries(SETTINGS.map(k=>[k,get(k)]).filter(([,v])=>v!==null))});
// Empties this browser. "synced" has to go too: with it, the next sign-in would take the empty browser for deleted plans and delete them from the account.
const clear=()=>{user=null;clearTimeout(timer);for(const k of['bag','driver','plans','drafts','hinted','favorites','synced',...SETTINGS])localStorage.removeItem(k)};
const now=async()=>{clearTimeout(timer);if(busy)await new Promise(r=>addEventListener('account-synced',r,{once:true}));await sync()};
window.accountSync={count,unsent,everything,clear,now,start(id,s){if(user===id)return;user=id;store=s;limit=s.limit||LIMIT;left='';sync()},stop(){user=null;clearTimeout(timer);say('')}};
}
