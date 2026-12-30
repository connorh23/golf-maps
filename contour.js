// Contour lines worked out in the page from the 1 m height grid (scene/<id>.png), used on holes and whenever the map is zoomed in.
// lines(grid(scene, {lon, lat, bearing, w, h, cell, near}), stepFt) -> GeoJSON lines with {ft}. This file is both a page script and the worker's code.
{
const FT=.3048006096;
function smoothGrid(s){ // light smoothing, kept with the scene
 if(s.zs)return s.zs;
 const{W,H}=s,a=new Float32Array(s.z.length),b=new Float32Array(s.z.length),k=[.06,.24,.4,.24,.06];
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){let t=0;for(let i=-2;i<=2;i++)t+=k[i+2]*s.z[y*W+Math.min(W-1,Math.max(0,x+i))];a[y*W+x]=t}
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){let t=0;for(let i=-2;i<=2;i++)t+=k[i+2]*a[Math.min(H-1,Math.max(0,y+i))*W+x];b[y*W+x]=t}
 return s.zs=b;
}
const cub=(a,b,c,d,t)=>b+.5*t*(c-a+t*(2*a-5*b+4*c-d+t*(3*(b-c)+d-a)));
function sample(s,z,x,y){ // smooth interpolation between grid points
 const W=s.W,u=Math.floor(x),v=Math.floor(y);if(u<1||v<1||u>W-3||v>s.H-3)return NaN;
 const fx=x-u,fy=y-v,r=j=>{const o=(v+j)*W+u;return cub(z[o-1],z[o],z[o+1],z[o+2],fx)};return cub(r(-1),r(0),r(1),r(2),fy);
}
function grid(s,v){
 const z=smoothGrid(s),b=v.bearing*Math.PI/180,cb=Math.cos(b),sb=Math.sin(b),cx=(v.lon-s.w)*s.kx,cy=(s.n-v.lat)*s.ky,M=v.near&&s.near; // near: a coarse mask of the ground close to a hole
 const off=(x,y)=>{const i=x*M.k|0,j=y*M.k|0;return!(i>=0&&j>=0&&i<M.w&&j<M.h&&M.d[j*M.w+i])};
 const W=Math.ceil(v.w/v.cell)+1,H=Math.ceil(v.h/v.cell)+1,g=new Float32Array(W*H);
 const m=(i,j)=>{const X=i*v.cell-v.w/2,Y=j*v.cell-v.h/2;return[cx+X*cb-Y*sb,cy+X*sb+Y*cb]};
 for(let j=0;j<H;j++)for(let i=0;i<W;i++){const p=m(i,j);g[j*W+i]=M&&off(p[0],p[1])?NaN:(sample(s,z,p[0]-.5,p[1]-.5)+s.base)/FT}
 return{g,W,H,ll:(i,j)=>{const p=m(i,j);return[+(s.w+p[0]/s.kx).toFixed(7),+(s.n-p[1]/s.ky).toFixed(7)]}};
}
// Middle steepness of the ground in a grid, in feet of rise per cell.
function steepness({g,W,H}){const a=[];for(let j=1;j<H-1;j+=4)for(let i=1;i<W-1;i+=4){const o=j*W+i,d=Math.hypot(g[o+1]-g[o-1],g[o+W]-g[o-W])/2;if(d===d)a.push(d)}a.sort((x,y)=>x-y);return a[a.length>>1]||0}
function lines(G,step){
 const{g,W,H,ll}=G,seg=new Map(),out=[];
 // a crossing is named by its level and the grid edge it is on, so that lines join up from cell to cell
 const EDGE=2*W*H,add=(L,a,b)=>{let m=seg.get(L);if(!m)seg.set(L,m=new Map());for(const[p,q]of[[a,b],[b,a]]){const e=m.get(p);e?e.push(q):m.set(p,[q])}};
 for(let j=0;j<H-1;j++)for(let i=0;i<W-1;i++){
  const o=j*W+i,a=g[o],b=g[o+1],c=g[o+W+1],d=g[o+W],lo=Math.min(a,b,c,d),hi=Math.max(a,b,c,d);if(!(hi>lo))continue;
  for(let L=Math.ceil((lo-.0013)/step),E=Math.floor((hi-.0013)/step);L<=E;L++){
   const v=L*step+.0013,k=(a>v)|(b>v)<<1|(c>v)<<2|(d>v)<<3;if(!k||k===15)continue;
   const T=2*o,R=2*(o+1)+1,B=2*(o+W),F=2*o+1; // top, right, bottom, left edges
   switch(k){case 1:case 14:add(L,F,T);break;case 2:case 13:add(L,T,R);break;case 3:case 12:add(L,F,R);break;case 4:case 11:add(L,R,B);break;case 6:case 9:add(L,T,B);break;case 7:case 8:add(L,F,B);break;
    default:{const mid=(a+b+c+d)/4>v;if((k===5)===mid){add(L,T,R);add(L,F,B)}else{add(L,F,T);add(L,R,B)}}}
  }}
 for(const[L,m]of seg){
  const v=L*step+.0013,at=e=>{const o=e>>1,i=o%W,j=(o-i)/W;if(e&1){const t=(v-g[o])/(g[o+W]-g[o]);return ll(i,j+t)}const t=(v-g[o])/(g[o+1]-g[o]);return ll(i+t,j)};
  const ft=Math.round(L*step*100)/100;
  const walk=e=>{const p=[e];let c=e;for(;;){const n=m.get(c);if(!n||!n.length)break;const q=n.pop(),r=m.get(q),i=r.indexOf(c);r.splice(i,1);p.push(q);c=q}return p};
  const emit=p=>{if(p.length>5)out.push({type:'Feature',properties:{ft},geometry:{type:'LineString',coordinates:p.map(at)}})};
  for(const[e,n]of m)if(n.length===1)emit(walk(e)); // open lines from their ends, then closed loops
  for(const[e,n]of m)if(n.length)emit(walk(e));
 }
 return{type:'FeatureCollection',features:out};
}
const done=(s,q)=>{const G=grid(s,q.view);return q.step?lines(G,q.step):steepness(G)};
if(typeof document==='undefined'){ // in the worker: keep each course's heights, answer one question at a time
 const scenes=new Map();
 onmessage=({data:q})=>{try{if(q.scene)scenes.set(q.id,q.scene);postMessage({n:q.n,r:done(scenes.get(q.id),q)})}catch(e){postMessage({n:q.n,e:String(e)})}};
}else{
 // contourWork(id, scene, {view, step}) -> lines, or the ground's middle steepness when no step is given. It runs off the page's own thread, so that dragging and zooming stay smooth.
 let worker,n=0;const wait=new Map(),sent=new Set(),src=document.currentScript.src;
 const start=async()=>{const t=await(await fetch(src)).text(),w=new Worker(URL.createObjectURL(new Blob([t],{type:'text/javascript'})));
  w.onmessage=({data:m})=>{const p=wait.get(m.n);wait.delete(m.n);m.e?p[1](Error(m.e)):p[0](m.r)};
  w.onerror=e=>{e.preventDefault();worker=Promise.resolve(null);for(const p of wait.values())p[1](Error('contour worker stopped'));wait.clear()};return w};
 window.contourWork=async(id,s,q)=>{
  const w=await(worker||=start().catch(()=>null));if(!w)return done(s,q);
  const m={...q,id,n:++n};if(!sent.has(id)){sent.add(id);const{z,W,H,w:x,n:y,kx,ky,base,near}=s;m.scene={z,W,H,w:x,n:y,kx,ky,base,near}}
  return new Promise((ok,no)=>{wait.set(m.n,[ok,no]);w.postMessage(m)});
 };
}
}
