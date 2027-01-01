// Guests, free accounts and Pro: what each can do, the windows that say so, and the Account page. limits.js holds the numbers and the switches.
// app.js asks tiers.terrain, tiers.clubs and tiers.check() before it shows or saves something. account.js says who is signed in with tiers.set().
// These checks only steer the app. Anyone can get around them in their own browser, so what matters for money is checked again on the server.
{
const L=golfLimits,mode=new URLSearchParams(location.search).get('try');
const trying=!L.on.pro&&['guest','free','pro'].includes(mode),on=trying?{limits:true,prompts:true,data:true,rounds:true,estimate:L.on.estimate,auto:L.on.auto,pro:true}:L.on;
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
 box.className=wide?'wide':'';box.scrollTop=0;box.replaceChildren(el('h2',{id:'ask-title',textContent:title}),...[text].flat().map(t=>typeof t==='string'?el('p',{textContent:t}):t),foot);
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
// `paying` marks one whose payment page was opened, so that coming back without Pro never opens it again.
const forget=()=>put('pending',null);
function signIn(){if(!api.account){ask({title:'Sign-in can\u2019t be reached',text:'Check your connection and try again in a moment. Your shots are still on the map.',buttons:[{text:'OK',main:true}]});return}api.account.signIn()}
function upgrade(what){
 wait('pro',{...what,every:period,paying:tier!=='guest'});tell('pro','pressed');
 if(tier==='guest')signIn();else checkout(period);
}
// Payment and billing pages come back to the site's front page, and cloud.js then returns to this hole.
const leave=url=>{put('back',location.hash);location.href=url};
function checkout(every='year'){
 if(trying)ask({title:'Trial run: payment',text:'In the real app the payment page opens here. No card is needed now.',buttons:[{text:'Pretend to pay',main:true,run:()=>pretend('pro')},{text:'Cancel',run:notPaid}]});
 else if(cloud){
  const pay=()=>cloud.pay(every).then(leave,e=>payFailed(e,pay));
  L.staging?ask({title:'Test site: payment',text:`This copy of the app takes no money. In the real app you would pay ${L.prices[every]} here. If a Stripe page opens next, pay with the test card 4242 4242 4242 4242, any later date and any code.`,buttons:[{text:'Pretend to pay',main:true,run:pay},{text:'Cancel',run:notPaid}]}):pay();
 }
 else if(L.checkout)location.href=L.checkout;
 else noSale();
}
function notPaid(){forget();say('No payment was made.')}
async function payFailed(e,again){
 console.warn('The payment page did not open.',e);
 if(e.code==='not-on-sale'){noSale();return}
 if(e.code==='already-pro'){ // paid in another tab, or on another device
  try{if(await cloud.tier(1)==='pro'){bought=true;api.set('pro',who);return}}catch{}
  forget();ask({title:'You already have Pro',text:'You were not charged again. Load the page again to turn it on here.',buttons:[{text:'Load again',main:true,run:()=>location.reload()}]});return
 }
 ask({title:'The payment page didn\u2019t open',text:'Nothing was charged. Check your connection and try again.',buttons:[{text:'Try again',main:true,run:again},{text:'Not now',run:forget}]});
}
// Paid, but the server doesn't know yet.
let bought=cloud?.came==='welcome';
async function late(){
 say('Payment received. Turning Pro on\u2026',{ms:0});
 for(let i=0;i<20&&who;i++){
  await new Promise(r=>setTimeout(r,i<5?3000:10000));const me=who;if(!me)return;
  try{if(await cloud.tier(1)==='pro'){if(who===me)api.set('pro',me);return}}catch{}
 }
 if(who)ask({title:'Pro is taking longer than usual',text:'Your payment went through, so you don\u2019t need to pay again. Load the page again in a few minutes.',buttons:[{text:'OK',main:true}]});
}
async function billing(){
 try{leave(await cloud.billing())}catch(e){console.warn(e);ask({title:'The billing page didn\u2019t open',text:'Check your connection and try again. Nothing has changed.',buttons:[{text:'Try again',main:true,run:billing},{text:'Not now'}]})}
}
// Told once in each browser, and again if Pro comes back and ends again.
function proEnded(){
 if(!on.pro||tier!=='free'||!cloud?.info?.ended||get('endTold')===who?.id||document.querySelector('dialog[open]'))return;put('endTold',who.id);
 const n=planCount();
 ask({title:'Your Pro has ended',text:[`Terrain is locked again except on each course\u2019s free holes, and shots no longer suggest your clubs. ${n?`Your ${n===1?'saved plan still opens':`${n} saved plans still open`}, and your`:'Your'} clubs are kept for if you come back.`],buttons:[{text:'Renew Pro',main:true,run:()=>seePro()},{text:'Not now'}]});
}
function noSale(){
 forget();
 ask({title:'Pro isn\u2019t on sale yet',buttons:[{text:'OK',main:true}]});
}
let running=false;
async function finish(){
 if(running||tier==='guest'||!synced)return;
 let p=get('pending');if(p&&!(Date.now()-p.at<HALF_HOUR)){forget();p=null}
 if(p?.need==='pro'&&tier!=='pro'){if(!p.paying){put('pending',{...p,paying:true});checkout(p.every)}return}
 const pro=tier==='pro'&&(bought||p?.need==='pro');if(!p&&!pro){golfApp.ready.then(proEnded);return}
 running=true;forget();if(pro)bought=false;const yes=pro?'You have Pro. ':'';p=p||{};
 try{
  await golfApp.ready;
  if(p.draft){const r=await golfApp.resume(p.draft);if(r==='saved'){say(`${yes}Hole ${p.draft.key.split('/')[2]} is saved.`);tell(p.kind,'finished')}else if(r==='taken')say(yes+'Your account already has a plan for this hole. Press Save plan to replace it with these shots.',{ms:15000})}
  else if(p.press){if(p.key)await golfApp.open(p.key);const b=document.getElementById(p.press);if(b?.getAttribute('aria-pressed')!=='true')b?.click();tell(p.kind,'finished');
   if(pro)say(yes+(p.kind==='clubs'?'Set how far you hit each club.':'Every hole now has its terrain.'),{ms:15000})}
  else if(pro)say(yes+'Terrain, your own clubs and plans on every course are open.',{ms:15000});
  else if(!document.querySelector('dialog[open]')){const c=accountSync.count(),n=c.plans+c.favorites;say(n&&!accountSync.unsent()?`You\u2019re signed in. Your account has ${c.text}.`:'You\u2019re signed in.');tell(p.kind,'finished')}
 }finally{running=false}
}

// A plan that can't be saved as things are.
function stopSave(stop,draft){
 const what={kind:stop.why,draft},hole=`hole ${draft.key.split('/')[2]}`,here=golfApp.name(draft.key);tell(stop.why,'shown');
 if(stop.why==='full'){
  if(tier==='guest')ask({title:on.pro?'Plan all 18 holes here with a free account':'Save more plans with a free account',text:`You have ${many(stop.max,'plan')} in this browser, which is the most without an account. A free account holds ${L.plans.free} and puts them on all your devices.`,
   buttons:[{text:'Create a free account',main:true,run:()=>{tell('full','pressed');wait('account',what);signIn()}},{text:'Not now'}]});
  else if(on.pro)offer({title:`You\u2019ve used all ${stop.max} plans`,lead:'Delete a plan you no longer need, or upgrade for no limit.',what,no:'Cancel'});
  else ask({title:`You\u2019ve used all ${stop.max} plans`,text:'Delete a plan you no longer need to make room for this one.',buttons:[{text:'OK'}]});
  return;
 }
 const n=stop.others.length,ids=[...new Set(stop.others.map(k=>k.split('/')[0]))],where=ids.length===1?`at ${golfApp.name(ids[0])}`:`on ${ids.length} other courses`,old=many(n,'plan');
 offer({title:`You have ${old} ${where}`,lead:`Without Pro you can keep plans for one course at a time. To save ${hole} at ${here}, upgrade and keep them all, or delete the old ${n===1?'plan':'plans'}.`,what,no:'Cancel',more:[
  {text:n===1?'Delete the old plan':`Delete the ${n} old plans`,danger:true,run:()=>ask({title:`Delete ${old} ${where}?`,text:`This saves ${hole} at ${here} in ${n===1?'its':'their'} place. Your clubs, favorites and settings stay. You can undo this for 30 seconds.`,
   buttons:[{text:'Delete and save',danger:true,run:()=>{const gone=golfApp.swap(stop.others,draft);if(gone)say(`Deleted ${old}. ${hole[0].toUpperCase()+hole.slice(1)} is saved.`,{ms:UNDO,button:'Undo',run:()=>golfApp.undo(gone,draft)})}},{text:'Cancel'}]})}]});
}
// Whether there is no room for one more round when `n` are kept already. Says so, and what would make room.
function roundsFull(n){
 const max=L.rounds[tier],what={kind:'rounds'};if(!on.limits||n<max)return false;tell('rounds','shown');
 const title=`You\u2019ve used ${max===1?'your 1 round':`all ${max} rounds`}`;
 if(tier==='guest')ask({title:'Keep more rounds with a free account',text:`You have ${many(n,'round')} in this browser. Without an account you can keep ${max}, and a free account holds ${L.rounds.free}.`,
  buttons:[{text:'Create a free account',main:true,run:()=>{tell('rounds','pressed');wait('account',what);signIn()}},{text:'Not now'}]});
 else if(on.pro)offer({title,lead:'Delete a round you no longer need, or upgrade for no limit.',what});
 else ask({title,text:'Delete a round you no longer need to make room for this one.',buttons:[{text:'OK'}]});
 return true;
}
// The account refused plans that are over a limit, for example ones made on another device or before signing in. They stay in this browser.
// The window comes once for the same plans. After that the line under the account says it.
function refused(keys){
 const p=get('pending'),told=get('told');if(document.querySelector('dialog[open]')||p&&(p.draft||p.press||p.paying)||told?.user===who?.id&&keys.every(k=>told.keys.includes(k)))return;put('told',{user:who?.id,keys});
 const kept=Object.keys(get('plans')||{}).filter(k=>!keys.includes(k)),ids=[...new Set(kept.map(k=>k.split('/')[0]))],n=keys.length,mine=many(n,'plan');
 const second=on.pro&&keys.some(k=>!ids.includes(k.split('/')[0])),where=ids.length===1?`at ${golfApp.name(ids[0])}`:`on ${ids.length} courses`,old=many(kept.length,'plan');
 tell('refused','shown');
 const title=`${mine} ${n===1?'is':'are'} only in this browser`,lead=second?`Your account has ${old} ${where}, and without Pro it holds plans for one course at a time. The ${n===1?'other plan stays':'others stay'} here, but not on your other devices.`:`Your account holds ${L.plans.free} plans. The ${n===1?'other stays':'others stay'} here, but not on your other devices.`,no='Keep it this way';
 const more=[...(second&&kept.length?[{text:`Delete the ${kept.length===1?'plan':kept.length+' plans'} ${where}`,danger:true,run:()=>ask({title:`Delete ${old} ${where}?`,text:`They go from this browser and your account, and ${n===1?'this plan is':'these plans are'} saved to your account instead. You can undo this for 30 seconds.`,buttons:[{text:'Delete',danger:true,run:()=>{const gone=golfApp.swap(kept);if(gone)say(`Deleted ${old}.`,{ms:UNDO,button:'Undo',run:()=>golfApp.undo(gone)})}},{text:'Cancel'}]})}]:[])];
 if(on.pro)offer({title,lead,what:{kind:'refused'},more,no});else ask({title,text:lead,buttons:[...more,{text:no}]});
}
addEventListener('account-refused',e=>golfApp.ready.then(()=>refused(e.detail)));
// The one window that offers Pro. It opens with what the player was doing, then compares the two. `period` is what they would pay by.
let period='year';
function offer({title,lead,what,more=[],no='Not now'}){
 const cell=(tag,t)=>el(tag,{textContent:t}),line=(a,b,c)=>el('tr',{},Object.assign(cell('th',a),{scope:'row'}),cell('td',b),cell('td',c));
 const table=el('table',{},el('thead',{},el('tr',{},el('td'),cell('th','Free'),cell('th','Pro'))),el('tbody',{},line('Contours, heights, \u201cplays like\u201d and rendered view','3 holes a course','Every hole'),line('Saved plans',`${L.plans.free} with an account, on one course`,'No limit, on every course'),...(on.rounds?[line('Rounds',`${L.rounds.free} with an account`,'No limit')]:[]),line('Clubs','Usual distances','Your distances, and a club for each shot')));
 const pick=el('div',{className:'seg'},...Object.entries(L.prices).map(([k,t])=>{const b=el('button',{textContent:t,onclick:()=>{period=k;for(const x of pick.children)x.setAttribute('aria-pressed',x===b)}});b.setAttribute('aria-pressed',k===period);return b}));pick.setAttribute('role','group');pick.setAttribute('aria-label','How to pay');
 ask({title,text:[lead,table,pick,...(tier==='guest'?['First you make a free account, then you pay.']:[])],buttons:[{text:'Upgrade to Pro',main:true,run:()=>upgrade(what)},...more,{text:no}]});
}
// kind: 'terrain' and 'clubs' for a press on something with a lock (the button says which in data-pro), or nothing for See Pro. press: the button to press again once Pro is on.
function seePro(kind,press){
 const at=golfApp.at(),sample=at.sample,key=at.key;tell(kind||'see','shown');
 if(kind==='clubs')offer({title:'Your clubs are part of Pro',lead:'Set how far you hit 13 clubs, and every shot suggests one. The arcs you see when you move a shot will show your distances too.',what:{kind,press:'clubs',key},more:[{text:'Set right- or left-handed',run:()=>golfApp.openBag()}]});
 else if(kind==='terrain')offer({title:'See the lie of the land on every hole',lead:`Pro adds contours, heights, \u201cplays like\u201d distances and the rendered view to every hole.${sample?` They are free on ${golfApp.sampleNames()} of this course.`:''}`,what:{kind,press:press||'art',key},more:sample&&sample!==key?[{text:`Try it on hole ${sample.split('/')[2]}`,run:()=>golfApp.open(sample)}]:[]});
 else offer({title:'Dogleg Pro',lead:'See how the ground moves on every hole, and plan every course you play.',what:{kind:'see'}});
}
addEventListener('click',e=>{const b=e.target.closest?.('[data-pro]');if(b){e.preventDefault();e.stopImmediatePropagation();seePro(b.dataset.pro,b.id)}},true);

// Small notes nobody asked for: one per visit, never while something is being dragged, and none for 14 days after one is closed.
let held=false;for(const[n,v]of[['pointerdown',true],['pointerup',false],['pointercancel',false]])addEventListener(n,()=>{held=v},true);
function suggest(kind,text){
 let seen;try{seen=sessionStorage.getItem('noted')}catch{}
 const n=get('notes')||{};
 if(!on.prompts||tier!=='guest'||!known||!api.account||seen||Date.now()-(n.closed||0)<14*DAY||kind==='back'&&n.back)return;
 if(held||document.body.classList.contains('bending')||document.querySelector('dialog[open]')||note){setTimeout(suggest,4000,kind,text);return}
 try{sessionStorage.setItem('noted','1')}catch{}
 if(kind==='back')put('notes',{...n,back:true});tell(kind,'shown');
 say(text,{hint:true,ms:15000,button:'Create a free account',run:()=>{tell(kind,'pressed');wait('account',{kind});signIn()},closed:()=>put('notes',{...get('notes'),closed:Date.now()})});
}
const planCount=()=>Object.keys(get('plans')||{}).length,startedWith=planCount();
function saved(){if(planCount()===1)setTimeout(suggest,600,'first','Saved in this browser. A free account puts it on your phone too.')}
function favorited(){setTimeout(suggest,600,'favorite','A free account keeps your favorites on every device.')}
// The first hole of a course without its terrain says why it looks different, once for each course. It counts as the visit's note.
function lockNote(id){
 const told=get('lockTold')||[],at=golfApp.at();if(!on.pro||!known||isPro()||!at.locked||!at.sample||at.id!==id||told.includes(id))return;
 if(held||document.querySelector('dialog[open]')||note){setTimeout(lockNote,4000,id);return}
 put('lockTold',[...told,id]);try{sessionStorage.setItem('noted','1')}catch{}tell('locked','shown');
 say(`Terrain is free on ${golfApp.sampleNames()}.`,{hint:true,ms:15000,button:'See what Pro adds',run:()=>seePro('terrain','art')});
}
function holeOpened(){const{id,locked}=golfApp.at();if(on.pro&&locked)setTimeout(lockNote,1200,id);if(startedWith)setTimeout(suggest,3000,'back',`Back up your ${startedWith===1?'plan':'plans'} with a free account.`)}

// Signing out leaves the player's things in this browser, so ask what should happen to them. The page may have been loaded again since, or the sign-in may have run out.
function askToKeep(){
 const s=get('synced'),mine=accountSync.count(),rounds=on.rounds&&cloud&&get('roundsHere')||{n:0,unsent:0};if(!on.data||leaving||!s?.user||get('kept')===s.user||!mine.total&&!rounds.n)return;
 const lost=accountSync.unsent()+rounds.unsent,has=[mine.text,rounds.n&&many(rounds.n,'round')].filter(Boolean).join(', and ');
 ask({title:'You\u2019re signed out',text:[`This browser still has ${has} from your account. If other people use this device, remove everything.`,...(lost?[`${many(lost,'change')} ${lost===1?'has':'have'} not reached your account, and would be lost if you remove everything now. Sign in again to save ${lost===1?'it':'them'}.`]:[]),...(on.rounds&&!cloud?['Any rounds here are only in this browser, so removing everything deletes them.']:[])],
  buttons:[{text:'Remove from this browser',main:!lost,run:wipe},{text:'Keep them here',run:()=>put('kept',s.user)},{text:'Sign in again',main:!!lost,run:signIn}]});
}
async function wipe(){
 leaving=true;accountSync.clear();if(!trying&&window.caches){localStorage.removeItem('offline');await Promise.all(['dogleg-app','dogleg-courses'].map(n=>caches.delete(n))).catch(()=>{})}
 if(!trying)await new Promise(r=>{const d=indexedDB.deleteDatabase('dogleg-rounds');d.onsuccess=d.onerror=d.onblocked=r;setTimeout(r,2000)});
 for(const k of['rounds','playing','track','rulesRound','roundsHere','roundsAt','pending','kept','tier','notes','told','back','endTold','lockTold'])put(k,null);location.reload();
}

const TIER_NAMES={guest:'Guest',free:'Free',pro:'Pro'};
function drawTier(){
 const row=document.getElementById('tier-row');if(!row)return;row.hidden=!on.pro||!known;document.getElementById('tier-name').textContent=tier==='guest'?'You\u2019re a guest':`${TIER_NAMES[tier]} plan`;document.getElementById('see-pro').hidden=tier==='pro';
}
function accountPage(){
 const plans=Object.keys(get('plans')||{}),ids=[...new Set(plans.map(k=>k.split('/')[0]))],max=L.plans[tier],me=who&&api.account?.info(),mine=accountSync.count();
 const at=!plans.length?'':ids.length===1?`, at ${golfApp.name(ids[0])}`:`, on ${ids.length} courses`,limited=on.limits&&!(on.pro&&tier==='pro');
 const row=(a,b)=>[el('dt',{textContent:a}),el('dd',{textContent:b})];
 const facts=el('dl',{},...(me?row('Account',[me.name,me.email].filter(Boolean).join(', ')):[]),...(on.pro||who?row('Plan type',TIER_NAMES[tier]):[]),...(tier==='pro'&&cloud?.info?.until*1000>Date.now()?row('Paid through',new Date(cloud.info.until*1000).toLocaleDateString(undefined,{dateStyle:'medium'})):[]),
  ...row('Saved plans',(limited?`${plans.length} of ${max}`:String(plans.length))+at),...row('Clubs',mine.clubs?'Your 13 distances'+(api.clubs?'':', kept for if you go Pro'):'None saved'),...row('Favorites',String(mine.favorites)),...row('Kept in',who?'This browser and your account':'This browser only'));
 const b=(text,run,danger)=>el('button',{className:'btn'+(danger?' danger':''),textContent:text,onclick:()=>{box.close();run()}});
 ask({title:'Account',wide:true,text:[facts,el('div',{className:'ask-list'},...(on.pro&&tier!=='pro'?[b('See Pro',()=>seePro())]:[]),...(who&&cloud?.info?.billing?[b('Manage billing',billing)]:[]),...(L.staging&&tier==='pro'?[b('End Pro (test site only)',()=>cloud.endTrial().then(()=>location.reload(),()=>say('Pro could not be ended. Try again.',{bad:true})))]:[]),b('Download everything',download),...(plans.length?[b(`Delete ${plans.length===1?'my plan':`all ${plans.length} plans`}`,()=>ask({title:`Delete ${many(plans.length,'plan')}?`,text:`${who?'They go from this browser and your account.':'They go from this browser.'} You can undo this for 30 seconds.`,buttons:[{text:'Delete',danger:true,run:()=>{const gone=golfApp.swap(plans);if(gone)say(`Deleted ${many(plans.length,'plan')}.`,{ms:UNDO,button:'Undo',run:()=>golfApp.undo(gone)})}},{text:'Cancel'}]}),true)]:[]),
  who?b('Delete my account',removeAccount,true):b('Delete everything here',()=>ask({title:'Delete everything in this browser?',text:`Your plans, ${on.rounds?'rounds, ':''}clubs, favorites and settings will be gone. This can\u2019t be undone.`,buttons:[{text:'Delete everything',danger:true,run:wipe},{text:'Cancel'}]}),true))],buttons:[{text:'Done',main:true}]});
}
async function download(){
 if(who)await accountSync.now();
 const me=who&&api.account.info(),file={made:new Date().toISOString(),...(me?{account:{...me,plan:tier}}:{}),...accountSync.everything(),...(me?{accountCopy:await api.account.raw().catch(()=>'Your account could not be reached, so this file holds only what is in this browser.')}:{})}; // the account's own copy also holds anything this version of the app can't read
 const url=URL.createObjectURL(new Blob([JSON.stringify(file,null,1)],{type:'application/json'}));
 el('a',{href:url,download:'my-golf-data.json'}).click();setTimeout(()=>URL.revokeObjectURL(url),60000);say('Your data is in my-golf-data.json.');
}
function removeAccount(){
 const n=planCount();
 ask({title:'Delete your account?',text:[`Your account${n?`, ${many(n,'saved plan')}`:''}, ${on.rounds&&cloud?'rounds, ':''}clubs, favorites and settings will be deleted from here and from our records. This can\u2019t be undone.`,...(tier==='pro'&&on.pro?['Pro ends right away.']:[])],buttons:[{text:'Delete my account',danger:true,run:async()=>{
  leaving=true;
  try{
   if(await api.account.remove()===false)ask({title:'Your account is deleted',text:'Some of your saved plans could not be removed from our records just now. You won\u2019t be charged again. This browser will be emptied.',buttons:[{text:'OK',main:true,run:wipe}]});
   else wipe();
  }catch(e){leaving=false;console.warn('The account was not deleted.',e);const sure='Sign out, sign in again and then delete it.';
   ask({title:'Your account wasn\u2019t deleted',text:e.stopped?`Your subscription has stopped, so you won\u2019t be charged again. For your safety, deleting the account can need a fresh sign-in. ${sure}`:e.status||e instanceof TypeError?'We couldn\u2019t confirm that your payments have stopped, so nothing has been removed. Check your connection and try again.':`For your safety this can need a fresh sign-in. ${sure} Nothing has been removed.`,buttons:[{text:'OK',main:true}]})}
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
  info:()=>({name:'Trial player',email:'player@example.com'}),raw:async()=>get('account')||{},remove:async()=>{put('account',null);pretend('guest');return true}};
 document.getElementById('sign-in').onclick=()=>api.signIn();
 const t=(id,name)=>{const b=el('button',{textContent:name,onclick:()=>{if(tier!==id)pretend(id)}});b.dataset.t=id;return b};
 bar=el('div',{id:'trial'},el('span',{textContent:'Trial run'}),el('div',{className:'seg'},t('guest','Guest'),t('free','Free'),t('pro','Pro')),el('button',{className:'link',textContent:'Start over',onclick:()=>{accountSync.stop();localStorage.clear();sessionStorage.removeItem('noted');location.reload()}}),el('button',{className:'link',textContent:'Leave',onclick:()=>{accountSync.stop();localStorage.clear();const u=new URL(location.href);u.searchParams.delete('try');location.href=u}}));
 document.body.prepend(bar);document.body.classList.add('trying');pretend(mode);
}

let arrived;
const api=window.tiers={trying,get auto(){return!!on.auto&&isPro()},ready:new Promise(r=>arrived=r),unreachable:()=>arrived(),
 // Map files that only Pro gets are asked for with proof of who is asking, where there is a server to check it.
 file:(path,more)=>cloud&&on.pro&&isPro()&&/^(topo\/.*\.json|scene\/.*\.png)$/.test(path)?cloud.file(path,more):fetch(path,more),
 on,check,stopSave,roundsFull,saved,favorited,holeOpened,say,late,seePro,calm:()=>{if(note?.bad)hush()},account:null,
 get tier(){return tier},get user(){return who?.id||null},get terrain(){return isPro()},get clubs(){return isPro()},
 // t: guest, free or pro. person: the signed-in user, or null. Called whenever the account service has news.
 set(t,person){
  const first=!known,was=tier,out=!!who&&!person;known=true;who=person;tier=t;put('tier',t);
  if(person)put('kept',null);else synced=false;
  if(t==='pro')put('endTold',null);if(was!==t)dispatchEvent(new CustomEvent('tier'));arrived();drawTier();
  if(t==='pro'&&was==='free'&&person)accountSync.now(); // sends the plans that were over the limit
  if(!person&&(first||out))askToKeep();
  if(first&&window.golfApp?.at().key)holeOpened(); // a hole that opened before the account was known
  if(synced)finish();
 },
 // The Sign in button. With the Account page on, signing in is confirmed with a note.
 signIn(){if(on.data)wait('account',{kind:'button'});signIn()}};
addEventListener('account-synced',()=>{if(who){synced=true;finish()}});
addEventListener('DOMContentLoaded',()=>{
 if(on.data){const b=document.getElementById('my-data');b.hidden=false;b.onclick=accountPage;document.getElementById('account').hidden=false;if(!api.account)document.getElementById('sign-in').hidden=true}
 document.getElementById('see-pro').onclick=()=>seePro();
 if(cloud?.came==='cancelled'){forget();golfApp.ready.then(()=>say('No payment was made.'))}else if(bought)golfApp.ready.then(()=>{if(cloud.waiting)say('Payment received. Turning Pro on\u2026',{ms:0})});
 if(trying)startTrial();
});
}
