// states/wa.json: a short record per course for the list and the pins. courses/<id>.json: everything else about a course (sets of holes, photo bounds, tees), fetched when the course is opened
// and then added to its short record, so `sets` is there only once that has loaded. geo/<id>.json: outlines. img/<id>.jpg: aerial photo.
// topo/<id>.json: 1-foot contour lines, each [feet, lon, lat, dlon, dlat, ...] in millionths of a degree, every pair after the first relative to the one before.
{
const $=id=>document.getElementById(id);
const still=matchMedia('(prefers-reduced-motion:reduce)').matches;
const empty={type:'FeatureCollection',features:[]};
let courses=[],county,ready=false,course=null,sub=0,hole=null,pins=[],marks=[],loads=0;

// The library names every marker "Map marker" when it goes on the map. Keep the name it was given, and none on markers that only label a line.
{const add=maplibregl.Marker.prototype.addTo;maplibregl.Marker.prototype.addTo=function(m){const e=this.getElement(),name=e.getAttribute('aria-label');add.call(this,m);name===null?e.removeAttribute('aria-label'):e.setAttribute('aria-label',name);return this}}
// What is going on now goes in the small label. What went wrong goes in a note, with a button when trying again can help.
const oops=(text,retry)=>tiers.say(text,{bad:true,ms:retry?0:9000,...(retry?{button:'Try again',run:retry}:{})});
const status=t=>{$('load').hidden=!t;$('load').textContent=t||''};
const el=(tag,props={},...kids)=>{const e=Object.assign(document.createElement(tag),props);e.append(...kids);return e};
const corners=([w,s,e,n])=>[[w,n],[e,n],[e,s],[w,s]];

const map=new maplibregl.Map({container:'map',attributionControl:false,maxZoom:19.5,minZoom:7,center:[-122.2,47.6],zoom:8,
 style:{version:8,sources:{},layers:[{id:'bg',type:'background',paint:{'background-color':'#24392c'}}]}});
map.addControl(new maplibregl.AttributionControl({compact:true,customAttribution:'Imagery: USGS / USDA NAIP. Elevation: USGS 3DEP and Puget Sound Lidar Consortium. Course data: © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>, Overture Maps Foundation. Tee data: <a href="https://opengolfapi.org/attribution">OpenGolfAPI</a>'}));
map.addControl(new maplibregl.NavigationControl({visualizePitch:true}),'bottom-right');
map.addControl(new maplibregl.ScaleControl({unit:'imperial'}),'bottom-left');
// The tilted view is in tilt.js.
const tilt=makeTilt(map,{points:()=>logging?.plan&&plan?.ball?ballPoints():null,low:()=>logging?$('dock').offsetHeight+40:0,hole:()=>hole,course:()=>course,view:()=>holeView,features:()=>features,relief:()=>relief,scene:()=>renderHole.load(sceneOf(course)),id:()=>sceneOf(course),on:()=>!!hole&&terrainAt(),art:()=>artOn(),green:()=>greenView,
 drawn:()=>artLayer&&artPic,elev:()=>tint&&map.getLayer('elev')?{canvas:tint.g.canvas,corners:tint.corners,key:[elevKey,tint.lo,tint.hi].join(),opacity:elev.opacity/100}:null,above:'edge-topo-0.25',
 mpp:v=>mppOf(v),status:t=>{if(t||$('load').textContent==='Standing up the trees')status(t)},say:t=>tiers.say(t,{ms:9000}),changed:()=>{if(map.getSource('topo')){drawTopo();drawDense();drawDetail()}}});
map.getContainer().append($('elev-key'),$('load'));

let logging=null,fromBall=null; // the shots of a round on the map: see leaveLog. fromBall: {key,plan}, the rest of a hole from where the ball lies
const planless=()=>!!logging&&!logging.plan; // the shots are being edited, so the plan is off the map
// Camera that shows every point with the map turned to `bearing`.
function frame(points,bearing,most=19){
 const box=map.getContainer(),W=box.clientWidth,H=box.clientHeight;
 const tall=W<H,pad={t:tall||!hole?66:44,b:course?(logging?Math.max(logging.room,$('dock').offsetHeight):$('dock').offsetHeight)+(W<=1100?34:26):30,x:Math.min(54,W*.12)}; // clear of the buttons on top and the hole bar
 const a=-bearing*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
 const p=points.map(q=>{const m=maplibregl.MercatorCoordinate.fromLngLat(q);return[m.x*c-m.y*s,m.x*s+m.y*c]});
 const xs=p.map(q=>q[0]),ys=p.map(q=>q[1]);
 const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
 const w=W-2*pad.x,h=H-pad.t-pad.b;
 const scale=Math.min(w/(x1-x0||1e-9),h/(y1-y0||1e-9)); // px per mercator unit
 const zoom=Math.min(most,Math.log2(scale/512)),px=512*2**zoom;
 const cx=(x0+x1)/2,cy=(y0+y1)/2-(pad.t-pad.b)/2/px;
 return{center:new maplibregl.MercatorCoordinate(cx*c+cy*s,-cx*s+cy*c).toLngLat(),zoom,bearing,across:x1-x0,tall:y1-y0};
}
function fit(points,bearing=0){
 map.resize();map.stop();
 if(hole&&tilt.fly())return;
 const{center,zoom,bearing:b}=frame(points,bearing);
 map[still?'jumpTo':'flyTo']({center,zoom,bearing:b,pitch:hole?tilt.pitch():0,duration:1400,essential:true});
}
// A hole runs left to right on a wide map and bottom to top on a tall one, with the tee and green level.
// A dogleg is tilted up to 20 degrees when that makes it lie flatter, so it can be shown larger.
function holeCamera(h,plan){
 const box=map.getContainer(),wide=box.clientWidth>box.clientHeight,base=bearingOf(h.line)-(wide?90:0);
 const pts=[...h.fit,...(plan?[plan.tee]:[]),...(plan?.pts||[]).slice(0,-1).map(t=>t.at)];
 let best=null;
 for(let t=0;t<=20;t+=2.5)for(const b of[base+t,base-t]){const f=frame(pts,b),gain=wide?f.tall:f.across;if(!best||gain<best.gain*.93)best={gain,b}}
 return{pts,...frame(pts,best.b),W:box.clientWidth,H:box.clientHeight};
}
function fitHole(h){map.resize();holeView=holeCamera(h,plan);fit(holeView.pts,holeView.bearing);drawArt()}
let holeView=null;
// The rest of the hole, from the ball. The rendering stays the one of the whole hole, so nothing is drawn again for it.
const ballPoints=()=>[...starts(),...(greenRings()?.[0]||[])];
function fitBall(){
 if(!plan?.ball||tilt.fly()||tilt.active())return;const pts=ballPoints(),{center,zoom,bearing}=frame(pts,holeView?.bearing||0,18);
 map.stop();map[still?'jumpTo':'flyTo']({center,zoom,bearing,duration:900,essential:true});
}
const bearingOf=l=>{const a=maplibregl.MercatorCoordinate.fromLngLat(l[0]),b=maplibregl.MercatorCoordinate.fromLngLat(l[l.length-1]);return Math.atan2(b.x-a.x,a.y-b.y)*180/Math.PI};

// Shot planner: start (back tee), drive and green points, all draggable. Moved points are kept per hole until reload.
let driver=250,fairways=[],plan=null,movers=new Map(),tags=[];
// What a hole looks like at first: rendering at half relief, white contours at medium density and 25% strength, no elevation colors, no outlines.
// Changes a person makes are kept, but map settings saved before these defaults were chosen are dropped once.
try{if(localStorage.getItem('look')!=='2'){for(const k of['rendering','relief','contours','elevation'])localStorage.removeItem(k);localStorage.setItem('look','2')}}catch{}
// Points and notes that were changed and not saved yet. They are also kept in this browser as `drafts`, so they are still there after a reload. Only holes changed here are written, so another tab's stay.
let edits=0,draftTimer=0;const unwritten=new Set();
const touch=k=>{unwritten.add(k);clearTimeout(draftTimer);draftTimer=setTimeout(writeDrafts,400)};
const plans=new class extends Map{set(k,p){p.edit=++edits;touch(k);return super.set(k,p)}delete(k){touch(k);return super.delete(k)}};
const storedDrafts=()=>{try{const d=JSON.parse(localStorage.getItem('drafts'));return d&&typeof d==='object'?d:{}}catch{return{}}};
function writeDrafts(){
 clearTimeout(draftTimer);if(!unwritten.size)return;const all=storedDrafts();
 for(const k of unwritten){const p=plans.get(k);if(p)all[k]={tee:p.tee,pts:p.pts,note:p.note,stale:p.stale||undefined};else delete all[k]}
 unwritten.clear();try{Object.keys(all).length?localStorage.setItem('drafts',JSON.stringify(all)):localStorage.removeItem('drafts')}catch{}
}
function readDrafts(){
 for(const[k,d]of Object.entries(storedDrafts()))if(isPoint(d?.tee)&&Array.isArray(d.pts)&&d.pts.length&&d.pts.length<=MAX_PTS&&d.pts.every(t=>isPoint(t?.at)))
  plans.set(k,{tee:d.tee,pts:d.pts.map(t=>({at:t.at,shape:goodShape(t.shape),aim:goodAim(t.aim),grip:t.grip>0?+t.grip:null,card:isPoint(t.card)?t.card:null})),note:typeof d.note==='string'?d.note:'',stale:d.stale===true,moved:true});
 unwritten.clear();clearTimeout(draftTimer);
}
addEventListener('pagehide',writeDrafts);document.addEventListener('visibilitychange',()=>{if(document.hidden)writeDrafts()});
// Saved course plans: the three points and a note for each hole, kept in this browser. The key is course / set of holes / hole.
let saved=new Map();
const isPoint=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite);
function readSaved(){try{saved=new Map(Object.entries(JSON.parse(localStorage.getItem('plans'))||{}).filter(([,p])=>p&&isPoint(p.tee)&&isPoint(p.green)&&(p.drive===null||isPoint(p.drive))))}catch{saved=new Map()}}
readSaved();
function keepSaved(change){ // reads first, so a plan saved in another tab is not lost
 readSaved();const before=new Map(saved);change(saved);
 try{localStorage.setItem('plans',JSON.stringify(Object.fromEntries(saved)));return true}catch{saved=before;return false}
}
const savedAt=h=>saved.get(course.id+'/'+sub+'/'+h.n),unsaved=h=>plans.has(course.id+'/'+sub+'/'+h.n);
// Tees. A course's `tees` holds, for each set of holes, its tees from longest to shortest and, for each hole, their [yards, lng, lat, 1 when no tee box is mapped there]
// in the same order. The tees a person plays are kept per set of holes; without a choice they are the longest ones, and without a list the mapped back tee.
let teePicks={},placing=false;
function readTees(){try{const t=JSON.parse(localStorage.getItem('tees'));teePicks=t&&typeof t==='object'?t:{}}catch{teePicks={}}}
readTees();
const teesOf=(c=course,k=sub)=>c?.tees?.[k]||null;
const teeOf=(c=course,k=sub)=>{const l=teesOf(c,k)?.tees;return l?l.find(t=>t.id===teePicks[c.id+'/'+k])||l[0]:null};
const teeRow=(h,c=course,k=sub)=>{const d=teesOf(c,k);return d?.holes[h.n]?.[d.tees.indexOf(teeOf(c,k))]||null};
const teeSpot=h=>{const r=teeRow(h);return r?[r[1],r[2]]:h.line[0]};
const teeYards=(h,c,k)=>{const r=teeRow(h,c,k),a=r&&teeOf(c,k).about;return(a===1||a?.includes?.(+h.n)?'about ':'')+(r?.[0]??h.yds)+' yds'};
// A start point that sits on none of the hole's tees was placed by hand. It stays put when other tees are picked; the rest follow the choice, saved plans included.
const byHand=(h,p)=>!!p&&![h.line[0],...(teesOf()?.holes[h.n]||[]).map(r=>[r[1],r[2]])].some(q=>yards(p,q)<2);
const startOf=(h,p)=>byHand(h,p)?p:teeSpot(h);
const plannedIn=c=>{let n=0;for(const k of saved.keys())if(k.startsWith(c.id+'/'))n++;return n};
// Favorites: courses by id and holes by the same key as their plan, each {on, at}. Removed ones stay with on:false, so that a removal can be told apart from one never added.
let favs={};
function readFavs(){try{favs=Object.fromEntries(Object.entries(JSON.parse(localStorage.getItem('favorites'))||{}).filter(([,f])=>f&&typeof f.on==='boolean'&&f.at>0))}catch{favs={}}}
readFavs();
const isFav=k=>!!favs[k]?.on;
function setFav(k,on){
 readFavs();const before=favs;favs={...favs,[k]:{on,at:Date.now()}};
 try{localStorage.setItem('favorites',JSON.stringify(favs))}catch{favs=before;oops('The favorite could not be saved. This browser is not letting the page store anything.')}
 drawFavs();if(on)tiers.favorited();
}
const drawFavs=()=>{const at=$('list').scrollTop;drawList(true);$('list').scrollTop=at;drawBar()};
addEventListener('storage',e=>{if(e.key==='favorites'&&courses.length){readFavs();drawFavs()}});
const STAR='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/></svg>';
const starButton=(k,name)=>{const b=el('button',{className:'star',innerHTML:STAR,title:isFav(k)?'Remove from favorites':'Add to favorites',onclick:()=>{const i=[...document.querySelectorAll('#list .star')].indexOf(b);setFav(k,!isFav(k));const all=document.querySelectorAll('#list .star');(document.querySelector(`#list .star[data-k="${k}"]`)||all[Math.min(i,all.length-1)])?.focus({preventScroll:true})}});
 b.dataset.k=k;b.setAttribute('aria-label',`Favorite ${name}`);b.setAttribute('aria-pressed',isFav(k));return b};
// The bag: 13 clubs, putter not counted, each with the distance it usually goes. An empty name is an unused slot.
const CLUBS={Woods:['Driver','Mini driver','2 wood','3 wood','4 wood','5 wood','7 wood','9 wood','11 wood'],Hybrids:['1 hybrid','2 hybrid','3 hybrid','4 hybrid','5 hybrid','6 hybrid','7 hybrid','8 hybrid'],
 Irons:['1 iron','2 iron','3 iron','4 iron','5 iron','6 iron','7 iron','8 iron','9 iron'],Wedges:['Pitching wedge','Gap wedge','Approach wedge','Sand wedge','Lob wedge',...[44,46,48,50,52,54,56,58,60,62,64].map(d=>d+'° wedge')]};
