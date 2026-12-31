// My rounds: the list of rounds and the scorecard. app.js loads this file the first time the window is opened, so it costs other visitors nothing.
//
// A round is one record in this browser: {v,id,course,name,played,tee,mode,done,at,holes}. played: the day, as 2027-05-31. tee: {id,name} or null. mode: how it was entered.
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
 const r=indexedDB.open(NAME,1);r.onupgradeneeded=()=>r.result.createObjectStore('rounds',{keyPath:'id'});r.onerror=()=>fail(r.error);
 r.onsuccess=()=>{const d=r.result;d.onversionchange=()=>{d.close();opened=null};d.onclose=()=>{opened=null};done(d)};
}).catch(e=>{opened=null;throw e});
const run=async(mode,what)=>{const t=(await db()).transaction('rounds',mode),r=what(t.objectStore('rounds'));return new Promise((done,fail)=>{t.oncomplete=()=>done(r.result);t.onabort=t.onerror=()=>fail(t.error)})};
const tab=()=>JSON.parse(localStorage.getItem('rounds'))||{},keep=change=>{const all=tab();change(all);localStorage.setItem('rounds',JSON.stringify(all))};
const store=tiers.trying?{all:async()=>Object.values(tab()),put:async r=>keep(a=>{a[r.id]=r}),remove:async id=>keep(a=>{delete a[id]})}
 :{all:()=>run('readonly',s=>s.getAll()),put:r=>run('readwrite',s=>s.put(r)),remove:id=>run('readwrite',s=>s.delete(id))};
// Typing changes a round many times a second, so while one write is going only the newest state of each round waits for the next.
let asked=false,writing=null;
const waiting=new Map();
function save(r){r.at=Date.now();waiting.set(r.id,r);return writing??=write().finally(()=>{writing=null})}
async function write(){
 while(waiting.size){
  const[id,r]=waiting.entries().next().value;waiting.delete(id);
  try{await store.put(r);if(!asked){asked=true;navigator.storage?.persist?.().catch(()=>{})}tell()} // asks the browser not to clear this when it runs low on room
  catch(e){console.warn('A round was not saved.',e);tell('This round is not saved. This browser is not letting the site store anything.')}
 }
}

// ---- Counting ----
function sums(holes){
 const played=holes.filter(h=>h.score!=null),add=(l,f)=>l.reduce((n,h)=>n+(f(h)||0),0);
 return{played:played.length,score:add(played,h=>h.score),par:add(holes,h=>h.par),to:played.length&&played.every(h=>h.par)?add(played,h=>h.score-h.par):null,
  putts:holes.some(h=>h.putts!=null)?add(holes,h=>h.putts):null,allPutts:played.length>0&&played.every(h=>h.putts!=null),pen:add(holes,h=>h.pen),yds:holes.every(h=>h.yds)?add(holes,h=>h.yds):null};
}
// The score of a hole that is counted from its shots. Without the putts it isn't finished.
const tally=h=>{if(h.auto)h.score=h.putts==null?null:h.shots.length+h.putts+h.pen};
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

// ---- The window ----
const box=el('dialog',{id:'rounds'});box.setAttribute('aria-labelledby','rounds-title');document.body.append(box);
box.addEventListener('click',e=>{if(e.target===box)box.close()});
let line=null,trip=0;
const tell=(text='',again)=>{if(!line?.isConnected)return;line.replaceChildren(text,...(again?[' ',el('button',{type:'button',className:'link',textContent:again.text,onclick:again.run})]:[]))};
function show(title,body,foot){
 trip++;line=el('p',{className:'say'});line.setAttribute('role','status');
 const head=el('h2',{id:'rounds-title',textContent:title,tabIndex:-1});
 box.replaceChildren(head,...body,el('div',{className:'rounds-foot'},line,...foot));box.scrollTop=0;if(!box.open)box.showModal();head.focus();
}

async function list(){
 const me=++trip;let all;await writing;
 try{all=await store.all()}catch(e){console.warn(e);if(me===trip)show('My rounds',[el('p',{textContent:'Your rounds could not be read. This browser is not letting the site store anything.'})],[button('Close',()=>box.close())]);return}
 if(me!==trip)return;
 all.sort((a,b)=>b.played.localeCompare(a.played)||b.at-a.at);
 const row=r=>{const s=sums(r.holes),bad=r.holes.filter(wrong),n=r.holes.length,to=toPar(s.to);
  return el('li',{},el('button',{type:'button',onclick:()=>card(r)},el('span',{},el('b',{textContent:r.name}),el('small',{textContent:[day(r.played),r.tee&&r.tee.name+' tees',s.played===n?`${n} holes`:s.played?`${s.played} of ${n} holes scored`:'no scores yet',s.allPutts&&`${s.putts} putts`,bad.length&&`check hole ${bad.map(h=>h.n).join(', ')}`].filter(Boolean).join(', ')})),
   el('span',{className:'total'},el('b',{className:'num',textContent:s.played?s.score:'\u2013'}),el('small',{textContent:to}))))};
 show('My rounds',[all.length?el('ul',{className:'rounds-list'},...all.map(row)):el('p',{textContent:'Add a round you have played, from the scorecard or from memory. Only the scores are needed.'}),el('p',{className:'soft',textContent:'Rounds are saved in this browser.'})],
  [button('Close',()=>box.close()),button('Add a past round',()=>{if(tiers.roundsFull(all.length))box.close();else add()},'main')]);
}

