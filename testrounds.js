// Made-up rounds for trying My rounds, the averages and the club pages. Only where the `tests` switch is on. Each one is marked `test`, says so in the list, and all of them can be removed at once.
// A pretend golfer plays real holes with the player's own clubs: every shot has a target, a club and a spread, and the scores are picked so that the handicap estimate comes to 3.0.
{
const app=golfApp,Y=app.yards,GOAL=3;
const PLACES=['west-seattle-golf-course','the-home-course','jackson-park-golf-course','chambers-bay-golf-course','druids-glen','willows-run-golf-club','mount-si-golf-course','the-golf-club-at-redmond-ridge','harbour-pointe-golf-club','classic-golf-club'];
// The eight best average 3.0, and only those count.
const WANT=[6.4,3.4,8.8,2.3,5.2,9.6,4.4,7.1,1.6,5.9,3.9,10.4,6.7,.6,5.4,4.9,8.1,2.9,7.6,5.6];
const random=seed=>()=>{seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
const inside=(p,r)=>{let odd=false;for(let i=0,j=r.length-1;i<r.length;j=i++)if(r[i][1]>p[1]!==r[j][1]>p[1]&&p[0]<(r[j][0]-r[i][0])*(p[1]-r[i][1])/(r[j][1]-r[i][1])+r[i][0])odd=!odd;return odd};
const move=(p,from,to,far,right)=>{const c=Math.cos(p[1]*Math.PI/180),x=(to[0]-from[0])*c,y=to[1]-from[1],L=Math.hypot(x,y)||1e-9,u=1/121610;return[p[0]+(x*far+y*right)/L*u/c,p[1]+(y*far-x*right)/L*u]}; // yards on from p and to its right, seen along from-to
const round6=p=>p.map(x=>Math.round(x*1e6)/1e6);
// How each kind of club behaves, as shares of the distance: its spread long and short, its spread to the sides, and the usual miss to the right in yards.
const kind=c=>c==='Driver'||c==='Mini driver'?{far:.042,side:.056,right:5}:/wood/.test(c)?{far:.048,side:.05,right:3}:/hybrid/.test(c)?{far:.045,side:.045,right:-4}:/iron/.test(c)?{far:.042,side:.04,right:/[789]/.test(c)?-1:2}:{far:.045,side:.035,right:-1};

function places(features){const of=k=>features.filter(f=>f.properties.k===k).flatMap(f=>f.geometry.type==='Polygon'?[f.geometry.coordinates[0]]:f.geometry.coordinates.map(c=>c[0])),all={green:of('green'),bunker:of('bunker'),fairway:of('fairway')};
 return(p,green)=>{for(const k in all)if(all[k].some(r=>inside(p,r)))return k;return Y(p,green)<9?'green':'rough'}} // a green that is not mapped
function play(hole,par,tee,lieOf,bag,rnd){
 const bell=()=>Math.sqrt(-2*Math.log(1-rnd()))*Math.cos(2*Math.PI*rnd()),green=hole.green,pin=move(green,tee,green,bell()*4,bell()*4),shots=[];let at=tee,lie='tee',pen=0,end=null;
 const down=d=>{let left=d,a=at,l=hole.line,best=1,m=1/0;for(let i=1;i<l.length;i++){const q=Math.abs(Y(l[i-1],at)+Y(at,l[i])-Y(l[i-1],l[i]));if(q<m-2){m=q;best=i}}for(let i=best;i<l.length;i++){const s=Y(a,l[i]);if(s>=left)return[a[0]+(l[i][0]-a[0])*left/s,a[1]+(l[i][1]-a[1])*left/s];left-=s;a=l[i]}return green};
 for(let n=0;n<9&&!end;n++){
  const left=Y(at,green),pool=lie==='tee'?bag:bag.filter(c=>!/river/.test(c.club)&&(lie!=='bunker'||c.yds<200)),top=pool[0],short=pool.at(-1);let club,aim,d;
  if(left<short.yds*.75){club=lie==='bunker'?pool.findLast(c=>/Sand|5[4-8]/.test(c.club))||short:short;aim=pin;d=left}
  else if(left<=top.yds+6&&!(lie==='tee'&&par>3)){club=pool.reduce((a,b)=>Math.abs(b.yds-left)<Math.abs(a.yds-left)?b:a);aim=green;d=left}
  else{const room=left-45,fits=pool.filter(c=>c.yds<=Math.max(room,short.yds));club=fits.slice(0,4).find(c=>lieOf(down(c.yds),green)==='fairway')||fits[0]||short;aim=down(club.yds);d=club.yds}
  let to;
  if(club===short&&left<short.yds*.75||lie==='bunker'&&left<60){const off=1.5+left*(lie==='fairway'?.07:lie==='rough'?.1:.14)*Math.abs(bell()),t=rnd()*2*Math.PI;to=move(pin,at,pin,off*Math.cos(t),off*Math.sin(t));if(lieOf(to,green)==='bunker')to=pin}
  else{
   const k=kind(club.club),hard=lie==='rough'?1.35:lie==='bunker'?1.5:1,bad=rnd()<.05,goal=Math.abs(d-club.yds)<12?club.yds*.45+d*.55:d;
   const far=(bad?goal*(.72+.1*rnd()):goal+bell()*goal*k.far*hard-goal*.008)*(lie==='rough'?.975:1),right=k.right*(goal/club.yds)+bell()*goal*k.side*hard*(bad?1.8:1);
   to=move(at,at,aim,far,right)}
  shots.push({at:round6(at),club:club.club,lie,own:false,src:'test',aim:round6(aim)});
  if(lie==='tee'&&par>3&&rnd()<.025){pen=1;to=move(to,to,green,8,0)}
  lie=lieOf(to,green);at=to;if(lie==='green')end=round6(to);
 }
 if(!end)return null;
 const ft=Y(end,pin)*3,one=Math.min(.97,1.12*Math.exp(-ft/11)),three=Math.min(.3,Math.max(0,(ft-22)*.0075)),x=rnd(),putts=x<one?1:x>1-three?3:2;
 return{shots,end,putts,pen,score:shots.length+putts+pen};
}
async function make(tell=()=>{},seed=Date.now(),others=[]){ // others: the rounds that are there already, which the handicap counts too
 const rnd=random(seed),bag=app.log.bag().sort((a,b)=>b.yds-a.yds),who=(()=>{try{return localStorage.getItem('rated')||'men'}catch{return'men'}})(),ready=[];
 tell('Getting the courses');
 for(const c of await Promise.all(app.rounds.list().filter(c=>PLACES.includes(c.id)).map(c=>app.rounds.load(c.id)))){
  const t=c.tees?.[0],l=(t?.tees||[]).map((x,i)=>({...x,i})).filter(x=>x[who]||x.men||x.women),want=who==='women'?5600:6400;if(c.sets[0].holes.length!==18||!l.length)continue;
  const tee=l.reduce((a,b)=>Math.abs(b.yds-want)<Math.abs(a.yds-want)?b:a),rated=tee[who]?who:tee.men?'men':'women',geo=await(await fetch(`geo/${c.id}.json`)).json();
  ready.push({c,tee,rating:{who:rated,cr:tee[rated][0],slope:tee[rated][1]},lieOf:places(geo.features),spots:t.holes});
 }
 if(!ready.length)throw Error('No course to play');
 const rounds=[],wide=[],back=[];let days=1;for(let i=0;i<WANT.length;i++){back.unshift(days);days+=4+Math.floor(rnd()*5)}
 for(const[i,diff]of WANT.entries()){
  tell(`Playing round ${i+1} of ${WANT.length}`);await new Promise(r=>setTimeout(r));
  const p=ready[i%ready.length],ways=p.c.sets[0].holes.map(h=>{const x=p.spots[h.n]?.[p.tee.i],tee=x?[x[1],x[2]]:h.line[0],l=[];for(let n=0;n<30;n++){const w=play(h,h.par,tee,p.lieOf,bag,rnd);if(w&&w.score<h.par+4)l.push(w)}return{h,yds:x?.[0]??h.yds,l}});
  if(ways.some(w=>!w.l.length))continue;
  const now=ways.map(w=>w.l[0]),day=new Date();day.setDate(day.getDate()-back[i]);
  const r={v:1,id:crypto.randomUUID(),course:p.c.id,name:p.c.name,played:[day.getFullYear(),day.getMonth()+1,day.getDate()].map(n=>String(n).padStart(2,'0')).join('-'),tee:{id:p.tee.id,name:p.tee.name},mode:'past',done:true,test:true,at:Date.now()+i,total:null,par:null,rating:p.rating,holes:[]};
  const fill=()=>{r.holes=ways.map((w,k)=>({k:0,n:w.h.n,par:w.h.par,yds:w.yds,hcp:w.h.hcp||null,score:now[k].score,putts:now[k].putts,pen:now[k].pen,shots:now[k].shots,end:now[k].end,auto:true,at:r.at}))},sum=()=>now.reduce((n,w)=>n+w.score,0);
  const go=to=>{for(let tries=0;tries<4000&&sum()!==to;tries++){const k=Math.floor(rnd()*18),s=Math.sign(to-sum()),l=ways[k].l.filter(w=>w.score===now[k].score+s);if(l.length)now[k]=l[Math.floor(rnd()*l.length)]}fill()};
  go(Math.round(p.rating.cr+diff*p.rating.slope/113));rounds.push(r);wide.push({r,go,sum});
 }
 // Rounding can leave the estimate a tenth or two away: one stroke on a round that counts moves it by about a tenth.
 const est=()=>golfHandicap.work([...others,...rounds],r=>{const s=golfRounds.result(r);return r.done!==false&&(s.typed||s.played===r.holes.length)?s.score:null});
 for(let tries=0;tries<40;tries++){const e=est(),off=Math.round((GOAL-e.value)*10);if(!off)break;const used=e.rounds.filter(x=>x.used&&rounds.includes(x.r));if(!used.length)break;const x=wide.find(w=>w.r===used[tries%used.length].r);x.go(x.sum()+Math.sign(off))}
 return rounds;
}
globalThis.golfTests={make};
}
