// The shots of a round, hole by hole, on the map. Used to enter past rounds and to put any round right afterwards. rounds.js opens it, and app.js loads both together.
//
// A shot is where it was played from: {at,club,lie,own,src}. at: [lng,lat]. own: the player picked the lie, so moving the shot leaves it. src: how it was entered.
// aim: the target the plan had for the shot, when there was a plan. clubs.js measures misses from it.
// Shots marked while playing also have t, the time in seconds, acc, how exact the phone's place was in meters, and guess: true while the player has not confirmed one that was found automatically. guessClub: the same for a club worked out from the distance.
// It ends where the next one starts. The last one ends at the hole's `end`, where the ball came to rest on the green, or in the middle of the green until that is known.
{
const el=(tag,props={},...kids)=>{const e=Object.assign(document.createElement(tag),props);e.append(...kids);return e};
const LIES={tee:'Tee',fairway:'Fairway',rough:'Rough',bunker:'Bunker',green:'Green',trees:'Trees',other:'Other'},MOST=20,MAX={putts:10,pen:9};
const app=golfApp,map=app.map,round6=p=>p.map(x=>Math.round(x*1e6)/1e6),copy=h=>JSON.stringify([h.shots,h.end||null,h.score,h.putts,h.pen,!!h.auto]);
let view='shots'; // 'plan' while a round is played: the plan is on the map and the shots so far are small dots
let r=null,i=0,hole=null,tee=null,sel=-1,past=[],marks=[],tags=[],panel=null,trip=0;
const H=()=>r.holes[i],ends=()=>{const h=H();return h.shots.map((s,k)=>h.shots[k+1]?.at||h.end||hole.green)};

async function open(round,index,shot){ // shot: the one to start at
 r=round;const me=++trip,h=round.holes[index];let c;
 try{c=await app.rounds.load(r.course)}catch{if(me===trip)golfRounds.card(r,'This hole did not open. Check your connection.');return}
 if(me!==trip)return;
 hole=c.sets[h.k]?.holes.find(x=>x.n===h.n);if(!hole){golfRounds.card(r,`Hole ${h.n} is no longer on the map.`);return}
 i=index;past=[];sel=shot??h.shots.length-1;const live=r.done===false;if(live)golfLive.moved(r,i);view=live&&!h.end?'plan':'shots';
 const row=c.tees?.[h.k]?.holes[h.n]?.[r.tee?c.tees[h.k].tees.findIndex(t=>t.id===r.tee.id):-1];tee=row?[row[1],row[2]]:hole.line[0];
 await app.log.start(`${c.id}/${h.k}/${h.n}`,{click,left:()=>{const x=r;close();if(live)golfLive.left(x)},changed:tools,plan:planning(),room:planning()?200:live?300:236});if(me!==trip)return;if(live)app.log.tees(r.tee?.id);
 if(!map.getSource('log')){
  map.addSource('log',{type:'geojson',data:{type:'FeatureCollection',features:[]}});
  map.addLayer({id:'log-edge',type:'line',source:'log',layout:{'line-cap':'round'},paint:{'line-color':'#06231a','line-width':6,'line-opacity':.65}});
  map.addLayer({id:'log',type:'line',source:'log',layout:{'line-cap':'round'},paint:{'line-color':'#fff','line-width':3}});
 }
 if(!panel){panel=el('div',{id:'shotlog'});panel.setAttribute('role','group');document.getElementById('dock').append(panel)}
 draw();if(live)golfLive.shown();
}
const planning=()=>r.done===false&&view==='plan';
function show(v){if(v===view||!panel||r.done!==false)return;view=v;clear();app.log.view(planning(),planning()?200:300);draw()}
// Where the ball lies: where the player was found last, or the last marked shot. Null on the tee, where the hole's own plan starts.
const ball=()=>{const s=H().shots.at(-1),p=golfLive.here||(H().end?null:s?.at);return p&&app.yards(p,tee)>20?p:null};
// While the ball has not moved on, the first target of the plan is where the last shot is meant to go. It is saved with the next change.
function aimed(){
 const s=planning()&&!H().end&&H().shots.at(-1),a=s&&!golfLive.here&&app.log.aim();if(a&&app.yards(a.from,s.at)<8)s.aim=round6(a.to);
}
// The row to switch to the shots, with what can be done to the plan.
function tools(){
 aimed();
 const row=panel?.querySelector('.log-tools');if(!row)return;const t=app.log.tools(),link=(textContent,id)=>el('button',{type:'button',className:'link',textContent,onclick:()=>document.getElementById(id).click()}),n=H().shots.length;
 row.replaceChildren(el('div',{className:'seg'},...[['plan','Plan'],['shots',n?`Shots ${n}`:'Shots']].map(([v,textContent])=>{const b=el('button',{type:'button',textContent,onclick:()=>show(v)});b.setAttribute('aria-pressed',v===view);return b})),
  ...(planning()?[link('Clubs','clubs-2'),(()=>{const b=el('button',{type:'button',className:'link',textContent:'Note',onclick:()=>app.log.note()});b.setAttribute('aria-expanded',t.noting);return b})(),...(t.moved?[link('Reset','reset')]:[]),...(!t.ball&&(t.moved||!t.saved)?[link('Save','save')]:[])]:[]));
}
function clear(){for(const m of[...marks,...tags])m.remove();marks=[];tags=[];map.getSource('log')?.setData({type:'FeatureCollection',features:[]})}
function close(){trip++;clear();panel?.remove();panel=null}
// The round was changed on another device while it is on the map. Says whether it is this one.
// own: only the texts of live.js changed.
function refresh(ids,own){if(!panel||!ids.includes(r.id))return false;if(own){draw();return true}past=[];sel=Math.min(sel,H().shots.length-1);draw();say('This round was changed on another device.');return true}
function leave(note){close();app.log.stop();golfRounds.card(r,note)}

// Every change goes through here, so that Undo can take it back.
function edit(change){
 const h=H(),was=copy(h);change(h);
 if(h.shots.length&&h.score==null)h.auto=true;else if(!h.shots.length&&h.auto){h.auto=false;h.score=null}
 golfRounds.tally(h);if(copy(h)===was)return;
 if(r.done===false)golfLive.edited();past.push(was);h.at=Date.now();sel=Math.min(sel,h.shots.length-1);golfRounds.save(r);if(planning()&&h.end)show('shots');else draw();
}
function undo(){const h=H();if(!past.length)return;[h.shots,h.end,h.score,h.putts,h.pen,h.auto]=JSON.parse(past.pop());h.at=Date.now();sel=h.shots.length-1;golfRounds.save(r);draw()}
const shotAt=p=>({at:round6(p),club:null,lie:app.log.lie(p),own:false,src:'tap'});

// A press on the map says where the ball came to rest: on the green it ends the last shot, anywhere else the next one is played from there.
// The first press also puts the tee shot on the tee, unless it is a press on the tee itself.
function click(p){
 const green=app.log.onGreen(p);
 if(!green&&H().shots.length>=MOST){say(`A hole can have up to ${MOST} shots.`);return}
 edit(h=>{
  if(!h.shots.length){const to=app.log.plan()?.pts[0];h.shots.push({...shotAt(app.yards(p,tee)<20?p:tee),lie:'tee',...(to?{aim:round6(to)}:{})});sel=0;if(app.yards(p,tee)<20)return}
  if(green){h.end=round6(p);sel=h.shots.length-1}else{h.shots.splice(sel+1,0,shotAt(p));sel++}
 });
}
// A shot marked at the ball, from live.js. The first one is the tee shot, or when it is far from the tee, the tee shot is put in before it. On the green it ends the last shot. Returns what stopped it, if anything.
function mark(p,more){
 const h=H(),last=h.shots.at(-1),green=app.log.onGreen(p),s=()=>({...shotAt(p),...more});
 if(h.shots.length>=MOST&&!green)return`A hole can have up to ${MOST} shots.`;
 if(!green&&last&&app.yards(last.at,p)<6&&more.t-(last.t||0)<120)return'That shot is already marked.';
 edit(h=>{
  if(!h.shots.length){if(!green&&app.yards(p,tee)<60){h.shots.push({...s(),lie:'tee'});sel=0;return}h.shots.push({...shotAt(tee),lie:'tee',...(more.guess?{guess:true}:{})})}
  if(green)h.end=round6(p);else h.shots.push(s());sel=h.shots.length-1;
 });
}
const sure=s=>{delete s.guess;delete s.guessClub};
const say=t=>{const e=panel?.querySelector('.log-say');if(e)e.textContent=t};

function draw(){
 clear();const h=H(),to=ends(),last=h.shots.length-1,plans=planning(),played=k=>!plans||k<last||!!h.end;
 if(h.shots.length)map.getSource('log').setData({type:'FeatureCollection',features:h.shots.flatMap((s,k)=>played(k)?[{type:'Feature',properties:{},geometry:{type:'LineString',coordinates:[s.at,to[k]]}}]:[])});
 const spot=(at,cls,text,name,moved,press)=>{
  const b=el('button',{type:'button',className:'logspot '+cls},el('i',{textContent:text}));b.setAttribute('aria-label',name+' Drag it, or use the arrow keys, to move it.');
  const m=new maplibregl.Marker({element:b,draggable:true}).setLngLat(at).addTo(map);let drag=false;
  m.on('dragstart',()=>{drag=true});m.on('dragend',()=>{const p=m.getLngLat();setTimeout(()=>{drag=false});moved([p.lng,p.lat])});
  b.onclick=e=>{e.stopPropagation();if(!drag)press?.()};
  b.onkeydown=e=>{const d={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[e.key];if(!d)return;e.preventDefault();e.stopPropagation();const q=map.project(m.getLngLat()),p=map.unproject([q.x+d[0]*4,q.y+d[1]*4]),n=marks.indexOf(m);moved([p.lng,p.lat]);marks[n]?.getElement().focus({preventScroll:true})};
  marks.push(m)};
 if(plans)h.shots.forEach((s,k)=>{const b=ball()||tee;if(app.yards(s.at,b)>5)marks.push(new maplibregl.Marker({element:el('div',{className:'logspot past'},el('i'))}).setLngLat(s.at).addTo(map))});
 else h.shots.forEach((s,k)=>spot(s.at,(k===sel?'on':'')+(s.guess?' guess':''),k+1,`Shot ${k+1}${s.guess?', found automatically':''}.`,p=>{sel=k;edit(()=>{sure(s);s.at=round6(p);if(!s.own&&!(k===0&&s.lie==='tee'))s.lie=app.log.lie(p)})},()=>{sel=k;draw()}));
 if(h.shots.length&&h.end)spot(h.end,'end','','Where the ball came to rest on the green.',p=>edit(h=>{h.end=app.log.onGreen(p)?round6(p):h.end;if(!app.log.onGreen(p))draw()}));
 if(!plans&&h.shots[sel]?.aim&&app.yards(h.shots[sel].aim,to[sel])>3)marks.push(new maplibregl.Marker({element:el('div',{className:'logaim',title:`Target of shot ${sel+1}`})}).setLngLat(h.shots[sel].aim).addTo(map));
 const yds=k=>Math.round(app.yards(h.shots[k].at,to[k]));
 h.shots.forEach((s,k)=>{const d=yds(k);if(d<1||!played(k))return;tags.push(new maplibregl.Marker({element:el('div',{className:'logtag',textContent:`${k===last&&!h.end?'about ':''}${d} yds`})}).setLngLat([(s.at[0]+to[k][0])/2,(s.at[1]+to[k][1])/2]).addTo(map))});

 // The panel
 const s=h.shots[sel],icon=(path,name,onclick,off)=>{const b=el('button',{type:'button',className:'ico',title:name,innerHTML:`<svg viewBox="0 0 24 24"><path d="${path}"/></svg>`,onclick,disabled:!!off});b.setAttribute('aria-label',name);return b};
 const pick=(name,items,value,set)=>{const e=el('select');e.setAttribute('aria-label',name);e.append(...items.map(([value,textContent])=>el('option',{value,textContent})));e.value=value||'';e.onchange=()=>set(e.value||null);return e};
 const step=(name,key,empty)=>{const v=h[key],b=(t,d,off)=>{const b=el('button',{type:'button',className:'btn',textContent:t,disabled:off,onclick:()=>edit(h=>{h[key]=h[key]==null?(d>0?empty:0):Math.max(0,Math.min(MAX[key],h[key]+d))})});b.setAttribute('aria-label',`${name}: one ${d>0?'more':'less'}`);return b};
  return el('div',{className:'step'},el('span',{textContent:name}),b('\u2212',-1,v===0),el('b',{className:'num',textContent:v??'\u2013'}),b('+',1,v===MAX[key]))};
 const names=app.log.clubs();if(s?.club&&!names.includes(s.club))names.push(s.club);
 const known=h.shots.length+(h.putts||0)+(h.pen||0),live=r.done===false,plan=!live&&!h.shots.length&&app.log.plan();
 // What else can be done with the shot: a menu, to keep the panel low
 const doing={earlier:['Move earlier',sel>0,h=>{h.shots.splice(sel-1,0,...h.shots.splice(sel,1));sel--}],later:['Move later',sel<last,h=>{h.shots.splice(sel+1,0,...h.shots.splice(sel,1));sel++}],
  again:['Hit again from here',last+1<MOST,h=>{h.shots.splice(sel+1,0,{...s,at:[...s.at]});sel++}],remove:['Delete shot',true,h=>{h.shots.splice(sel,1);if(!h.shots.length)h.end=null;sel=Math.max(0,sel-1)}]};
 const more=s&&pick(`Change shot ${sel+1}`,[['','More'],...Object.entries(doing).filter(([,d])=>d[1]).map(([k,d])=>[k,d[0]])],'',k=>edit(doing[k][2]));
 const focus=document.activeElement?.closest('#shotlog')&&document.activeElement.getAttribute('aria-label');
 panel.setAttribute('aria-label',`Shots on hole ${h.n}`);
 panel.replaceChildren(
  el('div',{className:'log-top'},icon('M15 5l-7 7 7 7','Previous hole',()=>open(r,i-1),i===0),
   el('div',{},el('b',{textContent:`Hole ${h.n}`}),el('small',{textContent:[h.par&&`Par ${h.par}`,h.score!=null?`score ${h.score}`:plans&&h.shots.length&&`on shot ${h.shots.length}`].filter(Boolean).join(', ')})),
   icon('M9 5l7 7-7 7','Next hole',()=>open(r,i+1),i===r.holes.length-1),
   el('button',{type:'button',className:'link',textContent:'Undo',disabled:!past.length,onclick:undo}),el('button',{type:'button',className:'btn main',textContent:'Scorecard',onclick:()=>leave()})),
  el('p',{className:'log-say',textContent:live&&golfLive.message||(live&&!h.shots.length?plans?'Plan the hole, then press Mark tee shot at the ball.':'At the ball, press Mark tee shot. Or press the map where the shot came to rest.':live&&!h.end?plans?'Press Distance to plan from where you stand, and Mark shot at the ball.':'At the ball, press Mark shot, up to the green.':!h.shots.length?'Press where your tee shot came to rest. It starts from the tees you played.':sel<last?`Press the map to add a shot after shot ${sel+1}.`:!h.end?'Press where each shot came to rest, up to the green.':h.putts==null?'How many putts?':h.score!=null&&!h.auto&&h.score!==known?`The scorecard says ${h.score}. The shots, putts and penalties here make ${known}.`:'Drag a point to move it. Press one to change its club.')}),
  ...(!plans&&plan?[el('button',{type:'button',className:'btn',textContent:'Start from my plan',onclick:()=>edit(h=>{h.shots=[{...shotAt(plan.tee),lie:'tee'},...plan.pts.slice(0,-1).map(shotAt)].map((s,k)=>({...s,aim:round6(plan.pts[k])}));h.end=round6(plan.pts.at(-1));sel=0})})]:[]),
  ...(!plans&&s?[el('div',{className:'log-shots'},...h.shots.map((x,k)=>{const b=el('button',{type:'button',onclick:()=>{sel=k;draw()}},el('b',{textContent:k+1}),` ${x.club?x.club+(x.guessClub?'?':''):'Club?'}`);b.setAttribute('aria-pressed',k===sel);if(x.guess||x.guessClub)b.classList.add('guess');b.setAttribute('aria-label',`Shot ${k+1}, ${x.club||'no club yet'}, ${yds(k)} yards`);return b})),
   el('div',{className:'log-shot'},pick(`Club for shot ${sel+1}`,[['','Club'],...names.map(n=>[n,n])],s.club,v=>edit(()=>{s.club=v;sure(s)})),pick(`Lie of shot ${sel+1}`,[['','Lie'],...Object.entries(LIES)],s.lie,v=>edit(()=>{s.lie=v;s.own=true;delete s.guess})),more)]:[]),
  ...(!plans&&s&&(s.guess||s.guessClub)?[el('div',{className:'log-guess'},el('span',{textContent:s.guess?`Is shot ${sel+1} right?`:'Is the club right?'}),el('button',{type:'button',className:'btn',textContent:'Yes',onclick:()=>edit(h=>{sure(s);const k=h.shots.findIndex(x=>x.guess||x.guessClub);if(k>=0)sel=k})}),...(s.guess?[el('button',{type:'button',className:'btn',textContent:'Not a shot',onclick:()=>edit(doing.remove[2])})]:[]),...(h.shots.filter(x=>x.guess||x.guessClub).length>1?[el('button',{type:'button',className:'btn',textContent:'Keep all',onclick:()=>edit(h=>h.shots.forEach(sure))})]:[]))]:[]),
  ...(plans?[]:[el('div',{className:'log-steps'},step('Putts','putts',2),step('Pen.','pen',1))]),...(live?[golfLive.row(r,i),el('div',{className:'log-tools'})]:[]));
 tools();if(plans)app.log.ball(ball(),golfLive.walking);
 if(focus)[...panel.querySelectorAll('[aria-label]')].find(e=>e.getAttribute('aria-label')===focus)?.focus({preventScroll:true});
 panel.querySelector('.log-shots [aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'});
}
window.golfShots={refresh,open,mark,get on(){return panel?r:null},shut(){close();app.log.stop()},show,get view(){return view},hole:()=>hole,get index(){return i}};
}