// ---- A new past round ----
const field=(name,input)=>el('label',{},el('span',{textContent:name}),input);
const choice=(input,items,value)=>{input.replaceChildren(...items.map(([value,textContent])=>el('option',{value,textContent})));input.value=value;if(input.selectedIndex<0)input.selectedIndex=0};
function add(){
 const course=el('select'),date=el('input',{type:'date',max:today(),min:'1950-01-01',value:today(),required:true}),first=el('select'),then=el('select'),tee=el('select'),now=app.at();
 const teeRow=field('Tees',tee),thenRow=field('Then',then),go=button('Fill in the scorecard',make,'main');let c=null,all=[],turn=0;
 const courses=app.list();choice(course,courses.map(c=>[c.id,c.name]),courses.some(c=>c.id===now?.id)?now.id:courses[0].id);
 const drawThen=()=>{const p=all[first.value];thenRow.hidden=!p||p.full||all.length<2&&p.holes.length!==9;choice(then,[['','Nothing more'],...all.map((p,i)=>[i,upper(p.text)]).filter(([i])=>!all[i].full)],'')};
 const drawTees=()=>{const p=all[first.value],l=p?teesOf(c,p.k):[];teeRow.hidden=!l.length;choice(tee,l.map(t=>[t.id,`${t.name}, ${t.yds.toLocaleString('en-US')} yds`]),l.some(t=>t.id===tee.value)?tee.value:p?app.tee(c,p.k):'')};
 async function load(){
  const me=++turn;go.disabled=true;tell();
  try{const got=await app.load(course.value);if(me!==turn)return;c=got}catch{if(me===turn)tell('This course did not load. Check your connection.',{text:'Try again',run:load});return}
  all=parts(c);const here=now?.id===c.id?all.findIndex(p=>p.k===now.set):0;choice(first,all.map((p,i)=>[i,upper(p.text)]),Math.max(0,here));drawThen();drawTees();go.disabled=false;
 }
 course.onchange=load;first.onchange=()=>{drawThen();drawTees()};
 async function make(){
  if(!realDay(date.value)){tell('Pick the day you played. It can\u2019t be in the future.');date.focus();return}
  const l=all[first.value],t=teesOf(c,l.k).find(t=>t.id===tee.value),teeUsed=t?{id:t.id,name:t.name}:null,used=[l,...(!thenRow.hidden&&then.value!==''?[all[then.value]]:[])];
  const r={v:1,id:crypto.randomUUID(),course:c.id,name:c.name,played:date.value,tee:teeUsed,mode:'past',done:true,at:Date.now(),
   holes:used.flatMap(p=>p.holes.map(h=>({k:p.k,n:h.n,par:h.par||null,yds:yards(c,p.k,h,teeUsed),hcp:h.hcp||null,score:null,putts:null,pen:0,shots:[],at:0})))};
  card(r,'',true);save(r);
 }
 show('Add a past round',[el('div',{className:'rounds-form'},field('Course',course),field('Date',date),field('Holes',first),thenRow,teeRow)],[button('Back',list),go]);load();
}

// ---- The scorecard ----
function card(r,note,fresh){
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
  const what=el('small',{textContent:facts(h)}),open=el('button',{type:'button',onclick:()=>{box.close();golfShots.open(r,i)}},el('b',{className:'num',textContent:h.n}),what),head=el('th',{scope:'row'},open);
  open.setAttribute('aria-label',`Hole ${h.n}, ${h.shots.length?`${h.shots.length} shots on the map`:'add shots on the map'}`);if(h.shots.length)what.append(el('em',{textContent:`\n${h.shots.length} ${h.shots.length===1?'shot':'shots'}`}));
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
  warn.textContent=far||(h?`Hole ${h.n}: the putts and penalties leave no other stroke in a score of ${h.score}.`:'');
 }
 const warn=el('p',{className:'warn'});warn.setAttribute('role','status');
 const date=el('input',{type:'date',max:today(),min:'1950-01-01',value:r.played}),tee=el('select'),teeRow=field('Tees',tee);teeRow.hidden=true;
 date.onchange=()=>{if(realDay(date.value)){r.played=date.value;save(r)}else{date.value=r.played;tell('The day can\u2019t be in the future.')}};
 const table=el('table',{},el('thead',{},el('tr',{},...['Shots','Score','','Putts','Pen.'].map(t=>el(t?'th':'td',{textContent:t,...(t?{scope:'col'}:{})})))),body);
 show(r.name,[el('div',{className:'rounds-form two'},field('Date',date),teeRow),el('p',{className:'soft',textContent:'Press a hole number to put its shots on the map.'}),table,warn],[
  button('Delete',async()=>{try{await writing;await store.remove(r.id)}catch(e){console.warn(e);tell('The round could not be deleted.');return}await list();tell('Round deleted.',{text:'Undo',run:async()=>{await save(r);list()}})},'danger'),button('Done',list,'main')]);
 draw();if(note)tell(note);if(fresh)boxes.score[0].focus();
 const me=trip;app.load(r.course).then(c=>{ // the tees can only be changed while the course's file is there
  if(me!==trip)return;const l=teesOf(c,r.holes[0].k);if(!l.length)return;
  choice(tee,[...(r.tee&&!l.some(t=>t.id===r.tee.id)?[[r.tee.id,r.tee.name]]:[]),...l.map(t=>[t.id,t.name])],r.tee?.id);teeRow.hidden=false;
  tee.onchange=()=>{const t=l.find(t=>t.id===tee.value);if(!t)return;r.tee={id:t.id,name:t.name};
   for(const h of r.holes){const m=c.sets[h.k]?.holes.find(x=>x.n===h.n);if(!m)continue;h.yds=yards(c,h.k,m,r.tee);rows.get(h).tr.querySelector('small').firstChild.data=h.ownPar||!h.par?h.yds?h.yds+' yds':'':facts(h)}
   draw();save(r)};
 },()=>{});
}
window.golfRounds={open:list,card,save,tally,get saving(){return!!writing}}; // saving: for the site checks
}