const NAMES=Object.values(CLUBS).flat(),SLOTS=13,okYds=d=>d>=10&&d<=400;
const START=[['Driver',250],['3 wood',230],['5 wood',215],['3 hybrid',205],['4 iron',195],['5 iron',185],['6 iron',175],['7 iron',163],['8 iron',150],['9 iron',138],['Pitching wedge',125],['Gap wedge',110],['Sand wedge',95]];
const startBag=(d=250)=>START.map(([club,y])=>({club,yds:Math.round(y*d/250)}));
let bag=null;
function readBag(){
 if(!tiers.clubs){bag=startBag();return} // without saved clubs, usual distances place the points and stand in for the club behind "plays like". Only the arcs name them
 bag=null;try{const b=JSON.parse(localStorage.getItem('bag'));if(Array.isArray(b)&&b.length===SLOTS&&b.every(c=>c&&(c.club===''||NAMES.includes(c.club))&&okYds(c.yds)))bag=b;
 if(!bag){const d=+localStorage.getItem('driver');bag=startBag(d>=50&&d<=400?d:250)}}catch{}
 bag=bag||startBag();
}
readBag();
const inBag=()=>bag.filter(c=>c.club).sort((x,y)=>y.yds-x.yds);
const teeClub=()=>bag.find(c=>c.club==='Driver')||inBag()[0]; // the club that sets the driver point
function useBag(){ // after any change to the bag
 if(tiers.clubs)try{localStorage.setItem('bag',JSON.stringify(bag))}catch{}
 const t=teeClub(),d=t?t.yds:driver;
 if(d!==driver){driver=d;for(const[k,p]of plans)if(!saved.has(k)){p.stale=true;touch(k)}if(hole)redrive()}else if(plan)measure();
}
driver=teeClub()?.yds||250;
const RAD=Math.PI/180,MY=6371008.8*1.0936133; // yards
const kx=p=>Math.cos(p[1]*RAD);
const yards=(a,b)=>MY*RAD*Math.hypot((b[0]-a[0])*Math.cos((a[1]+b[1])/2*RAD),b[1]-a[1]);
const along=(a,b,d)=>{const t=d/(yards(a,b)||1);return[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]};
const inside=(p,rings)=>{let odd=false;for(const r of rings)for(let i=0,j=r.length-1;i<r.length;j=i++)if(r[i][1]>p[1]!==r[j][1]>p[1]&&p[0]<(r[j][0]-r[i][0])*(p[1]-r[i][1])/(r[j][1]-r[i][1])+r[i][0])odd=!odd;return odd};
// Where the hole's centre line is `d` straight yards from the tee.
function onLine(line,d){
 for(let i=1;i<line.length;i++)if(yards(line[0],line[i])>=d){
  let lo=0,hi=yards(line[i-1],line[i]);
  for(let k=0;k<30;k++){const m=(lo+hi)/2;yards(line[0],along(line[i-1],line[i],m))<d?lo=m:hi=m}
  return along(line[i-1],line[i],lo)}
 return null;
}
// A spot `d` yards from `from`, in the middle of the fairway that the centre line ahead crosses or passes closest to.
function fairwaySpot(h,from,ahead,d){
 const line=[from,...ahead],c=onLine(line,d);if(!c)return null;
 const a0=Math.atan2(c[1]-from[1],(c[0]-from[0])*kx(from)),at=o=>{const a=a0+o,r=d/MY/RAD;return[from[0]+Math.cos(a)*r/kx(from),from[1]+Math.sin(a)*r]};
 const step=2/d,runs=[];let run=null; // 2-yard steps
 const sweep=(yds,list)=>{const n=Math.min(Math.ceil(yds/2),Math.floor(1.2/step));run=null;for(let i=-n;i<=n;i++){if(list.some(f=>inside(at(i*step),f))){if(!run)runs.push(run=[i,i]);run[1]=i}else run=null}};
 // This hole's own fairways first, looking wider if needed, then any fairway close by.
 const spots=line.slice(1).flatMap((b,i)=>{const L=yards(line[i],b);return Array.from({length:Math.ceil(L/10)},(_,k)=>along(line[i],b,k*10))});
 const own=fairways.filter(f=>spots.some(s=>inside(s,f))||f[0].some(v=>yards(v,h.green)<40));
 for(const[yds,list]of[[45,own],[100,own],[45,fairways]])if(!runs.length)sweep(yds,list);
 if(!runs.length)return c;
 const gap=r=>r[0]<=0&&r[1]>=0?0:Math.min(Math.abs(r[0]),Math.abs(r[1]));
 const best=runs.sort((p,q)=>gap(p)-gap(q))[0];
 return at((best[0]+best[1])/2*step);
}
// The centre line's corners that are still ahead of a point beside it.
function lineAhead(line,p){
 const k=kx(p);let best=Infinity,n=1;
 for(let i=1;i<line.length;i++){const[A,B]=[line[i-1],line[i]],X=(B[0]-A[0])*k,Y=B[1]-A[1],t=Math.max(0,Math.min(1,((p[0]-A[0])*k*X+(p[1]-A[1])*Y)/(X*X+Y*Y||1))),d=Math.hypot(A[0]*k+X*t-p[0]*k,A[1]+Y*t-p[1]);if(d<best){best=d;n=t>.999&&i<line.length-1?i+1:i}}
 return line.slice(n);
}
// The points a hole starts with, short of the green: none on a par 3, one on a par 4 and two on a par 5, however long the hole is. The first is at driver distance, or nearer when the
// green is, leaving 80 yards or half the hole. The second is the longest other club away, or nearer to leave 100 yards or half of what remains. Holes with no known par get one if the driver can't reach.
function startPoints(h,tee){
 const L=yards(tee,h.green),out=[];
 if(h.par===3||!(h.par>3)&&L-driver<25)return out;
 out.push(fairwaySpot(h,tee,lineAhead(h.line,tee),L-driver>=25?driver:Math.max(L/2,L-80)));
 if(h.par>=5&&out[0]){const from=out[0],left=yards(from,h.green),next=inBag().find(c=>c!==teeClub())?.yds||driver;out.push(fairwaySpot(h,from,lineAhead(h.line,from),Math.min(next,Math.max(left/2,left-100))))}
 return out.filter(Boolean);
}
// A plan is {tee, pts, note, moved}. pts are the points the shots are aimed at, in order, the last one normally on the green. Each is {at, shape, aim, grip, card}, with the shape of the shot that ends there and what its player aims at: aim is {at, name}, both optional. grip is how far along the aim line its handle was slid, card where its card was dragged to.
// Saved plans hold the first of several as `drive`, the last as `green` and any between as `mid`. Their shapes, `aims`, `grips` and `cards` go by the same names, with m0, m1 and so on for the ones between.
const MAX_PTS=8,NAME_MAX=24,shapeKey=(i,n)=>i===n-1?'green':i?'m'+(i-1):'drive';
function targetsOf(s){const l=[s.drive,...(Array.isArray(s.mid)&&s.drive&&s.mid.every(isPoint)?s.mid.slice(0,MAX_PTS-2):[]),s.green].filter(Boolean);return l.map((at,i)=>({at,shape:goodShape(s.shape?.[shapeKey(i,l.length)]),aim:goodAim(s.aims?.[shapeKey(i,l.length)]),grip:s.grips?.[shapeKey(i,l.length)]>0?+s.grips[shapeKey(i,l.length)]:null,card:isPoint(s.cards?.[shapeKey(i,l.length)])?s.cards[shapeKey(i,l.length)]:null}))}
function goodAim(a){const o={};if(isPoint(a?.at))o.at=a.at;if(typeof a?.name==='string'&&a.name.trim())o.name=a.name.trim().slice(0,NAME_MAX);return o.at||o.name?o:null}
const starts=()=>[plan.tee,...plan.pts.map(t=>t.at)]; // where each shot starts, then the end of the last
const planKey=()=>course.id+'/'+sub+'/'+hole.n;
function freshPlan(h){const s=savedAt(h);if(s)return{tee:startOf(h,s.tee),pts:targetsOf(s),note:s.note||'',moved:false};const tee=teeSpot(h);return{tee,pts:[...startPoints(h,tee),h.green].map(at=>({at,shape:null})),note:'',moved:false}}
// A new driver distance places the points short of the green again. Points that were added or taken away stay so.
function replace(h,p){const f=startPoints(h,p.tee),n=p.pts.length-1;if(n)f.slice(0,n===f.length?n:1).forEach((at,i)=>p.pts[i].at=at);p.stale=false}
const keepPlan=()=>{plan.moved=true;if(!plan.ball)plans.set(planKey(),plan)}; // after any change to the plan on the map
// The plan from where the ball lies, while a round is played: the points that are still ahead. The hole's own plan stays as it is. Without one, the next points are a club's length away.
function ballPlan(ball){
 const key=planKey(),kept=fromBall?.key===key?fromBall.plan:null;if(kept&&yards(kept.tee,ball)<1)return kept;
 const base=kept?.moved?kept:plans.get(key)||freshPlan(hole),end=base.pts.at(-1).at,left=yards(ball,end);let pts;
 if(base.moved||savedAt(hole))pts=base.pts.filter((t,i,l)=>i===l.length-1||yards(t.at,end)<left-25).map(t=>({...t,aim:t.aim&&{...t.aim}}));
 else{
  const far=inBag().find(c=>c!==teeClub())?.yds||driver,at=[];
  for(let from=ball;!quiet&&at.length<3&&yards(from,hole.green)>far+20;from=at.at(-1)){const L=yards(from,hole.green),p=fairwaySpot(hole,from,lineAhead(hole.line,from),Math.min(far,Math.max(L/2,L-100)));if(!p)break;at.push(p)}
  pts=[...at,hole.green].map(at=>({at,shape:null}))}
 fromBall={key,plan:{tee:ball,pts,note:base.note||'',moved:!!kept?.moved,ball:true}};return fromBall.plan;
}
function clearPlan(){bending&&(bending.grip=false);stopBend();if(namer){namer.m.remove();namer=null}for(const m of[...movers.values(),...tags,...bends,...bendTags,...playMarks])m.remove();closeTree();marked=[];map.getSource('trees').setData(empty);map.getSource('leash').setData(empty);movers=new Map();tags=[];bends=[];bendTags=[];playMarks=[];plan=null;aimed=null;hideArcs();arcEnds=[];sweep=null;drawEnds();map.getSource('shots').setData(empty);drawRings();drawProfile()}
let opened=null; // which cards were open, so drawing the same hole again, as when its outlines arrive, does not close them
function drawPlan(){
 const same=hole&&opened?.key===planKey();opened={key:hole?planKey():'',open:same?(tags.length?tags.map(m=>m.open):opened.open):[]};
 clearPlan();$('clubs').hidden=$('clubs-2').hidden=!hole;$('reset').hidden=true;drawSave();if(!hole){$('shots').textContent='';return}
 loadGround();
 if(planless())return;
 const key=planKey();plan=logging?.ball?ballPlan(logging.ball):plans.get(key)||freshPlan(hole);
 if(plan.stale){replace(hole,plan);touch(key)}
 placePoints();measure();drawTees();sweepEnds();
}
// This hole's green, and whether a point is on it. A hole without a mapped green gets a 15 yard circle.
function greenRings(){return features.filter(f=>f.properties.k==='green').flatMap(f=>f.geometry.type==='Polygon'?[f.geometry.coordinates]:f.geometry.coordinates).find(g=>inside(hole.green,g))}
const onGreen=p=>{const g=greenRings();return g?inside(p,g):yards(p,hole.green)<15};
function greenCenter(){
 const r=greenRings()?.[0];if(!r)return hole.green;const o=r[0];let A=0,X=0,Y=0;
 for(let i=0,j=r.length-1;i<r.length;j=i++){const[a,b]=[r[j],r[i]],k=(a[0]-o[0])*(b[1]-o[1])-(b[0]-o[0])*(a[1]-o[1]);A+=k;X+=(a[0]+b[0]-2*o[0])*k;Y+=(a[1]+b[1]-2*o[1])*k}
 return A?[o[0]+X/3/A,o[1]+Y/3/A]:hole.green;
}
// Moves a point. Off the green, the last point gets a new one after it in the middle of the green. Onto the green, it takes the place of the point that was there and becomes the last.
// was: the points as they were when the move began, so that a point only passing over the green changes nothing.
const moveStart=t=>({pts:plan.pts,seen:onGreen(t.at),extra:null});
function movePoint(t,at,was){
 t.at=at;let pts=was.pts;
 if(onGreen(at)){was.seen=true;pts=[...pts.filter(o=>o!==t&&!onGreen(o.at)),t]}
 else if(was.seen&&pts.at(-1)===t&&pts.length<MAX_PTS)pts=[...pts,was.extra||={at:greenCenter(),shape:null}];
 const changed=pts.length!==plan.pts.length||pts.some((o,i)=>o!==plan.pts[i]);plan.pts=pts;if(changed)placePoints();
}
const pointName=i=>i===plan.pts.length-1?'Green point':['Driver point','Second point','Third point'][i]||`Point ${i+1}`;
// One marker for the start and each point. Markers stay with their point when others come and go, so the one being dragged is not lost.
function placePoints(){
 const key=planKey(),all=['tee',...plan.pts];
 for(const[t,m]of movers)if(!all.includes(t)){m.remove();movers.delete(t)}
 if(aimed&&!all.includes(aimed))aimed=null;
 all.forEach((t,i)=>{
  const tee=t==='tee',where=()=>tee?plan.tee:t.at;let m=movers.get(t);
  if(!m){
   const b=el('button',{className:'spot'},el('i',{textContent:tee?hole.n:''}));let was=null;
   m=new maplibregl.Marker({element:b,draggable:true}).setLngLat(where()).addTo(map);movers.set(t,m);
   if(!tee)b.title='Drag to move';
   let dragged=false;b.addEventListener('pointerdown',()=>{dragged=false});m.on('dragstart',()=>{dragged=true});
   b.onclick=()=>{if(!tee&&!dragged)pressGreen(t.at);dragged=false};
   const moved=()=>{const p=m.getLngLat(),at=[p.lng,p.lat];if(tee)plan.tee=at;else{clearTimeout(ringTimer);aimed=t;movePoint(t,at,was||=moveStart(t))}
    keepPlan();measure();if(!tee)showArcs(starts()[plan.pts.indexOf(t)],at)};
   m.on('drag',moved);m.on('dragend',()=>{was=null;aim(null);hideArcs(2500);if(tee)stopPlacing()});
   b.onkeydown=e=>{const d={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[e.key];if(!d)return;
    e.preventDefault();e.stopPropagation();const p=map.project(m.getLngLat());m.setLngLat(map.unproject([p.x+d[0]*4,p.y+d[1]*4]));moved();was=null;ringTimer=setTimeout(()=>aim(null),1200);hideArcs(2500);if(tee)stopPlacing()};
  }
  const b=m.getElement(),last=i===all.length-1;for(const[c,on]of[['tee',tee],['drive',!tee&&!last],['green',last]])b.classList.toggle(c,on);
  b.setAttribute('aria-label',(tee?`Hole ${hole.n} start`:pointName(i-1))+'. Drag it, or use the arrow keys, to move it.'+(!tee&&last?' Press it to see the slopes of the green.':''));
 });
}
// While an aim point moves: arcs from where the shot starts, for the suggested club and for one club longer and shorter.
let arcTags=[],arcTimer=0;
function hideArcs(ms=0){clearTimeout(arcTimer);const off=()=>{for(const t of arcTags)t.remove();arcTags=[];map.getSource('arcs').setData(empty)};ms?arcTimer=setTimeout(off,ms):off()}
function showArcs(from,to){
 clearTimeout(arcTimer);if(quiet){hideArcs();return}
 const d=yards(from,to),up=upTo(from,to),all=inBag(),pickd=choose(d,up)?.c;if(!pickd||d<1){hideArcs();return}
 const reach=c=>Math.max(5,c.yds-slopeYds(c.club,up)); // where the club's own distance comes down at the height of the target
 const longer=all.filter(c=>c.yds>pickd.yds).pop(),shorter=all.find(c=>c.yds<pickd.yds),dir=Math.atan2(to[1]-from[1],(to[0]-from[0])*kx(from));
 const point=(r,a)=>[from[0]+Math.cos(a)*r/MY/RAD/kx(from),from[1]+Math.sin(a)*r/MY/RAD];
 const set=[[longer,'range',1,1],[shorter,'range',1,-1],[pickd,'stock',-1,0]].filter(x=>x[0]);
 map.getSource('arcs').setData({type:'FeatureCollection',features:set.map(([c,k])=>{const r=reach(c),s=Math.min(.75,Math.max(.16,38/r));return{type:'Feature',properties:{k},geometry:{type:'LineString',coordinates:Array.from({length:33},(_,i)=>point(r,dir-s+s*i/16))}}})});
 const p=map.project(from),q=map.project(to),L=Math.hypot(q.x-p.x,q.y-p.y)||1,ux=(q.x-p.x)/L,uy=(q.y-p.y)/L;
 while(arcTags.length<set.length)arcTags.push(new maplibregl.Marker({element:el('div',{className:'arc-tag'})}).setLngLat(from).addTo(map));
 while(arcTags.length>set.length)arcTags.pop().remove();
 set.forEach(([c,k,side,out],i)=>{const e=arcTags[i].getElement(),r=reach(c),s=Math.min(.75,Math.max(.16,38/r)),lands=Math.round(r);e.textContent=lands===c.yds?`${c.club} ${c.yds}`:`${c.club} lands ${lands}`;e.classList.toggle('stock',k==='stock');
  const push=out*(Math.abs(ux)*(e.offsetWidth/2+5)+Math.abs(uy)*15),edge=side*-1*(Math.abs(uy)*(e.offsetWidth/2+3)+Math.abs(ux)*13); // outward along the shot, and past the end of the arc
  arcTags[i].setLngLat(point(r,dir+side*s)).setOffset([ux*push-uy*edge,uy*push+ux*edge])});
 placeTags();
}
// "Plays like" distance. A ball comes down at an angle, so ground that is higher than the start stops it early and lower ground lets it fly on, by
// height / tan(landing angle). Landing angles by club are the middle of TrackMan's PGA Tour and LPGA Tour averages; clubs it does not list sit between their neighbors.
// (support.trackmangolf.com, Tour averages.) Wind, temperature, roll and how high the course is above sea level are not included.
const LAND={Driver:37.5,'Mini driver':39,'2 wood':40,'3 wood':41,'4 wood':43,'5 wood':45,'7 wood':46,'9 wood':47,'11 wood':48,
 '1 hybrid':43,'2 hybrid':44,'3 hybrid':45,'4 hybrid':46,'5 hybrid':47,'6 hybrid':48,'7 hybrid':48.5,'8 hybrid':48.5,
 '1 iron':42,'2 iron':43,'3 iron':44,'4 iron':45.5,'5 iron':47,'6 iron':48,'7 iron':48.5,'8 iron':48.5,'9 iron':49,'Pitching wedge':50};
let playsLike=true;const readPlaysLike=()=>{try{playsLike=localStorage.getItem('playsLike')!=='false'}catch{}};readPlaysLike();
const slopeYds=(club,up)=>playsLike&&up?up/3/Math.tan((LAND[club]??51)*Math.PI/180):0; // yards that `up` feet add to a shot with this club
// The club whose own distance best matches what the shot plays like with that club.
function choose(d,up){
 let best=null;for(const c of inBag()){const plays=d+slopeYds(c.club,up),off=Math.abs(c.yds-plays);if(!best||off<best.off)best={c,plays:Math.max(1,Math.round(plays)),off}}
 return best;
}
// Yards that a shot plays past the longest club, or 0 when that club gets there. A few yards over are let go, since distances are only what the player usually hits.
const SPARE=10;
const named=()=>tiers.clubs&&!quiet; // whether shots suggest a club
const pastBag=k=>{const over=k&&named()&&k.c===inBag()[0]?k.plays-k.c.yds:0;return over>SPARE?over:0};
// How a shot compares with its club's stock distance: yards over it, or under it as a negative number. It counts what the shot plays like, as the choice of club does.
const offStock=k=>k&&named()?k.plays-k.c.yds:0;
const upTo=(a,b)=>{const u=heightAt(b)-heightAt(a);return u===u?Math.round(u)||0:null}; // feet, or null before the heights have loaded
// Ground height in feet at a point, averaged over 3 m, once this course's height grid has loaded.
let ground=null;
// Without Pro, only a course's sample holes have terrain, from files that hold just the ground around them.
let quiet=false; // a round is being played by the Rules of Golf, which don't allow measuring heights or suggesting clubs then (4.3a), so they are off. See golfApp.quiet
const terrainAt=(h=hole,c=course)=>tiers.terrain||!!c?.sample&&(!h||c.sets[0].holes.includes(h)&&c.sample.includes(h.n));
const sceneOf=c=>tiers.terrain?c.id:c.id+'-sample';
function heightAt(p){
 if(quiet||!terrainAt())return NaN;
 const s=ground?.id===course?.id&&ground.s;if(!s)return NaN;
 const x=Math.round((p[0]-s.w)*s.kx-.5),y=Math.round((s.n-p[1])*s.ky-.5);if(x<1||y<1||x>s.W-2||y>s.H-2)return NaN;
 let t=0;for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++)t+=s.z[(y+j)*s.W+x+i];return(t/9+s.base)/.3048006096;
}
function loadGround(){const c=course;if(terrainAt()&&ground?.id!==c.id)renderHole.load(sceneOf(c)).then(s=>{if(c===course){ground={id:c.id,s};if(plan)measure();drawSlopes()}}).catch(()=>{})} // without it, shots just show no height
// Trees in the way of a shot. A ball climbs to RISE times the shot's length and comes down along the shape in FLIGHT, by club: flights simulated with lift and drag matched to
// TrackMan's tour averages, scaled to the length of the shot. Clubs that were not simulated sit between their neighbors. Wind and bounces are not included.
const RISE={Driver:.116,'Mini driver':.118,'2 wood':.12,'3 wood':.122,'4 wood':.128,'5 wood':.135,'7 wood':.145,'9 wood':.155,'11 wood':.165,
 '1 hybrid':.12,'2 hybrid':.125,'3 hybrid':.133,'4 hybrid':.143,'5 hybrid':.155,'6 hybrid':.165,'7 hybrid':.18,'8 hybrid':.19,
 '1 iron':.12,'2 iron':.125,'3 iron':.131,'4 iron':.143,'5 iron':.158,'6 iron':.162,'7 iron':.184,'8 iron':.192,'9 iron':.2,'Pitching wedge':.216};
