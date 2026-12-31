// Draws a hill-shaded, satellite-style picture of one hole on a canvas, turned the same way as the map view.
// Ground color comes from the sunlit parts of the aerial photo; grass, sand, water and tree textures are generated, so they stay sharp when zoomed in.
// Shading shows the ground's local shape: the overall slope of a hillside is mostly taken out first, so a hole on the far side of a hill is not left dark.
// Each hole gets its own light direction (see pickLight), always from the upper half of the screen, so rises never look like hollows.
// scene/<id>.png holds ground height (red*256+green, in centimetres) on a 1 m grid. scene/<id>.json holds trees
// [dx, dy, height m, ...], water, ways and buildings; positions are half metres east and south of (w, n), trees each relative to the last.
// The drawing takes up to a second or two, so it runs in a worker, off the page's own thread, and the map keeps moving smoothly. This file is both the page script and the worker's code.
{
const PAGE=typeof document!=='undefined';
const drawHole=(()=>{
const cv=(w,h)=>{w=Math.max(1,Math.round(w));h=Math.max(1,Math.round(h));return PAGE?Object.assign(document.createElement('canvas'),{width:w,height:h}):new OffscreenCanvas(w,h)};
const rnd=i=>{const s=Math.sin(i*127.1+311.7)*43758.5453;return s-Math.floor(s)};
const mix=(a,b,t)=>a+(b-a)*t,clamp=(v,a,b)=>v<a?a:v>b?b:v;
const cache={id:null};

let loading={};
const courseOf=id=>id.replace(/-sample$/,''); // <course>-sample stands for the course with only the heights around its sample holes; the rest of its files are the same
function load(id){
 if(cache.id===id)return Promise.resolve(cache.scene);
 if(loading.id===id)return loading.p;
 const p=read(id),me=loading={id,p};p.catch(()=>{}).then(()=>{if(loading===me)loading={}});return p;
}
async function read(id){
 const get=async p=>{const r=await tiers.file(p);if(!r.ok)throw Error(p);return r};
 const[s,blob]=await Promise.all([get(`scene/${courseOf(id)}.json`).then(r=>r.json()),get(`scene/${id}.png`).then(r=>r.blob())]);
 const bmp=await createImageBitmap(blob,{colorSpaceConversion:'none',premultiplyAlpha:'none'}).catch(()=>createImageBitmap(blob));
 const c=cv(s.W,s.H),g=c.getContext('2d',{willReadFrequently:true});g.drawImage(bmp,0,0);
 const d=g.getImageData(0,0,s.W,s.H).data,z=new Float32Array(s.W*s.H);
 for(let i=0;i<z.length;i++)z[i]=(d[i*4]*256+d[i*4+1])/100;
 s.z=z;const t=s.trees,T=[];let x=0,y=0;
 for(let i=0;i<t.length;i+=3){x+=t[i];y+=t[i+1];T.push([x/2,y/2,t[i+2],i])}
 s.T=T;cache.id=id;return cache.scene=s;
}
function blur(a,w,h,r){ // two box passes each way
 r=Math.max(1,Math.round(r));let b=new Float32Array(a.length);
 const run=(src,dst,n,m,sn,sm)=>{for(let j=0;j<m;j++){let sum=0;const o=j*sm;for(let k=-r;k<=r;k++)sum+=src[o+Math.min(n-1,Math.max(0,k))*sn];
  for(let i=0;i<n;i++){dst[o+i*sn]=sum/(2*r+1);sum+=src[o+Math.min(n-1,i+r+1)*sn]-src[o+Math.max(0,i-r)*sn]}}};
 a=a.slice();for(let k=0;k<2;k++){run(a,b,w,h,1,w);run(b,a,h,w,w,1)}return a;
}
// Tree crowns seen from above, lit from the top left: clumps of foliage from dark underneath to bright on top.
const TINTS=[[38,58,40],[46,68,40],[58,80,42],[74,94,48],[92,106,56],[104,88,56]];
let stamps;
function makeStamps(){
 stamps=TINTS.map((t,ti)=>Array.from({length:6},(_,v)=>{
  const S=192,c=cv(S,S),g=c.getContext('2d'),con=ti<2||(ti===2&&v<3),sd=ti*97+v*13;g.translate(S/2,S/2);
  const col=(l,a)=>`rgba(${t.map((q,i)=>Math.round(clamp(q*(1+l)+(l>0?l*[16,16,4][i]:0),0,255))).join()},${a})`;
  const N=con?460:380,R=S*.46,blobs=[];
  for(let i=0;i<N;i++){const a=rnd(sd+i)*6.2832,lobes=con?.86+.14*Math.cos(a*9+v):.86+.1*Math.cos(a*3+v)+.06*Math.cos(a*7+v*2),u=Math.sqrt(rnd(sd+i*3.7+5)),r=u*R*lobes;blobs.push([Math.cos(a)*r,Math.sin(a)*r,u,a,rnd(sd+i*1.9+2)])}
  blobs.sort((p,q)=>q[2]-p[2]); // outside first, top of the crown last
  for(const[x,y,u,a,k]of blobs){
   const dome=Math.sqrt(1-u*u*.9),lit=(-x-y)/(R*1.42)*.62+dome*.5-.34+(k-.5)*.5,z=con?2.9+4.4*(1-dome):4.4+5.4*k;
   g.fillStyle=col(lit,.9);
   if(con){g.save();g.translate(x,y);g.rotate(a);g.beginPath();g.ellipse(0,0,z*2.1,z*.62,0,0,7);g.fill();g.restore()}
   else{g.beginPath();g.arc(x,y,z,0,7);g.fill()}
  }
  return c}));
}
// Seamless grey noise tiles, for blending over flat color.
let tiles;
function makeTiles(){
 const S=256,wrap=(n,s)=>{const o=new Float32Array(S*S),g=Array.from({length:n*n},(_,i)=>rnd(i+s*999));for(let y=0;y<S;y++)for(let x=0;x<S;x++){const u=x/S*n,v=y/S*n,i=u|0,j=v|0,q=t=>t*t*(3-2*t),a=q(u-i),b=q(v-j),G=(p,r)=>g[(r%n)*n+p%n];o[y*S+x]=mix(mix(G(i,j),G(i+1,j),a),mix(G(i,j+1),G(i+1,j+1),a),b)}return o};
 const make=(parts,gain)=>{const f=parts.map(([n,w],i)=>[wrap(n,i+n),w]),c=cv(S,S),g=c.getContext('2d'),d=g.createImageData(S,S),tot=parts.reduce((t,p)=>t+p[1],0);
  for(let i=0;i<S*S;i++){const v=clamp(128+(f.reduce((t,[a,w])=>t+a[i]*w,0)/tot-.5)*gain,0,255);d.data[i*4]=d.data[i*4+1]=d.data[i*4+2]=v;d.data[i*4+3]=255}g.putImageData(d,0,0);return c};
 tiles={rough:make([[128,3],[64,2.5],[29,1.6],[9,1]],420),turf:make([[256,3],[97,1],[13,.8]],260),patch:make([[5,2],[11,1.4],[23,1]],330),ripple:make([[64,2],[31,1.5],[7,1]],260)};
}
const photos={};
async function photo(id,box){
 if(photos.id!==id){const r=await fetch(`img/${courseOf(id)}.jpg`);if(!r.ok)throw Error('photo');photos.bmp=await createImageBitmap(await r.blob());photos.id=id;photos.box=box}
 return photos.bmp;
}

// The lie of the land around each point, about 70 m across, kept with the scene: what the shading leaves out.
const KEEP=.12; // the share of the overall slope that still shows
function trend(s){
 if(s.trend)return s.trend;
 const q=4,W=Math.ceil(s.W/q),H=Math.ceil(s.H/q),a=new Float32Array(W*H);
 for(let j=0;j<H;j++)for(let i=0;i<W;i++){let t=0,n=0;for(let y=j*q;y<Math.min(s.H,j*q+q);y+=2)for(let x=i*q;x<Math.min(s.W,i*q+q);x+=2){t+=s.z[y*s.W+x];n++}a[j*W+i]=t/n}
 const b=blur(a,W,H,32/q);
 return s.trend=(x,y)=>{x=clamp(x/q-.5,0,W-1.01);y=clamp(y/q-.5,0,H-1.01);const u=x|0,v=y|0,fx=x-u,fy=y-v,o=v*W+u;return(b[o]*(1-fx)+b[o+1]*fx)*(1-fy)+(b[o+W]*(1-fx)+b[o+W+1]*fx)*fy};
}
const FLAT=.79,UP=.61; // the light's sideways and upward parts
// The direction, as an angle on screen, that shows the most shape along the hole with the least ground in shade and the fewest tree shadows on the turf.
// pts: ground beside the line of play, each {gx, gy: exaggerated local slope on screen, x, y: metres on screen, turf}. trees: [x, y, shadow length, radius] on screen.
function pickLight(pts,trees){
 const cells=new Map();for(const t of trees){const k=(t[0]/8|0)+','+(t[1]/8|0);cells.has(k)?cells.get(k).push(t):cells.set(k,[t])}
 const near=pts.filter(p=>p.turf).map(p=>{const o=[];for(let j=-3;j<=3;j++)for(let i=-3;i<=3;i++)for(const t of cells.get(((p.x/8|0)+i)+','+((p.y/8|0)+j))||[])o.push([p.x-t[0],p.y-t[1],t[2],t[3]]);return o});
 let best=-1/0,at=-135;
 for(let d=-190;d<=10;d+=10){
  const c=Math.cos(d*Math.PI/180),n=Math.sin(d*Math.PI/180);let m=0,m2=0,low=0,hid=0;
  for(const p of pts){const v=(-(p.gx*c+p.gy*n)*FLAT+UP)/Math.sqrt(1+p.gx*p.gx+p.gy*p.gy)-UP;m+=v;m2+=v*v;low+=Math.max(0,-v-.12)}
  for(const o of near)if(o.some(([x,y,l,r])=>{const t=-(x*c+y*n),u=x*n-y*c;return t>0&&t<l+r&&u*u<r*r}))hid++;
  const N=pts.length||1,score=Math.sqrt(Math.max(0,m2/N-(m/N)**2))-1.2*low/N-.35*hid/(near.length||1)-.05*Math.abs(d+135)/90;
  if(score>best){best=score;at=d}}
 return at*Math.PI/180;
}

// view: {lon, lat, bearing, w, h (metres), px (pixels per metre), img: photo bounds, relief: 0 to 3, stand: leave the trees out and list them in `upright` as x, y, height, tint}. features: outlines from geo/<id>.json. hole: from courses.json
async function render(id,view,features,hole){
 const[s,pic]=await Promise.all([load(id),photo(id,view.img)]);if(!stamps){makeStamps();makeTiles()}
 const{w,h,px}=view,relief=view.relief??1,b=view.bearing*Math.PI/180,cb=Math.cos(b),sb=Math.sin(b);
 const toM=p=>[(p[0]-s.w)*s.kx,(s.n-p[1])*s.ky],[cx,cy]=toM([view.lon,view.lat]);
 const out=cv(w*px,h*px),g=out.getContext('2d'),OW=out.width,OH=out.height;
 const place=(ctx,k=px)=>ctx.setTransform(k*cb,-k*sb,k*sb,k*cb,k*(w/2-cx*cb-cy*sb),k*(h/2+cx*sb-cy*cb)); // metres east/south to pixels
 const scr=(x,y)=>[(x-cx)*cb+(y-cy)*sb+w/2,-(x-cx)*sb+(y-cy)*cb+h/2]; // metres on the turned frame
 const reset=ctx=>ctx.setTransform(1,0,0,1,0,0);
 const off=(dx,dy)=>[dx*cb-dy*sb,dx*sb+dy*cb]; // a screen offset, in metres east/south
 const PA=toM([view.img[0],view.img[3]]),PB=toM([view.img[2],view.img[1]]),drawPhoto=(ctx,k)=>{place(ctx,k);ctx.drawImage(pic,PA[0],PA[1],PB[0]-PA[0],PB[1]-PA[1]);reset(ctx)};

 // ---- terrain on a grid in the turned frame
 const cell=clamp(Math.max(w,h)/1300,.4,4),gw=Math.ceil(w/cell),gh=Math.ceil(h/cell),Z=new Float32Array(gw*gh),T=new Float32Array(gw*gh);
 const height=(x,y)=>{x=clamp(x-.5,0,s.W-1.01);y=clamp(y-.5,0,s.H-1.01);const u=x|0,v=y|0,fx=x-u,fy=y-v,o=v*s.W+u;return(s.z[o]*(1-fx)+s.z[o+1]*fx)*(1-fy)+(s.z[o+s.W]*(1-fx)+s.z[o+s.W+1]*fx)*fy};
 for(let j=0;j<gh;j++)for(let i=0;i<gw;i++){const X=(i+.5)*cell-w/2,Y=(j+.5)*cell-h/2;Z[j*gw+i]=height(cx+X*cb-Y*sb,cy+X*sb+Y*cb)}
 const fine=blur(Z,gw,gh,1.4/cell),swell=blur(Z,gw,gh,3/cell),broad=blur(Z,gw,gh,7/cell),wide=blur(Z,gw,gh,18/cell),land=trend(s),fit=hole.fit.map(p=>scr(...toM(p)));
 for(let j=0;j<gh;j++)for(let i=0;i<gw;i++){const X=(i+.5)*cell-w/2,Y=(j+.5)*cell-h/2,o=j*gw+i;T[o]=land(cx+X*cb-Y*sb,cy+X*sb+Y*cb);fine[o]-=(1-KEEP)*T[o];swell[o]-=(1-KEEP)*T[o];wide[o]-=(1-KEEP)*T[o];broad[o]-=(1-KEEP)*T[o]}
 // ground within 40 m of the line of play sets the contrast and the light, so both stay the same at every zoom
 const line=hole.line.map(toM),rad=t=>Math.min(6.2,1.7+t[2]*.16),shadow=t=>Math.min(9,t[2]*.32),local=(x,y)=>height(x,y)-(1-KEEP)*land(x,y),pts=[],seenAt=new Set();
 const lawn=features.filter(f=>/fairway|green|tee/.test(f.properties.k)).flatMap(f=>f.geometry.type==='Polygon'?[f.geometry.coordinates[0]]:f.geometry.coordinates.map(p=>p[0])).map(r=>r.map(toM)).map(r=>({r,b:[Math.min(...r.map(p=>p[0])),Math.min(...r.map(p=>p[1])),Math.max(...r.map(p=>p[0])),Math.max(...r.map(p=>p[1]))]}));
 const inside=(k,x,y)=>{if(x<k.b[0]||x>k.b[2]||y<k.b[1]||y>k.b[3])return false;let c=false;for(let r=k.r,i=0,j=r.length-1;i<r.length;j=i++)if(r[i][1]>y!==r[j][1]>y&&x<(r[j][0]-r[i][0])*(y-r[i][1])/(r[j][1]-r[i][1])+r[i][0])c=!c;return c};
 for(let i=1;i<line.length;i++){const[A,B]=[line[i-1],line[i]],n=Math.max(1,Math.ceil(Math.hypot(B[0]-A[0],B[1]-A[1])/6));
  for(let t=0;t<=n;t++)for(let v=-36;v<=36;v+=6)for(let u=-36;u<=36;u+=6){if(u*u+v*v>1400)continue;const x=Math.round((A[0]+(B[0]-A[0])*t/n+u)/6)*6,y=Math.round((A[1]+(B[1]-A[1])*t/n+v)/6)*6,k=x*1e5+y;if(seenAt.has(k))continue;seenAt.add(k);
   const ex=(local(x+4,y)-local(x-4,y))/8,ey=(local(x,y+4)-local(x,y-4))/8,[X,Y]=scr(x,y);pts.push({gx:ex*cb+ey*sb,gy:-ex*sb+ey*cb,x:X,y:Y,z:height(x,y),turf:lawn.some(q=>inside(q,x,y))})}}
 const slopes=pts.map(p=>Math.hypot(p.gx,p.gy)).sort((p,q)=>p-q),hs=pts.map(p=>p.z).sort((p,q)=>p-q);
 const at=(a,q)=>a[Math.min(a.length-1,Math.floor(a.length*q))]||0,strength=clamp(.52/(at(slopes,.75)+.02),2,8),ex=strength*relief,lo=at(hs,.03),hi=Math.max(lo+3,at(hs,.97));
 const sun=pickLight(pts.map(p=>({...p,gx:p.gx*strength,gy:p.gy*strength})),s.T.map(t=>{const[x,y]=scr(t[0],t[1]);return[x,y,shadow(t),rad(t)]}));
 const sx=-Math.cos(sun),sy=-Math.sin(sun); // the way shadows fall on screen
 const dark=cv(gw,gh),lite=cv(gw,gh),dg=dark.getContext('2d'),lg=lite.getContext('2d'),dd=dg.createImageData(gw,gh),ld=lg.createImageData(gw,gh);
 const lx=-sx*FLAT,ly=-sy*FLAT,lz=UP,tone=Math.min(1.5,relief);
 const lam=(f,o,k)=>{const nx=-(f[o+1]-f[o-1])/2/cell*k,ny=-(f[o+gw]-f[o-gw])/2/cell*k;return(nx*lx+ny*ly+lz)/Math.sqrt(1+nx*nx+ny*ny)-lz};
 const steep=(f,o,k)=>{const nx=(f[o+1]-f[o-1])/2/cell*k,ny=(f[o+gw]-f[o-gw])/2/cell*k;return 1-1/Math.sqrt(1+nx*nx+ny*ny)};
 const deepest=112+22*tone; // even the darkest slope keeps its grass color
 for(let j=0;j<gh;j++)for(let i=0;i<gw;i++){
  const o=Math.min(gh-2,Math.max(1,j))*gw+Math.min(gw-2,Math.max(1,i)),p=(j*gw+i)*4;
  // Light on three sizes of shape, from ripples to whole slopes, then banks a little darker the steeper they are, and hollows darker and crests lighter than the ground around them.
  const v=.45*lam(fine,o,ex*.85)+.45*lam(swell,o,ex)+.75*lam(broad,o,ex)-.2*steep(swell,o,ex)+clamp((swell[o]-wide[o])*.075*ex,-.24,.2)+clamp((fine[o]-KEEP*T[o])*.03*ex/3,-.1,.1);
  const e=(clamp((broad[o]+(1-KEEP)*T[o]-lo)/(hi-lo),0,1)-.5)*tone; // low ground a little darker, high ground a little lighter
  const D=Math.max(0,-v)*1.1+Math.max(0,-e)*.09,Lt=Math.max(0,v)*.95+Math.max(0,e)*.12;
  dd.data[p]=12;dd.data[p+1]=22;dd.data[p+2]=30;dd.data[p+3]=deepest*(1-Math.exp(-D*205/deepest));
  ld.data[p]=255;ld.data[p+1]=246;ld.data[p+2]=214;ld.data[p+3]=Math.min(172,Lt*250);
 }
 dg.putImageData(dd,0,0);lg.putImageData(ld,0,0);
 const shade=a=>{reset(g);g.imageSmoothingEnabled=true;g.imageSmoothingQuality='high';g.globalAlpha=a;g.drawImage(dark,0,0,OW,OH);g.globalCompositeOperation='soft-light';g.drawImage(lite,0,0,OW,OH);g.globalCompositeOperation='source-over';g.globalAlpha=a*.2;g.drawImage(lite,0,0,OW,OH);g.globalAlpha=1};

 // ---- shapes
 const seen=(x,y,m)=>{const[a,c]=scr(x,y);return a>-m&&c>-m&&a<w+m&&c<h+m};
 const half=r=>{const o=[];for(let i=0;i<r.length;i+=2)o.push([r[i]/2,r[i+1]/2]);return o};
 const trace=(ctx,rings,close=true)=>{ctx.beginPath();for(const r of rings){r.forEach((p,i)=>ctx[i?'lineTo':'moveTo'](p[0],p[1]));if(close)ctx.closePath()}};
 const box=r=>[Math.min(...r.map(p=>p[0])),Math.min(...r.map(p=>p[1])),Math.max(...r.map(p=>p[0])),Math.max(...r.map(p=>p[1]))];
 const vis=r=>{const q=box(r.map(p=>scr(...p)));return q[2]>-20&&q[3]>-20&&q[0]<w+20&&q[1]<h+20};
 const kinds={fairway:[],green:[],tee:[],bunker:[]};
 for(const f of features){const k=kinds[f.properties.k];if(!k)continue;for(const p of f.geometry.type==='Polygon'?[f.geometry.coordinates]:f.geometry.coordinates){const r=p.map(q=>q.map(toM));if(vis(r[0]))k.push(r)}}
 const smooth=(rings,ctx=g)=>{ctx.beginPath();for(const r of rings){const n=r.length-1;if(n<3)continue;const m=(a,c)=>[(a[0]+c[0])/2,(a[1]+c[1])/2];ctx.moveTo(...m(r[n-1],r[0]));for(let i=0;i<n;i++)ctx.quadraticCurveTo(r[i][0],r[i][1],...m(r[i],r[(i+1)%n]));ctx.closePath()}};
 // no trunks on greens, tees or sand; where trees are only estimated from the photo, none on fairways either
 const keep=[...kinds.green,...kinds.tee,...kinds.bunker,...(s.est>2?kinds.fairway:[])].map(r=>({r:r[0],b:box(r[0])}));
 const on=(x,y)=>keep.some(k=>{if(x<k.b[0]||x>k.b[2]||y<k.b[1]||y>k.b[3])return false;let c=false;for(let r=k.r,i=0,j=r.length-1;i<r.length;j=i++)if(r[i][1]>y!==r[j][1]>y&&x<(r[j][0]-r[i][0])*(y-r[i][1])/(r[j][1]-r[i][1])+r[i][0])c=!c;return c});
 const trees=s.T.filter(t=>seen(t[0],t[1],22)&&!on(t[0],t[1]));
 const homes=s.bld.map(v=>({h:v[0]/2,r:half(v.slice(1))})).filter(v=>seen(...v.r[0],35));
 const water=s.water.map(p=>p.map(half)).filter(p=>vis(p[0])),ways=k=>s.ways.filter(v=>v[0]===k).map(v=>half(v.slice(1))).filter(vis);

 // ---- ground color: the photo with trees, shadows, water and roofs taken out and filled from the sunlit ground around them
 const k=Math.min(1,700/Math.max(w,h)),cw=Math.ceil(w*k),ch=Math.ceil(h*k),pc=cv(cw,ch),pg=pc.getContext('2d',{willReadFrequently:true});
 pg.fillStyle='#6d7a4c';pg.fillRect(0,0,cw,ch);pg.imageSmoothingQuality='high';drawPhoto(pg,k);const P=pg.getImageData(0,0,cw,ch).data;
 const mc=cv(cw,ch),mg=mc.getContext('2d',{willReadFrequently:true});mg.fillStyle='#fff';
 for(const t of trees){const[x,y]=scr(t[0],t[1]);mg.beginPath();mg.arc(x*k,y*k,(rad(t)+1.5)*k,0,7);mg.fill()}
 place(mg,k);for(const p of water){trace(mg,p);mg.fill('evenodd')}for(const v of homes){trace(mg,[v.r]);mg.fill()}for(const p of kinds.bunker){trace(mg,p);mg.fill()}
 mg.strokeStyle='#fff';for(const q of['r','d','p'])for(const l of ways(q)){trace(mg,[l],false);mg.lineWidth=q==='r'?10:5;mg.stroke()}
 const M=mg.getImageData(0,0,cw,ch).data,n=cw*ch,W=new Float32Array(n),ch3=[0,1,2].map(()=>new Float32Array(n));
 const lum=i=>P[i*4]*.3+P[i*4+1]*.59+P[i*4+2]*.11;
 for(let i=0;i<n;i++){const L=lum(i),g_=P[i*4+1]-P[i*4+2],ok=M[i*4+3]<90&&L>84&&L<210&&g_>13;W[i]=ok?1:.0004;for(let q=0;q<3;q++)ch3[q][i]=P[i*4+q]*W[i]}
 const base=[[106,116,70],W,ch3],gc=cv(cw,ch),gg=gc.getContext('2d'),gd=gg.createImageData(cw,ch);
 { // close detail where there is good ground, wider averages where there is not
  const w1=blur(W,cw,ch,1.6*k),w2=blur(W,cw,ch,14*k),a=ch3.map(q=>[blur(q,cw,ch,1.6*k),blur(q,cw,ch,14*k)]);
  for(let i=0;i<n;i++){const t=clamp((w1[i]-.25)*2,0,1),u=clamp(w2[i]*12,0,1);for(let q=0;q<3;q++)gd.data[i*4+q]=1.13*mix(mix(base[0][q],a[q][1][i]/w2[i],u),a[q][0][i]/w1[i],t)+4;gd.data[i*4]=Math.max(gd.data[i*4],gd.data[i*4+1]*.8);gd.data[i*4+2]=Math.min(gd.data[i*4+2],gd.data[i*4]*.8);gd.data[i*4+3]=255}
  gg.putImageData(gd,0,0)}
 g.imageSmoothingQuality='high';g.drawImage(gc,0,0,OW,OH);
 // blend a noise tile whose repeat covers `m` metres
 const texture=(tile,m,alpha,mode='overlay')=>{const p=g.createPattern(tiles[tile],'repeat'),z=m*px/256,[ox,oy]=scr(0,0);g.save();reset(g);p.setTransform(new DOMMatrix([z*cb,-z*sb,z*sb,z*cb,ox*px,oy*px]));g.fillStyle=p;g.globalAlpha=alpha;g.globalCompositeOperation=mode;g.fillRect(0,0,OW,OH);g.restore()};
 g.globalAlpha=.16;g.fillStyle='#4f6a2c';g.fillRect(0,0,OW,OH);g.globalAlpha=1;
 { // shaded, brown-green floor under the trees
  const f=cv(OW/4,OH/4),q=f.getContext('2d');q.fillStyle='#2c3422';for(const t of trees){const[x,y]=scr(t[0],t[1]);q.beginPath();q.arc(x*px/4,y*px/4,(rad(t)+2.5)*px/4,0,7);q.fill()}
  g.globalAlpha=.6;g.drawImage(f,0,0,OW,OH);g.globalAlpha=1}
 texture('patch',90,.2);texture('rough',26,.36);if(px>2.2)texture('rough',9,.3);if(px>5)texture('turf',7,.4);
 place(g);g.lineJoin=g.lineCap='round';

 // mown turf: photo color pulled towards healthy grass, with faint mowing bands
 const turf=(rings,col,amount,band,size,dir,cross,tex)=>{g.save();smooth(rings);g.clip('evenodd');
  g.globalAlpha=amount;g.fillStyle=col;g.fill('evenodd');
  const q=box(rings[0]),mx=(q[0]+q[2])/2,mY=(q[1]+q[3])/2,R=Math.hypot(q[2]-mx,q[3]-mY)+size*2;
  g.save();g.translate(mx,mY);for(const a of cross?[dir,dir+Math.PI/2]:[dir]){g.save();g.rotate(a);for(let x=-Math.ceil(R/size/2)*size*2,i=0;x<R;x+=size,i++){g.globalAlpha=band*(cross?.7:1);g.fillStyle=i%2?'#f4ffd0':'#10240a';g.fillRect(x,-R,size,R*2)}g.restore()}g.restore();
  g.globalAlpha=1;texture('turf',tex,.3);if(px>4)texture('turf',tex/3,.28);g.restore();place(g)};
 const dirAt=p=>{let best=1e9,a=0;for(let i=1;i<line.length;i++){const[A,B]=[line[i-1],line[i]],L=(B[0]-A[0])**2+(B[1]-A[1])**2||1,t=clamp(((p[0]-A[0])*(B[0]-A[0])+(p[1]-A[1])*(B[1]-A[1]))/L,0,1),d=Math.hypot(A[0]+t*(B[0]-A[0])-p[0],A[1]+t*(B[1]-A[1])-p[1]);if(d<best){best=d;a=Math.atan2(B[1]-A[1],B[0]-A[0])}}
  return best<45?a:Math.atan2(sb,cb)+.5};
 const mid=r=>[r[0].reduce((t,p)=>t+p[0],0)/r[0].length,r[0].reduce((t,p)=>t+p[1],0)/r[0].length];
 const edge=(rings,col,W_,a)=>{g.globalAlpha=a;smooth(rings);g.strokeStyle=col;g.lineWidth=W_;g.stroke();g.globalAlpha=1};
 // Four steps of turf, each lighter and finer than the one around it: rough, first cut, fairway, green.
 // Rough: a deeper, coarser green around the mown ground, fading into the photo's own color further out.
 {const q4=cv(OW/4,OH/4),q=q4.getContext('2d');place(q,px/4);q.lineJoin='round';q.strokeStyle=q.fillStyle='#3d5526';
  for(const[W_,a]of[[52,.16],[38,.2],[26,.26],[15,.3]]){q.globalAlpha=a;q.lineWidth=W_;for(const r of[...kinds.fairway,...kinds.green,...kinds.tee]){smooth(r,q);q.fill();q.stroke()}}
  reset(g);g.globalAlpha=.72;g.drawImage(q4,0,0,OW,OH);
  const tx=cv(OW/2,OH/2),t=tx.getContext('2d');t.drawImage(q4,0,0,tx.width,tx.height);t.globalCompositeOperation='source-in';const p=t.createPattern(tiles.rough,'repeat'),z=6*px/512,[ox,oy]=scr(0,0);p.setTransform(new DOMMatrix([z*cb,-z*sb,z*sb,z*cb,ox*px/2,oy*px/2]));t.fillStyle=p;t.fillRect(0,0,tx.width,tx.height);
  g.globalAlpha=.5;g.globalCompositeOperation='overlay';g.drawImage(tx,0,0,OW,OH);g.globalCompositeOperation='source-over';g.globalAlpha=1;place(g)}
 for(const r of kinds.fairway){edge(r,'#2f4519',5.4,.35);edge(r,'#5b7a35',3.6,.75)} // first cut, with a thin dark line where the rough starts
 // water: dark and slightly green, lighter at the edge, with soft ripples and a sheen from the light
 for(const p of water){smooth(p);g.strokeStyle='#4a4a30';g.globalAlpha=.5;g.lineWidth=2.6;g.stroke();g.globalAlpha=1;g.fillStyle='#2f4c50';g.fill('evenodd');g.save();g.clip('evenodd');
  for(const[W_,a,col]of[[16,.18,'#456a62'],[8,.2,'#55786a'],[3,.35,'#7c8a68']]){g.globalAlpha=a;g.lineWidth=W_;g.strokeStyle=col;g.stroke()}g.globalAlpha=1;
  const q=box(p[0].map(v=>scr(...v)));reset(g);const mx=(q[0]+q[2])/2,my=(q[1]+q[3])/2,hl=(Math.abs(sx)*(q[2]-q[0])+Math.abs(sy)*(q[3]-q[1]))/2,l=g.createLinearGradient((mx-sx*hl)*px,(my-sy*hl)*px,(mx+sx*hl)*px,(my+sy*hl)*px);l.addColorStop(0,'#b9d6dc55');l.addColorStop(.45,'#7fa3aa18');l.addColorStop(1,'#0a1a2055');g.fillStyle=l;g.fillRect(0,0,OW,OH);
  texture('ripple',60,.16);texture('ripple',11,.18);g.restore();place(g)}
 for(const l of ways('s')){trace(g,[l],false);g.strokeStyle='#33494a';g.lineWidth=2.4;g.stroke()}
 for(const r of kinds.fairway){turf(r,'#86ad48',.64,.075,7,dirAt(mid(r))+Math.PI/4,true,17);edge(r,'#cfe39a',.45,.4)}
 for(const r of kinds.tee){edge(r,'#33491d',2.6,.5);turf(r,'#8fb653',.68,.06,2,dirAt(mid(r)),false,9);edge(r,'#d6e8a6',.35,.45)}
 for(const r of kinds.green){edge(r,'#48662a',5,.6);edge(r,'#6f9a3f',3.4,.85);turf(r,'#b4d67c',.82,.045,1.8,dirAt(mid(r))+Math.PI/2,true,8);edge(r,'#edf7c6',.45,.35)} // green, with its collar
 for(const[q,W_,col,ed]of[['d',3.2,'#a7a294','#5e5d48'],['r',8,'#85868a','#64655f'],['p',2.1,'#b5ac96','#6b6848']])for(const l of ways(q)){trace(g,[l],false);g.globalAlpha=.7;g.strokeStyle=ed;g.lineWidth=W_+1;g.stroke();g.globalAlpha=1;g.strokeStyle=col;g.lineWidth=W_;g.stroke()}
 shade(1);place(g);
 for(const r of kinds.bunker){ // sand sits below the turf: shaded lip on the lit side, bright far wall
  smooth(r);g.globalAlpha=.6;g.strokeStyle='#3f5524';g.lineWidth=1.2;g.stroke();g.globalAlpha=1;g.fillStyle='#ddd0ac';g.fill('evenodd');g.save();g.clip('evenodd');
  texture('patch',22,.25);texture('turf',6,.35);
  let o=off(1.13*sx,1.13*sy);g.translate(...o);g.strokeStyle='#5c4a2a';for(const[W_,a]of[[3.4,.22],[1.9,.38]]){smooth(r);g.globalAlpha=a;g.lineWidth=W_;g.stroke()}g.translate(-2*o[0],-2*o[1]);g.strokeStyle='#fff8e6';g.globalAlpha=.6;g.lineWidth=1.6;smooth(r);g.stroke();g.restore()}

 // ---- cast shadows, then roofs from the photo, then trees from short to tall
 const sc=Math.min(1,1600/OW),sh=cv(OW*sc,OH*sc),q=sh.getContext('2d'),kp=px*sc;q.fillStyle='#0a1512';
 place(q,kp);for(const v of homes)for(let i=0;i<=5;i++){const o=off(v.h*.15*i*sx,v.h*.15*i*sy);q.beginPath();v.r.forEach((p,j)=>q[j?'lineTo':'moveTo'](p[0]+o[0],p[1]+o[1]));q.fill()}
 reset(q);for(const t of trees){const[x,y]=scr(t[0],t[1]),r=rad(t),l=shadow(t);q.beginPath();q.ellipse((x+l*.5*sx)*kp,(y+l*.5*sy)*kp,(r*.92+l*.5)*kp,r*.84*kp,sun,0,7);q.fill()}
 // shadows are fainter on the turf, so the hole stays readable under them
 place(q,kp);q.globalCompositeOperation='destination-out';q.globalAlpha=.5;for(const r of[...kinds.fairway,...kinds.green,...kinds.tee]){smooth(r,q);q.fill('evenodd')}q.globalAlpha=1;q.globalCompositeOperation='source-over';
 reset(g);g.globalAlpha=.46;g.drawImage(sh,0,0,OW,OH);g.globalAlpha=1;
 for(const v of homes){g.save();place(g);trace(g,[v.r]);g.fillStyle='#8d867c';g.fill();g.clip();g.globalAlpha=.85;drawPhoto(g,px);place(g);const o=off(sx,sy);g.translate(...o);trace(g,[v.r]);g.strokeStyle='#fff6e6';g.globalAlpha=.4;g.lineWidth=1;g.stroke();g.restore()}
 reset(g);const turn=sun+Math.PI*.75,tc=Math.cos(turn),ts=Math.sin(turn); // tree pictures are lit from the top left; turn them to face this hole's light
 const upright=[];for(const t of trees.sort((a,b)=>a[2]-b[2])){
  const[x,y]=scr(t[0],t[1]),r=rad(t)*1.2,i=(clamp(y*k|0,0,ch-1)*cw+clamp(x*k|0,0,cw-1))*4,R=P[i],G=P[i+1],B=P[i+2],z=clamp(74/((R+G+B)/3+12),.7,1.9);
  let best=1e9,ti=1;TINTS.forEach((c,j)=>{const d=(c[0]-R*z)**2+(c[1]-G*z)**2+(c[2]-B*z)**2+(j===5?500:0)+((j<2)===(t[2]>15)?0:260);if(d<best){best=d;ti=j}});
  if(rnd(t[3]+9)<.22)ti=clamp(ti+(rnd(t[3]+4)<.5?-1:1),0,4);
  if(view.stand){upright.push(t[0],t[1],t[2],ti);continue}
  g.setTransform(tc,ts,-ts,tc,x*px,y*px);g.drawImage(stamps[ti][Math.floor(rnd(t[3]+3)*6)%6],-r*px,-r*px,2*r*px,2*r*px)}
 reset(g);
 shade(.7);
 texture('turf',256/px,.13); // sensor grain

 // ---- quieten everything that is not this hole, then fade out where the survey data stops and at the edges
 const m=cv(w/4,h/4),u=m.getContext('2d');u.fillStyle='#10201a';u.fillRect(0,0,m.width,m.height);u.globalCompositeOperation='destination-out';u.scale(1/4,1/4);u.lineJoin='round';
 for(let i=0;i<6;i++){u.globalAlpha=.32;u.lineWidth=110-i*14;u.beginPath();fit.forEach((p,j)=>u[j?'lineTo':'moveTo'](...p));u.closePath();u.fill();u.stroke()}
 reset(g);g.globalAlpha=.16;g.drawImage(m,0,0,OW,OH);g.globalAlpha=1;
 g.globalCompositeOperation='destination-in';
 {const c=cv(w/4,h/4),e=c.getContext('2d'),B=[[0,0],[s.W,0],[s.W,s.H],[0,s.H]].map(p=>scr(...p));e.scale(1/4,1/4);e.fillRect(-9,-9,w+18,h+18);e.globalCompositeOperation='destination-out';e.lineJoin='round';
  const inv=new Path2D();inv.rect(-3e3,-3e3,w+6e3,h+6e3);B.forEach((p,i)=>inv[i?'lineTo':'moveTo'](...p));inv.closePath();e.fill(inv,'evenodd');
  for(let i=1;i<=6;i++){e.globalAlpha=.4;e.lineWidth=i*8;e.beginPath();B.forEach((p,j)=>e[j?'lineTo':'moveTo'](...p));e.closePath();e.stroke()}
  g.drawImage(c,0,0,OW,OH)}
 const E=Math.min(w,h)*.05*px;
 for(const[a,c]of[[OW,0],[0,OH]]){const l=g.createLinearGradient(0,0,a,c),e=E/(a||c);l.addColorStop(0,'#0000');l.addColorStop(e,'#000');l.addColorStop(1-e,'#000');l.addColorStop(1,'#0000');g.fillStyle=l;g.fillRect(0,0,OW,OH)}
 g.globalCompositeOperation='source-over';
 const back=(X,Y)=>{const x=cx+(X-w/2)*cb-(Y-h/2)*sb,y=cy+(X-w/2)*sb+(Y-h/2)*cb;return[s.w+x/s.kx,s.n-y/s.ky]};
 return{canvas:out,corners:[back(0,0),back(w,0),back(w,h),back(0,h)],est:s.est,sun:Math.round(sun*180/Math.PI),upright};
}
render.load=load;
render.keep=(id,scene,bmp)=>{cache.id=id;cache.scene=scene;photos.id=id;photos.bmp=bmp}; // the worker is handed the files by the page
return render;
})();
if(!PAGE){
 onmessage=async({data:q})=>{try{
  if(q.scene)drawHole.keep(q.id,q.scene,await createImageBitmap(q.photo));if(q.features)self.shapes=q.features;
  const r=await drawHole(q.id,q.view,self.shapes,q.hole),bitmap=r.canvas.transferToImageBitmap();postMessage({n:q.n,r:{bitmap,corners:r.corners,est:r.est,sun:r.sun,upright:r.upright}},[bitmap]);
 }catch(e){postMessage({n:q.n,e:String(e)})}};
}else{
 // renderHole(id, view, features, hole, ahead) -> the picture. Drawings are made one at a time; those made ahead of time wait until nothing else is left to draw.
 // The promise has now(), to stop it waiting, and drop(), to give up on it if it has not started. Without a worker, nothing is drawn ahead, because that would freeze the map.
 let worker,n=0,busy=null,sentId=null,sentShapes=null;const line=[],src=document.currentScript.src;
 const start=async()=>{
  if(typeof OffscreenCanvas==='undefined'||!new OffscreenCanvas(1,1).getContext('2d'))return null;
  const t=await(await fetch(src)).text(),w=new Worker(URL.createObjectURL(new Blob([t],{type:'text/javascript'})));
  w.onmessage=({data:m})=>{if(busy?.n!==m.n)return;m.e?busy.no(Error(m.e)):busy.ok(m.r)};
  w.onerror=e=>{e.preventDefault();worker=Promise.resolve(null);w.terminate();busy?.no(Error('drawing worker stopped'))};return w};
 const inWorker=async(w,j)=>{
  const m={n:j.n,id:j.id,view:j.view,hole:j.hole};
  if(sentId!==j.id){const[s,photo]=await Promise.all([drawHole.load(j.id),fetch(`img/${j.id.replace(/-sample$/,'')}.jpg`).then(r=>{if(!r.ok)throw Error('photo');return r.blob()})]),{trend,zs,near,...scene}=s;m.scene=scene;m.photo=photo}
  if(sentShapes!==j.features)m.features=j.features;
  const r=await new Promise((ok,no)=>{busy.ok=ok;busy.no=no;w.postMessage(m)});sentId=j.id;sentShapes=j.features;
  const c=document.createElement('canvas');c.width=r.bitmap.width;c.height=r.bitmap.height;const g=c.getContext('bitmaprenderer');
  if(g)g.transferFromImageBitmap(r.bitmap);else{c.getContext('2d').drawImage(r.bitmap,0,0);r.bitmap.close()}
  return{canvas:c,corners:r.corners,est:r.est,sun:r.sun,upright:r.upright}};
 const next=async()=>{
  if(busy||!line.length)return;
  const i=line.findIndex(j=>!j.ahead),j=busy=line.splice(Math.max(0,i),1)[0];
  try{
   const w=await(worker||=start().catch(()=>null));let r=null;
   if(w)try{r=await inWorker(w,j)}catch(e){console.warn(e);sentId=sentShapes=null;if(j.ahead)throw e}
   else if(j.ahead)throw Error('no worker');
   j.done(r||await drawHole(j.id,j.view,j.features,j.hole));
  }catch(e){j.fail(e)}
  busy=null;next();
 };
 window.renderHole=(id,view,features,hole,ahead=false)=>{
  const j={n:++n,id,view,features,hole,ahead},p=new Promise((ok,no)=>{j.done=ok;j.fail=no});
  p.now=()=>{j.ahead=false};p.drop=()=>{const i=line.indexOf(j);if(i>=0){line.splice(i,1);j.fail(Error('dropped'))}};
  line.push(j);next();return p};
 renderHole.load=drawHole.load;
}
}
