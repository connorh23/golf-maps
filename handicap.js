// The player's handicap: the official number, typed in, and an estimate from the rounds in My rounds, both over time. Loads with rounds.js.
// The estimate has its own switch, `estimate` in limits.js. It stays off the public site until a lawyer has said that showing it is fine, and it is always called an estimate.
{
const tenth=n=>Math.round(n*10+(n<0?-1e-9:1e-9))/10;

// ---- Working out the estimate ----
// How many of the latest rounds count, and what is taken off, by how many there are.
const COUNTS=[[3,1,2],[4,1,1],[5,1,0],[6,2,1],[7,2,0],[9,3,0],[12,4,0],[15,5,0],[17,6,0],[19,7,0],[20,8,0]],MOST=54;
function estimate(diffs){ // the latest differences, 20 at most, oldest first: {value, used: which of them count}, or null
 const row=COUNTS.findLast(([n])=>diffs.length>=n);if(!row)return null;
 const used=diffs.map((d,i)=>[d,i]).sort((a,b)=>a[0]-b[0]||b[1]-a[1]).slice(0,row[1]);
 return{value:Math.min(MOST,tenth(used.reduce((n,[d])=>n+d,0)/row[1]-row[2])),used:used.map(([,i])=>i)};
}
// Strokes the player gets on each hole. Where the map lacks the holes' order, they are spread evenly.
function strokes(holes,total){
 const n=holes.length,known=new Set(holes.map(h=>h.hcp).filter(Boolean)).size===n,step=n===9?4:7,rank=holes.map((h,i)=>known?holes.filter(o=>o.hcp<h.hcp).length:i*step%n),each=Math.floor(total/n),more=total-each*n;
 return rank.map(k=>each+(k<more?1:0));
}
// The difference of one round: how far its score is above the course rating, on a course of usual difficulty. A nine whose rating is for 18 holes gets half of it.
// now: the estimate before this round, or null. exact: every hole could be capped.
function difference(r,score,now){
 const n=r.holes.length,cr=n===9&&r.rating.cr>50?r.rating.cr/2:r.rating.cr,slope=r.rating.slope;let adjusted=score,exact=false;
 if(r.holes.every(h=>h.score!=null&&h.par)){
  const par=r.holes.reduce((a,h)=>a+h.par,0),gets=now===null?null:strokes(r.holes,Math.round((n===9?now/2:now)*slope/113+cr-par));
  adjusted=r.holes.reduce((a,h,i)=>a+Math.min(h.score,gets?h.par+2+gets[i]:h.par+5),0);exact=true;
 }
 return{adjusted,exact,value:(adjusted-cr)*113/slope};
}
// Works everything out from the rounds, so correcting an old one corrects all that follows. scoreOf: a round's finished score, or null.
// rounds: [{r, why it is left out, or diff, adjusted, exact, used}], oldest first. A nine waits for the next one, and the two make one round. points: the estimate after each round.
function work(rounds,scoreOf){
 const out=[],full=[],points=[];let wait=null,now=null;
 for(const r of[...rounds].sort((a,b)=>a.played.localeCompare(b.played)||a.at-b.at)){
  const n=r.holes.length,score=scoreOf(r),why=score==null?'not finished':n!==9&&n!==18?`${n} holes`:!r.rating?'no course rating':null;
  if(why){out.push({r,why});continue}
  const d=difference(r,score,now),row={r,adjusted:d.adjusted,exact:d.exact,diff:tenth(d.value)};out.push(row);
  let both;if(n===9){if(!wait){wait={row,value:d.value};row.waiting=true;continue}both={rows:[wait.row,row],value:tenth(wait.value+d.value)};delete wait.row.waiting;wait=null}else both={rows:[row],value:row.diff};
  full.push(both);const e=estimate(full.slice(-20).map(f=>f.value));if(e){now=e.value;points.push({day:r.played,value:e.value,of:Math.min(20,full.length),used:e.used.length})}
 }
 const last=full.slice(-20),e=estimate(last.map(f=>f.value));for(const i of e?.used||[])for(const row of last[i].rows)row.used=true;
 return{rounds:out,points,value:e?e.value:null,used:e?e.used.length:0,of:last.length};
}
// A handicap better than scratch is written with a plus.
const say=v=>v<0?'+'+(-v).toFixed(1):v.toFixed(1);
function read(text){const m=/^([+\u2212-]?)(\d{1,2}(?:\.\d)?)$/.exec(text.trim());if(!m)return null;const v=m[1]?-m[2]:+m[2];return v>=-10&&v<=MOST?v:null}

// ---- The official number ----
// Typed by the player: [{day, value}], oldest first, one a day. Kept as short text, days since 1970 and tenths, so that a few years of them fit in one setting of an account.
const ROOM=1900,time=d=>{const[y,m,n]=d.split('-');return Date.UTC(y,m-1,n)/864e5},dayOf=t=>new Date(t*864e5).toISOString().slice(0,10);
const official=()=>{try{return[...(localStorage.getItem('handicap')||'').matchAll(/(-?[0-9a-z]+):(-?[0-9a-z]+)/g)].map(m=>({day:dayOf(parseInt(m[1],36)),value:parseInt(m[2],36)/10}))}catch{return[]}};
// 'full' when there is no more room, or false when this browser stores nothing.
const keep=l=>{const text=l.map(o=>[time(o.day),Math.round(o.value*10)]).sort((a,b)=>a[0]-b[0]).map(([t,v])=>t.toString(36)+':'+v.toString(36)).join();if(text.length>ROOM)return'full';try{localStorage.setItem('handicap',text);return true}catch{return false}};

const scoreOf=r=>{if(r.done===false)return null;const s=golfRounds.result(r);return s.typed||s.played===r.holes.length?s.score:null};
const on=()=>tiers.on.estimate;
// What the button in My rounds shows: the newest official number, or else the estimate.
function brief(rounds){const o=official().at(-1);if(o)return[say(o.value),'official'];const v=on()?work(rounds,scoreOf).value:null;return v===null?null:[say(v),'estimate']}

// ---- The chart ----
const NS='http://www.w3.org/2000/svg',svg=(tag,a={},...kids)=>{const e=document.createElementNS(NS,tag);for(const k in a)e.setAttribute(k,a[k]);e.append(...kids);return e};
function chart(series,W){ // series: [{name, kind, points:[{day,value,note}], step}]
 const{el,day}=golfRounds.kit,H=210,L=34,R=14,T=12,B=26,all=series.flatMap(s=>s.points),xs=all.map(p=>time(p.day)),x0=Math.min(...xs),x1=Math.max(...xs);
 let lo=Math.min(...all.map(p=>p.value)),hi=Math.max(...all.map(p=>p.value));const gap=[1,2,5,10,20].find(g=>(hi-lo)/g<=3.5)||20;lo=Math.floor((lo-.2)/gap)*gap;hi=Math.ceil((hi+.2)/gap)*gap;
 const X=d=>x1===x0?(L+W-R)/2:L+8+(time(d)-x0)/(x1-x0)*(W-L-R-16),Y=v=>T+(hi-v)/(hi-lo)*(H-T-B);
 const g=svg('svg',{viewBox:`0 0 ${W} ${H}`,width:W,height:H,role:'img','aria-label':series.map(s=>`${s.name}: ${say(s.points[0].value)} on ${day(s.points[0].day)}${s.points.length>1?`, ${say(s.points.at(-1).value)} on ${day(s.points.at(-1).day)}`:''}`).join('. ')});
 for(let v=lo;v<=hi+1e-9;v+=gap)g.append(svg('line',{class:'grid',x1:L,x2:W-R,y1:Y(v),y2:Y(v)}),svg('text',{x:L-8,y:Y(v)+5,'text-anchor':'end'},v<0?'+'+-v:String(v)));
 const short=d=>{const[y,m,n]=d.split('-');return new Date(y,m-1,n).toLocaleDateString('en-US',x1-x0>300?{month:'short',year:'numeric'}:{month:'short',day:'numeric'})},first=all.find(p=>time(p.day)===x0).day,last=all.find(p=>time(p.day)===x1).day;
 g.append(svg('text',{x:x1===x0?X(first):L,y:H-6,'text-anchor':x1===x0?'middle':'start'},short(first)));if(x1!==x0)g.append(svg('text',{x:W-R,y:H-6,'text-anchor':'end'},short(last)));
 const cross=svg('line',{class:'cross',y1:T,y2:H-B});cross.style.display='none';g.append(cross);
 for(const s of series){let d='';s.points.forEach((p,i)=>{d+=i?(s.step?`H${X(p.day)}V${Y(p.value)}`:`L${X(p.day)} ${Y(p.value)}`):`M${X(p.day)} ${Y(p.value)}`});if(s.step&&time(s.points.at(-1).day)<x1)d+=`H${X(last)}`;g.append(svg('path',{class:'line '+s.kind,d}))}
 const dots=series.flatMap(s=>s.points.map(p=>({s,p,x:X(p.day),y:Y(p.value)})));
 for(const o of dots)g.append(o.e=svg(...(o.s.kind==='official'?['rect',{class:'pt official',x:o.x-4.5,y:o.y-4.5,width:9,height:9}]:['circle',{class:'pt estimate',cx:o.x,cy:o.y,r:dots.length>40?3:4.5}])));
 const tip=el('div',{className:'note',hidden:true}),box=el('div',{className:'chart'},g,tip);
 const at=e=>{const r=g.getBoundingClientRect(),x=(e.clientX-r.left)*W/r.width,y=(e.clientY-r.top)*W/r.width,o=dots.reduce((a,b)=>Math.hypot(b.x-x,(b.y-y)*.3)<Math.hypot(a.x-x,(a.y-y)*.3)?b:a);
  cross.style.display='';cross.setAttribute('x1',o.x);cross.setAttribute('x2',o.x);tip.hidden=false;tip.replaceChildren(el('b',{textContent:say(o.p.value)}),` ${o.p.note}, ${day(o.p.day)}`);
  const w=tip.offsetWidth;tip.style.left=Math.max(0,Math.min(W-w,o.x-w/2))+'px';tip.style.top=(o.y>80?o.y-tip.offsetHeight-12:o.y+14)+'px'};
 box.onpointermove=box.onpointerdown=at;box.onpointerleave=e=>{if(e.pointerType==='mouse'){tip.hidden=true;cross.style.display='none'}};
 return box;
}

// ---- The window ----
async function open(note){
 const{el,button,field,day,today,show,tell,list,rounds:all,fill}=golfRounds.kit;let rounds;
 try{rounds=await all()}catch(e){console.warn(e);return list()}
 const typed=official(),w=on()?work(rounds,scoreOf):null,rated=w?.rounds.filter(x=>x.why==='no course rating')||[];
 const big=(value,name,text)=>el('div',{},el('b',{className:'num',textContent:value}),el('span',{textContent:name}),el('small',{textContent:text}));
 const o=typed.at(-1),figures=el('div',{className:'figures'},...(o?[big(say(o.value),'Official handicap','You typed it for '+day(o.day))]:[]),...(w&&w.value!==null?[big(say(w.value),'Estimated handicap, not official',`From the best ${w.used===1?'round':`${w.used}`} of your last ${w.of}`)]:[]));
 const body=[...(figures.children.length?[figures]:[])],left=w?3-w.of:0;
 if(w&&w.value===null)body.push(el('p',{textContent:`${w.of?`${left} more 18-hole ${left===1?'round':'rounds'}`:'Three 18-hole rounds'} with a score and a course rating will give you an estimated handicap. Two nines count as one.`}));
 if(!w&&!o)body.push(el('p',{textContent:'If you have an official handicap, type it in each time it changes to see it over time.'}));
 const series=[...(w&&w.points.length?[{name:'Estimate',kind:'estimate',points:w.points.map(p=>({...p,note:`estimate, best ${p.used} of ${p.of}`}))}]:[]),...(typed.length?[{name:'Official',kind:'official',step:true,points:typed.map(p=>({...p,note:'official'}))}]:[])];
 const place=el('div');if(series.some(s=>s.points.length>1)||series.length>1)body.push(place);
 if(rated.length){ // rounds that could count if the player says whose ratings to use
  const say=el('span',{textContent:`${rated.length} ${rated.length===1?'round has':'rounds have'} no course rating, so ${rated.length===1?'it doesn\u2019t':'they don\u2019t'} count yet.`}),can=rated.filter(x=>x.r.course);
  const use=async who=>{try{localStorage.setItem('rated',who)}catch{}const n=await fill(can.map(x=>x.r),who);open(n?`${n} ${n===1?'round':'rounds'} now ${n===1?'has a rating':'have ratings'}.`:'Those tees have no such ratings on the map. Open a round to type them in.')};
  body.push(el('div',{className:'ask-rating'},say,...(can.length?[button('Use men\u2019s ratings',()=>use('men')),button('Use women\u2019s ratings',()=>use('women'))]:[])))}
 const date=el('input',{type:'date',max:today(),min:'1950-01-01',value:today()}),num=el('input',{type:'text',inputMode:'text',maxLength:5,autocomplete:'off',placeholder:'12.4'});
 const add=()=>{const v=read(num.value);if(v===null){tell('Type a handicap from 0 to 54, such as 12.4. One better than scratch starts with a plus: +1.2.');num.setAttribute('aria-invalid',true);num.focus();return}
  if(!(date.value>='1950-01-01'&&date.value<=today())){tell('The day can\u2019t be in the future.');date.focus();return}
  const done=keep([...official().filter(x=>x.day!==date.value),{day:date.value,value:v}]);if(done!==true){tell(done?'There is no more room. Remove an old number first.':'This browser is not letting the site store anything.');return}open('Saved.')};
 num.onkeydown=e=>{if(e.key==='Enter')add()};
 body.push(el('h3',{textContent:'Official handicap'}),el('div',{className:'official-form'},field('Number',num),field('Date',date),button('Add',add)));
 if(typed.length)body.push(el('details',{},el('summary',{textContent:`${typed.length} typed ${typed.length===1?'number':'numbers'}`}),el('ul',{},...typed.toReversed().map(x=>{const b=el('button',{type:'button',className:'link',textContent:'Remove',onclick:()=>{keep(official().filter(y=>y.day!==x.day));open('Removed.')}});b.setAttribute('aria-label',`Remove ${say(x.value)} of ${day(x.day)}`);return el('li',{},el('span',{textContent:`${say(x.value)}, ${day(x.day)}`}),b)}))));
 if(w&&w.rounds.length)body.push(el('h3',{textContent:'Rounds in the estimate'}),el('ul',{},...w.rounds.toReversed().map(({r,why,diff,adjusted,exact,used,waiting})=>{const score=scoreOf(r);
  return el('li',{},el('button',{type:'button',onclick:()=>golfRounds.card(r)},el('span',{},el('b',{textContent:r.name}),el('small',{textContent:[day(r.played),why?`left out: ${why}`:`score ${score}${adjusted<score?`, counted as ${adjusted}`:''}`,waiting&&'waits for another nine',!why&&!exact&&'total only, less exact',used&&'counts now'].filter(Boolean).join(', ')})),el('span',{className:'num'+(used?' used':''),textContent:why?'':say(diff)})))})),
  el('p',{className:'soft',textContent:'The number beside each round is its score against the course rating, on a course of usual difficulty. The estimate averages the lowest of your last 20. It leaves out some steps of the official method, so expect it to differ a little.'}));
 show('Handicap',[el('div',{className:'handicap'},...body)],[button('Back',list,'main')]);if(note)tell(note);
 if(place.isConnected){const legend=series.length>1?el('p',{className:'legend'},...series.map(s=>el('span',{className:s.kind,textContent:s.name}))):'';place.append(legend,chart(series,Math.max(240,place.clientWidth)),el('p',{className:'soft',textContent:'Lower is better. Press a point for its number.'}))}
}
globalThis.golfHandicap={open,brief,work,read,say};
}
