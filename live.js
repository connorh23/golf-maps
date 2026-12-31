// A round while it is being played. The player marks each shot at the ball, and the phone's place is read only then. Loads with rounds.js; the panel on the map is the one in shots.js.
{
const KEY='playing',app=golfApp,el=(tag,props={},...kids)=>{const e=Object.assign(document.createElement(tag),props);e.append(...kids);return e};
let here=null,walking=false; // where the player was found last on this hole, until a shot is marked. walking: it comes from the round's own tracking, so the map stays where it is
let r=null,message='',busy=false,dot=null,auto=null;
// What app.js needs to go back to the round after a reload: {id, i: the hole, day, quiet, open: it was on the map}
const note=more=>{try{localStorage.setItem(KEY,JSON.stringify({...JSON.parse(localStorage.getItem(KEY)),...more}))}catch{}},stop=()=>{endAuto();r=null;clearDot();try{localStorage.removeItem(KEY);localStorage.removeItem('track')}catch{}app.quiet(false)};
const clearDot=()=>{dot?.remove();dot=null};
const done=h=>h.score!=null;

function begin(round,i){r=round;message='';clearDot();note({id:r.id,i,day:r.played,quiet:!!r.rules,open:true});app.quiet(!!r.rules);if(r.mode==='auto')startAuto();golfShots.open(r,i)}
function start(round){try{localStorage.removeItem(KEY)}catch{}begin(round,0);app.saveForRound(round.course)}
const next=round=>{const at=round.holes.findIndex(h=>!done(h));return at<0?round.holes.length-1:at};
function resume(round,i=next(round)){begin(round,Math.min(i,round.holes.length-1))}
async function back(){ // after a reload
 let p;try{p=JSON.parse(localStorage.getItem(KEY))}catch{}
 const round=p&&(await golfRounds.kept()).find(x=>x.id===p.id&&x.done===false);if(round)resume(round,p.i||0);else stop();
}
async function finish(round){round.done=true;if(round.mode==='auto')guessClubs(round);await golfRounds.save(round);stop();golfRounds.card(round,round.mode==='auto'?'Round finished. Press a hole number to check its shots and add putts.':'Round finished. You can still change anything in it.')}

// ---- The phone's place ----
// The best reading within a few seconds: {at, acc: meters}. Fails with a sentence for the player.
const GOOD=8,POOR=40,WAIT=12000;
const locate=()=>new Promise((got,fail)=>{
 if(!navigator.geolocation){fail(Error('This browser can\u2019t find your location. Press the map where your ball is.'));return}
 let best=null,id=0;const end=()=>{navigator.geolocation.clearWatch(id);clearTimeout(timer);if(best&&best.acc<=POOR)got(best);else fail(Error(best?`Your location is only known to within ${Math.round(best.acc*1.094)} yards here. Press the map where your ball is.`:'Your location was not found. Press the map where your ball is.'))};
 const timer=setTimeout(end,WAIT);
 id=navigator.geolocation.watchPosition(p=>{const f={at:[p.coords.longitude,p.coords.latitude],acc:p.coords.accuracy};if(!best||f.acc<best.acc)best=f;if(best.acc<=GOOD)setTimeout(end)},
  e=>{if(e.code===1){clearTimeout(timer);navigator.geolocation.clearWatch(id);fail(Error('Location is off for this site. Turn it on in your browser\u2019s settings, or press the map where your ball is.'))}},{enableHighAccuracy:true,maximumAge:0,timeout:WAIT});
});
// ---- Finding the shots automatically, with detect.js. Only while this page is open and the screen is on: a browser gives no location otherwise. ----
// auto: {state: of detect.js, track: every few seconds [lng, lat, meters, seconds], watch, lock, wait: fixes that came while no hole was on the map, run: they are being gone through, saved, seen: the last fix}
const now=()=>Math.round(Date.now()/1000);
function startAuto(){
 if(!window.golfDetect||!tiers.auto){message='Shots are not found automatically here. Press Mark shot at the ball.';return}
 if(auto)return;let kept=null;try{kept=JSON.parse(localStorage.getItem('track'))}catch{}
 auto={...(kept?.id===r.id?{state:kept.state,track:kept.track}:{state:golfDetect.start(),track:[]}),wait:[],saved:now(),seen:0};wake();
}
function endAuto(){if(!auto)return;const a=auto;auto=null;if(a.watch!=null)navigator.geolocation.clearWatch(a.watch);a.lock?.release().catch(()=>{});document.getElementById('dim')?.remove()}
function wake(){ // also when the page comes back: the browser has let go of both by then
 const a=auto;if(!a||document.hidden)return;
 if(a.watch!=null)navigator.geolocation.clearWatch(a.watch);
 a.watch=navigator.geolocation?.watchPosition(p=>feed({at:[p.coords.longitude,p.coords.latitude],acc:p.coords.accuracy,t:Math.round(p.timestamp/1000)||now()}),e=>{if(e.code===1&&auto===a){message='Location is off for this site, so no shots are found. Turn it on in your browser\u2019s settings.';redraw()}},{enableHighAccuracy:true,maximumAge:0});
 navigator.wakeLock?.request('screen').then(l=>{if(auto===a)a.lock=l;else l.release()},()=>{});
}
function keepTrack(){if(!auto)return;auto.saved=now();try{localStorage.setItem('track',JSON.stringify({id:r.id,state:auto.state,track:auto.track}))}catch{}}
addEventListener('pagehide',keepTrack);
document.addEventListener('visibilitychange',()=>{
 if(!auto)return;if(document.hidden){keepTrack();return}
 const gap=auto.seen?Math.round((now()-auto.seen)/60):0;wake();if(gap>1){message=`Nothing was recorded for ${gap} minutes while the screen was off. Add shots you played then by pressing the map.`;redraw()}
});
// Everything the phone reports comes in here, and a recorded round can be put in too.
function feed(f){
 const a=auto;if(!a)return;a.seen=f.t;const l=a.track.at(-1);if(!l||f.t-l[3]>=4)a.track.push([+f.at[0].toFixed(6),+f.at[1].toFixed(6),Math.round(f.acc),f.t]);
 a.wait.push(f);if(now()-a.saved>20)keepTrack();follow(f);return go();
}
// The plan starts where the player is, every 10 yards. Not on the green or while a shot of it is being moved.
function follow(f){
 if(f.acc>15||golfShots.on!==r||golfShots.view!=='plan'||!app.log.ready()||document.querySelector('.spot:active')||here&&app.yards(here,f.at)<10||app.log.onGreen(f.at)||off(f.at,golfShots.hole().line)>80)return;
 here=f.at;walking=true;redraw();
}
const go=()=>{const a=auto;return a&&(a.run??=take(a).catch(e=>console.warn(e)).finally(()=>{a.run=null}))};
async function take(a){
 while(auto===a&&a.wait.length&&golfShots.on===r&&app.log.ready()){
  const i=golfShots.index,here=golfShots.hole(),h=r.holes[i],n=r.holes[i+1],next=n&&app.log.lineOf(n.k,n.n);
  const place=p=>app.log.onGreen(p)?'green':h.end&&next&&app.yards(p,next[0])<30?'next':app.yards(p,here.line[0])<30?'tee':null;
  for(const e of golfDetect.step(a.state,a.wait.shift(),place)){
   const more={src:'auto',t:e.t,acc:Math.round(e.acc),...(e.place==='tee'?{}:{guess:true})}; // a stop on the tee before the first shot can hardly be anything else
   if(e.kind==='stop'){
    if(e.place==='green'&&h.shots.length&&!h.end)golfShots.mark(e.at,more);
    if(e.place==='next'){if(a.state.open)a.state.open.place='tee';await golfShots.open(r,i+1)}
    continue}
   if(e.place==='green'||e.place==='next')continue;
   if(h.end){if(next&&off(e.at,here.line)>60&&off(e.at,next)<40){await golfShots.open(r,i+1);golfShots.mark(e.at,more)}continue} // the tee of the next hole was missed: the player is out on it already
   if(e.place==='tee'?h.shots.length:off(e.at,here.line)>80||h.shots.some(s=>app.yards(s.at,e.at)<15&&s.t>=e.t-60&&s.t<=e.to+60))continue; // back at the tee, far away, or marked by hand
   golfShots.mark(e.at,more);
  }
 }
}
function guessClubs(round){
 const bag=app.log.bag();if(!bag.length)return;
 for(const h of round.holes)h.shots.forEach((s,k)=>{const to=h.shots[k+1]?.at||h.end;if(s.club||s.src!=='auto'||!to)return;const c=golfDetect.club(app.yards(s.at,to),s.lie,bag);if(c){s.club=c;s.guessClub=true;h.at=Date.now()}});
}
function dim(){ // a black screen saves battery, and a pocket hardly presses twice in one place
 const b=el('button',{type:'button',id:'dim',textContent:'Your round is being recorded.\nPress twice to go back to the map.'});let last=-1e9;b.onclick=e=>{if(!e.detail||e.timeStamp-last<800)b.remove();last=e.timeStamp};document.body.append(b);b.focus();
}
function saveTrack(){keepTrack();const a=el('a',{href:URL.createObjectURL(new Blob([localStorage.getItem('track')||'{}'],{type:'application/json'})),download:`dogleg-track-${r?.played||'round'}.json`});a.click();setTimeout(()=>URL.revokeObjectURL(a.href),9000)}

// How far a point is from the line of a hole, in yards.
const off=(p,line)=>{let d=1e9;for(let i=1;i<line.length;i++)for(let k=0;k<=20;k++)d=Math.min(d,app.yards(p,line[i].map((x,j)=>line[i-1][j]+(x-line[i-1][j])*k/20)));return d};
const redraw=()=>golfShots.refresh([r.id],true);
async function find(then){
 if(busy)return;const me=r;busy=true;message='Finding you\u2026';redraw();
 try{const f=await locate();if(r!==me)return;
  const hole=golfShots.hole(),d=off(f.at,hole.line);
  if(d>400){message=`You are ${Math.round(d).toLocaleString('en-US')} yards from hole ${hole.n}. Change the hole, or press the map where your ball is.`;return}
  clearDot();if(golfShots.view!=='plan')dot=new maplibregl.Marker({element:el('div',{className:'logme'})}).setLngLat(f.at).addTo(app.map);message='';here=f.at;walking=false;then(f);
 }catch(e){message=e.message;golfShots.show('shots')}finally{busy=false;if(r===me)redraw()}
}
function far(p){ // the green from here
 const ring=app.log.green(),mid=Math.round(app.yards(p,golfShots.hole().green));if(app.log.onGreen(p))return'You are on the green.';
 const l=ring?.map(q=>app.yards(p,q));return l?`Green: front ${Math.round(Math.min(...l))}, middle ${mid}, back ${Math.round(Math.max(...l))} yards.`:`${mid} yards to the green.`}
const close=f=>` Your location is within ${Math.max(1,Math.round(f.acc*1.094))} yards.`;
const mark=()=>find(f=>{const was=golfShots.mark(f.at,{src:'gps',t:Math.round(Date.now()/1000),acc:Math.round(f.acc)});message=was||(app.log.onGreen(f.at)?'':far(f.at)+close(f))});
const button=(textContent,onclick,main,off)=>el('button',{type:'button',className:'btn'+(main?' main':''),textContent,onclick,disabled:!!off});
// The buttons under the panel of shots.js.
function row(round,i){
 const h=round.holes[i],n=round.holes[i+1],dark=auto?[button('Dark',dim)]:[];
 if(done(h))return el('div',{className:'log-live'},n?button(`Go to hole ${n.n}`,()=>golfShots.open(round,i+1),true):button('Finish round',()=>{golfShots.shut();finish(round)},true));
 return el('div',{className:'log-live'},...dark,button('Distance',()=>find(f=>{message=far(f.at)+close(f)}),false,busy),button(h.shots.length?'Mark shot':'Mark tee shot',mark,true,busy));
}
window.golfLive={feed,saveTrack,get track(){return auto?.track},start,resume,back,finish,stop,row,done,
 get message(){return message},
 moved(round,i){here=null;if(round===r){message='';clearDot();note({i,open:true})}},shown(){if(auto?.wait.length)go()}, // another hole of it is on the map
 edited(){message='';here=null},get here(){return here},get walking(){return walking},
 left(round){if(round!==r)return;clearDot();note({open:false});tiers.say('Your round is still going.',{ms:0,button:'Back to it',run:()=>resume(round,golfShots.index)})}, // the player opened another hole or course
 is:round=>round?.id===r?.id};
}
