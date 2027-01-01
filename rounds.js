// My rounds: the list of rounds and the scorecard. app.js loads this file the first time the window is opened, so it costs other visitors nothing.
//
// A round is one record in this browser: {v,id,course,name,played,tee,mode,done,at,holes,total,par,rating}. played: the day, as 2027-05-31. tee: {id,name} or null. mode: how it was entered.
// course is null for a course that is not in the app. total: the score of a round without the score of each hole, and par: what it is measured against when the holes have none.
// rating: {who,cr,slope}, the course and slope rating of the tees played, or null. who: whose rating it is, men or women, or own when the player typed it.
// Each hole: {k,n,par,yds,hcp,score,putts,pen,shots,end,auto,at}. k and n: the set of holes and the number on it, as in courses/<id>.json. The same nine can be there twice.
// shots and end: see shots.js. auto: the score is counted from the shots, putts and penalties, until the player types one.
// Par, yards and the course's name are copies, so that a later change to the map does not change an old round.
{
const el=(tag,props={},...kids)=>{const e=Object.assign(document.createElement(tag),props);e.append(...kids);return e};
const button=(text,onclick,kind='')=>el('button',{type:'button',className:'btn'+(kind&&' '+kind),textContent:text,onclick});
const app=golfApp.rounds,MAX={score:20,putts:10,pen:9};

// ---- Keeping rounds ----
// A trial run keeps them in its tab, like everything else it does.
const NAME='dogleg-rounds';
let opened=null;
const db=()=>opened??=new Promise((done,fail)=>{
 const r=indexedDB.open(NAME,2);r.onupgradeneeded=()=>{for(const name of['rounds','marks'])if(!r.result.objectStoreNames.contains(name))r.result.createObjectStore(name,{keyPath:'id'})};r.onerror=()=>fail(r.error);
 r.onsuccess=()=>{const d=r.result;d.onversionchange=()=>{d.close();opened=null};d.onclose=()=>{opened=null};done(d)};
}).catch(e=>{opened=null;throw e});
const run=async(mode,what,name='rounds')=>{const t=(await db()).transaction(name,mode),r=what(t.objectStore(name));return new Promise((done,fail)=>{t.oncomplete=()=>done(r.result);t.onabort=t.onerror=()=>fail(t.error)})};
const tab=()=>JSON.parse(localStorage.getItem('rounds'))||{},keep=change=>{const all=tab();change(all);localStorage.setItem('rounds',JSON.stringify(all))};
const store=tiers.trying?{all:async()=>Object.values(tab()),put:async r=>keep(a=>{a[r.id]=r}),remove:async id=>keep(a=>{delete a[id]}),marks:async()=>[]}
 :{all:()=>run('readonly',s=>s.getAll()),put:r=>run('readwrite',s=>s.put(r)),remove:id=>run('readwrite',s=>s.delete(id)),
  marks:()=>run('readonly',s=>s.getAll(),'marks'),mark:m=>run('readwrite',s=>s.put(m),'marks'),unmark:id=>run('readwrite',s=>s.delete(id),'marks')};
// The account's side of it is in roundsync.js. A round that is open here is changed in place when news of it arrives, because the scorecard and the map hold on to its holes.
let current=null; // the round opened last
const sync=golfRoundSync.make({store:{...store,put:async r=>{
  const c=current?.id===r.id&&current;if(c&&c!==r){const{holes,...top}=r;if(c.holes.length===holes.length)c.holes.forEach((h,i)=>Object.assign(h,holes[i]));else c.holes=holes;Object.assign(c,top)}
  await store.put(r)}},live:id=>waiting.get(id)||(going?.id===id?going:null)||(current?.id===id&&shown?current:null),changed:arrived});
// Rounds came from another device.
function arrived(ids){
 dispatchEvent(new Event('rounds-changed'));if(window.golfShots?.refresh(ids))return;if(!box.open)return;
 if(box.dataset.at==='list')list();
 else if(current&&box.dataset.at===current.id&&ids.includes(current.id))tell('This round was changed on another device.',{text:'Show',run:()=>card(current)});
}
const mineHere=async()=>{await writing;await sync.ready();return(await store.all()).filter(sync.mine)};
// Typing changes a round many times a second, so while one write is going only the newest state of each round waits for the next.
let asked=false,writing=null,going=null,failed=false; // failed: the last write did not work
const waiting=new Map();
function save(r){r.at=Date.now();waiting.set(r.id,r);return writing??=write().finally(()=>{writing=null})}
async function write(){
 while(waiting.size){
  const[id,r]=waiting.entries().next().value;waiting.delete(id);
  try{going=r;await store.put(r);failed=false;await sync.saved(r);if(!asked){asked=true;navigator.storage?.persist?.().catch(()=>{})}tell();dispatchEvent(new Event('rounds-changed'))} // asks the browser not to clear this when it runs low on room
  catch(e){failed=true;console.warn('A round was not saved.',e);tell('This round is not saved. This browser is not letting the site store anything.')}
  going=null;
 }
}

const drop=async r=>{await store.remove(r.id);await sync.removed(r.id);dispatchEvent(new Event('rounds-changed'))};

// ---- Counting ----
function sums(holes){
 const played=holes.filter(h=>h.score!=null),add=(l,f)=>l.reduce((n,h)=>n+(f(h)||0),0);
 return{played:played.length,score:add(played,h=>h.score),par:add(holes,h=>h.par),to:played.length&&played.every(h=>h.par)?add(played,h=>h.score-h.par):null,
  putts:holes.some(h=>h.putts!=null)?add(holes,h=>h.putts):null,allPutts:played.length>0&&played.every(h=>h.putts!=null),pen:add(holes,h=>h.pen),yds:holes.every(h=>h.yds)?add(holes,h=>h.yds):null};
}
// The score of a hole that is counted from its shots. Without the putts it isn't finished.
const tally=h=>{if(h.auto)h.score=h.putts==null?null:h.shots.length+h.putts+h.pen};
// What a round comes to: its holes once each has a score, or else the total that was typed.
function result(r){
 const s=sums(r.holes),n=r.holes.length,typed=r.total!=null&&s.played<n,par=s.par&&r.holes.every(h=>h.par)?s.par:r.par||null;
 return{...s,typed,score:typed?r.total:s.score,to:typed?par?r.total-par:null:s.to??(s.played===n&&par?s.score-par:null),any:typed||s.played>0,par};
}
const toPar=n=>n===null?'':n===0?'E':n>0?'+'+n:'\u2212'+-n;
// At least one stroke on every hole is neither a putt nor a penalty.
const wrong=h=>h.score!=null&&h.score-(h.putts||0)-(h.pen||0)<1;
const day=s=>{const[y,m,d]=s.split('-');return new Date(y,m-1,d).toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',year:'numeric'})};
const today=()=>{const d=new Date();return[d.getFullYear(),d.getMonth()+1,d.getDate()].map(n=>String(n).padStart(2,'0')).join('-')};
const realDay=s=>/^\d{4}-\d\d-\d\d$/.test(s)&&s>='1950-01-01'&&s<=today();

// ---- Courses ----
// The stretches of holes a round can be made of: all of a set of holes, and each nine of it.
const parts=c=>c.sets.flatMap((s,k)=>{
 const n=s.holes.length,part=(from,to,text)=>({k,holes:s.holes.slice(from,to),text:[c.sets.length>1&&s.name,text].filter(Boolean).join(', '),full:to-from>9}),span=(a,b)=>`holes ${s.holes[a].n}\u2013${s.holes[b-1].n}`;
 return!n?[]:n>9?[part(0,n,`all ${n} holes`),part(0,9,span(0,9)),part(9,n,span(9,n))]:[part(0,n,`${n===9?'all ':''}${n} holes`)]});
const upper=s=>s[0].toUpperCase()+s.slice(1);
// Yards from the tees played. Sets of holes on one course can have different tees; where these have no match, the yards stay empty.
function yards(c,k,h,tee){
 const d=c.tees?.[k];if(!d||!tee)return h.yds;
 let i=d.tees.findIndex(t=>t.id===tee.id);if(i<0)i=d.tees.findIndex(t=>t.name===tee.name);
 return i<0?null:d.holes[h.n]?.[i]?.[0]??null;
}
const teesOf=(c,k)=>c.tees?.[k]?.tees||[];

// ---- Course and slope ratings ----
// Each round keeps a copy of the ratings of the tees played, so a later change to them does not change an old round. Whose ratings to use is asked once and then remembered.
const okCr=n=>n>=25&&n<=90,okSlope=n=>n>=55&&n<=155,whose=()=>{try{return localStorage.getItem('rated')||''}catch{return''}};
const asRating=(t,who)=>t?.[who]?{who,cr:t[who][0],slope:t[who][1]}:null;
// Rows that pick a rating: the tees' own, or typed. draw(tees, rating) shows them for some tees: without a rating the usual one, and null for none. get() is the rating, or undefined while the typed one is not right.
function ratingRows(changed=()=>{}){
 const pick=el('select'),cr=el('input',{type:'text',inputMode:'decimal',maxLength:5,placeholder:'72.4',autocomplete:'off'}),slope=el('input',{type:'text',inputMode:'numeric',maxLength:3,placeholder:'128',autocomplete:'off'});
 const own=el('div',{className:'pair'},field('Course',cr),field('Slope',slope)),row=field('Rating',pick);let tees=null;
 const bad=()=>pick.value==='own'&&!(okCr(+cr.value)&&okSlope(+slope.value))&&(cr.value.trim()||slope.value.trim());
 const get=()=>pick.value==='own'?bad()?undefined:cr.value.trim()?{who:'own',cr:+cr.value,slope:+slope.value}:null:asRating(tees,pick.value);
 const turned=()=>{own.hidden=pick.value!=='own';for(const[e,ok]of[[cr,okCr],[slope,okSlope]])e.setAttribute('aria-invalid',e.value.trim()!==''&&!ok(+e.value))};
 pick.onchange=()=>{if(['men','women'].includes(pick.value))try{localStorage.setItem('rated',pick.value)}catch{}turned();if(pick.value==='own')cr.focus();changed()};cr.oninput=slope.oninput=()=>{turned();changed()};
 return{rows:[row,own],get,draw(t,r){
  tees=t;const l=[['men','Men\u2019s'],['women','Women\u2019s']].filter(([k])=>t?.[k]).map(([k,n])=>[k,`${n}, ${t[k][0]} / ${t[k][1]}`]);
  choice(pick,[['','Not set'],...l,['own','Type them in']],r===null?'':r?r.who==='own'||!l.some(([k])=>k===r.who)?'own':r.who:l.some(([k])=>k===whose())?whose():'');
  cr.value=pick.value==='own'&&r?r.cr:'';slope.value=pick.value==='own'&&r?r.slope:'';turned();
 }};
}

// ---- The window ----
const box=el('dialog',{id:'rounds'});box.setAttribute('aria-labelledby','rounds-title');document.body.append(box);
box.addEventListener('click',e=>{if(e.target===box)box.close()});
let line=null,trip=0,shown=false; // shown: the round opened last is still being looked at, here or on the map
const tell=(text='',again)=>{if(!line?.isConnected)return;line.replaceChildren(text,...(again?[' ',el('button',{type:'button',className:'link',textContent:again.text,onclick:again.run})]:[]))};
function show(title,body,foot){
 trip++;line=el('p',{className:'say'});line.setAttribute('role','status');
 const head=el('h2',{id:'rounds-title',textContent:title,tabIndex:-1});
 box.dataset.at='';box.replaceChildren(head,...body,el('div',{className:'rounds-foot'},line,...foot));box.scrollTop=0;if(!box.open)box.showModal();head.focus();
}

async function list(){
 const me=++trip;let all;shown=false;
 try{all=await mineHere()}catch(e){console.warn(e);if(me===trip)show('My rounds',[el('p',{textContent:'Your rounds could not be read. This browser is not letting the site store anything.'})],[button('Close',()=>box.close())]);return}
 if(me!==trip)return;
 all.sort((a,b)=>b.played.localeCompare(a.played)||b.at-a.at);
 const row=r=>{const s=result(r),bad=r.holes.filter(wrong),n=r.holes.length,to=toPar(s.to);
  return el('li',{},el('button',{type:'button',onclick:()=>card(r)},el('span',{},el('b',{textContent:r.name}),el('small',{textContent:[day(r.played),r.done===false&&'being played',r.practice&&'practice',r.test&&'test data',r.tee&&r.tee.name+' tees',s.typed||s.played===n?`${n} holes`:s.played?`${s.played} of ${n} holes scored`:'no scores yet',s.allPutts&&`${s.putts} putts`,bad.length&&`check hole ${bad.map(h=>h.n).join(', ')}`].filter(Boolean).join(', ')})),
   el('span',{className:'total'},el('b',{className:'num',textContent:s.any?s.score:'\u2013'}),el('small',{textContent:to}))))};
 const brief=golfHandicap.brief(all),handicap=el('button',{type:'button',className:'handicap-row',onclick:()=>golfHandicap.open()},el('span',{},el('b',{textContent:'Handicap'}),el('small',{textContent:brief?tiers.on.estimate&&brief[1]==='estimate'?'Estimated, not official':'Official':tiers.on.estimate?'Your official number, and an estimate from your rounds':'Your official number over time'})),el('b',{className:'num',textContent:brief?brief[0]:''}));
 const going=all.find(r=>r.done===false),start=going?button(`Continue at ${going.name}`,()=>{box.close();golfLive.resume(going)},'main across'):button('Start a round',()=>{if(tiers.roundsFull(all.length))box.close();else add(null,'',true)},'across');
 const averages=el('button',{type:'button',className:'handicap-row',onclick:()=>{if(tiers.clubs)golfStats.open();else{box.close();tiers.seePro()}}},el('span',{},el('b',{textContent:'Averages'}),el('small',{textContent:tiers.clubs?'Scores, putts, greens, fairways and club distances':'Scores, putts and club distances, with Pro'})));
 const clubs=el('button',{type:'button',className:'handicap-row',onclick:()=>golfClubs.open()},el('span',{},el('b',{textContent:'Your clubs'}),el('small',{textContent:tiers.clubs?'Every shot with each club, and how close it ends to your target':'How far and how straight each club goes, with Pro'})));
 show('My rounds',[start,handicap,...(all.length?[averages,clubs]:[]),all.length?el('ul',{className:'rounds-list'},...all.map(row)):el('p',{textContent:'Add a round you have played, hole by hole or just the total.'}),el('p',{className:'soft kept-in',textContent:sync.say()}),...(tiers.on.tests?[testRow(all)]:[])],
  [button('Close',()=>box.close()),button('Add a past round',()=>{if(tiers.roundsFull(all.length))box.close();else add()},'main')]);box.dataset.at='list';
}
// Made-up rounds, to try everything with. See testrounds.js.
function testRow(all){
 const made=all.filter(r=>r.test);
 const go=made.length?async()=>{b.disabled=true;await writing;for(const r of made)await drop(r);await list();tell(`${made.length} test rounds removed.`)}
  :async()=>{if(cloud&&!tiers.trying&&!tiers.user){tell('Sign in first, so that the test rounds go to your account.');return}if(!tiers.clubs){box.close();tiers.seePro();return}
   b.disabled=true;try{const l=await golfTests.make(tell,undefined,all);for(const r of l)await save(r);if(failed)return;sync.soon(0);await list();tell(`${l.length} test rounds added, with your own clubs.`)}catch(e){console.warn(e);b.disabled=false;tell('The test rounds could not be made. Check your connection.')}};
 const b=button(made.length?`Remove ${made.length} test rounds`:'Add 20 test rounds',go);b.classList.add('across');return b;
}
addEventListener('rounds-synced',()=>{const e=box.querySelector('.kept-in');if(e)e.textContent=sync.say()});

// ---- A new past round ----
const field=(name,input)=>el('label',{},el('span',{textContent:name}),input);
const choice=(input,items,value)=>{input.replaceChildren(...items.map(([value,textContent])=>el('option',{value,textContent})));input.value=value;if(input.selectedIndex<0)input.selectedIndex=0};
let quick=false; // the last round added had only a total
const OTHER='other';
function add(kept,note,live){ // live: a round that starts now. kept: what stays filled in for the next of several rounds
 const course=el('select'),date=el('input',{type:'date',max:today(),min:'1950-01-01',value:kept?.date||today(),required:true}),first=el('select'),then=el('select'),tee=el('select'),now=app.at();
 const name=el('input',{type:'text',maxLength:60,autocomplete:'off',value:kept?.name||''}),par=el('input',{type:'text',inputMode:'numeric',maxLength:2,autocomplete:'off'}),total=el('input',{type:'text',inputMode:'numeric',maxLength:3,autocomplete:'off'}),known=el('datalist',{id:'rounds-known'});name.setAttribute('list','rounds-known');
 const teeRow=field('Tees',tee),thenRow=field('Then',then),nameRow=field('Name',name),parRow=field('Par',par),totalRow=field('Total',total),ratings=ratingRows();let c=null,all=[],turn=0,before=[];
 const way=el('div',{className:'seg'},...[[false,'Hole by hole'],[true,'Just the total']].map(([v,textContent])=>el('button',{type:'button',textContent,onclick:()=>{quick=v;drawWay()}})));way.setAttribute('role','group');way.setAttribute('aria-label','How to enter the score');
 const more=button('Save, add more',()=>make(true)),go=button('',()=>make(false),'main'),other=()=>course.value===OTHER;
 const auto=el('input',{type:'checkbox',disabled:!tiers.auto}),autoRow=el('label',{className:'tick'},auto,el('span',{},'Find my shots automatically',el('small',{textContent:tiers.auto?'Being tested. Your location is read all the time and the screen stays on, which uses a lot of battery. Check the shots afterwards.':'Part of Pro.'}))),place=el('p',{className:'soft'}),howSay=el('p',{className:'soft'}),how=el('div',{className:'seg how'},...[[false,'Practice'],[true,'Rules of Golf']].map(([v,textContent])=>el('button',{type:'button',textContent,onclick:()=>{rules=v;drawHow()}})));let rules=false;try{rules=localStorage.getItem('rulesRound')==='1'}catch{}
 how.setAttribute('role','group');how.setAttribute('aria-label','Kind of round');
 const drawHow=()=>{[...how.children].forEach((b,i)=>b.setAttribute('aria-pressed',rules===!!i));howSay.textContent=rules?'Distances and your saved plans stay on. Slopes, heights, the rendered view and club suggestions are off, because Rule 4.3a doesn\u2019t allow them during a round.':`Every planning feature is on: terrain, heights, the rendered view, 3D, \u201cplays like\u201d and clubs. The Rules of Golf don\u2019t allow all of these.${tiers.terrain?'':' Terrain and clubs need Pro, except on a course\u2019s free holes.'}`};drawHow();
 if(live)quick=false;(auto.onchange=()=>{place.textContent=auto.checked?'The places of your shots are kept with the round. Where you walked stays on this device and is deleted when you finish the round.':'Your location is only read when you press a button for it. The places of your shots are kept with the round.'})();
 const drawWay=()=>{[...way.children].forEach((b,i)=>b.setAttribute('aria-pressed',quick===!!i));totalRow.hidden=more.hidden=!quick;parRow.hidden=!quick||!other();go.textContent=live?'Start':quick?'Save':'Fill in the scorecard'};
 const courses=app.list();choice(course,[...courses.map(c=>[c.id,c.name]),...(live?[]:[[OTHER,'A course that isn\u2019t listed']])],kept?.course||(courses.some(c=>c.id===now?.id)?now.id:courses[0].id));
 const count=()=>+first.value,oneSet=()=>{const p=all[first.value],q=!thenRow.hidden&&then.value!==''?all[then.value]:null;return p&&(!q||q.k===p.k)};
 const theTee=()=>{const p=all[first.value];return p&&c&&teesOf(c,p.k).find(t=>t.id===tee.value)};
 const drawRating=r=>ratings.draw(oneSet()?theTee():null,r);
 const drawThen=()=>{const p=all[first.value];thenRow.hidden=!p||p.full||all.length<2&&p.holes.length!==9;choice(then,[['','Nothing more'],...all.map((p,i)=>[i,upper(p.text)]).filter(([i])=>!all[i].full)],'')};
 const drawTees=()=>{const p=all[first.value],l=p?teesOf(c,p.k):[];teeRow.hidden=!l.length;choice(tee,l.map(t=>[t.id,`${t.name}, ${t.yds.toLocaleString('en-US')} yds`]),kept?.tee||(l.some(t=>t.id===tee.value)?tee.value:p?app.tee(c,p.k):''));drawRating(kept?.rating)};
 // A course typed before comes back with its par and ratings.
 const recall=()=>{const r=before.find(r=>r.name.toLowerCase()===name.value.trim().toLowerCase()&&r.holes.length===count());if(r){if(r.par)par.value=r.par;if(r.rating)ratings.draw(null,r.rating)}};
 async function load(){
  const me=++turn;go.disabled=more.disabled=true;tell();nameRow.hidden=!other();
  if(other()){c=null;all=[];thenRow.hidden=teeRow.hidden=true;choice(first,[[18,'18 holes'],[9,'9 holes']],kept?.first||18);par.value=kept?.par||(count()===9?36:72);ratings.draw(null,kept?.rating)}
  else{
   try{const got=await app.load(course.value);if(me!==turn)return;c=got}catch{if(me===turn)tell('This course did not load. Check your connection.',{text:'Try again',run:load});return}
   all=parts(c);const here=now?.id===c.id?all.findIndex(p=>p.k===now.set):0;choice(first,all.map((p,i)=>[i,upper(p.text)]),kept?.first??Math.max(0,here));drawThen();if(kept?.then)then.value=kept.then;drawTees()}
  kept=null;drawWay();go.disabled=more.disabled=false;
 }
 course.onchange=()=>{load();if(other())name.focus()};first.onchange=()=>{if(other()){par.value=count()===9?36:72;recall()}else{drawThen();drawTees()}};then.onchange=()=>drawRating();tee.onchange=()=>drawRating();name.onchange=recall;
 const no=(text,e)=>{tell(text);e.focus()};
 async function make(another){
  if(!realDay(date.value))return no('Pick the day you played. It can\u2019t be in the future.',date);
  const called=name.value.trim();if(other()&&!called)return no('Type the name of the course.',name);
  const l=all[first.value],t=theTee(),teeUsed=t?{id:t.id,name:t.name}:null,used=l?[l,...(!thenRow.hidden&&then.value!==''?[all[then.value]]:[])]:[];
  const holes=l?used.flatMap(p=>p.holes.map(h=>({k:p.k,n:h.n,par:h.par||null,yds:yards(c,p.k,h,teeUsed),hcp:h.hcp||null}))):Array.from({length:count()},(_,i)=>({k:0,n:i+1,par:null,yds:null,hcp:null}));
  const sum=+total.value,low=holes.length*2,high=holes.length*MAX.score;if(quick&&!(Number.isInteger(sum)&&sum>=low&&sum<=high))return no(`Type the total score, ${low} to ${high}.`,total);
  const p=+par.value,parOk=Number.isInteger(p)&&p>=holes.length*3&&p<=holes.length*5;if(quick&&other()&&par.value.trim()&&!parOk)return no(`Par for ${holes.length} holes is ${holes.length*3} to ${holes.length*5}.`,par);
  const rating=ratings.get();if(rating===undefined)return no('The course rating is a number like 72.4, and the slope is 55 to 155. Leave both empty if you don\u2019t have them.',ratings.rows[1].querySelector('[aria-invalid=true],input'));
  const r={v:1,id:crypto.randomUUID(),course:c?.id||null,name:c?.name||called,played:date.value,tee:teeUsed,mode:live?'manual':'past',done:!live,...(live?rules?{rules:true}:{practice:true}:{}),...(live&&auto.checked?{mode:'auto'}:{}),at:Date.now(),total:quick?sum:null,par:quick&&other()&&parOk?p:null,rating,
   holes:holes.map(h=>({...h,score:null,putts:null,pen:0,shots:[],at:0}))};
  if(live){try{localStorage.setItem('rulesRound',rules?'1':'0')}catch{}await save(r);if(failed)return;box.close();golfLive.start(r);return}
  if(!quick){card(r,'',true);save(r);return}
  const stay={course:course.value,date:date.value,first:first.value,then:then.value,tee:tee.value,name:called,par:par.value,rating};go.disabled=more.disabled=true;await save(r);if(failed)return go.disabled=more.disabled=false;
  if(!another)return list();
  const n=(await mineHere()).length;if(tiers.roundsFull(n)){box.close();return}
  add(stay,`Saved ${r.total} at ${r.name}, ${day(r.played)}.`);
 }
 total.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();make(true)}};
 const dateRow=field('Date',date);if(live)way.hidden=dateRow.hidden=true;
 show(live?'Start a round':'Add a past round',[way,el('div',{className:'rounds-form'},field('Course',course),nameRow,known,dateRow,field('Holes',first),thenRow,teeRow,totalRow,parRow,...ratings.rows),...(live?[how,howSay,...(tiers.on.auto?[autoRow]:[]),place]:[])],[button('Back',list),more,go]);
 const fresh=!!kept;load();if(note){tell(note)}if(fresh)date.focus();
 mineHere().then(l=>{before=l.filter(r=>!r.course).sort((a,b)=>b.at-a.at);known.replaceChildren(...[...new Set(before.map(r=>r.name))].map(value=>el('option',{value})))},()=>{});
}