const FLIGHT=[0,.162,.341,.53,.712,.871,.976,.988,.861,.542,0],NEAR_MISS=15; // height at each tenth of the shot, as a share of the highest point; feet of clearance that still count as close
const ballHeight=(club,yds,u)=>{const i=Math.min(9,Math.floor(u*10));return yds*3*(RISE[club]??.24)*(FLIGHT[i]+(FLIGHT[i+1]-FLIGHT[i])*(u*10-i))}; // feet above a level line to the target
// A shaped shot covers everything between its aim line and its curve, since a ball that curves less than planned comes down in between.
// The trees under a shot that the ball hits or only just clears: [{at, r: crown radius in m, h: height in ft, gap: feet between ball and tree, below 0 for a hit, yds: how far along the shot, key: its name in `dimmed`}], nearest the start first.
function treesUnder(l){
 const s=ground?.id===course?.id&&ground.s;if(!s||l.up===null||l.d<20)return[];
 const xy=p=>[(p[0]-s.w)*s.kx,(s.n-p[1])*s.ky],[ax,ay]=xy(l.a),[bx,by]=xy(l.b),X=bx-ax,Y=by-ay,L=Math.hypot(X,Y),n=Math.ceil(l.d/1.5),sh=l.t.shape,z0=heightAt(l.a),path=[];
 const[ex,ey]=sh?endAt(sh,1):[1,0];
 for(let i=0;i<=n;i++){const u=i/n;if(u*l.d<10)continue;const[x,y]=xy(sh?offAim(l.a,l.b,sh,u*ex,ey*u**LATE):along(l.a,l.b,l.d*u));const[X0,Y0]=sh?xy(offAim(l.a,l.b,sh,u*straightShare(sh),0)):[x,y];path.push([x,y,z0+l.up*u**1.5+ballHeight(l.club,l.d,u),X0-x,Y0-y,u*l.d])}
 const wide=L*(sh?Math.abs(ey)*straightShare(sh):0)+7,far=L*(sh?straightShare(sh):1)+7,found=[];
 for(const[x,y,h]of s.T){
  const f=((x-ax)*X+(y-ay)*Y)/L,e=Math.abs((x-ax)*Y-(y-ay)*X)/L;if(e>wide||f<0||f>far)continue;
  const r=Math.min(6.2,1.7+h*.16);let gap=1e9,at=0,top;
  for(let i=0;i<path.length;i++){const q=path[i],w=q[3]*q[3]+q[4]*q[4],k=w?Math.max(0,Math.min(1,((x-q[0])*q[3]+(y-q[1])*q[4])/w)):0,d=Math.hypot(q[0]+q[3]*k-x,q[1]+q[4]*k-y); // to the nearest point between curve and aim line
   if(d>=r)continue;top??=heightAt([s.w+x/s.kx,s.n-y/s.ky]);const g=q[2]-top-h*(1-.4*(d/r)**2)/.3048006096;if(g<gap){gap=g;at=i}}
  if(gap<NEAR_MISS){const p=[s.w+x/s.kx,s.n-y/s.ky];if(!features.some(f=>['green','tee','bunker'].includes(f.properties.k)&&(f.geometry.type==='Polygon'?[f.geometry.coordinates]:f.geometry.coordinates).some(g=>inside(p,g))))found.push({at:p,r,h:Math.round(h/.3048006096),gap,i:at,yds:Math.round(path[at][5]),key:course.id+':'+p.map(v=>v.toFixed(6))})}
 }
 return found.sort((a,b)=>a.i-b.i);
}
// Marks them on the map: a red glow for a hit, and a white dashed circle for one the ball clears. The card of the shot says so too.
let marked=[],treeTip=null,dimmed=new Set();try{dimmed=new Set(JSON.parse(localStorage.getItem('dimmed'))||[])}catch{} // trees marked now; the open note about one; trees whose circle was dimmed, on this device
function drawTrees(legs){
 const all=new Map();
 for(const l of legs){
  l.trees=treesUnder(l);l.warn='';l.hit=false;const hit=l.trees.filter(t=>t.gap<0),est=ground?.s.est>2?'about ':'';
  for(const t of l.trees)if(!(all.get(t.key)?.gap<=t.gap))all.set(t.key,{...t,club:named()&&l.club});
  if(!l.trees.length)continue;
  const low=l.trees.reduce((a,b)=>b.gap<a.gap?b:a);
  l.warn=hit.length?`${est}${Math.max(...hit.map(t=>t.h))} ft tree${hit.length>1?'s':''} in the way`:`clears ${l.trees.length>1?'trees':'a tree'} by ${est}${Math.round(low.gap)} ft`;
  l.hit=!!hit.length;
 }
 marked=[...all.values()];markTrees();
}
// A circle fits its tree, but never gets too small to see or press: at least 13 pixels from middle to edge.
const treeRing=t=>t.gap<0?t.r+.6:Math.max(t.r+1,13*perPx()*.3048006096);
function markTrees(){
 map.getSource('trees').setData({type:'FeatureCollection',features:marked.map(t=>({type:'Feature',properties:{k:t.gap<0?'hit':dimmed.has(t.key)?'dim':'clear'},geometry:{type:'Polygon',coordinates:[Array.from({length:49},(_,i)=>{const a=i%48*Math.PI/24,r=treeRing(t)/ground.s.kx;return[t.at[0]+Math.cos(a)*r,t.at[1]+Math.sin(a)*r*ground.s.kx/ground.s.ky]})]}}))});
 if(treeTip){const t=marked.find(t=>t.key===treeTip.key);t?fillTreeTip(t):closeTree()}
}
// The marked tree at a point on the screen, with a little room for fingers around small ones.
function treeUnder(p){
 let best=null,near=1e9;const m=perPx()*.3048006096;
 for(const t of marked){const q=map.project(t.at),d=Math.hypot(q.x-p.x,q.y-p.y);if(d<Math.max(phone.matches?16:9,treeRing(t)/m)&&d<near){near=d;best=t}}
 return best;
}
// Pressing a marked tree opens a note about it, where its circle can be dimmed.
function openTree(t){
 closeTree();const e=el('div',{className:'tree-tip',role:'group'});for(const n of['mousedown','touchstart','click','dblclick'])e.addEventListener(n,x=>x.stopPropagation(),{passive:true});
 const under=map.project(t.at).y<250;treeTip={key:t.key,under,m:new maplibregl.Marker({element:e,anchor:under?'top':'bottom'}).setLngLat(t.at).addTo(map)};e.setAttribute('aria-label','Tree');fillTreeTip(t);
}
function fillTreeTip(t){
 const e=treeTip.m.getElement(),far=treeRing(t)/(perPx()*.3048006096)+7;treeTip.m.setOffset([0,treeTip.under?far:-far]);
 const gap=Math.max(1,Math.round(Math.abs(t.gap))),off=dimmed.has(t.key),held=e.contains(document.activeElement)&&document.activeElement.className;
 const dim=el('button',{type:'button',className:'dim',textContent:off?'Brighten circle':'Dim circle'}),shut=el('button',{type:'button',className:'shut',textContent:'Close'});
 dim.onclick=()=>{off?dimmed.delete(t.key):dimmed.add(t.key);try{localStorage.setItem('dimmed',JSON.stringify([...dimmed].slice(-400)))}catch{}markTrees()};shut.onclick=closeTree;
 e.replaceChildren(el('b',{},`${t.h} ft tree`),el('span',{},t.gap<0?`The ball is about ${gap} ft too low`:`The ball clears it by about ${gap} ft`),el('span',{},`${t.yds} yds into the ${t.club?t.club[0].toLowerCase()+t.club.slice(1)+' ':''}shot`),
  ...(ground.s.est>2?[el('span',{},'Tree height is a guess from the photo')]:[]),el('div',{},...(t.gap<0?[]:[dim]),shut));
 e.classList.toggle('hit',t.gap<0);if(held)e.querySelector('.'+held)?.focus({preventScroll:true});
}
function closeTree(){treeTip?.m.remove();treeTip=null}
map.on('zoomend',()=>{if(marked.length)markTrees()});
// The card beside a target. Closed, it shows the club and the actual distance, an orange dot for a curve, and a red or sand outline for trees.
// A number on sand is how far the shot plays past the longest club. Pressing the card opens a scorecard with a name for every number. The switch in the Layers menu keeps all cards open; each card can still be closed by hand.
// A card finds its own place beside the target until it is dragged. Then its middle stays where it was dropped on the ground, kept as `card` on the point, with a line to the
// target. Dropping it on its target, or Delete, lets it find its own place again.
let keepCards=false;const readCards=()=>{try{keepCards=localStorage.getItem('cards')==='open'}catch{}};readCards();
const CURVE='<svg width="18" height="11" viewBox="0 0 18 11" aria-hidden="true"><path d="M1.5 9C6 1 12 1 16.5 9"/></svg>';
function newCard(i){
 const e=el('button',{className:'yds',type:'button'}),m=new maplibregl.Marker({element:e});m.open=opened?.open[i]??keepCards;
 const pin=at=>{const t=m.leg.t;t.card=at;m.setLngLat(at||t.at);keepPlan();drawSave();placeTags();drawLeash()};
 const middle=()=>{const b=map.getContainer().getBoundingClientRect(),c=e.getBoundingClientRect();return[c.left+c.width/2-b.left,c.top+c.height/2-b.top]};
 const put=(x,y)=>{const b=map.getContainer();pin(map.unproject([Math.max(20,Math.min(b.clientWidth-20,x)),Math.max(20,Math.min(b.clientHeight-20,y))]).toArray())};
 let hold=null,dragged=false;for(const n of['mousedown','touchstart'])e.addEventListener(n,x=>{if(!placing)x.stopPropagation()},{passive:true}); // the map stays still under a card being dragged
 e.onpointerdown=x=>{dragged=false;if(placing||hold||x.button>0)return;const[cx,cy]=middle();hold={id:x.pointerId,x:x.clientX,y:x.clientY,dx:cx-x.clientX,dy:cy-x.clientY,far:x.pointerType==='mouse'?4:9};e.setPointerCapture(x.pointerId)};
 e.onpointermove=x=>{if(x.pointerId!==hold?.id||!plan||!tags.includes(m))return;if(!dragged&&Math.hypot(x.clientX-hold.x,x.clientY-hold.y)<hold.far)return;dragged=true;e.classList.add('held');put(x.clientX+hold.dx,x.clientY+hold.dy)};
 e.onpointerup=e.onpointercancel=x=>{if(x.pointerId!==hold?.id)return;hold=null;e.classList.remove('held');if(!dragged||!plan||!tags.includes(m))return;
  const[cx,cy]=middle(),p=map.project(m.leg.t.at);if(Math.abs(p.x-cx)<e.offsetWidth/2&&Math.abs(p.y-cy)<e.offsetHeight/2)pin(null)};
 e.onkeydown=x=>{const d={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[x.key],back=m.leg.t.card&&['Delete','Backspace'].includes(x.key);if(!d&&!back)return;
  x.preventDefault();x.stopPropagation();if(back)pin(null);else{const[cx,cy]=middle();put(cx+d[0]*10,cy+d[1]*10)}};
 e.title='Press to open or close. Drag to move, and drop on the target to put it back.';
 e.onclick=x=>{if(placing)return;x.stopPropagation();if(dragged){dragged=false;return}m.open=!m.open;fillCard(m);placeTags()};e.ondblclick=x=>x.stopPropagation();
 return m;
}
// Lines from the cards that were dragged to their targets.
const drawLeash=()=>map.getSource('leash').setData({type:'FeatureCollection',features:(plan?.pts||[]).filter(t=>t.card).map(t=>({type:'Feature',properties:{},geometry:{type:'LineString',coordinates:[t.card,t.at]}}))});
function fillCard(m){
 const e=m.getElement(),l=m.leg,span=(c,...kids)=>el('span',{className:c},...kids),like=playsLike&&l.up!==null,club=named()&&l.club,curve=l.t.shape&&curveName(l.a,l.b,l.t.shape,' yd');
 const cell=(name,value,c='')=>span('cell '+c,span('name',...[name].flat()),span('num',value)),strip=(c,t)=>span('strip '+c,t);
 if(m.open){
  const bend=curve&&strip('curve',curve);if(bend)bend.insertAdjacentHTML('afterbegin',CURVE);
  e.replaceChildren(...[span('head',club||'Shot'),span('cells',cell('Yards',`${l.d}`),...(l.up===null?[]:[cell([l.up<0?'Down':'Up',span('wide','hill')],`${Math.abs(l.up)} ft`)]),...(like?[cell('Plays like',`${l.plays}`,'like')]:[])),
   bend,l.past&&strip('close',l.past),l.stock&&strip('stock',l.stock),l.warn&&strip(l.hit?'hit':'close',l.warn[0].toUpperCase()+l.warn.slice(1))].filter(Boolean));
 }else e.replaceChildren(span('brief',...(club?[club]:[]),span('num',club?`${l.d}`:`${l.d} yds`),...(l.off?[span(l.past?'over':'over calm',`${l.off>0?'+':'\u2212'}${Math.abs(l.off)}`)]:[]),...(curve?[span('bent')]:[])));
 e.classList.toggle('open',m.open);e.classList.toggle('bad',l.hit);e.classList.toggle('near',!!(l.warn||l.past)&&!l.hit);
 e.setAttribute('aria-expanded',m.open);
 e.setAttribute('aria-label',[club||'Shot',`${l.d} yards`,like&&`plays like ${l.plays}`,l.past||l.stock,curve,l.warn].filter(Boolean).join(', '));
}
function measure(){
 const say=l=>{const more=[playsLike&&l.up!==null&&`plays like ${l.plays} yds`,named()&&l.club,l.up===null?'':l.up?`${Math.abs(l.up)} ft ${l.up>0?'uphill':'downhill'}`:'level',l.t.shape&&curveName(l.a,l.b,l.t.shape,' yd'),l.t.aim?.name&&'aim at '+l.t.aim.name,l.past||l.off&&l.stock,l.warn].filter(Boolean).join(', ');return`${l.d} yds${more&&` (${more})`}`};
 const from=starts();plan.pts.forEach((t,i)=>followAim(t,from[i]));const legs=plan.pts.map((t,i)=>({t,a:from[i],b:t.at,d:Math.round(yards(from[i],t.at)),up:upTo(from[i],t.at)}));
 for(const l of legs){const k=choose(l.d,l.up);l.club=k?.c.club||'';l.plays=k?k.plays:l.d;l.off=offStock(k);l.past=pastBag(k)?`${l.off} yds past your ${l.club}`:'';l.stock=k&&named()&&!l.past?l.off?`${Math.abs(l.off)} yds ${l.off>0?'over':'under'} stock ${k.c.yds}`:`Stock ${k.c.yds} yds`:''}
 for(const l of legs)playShare.set(l.t,playsLike&&l.up!==null&&l.d&&Math.abs(l.plays-l.d)>=3?l.plays/l.d:1);
 drawTrees(legs);drawShots(legs);drawMarks(legs);drawProfile();
 while(tags.length>legs.length)tags.pop().remove();
 while(tags.length<legs.length)tags.push(newCard(tags.length).setLngLat(legs[0].a).addTo(map));
 legs.forEach((l,i)=>{tags[i].setLngLat(l.t.card||l.b);tags[i].leg=l;fillCard(tags[i])});drawLeash();
 $('shots').textContent=legs.length>1?`Start to driver point ${say(legs[0])}, then ${legs.slice(1).map((l,i)=>`${say(l)} to the ${pointName(i+1).toLowerCase()}`).join(', then ')}`:`Start to green point ${say(legs[0])}`;
 drawSave();drawRings();placeTags();
}
// The plays-like mark of a shot whose slope counts for 3 yards or more: a bar across its line where the same shot would finish on flat ground, past the target uphill and short of it
// downhill, a stretch from there to the target, true to scale, and the number. When the bar would sit on the target's own ring, only the number shows, with its arrow.
let playMarks=[];const playShare=new WeakMap(); // for each shot, what it plays like as a share of its real length
const RING=14,CLEAR=17; // pixels: the edge of a target's ring, and the shortest gap that shows a bar
function drawMarks(legs){
 while(playMarks.length>legs.length)playMarks.pop().remove();
 while(playMarks.length<legs.length){const e=el('div',{className:'plays'},el('i',{className:'gap'}),el('i',{className:'end'}),el('span'));e.setAttribute('aria-hidden','true');playMarks.push(new maplibregl.Marker({element:e}).setLngLat(legs[0].a).addTo(map))}
 legs.forEach((l,i)=>{const e=playMarks[i].getElement();playMarks[i].setLngLat(l.b);e.hidden=playShare.get(l.t)===1;e.lastChild.textContent=`${l.plays>l.d?'\u25b2':'\u25bc'} plays ${l.plays}`});
}
// The elevation widget over the hole bar: the ground from the start through each target point to the green, along straight lines. It opens by default except on phones, where it starts as a tab.
let folded=null;try{folded=localStorage.getItem('profile')}catch{}
const profileOpen=()=>folded?folded==='open':!phone.matches;
function drawProfile(){
 const on=!!plan&&!!hole&&!quiet&&terrainAt(),open=on&&profileOpen(),c=document.body.classList;
 $('profile').hidden=!on;$('profile').classList.toggle('folded',!open);c.toggle('profiled',open);c.toggle('profile-tab',on&&!open);$('profile-fold').setAttribute('aria-expanded',open);if(!open)return;
 const at=starts(),far=[0];for(let i=1;i<at.length;i++)far.push(far[i-1]+yards(at[i-1],at[i]));
 const total=far.at(-1),N=120,land=[];let i=1;
 for(let n=0;n<=N;n++){const d=total*n/N;while(i<at.length-1&&d>far[i])i++;const h=heightAt(along(at[i-1],at[i],Math.min(d-far[i-1],far[i]-far[i-1])));if(h===h)land.push([d,h])}
 const box=$('profile-view'),from=heightAt(at[0]),tops=at.map(heightAt);
 if(!total||land.length<N*.9||tops.some(h=>h!==h)){box.replaceChildren();$('profile-say').textContent=ground?.id===course.id?'No heights for part of this hole':'Loading heights';return}
 const W=Math.max(120,box.clientWidth-20),up=tops.map(h=>Math.round(h-from)),start=plan.ball?'ball':'start',ft=u=>u?`${u>0?'+':'\u2212'}${Math.abs(u)} ft`:'0 ft';
 const hs=land.map(p=>p[1]),low=Math.min(...hs),high=Math.max(...hs),span=Math.max(30,high-low),x=d=>9+(W-18)*d/total,y=h=>64-(h-(low+high)/2+span/2)/span*40; // at least 30 ft from bottom to top, so a flat hole looks flat
 const line=land.map(([d,h])=>`${x(d).toFixed(1)} ${y(h).toFixed(1)}`).join('L'),put=(n,a,t)=>{const e=document.createElementNS('http://www.w3.org/2000/svg',n);for(const k in a)e.setAttribute(k,a[k]);if(t!==undefined)e.textContent=t;return e};
 const svg=put('svg',{viewBox:`0 0 ${W} 82`,role:'img','aria-label':`Ground along the hole. ${at.slice(1).map((_,k)=>`${pointName(k)}, ${Math.round(far[k+1])} yards from the ${start}: ${up[k+1]?`${Math.abs(up[k+1])} feet ${up[k+1]>0?'above':'below'} it`:'level with it'}`).join('. ')}.`});
 svg.append(put('path',{class:'land',d:`M${line}L${x(total)} 68L${x(0)} 68Z`}),put('path',{class:'top',d:`M${line}`}));
 let edge=-99;at.forEach((_,k)=>{const X=x(far[k]),Y=y(tops[k]),last=k===at.length-1,anchor=k?last?'end':'middle':'start',tx=k?last?W:X:0;
  if(k)svg.append(put('path',{class:'drop',d:`M${X} 14V${Y-6}M${X} ${Y+6}V68`}));
  svg.append(put('circle',{class:'mark',cx:X,cy:Y,r:5.5}),put('circle',{class:'dot',cx:X,cy:Y,r:1.75}));
  const left=anchor==='start'?0:anchor==='end'?W-46:X-23;if(left<edge+4&&!last)return;if(last&&left<edge+4)for(const e of [...svg.querySelectorAll(`[data-k="${k-1}"]`)])e.remove(); // the green keeps its numbers when two points are too close for both
  edge=left+46;svg.append(put('text',{x:tx,y:10,'text-anchor':anchor,'data-k':k},k?ft(up[k]):plan.ball?'Ball':'Start'),put('text',{class:'soft',x:tx,y:81,'text-anchor':anchor,'data-k':k},k?`${Math.round(far[k])} yds`:'0'))});
 box.replaceChildren(svg);const end=up.at(-1);$('profile-say').textContent=end?`Green is ${Math.abs(end)} ft ${end>0?'above':'below'} the ${start}`:`Green is level with the ${start}`;
}
// Shaped shots. A shot can start along an aim line that points away from its target and curve back to it. Dragging the shot line sideways sets the
// aim point; dragging it back onto the line makes the shot straight again. A shape is kept per shot as t, how far along the shot the aim point sits (0 to 1),
// and a, the angle in radians from the target line to the aim line (left is positive), so it holds when the points move. Only a is drawn: the grip sits at gripAt.
const AIM='#de7348'; // the aim line and what goes with it; index.html has the same color for its handle
const MAX_BEND=20*Math.PI/180;let bends=[],bendTags=[],bending=null,leftHanded=false;
function readHand(){try{leftHanded=localStorage.getItem('hand')==='left'}catch{leftHanded=false}}
readHand();
const isShape=s=>s&&Number.isFinite(s.t)&&Number.isFinite(s.a)&&s.a!==0&&Math.abs(s.a)<=MAX_BEND+.001&&s.t>0&&s.t<=1;
const goodShape=s=>isShape(s)?{t:s.t,a:s.a}:null;
// The point `along` (a share of the shot's length) down the target line and `left` of it, both seen from the start.
function offLine(from,to,along,left){const c=kx(from),x=(to[0]-from[0])*c,y=to[1]-from[1];return[from[0]+(x*along-y*left)/c,from[1]+y*along+x*left]}
// A curved shot comes up shorter than the same shot hit straight, by about 0.8 times the square of its curve as a share of the distance: 2% for a curve of 15%. That is the middle of
// 12 clubs simulated with level and tilted spin (irons lose less than woods). So the aim line, which shows the shot hit straight, reaches past the target.
const straightShare=s=>1+.8*Math.sin(s.a)**2;
const aimPoint=(from,to,s,t=straightShare(s))=>offLine(from,to,t*Math.cos(s.a),t*Math.sin(s.a));
// A spot seen from the start along the aim line: x forward and y back toward the target line, as shares of the shot's length. And where the shot ends when it takes `share` of its curve.
const offAim=(from,to,s,x,y)=>offLine(from,to,x*Math.cos(s.a)+y*Math.sin(s.a),x*Math.sin(s.a)-y*Math.cos(s.a));
const endAt=(s,share)=>{const S=straightShare(s);return[S-(S-Math.cos(s.a))*share*share,share*Math.sin(s.a)]};
// What the player aims at can be a landmark far past the target, {at, name}. It stays where it is on the ground, so moving the start or the target changes the curve instead.
// A landmark more than MAX_BEND off the target line is out of use until the points come back in range.
const isFar=t=>!!(t.aim?.at&&t.aim.used);
function shareOf(from,to,p){const c=kx(from),X=(to[0]-from[0])*c,Y=to[1]-from[1],x=(p[0]-from[0])*c,y=p[1]-from[1],L=X*X+Y*Y||1e-12;return[(x*X+y*Y)/L,(y*X-x*Y)/L]} // the opposite of offLine
function followAim(t,from){
 if(!t.aim?.at)return;const[along,left]=shareOf(from,t.at,t.aim.at),a=Math.atan2(left,along);t.aim.used=Math.abs(a)<=MAX_BEND+.002;
 t.shape=t.aim.used&&Math.abs(a)>.005?{t:.8,a:+Math.max(-MAX_BEND,Math.min(MAX_BEND,a)).toFixed(4)}:null;
}
// The ball leaves along the aim line and drifts off it, slowly at first and faster toward the end.
// share: how much of the planned curve the ball takes, for the lighter lines: a third and two thirds of it, and OVER, a third and two thirds too much, which finish past the target.
const OVER=[4/3,5/3];
// LATE is how the curve builds up: distance to this power. Ball flights simulated with lift and drag matched to TrackMan's tour averages gave 1.9 to 2.1 for every club, with the driver
// at the top: about a quarter of the curve has shown halfway and more than half of it comes in the last third, because sideways drift builds with the square of time while drag slows the ball.
const LATE=2.1;
function flight(from,to,s,share=1){
 if(!s)return[from,to];
 const[X,Y]=endAt(s,share);return Array.from({length:41},(_,i)=>{const u=i/40;return i===40&&share===1?to:offAim(from,to,s,u*X,Y*u**LATE)});
}
// The arc joins the ends of the aim line, the one third and two thirds curves and the target, and goes on, dashed, to the ends of the shots that curve too much. It draws itself from the aim line outward when a hole opens and when a curve is let go.
let arcEnds=[],sweep=null,sweepFrame=0;
const endsArc=(from,to,s)=>Array.from({length:51},(_,i)=>i===30?to:offAim(from,to,s,...endAt(s,i/30)));
function drawEnds(){
 cancelAnimationFrame(sweepFrame);const now=performance.now(),u=sweep?Math.min(1,(now-sweep.at)/1100):1,on=u<1?u*u*(3-2*u):1,features=[];
 for(const{t,c}of arcEnds){const k=sweep&&(!sweep.t||sweep.t===t)?on*50:50,n=Math.floor(k),line=c.slice(0,n+1);if(k>n)line.push(along(c[n],c[n+1],yards(c[n],c[n+1])*(k-n)));
  for(const[over,part]of[[0,line.slice(0,31)],[1,line.slice(30)]])if(part.length>1)features.push({type:'Feature',properties:{over},geometry:{type:'LineString',coordinates:part}});}
 map.getSource('ends').setData({type:'FeatureCollection',features});
 if(u<1)sweepFrame=requestAnimationFrame(drawEnds);else sweep=null;
}
function sweepEnds(t){if(matchMedia('(prefers-reduced-motion:reduce)').matches||!arcEnds.some(e=>!t||e.t===t))return;sweep={t,at:performance.now()};drawEnds()}
const curveName=(from,to,s,unit)=>{const yds=Math.max(1,Math.round(yards(from,to)*Math.sin(Math.abs(s.a))));return`${yds}${unit} ${s.a<0!==leftHanded?'draw':'fade'}`}; // aimed right of the target, a right-hander's ball turns left: a draw
function drawShots(legs){
 const line=(k,c)=>({type:'Feature',properties:{k},geometry:{type:'LineString',coordinates:c}});
 map.getSource('shots').setData({type:'FeatureCollection',features:legs.flatMap(l=>{const s=l.t.shape;return s?[line('target',[l.a,l.b]),line('aim',[l.a,aimPoint(l.a,l.b,s)]),line('part',flight(l.a,l.b,s,1/3)),line('part',flight(l.a,l.b,s,2/3)),...OVER.map(n=>line('over',flight(l.a,l.b,s,n))),line('flight',flight(l.a,l.b,s))]:[line('flight',[l.a,l.b])]}).concat(legs.flatMap(l=>isFar(l.t)?[line('reach',[l.t.shape?aimPoint(l.a,l.b,l.t.shape):l.b,l.t.aim.at])]:[]))});
 arcEnds=legs.flatMap(l=>l.t.shape?[{t:l.t,c:endsArc(l.a,l.b,l.t.shape)}]:[]);drawEnds();
 for(const a of[bends,bendTags])while(a.length>legs.length)a.pop().remove();
 while(bends.length<legs.length){const b=el('button',{className:'bend',title:'Drag sideways to shape this shot, or along the line, even past its end, to choose where to aim. Press to name it.'},el('i'));bends.push(new maplibregl.Marker({element:b}).setLngLat(legs[0].a).addTo(map))}
 while(bendTags.length<legs.length)bendTags.push(new maplibregl.Marker({element:el('div',{className:'bend-tag'})}).setLngLat(legs[0].a).addTo(map));
 legs.forEach((l,i)=>{const s=l.t.shape,b=bends[i].getElement(),t=bendTags[i].getElement();
  b.classList.toggle('on',!!s||isFar(l.t));
  b.setAttribute('aria-label',(s?`Aim point, ${curveName(l.a,l.b,s,' yard')}`:'Straight shot')+`. Drag it sideways, or use the left and right arrow keys, to shape ${i===legs.length-1?'the shot to the green':i?`shot ${i+1}`:'the drive'}. Up and down move the aim point nearer or farther, and Enter names it.${s||isFar(l.t)?' Press Delete for a plain straight shot.':''}`);
  b.onkeydown=e=>{const step={ArrowLeft:1,ArrowRight:-1}[e.key],go={ArrowUp:1,ArrowDown:-1}[e.key];if(!step&&!go&&e.key!=='Enter'&&!((s||l.t.aim)&&['Delete','Backspace'].includes(e.key)))return;e.preventDefault();e.stopPropagation();
   if(e.key==='Enter'){nameAim(l.t,true);return}
   if(go){const a=l.t.shape?.a||0,S=straightShare({a}),L=(p=>Math.hypot(p[1].x-p[0].x,p[1].y-p[0].y))([l.a,l.b].map(p=>map.project(p))),n=gripAt(l.t,l.a,L)+go*.1;
    if(n>S+.01)putAim(l.t,offLine(l.a,l.b,n*Math.cos(a),n*Math.sin(a)));else{if(l.t.aim?.at)putAim(l.t,null);slide(l.t,n,S);placeTags()}return}
   if(!step)l.t.aim=l.t.grip=null;
   const now=l.t.shape,n=step?Math.round((now?.a||0)*180/Math.PI*2+step)/2:0;setBend(l.t,n?{t:now?.t||.8,a:Math.max(-MAX_BEND,Math.min(MAX_BEND,n*Math.PI/180))}:null);sweepEnds(l.t)};
  const name=l.t.aim?.name;t.hidden=!s&&!name;t.replaceChildren(...(name?[el('b',{textContent:name})]:[]),...(s?[curveName(l.a,l.b,s,' yd')]:[]))});
}
// Sets or, with null, takes away the landmark a shot is aimed at. Its name stays.
function putAim(t,at){t.aim={...t.aim,at:at||undefined};if(!t.aim.at&&!t.aim.name)t.aim=null;keepPlan();measure()}
// The landmark's name: typed, or picked from what the course data shows at that spot. It is kept as it is typed.
let namer=null;
function closeNamer(){if(!namer)return;const n=namer;namer=null;n.m.remove();if(plan)measure()}
function aimIdeas(p){
 const l=[],s=ground?.id===course.id&&ground.s,near=(g,m)=>g.some(q=>yards(q,p)*.9144<m);
 if(s){const x=(p[0]-s.w)*s.kx,y=(s.n-p[1])*s.ky;let best=0;for(const t of s.T)if(Math.abs(t[0]-x)<9&&Math.abs(t[1]-y)<9)best=Math.max(best,t[2]);
  if(best>4)l.push(`${Math.round(best/.3048)} ft tree`,'Tree line');
  if(s.bld.some(b=>{for(let i=1;i<b.length;i+=2)if(Math.hypot(b[i]/2-x,b[i+1]/2-y)<14)return true}))l.unshift('Building')}
 for(const[k,n]of[['bunker','Bunker'],['green','Green']])if(features.some(f=>f.properties.k===k&&(f.geometry.type==='Polygon'?[f.geometry.coordinates]:f.geometry.coordinates).some(g=>inside(p,g)||near(g[0],7))))l.unshift(n);
 return l.slice(0,3);
}
function nameAim(t,focus){
 closeNamer();const i=plan.pts.indexOf(t);if(i<0||!bends[i])return;const at=bends[i].getLngLat();
 const input=el('input',{type:'text',maxLength:NAME_MAX,placeholder:'Name this aim point',value:t.aim?.name||'',autocomplete:'off',enterKeyHint:'done'});input.setAttribute('aria-label','Name of the aim point');
 const set=v=>{v=v.trim();t.aim={...t.aim,name:v||undefined};if(!t.aim.at&&!v)t.aim=null;keepPlan();drawSave()};
 const box=el('form',{className:'aim-name'},el('div',{},input,el('button',{textContent:'Done'})),el('p',{},...aimIdeas([at.lng,at.lat]).map(n=>el('button',{type:'button',textContent:n,onclick:()=>{set(n);closeNamer()}}))));
 input.oninput=()=>set(input.value);const done=()=>{closeNamer();bends[plan.pts.indexOf(t)]?.getElement().focus({preventScroll:true})};box.onsubmit=e=>{e.preventDefault();done()};box.onkeydown=e=>{e.stopPropagation();if(e.key==='Escape')done()};
 for(const n of['mousedown','touchstart','dblclick','wheel'])box.addEventListener(n,e=>e.stopPropagation(),{passive:true});
 namer={t,m:new maplibregl.Marker({element:box}).setLngLat(at).addTo(map)};placeTags();if(focus)input.select();
}
function setBend(p,s){if(isFar(p)){const from=starts()[plan.pts.indexOf(p)],n=Math.hypot(...shareOf(from,p.at,p.aim.at)),a=s?.a||0;p.aim.at=offLine(from,p.at,n*Math.cos(a),n*Math.sin(a))}p.shape=s?{t:+s.t.toFixed(2),a:+s.a.toFixed(4)}:null;keepPlan();measure()}
// The handle of a shot sits on its aim line, `grip` of the shot's length from the start: near the target until it is slid along the line, with the name of the curve beside it, on the
// side away from the target line. It keeps ROOM pixels from the start and the target, which would cover it. A straight shot too short on screen to hold a handle shows none.
const ROOM=38;
function gripAt(t,from,L){ // L: the length of the shot on screen
 const a=t.shape?.a||0,far=isFar(t),g=far?Math.hypot(...shareOf(from,t.at,t.aim.at)):Math.min(t.grip||1-42/L,straightShare({a})),c=Math.cos(a),side=L*Math.sin(a),gap=Math.sqrt(Math.max(0,ROOM*ROOM-side*side))/L,k=playShare.get(t)??1;
 const at=Math.abs(g-c)<gap?c+(g<c?-gap:gap):g,short=!a&&!far&&(1-k)*L>CLEAR&&at<1&&at>k-22/L; // on the stretch of a downhill shot's plays-like mark: the handle moves back to where that begins
 return Math.max(Math.min(.5,ROOM/L),short?k-22/L:at);
}
function placeBends(){
 const pts=starts();
 plan.pts.forEach(({at:to,shape:s},i)=>{const from=pts[i],p=map.project(from),q=map.project(to),L=Math.hypot(q.x-p.x,q.y-p.y)||1;
  if(!bends[i])return;const far=isFar(plan.pts[i]);bends[i].getElement().hidden=!s&&!far&&L<110;const g=gripAt(plan.pts[i],from,L),a=s?.a||0;bends[i].setLngLat(offLine(from,to,g*Math.cos(a),g*Math.sin(a)));
  const naming=namer?.t===plan.pts[i],e=bendTags[i].getElement();e.style.visibility=naming?'hidden':'';
  if(naming){const f=namer.m.getElement(),w=f.offsetWidth/2+8,h=f.offsetHeight/2,o=map.project(bends[i].getLngLat()),{clientWidth:W,clientHeight:H}=map.getContainer(),down=o.y+2*h+30<H-80;
   namer.m.setLngLat(bends[i].getLngLat()).setOffset([Math.max(w,Math.min(W-w,o.x))-o.x,Math.max(h+66,down?o.y+h+20:o.y-h-20)-o.y])}
  if(e.hidden)return;const side=s?-Math.sign(s.a):1,ux=(q.x-p.x)/L,uy=(q.y-p.y)/L,push=Math.abs(uy)*e.offsetWidth/2+Math.abs(ux)*e.offsetHeight/2+16;
  bendTags[i].setLngLat(bends[i].getLngLat()).setOffset([-uy*side*push,ux*side*push])});
}
// Places for dragging a shot into shape: pixels on screen, or in the tilted view, where the screen is no plan of the ground, pixels on a flat map of the same scale.
const plane=p=>{if(!tilt.active())return map.project(p);const m=maplibregl.MercatorCoordinate.fromLngLat(p),k=512*2**map.getZoom(),b=map.getBearing()*RAD;return{x:(m.x*Math.cos(b)+m.y*Math.sin(b))*k,y:(m.y*Math.cos(b)-m.x*Math.sin(b))*k}};
const planeAt=(x,y)=>tilt.active()?plane(map.unproject([x,y])):{x,y};
// The shot whose line (its aim line, once shaped) is under a spot on screen, if any, and how far off the line the spot is.
function legUnder(x,y,reach){
 if(!plan)return null;const pts=starts();let best=null;
 plan.pts.forEach(({at:to,shape:s},i)=>{const c=[pts[i],s?aimPoint(pts[i],to,s):to].map(p=>map.project(p));
  for(let j=1;j<c.length;j++){const a=c[j-1],b=c[j],X=b.x-a.x,Y=b.y-a.y,t=Math.max(0,Math.min(1,((x-a.x)*X+(y-a.y)*Y)/(X*X+Y*Y||1))),px=a.x+X*t,py=a.y+Y*t,d=Math.hypot(px-x,py-y);if(d<=reach&&(!best||d<best.d))best={i,d,dx:x-px,dy:y-py}}});
 return best;
}
function bendTo(x,y,mx=x,my=y){ // the aim point, and the pointer that holds it
 ({x,y}=planeAt(x,y));({x:mx,y:my}=planeAt(mx,my));
 const{t,from,to,grip}=bending,p=plane(from),q=plane(to),X=q.x-p.x,Y=q.y-p.y,L=Math.hypot(X,Y)||1,ax=((x-p.x)*X+(y-p.y)*Y)/L,off=((y-p.y)*X-(x-p.x)*Y)/L; // off: pixels right of the line, on screen
 const now=t.shape?.a||0,R=Math.hypot(ax,off),turn=-Math.atan2(off,ax)-now;bending.s0??=R*Math.cos(turn);
 // Sliding the handle along the aim line leaves the line where it is, until the drag clearly goes sideways.
 if(grip&&!bending.free&&Math.abs(R*Math.sin(turn))>Math.max(bending.touch?12:8,.2*Math.abs(R*Math.cos(turn)-bending.s0)))bending.free=true;
 let a=now,g=R*Math.cos(turn)/L;
 if(!grip||bending.free){
  a=Math.max(-MAX_BEND,Math.min(MAX_BEND,-Math.atan2(off,Math.max(ax,L*.12))));g=ax>0?R/L:0;
  if(Math.min(Math.abs(off),Math.abs((my-p.y)*X-(mx-p.x)*Y)/L)<(bending.touch?6:4))a=0; // back over the line: straight
 }
 if(a!==now)bending.turned=true;
 if(grip){
  const S=straightShare({a});if((g-S)*L>6){putAim(t,offLine(from,to,g*Math.cos(a),g*Math.sin(a)));return} // past the end of the shot, the aim point goes where it is dragged
  if(t.aim?.at)putAim(t,null);
  slide(t,g,S);
 }
 if(a!==now)setBend(t,a?{t:.8,a}:null);else placeTags();
}
function slide(t,g,S){t.grip=+Math.max(.02,Math.min(S,g)).toFixed(3);keepPlan();drawSave()}
const bendMove=e=>{if(e.touches&&e.touches.length!==1){stopBend();return}const t=e.touches?e.touches[0]:e,o=map.getContainer().getBoundingClientRect();const x=t.clientX-o.left,y=t.clientY-o.top;
 if(!bending.going&&Math.hypot(x-bending.x,y-bending.y)<4)return;if(!bending.going&&bending.grip)requestAnimationFrame(edgePan);bending.going=true;bending.at=[x,y];bendTo(x-bending.dx,y-bending.dy,x,y)};
// Dragging the aim point to the edge of the map slides the map along, to reach things out of view.
function edgePan(){
 if(!bending?.going||!bending.at)return;const[x,y]=bending.at,{clientWidth:W,clientHeight:H}=map.getContainer(),go=(v,a,b)=>v<a?-8:v>b?8:0,dx=go(x,32,W-32),dy=go(y,72,H-72);
 if(dx||dy){map.panBy([dx,dy],{duration:0});bendTo(x-bending.dx,y-bending.dy,x,y)}requestAnimationFrame(edgePan);
}

function stopBend(){if(!bending)return;const{t,going,grip,touch,turned}=bending;bending=null;if(turned&&t.shape)sweepEnds(t);if(grip&&plan&&(!going||isFar(t)))nameAim(t,!touch);document.body.classList.remove('bending');for(const n of['mousemove','touchmove'])removeEventListener(n,bendMove);for(const n of['mouseup','touchend','touchcancel','blur'])removeEventListener(n,stopBend)}
function startBend(e){
 if(!bending)closeNamer();if(bending||!plan||e.originalEvent.button>0||e.originalEvent.touches?.length>1)return;
 const at=e.originalEvent.target,grip=at.closest?.('.bend');if(!grip&&at!==map.getCanvas())return;
 const{x,y}=e.point,touch=!!e.originalEvent.touches,g=grip&&bends.findIndex(b=>b.getElement()===grip),o=grip&&g>=0&&map.project(bends[g].getLngLat());
 const hit=grip?o&&{i:g,dx:x-o.x,dy:y-o.y}:legUnder(x,y,touch?16:9);if(!hit)return;const i=hit.i;
 const pts=starts();
 e.preventDefault();bending={t:plan.pts[i],from:pts[i],to:pts[i+1],x,y,dx:hit.dx,dy:hit.dy,touch,grip:!!grip};document.body.classList.add('bending'); // the map stays put
 for(const n of['mousemove','touchmove'])addEventListener(n,bendMove);for(const n of['mouseup','touchend','touchcancel','blur'])addEventListener(n,stopBend);
}
map.on('mousedown',startBend);map.on('touchstart',startBend);
map.on('mousemove',e=>{map.getCanvas().style.cursor=!bending&&e.originalEvent.target===map.getCanvas()&&legUnder(e.point.x,e.point.y,9)?'grab':e.originalEvent.target===map.getCanvas()&&!placing&&treeUnder(e.point)?'pointer':''});
// The save button, the note and what the hole card says about the plan.
function drawSave(){
 const s=hole&&savedAt(hole),now=s&&plan&&!plan.moved;
 $('save').hidden=$('plan').hidden=!hole;logging?.changed?.();$('reset').hidden=!plan?.moved;
 $('save').classList.toggle('done',!!now);$('save').textContent=now?'\u2713 Saved':'Save plan';$('save').title=now?'Open the note and plan options':s?'Save your changes to this plan':'Save these shots for this hole';
 const back=s?'Go back to the saved plan':'Reset the shot points';$('reset').title=back;$('reset').setAttribute('aria-label',back);
 $('unplan').hidden=!s;
 const note=plan?.note||'';if($('plan-note').value!==note)$('plan-note').value=note;
 $('memo').textContent=note;$('memo').hidden=!note.trim();
}
function showPlanned(){drawList();drawBar();drawHoles()}
// drop: keys of saved plans that go at the same time. Returns those plans, or nothing if this one could not be saved.
function savePlan(drop=[]){
 readSaved();const stop=tiers.check(planKey(),[...saved.keys()].filter(k=>!drop.includes(k)));if(stop){tiers.stopSave(stop,draft());return}
 const gone=drop.filter(k=>saved.has(k)).map(k=>[k,saved.get(k)]);
 const{tee,pts,note}=plan,key=planKey(),n=pts.length,shape=Object.fromEntries(pts.flatMap((t,i)=>t.shape?[[shapeKey(i,n),t.shape]]:[])),aims=Object.fromEntries(pts.flatMap((t,i)=>{const a=goodAim({at:isFar(t)?t.aim.at.map(x=>+x.toFixed(6)):null,name:t.aim?.name});return a?[[shapeKey(i,n),a]]:[]})),grips=Object.fromEntries(pts.flatMap((t,i)=>t.grip?[[shapeKey(i,n),t.grip]]:[])),cards=Object.fromEntries(pts.flatMap((t,i)=>t.card?[[shapeKey(i,n),t.card.map(x=>+x.toFixed(6))]]:[]));
 if(!keepSaved(m=>{for(const k of drop)m.delete(k);m.set(key,{...m.get(key),tee,drive:n>1?pts[0].at:null,mid:n>2?pts.slice(1,-1).map(t=>t.at):undefined,green:pts[n-1].at,note:note.trim(),at:Date.now(),shape:Object.keys(shape).length?shape:undefined,aims:Object.keys(aims).length?aims:undefined,cards:Object.keys(cards).length?cards:undefined,grips:Object.keys(grips).length?grips:undefined})})){oops('The plan could not be saved. This browser is not letting the page store anything.');return}
 plans.delete(key);plan.note=note.trim();plan.moved=false;showPlanned();drawSave();tiers.saved();return gone;
}
const draft=()=>({key:planKey(),tee:plan.tee,pts:plan.pts,note:plan.note});
function dropPlan(){
 const key=planKey(),n=hole.n;readSaved();const was=saved.get(key),mine=plans.get(key);if(!keepSaved(m=>m.delete(key)))return;
 plans.delete(key);fromBall=null;showPlanned();drawPlan();
 tiers.say(`The plan for hole ${n} is deleted.`,{ms:30000,button:'Undo',run:()=>{if(!was||!keepSaved(m=>{if(!m.has(key))m.set(key,was)}))return;if(mine)plans.set(key,mine);if(course)showPlanned();redraw(key)}});
}
const redraw=key=>{if(hole&&planKey()===key)drawPlan()};
function resetPlan(){
 if(plan?.ball){fromBall=null;drawPlan();return}
 const key=planKey(),was=plans.get(key),s=savedAt(hole),n=hole.n;plans.delete(key);drawPlan();
 if(was)tiers.say(s?`Hole ${n} is back to its saved plan.`:`The shots on hole ${n} are reset.`,{ms:15000,button:'Undo',run:()=>{plans.set(key,was);redraw(key)}});
}
addEventListener('storage',e=>{if(e.key!=='plans'||!courses.length)return;readSaved();showPlanned();if(hole&&!plan?.moved)drawPlan()});
// Dispersion rings around a point a shot is aimed at: 10, 20 and 30 yards, or 10, 20, 30 and 60 feet when the shot is going into a green. A point shows its rings while it is
// being moved. With the switch in Layers on, every aim point keeps its rings. They fade outward: `far` is 0 for the ring nearest the point and 1 for the last.
const YARD_RINGS=[10,20,30].map(n=>({n,yds:n,unit:'yds'})),FOOT_RINGS=[10,20,30,60].map(n=>({n,yds:n/3,unit:'ft'}));
const intoGreen=p=>yards(p,hole.green)<30||features.some(f=>f.properties.k==='green'&&(f.geometry.type==='Polygon'?[f.geometry.coordinates]:f.geometry.coordinates).some(g=>inside(p,g)));
const ringsAt=p=>intoGreen(p)?FOOT_RINGS:YARD_RINGS;
let ringTags=[],keepRings=false,aimed=null,ringTimer=0;
const readRings=()=>{try{const r=JSON.parse(localStorage.getItem('rings'));keepRings=r===true||!!(r?.drive&&r?.green)}catch{}};readRings();
const ringed=()=>plan?plan.pts.filter(t=>keepRings||aimed===t):[];
function aim(t){if(aimed===t)return;aimed=t;drawRings();placeTags()}
// The player's own tracked shots around each target, for the club of the shot: the latest as dots, and an oval that holds two of every three. clubs.js works them out from My rounds.
let keepShots=false,patterns=null,patternJob=0,patternCount=0;try{keepShots=localStorage.getItem('pattern')==='1'}catch{}
const patternOn=()=>keepShots&&tiers.on.rounds&&tiers.clubs;
function loadPatterns(){
 if(!patternOn()||!hole)return;const me=++patternJob;
 loadRounds().then(()=>golfClubs.patterns()).then(p=>{if(me!==patternJob)return;patterns=p;drawPattern()}).catch(e=>{console.warn(e);if(me===patternJob)oops('Your shots did not load.',loadPatterns)});
}
for(const e of['rounds-changed','rounds-synced'])addEventListener(e,()=>{if(patterns)loadPatterns()});
function drawPattern(){
 const b=$('pattern');b.hidden=!tiers.on.rounds;b.setAttribute('aria-pressed',patternOn());
 const legs=patternOn()&&plan&&named()?tags.map(m=>m.leg).filter(l=>l.club&&l.d):[],out=[];if(legs.length&&!patterns&&!patternJob)loadPatterns();
 for(const l of legs){const p=patterns?.get(l.club);if(!p)continue;const at=(right,far)=>offLine(l.a,l.b,1+far/l.d,-right/l.d);
  if(p.oval)out.push({type:'Feature',properties:{},geometry:{type:'Polygon',coordinates:[Array.from({length:49},(_,i)=>{const t=i%48*Math.PI/24;return at(p.oval.x+Math.cos(t)*p.oval.w,p.oval.y+Math.sin(t)*p.oval.h)})]}});
  for(const s of p.shots)out.push({type:'Feature',properties:{},geometry:{type:'Point',coordinates:at(...s)}})}
 patternCount=out.filter(f=>f.geometry.type==='Point').length;map.getSource('pattern').setData({type:'FeatureCollection',features:out});
 const say=$('pattern-say'),some=legs.map(l=>l.club).filter((c,i,a)=>a.indexOf(c)===i),none=some.filter(c=>!patterns?.get(c));
 say.hidden=!legs.length||!patterns||!none.length;say.textContent=none.length===some.length?'No tracked shots yet with the clubs on this hole.':`No tracked shots yet with the ${none.join(' or ')}.`;
}
function drawRings(){
 drawPattern();const on=ringed();$('shot-set').hidden=!hole;$('cards').setAttribute('aria-pressed',keepCards);$('plays').setAttribute('aria-pressed',playsLike&&terrainAt());$('rings').setAttribute('aria-pressed',keepRings);
 map.getSource('rings').setData({type:'FeatureCollection',features:on.flatMap(({at:p})=>ringsAt(p).map(({n,yds,unit},i,all)=>{const r=yds/MY/RAD;
  return{type:'Feature',properties:{n,unit,far:i/(all.length-1)},geometry:{type:'Polygon',coordinates:[Array.from({length:73},(_,i)=>{const t=i%72*Math.PI/36;return[p[0]+Math.cos(t)*r/kx(p),p[1]+Math.sin(t)*r]})]}}}))});
 const n=on.reduce((n,t)=>n+ringsAt(t.at).length,0);
 while(ringTags.length<n)ringTags.push(new maplibregl.Marker({element:el('div',{className:'ring-tag'})}).setLngLat(plan.tee).addTo(map));
 while(ringTags.length>n)ringTags.pop().remove();
}
// The distance on each ring, on the side facing away from the shot's own label. The outermost always has one; the others only where there is room.
function placeRings(){
 const pts=starts().map(p=>map.project(p));
 let t=ringTags.length;
 for(const g of ringed().reverse()){
  const at=g.at,p=map.project(at),q=map.project([at[0],at[1]+10/MY/RAD]),px=Math.hypot(q.x-p.x,q.y-p.y)/10,side=CARD_SIDES[tags[plan.pts.indexOf(g)]?.side??0];
  const dirs=SIDES.map(([x,y])=>{const L=Math.hypot(x,y);x/=L;y/=L;
   let cost=6*(x*side[0]+y*side[1])/Math.hypot(...side);for(const o of pts){const X=o.x-p.x,Y=o.y-p.y,l=Math.hypot(X,Y);if(l>1)cost+=Math.max(0,(x*X+y*Y)/l-.6)*30}const m=playMarks[plan.pts.indexOf(g)];if(m&&!m.getElement().hidden){const[X,Y]=SIDES[m.side??0];cost+=Math.max(0,(x*X+y*Y)/Math.hypot(X,Y)-.6)*30}return{x,y,cost}});
  const d=dirs.reduce((a,b)=>b.cost<a.cost?b:a);
  let last=Infinity;
  for(const r of[...ringsAt(at)].reverse()){const tag=ringTags[--t],e=tag.getElement(),R=r.yds*px,outer=last===Infinity,show=outer||last-R>=18&&R>=22;if(show)last=R;
   e.textContent=outer?`${r.n} ${r.unit}`:r.n;e.hidden=!show;
   tag.setLngLat(map.unproject([p.x+d.x*R,p.y+d.y*R])).setOffset(outer?[d.x*26,d.y*11]:[0,0])}
 }
}
// Each shot's label sits right beside the point where the shot ends: above it when there is room, otherwise on whichever side is clear of
// the shot line, the other markers, the buttons and the edge of the map. It keeps its side until another is clearly better, so it does not jump about.
const SIDES=[[0,-1],[1,0],[-1,0],[0,1],[1,-1],[-1,-1],[1,1],[-1,1]],CARD_SIDES=[...SIDES,...SIDES.filter(s=>s[1])]; // the second row of places for cards, farther from the target, is for when other cards fill the first
function placeTags(){
 if(!plan||!tags.length)return;
 placeBends();
 const box=map.getContainer(),W=box.clientWidth,H=box.clientHeight,o=box.getBoundingClientRect();
 const pts=starts().map(p=>map.project(p));
 const blocks=[]; // [left, top, right, bottom, how bad it is to cover]
 for(const e of document.querySelectorAll('#menu,#tools,#tilt,#bar,#card,#profile,.maplibregl-ctrl-group,.maplibregl-ctrl-attrib')){const r=e.getBoundingClientRect();if(r.width)blocks.push([r.left-o.left,r.top-o.top,r.right-o.left,r.bottom-o.top,300])}
 for(const e of box.querySelectorAll('.arc-tag,.hole,.bend-tag,.bend.on i,.aim-name')){const r=e.getBoundingClientRect();if(r.width)blocks.push([r.left-o.left,r.top-o.top,r.right-o.left,r.bottom-o.top,e.classList.contains('hole')?25:130])}
 for(const p of pts)blocks.push([p.x-15,p.y-15,p.x+15,p.y+15,120]);
 // Moves a card out from under the buttons and back from the edges, by up to its own height and half its width.
 const top=[],low=[];for(const[q,l]of[['#menu',top],['#layers',top],['#bar',low],['#profile',low],['.maplibregl-ctrl-group',low],['.maplibregl-ctrl-attrib',low]]){const r=document.querySelector(q)?.getBoundingClientRect();if(r?.width)l.push([r.left-o.left,r.top-o.top,r.right-o.left,r.bottom-o.top])}
 const clear=(x,y,w,h)=>{
  const by=(v,to,most)=>v+Math.max(-most,Math.min(most,to-v)),X=by(x,Math.max(w/2+6,Math.min(W-w/2-6,x)),w/2),over=([a,,c])=>a<X+w/2+3&&c>X-w/2-3;
  const from=Math.max(6,...top.filter(over).map(r=>r[3]+6)),to=Math.min(H-6,...low.filter(over).map(r=>r[1]-6));
  return[X,by(y,Math.max(from+h/2,Math.min(to-h/2,y)),h)]};
 const lines=pts.slice(1).map((b,i)=>[pts[i],b]);
 plan.pts.forEach((t,i)=>{if(t.shape){const[a,b]=[starts()[i],t.at],c=endsArc(a,b,t.shape).filter((_,k)=>k%10===0).map(p=>map.project(p));lines.push([pts[i],c[0]],[c[0],c[1]],[c[1],c[2]],[c[2],c[3]],[c[3],c[4]],[c[4],c[5]]);for(const n of[1/3,2/3,1,...OVER]){const f=flight(a,b,t.shape,n).filter((_,k)=>k%10===0).map(p=>map.project(p));for(let k=1;k<f.length;k++)lines.push([f[k-1],f[k]])}for(const q of[c[4],c[5]])blocks.push([q.x-6,q.y-6,q.x+6,q.y+6,45])}}); // c[4] and c[5]: where the shots that curve too much end
 // The plays-like marks: where each ends on screen, or null when it is too close to the target to draw.
 const ends=plan.pts.map((t,i)=>{const e=playMarks[i]?.getElement();if(!e||e.hidden)return null;
  const a=starts()[i],p=pts[i+1],q=map.project(offLine(a,t.at,playShare.get(t),0)),x=q.x-p.x,y=q.y-p.y,L=Math.hypot(x,y),far=L>CLEAR,turn=Math.atan2(y,x),[gap,end]=e.children;gap.hidden=end.hidden=!far;if(!far)return null;
  gap.style.width=`${L-RING}px`;gap.style.transform=`rotate(${turn}rad) translate(${RING}px,-50%)`;end.style.transform=`translate(-50%,-50%) translate(${x}px,${y}px) rotate(${turn}rad)`;
  const nx=-y/L*12,ny=x/L*12;lines.push([p,q],[{x:q.x-nx,y:q.y-ny},{x:q.x+nx,y:q.y+ny}]);blocks.push([q.x-6,q.y-6,q.x+6,q.y+6,90]);return q});
 const spot=(x,y,w,h,k,cost)=>{
  const l=x-w/2-3,r=x+w/2+3,u=y-h/2-3,d=y+h/2+3;
  for(const[a,b,c,f,bad]of blocks)if(a<r&&c>l&&b<d&&f>u)cost+=bad;
  cost+=8*(Math.max(0,-l)+Math.max(0,r-W)+Math.max(0,-u)+Math.max(0,d-H));
  for(const[a,b]of lines){const L=Math.hypot(b.x-a.x,b.y-a.y),n=Math.min(200,Math.ceil(L/6));for(let m=0;m<=n;m++){const X=a.x+(b.x-a.x)*m/n,Y=a.y+(b.y-a.y)*m/n;if(X>l&&X<r&&Y>u&&Y<d)cost+=Math.min(12,L/n)}}
  return{k,x,y,cost,box:[l,u,r,d,400]}};
 for(const m of tags)if(m.leg.t.card){const e=m.getElement(),w=e.offsetWidth/2+3,h=e.offsetHeight/2+3,p=map.project(m.leg.t.card);m.setOffset([0,0]);blocks.push([p.x-w,p.y-h,p.x+w,p.y+h,400])}
 // Each number goes beside its bar, or beside the target, where it covers least. They go before the cards, which have more places to choose from.
 playMarks.forEach((m,i)=>{const e=m.getElement();if(e.hidden)return;
  const f=e.lastChild,w=f.offsetWidth,h=f.offsetHeight,p=pts[i+1],q=ends[i],seen=q&&q.x>0&&q.y>0&&q.x<W&&q.y<H,o=seen?q:p,room=seen?13:18,inView=o.x>0&&o.y>0&&o.x<W&&o.y<H;
  const spots=SIDES.map(([sx,sy],k)=>{const flat=sx&&sy;let x=o.x+sx*(w/2+(flat?4:room)),y=o.y+sy*(h/2+(flat?room-3:room));if(inView){[,y]=clear(x,y,w,h);x=Math.max(w/2+6,Math.min(W-w/2-6,x))}return spot(x,y,w,h,k,k)});
  let best=spots.reduce((a,b)=>b.cost<a.cost?b:a);const was=spots[m.side];if(was&&was.cost<best.cost+15)best=was;
  m.side=best.k;blocks.push(best.box);f.style.transform=`translate(-50%,-50%) translate(${best.x-p.x}px,${best.y-p.y}px)`});
 tags.forEach((t,i)=>{
  if(t.leg.t.card)return;const e=t.getElement(),w=e.offsetWidth,h=e.offsetHeight,p=pts[i+1],inView=p.x>0&&p.y>0&&p.x<W&&p.y<H;
  const spots=CARD_SIDES.map(([sx,sy],k)=>{
   const flat=sx&&sy,far=k>7;let x=p.x+sx*(w/2+(flat?9:19)),y=p.y+sy*(h/2+(far?58:19));
   if(inView)[x,y]=clear(x,y,w,h);
   return spot(x,y,w,h,k,far?40+k:k*2)});
  let best=spots.reduce((a,b)=>b.cost<a.cost?b:a);const was=spots[t.side];if(was&&was.cost<best.cost+15)best=was;
  t.side=best.k;blocks.push(best.box);t.setOffset([best.x-p.x,best.y-p.y]);
 });
 placeRings();
}
map.on('move',placeTags);

// Contour lines. The spacings below nest: every 50 ft line is also a 10 ft line, and so on down to 3 inches. A line belongs to the widest
// spacing it fits, and how strongly it is drawn depends only on how far apart that spacing is on screen. So as you zoom in, finer
// lines fade in between the ones already there, and those slowly gain weight. No line changes place or vanishes.
const RANKS=[50,10,2,1,.5,.25],FIRST_LINE='edge-topo-0.25';
const topo={on:true,tilted:false,density:'medium',strength:25,color:'#ffffff'},topoOn=()=>!quiet&&(tilt.active()?topo.tilted:topo.on)&&(!course||terrainAt());
const APART={low:27,medium:17,high:11}; // pixels between lines, on typical ground for the hole, when a spacing has fully faded in
const START_AT=.5; // the share of that distance at which it starts to show
const COLORS={'#ffffff':'White','#f0b83c':'Sand','#de7348':'Orange','#d42f43':'Red','#3fbf7f':'Green','#bfcdf2':'Sky','#06231a':'Black'};
const OLD_COLORS={'#ffb547':'#f0b83c','#fff04a':'#f0b83c','#ff5a4a':'#d42f43','#ff7be0':'#de7348','#5fd8ff':'#bfcdf2','#15231c':'#06231a'}; // saved before the colors came from the brand
// Saves from before white became the default have no v: their color and strength are not used. Older ones hold a spacing in feet instead of a density.
const readContours=()=>{try{const t=JSON.parse(localStorage.getItem('contours'));if(t){topo.on=t.on!==false;topo.tilted=t.tilted===true;topo.density=APART[t.density]?t.density:t.every===1?'high':t.every>=5?'low':'medium';if(t.v===2){if(t.strength>=0&&t.strength<=100)topo.strength=t.strength;const c=OLD_COLORS[t.color]||t.color;if(COLORS[c])topo.color=c}}}catch{}};readContours();
function decodeTopo(rows){
 return{type:'FeatureCollection',features:rows.map(r=>{let x=r[1],y=r[2];const c=[[x/1e6,y/1e6]];
  for(let i=3;i<r.length;i+=2){x+=r[i];y+=r[i+1];c.push([x/1e6,y/1e6])}
  return{type:'Feature',properties:{ft:r[0]},geometry:{type:'LineString',coordinates:c}}})};
}
const SLOPE=.06; // typical ground, in feet of rise per foot, until the hole's own has been measured
let coarse=empty,dense=null,lines=empty,mixed=false,denseJob=0,slope=SLOPE,slopeKey='',zoomTimer=0;
const gapName=f=>f<1?`${f*12} in`:`${f} ft`;
const perPx=()=>2*Math.PI*MY*Math.cos(map.getCenter().lat*RAD)*3/(512*2**map.getZoom()); // feet of ground per screen pixel
const apart=s=>s/slope/perPx()/APART[topo.density]; // how far apart lines of spacing s are now, 1 being fully faded in
// A value that follows the zoom: `curve` lists [apart, value] pairs.
const byZoom=(s,curve)=>{const c=2*Math.PI*MY*Math.cos((course?(course.bbox[1]+course.bbox[3])/2:47.5)*RAD)*3/512;return['interpolate',['linear'],['zoom'],...curve.flatMap(([d,v])=>[Math.log2(d*APART[topo.density]*slope*c/s),v])]};
function drawTopo(){
 $('topo').setAttribute('aria-pressed',topoOn());$('topo-set').hidden=!course||!topoOn()&&!slopesOn();$('topo').hidden=$('lines').hidden=!course;
 $('density').value=topo.density;$('strength').value=topo.strength;
 for(const b of $('colors').children)b.setAttribute('aria-pressed',b.dataset.c===topo.color);
 const o=topo.strength/100,black=topo.color==='#06231a',on=topoOn()?'visible':'none',top=Math.min(1,o*1.9),tinted=!!hole&&elevOn(); // light lines need a dark edge on the white end of the elevation colors
 for(const s of RANKS){
  const l=`topo-${s}`,floor=s===50?.8:s===10?.35:0; // the widest lines never fade out completely
  map.setLayoutProperty(l,'visibility',on);map.setPaintProperty(l,'line-color',topo.color);
  map.setPaintProperty(l,'line-opacity',byZoom(s,[[START_AT,o*floor],[1,o*Math.max(floor,.9)],[2,o*1.1>1?1:o*1.1],[5,top]]));
  map.setPaintProperty(l,'line-width',byZoom(s,[[START_AT,.7],[1,.9],[2,1.15],[5,1.9],[12,2.3]]));
  map.setLayoutProperty('edge-'+l,'visibility',on);map.setPaintProperty('edge-'+l,'line-color',black?'#ffffff':'#06231a');
  map.setPaintProperty('edge-'+l,'line-opacity',byZoom(s,tinted?[[START_AT,o*floor*.8],[1,o*.8],[5,top*.7]]:[[2,0],[5,top*(black?.2:.3)]]));
  if(s<1)continue;
  map.setLayoutProperty('label-'+l,'visibility',on);map.setLayoutProperty('label-'+l,'icon-image',['concat',`ft-${topo.color.slice(1)}-`,['to-string',['get','ft']]]);
  const labels=byZoom(s,[[2.3,0],[3.3,Math.min(1,o+.35)]]);map.setPaintProperty('label-'+l,'icon-opacity',s>=10?Math.min(1,o+.35):labels);
  map.setLayerZoomRange('label-'+l,s>=10?0:Math.min(24,Math.max(0,labels[3])),24);
 }
 drawGap();drawSlopes();
}
function drawGap(){
 if(!topoOn()||!course){$('gap').textContent='';return}
 const has=dense?dense.step:1,seen=RANKS.filter(s=>s>=has&&apart(s)>=.7);$('gap').textContent='every '+gapName(Math.min(10,...seen));
}
function useCoarse(){denseJob++;if(dense||mixed){dense=null;mixed=false;map.getSource('topo').setData(coarse)}drawGap()}
// On a hole, work the lines out from the height grid for the ground in view and a margin around it, one zoom step finer than is showing yet.
async function drawDense(){
 const ftpx=perPx(),mpp=ftpx*.3048006096;
 if(!topoOn()||!course||ftpx>3.5){useCoarse();return}
 const box=map.getContainer(),at=map.getCenter(),br=map.getBearing(),w=box.clientWidth*mpp,h=box.clientHeight*mpp,key=[course.id,hole&&hole.n,sub].join();
 const need=(ahead)=>RANKS.filter(s=>s>=1||apart(s)*ahead>=START_AT).pop();
 if(dense?.key===key&&dense.step<=need(1)&&dense.mpp/mpp<1.9&&dense.mpp/mpp>.5){ // still inside what was drawn?
  const b=dense.bearing*RAD,t=(br-dense.bearing)*RAD,c=Math.abs(Math.cos(t)),s=Math.abs(Math.sin(t)),dx=(at.lng-dense.at.lng)*Math.cos(at.lat*RAD)*111320,dy=(dense.at.lat-at.lat)*111195;
  if(Math.abs(dx*Math.cos(b)+dy*Math.sin(b))+(w*c+h*s)/2<=dense.w/2+1&&Math.abs(-dx*Math.sin(b)+dy*Math.cos(b))+(w*s+h*c)/2<=dense.h/2+1){if(mixed){mixed=false;map.getSource('topo').setData(lines)}drawGap();return}}
 const me=++denseJob,c=course;
 try{
  const s=await renderHole.load(sceneOf(c));if(me!==denseJob)return;
  nearHoles(c,s);
  if(slopeKey!==key){const k=await steepOf(c,s,hole);if(me!==denseJob)return;slopeKey=key;if(k!==slope){slope=k;drawTopo()}}
  const v={lon:at.lng,lat:at.lat,bearing:br,w:w*1.5,h:h*1.5,cell:Math.max(.35,mpp*2.5),near:true},step=need(1.6),found=await contourWork(sceneOf(c),s,{view:v,step});
  if(me!==denseJob)return;
  lines=found;mixed=false;dense={key,step,at,bearing:br,w:v.w,h:v.h,mpp};map.getSource('topo').setData(lines);drawGap();
 }catch(e){console.error(e);if(me===denseJob)useCoarse()}
}
// The middle steepness of the ground in play: a 70 m wide strip from tee to green, or the whole course when no hole is picked.
// Flat holes get finer lines than hilly ones.
async function steepOf(c,s,hole){
 const[p,q]=hole?[hole.line[0],hole.green]:[[c.bbox[0],c.bbox[1]],[c.bbox[2],c.bbox[3]]],dx=(q[0]-p[0])*s.kx,dy=(q[1]-p[1])*s.ky,L=Math.hypot(dx,dy);
 const box=hole?{bearing:Math.atan2(dx,dy)/RAD-90,w:L,h:70,cell:2}:{bearing:0,w:Math.abs(dx),h:Math.abs(dy),cell:Math.max(2,L/300)};
 const r=await contourWork(sceneOf(c),s,{view:{lon:(p[0]+q[0])/2,lat:(p[1]+q[1])/2,...box,near:true}})/(box.cell/.3048006096);
 return r?Math.min(.07,Math.max(.03,r)):SLOPE;
}
// A mask of the ground within 75 m of a hole on this course, in the scene's metres. Courses without mapped holes get lines everywhere.
function nearHoles(c,s){
 if(s.near!==undefined)return s.near;
 const hs=c.sets.flatMap(x=>x.holes).filter(h=>terrainAt(h,c));if(!hs.length)return s.near=null;
 const k=.25,m=Object.assign(document.createElement('canvas'),{width:Math.ceil(s.W*k),height:Math.ceil(s.H*k)}),g=m.getContext('2d');g.scale(k,k);g.lineWidth=150;g.lineJoin='round';
 for(const h of hs){g.beginPath();h.fit.forEach((p,i)=>g[i?'lineTo':'moveTo']((p[0]-s.w)*s.kx,(s.n-p[1])*s.ky));g.closePath();g.fill();g.stroke()}
 const d=g.getImageData(0,0,m.width,m.height).data;
 return s.near={k,w:m.width,h:m.height,d:Uint8Array.from({length:m.width*m.height},(_,i)=>d[i*4+3]>127?1:0)};
}
map.on('moveend',()=>{if(map.getSource('topo')){drawDense();drawDetail();prepareSoon()}});
map.on('zoom',e=>{if(!zoomTimer&&map.getSource('topo'))zoomTimer=setTimeout(()=>{zoomTimer=0;e.originalEvent?drawDense():drawGap()},150)}); // keep finer lines coming during a pinch or scroll
const setTopo=t=>{Object.assign(topo,t);try{localStorage.setItem('contours',JSON.stringify({...topo,v:2}))}catch{}drawTopo();drawDense()};
// Slope lines on the greens: small arrows that point downhill, longer where the ground is steeper. They use the color, strength and density of the contour lines and show from the zoom
// where the scale reads 30 ft. The slope at a spot is that of the plane that best fits the height grid within 4 m on the same green, which evens out the grid's centimetre or two of noise.
const slopes={on:true},slopesOn=()=>!quiet&&slopes.on&&!!hole&&terrainAt();
const readSlopes=()=>{try{slopes.on=localStorage.getItem('slopes')!=='off'}catch{}};readSlopes();
const SLOPES_FROM=50; // feet across 100 pixels, where the scale goes from 50 ft to 30 ft
const GAP={low:32,medium:21,high:14},FLAT=.5; // least pixels between arrows, and the percent under which a spot counts as flat
let slopeShown='';const greensOf=()=>features.filter(f=>f.properties.k==='green').flatMap(f=>f.geometry.type==='Polygon'?[f.geometry.coordinates]:f.geometry.coordinates);
const slopeFields=new WeakMap();
// The slope on a 1 m grid over one green: a map from 'x,y' to [x, y, percent, direction downhill east, south, height in metres].
function slopeField(g,s){
 const was=slopeFields.get(g);if(was?.s===s)return was.f;
 const ring=g[0].map(p=>[(p[0]-s.w)*s.kx,(s.n-p[1])*s.ky]),xs=ring.map(p=>p[0]),ys=ring.map(p=>p[1]),pts=[],f=new Map();
 for(let y=Math.floor(Math.min(...ys));y<=Math.max(...ys);y++)for(let x=Math.floor(Math.min(...xs));x<=Math.max(...xs);x++)
  if(x>=0&&y>=0&&x<s.W&&y<s.H&&s.z[y*s.W+x]>0&&inside([x+.5,y+.5],[ring]))pts.push([x,y,s.z[y*s.W+x]]);
 const at=new Map(pts.map(p=>[p[0]+','+p[1],p]));
 for(const[x,y]of pts){
  let n=0,W=0,X=0,Y=0,Z=0,XX=0,XY=0,YY=0,XZ=0,YZ=0;
  for(let j=-4;j<=4;j++)for(let i=-4;i<=4;i++){const d=i*i+j*j,p=d<=16&&at.get((x+i)+','+(y+j));if(!p)continue;const w=Math.exp(-d/4.5),z=p[2];n++;W+=w;X+=w*i;Y+=w*j;Z+=w*z;XX+=w*i*i;XY+=w*i*j;YY+=w*j*j;XZ+=w*i*z;YZ+=w*j*z}
  if(n<12)continue;const a=XX-X*X/W,b=XY-X*Y/W,c=YY-Y*Y/W,u=XZ-X*Z/W,v=YZ-Y*Z/W,D=a*c-b*b;if(D<1e-6)continue;
  const gx=(u*c-v*b)/D,gy=(v*a-u*b)/D,m=Math.hypot(gx,gy);f.set(x+','+y,[x+.5,y+.5,m*100,m?-gx/m:0,m?-gy/m:0,(Z-gx*X-gy*Y)/W]);
 }
 slopeFields.set(g,{s,f});return f;
}
function drawSlopes(){
 if(!map.getSource('slopes'))return;
 $('slopes').setAttribute('aria-pressed',slopesOn());$('slopes').hidden=!hole;drawGreenBar();drawGreenTint();
 const ft=perPx(),s=ground?.id===course?.id&&ground?.s,show=(slopesOn()||tinted())&&s&&features.length&&ft*100<SLOPES_FROM,mpp=ft*.3048006096;
 const every=Math.max(.5,Math.round(GAP[topo.density]*mpp*4)/4),b=show&&map.getBounds(),key=show?[course.id,hole.n,every,!!greenView,greenView&&greenLook,features.length,topo.color,topo.strength].join():'';
 const seen=show?greensOf().filter(g=>g[0].some(p=>b.contains(p))||greenView===g||inside(map.getCenter().toArray(),g)):[],now=key&&key+seen.map(g=>g[0][0]).join();
 if(now===slopeShown)return;slopeShown=now;
 const o=topo.strength/100,line=Math.min(1,o*3),black=topo.color==='#06231a'; // short lines on a pale green need more than long contour lines to read the same
 for(const[l,c,w,a]of[['slopes-edge',black?'#ffffff':'#06231a',2.9,line*(black?.3:.5)],['slopes',topo.color,1.35,line]]){map.setPaintProperty(l,'line-color',c);map.setPaintProperty(l,'line-width',w);map.setPaintProperty(l,'line-opacity',a)}
 map.setLayoutProperty('slopes-label','icon-image',['concat',`${greenView&&greenLook==='height'?'up':'pct'}-${topo.color.slice(1)}-`,['to-string',['get','pct']]]);map.setPaintProperty('slopes-label','icon-opacity',Math.min(1,o+.45));
 const out=[],apart=greenView?Math.ceil(84*mpp/every):0,add=c=>out.push({type:'Feature',properties:{},geometry:{type:'LineString',coordinates:c}}),ll=(a,b)=>[s.w+a/s.kx,s.n-b/s.ky];
 for(const g of seen){
  if(greenView&&greenLook==='height'&&g!==greenView)continue;
  const f=slopeField(g,s),v=[...f.values()],X=v.map(q=>q[0]),Y=v.map(q=>q[1]),numbers=[],lines=[];
  for(let j=Math.ceil(Math.min(...Y)/every);j*every<=Math.max(...Y);j++)for(let i=Math.ceil(Math.min(...X)/every);i*every<=Math.max(...X);i++){
   const x=i*every,y=j*every,q=f.get(Math.floor(x)+','+Math.floor(y));if(q)(apart&&i%apart===0&&j%apart===0?numbers:lines).push([x,y,...q.slice(2)]);
  }
  const low=greenView&&greenLook==='height'&&greenHeights(f).lo;
  for(const[x,y,pct,,,z]of numbers)out.push({type:'Feature',properties:{pct:low===false?Math.round(pct):(Math.max(0,z-low)/.3048).toFixed(1)},geometry:{type:'Point',coordinates:ll(x,y)}});
  if(low!==false||!slopesOn())continue;
  for(const[x,y,pct,dx,dy]of lines){
   if(numbers.some(n=>Math.hypot(n[0]-x,n[1]-y)<17*mpp))continue; // room to read the number
   if(pct<FLAT){const q=every*.06;add([ll(x-q,y),ll(x+q,y)]);continue}
   const L=every*(.35+.5*Math.min(1,pct/6))/2,h=Math.min(L*.8,5.5*mpp),tip=[x+dx*L,y+dy*L]; // the head has one side, to keep many arrows calm
   add([ll(x-dx*L,y-dy*L),ll(...tip),ll(tip[0]-dx*h-dy*h*.7,tip[1]-dy*h+dx*h*.7)]);
  }
 }
 map.getSource('slopes').setData({type:'FeatureCollection',features:out});
}
map.on('moveend',drawSlopes);
const setSlopes=on=>{slopes.on=on;try{localStorage.setItem('slopes',on?'on':'off')}catch{}drawTopo()};
// Pressing a green fills the view with it, with more arrows and the slope in percent. Moving well away from it, or the button in the bar, ends that.
let greenView=null,arriving=false,cameFrom=null;const HOLE_ZOOM=map.getMaxZoom(),GREEN_ZOOM=21.5;
const greenAt=p=>hole&&terrainAt()?greensOf().find(g=>inside(p,g)):null;
// A press while the outlines are still loading counts once they are there.
let pressed=null;
function pressGreen(p){
 pressed=null;if(!hole||placing||greenView)return;if(!features.length){pressed={key:planKey(),p};return}
 const g=greenAt(p);if(g)openGreen(g);
}
function openGreen(g){
 if(greenView===g)return;cameFrom=map.isMoving()?null:{center:map.getCenter(),zoom:map.getZoom(),bearing:map.getBearing(),pitch:map.getPitch()}; // where to go back to. None in the middle of a move: then it is the whole hole
 closeTree();greenView=g;arriving=true;sheet(false);if(phone.matches)layersPanel(false);map.setMaxZoom(GREEN_ZOOM);document.body.classList.add('on-green');drawGreenBar();fitGreen();
}
function fitGreen(){
 arriving=true;map.resize();map.stop();const{center,zoom,bearing}=frame(greenView[0],map.getBearing(),GREEN_ZOOM);
 map.once('moveend',()=>{arriving=false});map[still?'jumpTo':'flyTo']({center,zoom,bearing,pitch:0,duration:1100,essential:true});
}
function closeGreen(back){
 if(!greenView)return;greenView=null;document.body.classList.remove('on-green');drawGreenBar();
 const done=()=>{if(!greenView&&map.getZoom()<=HOLE_ZOOM)map.setMaxZoom(HOLE_ZOOM)};
 if(back&&hole){if(cameFrom)tilt.back(cameFrom);else fitHole(hole);map.once('moveend',done);$('pick').focus({preventScroll:true})}else done();
 drawSlopes();placeTags();
}
map.on('moveend',()=>{
 if(greenView&&!arriving&&(perPx()*100>=SLOPES_FROM||!greenView[0].some(p=>map.getBounds().contains(p))&&!inside(map.getCenter().toArray(),greenView)))closeGreen();
 else if(!greenView&&map.getMaxZoom()>HOLE_ZOOM&&map.getZoom()<=HOLE_ZOOM)map.setMaxZoom(HOLE_ZOOM);
});
// In the green view the green can also be colored, by how steep it is or by how high it is above its own lowest spot.
const LOOKS=['arrows','slope','height'];let greenLook='arrows';try{const v=localStorage.getItem('greenLook');if(LOOKS.includes(v))greenLook=v}catch{}
const tinted=()=>!!greenView&&greenLook!=='arrows'&&!quiet&&!!hole&&terrainAt();
const STEEP=[[1,'#2e8b57'],[2,'#a6cf6b'],[3,'#f7e36f'],[4,'#f0a03c'],[6,'#d4492c'],[1/0,'#7d1f45']]; // up to this many percent, and its color
const STEEP_RGB=STEEP.map(([,h])=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)));
const greenHeights=f=>{const z=Float64Array.from(f.values(),q=>q[5]).sort(),at=q=>z[Math.round((z.length-1)*q)];return{lo:at(.02),hi:at(.98)}}; // all but the last bit at each end, so one edge that falls away doesn't use up the colors
let greenTint='';
function drawGreenTint(){
 const s=ground?.id===course?.id&&ground?.s,f=tinted()&&s&&slopeField(greenView,s),key=f&&f.size?[course.id,greenView[0][0],greenLook].join():'';document.body.classList.toggle('green-colors',!!key);
 if(key===greenTint)return;greenTint=key;dropLayer('green-tint');if(!key)return;
 const ring=greenView[0].map(p=>[(p[0]-s.w)*s.kx,(s.n-p[1])*s.ky]),xs=ring.map(p=>p[0]),ys=ring.map(p=>p[1]),x0=Math.floor(Math.min(...xs)),y0=Math.floor(Math.min(...ys)),W=Math.ceil(Math.max(...xs))-x0,H=Math.ceil(Math.max(...ys))-y0;
 const steep=greenLook==='slope',n=Math.min(12,1400/Math.max(W,H)|0),w=W*n,h=H*n,c=el('canvas',{width:w,height:h}),g=c.getContext('2d'),d=g.createImageData(w,h),out=new Uint32Array(d.data.buffer);
 const S=W+4,v=new Float32Array(S*(H+4)).fill(NaN);for(const q of f.values())v[(Math.floor(q[1])-y0+2)*S+Math.floor(q[0])-x0+2]=steep?q[2]:q[5];
 for(let pass=0;pass<3;pass++){const was=v.slice();for(let i=S+1;i<v.length-S-1;i++)if(v[i]!==v[i]){let a=0,k=0;for(const j of[-S-1,-S,1-S,-1,1,S-1,S,S+1])if(was[i+j]===was[i+j]){a+=was[i+j];k++}if(k)v[i]=a/k}} // carry the values out past the edge
 const{lo,hi}=greenHeights(f),k=1023/Math.max(hi-lo,.15),rgb=STEEP_RGB.map(([r,g,b])=>(255<<24|b<<16|g<<8|r)>>>0);
 for(let y=0,o=0;y<h;y++){const Y=(y+.5)/n+1.5,j=Y|0,t=Y-j;for(let x=0;x<w;x++,o++){const X=(x+.5)/n+1.5,i=j*S+(X|0),u=X-(X|0),z=(v[i]*(1-u)+v[i+1]*u)*(1-t)+(v[i+S]*(1-u)+v[i+S+1]*u)*t;
  if(z===z)out[o]=steep?rgb[STEEP.findIndex(q=>z<q[0])]:LUT[Math.max(0,Math.min(1023,(z-lo)*k|0))]}}
 g.putImageData(d,0,0);g.globalCompositeOperation='destination-in';g.beginPath();ring.forEach(([x,y],i)=>g[i?'lineTo':'moveTo']((x-x0)*n,(y-y0)*n));g.fill();
 const ll=(x,y)=>[s.w+x/s.kx,s.n-y/s.ky];
 map.addSource('green-tint',{type:'canvas',canvas:c,coordinates:[ll(x0,y0),ll(x0+W,y0),ll(x0+W,y0+H),ll(x0,y0+H)],animate:false});
 map.addLayer({id:'green-tint',type:'raster',source:'green-tint',paint:{'raster-fade-duration':0,'raster-opacity':.85}},FIRST_LINE);
}
const setGreenLook=v=>{greenLook=v;try{localStorage.setItem('greenLook',v)}catch{}drawSlopes()};
function drawGreenBar(){
 $('green-bar').hidden=!greenView;if(!greenView)return;
 const s=ground?.id===course?.id&&ground?.s,v=s?[...slopeField(greenView,s).values()].map(q=>q[2]).sort((a,b)=>a-b):[],at=q=>Math.round(v[Math.floor((v.length-1)*q)]);
 $('green-text').textContent=!s?'Loading the slopes':!v.length?'The slopes of this green are not mapped':!slopes.on?'Slope lines are off':`Arrows point downhill. Mostly ${at(.1)} to ${at(.9)}% slope.`;
 const key=!!v.length&&tinted();for(const k of LOOKS)$('green-'+k).setAttribute('aria-pressed',greenLook===k);
 $('green-text').hidden=key;$('green-steep').hidden=!key||greenLook!=='slope';$('green-high').hidden=!key||greenLook!=='height';
 if(key&&greenLook==='height'){const{lo,hi}=greenHeights(slopeField(greenView,s));$('green-rise').textContent=`+${((hi-lo)/.3048).toFixed(1)} ft`}
 $('green-on').hidden=slopes.on||!v.length||key;
}
// Elevation labels are drawn as small pictures, since the page cannot load map fonts.
map.on('styleimagemissing',e=>{
 const m=/^(?:ft|pct|up)-([0-9a-f]{6})-(-?[\d.]+)$/.exec(e.id);if(!m||map.hasImage(e.id))return;
 const c=document.createElement('canvas'),g=c.getContext('2d'),f='600 24px Archivo, system-ui, sans-serif',t=m[2]+(e.id[0]==='p'?'%':e.id[0]==='u'?'':' ft');
 g.font=f;c.width=Math.ceil(g.measureText(t).width)+12;c.height=32;
 g.font=f;g.textAlign='center';g.textBaseline='middle';g.lineJoin='round';g.lineWidth=6;g.strokeStyle=m[1]==='06231a'?'#ffffff':'#06231a';g.fillStyle='#'+m[1];
 g.strokeText(t,c.width/2,17);g.fillText(t,c.width/2,17);
 map.addImage(e.id,g.getImageData(0,0,c.width,c.height),{pixelRatio:2});
});

