// Keeps the rounds in this browser and the ones in the player's account the same. Only where the site has a server and someone is signed in. rounds.js loads with it and works without it.
// The browser's own copy is always written first. Next to each round sent before there is a mark: {id, user, rev, sent, gone}. rev: the account's number for the change both sides had last. sent: the round's `at` then,
// so a round with another `at` still has to go. gone: 'wait' while a deletion has to reach the account, then 'done'.
{
// ---- One round as short text, about a quarter of its size as plain JSON ----
const b36=n=>Math.round(n).toString(36),int=s=>parseInt(s,36),e6=x=>Math.round(x*1e6);
// Places are steps from the one before, in millionths of a degree. Clubs, lies and the like are numbers into one list of words.
function pack(r){
 const{holes,...top}=r;let at=[0,0];const place=p=>{if(!p)return 0;const q=p.map(e6),s=b36(q[0]-at[0])+','+b36(q[1]-at[1]);at=q;return s};
 const words=[],word=w=>{if(w==null)return-1;const i=words.indexOf(w);return i<0?words.push(w)-1:i};
 const rows=holes.map(h=>[h.k,h.n,h.par,h.yds,h.hcp,h.score,h.putts,h.pen,(h.auto?1:0)+(h.ownPar?2:0),b36(h.at||0),h.shots.map(s=>[place(s.at),word(s.club),word(s.lie),(s.own?1:0)+(s.guess?2:0)+(s.guessClub?4:0),word(s.src),s.t?b36(s.t):'',s.acc??'',...(s.aim?s.aim.map((x,i)=>b36(e6(x)-e6(s.at[i]))):[])].join()).join(';'),place(h.end)]);
 return JSON.stringify([1,top,words,rows]);
}
function unpack(text){
 const[v,top,words,holes]=JSON.parse(text);if(v!==1)throw Error('This round was saved by a newer version of the app.');
 let at=[0,0];const place=s=>{if(!s)return null;at=s.split(',').map((x,i)=>at[i]+int(x));return at.map(x=>x/1e6)};
 return{...top,holes:holes.map(([k,n,par,yds,hcp,score,putts,pen,bits,time,shots,end])=>({k,n,par,yds,hcp,score,putts,pen,auto:!!(bits&1),ownPar:!!(bits&2),at:int(time),shots:shots?shots.split(';').map(s=>{const[x,y,club,lie,bits,src,t,acc,ax,ay]=s.split(','),from=place(x+','+y);return{at:from,club:words[club]??null,lie:words[lie]??null,own:!!(bits&1),src:words[src]??null,...(bits&2?{guess:true}:{}),...(bits&4?{guessClub:true}:{}),...(t?{t:int(t)}:{}),...(acc?{acc:+acc}:{}),...(ay!==undefined?{aim:[(e6(from[0])+int(ax))/1e6,(e6(from[1])+int(ay))/1e6]}:{})}}):[],end:place(end)}))};
}
// Two copies of a round that were both changed: hole by hole the newer one, and for the rest the copy changed last.
function merge(a,b){
 const[first,other]=a.at>=b.at?[a,b]:[b,a],same=a.holes.length===b.holes.length&&a.holes.every((h,i)=>h.k===b.holes[i].k&&h.n===b.holes[i].n);
 return{...first,holes:same?first.holes.map((h,i)=>(other.holes[i].at||0)>(h.at||0)?other.holes[i]:h):first.holes};
}
const plain=r=>pack({...r,at:0});

// store: {all, put, remove, marks, mark, unmark}, on the browser's database. live(id): the round's newest state when it is being changed right now, or nothing. changed(ids): rounds that arrived.
function make({store,live,changed}){
 let marks=null,busy=null,again=false,timer=0,since=null,state='';
 const me=()=>cloud&&!tiers.trying?tiers.user:null,ready=async()=>marks??=new Map((await store.marks()).map(m=>[m.id,m])),put=async m=>{marks.set(m.id,m);await store.mark(m)};
 const seen=()=>{try{const s=JSON.parse(localStorage.getItem('roundsAt'));return s?.user===me()?s.rev:0}catch{return 0}},see=rev=>{try{localStorage.setItem('roundsAt',JSON.stringify({user:me(),rev}))}catch{}};
 const mine=r=>{const m=marks.get(r.id);return!me()||!m||m.user===me()},unsent=r=>marks.get(r.id)?.sent!==r.at;
 // For the question after signing out: how many rounds are here, and how many the account lacks.
 const count=async()=>{if(!me())return;const l=(await store.all()).filter(mine),n=l.filter(unsent).length+[...marks.values()].filter(m=>m.gone==='wait'&&m.user===me()).length;try{localStorage.setItem('roundsHere',JSON.stringify({n:l.length,unsent:n}))}catch{}};
 async function arrive(row,user){ // one change from the account
  const m=marks.get(row.id);if(m&&m.user===user&&m.rev>=row.rev)return false; // this browser's own
  if(m?.gone==='wait'&&!row.gone){await put({...m,rev:row.rev});return false}
  const here=live(row.id)||(await store.all()).find(r=>r.id===row.id);
  if(row.gone){if(here)await store.remove(row.id);await put({id:row.id,user,rev:row.rev,sent:null,gone:'done'});return!!here}
  const there=unpack(row.data);
  if(here&&(!m||m.sent!==here.at)){
   const both=merge(here,there),clean=plain(both)===plain(there),got=plain(both)!==plain(here);both.at=clean?there.at:Math.max(Date.now(),here.at+1);
   await store.put(both);await put({id:row.id,user,rev:row.rev,sent:clean?both.at:null});return got}
  await store.put(there);await put({id:row.id,user,rev:row.rev,sent:there.at});return true;
 }
 async function run(user){
  const news=[];await ready();
  for(const m of[...marks.values()])if(m.user!==user){ // someone else used this browser: what is safe in their account leaves with them, and the rest is kept out of sight
   const r=(await store.all()).find(r=>r.id===m.id);if(!r||m.sent===r.at){if(r)await store.remove(m.id);marks.delete(m.id);await store.unmark(m.id);news.push(m.id)}}
  since=seen();
  for(let more=true;more;){const got=await cloud.rounds.read(since);if(me()!==user)return;more=got.more;for(const row of got.rounds){try{if(await arrive(row,user))news.push(row.id)}catch(e){console.warn('A round could not be read.',e)}since=row.rev}see(since)}
  if(news.length)changed(news);
  for(const m of[...marks.values()])if(m.gone==='wait'&&m.user===user){const{rev}=await cloud.rounds.drop(m.id);if(marks.get(m.id)?.gone==='wait')await put({...m,rev,gone:'done'})}
  let over=0;
  for(const r of(await store.all()).filter(mine).sort((a,b)=>a.at-b.at))for(let tries=0;tries<4;tries++){
   const now=live(r.id)||(await store.all()).find(x=>x.id===r.id);if(!now||!unsent(now)||me()!==user)break;
   const m=marks.get(r.id),at=now.at,got=await cloud.rounds.save(r.id,{base:m?.rev||0,played:now.played,course:now.course,done:now.done,data:pack(now)});
   if(got.rev){await put({id:r.id,user,rev:got.rev,sent:at});break}
   if(got.error==='rounds-full'){over++;break}
   if(got.error!=='changed')throw Error(`A round was refused: ${got.error}`);
   if(await arrive(got.round,user))changed([r.id]);
  }
  state=over?`${over===1?'1 round is':over+' rounds are'} only in this browser. A free account holds ${golfLimits.rounds.free}.`:'';
 }
 async function sync(){
  clearTimeout(timer);const user=me();if(!user)return;if(busy){again=true;return busy}
  busy=run(user).catch(e=>{console.warn('Rounds were not sent to the account.',e);state='Your account can\u2019t be reached. Changes are saved in this browser and will be sent later.';timer=setTimeout(sync,60000)}).then(count).catch(()=>{}).finally(()=>{busy=null;dispatchEvent(new CustomEvent('rounds-synced'));if(again){again=false;soon()}});
  return busy;
 }
 const soon=(ms=4000)=>{if(!me())return;clearTimeout(timer);timer=setTimeout(sync,ms)}; // waits until the typing stops
 addEventListener('online',()=>soon(0));document.addEventListener('visibilitychange',()=>{if(document.hidden&&timer)soon(0)});addEventListener('account-synced',()=>soon(0));
 return{sync,soon,ready,mine,
  async saved(r){await ready();const m=marks.get(r.id);if(m?.gone)await put({...m,gone:undefined,sent:null});if(me()){count();soon(r.done===false?30000:4000)}}, // while a round is played, its changes go a few at a time. Also brings a deleted round back
  async removed(id){await ready();const m=marks.get(id);if(m?.rev)await put({...m,gone:'wait'});else if(m){marks.delete(id);await store.unmark(id)}if(me()){count();soon()}},
  say:()=>!cloud||tiers.trying?'Rounds are saved in this browser.':!me()?'Rounds are saved in this browser. Sign in to have them on your other devices too.':state||'Rounds are saved in this browser and in your account.'};
}
globalThis.golfRoundSync={make,pack,unpack,merge};
}
