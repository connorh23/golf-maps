// A round while it is being played. The player marks each shot at the ball, and the phone's place is read only then. Loads with rounds.js; the panel on the map is the one in shots.js.
{
const KEY='playing',app=golfApp,el=(tag,props={},...kids)=>{const e=Object.assign(document.createElement(tag),props);e.append(...kids);return e};
let r=null,message='',busy=false,dot=null;
// What app.js needs to go back to the round after a reload: {id, i: the hole, day, quiet, open: it was on the map}
const note=more=>{try{localStorage.setItem(KEY,JSON.stringify({...JSON.parse(localStorage.getItem(KEY)),...more}))}catch{}},stop=()=>{r=null;clearDot();try{localStorage.removeItem(KEY)}catch{}app.quiet(false)};
const clearDot=()=>{dot?.remove();dot=null};
const done=h=>h.score!=null;

function begin(round,i){r=round;message='';clearDot();note({id:r.id,i,day:r.played,quiet:!r.practice,open:true});app.quiet(!r.practice);golfShots.open(r,i)}
function start(round){try{localStorage.removeItem(KEY)}catch{}begin(round,0);app.saveForRound(round.course)}
const next=round=>{const at=round.holes.findIndex(h=>!done(h));return at<0?round.holes.length-1:at};
function resume(round,i=next(round)){begin(round,Math.min(i,round.holes.length-1))}
async function back(){ // after a reload
 let p;try{p=JSON.parse(localStorage.getItem(KEY))}catch{}
 const round=p&&(await golfRounds.kept()).find(x=>x.id===p.id&&x.done===false);if(round)resume(round,p.i||0);else stop();
}
async function finish(round){round.done=true;await golfRounds.save(round);stop();golfRounds.card(round,'Round finished. You can still change anything in it.')}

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
// How far a point is from the line of a hole, in yards.
const off=(p,line)=>{let d=1e9;for(let i=1;i<line.length;i++)for(let k=0;k<=20;k++)d=Math.min(d,app.yards(p,line[i].map((x,j)=>line[i-1][j]+(x-line[i-1][j])*k/20)));return d};
const redraw=()=>golfShots.refresh([r.id],true);
async function find(then){
 if(busy)return;const me=r;busy=true;message='Finding you\u2026';redraw();
 try{const f=await locate();if(r!==me)return;
  const hole=golfShots.hole(),d=off(f.at,hole.line);
  if(d>400){message=`You are ${Math.round(d).toLocaleString('en-US')} yards from hole ${hole.n}. Change the hole, or press the map where your ball is.`;return}
  clearDot();dot=new maplibregl.Marker({element:el('div',{className:'logme'})}).setLngLat(f.at).addTo(app.map);message='';then(f);
 }catch(e){message=e.message}finally{busy=false;if(r===me)redraw()}
}
function far(p){ // the green from here
 const ring=app.log.green(),mid=Math.round(app.yards(p,golfShots.hole().green));if(app.log.onGreen(p))return'You are on the green.';
 const l=ring?.map(q=>app.yards(p,q));return l?`Green: front ${Math.round(Math.min(...l))}, middle ${mid}, back ${Math.round(Math.max(...l))} yards.`:`${mid} yards to the green.`}
const close=f=>` Your location is within ${Math.max(1,Math.round(f.acc*1.094))} yards.`;
const mark=()=>find(f=>{const was=golfShots.mark(f.at,{src:'gps',t:Math.round(Date.now()/1000),acc:Math.round(f.acc)});message=was||(app.log.onGreen(f.at)?'':far(f.at)+close(f))});
const button=(textContent,onclick,main,off)=>el('button',{type:'button',className:'btn'+(main?' main':''),textContent,onclick,disabled:!!off});
// The buttons under the panel of shots.js.
function row(round,i){
 const h=round.holes[i],n=round.holes[i+1];
 if(done(h))return el('div',{className:'log-live'},n?button(`Go to hole ${n.n}`,()=>golfShots.open(round,i+1),true):button('Finish round',()=>{golfShots.shut();finish(round)},true));
 return el('div',{className:'log-live'},button('Distance',()=>find(f=>{message=far(f.at)+close(f)}),false,busy),button(h.shots.length?'Mark shot':'Mark tee shot',mark,true,busy));
}
window.golfLive={start,resume,back,finish,stop,row,done,
 get message(){return message},
 moved(round,i){if(round===r){message='';clearDot();note({i,open:true})}}, // another hole of it is on the map
 edited(){message=''},
 left(round){if(round!==r)return;clearDot();note({open:false});tiers.say('Your round is still going.',{ms:0,button:'Back to it',run:()=>resume(round,golfShots.index)})}, // the player opened another hole or course
 is:round=>round?.id===r?.id};
}