// Illustrated rendering of the selected hole, laid over the photo. render.js draws it for the view that shows the whole hole.
let art=true,features=[],artJob=0,artView=null;
let relief=1.5,artMpp=0,detail=null,detailJob=0,reliefTimer=0;
const readArt=()=>{try{art=localStorage.getItem('rendering')!=='0';const r=localStorage.getItem('relief');if(r!==null&&+r>=0&&+r<=3)relief=+r}catch{}};readArt();
$('relief').value=relief;
const dropLayer=id=>{if(id&&map.getLayer(id)){map.removeLayer(id);map.removeSource(id)}};
let detailDraw=null;function clearDetail(){detailJob++;detail=null;detailDraw?.drop();dropLayer('art-detail')}
const drawn=()=>{if($('load').textContent==='Drawing the hole')status('')}; // leaves any other message up
function clearArt(){drawn();artJob++;artView=null;clearDetail();dropLayer(artLayer);artLayer='';dropOld()}
// The drawing on screen stays while the map moves to another hole, until that hole's own drawing covers it. Each drawing is a layer of its own, art-1, art-2 and so on.
let artLayer='',artPic=null,oldArt=[],artCount=0;
function dropOld(){for(const l of oldArt)dropLayer(l);oldArt=[]}
function leaveArt(){artJob++;artView=null;clearDetail();dropOld();if(artLayer)oldArt=[artLayer];artLayer=''}
function showArt(r,mpp){
 clearDetail();if(artLayer)oldArt.push(artLayer);
 const id=artLayer='art-'+(++artCount),gone=oldArt,fade=gone.length&&!still;oldArt=[];artMpp=mpp;artPic=r;
 map.addSource(id,{type:'canvas',canvas:r.canvas,coordinates:r.corners,animate:false});
 map.addLayer({id,type:'raster',source:id,paint:{'raster-fade-duration':0,'raster-opacity':fade?0:1,'raster-opacity-transition':{duration:220}}},'under-elev');
 if(!fade){gone.forEach(dropLayer);return}
 map.once('render',()=>{if(map.getLayer(id))map.setPaintProperty(id,'raster-opacity',1)});
 oldArt=gone;const end=()=>{oldArt=oldArt.filter(l=>!gone.includes(l));gone.forEach(dropLayer)};
 setTimeout(()=>map.isMoving()?map.once('moveend',end):end(),400);
}
// While a hole is on screen, the holes before and after it are drawn and their contour lines worked out, so that moving on shows them at once.
// Each one is kept under its course, set and number, with the camera it was made for. Only the hole on screen and its neighbors are kept.
const ahead=new Map();let aheadTimer=0;
const holeKey=h=>[course.id,sub,h.n].join();
const forView=(e,v,r)=>e&&e.v.W===v.W&&e.v.H===v.H&&e.relief===r&&Math.abs(e.v.zoom-v.zoom)<.2&&Math.abs((e.v.bearing-v.bearing+540)%360-180)<1&&yards([e.v.center.lng,e.v.center.lat],[v.center.lng,v.center.lat])<.04*Math.max(v.W,v.H)*mppOf(v)/.9144; // the drawings have ground to spare around the view
const mppOf=v=>2*Math.PI*6378137*Math.cos(v.center.lat*RAD)/(512*2**v.zoom);
function artOf(v,h,early){
 const mpp=mppOf(v),w=v.W*mpp*1.3,H=v.H*mpp*1.3; // some spare on each side, for panning
 const px=Math.min(Math.min(2,Math.max(1.35,devicePixelRatio||1))*1.2/mpp,3000/Math.max(w,H));
 const p=renderHole(sceneOf(course),{lon:v.center.lng,lat:v.center.lat,bearing:v.bearing,w,h:H,px,img:course.img,relief},features,h,early);p.catch(()=>{});return p;
}
function prepareSoon(){clearTimeout(aheadTimer);aheadTimer=setTimeout(prepare,250)}
function prepare(){
 const hs=course?.sets[sub]?.holes||[],n=hs.length,i=hs.indexOf(hole);
 if(map.isMoving())return; // comes back when the map has stopped
 const want=!n||!features.length||bending?[]:(hole?[hs[(i+1)%n],hs[(i+n-1)%n]]:[hs[0]]).filter((h,k,a)=>h!==hole&&a.indexOf(h)===k),keys=want.map(holeKey);
 for(const[k,e]of ahead)if(!keys.includes(k)&&!(hole&&k===holeKey(hole))){e.art?.drop();ahead.delete(k)}
 for(const h of want){
  const k=holeKey(h),v=holeCamera(h,plans.get(course.id+'/'+sub+'/'+h.n)||freshPlan(h));let e=ahead.get(k);
  if(!forView(e,v,relief)){e?.art?.drop();ahead.set(k,e={v,relief})}
  if(art&&terrainAt(h)&&!e.art){const p=e.art=artOf(v,h,true);p.then(()=>{e.ready=true},()=>{if(e.art===p)e.art=null})}
  if(topo.on&&terrainAt(h)&&e.density!==topo.density){e.density=topo.density;e.lines=null;linesAhead(h,e).catch(()=>{})}
 }
}
async function linesAhead(h,e){
 const c=course,v=e.v,key=[c.id,h.n,sub].join(),density=topo.density,mpp=mppOf(v),s=await renderHole.load(sceneOf(c));nearHoles(c,s);
 const k=await steepOf(c,s,h),px=mpp/.3048006096;if(px>3.5)return;
 const step=RANKS.filter(s=>s>=1||s/k/px/APART[density]*1.6>=START_AT).pop(),w=v.W*mpp*1.5,H=v.H*mpp*1.5;
 const data=await contourWork(sceneOf(c),s,{view:{lon:v.center.lng,lat:v.center.lat,bearing:v.bearing,w,h:H,cell:Math.max(.35,mpp*2.5),near:true},step});
 if(e.density===density)e.lines={slope:k,data,dense:{key,step,at:v.center,bearing:v.bearing,w,h:H,mpp}};
}
// Puts up the lines made ahead for the hole the map is about to move to. The ones on screen stay until it gets there.
function useLines(h){
 const e=ahead.get(holeKey(h));if(!topoOn()||!e?.lines||e.density!==topo.density||!forView(e,holeView,e.relief))return;
 denseJob++;const l=e.lines,before=dense?lines.features:[];lines=l.data;dense=l.dense;slope=l.slope;slopeKey=dense.key;drawTopo();
 mixed=before.length>0;map.getSource('topo').setData(mixed?{type:'FeatureCollection',features:[...before,...lines.features]}:lines);
}
// Outlines are switched separately for the photo, the rendering (which shows the same shapes itself, so they start off) and the elevation colors.
const outlined={course:true,photo:false,art:false,elev:false},artOn=()=>!quiet&&art&&terrainAt(),elevOn=()=>!quiet&&elev.on&&terrainAt(),surface=()=>!hole?'course':elevOn()?'elev':artOn()?'art':'photo';
const SHAPES={fairway:['#b4e8be',1.6,.07],tee:['#bfcdf2',1.5,.2],bunker:['#f0b83c',1.4,.2],green:['#3fbf7f',2.2,.16]}; // line color, line width, fill strength
function drawOutlines(){
 const on=outlined[surface()];$('lines').setAttribute('aria-pressed',on);
 for(const l of[...Object.keys(SHAPES).flatMap(k=>[k+'-fill',k+'-edge',k]),'path'])map.setLayoutProperty(l,'visibility',on&&!(l.endsWith('-fill')&&surface()==='elev')?'visible':'none'); // no fills over the elevation colors: they would tint them
}
// The mapped outlines are traced with few points, so round them: walk the edge in even steps, average neighbours, then push back out what the averaging shrank.
function smoothRing(ring,reach){ // reach: metres
 const k=[kx(ring[0])*111195,111195],p=ring.map(q=>[(q[0]-ring[0][0])*k[0],(q[1]-ring[0][1])*k[1]]),at=[0];
 for(let i=1;i<p.length;i++)at.push(at[i-1]+Math.hypot(p[i][0]-p[i-1][0],p[i][1]-p[i-1][1]));
 const L=at.at(-1);reach=Math.min(reach,L/30);const n=Math.min(2500,Math.max(16,Math.round(L/Math.max(.4,reach/3))));if(!(L>1))return ring;
 let r=[];for(let i=0,j=0;i<n;i++){const d=L*i/n;while(at[j+1]<d)j++;const t=(d-at[j])/(at[j+1]-at[j]||1);r.push([p[j][0]+(p[j+1][0]-p[j][0])*t,p[j][1]+(p[j+1][1]-p[j][1])*t])}
 const pass=f=>{r=r.map((q,i)=>{const u=r[(i+n-1)%n],v=r[(i+1)%n];return[q[0]+f*((u[0]+v[0])/2-q[0]),q[1]+f*((u[1]+v[1])/2-q[1])]})};
 for(let i=Math.round(4*(reach/(L/n))**2);i>=0;i--){pass(.6);pass(-.615)}
 r.push(r[0]);return r.map(q=>[+(ring[0][0]+q[0]/k[0]).toFixed(7),+(ring[0][1]+q[1]/k[1]).toFixed(7)]);
}
const REACH={fairway:6,green:2.5,bunker:1.2,tee:1};
const smoothShape=f=>{const m=REACH[f.properties.k],g=f.geometry;if(!m)return f;const poly=c=>c.map(r=>smoothRing(r,m));
 return{...f,geometry:{type:g.type,coordinates:g.type==='Polygon'?poly(g.coordinates):g.coordinates.map(poly)}}};

