// What the player's tracked shots say about each club: how far it goes, where the ball ends up beside the target, and every shot itself. Part of Pro. Loads with rounds.js.
// app.js asks golfClubs.patterns() for the shots it draws around the targets on the map.
//
// A shot is measured from its target: `right` and `far` are yards right of it and past it, negative for left and short. The target is the shot's `aim`, which shots.js saves from the plan.
// A shot without one is measured from the middle of the green when the club reaches it, or else from the line of the hole at the club's usual distance.
{
const app=golfApp,FEW=3,OVAL=5; // how many shots a distance and an oval need
const sorted=l=>[...l].sort((a,b)=>a-b),middle=l=>{const s=sorted(l),i=s.length>>1;return s.length%2?s[i]:(s[i-1]+s[i])/2};
const NOT={bunker:'from sand',trees:'from trees',green:'from the green'};
// Every shot with a club, oldest first: {r, i: hole, k: shot, club, d, at, to, lie, end: what it came to rest on, aim, why: why it does not count}.
function shotsOf(rounds){
 const out=[];
 for(const r of[...rounds].filter(r=>r.done!==false).sort((a,b)=>a.played.localeCompare(b.played)||a.at-b.at))r.holes.forEach((h,i)=>h.shots.forEach((s,k)=>{
  const next=h.shots[k+1],to=next?.at||h.end;if(!s.club||s.guess||s.guessClub||next?.guess||!to)return;const d=app.yards(s.at,to);if(d<1)return;
  out.push({r,h,i,k,club:s.club,d,at:s.at,to,lie:s.lie,end:next?next.lie:'green',aim:s.aim||null,why:h.pen?'hole with a penalty':NOT[s.lie]||null});
 }));
 const by=new Map();for(const s of out)by.has(s.club)?by.get(s.club).push(s):by.set(s.club,[s]);
 // As in the averages: shots under 60% of the usual long one are chips or half swings, and the middle one of the rest is the usual distance.
 for(const l of by.values()){const ok=l.filter(s=>!s.why).map(s=>s.d).sort((a,b)=>b-a),long=ok[Math.floor(ok.length/4)];for(const s of l)if(!s.why&&s.d<long*.6)s.why='part swing'}
 return by;
}
const usual=l=>{const f=l.filter(s=>!s.why).map(s=>s.d);return f.length>=FEW?middle(f):null};
// The point `d` yards from `at` farther down the line of a hole.
function downLine(line,at,d){
 let best=null,p=line.at(-1);const M=(a,b)=>app.yards(a,b),mix=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
 for(let i=1;i<line.length;i++)for(let t=0;t<=1;t+=.02){const q=mix(line[i-1],line[i],t),m=M(at,q);if(!best||m<best.m)best={m,i,t}}
 for(let i=best.i;i<line.length;i++)for(let t=i===best.i?best.t:0;t<=1;t+=.01){const q=mix(line[i-1],line[i],t);if(M(at,q)>=d)return q}
 return p;
}
// Adds right and far to each shot. Needs the courses for shots without a target of their own.
async function measure(by){
 const need=new Set([...by.values()].flat().filter(s=>!s.aim&&s.r.course).map(s=>s.r.course)),courses=new Map();
 await Promise.all([...need].map(async id=>{try{courses.set(id,await app.rounds.load(id))}catch{}}));
 for(const l of by.values()){const typical=usual(l);for(const s of l){
  let aim=s.aim;if(!aim){const hole=courses.get(s.r.course)?.sets[s.h.k]?.holes.find(h=>h.n===s.h.n);if(hole){const left=app.yards(s.at,hole.green),reach=typical||s.d;aim=left<=reach*1.12?hole.green:downLine(hole.line,s.at,reach);s.guessed=true}}
  if(!aim||app.yards(s.at,aim)<5)continue;
  const c=Math.cos(aim[1]*Math.PI/180),x=(aim[0]-s.at[0])*c,y=aim[1]-s.at[1],L=Math.hypot(x,y),X=(s.to[0]-aim[0])*c,Y=s.to[1]-aim[1],U=app.yards(s.at,aim)/L;
  s.target=aim;s.far=(X*x+Y*y)/L*U;s.right=(X*y-Y*x)/L*U}}
 return by;
}
// The oval that holds two of every three shots: {x, y: its middle, w, h: half its width and height}, or null with too few shots.
function oval(l){
 if(l.length<OVAL)return null;const x=middle(l.map(s=>s.right)),y=middle(l.map(s=>s.far)),spread=f=>Math.max(1,middle(l.map(f))*1.48),sx=spread(s=>Math.abs(s.right-x)),sy=spread(s=>Math.abs(s.far-y));
 const k=sorted(l.map(s=>Math.hypot((s.right-x)/sx,(s.far-y)/sy)))[Math.ceil(l.length*2/3)-1];return{x,y,w:sx*k,h:sy*k};
}
const counted=l=>l.filter(s=>!s.why&&s.right!==undefined);
// For the map: each club's latest shots as [right, far], and its oval.
async function patterns(){
 const by=await measure(shotsOf(await golfRounds.kept()));
 return new Map([...by].map(([club,l])=>{const c=counted(l);return[club,{n:c.length,shots:c.slice(-40).map(s=>[s.right,s.far]),oval:oval(c)}]}).filter(([,p])=>p.n));
}

// ---- The chart ----
const NS='http://www.w3.org/2000/svg',svg=(tag,a={},...kids)=>{const e=document.createElementNS(NS,tag);for(const k in a)e.setAttribute(k,a[k]);e.append(...kids);return e};
const side=v=>{const n=Math.round(Math.abs(v));return n?`${n} ${v>0?'right':'left'}`:'on line'},depth=v=>{const n=Math.round(Math.abs(v));return n?`${n} ${v>0?'long':'short'}`:'pin high'};
const miss=s=>s.right===undefined?'':`${side(s.right)}, ${depth(s.far)}`;
// Seen from above with the shot going up. Shots far outside sit on the edge, hollow.
function chart(l,W,pick){
 const{el}=golfRounds.kit,R=sorted(l.map(s=>Math.max(Math.abs(s.right),Math.abs(s.far)))),reach=Math.max(15,Math.min(60,Math.ceil(R[Math.ceil(R.length*.93)-1]*1.08/5)*5)),H=Math.min(W,400),C=[W/2,H/2],u=(H/2-10)/reach,o=oval(l),step=reach>=40?20:reach>18?10:5;
 const g=svg('svg',{viewBox:`0 0 ${W} ${H}`,width:W,height:H,role:'group','aria-label':`Where ${l.length} shots came to rest around the target`});
 for(let n=step;n<=reach;n+=step)g.append(svg('circle',{class:'grid',cx:C[0],cy:C[1],r:n*u}),svg('text',{x:C[0]+n*u*.707+3,y:C[1]-n*u*.707-3},`${n} yds`));
 g.append(svg('line',{class:'grid',x1:C[0],x2:C[0],y1:0,y2:H}));
 if(o)g.append(svg('ellipse',{class:'oval',cx:C[0]+o.x*u,cy:C[1]-o.y*u,rx:o.w*u,ry:o.h*u}));
 const dots=l.map(s=>{const wide=(W/2-7)/u,x=Math.max(-wide,Math.min(wide,s.right)),y=Math.max(-reach,Math.min(reach,s.far)),out=x!==s.right||y!==s.far,e=svg('circle',{class:'shot'+(out?' out':''),cx:C[0]+x*u,cy:C[1]-y*u,r:l.length>80?4:5});g.append(e);return{s,e,out,x:C[0]+x*u,y:C[1]-y*u}});
 const cross=`M${C[0]-8} ${C[1]}h16M${C[0]} ${C[1]-8}v16`;g.append(svg('path',{class:'target edge',d:cross}),svg('path',{class:'target',d:cross}));
 const on=d=>{for(const q of dots)q.e.classList.toggle('on',q===d);if(d){g.append(d.e);pick(d.s)}};
 g.onclick=e=>{const r=g.getBoundingClientRect(),x=(e.clientX-r.left)*W/r.width,y=(e.clientY-r.top)*H/r.height,d=dots.reduce((a,b)=>Math.hypot(b.x-x,b.y-y)<Math.hypot(a.x-x,a.y-y)?b:a);if(Math.hypot(d.x-x,d.y-y)<30)on(d)};
 g.onpointermove=e=>{if(e.pointerType==='mouse')g.onclick(e)};
 return{box:el('div',{className:'chart spread'},g),out:dots.some(d=>d.out),o};
}

// ---- The window ----
let last=0,lie=''; // how many of the latest rounds count, 0 for all, and the lie, '' for all
async function open(club){
 if(!tiers.clubs){document.getElementById('rounds')?.close();tiers.seePro();return}
 const{el,button,show,list,day,rounds:all}=golfRounds.kit;let rounds;
 try{rounds=(await all()).filter(r=>r.done!==false).sort((a,b)=>b.played.localeCompare(a.played)||b.at-a.at)}catch(e){console.warn(e);return list()}
 const bag=new Map(app.log.bag().map(c=>[c.club,c.yds])),everything=shotsOf(rounds),some=last?rounds.slice(0,last):rounds,by=await measure(last?shotsOf(some):everything);
 const size=c=>usual(everything.get(c))??bag.get(c)??0,names=[...everything.keys()].sort((a,b)=>size(b)-size(a));
 if(!names.length){show('Your clubs',[el('p',{textContent:'Pick the club of your shots on the map of a round, and they show here: how far each club goes, and where the ball ends up beside your target.'})],[button('Back',list,'main')]);return}
 if(!names.includes(club))club=names[0];
 const mine=by.get(club)||[],lies=['tee','fairway','rough'].filter(k=>mine.some(s=>!s.why&&s.lie===k));if(lie&&!lies.includes(lie))lie='';
 const here=lie?mine.filter(s=>s.lie===lie):mine,good=here.filter(s=>!s.why),placed=counted(here),u=usual(here),o=oval(placed);
 const pick=el('select',{onchange:()=>open(pick.value)},...names.map(n=>el('option',{value:n,textContent:`${n}, ${everything.get(n).length} ${everything.get(n).length===1?'shot':'shots'}`})));pick.value=club;pick.setAttribute('aria-label','Club');
 const seg=(name,ways,now,set)=>{const e=el('div',{className:'seg'},...ways.map(([v,textContent])=>{const b=el('button',{type:'button',textContent,onclick:()=>{set(v);open(club)}});b.setAttribute('aria-pressed',v===now);return b}));e.setAttribute('role','group');e.setAttribute('aria-label',name);return e};
 const ways=[[0,'All rounds'],[20,'Last 20'],[5,'Last 5']].filter(([n])=>!n||rounds.length>n);
 const big=(value,name,text)=>el('div',{},el('b',{className:'num',textContent:value}),el('span',{textContent:name}),el('small',{textContent:text}));
 const own=bag.get(club),gap=u!==null&&own?Math.round(u)-own:0,onGreen=placed.filter(s=>s.h.end&&app.yards(s.target,s.h.end)<30),hit=onGreen.filter(s=>s.end==='green').length;
 const tee=good.filter(s=>s.k===0&&s.h.par>3),fair=tee.filter(s=>s.end==='fairway'||s.end==='green').length,share=(a,b)=>Math.round(a/b*100)+'%';
 const figures=[...(u!==null?[big(Math.round(u),'Usual yards',own?gap?`${Math.abs(gap)} ${gap>0?'over':'under'} the ${own} in your bag`:`the same as in your bag`:`${good.length} full shots`)]:[]),
  ...(good.length?[big(Math.round(Math.max(...good.map(s=>s.d))),'Longest',`${good.length} full ${good.length===1?'shot':'shots'}`)]:[]),
  ...(o?[big(Math.round(middle(placed.map(s=>Math.hypot(s.right,s.far)))),'Yards from target','half of your shots end closer'),big(Math.abs(Math.round(o.x))<1?'Straight':side(o.x).replace(/ (.)/,(m,c)=>' '+c),'Usual miss, yards',depth(o.y)==='pin high'?'and the right distance':`and ${depth(o.y)}`)]:[]),
  ...(tee.length>=FEW?[big(share(fair,tee.length),'Fairways hit',`${fair} of ${tee.length} tee shots, par 4s and 5s`)]:[]),...(onGreen.length>=FEW&&tee.length<good.length/2?[big(share(hit,onGreen.length),'Greens hit',`${hit} of ${onGreen.length} shots at a green`)]:[])];
 const say=el('p',{className:'shot-say'}),where=s=>`${s.r.name}, hole ${s.h.n}`,toMap=s=>{document.getElementById('rounds').close();golfShots.open(s.r,s.i,s.k)};say.setAttribute('role','status');
 const picked=s=>say.replaceChildren(el('span',{},el('b',{textContent:`${Math.round(s.d)} yds, ${miss(s)}`}),el('small',{textContent:`${where(s)}, ${day(s.r.played)}`})),button('Show on map',()=>toMap(s)));
 const place=el('div'),guessed=placed.filter(s=>s.guessed).length,row=s=>el('li',{},el('button',{type:'button',onclick:()=>toMap(s)},el('span',{},el('b',{textContent:where(s)}),el('small',{textContent:[day(s.r.played),s.lie&&`from ${s.lie==='tee'?'the tee':s.lie==='fairway'||s.lie==='rough'||s.lie==='green'?'the '+s.lie:s.lie==='bunker'?'sand':s.lie}`,miss(s),s.why&&`not counted: ${s.why}`].filter(Boolean).join(', ')})),el('span',{className:'num',textContent:Math.round(s.d)})));
 const shots=here.toReversed(),ul=el('ul',{},...shots.slice(0,15).map(row)),more=shots.length>15?button(`Show all ${shots.length} shots`,()=>{ul.append(...shots.slice(15).map(row));more.remove()}):null;
 const body=[el('div',{className:'rounds-form'},el('label',{},el('span',{textContent:'Club'}),pick)),...(ways.length>1?[seg('Rounds that count',ways,last,v=>{last=v})]:[]),...(lies.length>1?[seg('Where the ball lay',[['','Any lie'],...lies.map(k=>[k,k[0].toUpperCase()+k.slice(1)])],lie,v=>{lie=v})]:[]),
  ...(figures.length?[el('div',{className:'figures'},...figures)]:[el('p',{textContent:here.length?'No full shots to measure yet.':'No shots with this club in these rounds.'})]),
  ...(placed.length?[el('h3',{textContent:'Around your target'}),place]:[]),...(shots.length?[el('h3',{textContent:'Shots, newest first'}),ul,...(more?[more]:[])]:[])];
 show('Your clubs',[el('div',{className:'handicap clubs'},...body)],[button('Averages',()=>golfStats.open()),button('My rounds',list,'main')]);document.getElementById('rounds').dataset.at='clubs';
 if(placed.length&&place.isConnected){const c=chart(placed,Math.max(240,place.clientWidth),picked);say.textContent='Press a dot to see that shot.';place.append(c.box,say,el('p',{className:'soft',textContent:[`The cross is the target and the shot goes up the page.`,o&&'Two of every three shots end in the oval.',c.out&&'Hollow dots ended farther out.',guessed===placed.length?'These shots have no saved target, so they are measured from the green, or from the line of the hole.':guessed&&`${guessed} without a saved target ${guessed===1?'is':'are'} measured from the green, or from the line of the hole.`].filter(Boolean).join(' ')}))}
}
globalThis.golfClubs={open,patterns,shotsOf,measure,oval};
}
