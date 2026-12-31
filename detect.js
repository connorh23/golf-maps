// Finds where a player stopped, from the places a phone reports during a round. No map, clock or storage in here, so a recorded round can be run through it again.
// state: plain data, kept with the round. fix: {at: [lng,lat], acc: how exact it is in meters, t: seconds}. place(p): a word for where p is, such as 'green', or null. Two stops close together count as one, unless their words differ.
// step() returns what became clear with this fix: {kind:'stop', …} once someone has stood still long enough, then {kind:'left', …} when they have walked away. A shot is suggested at 'left', because only then the last place in a small area is known.
globalThis.golfDetect=(()=>{
 const WORST=20,STOP=20,AREA=8.3,LEFT=30,ANCHOR=5; // meters, seconds, then yards: 25 ft, and 30 yards. Walking in and out of the area takes some 8 of the 20 seconds, so this is standing still for about 12. ANCHOR: the first fixes set the middle, so that a slow walk does not pull it along
 const yards=(a,b)=>{const k=Math.PI/180,x=(b[0]-a[0])*Math.cos((a[1]+b[1])/2*k),y=b[1]-a[1];return Math.hypot(x,y)*k*6371008.8*1.09361};
 const mean=(c,p,n)=>c.map((x,i)=>x+(p[i]-x)/n);
 const start=()=>({here:null,open:null,out:0,t:0}),begin=f=>({mid:f.at,at:f.at,n:1,t:f.t,to:f.t,acc:f.acc,said:false});
 function step(s,f,place=()=>null){
  const found=[];if(!(f.acc<=WORST)||f.t<=s.t)return found;
  // After a gap, such as a phone that slept, nothing is known about the time in between.
  if(f.t-s.t>120)s.here=null;s.t=f.t;
  const left=()=>{found.push({kind:'left',...s.open});s.open=null};
  if(s.open&&yards(s.open.at,f.at)>LEFT&&(!s.here||yards(s.here.at,f.at)>AREA||s.here.said))left();
  if(!s.here){s.here=begin(f);s.out=0;return found}
  const c=s.here;
  if(yards(c.mid,f.at)<=AREA){
   s.out=0;c.n++;c.to=f.t;c.at=mean(c.at,f.at,Math.min(c.n,60));if(c.n<=ANCHOR)c.mid=c.at;c.acc=Math.min(c.acc,f.acc);
   if(!c.said&&c.to-c.t>=STOP){
    c.said=true;const now={at:c.at,t:c.t,to:c.to,acc:c.acc,place:place(c.at)};
    if(s.open&&(yards(s.open.at,now.at)>LEFT||s.open.place!==now.place))left();
    s.open=now;found.push({kind:'stop',...now});
   }else if(c.said&&s.open){s.open.at=c.at;s.open.to=c.to}
  }else if(++s.out>1||yards(c.mid,f.at)>AREA*3){s.here=begin(f);s.out=0} // one fix that jumps is not a step away
  return found;
 }
 // The club that goes nearest to this far. bag: [{club,yds}]. Nothing for a shot much shorter or longer than any of them.
 function club(yds,lie,bag){
  const l=bag.filter(c=>c.yds>0&&(c.club!=='Driver'||lie==='tee'));if(!l.length)return null;
  const by=l.map(c=>c.yds);if(yds<Math.min(...by)*.6||yds>Math.max(...by)*1.15)return null;
  return l.reduce((a,b)=>Math.abs(b.yds-yds)<Math.abs(a.yds-yds)?b:a).club;
 }
 return{start,step,club,yards};
})();