// Elevation colors, as on a classic relief map: green at the lowest ground on this hole's own tees, fairway and green, then sand, orange and brown up to white at the highest.
// Nearby hills and hollows beyond that range stay solid green or white. Zoomed in, the range follows the part of the hole in view.
const elev={on:false,opacity:65};let elevJob=0,elevKey='',tint=null,tintTimer=0;
const readElev=()=>{try{const e=JSON.parse(localStorage.getItem('elevation'));if(e){elev.on=e.on===true;if(e.opacity>=0&&e.opacity<=100)elev.opacity=e.opacity}}catch{}};readElev();
const HEIGHTS=['#00573f','#3a9a66','#a3d39c','#f1e6b0','#f0b83c','#de7348','#9c4a2b','#b99f92','#ffffff'].map(h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)));
$('tints').style.background=`linear-gradient(90deg,${HEIGHTS.map(c=>`rgb(${c})`)})`;
function clearElev(){elevJob++;elevKey='';clearTimeout(tintTimer);tintTimer=0;tint=null;dropLayer('elev');tilt.colors();$('elev-key').hidden=true}
async function drawElev(){
 $('elev').hidden=!hole;$('elev').setAttribute('aria-pressed',elevOn());$('elev-set').hidden=!hole||!elevOn();$('elev-opacity').value=elev.opacity;
 if(!hole||!elevOn()){clearElev();return}
 if(!features.length)return; // runs again once the outlines are in
 const key=[course.id,sub,hole.n].join();
 if(key===elevKey){if(map.getLayer('elev')){map.setPaintProperty('elev','raster-opacity',elev.opacity/100);tilt.colors()}return}
 clearElev();elevKey=key;const me=elevJob,h=hole;
 try{
  const s=await renderHole.load(sceneOf(course));if(me!==elevJob)return;
  ground={id:course.id,s};
  const X=h.fit.map(p=>(p[0]-s.w)*s.kx),Y=h.fit.map(p=>(s.n-p[1])*s.ky),pad=350;
  const x0=Math.max(0,Math.floor(Math.min(...X)-pad)),y0=Math.max(0,Math.floor(Math.min(...Y)-pad)),W=Math.min(s.W,Math.ceil(Math.max(...X)+pad))-x0,H=Math.min(s.H,Math.ceil(Math.max(...Y)+pad))-y0;
  const c=el('canvas',{width:W,height:H}),g=c.getContext('2d'),z=new Float32Array(W*H);
  for(let y=0,o=0;y<H;y++){const u=Math.max(0,y+y0-1)*s.W,v=(y+y0)*s.W,w=Math.min(s.H-1,y+y0+1)*s.W;for(let x=0;x<W;x++,o++){const m=x+x0,l=m?m-1:m,r=m<s.W-1?m+1:m; // lightly smoothed, in feet
   z[o]=((s.z[u+l]+s.z[u+r]+s.z[w+l]+s.z[w+r]+2*(s.z[u+m]+s.z[w+m]+s.z[v+l]+s.z[v+r])+4*s.z[v+m])/16+s.base)/.3048006096}}
  tint={g,z,W,H,d:g.createImageData(W,H),pts:holeGround(h)};
  [tint.lo,tint.hi]=elevRange();paintElev();
  const ll=(x,y)=>[s.w+x/s.kx,s.n-y/s.ky];
  map.addSource('elev',{type:'canvas',canvas:c,coordinates:[ll(x0,y0),ll(x0+W,y0),ll(x0+W,y0+H),ll(x0,y0+H)],animate:false});
  map.addLayer({id:'elev',type:'raster',source:'elev',paint:{'raster-fade-duration':0,'raster-opacity':elev.opacity/100}},FIRST_LINE);
  tint.corners=[ll(x0,y0),ll(x0+W,y0),ll(x0+W,y0+H),ll(x0,y0+H)];tilt.colors();
  $('elev-key').hidden=false;
 }catch(e){console.error(e);if(me===elevJob){elevKey='';oops('The elevation colors did not load.',drawElev)}}
}
// Heights every 4 m on this hole's tees, fairway and green: turf within 50 m of its line and nearer to it than to any other hole's.
function holeGround(h){
 const k=[kx(h.line[0])*111195,111195],o=h.line[0],M=p=>[(p[0]-o[0])*k[0],(p[1]-o[1])*k[1]],own=h.line.map(M),out=[];
 const far=(p,l)=>{let b=1/0;for(let i=1;i<l.length;i++){const[A,B]=[l[i-1],l[i]],x=B[0]-A[0],y=B[1]-A[1],t=Math.min(1,Math.max(0,((p[0]-A[0])*x+(p[1]-A[1])*y)/(x*x+y*y||1)));b=Math.min(b,Math.hypot(A[0]+t*x-p[0],A[1]+t*y-p[1]))}return b};
 const others=course.sets.flatMap(s=>s.holes).filter(x=>x!==h).map(x=>x.line.map(M)).filter(l=>l.some(p=>far(p,own)<400)||far(own[0],l)<100);
 const turf=features.filter(f=>/fairway|green|tee/.test(f.properties.k)).flatMap(f=>f.geometry.type==='Polygon'?[f.geometry.coordinates]:f.geometry.coordinates);
 const add=p=>{const q=[o[0]+p[0]/k[0],o[1]+p[1]/k[1]],z=heightAt(q);if(z===z)out.push({q,z})};
 for(const t of turf){const r=t[0].map(M),xs=r.map(p=>p[0]),ys=r.map(p=>p[1]),x1=Math.max(...xs),y1=Math.max(...ys);
  if(!r.some(p=>far(p,own)<50)&&!own.some(p=>inside([o[0]+p[0]/k[0],o[1]+p[1]/k[1]],t)))continue;
  for(let y=Math.min(...ys)+1;y<y1;y+=4)for(let x=Math.min(...xs)+1;x<x1;x+=4){const p=[x,y],d=far(p,own);if(d<50&&inside([o[0]+x/k[0],o[1]+y/k[1]],t)&&!others.some(l=>far(p,l)<d))add(p)}}
 for(const e of[own[0],own.at(-1)])for(let y=-6;y<=6;y+=4)for(let x=-6;x<=6;x+=4)add([e[0]+x,e[1]+y]); // the two ends always count
 return out;
}
// Lowest and highest ground to color between, for the current view, in feet.
function elevRange(){
 const box=map.getContainer(),w=box.clientWidth,h=box.clientHeight,all=tint.pts,see=all.filter(p=>{const s=map.project(p.q);return s.x>=0&&s.y>=0&&s.x<=w&&s.y<=h});
 const ends=(a,q)=>{a=Float32Array.from(a).sort();return[a[Math.floor(a.length*q)],a[Math.min(a.length-1,Math.floor(a.length*(1-q)))]]};
 let r=ends((see.length>5?see:all).map(p=>p.z),.004);
 // looking mostly at ground beside the hole: move over to everything in view
 const mpp=perPx()*.3048006096,cover=see.length*16/(w*h*mpp*mpp),part=see.length/all.length,f=v=>Math.min(1,Math.max(0,v)),t=see.length>5?f((.1-cover)/.07)*f((.6-part)/.3):1;
 if(t){const v=[];for(let j=1;j<16;j++)for(let i=1;i<24;i++){const p=map.unproject([w*i/24,h*j/16]),z=heightAt([p.lng,p.lat]);if(z===z)v.push(z)}if(v.length>20){const e=ends(v,.02);r=r.map((x,i)=>x+(e[i]-x)*t)}}
 const spare=(1.5-(r[1]-r[0]))/2;return spare>0?[r[0]-spare,r[1]+spare]:r; // under 1.5 ft the survey's own noise would show
}
const LUT=new Uint32Array(1024);
{const b=new Uint8ClampedArray(LUT.buffer);for(let i=0;i<1024;i++){const t=i/1023*(HEIGHTS.length-1),k=Math.min(HEIGHTS.length-2,t|0);for(let q=0;q<3;q++)b[i*4+q]=HEIGHTS[k][q]+(HEIGHTS[k+1][q]-HEIGHTS[k][q])*(t-k);b[i*4+3]=255}}
function paintElev(){
 const{g,z,W,H,d,lo,hi}=tint,out=new Uint32Array(d.data.buffer),k=1023/(hi-lo);
 for(let i=0;i<z.length;i++){const v=(z[i]-lo)*k;out[i]=LUT[v<0?0:v>1023?1023:v|0]}
 const fade=(x,y)=>{d.data[(y*W+x)*4+3]=255*Math.min(1,Math.min(x,y,W-1-x,H-1-y)/25)}; // soft outer edge
 for(let y=0;y<H;y++)if(y<25||y>=H-25)for(let x=0;x<W;x++)fade(x,y);else for(let x=0;x<25;x++){fade(x,y);fade(W-1-x,y)}
 g.putImageData(d,0,0);
 const src=map.getSource('elev');if(src){src.play();map.once('render',()=>{if(map.getSource('elev')===src)src.pause()});map.triggerRepaint()}
 const n=v=>(hi-lo<10?v.toFixed(1):Math.round(v))+' ft';$('low').textContent=n(lo);$('high').textContent=n(hi);
}
// Glide the colors to the range for the current view.
function followView(){
 if(tintTimer||!tint||tilt.active())return; // tilted, the colors keep their range
 const step=()=>{tintTimer=0;if(!tint)return;const[a,b]=elevRange(),near=.01*(b-a);if(Math.abs(a-tint.lo)<near&&Math.abs(b-tint.hi)<near)return;
  const done=Math.abs(a-tint.lo)<4*near&&Math.abs(b-tint.hi)<4*near;tint.lo=done?a:tint.lo+(a-tint.lo)*.45;tint.hi=done?b:tint.hi+(b-tint.hi)*.45;paintElev();tintTimer=setTimeout(step,45)};
 tintTimer=setTimeout(step,30);
}
map.on('move',followView);map.on('moveend',followView);
const setElev=e=>{Object.assign(elev,e);try{localStorage.setItem('elevation',JSON.stringify(elev))}catch{}drawElev();drawOutlines();drawTopo()};
// A lock on what Pro would open here. Pressing one is answered by tiers.js.
function drawLocks(){
 const lock=(id,on,kind)=>{const b=$(id);if(on){b.dataset.pro=kind;b.setAttribute('aria-description','Part of Pro')}else{delete b.dataset.pro;b.removeAttribute('aria-description')}},shut=!!course&&!terrainAt();
 for(const id of['art','elev','topo','plays','slopes','tilt'])lock(id,shut,'terrain');for(const id of['clubs','clubs-2','pattern'])lock(id,!tiers.clubs,'clubs');$('bag').classList.toggle('locked',!tiers.clubs);
}
async function drawArt(){
 drawLocks();$('view').hidden=!hole;$('art').setAttribute('aria-pressed',artOn());$('photo').setAttribute('aria-pressed',!artOn());$('relief-set').hidden=!hole||!artOn();drawElev();drawOutlines();
 if(!hole||!artOn()){clearArt();tilt.refresh();return}
 if(!features.length||!holeView)return; // drawn once the outlines arrive
 const v=holeView,key=[course.id,sub,hole.n,v.bearing,v.zoom,v.W,v.H,relief].join();if(key===artView)return;
 artView=key;const me=++artJob,h=hole,k=holeKey(h);let e=ahead.get(k);
 if(!forView(e,v,relief)||!e.art){e?.art?.drop();e={v,relief,density:e?.density,lines:e?.lines,art:artOf(v,h)};ahead.set(k,e)}
 e.art.now();if(!e.ready)status('Drawing the hole');
 try{
  const r=await e.art;e.ready=true;
  if(me!==artJob)return;
  showArt(r,mppOf(v));drawn();tilt.refresh();if(!map.isMoving())drawDetail();prepareSoon();if(r.est>2&&!$('note').textContent)$('note').textContent='Some or all trees in this rendering are estimated from the satellite photo, because no tree height survey covers them.';
 }catch(e){console.error(e);if(me===artJob){artView=null;ahead.delete(k);drawn();oops('The rendering did not load.',drawArt)}}
}