// ---- The scorecard ----
function card(r,note,fresh){
 current=r;shown=true;
 const nines=r.holes.length>9?[r.holes.slice(0,9),r.holes.slice(9)]:[r.holes],rows=new Map(),several=new Set(r.holes.map(h=>h.k)).size>1||new Set(r.holes.map(h=>h.k+'/'+h.n)).size<r.holes.length;
 const boxes=[]; // the inputs by column, to go down one
 const touched=h=>{h.at=Date.now();draw();save(r)};
 const cell=(h,i,key,name)=>{
  const e=el('input',{type:'text',inputMode:'numeric',maxLength:2,autocomplete:'off',value:key==='pen'?h.pen||'':h[key]??''});e.setAttribute('aria-label',`${several?`Hole ${i+1} of the round, number `:'Hole '}${h.n}, ${name}`);
  let was=e.value;(boxes[key]??=[])[i]=e;e.onfocus=()=>{was=e.value;e.select()};
  e.oninput=()=>{
   const t=e.value.trim(),n=+t,ok=t===''||/^\d+$/.test(t)&&n<=MAX[key]&&(key!=='score'||n>0);e.dataset.bad=ok?'':'1';
   if(!ok){draw();return}
   h[key]=t===''?key==='pen'?0:null:n;if(key==='score')h.auto=false;else{tally(h);if(h.auto&&boxes.score[i])boxes.score[i].value=h.score??''}touched(h);
   // The next hole's box, once a new number can't get any longer. A 1 could still become 10. A number that is being corrected stays put.
   if(was===''&&t.length===1&&(n>1||key!=='score')&&key!=='pen')boxes[key][i+1]?.focus();
  };
  e.onkeydown=x=>{const d={ArrowDown:1,Enter:1,ArrowUp:-1}[x.key];if(d){x.preventDefault();boxes[key][i+d]?.focus()}};
  return el('td',{},e)};
 const facts=h=>[h.par&&`Par ${h.par}`,h.yds&&`${h.yds} yds`].filter(Boolean).join('\n');
 const line=(h,i)=>{
  const what=el('small',{textContent:facts(h)}),open=el('button',{type:'button',disabled:!r.course,onclick:()=>{box.close();golfShots.open(r,i)}},el('b',{className:'num',textContent:h.n}),what),head=el('th',{scope:'row'},open);
  open.setAttribute('aria-label',!r.course?`Hole ${h.n}`:`Hole ${h.n}, ${h.shots.length?`${h.shots.length} shots on the map`:'add shots on the map'}`);if(h.shots.length){const n=h.shots.filter(s=>s.guess||s.guessClub).length;what.append(el('em',{textContent:`\n${h.shots.length} ${h.shots.length===1?'shot':'shots'}${n?`, check ${n}`:''}`}))}
  if(!h.par||h.ownPar){ // no par on the map: the player can say
   const s=el('select');s.setAttribute('aria-label',`Hole ${h.n}, par`);choice(s,[['','Par ?'],...[3,4,5,6].map(p=>[p,'Par '+p])],h.par||'');s.onchange=()=>{h.par=+s.value||null;h.ownPar=true;touched(h)};
   what.textContent=h.yds?h.yds+' yds':'';head.append(s)}
  const mark=el('td',{className:'mark'}),tr=el('tr',{},head,cell(h,i,'score','score'),mark,cell(h,i,'putts','putts'),cell(h,i,'pen','penalty strokes'));rows.set(h,{tr,mark});return tr};
 const totals=[],total=(name,holes)=>{const e={score:el('td',{className:'num'}),to:el('td'),putts:el('td',{className:'num'}),pen:el('td',{className:'num'}),sub:el('small')};totals.push([e,holes]);return el('tr',{className:'sum'},el('th',{scope:'row'},el('b',{textContent:name}),e.sub),e.score,e.to,e.putts,e.pen)};
 const body=el('tbody');let i=0;nines.forEach((l,k)=>{body.append(...l.map(h=>line(h,i++)));if(nines.length>1)body.append(total(k?'In':'Out',l))});body.append(total('Total',r.holes));
 function draw(){
  for(const[e,l]of totals){const s=sums(l);e.score.textContent=s.played?s.score:'';e.to.textContent=toPar(s.to);e.putts.textContent=s.putts??'';e.pen.textContent=s.pen||'';e.sub.textContent=[s.par&&l.every(h=>h.par)&&`Par ${s.par}`,s.yds&&`${s.yds.toLocaleString('en-US')} yds`].filter(Boolean).join('\n')}
  for(const[h,{tr,mark}]of rows){const n=h.score!=null&&h.par?h.score-h.par:null;mark.textContent=toPar(n);mark.dataset.to=n===null?'':n<0?'under':n>0?'over':'par';
   const bad=wrong(h);for(const e of tr.querySelectorAll('input'))e.setAttribute('aria-invalid',!!e.dataset.bad||bad&&e.value!=='')}
  const far=Object.entries(boxes).flatMap(([key,l])=>l.map((e,i)=>e.dataset.bad&&`Hole ${r.holes[i].n}: ${key==='score'?`the score has to be 1 to ${MAX.score}`:key==='putts'?`putts go up to ${MAX.putts}`:`penalty strokes go up to ${MAX.pen}`}.`)).find(Boolean),h=r.holes.find(wrong);
  drawTotal();warn.textContent=far||(h?`Hole ${h.n}: the putts and penalties leave no other stroke in a score of ${h.score}.`:'');
 }
 const warn=el('p',{className:'warn'});warn.setAttribute('role','status');
 const date=el('input',{type:'date',max:today(),min:'1950-01-01',value:r.played}),tee=el('select'),teeRow=field('Tees',tee);teeRow.hidden=true;
 date.onchange=()=>{if(realDay(date.value)){r.played=date.value;save(r)}else{date.value=r.played;tell('The day can\u2019t be in the future.')}};
 // A round with only a total shows its scorecard when it is asked for. The total counts until every hole has a score.
 const whole=el('input',{type:'text',inputMode:'numeric',maxLength:3,autocomplete:'off',value:r.total??''}),par=el('input',{type:'text',inputMode:'numeric',maxLength:2,autocomplete:'off',value:r.par??''}),totalRow=field('Total',whole),parRow=field('Par',par),n=r.holes.length,only=r.total!=null&&!sums(r.holes).played;
 const number=(e,lo,hi,set)=>{e.oninput=()=>{const t=e.value.trim(),ok=t===''||/^\d+$/.test(t)&&+t>=lo&&+t<=hi;e.setAttribute('aria-invalid',!ok);if(ok){set(t===''?null:+t);r.at=Date.now();drawTotal();save(r)}}};
 number(whole,n*2,n*MAX.score,v=>{r.total=v});number(par,n*3,n*5,v=>{r.par=v});
 const totalSay=el('p',{className:'soft'}),holes=el('div'),all=button('Fill in each hole',()=>{holes.hidden=false;all.hidden=true;boxes.score[0].focus()});holes.hidden=only;all.hidden=!only;
 function drawTotal(){const s=result(r);totalRow.hidden=!only&&r.total==null;parRow.hidden=!!r.course||r.holes.every(h=>h.par);totalSay.textContent=r.total==null?'':s.typed?[s.to!=null&&`${r.total} is ${s.to===0?'even par':`${Math.abs(s.to)} ${s.to>0?'over':'under'} par`}.`,s.played&&'This total counts until every hole has a score.'].filter(Boolean).join(' '):s.score!==r.total?`The holes add up to ${s.score}, so that counts instead of ${r.total}.`:''}
 const ratings=ratingRows(()=>{const v=ratings.get();if(v!==undefined){r.rating=v;save(r)}});ratings.draw(null,r.rating||null);
 const table=el('table',{},el('thead',{},el('tr',{},...[r.course?'Shots':'Hole','Score','','Putts','Pen.'].map(t=>el(t?'th':'td',{textContent:t,...(t?{scope:'col'}:{})})))),body);
 show(r.name,[el('div',{className:'rounds-form two'},field('Date',date),teeRow,totalRow,parRow,...ratings.rows),totalSay,all,holes],[
  button('Delete',async()=>{try{await writing;shown=false;if(golfLive.is(r)||r.done===false)golfLive.stop();await drop(r)}catch(e){console.warn(e);tell('The round could not be deleted.');return}await list();tell('Round deleted.',{text:'Undo',run:async()=>{await save(r);list()}})},'danger'),...(r.done===false&&golfLive.track&&golfLive.is(r)?[button('Save track',golfLive.saveTrack)]:[]),...(r.done===false?[button('Map',()=>{box.close();golfLive.resume(r)}),button('Finish round',()=>golfLive.finish(r),'main')]:[button('Done',list,'main')])]);
 holes.append(...(r.course?[el('p',{className:'soft',textContent:'Press a hole number to put its shots on the map.'})]:[]),table,warn);draw();box.dataset.at=r.id;if(note)tell(note);if(fresh)boxes.score[0].focus();
 if(!r.course)return;
 const me=trip,oneSet=r.holes.every(h=>h.k===r.holes[0].k);app.load(r.course).then(c=>{ // the tees can only be changed while the course's file is there
  if(me!==trip)return;const l=teesOf(c,r.holes[0].k),rate=()=>ratings.draw(oneSet?l.find(t=>t.id===r.tee?.id):null,r.rating||null);rate();if(!l.length)return;
  choice(tee,[...(r.tee&&!l.some(t=>t.id===r.tee.id)?[[r.tee.id,r.tee.name]]:[]),...l.map(t=>[t.id,t.name])],r.tee?.id);teeRow.hidden=false;
  tee.onchange=()=>{const t=l.find(t=>t.id===tee.value);if(!t)return;r.tee={id:t.id,name:t.name};if(oneSet&&r.rating?.who!=='own')r.rating=asRating(t,r.rating?.who);rate();
   for(const h of r.holes){const m=c.sets[h.k]?.holes.find(x=>x.n===h.n);if(!m)continue;h.yds=yards(c,h.k,m,r.tee);rows.get(h).tr.querySelector('small').firstChild.data=h.ownPar||!h.par?h.yds?h.yds+' yds':'':facts(h)}
   draw();save(r)};
 },()=>{});
}
// Gives rounds without a rating the one of their tees, for men or for women. Returns how many got one.
async function fill(rounds,who){
 let n=0;for(const r of rounds)try{const c=await app.load(r.course),k=r.holes[0].k,g=r.holes.every(h=>h.k===k)&&asRating(teesOf(c,k).find(t=>t.id===r.tee?.id),who);if(g){r.rating=g;await save(r);n++}}catch{}
 return n;
}
const kit={el,button,field,day,today,show,tell,list,fill,rounds:mineHere}; // for handicap.js
window.golfRounds={open:()=>{sync.soon(0);return list()},sync:sync.sync,kept:mineHere,card,result,kit,save,tally,get saving(){return!!writing}}; // saving: for the site checks
}
