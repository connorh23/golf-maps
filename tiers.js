// Guests, free accounts and Pro: what each can do, the windows that say so, and the Your data page. limits.js holds the numbers and the switches.
// app.js asks tiers.terrain, tiers.clubs and tiers.check() before it shows or saves something. account.js says who is signed in with tiers.set().
// These checks only steer the app. Anyone can get around them in their own browser, so what matters for money is checked again on the server.
{
const L=golfLimits,mode=new URLSearchParams(location.search).get('try');
const trying=!L.on.pro&&['guest','free','pro'].includes(mode),on=trying?{limits:true,prompts:true,data:true,pro:true}:L.on;
// A trial run keeps everything apart from the player's real data: it swaps localStorage for a copy that lives in this tab.
if(trying){
 const P='try.',real=sessionStorage,keys=()=>Object.keys(real).filter(k=>k.startsWith(P));
 const own={getItem:k=>real.getItem(P+k),setItem:(k,v)=>real.setItem(P+k,v),removeItem:k=>real.removeItem(P+k),clear:()=>keys().forEach(k=>real.removeItem(k)),key:i=>keys()[i]?.slice(P.length)??null,get length(){return keys().length}};
 Object.defineProperty(window,'localStorage',{value:own,configurable:true});
}
const get=k=>{try{return JSON.parse(localStorage.getItem(k))}catch{return null}};
const put=(k,v)=>{try{v===null?localStorage.removeItem(k):localStorage.setItem(k,JSON.stringify(v))}catch{}};
const el=(tag,props={},...kids)=>{const e=Object.assign(document.createElement(tag),props);e.append(...kids);return e};
const many=(n,one,more=one+'s')=>`${n} ${n===1?one:more}`;
const DAY=864e5,HALF_HOUR=18e5,UNDO=30000;

// Until the account answers, the tier is the one this browser last had, so that Pro also works offline.
const TIERS=['guest','free','pro'],hint=get('tier');
let tier=trying?mode:TIERS.includes(hint)?hint:'guest',who=null,known=false,synced=false,leaving=false;
const isPro=()=>!on.pro||tier==='pro';
const tell=(kind,step)=>dispatchEvent(new CustomEvent('prompt-count',{detail:{kind,step}})); // for counting how each prompt does; nothing listens yet

// Whether a new plan may be saved under `key` when `keys` are saved already: null, or what is in the way. Changing a saved plan is always fine.
function check(key,keys){
 if(!on.limits&&!on.pro||tier==='pro'&&on.pro||keys.includes(key))return null;
 const id=key.split('/')[0],here=keys.filter(k=>k.split('/')[0]===id),others=keys.filter(k=>k.split('/')[0]!==id),max=L.plans[tier];
 if(on.limits&&(on.pro?here:keys).length>=max)return{why:'full',max};
 return on.pro&&others.length?{why:'course',others}:null;
}

// One window for every question, and one note at the top of the map.
let box=null,note=null,noteTimer=0;
function ask({title,text=[],buttons,wide=false}){
 if(note?.hint)hush();
 if(!box){box=el('dialog',{id:'ask'});box.setAttribute('aria-labelledby','ask-title');document.body.append(box);box.addEventListener('click',e=>{if(e.target===box)box.close()})}
 const foot=el('div',{className:'ask-foot'},...buttons.map(({text,run,main,danger})=>el('button',{className:'btn'+(main?' main':'')+(danger?' danger':''),textContent:text,onclick:()=>{box.close();run?.()}})));
 box.className=wide?'wide':'';box.replaceChildren(el('h2',{id:'ask-title',textContent:title}),...[text].flat().map(t=>typeof t==='string'?el('p',{textContent:t}):t),foot);
 if(!box.open)box.showModal();
}
// bad: something went wrong. ms 0 keeps the note until it is closed.
function say(text,{ms=9000,button,run,closed,hint=false,bad=false}={}){
 hush();const x=el('button',{className:'ico',innerHTML:'<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',onclick:()=>{hush();closed?.()}});x.setAttribute('aria-label','Close');
 note=el('div',{id:'toast'},el('span',{textContent:text}),...(button?[el('button',{className:'link',textContent:button,onclick:()=>{hush();run()}})]:[]),x);note.setAttribute('role',bad?'alert':'status');note.hint=hint;note.bad=bad;note.classList.toggle('bad',bad);
 document.getElementById('main').append(note);if(ms)noteTimer=setTimeout(hush,ms);
}
function hush(){clearTimeout(noteTimer);note?.remove();note=null}

// What someone was doing when they needed an account or Pro is kept for half an hour, because signing in with Google and paying both leave the page.
const wait=(need,what)=>put('pending',{need,at:Date.now(),...what});
function signIn(){if(!api.account){ask({title:'Sign-in can\u2019t be reached',text:'Check your connection and try again in a moment. Your shots are still on the map.',buttons:[{text:'OK',main:true}]});return}api.account.signIn()}
function upgrade(what){
 wait('pro',what);tell('pro','pressed');
 if(tier==='guest')signIn();else checkout();
}
function checkout(){
 if(trying)ask({title:'Trial run: payment',text:'In the real app the payment page opens here. No card is needed now.',buttons:[{text:'Pretend to pay',main:true,run:()=>pretend('pro')},{text:'Cancel'}]});
 else if(cloud){
  const pay=()=>cloud.pay().then(url=>location.href=url,noSale);
  L.staging?ask({title:'Test site: payment',text:'This copy of the app takes no money. Going on gives your account Pro for a few days.',buttons:[{text:'Pretend to pay',main:true,run:pay},{text:'Cancel'}]}):pay();
 }
 else if(L.checkout)location.href=L.checkout;
 else noSale();
}
function noSale(){
 ask({title:'Pro isn\u2019t on sale yet',buttons:[{text:'OK',main:true}]});
}
let running=false;
async function finish(){
 const p=get('pending');if(!p||running)return;
 if(!(Date.now()-p.at<HALF_HOUR)){put('pending',null);return}
 if(tier==='guest'||!synced)return;
 if(p.need==='pro'&&tier!=='pro'){if(!p.paying){put('pending',{...p,paying:true});checkout()}return}
 running=true;put('pending',null);
 try{
  await golfApp.ready;
  if(p.draft){const r=await golfApp.resume(p.draft);if(r==='saved'){say(`Hole ${p.draft.key.split('/')[2]} is saved.`);tell(p.kind,'finished')}else if(r==='taken')say('Your account already has a plan for this hole. Press Save plan to replace it with these shots.',{ms:15000})}
  else if(p.press){if(p.key)await golfApp.open(p.key);const b=document.getElementById(p.press);if(b?.getAttribute('aria-pressed')!=='true')b?.click();tell(p.kind,'finished')}
 }finally{running=false}
}

// A plan that can't be saved as things are.
function stopSave(stop,draft){
 const what={kind:stop.why,draft},hole=`hole ${draft.key.split('/')[2]}`,here=golfApp.name(draft.key);tell(stop.why,'shown');
 if(stop.why==='full'){
  if(tier==='guest')ask({title:on.pro?'Plan all 18 holes here with a free account':'Save more plans with a free account',text:`You have ${many(stop.max,'plan')} in this browser, which is the most without an account. A free account holds ${L.plans.free} and puts them on all your devices.`,
   buttons:[{text:'Create a free account',main:true,run:()=>{tell('full','pressed');wait('account',what);signIn()}},{text:'Not now'}]});
  else ask({title:`You\u2019ve used all ${stop.max} plans`,text:on.pro?`Delete a plan you no longer need, or upgrade for no limit. Pro is ${L.price}.`:'Delete a plan you no longer need to make room for this one.',
   buttons:[...(on.pro?[{text:'Upgrade to Pro',main:true,run:()=>upgrade(what)}]:[]),{text:on.pro?'Cancel':'OK'}]});
  return;
 }
 const n=stop.others.length,ids=[...new Set(stop.others.map(k=>k.split('/')[0]))],where=ids.length===1?`at ${golfApp.name(ids[0])}`:`on ${ids.length} other courses`,old=many(n,'plan');
 ask({title:`You have ${old} ${where}`,text:[`Without Pro you can keep plans for one course at a time. To save ${hole} at ${here}, upgrade and keep them all, or delete the old ${n===1?'plan':'plans'}.`,`Pro is ${L.price}.`],buttons:[
  {text:'Upgrade to Pro',main:true,run:()=>upgrade(what)},
  {text:n===1?'Delete the old plan':`Delete the ${n} old plans`,danger:true,run:()=>ask({title:`Delete ${old} ${where}?`,text:`This saves ${hole} at ${here} in ${n===1?'its':'their'} place. Your clubs, favorites and settings stay. You can undo this for 30 seconds.`,
   buttons:[{text:'Delete and save',danger:true,run:()=>{const gone=golfApp.swap(stop.others,draft);if(gone)say(`Deleted ${old}. ${hole[0].toUpperCase()+hole.slice(1)} is saved.`,{ms:UNDO,button:'Undo',run:()=>golfApp.undo(gone,draft)})}},{text:'Cancel'}]})},
  {text:'Cancel'}]});
}
// The account refused plans that are over a limit, for example ones made on another device or before signing in. They stay in this browser.
let told='';
function refused(keys){
 const id=keys.sort().join();if(id===told||document.querySelector('#ask[open]')||get('pending'))return;told=id;
 const kept=Object.keys(get('plans')||{}).filter(k=>!keys.includes(k)),ids=[...new Set(kept.map(k=>k.split('/')[0]))],n=keys.length,mine=many(n,'plan'),up={text:'Upgrade to Pro',main:true,run:()=>upgrade({kind:'refused'})};
 const second=on.pro&&keys.some(k=>!ids.includes(k.split('/')[0])),where=ids.length===1?`at ${golfApp.name(ids[0])}`:`on ${ids.length} courses`,old=many(kept.length,'plan');
 tell('refused','shown');
 ask({title:`${mine} ${n===1?'is':'are'} only in this browser`,text:[second?`Your account has ${old} ${where}, and without Pro it holds plans for one course at a time. The ${n===1?'other plan stays':'others stay'} here, but not on your other devices.`:`Your account holds ${L.plans.free} plans. The ${n===1?'other stays':'others stay'} here, but not on your other devices.`,...(on.pro?[`Pro is ${L.price}.`]:[])],buttons:[
  ...(on.pro?[up]:[]),...(second&&kept.length?[{text:`Delete the ${kept.length===1?'plan':kept.length+' plans'} ${where}`,danger:true,run:()=>ask({title:`Delete ${old} ${where}?`,text:`They go from this browser and your account, and ${n===1?'this plan is':'these plans are'} saved to your account instead. You can undo this for 30 seconds.`,buttons:[{text:'Delete',danger:true,run:()=>{const gone=golfApp.swap(kept);if(gone)say(`Deleted ${old}.`,{ms:UNDO,button:'Undo',run:()=>golfApp.undo(gone)})}},{text:'Cancel'}]})}]:[]),{text:'Keep it this way'}]});
}
addEventListener('account-refused',e=>golfApp.ready.then(()=>refused(e.detail)));
// A press on something with a lock. The button says what it belongs to in data-pro.
function locked(b){
 const kind=b.dataset.pro,at=golfApp.at(),sample=at.sample;tell(kind,'shown');
 ask({title:'See the lie of the land on every hole',text:[`Pro adds contours, heights, \u201cplays like\u201d distances and the rendered view to every hole. It is ${L.price}.`,...(sample?[`They are free on ${golfApp.sampleNames()} of this course.`]:[])],buttons:[
  {text:'Upgrade to Pro',main:true,run:()=>upgrade({kind,press:b.id,key:at.key})},...(sample?[{text:`Try it on hole ${sample.split('/')[2]}`,run:()=>golfApp.open(sample)}]:[]),{text:'Not now'}]});
}
addEventListener('click',e=>{const b=e.target.closest?.('[data-pro=terrain]');if(b){e.preventDefault();e.stopImmediatePropagation();locked(b)}},true);

// Small notes nobody asked for: one per visit, never while something is being dragged, and none for 14 days after one is closed.
let held=false;for(const[n,v]of[['pointerdown',true],['pointerup',false],['pointercancel',false]])addEventListener(n,()=>{held=v},true);
function suggest(kind,text){
 let seen;try{seen=sessionStorage.getItem('noted')}catch{}
 const n=get('notes')||{};
 if(!on.prompts||tier!=='guest'||!known||!api.account||seen||Date.now()-(n.closed||0)<14*DAY||kind==='back'&&n.back)return;
 if(held||document.body.classList.contains('bending')||document.querySelector('dialog[open]')||note){setTimeout(suggest,4000,kind,text);return}
 try{sessionStorage.setItem('noted','1')}catch{}
 if(kind==='back')put('notes',{...n,back:true});tell(kind,'shown');
 say(text,{hint:true,ms:15000,button:'Create a free account',run:()=>{tell(kind,'pressed');signIn()},closed:()=>put('notes',{...get('notes'),closed:Date.now()})});
}
const planCount=()=>Object.keys(get('plans')||{}).length,startedWith=planCount();
function saved(){if(planCount()===1)setTimeout(suggest,600,'first','Saved in this browser. A free account puts it on your phone too.')}
function holeOpened(){if(startedWith)setTimeout(suggest,3000,'back',`Back up your ${startedWith===1?'plan':'plans'} with a free account.`)}

// Signing out leaves the player's things in this browser, so ask what should happen to them. The page may have been loaded again since, or the sign-in may have run out.
function askToKeep(){
 const s=get('synced'),mine=accountSync.count();if(!on.data||leaving||!s?.user||get('kept')===s.user||!mine.total)return;
 const lost=accountSync.unsent();
 ask({title:'You\u2019re signed out',text:[`This browser still has ${mine.text} from your account. If other people use this device, remove everything.`,...(lost?[`${many(lost,'change')} ${lost===1?'has':'have'} not reached your account, and would be lost if you remove everything now. Sign in again to save ${lost===1?'it':'them'}.`]:[])],
  buttons:[{text:'Remove from this browser',main:!lost,run:wipe},{text:'Keep them here',run:()=>put('kept',s.user)},{text:'Sign in again',main:!!lost,run:signIn}]});
}
function wipe(){leaving=true;accountSync.clear();for(const k of['pending','kept','tier','notes'])put(k,null);location.reload()}

function yourData(){
 const plans=Object.keys(get('plans')||{}),ids=[...new Set(plans.map(k=>k.split('/')[0]))],max=L.plans[tier],me=who&&api.account?.info(),mine=accountSync.count();
 const at=!plans.length?'':ids.length===1?`, at ${golfApp.name(ids[0])}`:`, on ${ids.length} courses`,limited=on.limits&&!(on.pro&&tier==='pro');
 const row=(a,b)=>[el('dt',{textContent:a}),el('dd',{textContent:b})];
 const facts=el('dl',{},...(me?row('Account',[me.name,me.email].filter(Boolean).join(', ')):[]),...(on.pro||who?row('Plan type',{guest:'No account',free:'Free',pro:'Pro'}[tier]):[]),
  ...row('Saved plans',(limited?`${plans.length} of ${max}`:String(plans.length))+at),...row('Clubs',mine.clubs?'Your 13 distances'+(api.clubs?'':', kept for if you go Pro'):'None saved'),...row('Favorites',String(mine.favorites)),...row('Kept in',who?'This browser and your account':'This browser only'));
 const b=(text,run,danger)=>el('button',{className:'btn'+(danger?' danger':''),textContent:text,onclick:()=>{box.close();run()}});
 ask({title:'Your data',wide:true,text:[facts,el('div',{className:'ask-list'},b('Download everything',download),...(plans.length?[b(`Delete ${plans.length===1?'my plan':`all ${plans.length} plans`}`,()=>ask({title:`Delete ${many(plans.length,'plan')}?`,text:`${who?'They go from this browser and your account.':'They go from this browser.'} You can undo this for 30 seconds.`,buttons:[{text:'Delete',danger:true,run:()=>{const gone=golfApp.swap(plans);if(gone)say(`Deleted ${many(plans.length,'plan')}.`,{ms:UNDO,button:'Undo',run:()=>golfApp.undo(gone)})}},{text:'Cancel'}]}),true)]:[]),
  who?b('Delete my account',removeAccount,true):b('Delete everything here',()=>ask({title:'Delete everything in this browser?',text:'Your plans, clubs, favorites and settings will be gone. This can\u2019t be undone.',buttons:[{text:'Delete everything',danger:true,run:wipe},{text:'Cancel'}]}),true))],buttons:[{text:'Done',main:true}]});
}
async function download(){
 if(who)await accountSync.now();
 const me=who&&api.account.info(),file={made:new Date().toISOString(),...(me?{account:{...me,plan:tier}}:{}),...accountSync.everything(),...(me?{accountCopy:await api.account.raw().catch(()=>'Your account could not be reached, so this file holds only what is in this browser.')}:{})}; // the account's own copy also holds anything this version of the app can't read
 const url=URL.createObjectURL(new Blob([JSON.stringify(file,null,1)],{type:'application/json'}));
 el('a',{href:url,download:'my-golf-data.json'}).click();setTimeout(()=>URL.revokeObjectURL(url),60000);say('Your data is in my-golf-data.json.');
}
function removeAccount(){
 const n=planCount();
 ask({title:'Delete your account?',text:[`Your account${n?`, ${many(n,'saved plan')}`:''}, clubs, favorites and settings will be deleted from here and from our records. This can\u2019t be undone.`,...(tier==='pro'&&on.pro?['Pro ends right away.']:[])],buttons:[{text:'Delete my account',danger:true,run:async()=>{
  leaving=true;
  try{await api.account.remove();wipe()}
  catch(e){leaving=false;console.warn('The account was not deleted.',e);ask({title:'Your account wasn\u2019t deleted',text:'For your safety this can need a fresh sign-in. Sign out, sign in again and then delete it. Nothing has been removed.',buttons:[{text:'OK',main:true}]})}
 }},{text:'Cancel'}]});
}

// The trial run: a pretend account in this tab, and a bar to switch between the three kinds of player.
const store={read:async()=>get('account')||{},patch:async changes=>{const mix=(o,p)=>{for(const[k,v]of Object.entries(p))if(v===null)delete o[k];else if(typeof v==='object')o[k]=mix(o[k]??{},v);else o[k]=v;return o};put('account',mix(get('account')||{},JSON.parse(JSON.stringify(changes))))}};
let bar=null;
function pretend(t){
 const u=new URL(location.href);u.searchParams.set('try',t);history.replaceState(null,'',u);
 const row=document.getElementById('account'),user=document.getElementById('user');row.hidden=false;document.getElementById('sign-in').hidden=t!=='guest';user.hidden=t==='guest';
 user.replaceChildren('Trial player',el('button',{className:'link',textContent:'Sign out',onclick:()=>pretend('guest')}));
 for(const b of bar.querySelectorAll('[data-t]'))b.setAttribute('aria-pressed',b.dataset.t===t);
 if(t==='guest'){accountSync.stop();api.set('guest',null)}else{api.set(t,{id:'trial'});accountSync.start('trial',store)}
}
function startTrial(){
 api.account={signIn:()=>ask({title:'Trial run: sign-in',text:'In the real app you would enter your email or pick Google here. This makes a pretend account in this tab.',buttons:[{text:'Pretend to sign in',main:true,run:()=>pretend('free')},{text:'Cancel'}]}),
  info:()=>({name:'Trial player',email:'player@example.com'}),raw:async()=>get('account')||{},remove:async()=>{put('account',null);pretend('guest')}};
 document.getElementById('sign-in').onclick=()=>signIn();
 const t=(id,name)=>{const b=el('button',{textContent:name,onclick:()=>{if(tier!==id)pretend(id)}});b.dataset.t=id;return b};
 bar=el('div',{id:'trial'},el('span',{textContent:'Trial run'}),el('div',{className:'seg'},t('guest','Guest'),t('free','Free'),t('pro','Pro')),el('button',{className:'link',textContent:'Start over',onclick:()=>{accountSync.stop();localStorage.clear();sessionStorage.removeItem('noted');location.reload()}}),el('button',{className:'link',textContent:'Leave',onclick:()=>{accountSync.stop();localStorage.clear();const u=new URL(location.href);u.searchParams.delete('try');location.href=u}}));
 document.body.prepend(bar);document.body.classList.add('trying');pretend(mode);
}

let arrived;
const api=window.tiers={trying,ready:new Promise(r=>arrived=r),unreachable:()=>arrived(),
 // Map files that only Pro gets are asked for with proof of who is asking, where there is a server to check it.
 file:path=>cloud&&on.pro&&isPro()&&/^(topo\/.*\.json|scene\/.*\.png)$/.test(path)?cloud.file(path):fetch(path),
 on,check,stopSave,saved,holeOpened,say,calm:()=>{if(note?.bad)hush()},account:null,
 get tier(){return tier},get terrain(){return isPro()},get clubs(){return isPro()},
 // t: guest, free or pro. person: the signed-in user, or null. Called whenever the account service has news.
 set(t,person){
  const first=!known,was=tier,out=!!who&&!person;known=true;who=person;tier=t;put('tier',t);
  if(person)put('kept',null);else synced=false;
  if(was!==t)dispatchEvent(new CustomEvent('tier'));arrived();
  if(!person&&(first||out))askToKeep();
  if(synced)finish();
 },
 seePro:()=>ask({title:'Your clubs are part of Pro',text:[`Set how far you hit 13 clubs, and every shot suggests one. The arcs you see when you move a shot will show your distances too. Pro is ${L.price}.`],buttons:[{text:'Upgrade to Pro',main:true,run:()=>upgrade({kind:'clubs',press:'clubs'})},{text:'Not now'}]})};
addEventListener('account-synced',()=>{if(who){synced=true;finish()}});
addEventListener('DOMContentLoaded',()=>{
 if(on.data){const b=document.getElementById('my-data');b.hidden=false;b.onclick=yourData;document.getElementById('account').hidden=false;if(!api.account)document.getElementById('sign-in').hidden=true}
 if(trying)startTrial();
});
}