// Zoomed well in, draw the part in view again at full sharpness on top.
async function drawDetail(){
 const mpp=perPx()*.3048006096;
 if(tilt.active()||!artOn()||!hole||!artLayer||mpp>artMpp*.62){clearDetail();return}
 const box=map.getContainer(),at=map.getCenter(),br=map.getBearing(),w=box.clientWidth*mpp,h=box.clientHeight*mpp;
 if(detail&&detail.relief===relief&&Math.abs(detail.br-br)<1&&mpp/detail.mpp>.6&&mpp/detail.mpp<1.6){
  const b=br*RAD,dx=(at.lng-detail.at.lng)*Math.cos(at.lat*RAD)*111320,dy=(detail.at.lat-at.lat)*111195;
  if(Math.abs(dx*Math.cos(b)+dy*Math.sin(b))+w/2<=detail.w*.45&&Math.abs(-dx*Math.sin(b)+dy*Math.cos(b))+h/2<=detail.h*.45)return}
 const me=++detailJob,W=w*1.4,H=h*1.4,px=Math.min(Math.min(2,devicePixelRatio||1)*1.1/mpp,2600/Math.max(W,H));
 try{
  await new Promise(r=>setTimeout(r,60));if(me!==detailJob)return;
  const r=await(detailDraw=renderHole(sceneOf(course),{lon:at.lng,lat:at.lat,bearing:br,w:W,h:H,px,img:course.img,relief},features,hole));
  if(me!==detailJob||!artLayer)return;
  dropLayer('art-detail');detail={at,br,mpp,w:W,h:H,relief};
  map.addSource('art-detail',{type:'canvas',canvas:r.canvas,coordinates:r.corners,animate:false});
  map.addLayer({id:'art-detail',type:'raster',source:'art-detail',paint:{'raster-fade-duration':0}},'under-elev');
 }catch(e){if(me===detailJob)console.error(e)}
}

// Courses that have every word of the search in their name or city, in any order. Accents, apostrophes and other marks don't count.
const plain=s=>s.normalize('NFD').replace(/[\u0300-\u036f'\u2018\u2019`]/g,'').toLowerCase().replace(/&/g,' and ').replace(/[^a-z0-9]+/g,' ').trim();
const found=()=>{const words=plain($('q').value).split(' ');return courses.filter(c=>{const s=plain(c.name+' '+c.city);return words.every(w=>s.includes(w))})};
function drawList(keep){
 const q=$('q').value.trim(),hit=found();
 const favorite=c=>isFav(c.id),courseRow=c=>{
  const b=el('button',{onclick:()=>go(c.id)},el('b',{textContent:c.name}),el('span',{textContent:[c.city,c.holes?c.holes+' holes mapped':'Course view only',plannedIn(c)&&plannedIn(c)+' planned'].filter(Boolean).join(', ')}));
  b.setAttribute('aria-current',c===course);return el('li',{},b,starButton(c.id,c.name))};
 // Favorite holes. What the row says about the hole comes with its course's file; until then it has only the name.
 const holeRows=q?[]:courses.flatMap(c=>{
  const row=(k,n,facts)=>{const name=`${c.name}, hole ${n}`;return el('li',{},el('button',{onclick:()=>go(c.id,k,n)},el('b',{textContent:name}),el('span',{textContent:facts})),starButton(`${c.id}/${k}/${n}`,name))};
  if(c.sets)return c.sets.flatMap((s,k)=>s.holes.filter(h=>isFav(`${c.id}/${k}/${h.n}`)).map(h=>row(k,h.n,[c.sets.length>1&&s.name,h.par&&`Par ${h.par}`,teeYards(h,c,k)].filter(Boolean).join(', '))));
  const keys=Object.keys(favs).filter(k=>k.startsWith(c.id+'/')&&isFav(k)).map(k=>k.split('/'));
  if(keys.length)loadCourse(c).then(drawFavs,()=>{});
  return keys.map(([,k,n])=>row(+k,n,c.city))});
 const top=[...hit.filter(favorite).map(courseRow),...holeRows],title=t=>el('li',{className:'group',textContent:t});
 $('list').replaceChildren(...(top.length?[title('Favorites'),...top]:[]),...(top.length&&hit.some(c=>!favorite(c))?[title('Courses')]:[]),...hit.filter(c=>!favorite(c)).map(courseRow));
 if(!q)$('list').prepend(el('li',{},el('button',{onclick:()=>go()},el('b',{textContent:'All courses'}),el('span',{textContent:'Show every course on the map'}))));
 if(!hit.length)$('list').append(el('li',{id:'none',textContent:'No course matches that search.'}));
 if(!q&&!keep)$('list').querySelector('[aria-current=true]')?.scrollIntoView({block:'nearest'});
}
function drawPins(){
 pins.forEach(p=>p.remove());
 pins=course?[]:courses.map(c=>{const b=el('button',{className:'pin',onclick:()=>go(c.id)},el('i'),el('span',{className:'tip',textContent:c.name}));b.setAttribute('aria-label',c.name);
  return new maplibregl.Marker({element:b}).setLngLat([(c.bbox[0]+c.bbox[2])/2,(c.bbox[1]+c.bbox[3])/2]).addTo(map)});
}
// The hole bar floats over the map at every size. Its card (hole numbers, course facts) opens from the middle button, and is open while a course has no hole picked.
const phone=matchMedia('(max-width:760px)');
// On a phone, a course opens with its holes in one row that swipes sideways, so the course can be seen above it. "All holes" opens the rest of the card.
let whole=false;
const strip=()=>{const on=phone.matches&&!hole&&!whole&&!!course?.sets[sub]?.holes.length;document.body.classList.toggle('swipe',on);$('all-holes').hidden=!!hole||!phone.matches||!course?.sets[sub]?.holes.length;$('all-holes').textContent=on?'All holes':'Fewer';$('all-holes').setAttribute('aria-expanded',!on)};
const sheet=on=>{if(on&&course)drawBar();document.body.classList.toggle('sheet',on);$('pick').setAttribute('aria-expanded',on)};
const layersPanel=on=>{document.body.classList.toggle('layers',on);$('layers').setAttribute('aria-expanded',on)};
// Course list: a column that folds away on a computer, a drawer on a phone. It folds by itself when a hole is picked, until the person opens or closes it themselves.
let sideChoice=null;try{sideChoice=localStorage.getItem('side')}catch{}
function fold(on,chosen){
 document.body.classList.toggle('folded',on);$('menu').setAttribute('aria-expanded',!on);
 if(chosen){sideChoice=on?'closed':'open';try{localStorage.setItem('side',sideChoice)}catch{}}
}
fold(sideChoice==='closed');
const drawer=on=>{document.body.classList.toggle('open',on);$('main').inert=on;if(phone.matches)$('menu').setAttribute('aria-expanded',on);if(on)$('fold').focus({preventScroll:true})};
phone.addEventListener('change',()=>{drawer(false);strip()});
function drawBar(){
 const set=course?.sets[sub],hs=set?.holes||[];
 $('menu-name').textContent=course?.name||'Courses';$('menu').setAttribute('aria-label',`${course?.name||'Courses'}, show the course list`);$('dock').hidden=!course;document.body.classList.toggle('docked',!!course);
 $('pick').replaceChildren(el('b',{textContent:hole?`Hole ${hole.n}`:hs.length?'Pick a hole':'Course view'}),el('span'));
 $('prev').hidden=$('next').hidden=!hs.length;
 $('name').textContent=course?.name||'';$('facts').replaceChildren();drawOffline();
 if(course){const k=hs.filter(savedAt).length,u=hs.filter(unsaved).length;$('facts').append([course.city,set?.par&&`par ${set.par}`,k&&`plans saved for ${k} of ${hs.length} holes`,u&&`unsaved changes on ${u===1?'1 hole':u+' holes'}`].filter(Boolean).join(', '));
  if(course.web)$('facts').append('  ',el('a',{href:course.web,target:'_blank',rel:'noopener',textContent:'Website',style:'color:inherit'}))}
 $('whole').hidden=!hole;
 if(course){const k=hole?planKey():course.id;$('fav').setAttribute('aria-pressed',isFav(k));$('fav').title=isFav(k)?'Remove from favorites':'Add to favorites';$('fav-name').textContent=hole?'Favorite hole':'Favorite course';$('fav').onclick=()=>setFav(k,!isFav(k))}
 $('subs').replaceChildren(...(course&&course.sets.length>1?course.sets.map((s,i)=>{const b=el('button',{textContent:s.name,onclick:()=>{sub=i;pick(null)}});b.setAttribute('aria-pressed',i===sub);return b}):[]));
 $('holes').replaceChildren(...hs.map(h=>{const b=el('button',{onclick:()=>pick(h)},el('span',{className:'num',textContent:h.n}),el('small',{textContent:h.par?`Par ${h.par}`:''}));
  const p=savedAt(h);f=isFav(`${course.id}/${sub}/${h.n}`);b.classList.toggle('planned',!!p);b.classList.toggle('unsaved',unsaved(h));b.classList.toggle('fav',f);b.setAttribute('aria-label',`Hole ${h.n}${p?', plan saved':''}${unsaved(h)?', unsaved changes':''}${f?', favorite':''}`);b.setAttribute('aria-current',h===hole);return b}));
 strip();drawTees();
}
// The tee menu, the line under the hole number and the note, which all go by the tees picked and whether this hole's start was placed by hand.
const rating=t=>{const f=r=>`${r[0].toFixed(1)} / ${r[1]}`;return[t.men&&f(t.men),t.women&&'women '+f(t.women)].filter(Boolean).join(', ')};
function drawTees(){
 const hs=course?.sets[sub]?.holes||[],list=teesOf()?.tees,t=teeOf(),own=!!hole&&byHand(hole,(plans.get(planKey())||savedAt(hole))?.tee),row=hole&&teeRow(hole);
 $('pick').lastChild.textContent=!hole?hs.length?`${hs.length} holes`:'Holes not mapped':[hole.par&&`Par ${hole.par}`,own?'own start point':teeYards(hole),hole.hcp&&`Hcp ${hole.hcp}`].filter(Boolean).join(', ');
 $('tee-row').hidden=!hs.length;
 const opts=(list||[{id:'',name:'Back tees',none:true}]).map(t=>[t.id,t.none?'Back tees (no tee list for these holes)':[t.name,`${t.yds.toLocaleString('en-US')} yds`,rating(t)].filter(Boolean).join(' \u00b7 ')]);
 if(hole)opts.push(['hand',own?'Placed by hand on this hole':'Place by hand on this hole']);
 $('tee').replaceChildren(...opts.map(([value,textContent])=>el('option',{value,textContent})));$('tee').value=own||placing?'hand':t?.id||'';
 $('note').textContent=!course?'':!hole?course.note||'':own?'':row?row[3]?'No tee box is mapped at this length, so the start point is measured along the hole. If it looks off, place it by hand.':'':hole.pad?'':'No tee boxes are mapped for this hole, so the start point is a rougher guess. If it looks off, place it by hand.';
}
function stopPlacing(){if(placing){placing=false;document.body.classList.remove('placing');if(/where you tee off/.test($('load').textContent))status('')}drawTees()}
function placeStart(){placing=true;document.body.classList.add('placing');sheet(false);status(`${phone.matches?'Tap':'Click'} the map where you tee off`);drawTees()}
// Moves the starts that were on a tee to the tees picked now, and draws them.
function followTees(){
 for(const[k,p]of plans){const h=k.startsWith(course.id+'/'+sub+'/')&&course.sets[sub].holes.find(h=>k===`${course.id}/${sub}/${h.n}`);if(h){p.tee=startOf(h,p.tee);touch(k)}}
 drawList(true);drawHoles();if(hole){drawPlan();fitHole(hole);prepareSoon()}else drawTees();
}
function pickTee(id){
 stopPlacing();if(id==='hand')return placeStart();
 if(id){teePicks[course.id+'/'+sub]=id;try{localStorage.setItem('tees',JSON.stringify(teePicks))}catch{}}
 if(hole&&byHand(hole,plan.tee)){plan.tee=teeSpot(hole);keepPlan()}
 followTees();
}
function drawHoles(){
 marks.forEach(m=>m.remove());
 const hs=course?.sets[sub]?.holes||[];
 marks=hs.filter(h=>h!==hole).map(h=>{const b=el('button',{className:'hole'+(hole?' off':''),textContent:h.n,onclick:()=>pick(h)});b.setAttribute('aria-label',`Hole ${h.n}`);
  return new maplibregl.Marker({element:b}).setLngLat(teeSpot(h)).addTo(map)});
 const src=map.getSource('path');
 src.setData({type:'FeatureCollection',features:hs.filter(h=>h!==hole).flatMap(h=>{const p=savedAt(h),any=!!hole;
  return p?[{type:'Feature',properties:{any,plan:1},geometry:{type:'LineString',coordinates:targetsOf(p).flatMap((t,i,l)=>flight(i?l[i-1].at:startOf(h,p.tee),t.at,t.shape))}},{type:'Feature',properties:{any,plan:2},geometry:{type:'MultiPoint',coordinates:targetsOf(p).map(t=>t.at)}}]
   :[{type:'Feature',properties:{any,plan:0},geometry:{type:'LineString',coordinates:[teeSpot(h),...lineAhead(h.line,teeSpot(h))]}}]})});
}
// The area that takes a press around each hole number is 44 pixels wide, or less where numbers sit closer than that, so none covers another.
function spaceHoles(){const at=marks.map(m=>map.project(m.getLngLat()));marks.forEach((m,i)=>{let d=60;at.forEach((q,j)=>{if(j!==i)d=Math.min(d,Math.hypot(q.x-at[i].x,q.y-at[i].y))});m.getElement().style.setProperty('--spare',Math.max(0,Math.min(8,(d-28)/2))+'px')})}
map.on('moveend',spaceHoles);
// While the shots of a round are on the map (shots.js), the plan steps aside, unless the round is being played: logging is {key,click,left,room,plan,ball,changed}. plan: it stays, and starts at `ball` when that is set.
// changed() is called when the plan was. Going to any other hole ends it.
function leaveLog(){if(!logging||hole&&planKey()===logging.key)return;const l=logging;stopLog();l.left()}
const endNote=()=>{$('plan-note').blur();document.body.classList.remove('noting')}; // leaving the box keeps what was typed, also where a press on a button does not take the focus from it
function stopLog(){endNote();logging=null;document.body.classList.remove('logging','planning')}
function pick(h,quiet,replace){ // replace: the address changes without a new step for the Back button
 const lost=document.activeElement?.closest('#holes,.hole,#whole');if(placing)stopPlacing();closeGreen();hole=h;leaveLog();sheet(!h);if(phone.matches)layersPanel(false);if(h&&!sideChoice&&!phone.matches)fold(true);
 holeView=null;slope=SLOPE;slopeKey='';h&&artOn()?leaveArt():clearArt();drawBar();drawHoles();drawPlan();drawTopo();
 drawHint();if(h){fitHole(h);useLines(h)}
 else{drawArt();const s=course.sets[sub];fit(course.sets.length>1?s.holes.flatMap(x=>x.fit):corners(course.bbox))}
 if(!quiet)setHash(replace);
 if(lost)$('pick').focus({preventScroll:true}); // what was pressed is gone
 if(h)tiers.holeOpened();
}
const TITLE=document.title;
// Opening a course or hole is a step that Back undoes. The arrows from hole to hole are not, so that Back after a round goes to the course.
function setHash(replace){
 const s=course?.sets[sub];
 const t=course?course.id+(sub?`-course-${sub+1}`:'')+(hole?`-hole-${hole.n}`:''):'all';
// The name comes after the address, so that it goes with the new step in the browser's history.
 if(location.hash.slice(1)!==t)history[replace?'replaceState':'pushState'](null,'','#'+t);
 document.title=course?`${hole?`Hole ${hole.n}, `:''}${course.name} \u00b7 Dogleg`:TITLE;
}
// A course's own file is fetched once. A failed one is tried again the next time it is needed.
const files=new Map();
function courseFile(id){
 if(!files.has(id)){const p=fetch(`courses/${id}.json`).then(r=>{if(!r.ok)throw Error(`courses/${id}.json`);return r.json()});files.set(id,p);p.catch(()=>files.delete(id))}
 return files.get(id);
}
const loadCourse=async c=>c.sets?c:Object.assign(c,await courseFile(c.id));
let trips=0;
function reopen(){const c=course,s=sub,h=hole;course=null;go(c.id,s,h?.n,true)} // loads all of the course's files again
async function go(id,k=0,n,replace){
 const lost=document.activeElement?.closest('#list,.pin,#q');drawer(false);
 const c=courses.find(c=>c.id===id)||null,trip=++trips;
 if($('load').textContent==='Loading the course')status('');tiers.calm();
 if(c&&!c.sets){
  status('Loading the course');
  try{await loadCourse(c)}catch{if(trip===trips){if(!ready){drawList();drawPins();fit(corners(county))}status('');oops('This course did not load. Check your connection.',()=>go(id,k,n,replace))}return}
  if(trip!==trips)return; // something else was picked meanwhile
  status('');
 }
 const changed=!ready||c!==course;ready=true;
 course=c;sub=c&&c.sets[k]?k:0;hole=null;
 if(changed){clearArt();for(const e of ahead.values())e.art?.drop();ahead.clear();fairways=[];features=[];drawList();drawPins();map.getSource('geo').setData(empty);coarse=empty;dense=null;slope=SLOPE;slopeKey='';denseJob++;map.getSource('topo').setData(empty);
  for(const p of['photo','wide'])if(map.getLayer(p)){map.removeLayer(p);map.removeSource(p)}}
 if(!c){sheet(false);if(!sideChoice)fold(false);drawBar();drawHoles();drawPlan();drawTopo();clearArt();drawArt();fit(corners(county));setHash(replace);if(lost)(phone.matches?$('menu'):$('list').querySelector('button'))?.focus({preventScroll:true});return}
 pick(c.sets[sub]?.holes.find(h=>String(h.n)===String(n))||null,false,replace);if(lost)$('pick').focus({preventScroll:true});
 if(!changed)return;
 const me=++loads;status('Loading satellite photo');
 for(const[p,file,box]of[['wide',c.id+'-wide',c.wide],['photo',c.id,c.img]]){
  map.addSource(p,{type:'image',url:new URL(`img/${file}.jpg`,location.href).href,coordinates:corners(box)});
  map.addLayer({id:p,type:'raster',source:p,paint:{'raster-fade-duration':200}},'under-elev')}
 if(terrainAt(null,c))tiers.file(`topo/${sceneOf(c)}.json`).then(r=>{if(!r.ok)throw 0;return r.json()}).then(t=>{if(me===loads){coarse=decodeTopo(t);if(!dense)map.getSource('topo').setData(coarse)}}).catch(()=>{if(me===loads)oops('The contour lines for this course did not load.',reopen)});
 try{const g=await(await fetch(`geo/${c.id}.json`)).json();if(me===loads){if(offlineOn&&savedOffline().includes(c.id))setTimeout(()=>loadOffline().then(()=>golfOffline.refresh(c.id),()=>{}),3000);features=g.features.map(smoothShape);drawRings();map.getSource('geo').setData({type:'FeatureCollection',features});drawSlopes();
  fairways=g.features.filter(f=>f.properties.k==='fairway').flatMap(f=>f.geometry.type==='Polygon'?[f.geometry.coordinates]:f.geometry.coordinates);
  if(hole&&!planless()&&!plan?.moved){const was=plan&&String(starts());drawPlan();if(String(starts())!==was)fitHole(hole)}
  drawArt();if(hole&&pressed?.key===planKey())pressGreen(pressed.p)}}catch{if(me===loads)oops('The outlines for this course did not load.',reopen)}
}
const place=()=>location.hash.slice(1).match(/^(.+?)(?:-course-(\d+))?(?:-hole-(\w+))?$/);
function route(){const m=place();go(m?.[1],m?.[2]?m[2]-1:0,m?.[3],true)}

// What tiers.js needs from the map. Plans go by their key, course/set of holes/hole.
let started;
window.golfApp={
 ready:new Promise(r=>started=r),
 rounds:{ // what rounds.js needs
  list:()=>courses.filter(c=>c.holes),load:async id=>{const c=courses.find(c=>c.id===id);if(!c)throw Error(`No course ${id}`);return loadCourse(c)},
  at:()=>course&&{id:course.id,set:sub},tee:(c,k)=>teeOf(c,k)?.id},
 map,yards,
 quiet(on){fromBall=null;if(on===quiet)return;if(on&&tilt.active())$('tilt').click();quiet=on;document.body.classList.toggle('quiet',on);if(!course)return;if(plan)measure();if(on){clearArt();clearElev()}drawBar();drawTopo();drawArt();drawSlopes()},
 saveForRound:id=>{if(offlineOn&&!savedOffline().includes(id)&&!savingCourse&&course?.id===id)saveOffline(true)},
 log:{ // what shots.js needs
  async start(key,{click,left,changed,plan=false,room=236}){ // room: how high the panel gets, in pixels
   const[id,s,n]=key.split('/');endNote();logging={key,click,left,changed,room,plan,ball:null};document.body.classList.add('logging');document.body.classList.toggle('planning',plan);
   if(hole&&planKey()===key){drawPlan();sheet(false);fitHole(hole)}else await go(id,+s,n,true)},
  stop(){stopLog();if(hole){drawPlan();fitHole(hole)}},
  // Between planning the hole and editing its shots.
  // The note of the plan and what else is kept with it, above the panel.
  note(on=!document.body.classList.contains('noting')){if(!on)endNote();else{document.body.classList.add('noting');$('plan-note').focus()}logging?.changed?.()},
  view(on,room){if(!logging)return;endNote();logging.plan=on;logging.room=room;document.body.classList.toggle('planning',on);closeGreen();drawPlan();fitHole(hole);if(plan?.ball)fitBall()},
  // Where the ball lies, or null for the tee. still: the map stays where it is.
  ball(at,still){if(!logging?.plan||String(at)===String(logging.ball))return;logging.ball=at;if(!still)endNote();drawPlan();if(!still)at?fitBall():fitHole(hole)},
  tees(id){if(id&&teesOf()?.tees.some(t=>t.id===id)&&teeOf()?.id!==id)pickTee(id)},
  tools:()=>({moved:!!plan?.moved,ball:!!plan?.ball,saved:!!savedAt(hole),noting:document.body.classList.contains('noting')}),
  onGreen:p=>onGreen(p),green:()=>greenRings()?.[0],aim:()=>plan?.pts[0]&&{from:starts()[0],to:plan.pts[0].at},plan:()=>{const p=savedAt(hole);return p&&{tee:p.tee,pts:targetsOf(p).map(t=>t.at)}},
  ready:()=>!!features.length,lineOf:(k,n)=>course.sets[k]?.holes.find(h=>h.n===n)?.line,bag:()=>tiers.clubs?inBag().map(c=>({...c})):[],clubs:()=>tiers.clubs?inBag().map(c=>c.club):[...NAMES],
  lie:p=>{if(!features.length)return null;for(const k of['green','bunker','tee','fairway'])if(features.some(f=>f.properties.k===k&&(f.geometry.type==='Polygon'?[f.geometry.coordinates]:f.geometry.coordinates).some(r=>inside(p,r))))return k;return'rough'}},
 sceneName:id=>sceneOf(courses.find(c=>c.id===id)),
 name:k=>courses.find(c=>c.id===k.split('/')[0])?.name||'another course',
 openBag:()=>openBag(),
 pattern:()=>patternCount, // how many tracked shots are on the map
 greenColors:()=>!!map.getLayer('green-tint'),
 at:()=>({key:course&&hole?planKey():'',id:course?.id,locked:!!hole&&!terrainAt(),sample:course?.sample?`${course.id}/0/${course.sample[0]}`:''}),
 tilt:()=>tilt.state(),
 trees:()=>marked.map(t=>{const q=map.project(t.at),b=map.getContainer().getBoundingClientRect();return{x:q.x+b.x,y:q.y+b.y,clear:t.gap>=0}}), // the marked trees on the screen, for the site checks
 sampleNames:()=>`holes ${course.sample.slice(0,-1).join(', ')} and ${course.sample.at(-1)}`,
 async open(k){const[id,s,n]=k.split('/');if(!hole||course.id!==id||planKey()!==k)await go(id,+s,n);return!!hole&&planKey()===k},
 // Puts someone's unsaved shots back and saves them: 'saved', 'taken' when another plan is saved there now, or nothing.
 async resume(d){
  if(!await this.open(d.key))return;
  readSaved();const taken=saved.has(d.key);plans.set(d.key,{tee:d.tee,pts:d.pts,note:d.note||'',moved:true});showPlanned();drawPlan();fitHole(hole);
  return taken?'taken':savePlan()&&'saved';
 },
 // Deletes saved plans and, when there is one, saves the draft in the same step. Returns what undo() needs.
 swap(keys,d){
  if(d)return hole&&planKey()===d.key?savePlan(keys):null;
  readSaved();const gone=keys.filter(k=>saved.has(k)).map(k=>[k,saved.get(k)]);if(!keepSaved(m=>{for(const k of keys)m.delete(k)}))return null;
  showPlanned();if(hole&&!plan.moved)drawPlan();return gone;
 },
 undo(gone,d){ // plans saved again since are left alone
  if(!keepSaved(m=>{if(d)m.delete(d.key);for(const[k,p]of gone)if(!m.has(k))m.set(k,p)}))return;
  if(d)plans.set(d.key,{tee:d.tee,pts:d.pts,note:d.note||'',moved:true});showPlanned();if(hole)drawPlan();
 }};
addEventListener('tier',()=>{
 let moved=false;if(clubsOn!==tiers.clubs){clubsOn=tiers.clubs;readBag();const d=teeClub()?.yds||250;moved=d!==driver;driver=d;if(moved)for(const[k,p]of plans)if(!saved.has(k)){p.stale=true;touch(k)}}
 drawLocks();if(!courses.length||!course)return;
 if(terrainOn!==tiers.terrain){terrainOn=tiers.terrain;ground=null;reopen()}else if(hole)moved?redrive():measure(); // opened again with the other terrain files
});
let terrainOn=tiers.terrain,clubsOn=tiers.clubs;

// sync.js brought in changes from the person's account. The keys say what changed.
addEventListener('account-data',e=>{
 const has=k=>e.detail.some(x=>x.startsWith(k));
 readSaved();readFavs();readBag();readPlaysLike();readRings();readCards();readHand();readTees();readContours();readSlopes();readArt();readElev();tilt.read();$('relief').value=relief;
 if(!courses.length){driver=teeClub()?.yds||driver;return}
 if(has('bag')){useBag();if($('bag').open)drawBag()}
 if(has('plan.')){showPlanned();if(hole&&!plan?.moved)drawPlan()}else if(has('fav.'))drawFavs();
 if(has('set.tees')&&course)followTees();
 if(has('set.')){hideArcs();drawHand();if(plan)measure();drawTopo();drawDense();drawArt()}
});
let noted='';
addEventListener('account-note',e=>{const{text,kind}=e.detail;$('sync-note').textContent=text;if(kind==='full'&&text&&text!==noted)oops(text);noted=text});
// My rounds comes in its own files, which load the first time it is opened.
let roundsFiles=null;
const load=e=>new Promise((done,fail)=>{e.onload=done;e.onerror=()=>{e.remove();fail()};document.head.append(e)});
function loadRounds(){
 const js=src=>load(el('script',{src}));
 return roundsFiles??=Promise.all([load(el('link',{rel:'stylesheet',href:'rounds.css'})),js('roundsync.js').then(()=>js('rounds.js')),js('shots.js'),js('handicap.js'),js('live.js'),js('stats.js'),js('clubs.js'),...(tiers.on.tests?[js('testrounds.js')]:[]),...(tiers.on.auto?[js('detect.js')]:[])]).catch(e=>{roundsFiles=null;throw e});
}
// A round that was being played goes on after a reload.
function backToRound(){
 if(!tiers.on.rounds)return;let p;try{p=JSON.parse(localStorage.getItem('playing'))}catch{}
 const d=new Date();if(!p||p.day!==[d.getFullYear(),d.getMonth()+1,d.getDate()].map(n=>String(n).padStart(2,'0')).join('-'))return;
 if(p.open)loadRounds().then(()=>golfLive.back(),()=>oops('Your round did not open. Check your connection.',backToRound));else golfApp.quiet(!!p.quiet);
}
async function openRounds(){
 drawer(false);
 try{await loadRounds()}catch{oops('Your rounds did not open. Check your connection.',openRounds);return}
 golfRounds.open();
}
// Rounds that have not reached the account yet, from a course without a signal for example, are sent when the app is next open.
addEventListener('account-synced',()=>{try{if(cloud&&tiers.on.rounds&&!roundsFiles&&JSON.parse(localStorage.getItem('roundsHere'))?.unsent)loadRounds().then(()=>golfRounds.sync(),()=>{})}catch{}});
// Saving a course to open it without a signal. It goes with My rounds, and a trial run leaves nothing behind on the device.
const offlineOn=tiers.on.rounds&&!tiers.trying&&'serviceWorker'in navigator&&'caches'in window;let offlineFile=null,savingCourse='';
const loadOffline=()=>offlineFile??=load(el('script',{src:'offline.js'})).catch(e=>{offlineFile=null;throw e});
const savedOffline=()=>{try{return Object.keys(JSON.parse(localStorage.getItem('offline'))||{})}catch{return[]}};
function drawOffline(){const b=$('offline');b.hidden=!offlineOn||!course;if(b.hidden)return;b.disabled=!!savingCourse;b.textContent=savingCourse?savingCourse===course.id?'Saving this course\u2026':'Saving another course\u2026':savedOffline().includes(course.id)?'Saved to open without a signal. Remove':'Save to open without a signal'}
async function saveOffline(quietly){ // quietly: a round starts there, and nobody asked for it
 const c=course;if(savingCourse||!c)return;savingCourse=c.id;drawOffline();
 try{await loadOffline();if(golfOffline.saved(c.id))await golfOffline.remove(c.id);else{await golfOffline.save(c.id,(n,of)=>{if(course===c)$('offline').textContent=`Saving, ${Math.round(n/of*100)}%`});if(quietly!==true)tiers.say(`${c.name} now opens without a signal on this device.`)}}
 catch(e){console.warn('The course was not saved.',e);if(quietly!==true)oops(e?.name==='QuotaExceededError'?'There is not enough room on this device to save this course.':'This course was not saved. Check your connection.',saveOffline)}
 savingCourse='';drawOffline();
}
$('offline').onclick=saveOffline;
if(offlineOn)document.head.append(el('link',{rel:'manifest',href:'manifest.webmanifest'}));
$('my-rounds').hidden=!tiers.on.rounds;$('my-rounds').onclick=()=>{if(courses.length)openRounds()};
$('q').oninput=()=>drawList();
$('q').onkeydown=e=>{if(e.key!=='Enter'||e.isComposing)return;const l=found();if(l.length===1){$('q').blur();go(l[0].id)}};
$('layers').onclick=()=>layersPanel(!document.body.classList.contains('layers'));
$('pick').onclick=()=>sheet(!document.body.classList.contains('sheet'));
addEventListener('pointerdown',e=>{if(phone.matches&&!e.target.closest('#tools'))layersPanel(false);if(hole&&!e.target.closest('#dock,#bag'))sheet(false)});
$('menu').onclick=()=>{phone.matches?drawer(true):fold(false,true);if(!phone.matches)$('q').focus()};
$('fold').onclick=()=>{phone.matches?drawer(false):fold(true,true);$('menu').focus()};
$('shade').onclick=()=>{drawer(false);$('menu').focus()};
addEventListener('keydown',e=>{if(e.key==='Escape'){if(greenView&&!placing&&!document.body.matches('.layers,.sheet,.open'))closeGreen(true);if(document.body.classList.contains('open')){drawer(false);$('menu').focus()}layersPanel(false);if(hole)sheet(false)}});
function drawBag(){
 drawHand();
 $('bag-list').replaceChildren(...bag.map((c,i)=>{
  const sel=el('select',{id:`club-${i}`,onchange:()=>{c.club=sel.value;row.classList.toggle('unused',!c.club);useBag()}},el('option',{value:'',textContent:'Not used'}),
   ...Object.entries(CLUBS).map(([g,n])=>el('optgroup',{label:g},...n.map(x=>el('option',{value:x,textContent:x})))));
  sel.value=c.club;sel.setAttribute('aria-label',`Club ${i+1}`);
  const num=el('input',{id:`yds-${i}`,type:'number',inputMode:'numeric',min:10,max:400,value:c.yds,oninput:()=>{const d=Math.round(+num.value),ok=okYds(d);num.setAttribute('aria-invalid',!ok);if(ok){c.yds=d;useBag()}},onchange:()=>{const ok=okYds(Math.round(+num.value));num.value=c.yds;num.setAttribute('aria-invalid',false);say.textContent=ok?'':`Enter 10 to 400 yards. Still using ${c.yds}.`}}),say=el('span',{className:'limit'});say.setAttribute('role','status');
  num.setAttribute('aria-label',`Distance for club ${i+1}, in yards`);
  const row=el('li',{className:c.club?'':'unused'},sel,num,el('span',{textContent:'yds'}),say);return row}));
}
const openBag=$('clubs').onclick=$('clubs-2').onclick=$('hint-clubs').onclick=()=>{if(!$('hint').hidden)hinted();drawBag();$('bag').showModal()};
// How to plan a shot, shown on the first hole someone opens until they close it. People with saved plans know already.
function drawHint(){
 let seen=true;try{seen=!!localStorage.getItem('hinted')}catch{}
 $('hint').hidden=!hole||seen||saved.size>0;if($('hint').hidden)return;
 let own=true;try{own=!!localStorage.getItem('bag')}catch{}
 $('hint-bag').hidden=own||!tiers.clubs;$('hint-yds').textContent=driver;
}
function hinted(){
 try{localStorage.setItem('hinted','1')}catch{}$('hint').hidden=true;
 if(hole&&holeView&&Math.abs(map.getZoom()-holeView.zoom)<.01&&!map.isMoving())fitHole(hole); // the hole gets the room, unless the map was moved
}
$('hint-done').onclick=()=>{hinted();$('pick').focus({preventScroll:true})};
$('bag-done').onclick=()=>$('bag').close();$('bag-see').onclick=()=>{$('bag').close();tiers.seePro('clubs')};
function drawHand(){$('hand-right').setAttribute('aria-pressed',!leftHanded);$('hand-left').setAttribute('aria-pressed',leftHanded)}
for(const h of['left','right'])$('hand-'+h).onclick=()=>{leftHanded=h==='left';try{localStorage.setItem('hand',h)}catch{}drawHand();if(plan)measure()};
$('bag-sort').onclick=()=>{bag.sort((x,y)=>!x.club-!y.club||y.yds-x.yds);useBag();drawBag()};
// Starting over can be undone from the same button while the window is open, and from a note after it closes. A new driver distance also re-places the points of unsaved
// plans, so those come back too, unless they were changed since.
let oldBag=null;
function undoBag(){
 const{was,shots}=oldBag;keepOld(null);bag=was;useBag();
 for(const[k,p,edit]of shots)if(plans.get(k)?.edit===edit)plans.set(k,p);
 if(hole)drawPlan();if($('bag').open)drawBag();
}
const keepOld=o=>{oldBag=o;$('bag-reset').textContent=o?'Undo start over':'Start over'};
$('bag-reset').onclick=()=>{if(oldBag){undoBag();return}keepOld({was:bag,shots:[...plans].map(([k,p])=>[k,structuredClone(p),p.edit])});bag=startBag();useBag();drawBag()};
$('bag').onclose=()=>{if(!oldBag)return;const o=oldBag;keepOld(null);tiers.say('Your clubs are back to the starting distances.',{ms:30000,button:'Undo',run:()=>{oldBag=o;undoBag()}})};
$('bag').onclick=e=>{if(e.target===$('bag'))$('bag').close()};
// A new driver distance re-places the driver point but keeps a start or green point that was moved.
function redrive(){const k=planKey(),p=plans.get(k);if(p&&!savedAt(hole)){replace(hole,p);touch(k)}drawPlan()}
$('reset').onclick=resetPlan;
$('save').onclick=()=>plan.moved||!savedAt(hole)?void savePlan():sheet(!document.body.classList.contains('sheet'));
$('unplan').onclick=dropPlan;$('memo').onclick=()=>logging?golfApp.log.note(true):sheet(true);
$('plan-note').oninput=()=>{
 plan.note=$('plan-note').value;if(!plan.ball){keepPlan();drawSave();return}
 const key=planKey(),d=plans.get(key)||(savedAt(hole)?null:freshPlan(hole));if(d){d.note=plan.note;d.moved=true;plans.set(key,d)}drawSave()}; // from the ball, the note still belongs to the hole's own plan
$('plan-note').onchange=()=>{if(plan?.ball&&savedAt(hole))keepSaved(m=>{const k=planKey();if(m.has(k))m.set(k,{...m.get(k),note:plan.note.trim(),at:Date.now()})})};
$('whole').onclick=()=>pick(null);$('all-holes').onclick=()=>{whole=!whole;strip();$('holes').scrollLeft=0};
const step=d=>{const h=course.sets[sub].holes,i=hole?h.indexOf(hole)+d:d>0?0:h.length-1;pick(h[(i+h.length)%h.length],false,!!hole)};
$('prev').onclick=()=>step(-1);$('next').onclick=()=>step(1);
$('topo').onclick=()=>setTopo(tilt.active()?{tilted:!topo.tilted}:{on:!topo.on}); // off at first in the tilted view, where they crowd the slopes;
$('density').onchange=()=>setTopo({density:$('density').value});
$('strength').oninput=()=>setTopo({strength:+$('strength').value});
$('colors').replaceChildren(...Object.entries(COLORS).map(([c,n])=>{const b=el('button',{className:'dot',title:n,onclick:()=>setTopo({color:c})});b.dataset.c=c;b.style.setProperty('--c',c);b.setAttribute('aria-label',n);return b}));
$('lines').onclick=()=>{outlined[surface()]=!outlined[surface()];drawOutlines()};
$('cards').onclick=()=>{keepCards=!keepCards;try{localStorage.setItem('cards',keepCards?'open':'closed')}catch{}for(const m of tags){m.open=keepCards;fillCard(m)}drawRings();placeTags()};
$('pattern').onclick=()=>{keepShots=!keepShots;try{localStorage.setItem('pattern',keepShots?'1':'0')}catch{}patterns=null;patternJob=0;drawPattern()};
$('rings').onclick=()=>{keepRings=!keepRings;try{localStorage.setItem('rings',keepRings)}catch{}aimed=null;drawRings();placeTags()};
$('tee').onchange=e=>pickTee(e.target.value);
addEventListener('keydown',e=>{if(e.key==='Escape'){stopPlacing();closeTree()}});
map.on('click',e=>{if(planless()){logging.click(e.lngLat.toArray());return}if(placing&&plan){plan.tee=e.lngLat.toArray();keepPlan();stopPlacing();placePoints();movers.get('tee').setLngLat(plan.tee);measure();return}
 const tree=!placing&&treeUnder(e.point),was=treeTip?.key;closeTree();if(tree){if(tree.key!==was)openTree(tree);return}
 pressGreen(e.lngLat.toArray())});
$('green-back').onclick=()=>closeGreen(true);for(const k of LOOKS)$('green-'+k).onclick=()=>setGreenLook(k);
$('green-steep').innerHTML=STEEP.map(([to,c],i)=>`<i style="background:${c}"></i><span>${to<1/0?`${i?STEEP[i-1][0]:0}–${to}`:STEEP[i-1][0]+'+'}</span>`).map(t=>`<span>${t}</span>`).join('')+'<b>%</b>';$('green-tints').style.background=$('tints').style.background;
$('green-on').onclick=()=>setSlopes(true);$('slopes').onclick=()=>setSlopes(!slopes.on);
$('profile-fold').onclick=()=>{folded=profileOpen()?'folded':'open';try{localStorage.setItem('profile',folded)}catch{}drawProfile();if(!hole||!holeView)return;if(!greenView&&Math.abs(map.getZoom()-holeView.zoom)<.03)fitHole(hole);else placeTags()}; // a view the player has not zoomed makes room for it
$('plays').onclick=()=>{playsLike=!playsLike;try{localStorage.setItem('playsLike',playsLike)}catch{}hideArcs();if(plan)measure()};
$('elev').onclick=()=>setElev({on:!elev.on});
$('elev-opacity').oninput=()=>setElev({opacity:+$('elev-opacity').value});
$('relief').oninput=()=>{relief=+$('relief').value;try{localStorage.setItem('relief',relief)}catch{}clearTimeout(reliefTimer);reliefTimer=setTimeout(drawArt,140)};
$('photo').onclick=()=>{if(art)setArt(false)};$('art').onclick=()=>{if(!art)setArt(true)};
const setArt=on=>{art=on;try{localStorage.setItem('rendering',art?'1':'0')}catch{}status('');drawBar();drawArt()};
let wide;const sizer=new ResizeObserver(()=>{const w=map.getContainer().clientWidth+'x'+map.getContainer().clientHeight;if(wide&&w!==wide&&courses.length)course?refit():fit(corners(county));wide=w});
sizer.observe($('map'));
const refit=()=>{map.resize();drawProfile();if(greenView){fitGreen();return}hole?fitHole(hole):pick(null,true)};

map.on('error',e=>{if(e.sourceId==='photo'||/img\//.test(e.error?.message||'')){if($('load').textContent==='Loading satellite photo')status('');oops('The satellite photo did not load.',()=>course?reopen():location.reload())}});
map.on('data',e=>{if(e.sourceId==='photo'&&map.getSource('photo')&&map.isSourceLoaded('photo')&&$('load').textContent==='Loading satellite photo')status('')});
map.on('load',async()=>{
 try{
  const first=place()?.[1];if(first&&first!=='all'&&/^[a-z0-9-]+$/.test(first))courseFile(first).catch(()=>{}); // the course in the address loads alongside the list
  const r=await fetch('states/wa.json');if(!r.ok)throw 0;const d=await r.json();
  courses=d;const bs=d.map(c=>c.bbox);county=[0,1,2,3].map(i=>Math[i<2?'min':'max'](...bs.map(b=>b[i])));
 }catch{status('');oops('The course list did not load. Check your connection.',()=>location.reload());return}
 map.addSource('county',{type:'image',url:new URL('img/region.jpg',location.href).href,coordinates:corners([-123.05,46.72,-121.35,48.35])});
 map.addLayer({id:'county',type:'raster',source:'county'});
 map.addSource('geo',{type:'geojson',data:empty,tolerance:.1});map.addSource('path',{type:'geojson',data:empty});map.addSource('shots',{type:'geojson',data:empty});map.addSource('arcs',{type:'geojson',data:empty});map.addSource('ends',{type:'geojson',data:empty});map.addSource('slopes',{type:'geojson',data:empty,tolerance:0});map.addSource('leash',{type:'geojson',data:empty,tolerance:0});map.addSource('trees',{type:'geojson',data:empty,tolerance:0});map.addSource('rings',{type:'geojson',data:empty,tolerance:.05});
 map.addSource('topo',{type:'geojson',data:empty,tolerance:.2});
 const only=s=>{const k=RANKS.indexOf(s),own=['==',['%',['get','ft'],s],0];return k?['all',own,['!=',['%',['get','ft'],RANKS[k-1]],0]]:own}; // lines whose widest spacing is s
 map.addLayer({id:'under-elev',type:'background',layout:{visibility:'none'}}); // keeps the photo and rendering below the elevation colors
 for(const s of[...RANKS].reverse())map.addLayer({id:`edge-topo-${s}`,type:'line',source:'topo',filter:only(s),layout:{'line-join':'round'},paint:{'line-width':3.4}});
 for(const s of[...RANKS].reverse())map.addLayer({id:`topo-${s}`,type:'line',source:'topo',filter:only(s),layout:{'line-join':'round'}});
 const wide=w=>['interpolate',['linear'],['zoom'],13,w*.6,16,w,19,w*1.5];
 for(const[k,[color,,fill]]of Object.entries(SHAPES))map.addLayer({id:k+'-fill',type:'fill',source:'geo',filter:['==',['get','k'],k],paint:{'fill-color':color,'fill-opacity':fill,'fill-antialias':false}},FIRST_LINE);
 for(const[k,[color,w]]of Object.entries(SHAPES)){const f={type:'line',source:'geo',filter:['==',['get','k'],k],layout:{'line-join':'round'}};
  map.addLayer({...f,id:k+'-edge',paint:{'line-color':'#06231a','line-width':wide(w+2),'line-opacity':.5,'line-blur':.6}});map.addLayer({...f,id:k,paint:{'line-color':color,'line-width':wide(w)}})}
 const faint=o=>['case',['get','any'],o*.35,o],kind=n=>['==',['get','plan'],n];
 map.addLayer({id:'path',type:'line',source:'path',filter:kind(0),layout:{'line-cap':'round'},paint:{'line-color':'#fff','line-width':1.5,'line-dasharray':[2,2],'line-opacity':['case',['get','any'],.25,.7]}});
 // Saved plans of the other holes: a solid line through their points.
 map.addLayer({id:'plans-edge',type:'line',source:'path',filter:kind(1),paint:{'line-color':'#06231a','line-width':5,'line-opacity':faint(.5)}});map.addLayer({id:'plans',type:'line',source:'path',filter:kind(1),paint:{'line-color':'#fff','line-width':2.5,'line-opacity':faint(1)}});
 map.addLayer({id:'plans-dot',type:'circle',source:'path',filter:kind(2),paint:{'circle-radius':5,'circle-color':'#06231a','circle-stroke-color':'#fff','circle-stroke-width':1.5,'circle-opacity':faint(.25),'circle-stroke-opacity':faint(1)}});
 for(const s of[1,2,10,50])map.addLayer({id:`label-topo-${s}`,type:'symbol',source:'topo',filter:only(s),layout:{'symbol-placement':'line','symbol-spacing':260,'icon-rotation-alignment':'map','icon-keep-upright':true,'icon-padding':6}});drawTopo();
 for(const id of['slopes-edge','slopes'])map.addLayer({id,type:'line',source:'slopes',filter:['==',['geometry-type'],'LineString'],layout:{'line-cap':'round','line-join':'round'}});
 map.addLayer({id:'slopes-label',type:'symbol',source:'slopes',filter:['==',['geometry-type'],'Point'],layout:{'icon-allow-overlap':true}});
 const tree=(...k)=>['match',['get','k'],k,true,false]; // trees in the way of a shot: a red glow. Those the ball clears: a white dashed circle, faint once dimmed
 map.addLayer({id:'trees-glow',type:'line',source:'trees',filter:tree('hit'),paint:{'line-color':'#d42f43','line-width':16,'line-blur':12,'line-opacity':.85}});
 map.addLayer({id:'trees-fill',type:'fill',source:'trees',filter:tree('hit'),paint:{'fill-color':'#d42f43','fill-opacity':.42}});
 map.addLayer({id:'trees-edge',type:'line',source:'trees',filter:tree('hit'),paint:{'line-color':'#d42f43','line-width':2.25}});
 map.addLayer({id:'trees-ring-edge',type:'line',source:'trees',filter:tree('clear'),paint:{'line-color':'#06231a','line-width':5,'line-opacity':.4,'line-blur':1.5}});
 map.addLayer({id:'trees-ring',type:'line',source:'trees',filter:tree('clear','dim'),paint:{'line-color':'#fff','line-width':['match',['get','k'],'dim',1.5,2.25],'line-opacity':['match',['get','k'],'dim',.4,1],'line-dasharray':[2.6,1.7]}});
 map.addSource('pattern',{type:'geojson',data:empty,tolerance:0});map.addLayer({id:'pattern-fill',type:'fill',source:'pattern',filter:['==',['geometry-type'],'Polygon'],paint:{'fill-color':'#3c5697','fill-opacity':.28}});
 map.addLayer({id:'pattern-edge',type:'line',source:'pattern',filter:['==',['geometry-type'],'Polygon'],paint:{'line-color':'#fff','line-width':1.5,'line-opacity':.9}});
 map.addLayer({id:'pattern-dots',type:'circle',source:'pattern',filter:['==',['geometry-type'],'Point'],paint:{'circle-radius':['interpolate',['linear'],['zoom'],15,2,18,4],'circle-color':'#6f8ad2','circle-stroke-color':'#fff','circle-stroke-width':1}});
 map.addLayer({id:'rings-fill',type:'fill',source:'rings',paint:{'fill-color':'#fff','fill-opacity':.05}});
 map.addLayer({id:'rings-edge',type:'line',source:'rings',paint:{'line-color':'#06231a','line-width':2.75,'line-opacity':['interpolate',['linear'],['get','far'],0,.45,1,.18]}});
 map.addLayer({id:'rings',type:'line',source:'rings',paint:{'line-color':'#fff','line-width':1.25,'line-opacity':['interpolate',['linear'],['get','far'],0,1,1,.4]}});
 map.addLayer({id:'arcs-edge',type:'line',source:'arcs',layout:{'line-cap':'round'},paint:{'line-color':'#06231a','line-width':['case',['==',['get','k'],'stock'],7,4.5],'line-opacity':.5}});
 map.addLayer({id:'arcs-range',type:'line',source:'arcs',filter:['==',['get','k'],'range'],paint:{'line-color':'#bfcdf2','line-width':2.5,'line-dasharray':[2.5,1.5]}});
 map.addLayer({id:'arcs-stock',type:'line',source:'arcs',filter:['==',['get','k'],'stock'],layout:{'line-cap':'round'},paint:{'line-color':'#f0b83c','line-width':4}});
 const shot=k=>['==',['get','k'],k];
 map.addLayer({id:'shots-target',type:'line',source:'shots',filter:shot('target'),paint:{'line-color':'#fff','line-width':1.75,'line-opacity':.9,'line-dasharray':[1.5,2.5]}});
 map.addLayer({id:'shots-aim-edge',type:'line',source:'shots',filter:shot('aim'),paint:{'line-color':'#06231a','line-width':7,'line-opacity':.85}});map.addLayer({id:'shots-aim',type:'line',source:'shots',filter:shot('aim'),paint:{'line-color':AIM,'line-width':3.5}});
 map.addLayer({id:'shots-reach-edge',type:'line',source:'shots',filter:shot('reach'),paint:{'line-color':'#06231a','line-width':5,'line-opacity':.7}});map.addLayer({id:'shots-reach',type:'line',source:'shots',filter:shot('reach'),paint:{'line-color':AIM,'line-width':2.25,'line-dasharray':[3,2.5]}});
 map.addLayer({id:'shots-over',type:'line',source:'shots',filter:shot('over'),layout:{'line-join':'round'},paint:{'line-color':AIM,'line-width':1.1,'line-dasharray':[7,4]}});
 map.addLayer({id:'shots-part-edge',type:'line',source:'shots',filter:shot('part'),layout:{'line-join':'round'},paint:{'line-color':'#06231a','line-width':3,'line-opacity':.65}});map.addLayer({id:'shots-part',type:'line',source:'shots',filter:shot('part'),layout:{'line-join':'round'},paint:{'line-color':AIM,'line-width':1.1}});
 map.addLayer({id:'leash-edge',type:'line',source:'leash',paint:{'line-color':'#06231a','line-width':3.5,'line-opacity':.45}});map.addLayer({id:'leash',type:'line',source:'leash',paint:{'line-color':'#fff','line-width':1.25,'line-opacity':.9}});
 map.addLayer({id:'ends-edge',type:'line',source:'ends',filter:['==',['get','over'],0],layout:{'line-join':'round'},paint:{'line-color':'#06231a','line-width':5.5,'line-opacity':.8}});map.addLayer({id:'ends-over',type:'line',source:'ends',filter:['==',['get','over'],1],paint:{'line-color':AIM,'line-width':1.1,'line-dasharray':[7,4]}});map.addLayer({id:'ends',type:'line',source:'ends',filter:['==',['get','over'],0],layout:{'line-join':'round'},paint:{'line-color':AIM,'line-width':2}});
 map.addLayer({id:'shots-edge',type:'line',source:'shots',filter:shot('flight'),layout:{'line-join':'round'},paint:{'line-color':'#06231a','line-width':6,'line-opacity':.55}});map.addLayer({id:'shots',type:'line',source:'shots',filter:shot('flight'),layout:{'line-join':'round'},paint:{'line-color':'#fff','line-width':3}});
 setTimeout(()=>{document.querySelector('.maplibregl-ctrl-attrib').classList.remove('maplibregl-compact-show');placeTags()},innerWidth<=760?0:6000); // credits fold into the i button
 status('');drawLocks();readDrafts();route();addEventListener('hashchange',route);started();backToRound();
});
}
