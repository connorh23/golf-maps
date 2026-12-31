// The tilted view: tipping the map raises the ground of the hole. MapLibre bends the map over the height grid (scene/<id>.png), render.js draws the hole again
// without its trees, and the trees and the flag are stood up on top as pictures that face the viewer. app.js passes in what is on the map as functions.
const makeTilt=(map,app)=>{
 const RAD=Math.PI/180,FULL=30,VIEW=60,STEEPEST=72,TILTED=3,clamp=(v,a,b)=>v<a?a:v>b?b:v,ease=t=>{t=clamp(t,0,1);return t*t*(3-2*t)}; // degrees: where the ground is fully up, the usual view, the most, and from where the view counts as tilted
 const phone=matchMedia('(max-width:760px)'),still=matchMedia('(prefers-reduced-motion:reduce)').matches,canvas=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h});
 // times: how much higher than in life the ground stands. wanted: the player tilted the map, so the next hole opens tilted too.
 let times=3,wanted=false,scene=null,demId='',job=0,key='',shown=null,was=false;
 const read=()=>{times=3;try{const t=+localStorage.getItem('height3d');if([1,2,3,5].includes(t))times=t}catch{}};read();
 const active=()=>map.getPitch()>TILTED;

 // ---- controls
 const on=document.getElementById('tilt'),heights=document.getElementById('heights');
 for(const t of[1,2,3,5]){const b=document.createElement('button');b.type='button';b.textContent=t+'×';b.dataset.t=t;b.setAttribute('aria-label',t===1?'Real height':`${t} times real height`);b.onclick=()=>{times=t;try{localStorage.setItem('height3d',t)}catch{}nudges=0;map._elevationFreeze=map.isMoving();paint();lift()};heights.append(b)}
 function paint(){
  const up=active()&&app.on();on.hidden=!app.hole();heights.hidden=!up;on.setAttribute('aria-pressed',up);for(const b of heights.children)if(b.dataset.t)b.setAttribute('aria-pressed',+b.dataset.t===times);
  if(up!==was){was=up;app.changed()}
 }
 on.onclick=async()=>{
  wanted=!active();nudges=0;if(wanted){hint();await ground(true)} // the spot in the middle of the map stays there, at the same zoom
  map.easeTo({pitch:wanted?VIEW:0,duration:still?0:1600,essential:true})};
 // Once on each device: how to tilt without the button.
 function hint(){
  try{if(localStorage.getItem('tiltTold'))return;localStorage.setItem('tiltTold','1')}catch{return}
  app.say(matchMedia('(pointer:coarse)').matches?'You can also tilt with two fingers. Twist them to turn the map.':'You can also hold the right mouse button and drag to tilt and turn the map.')}

 // The tilted camera that shows the whole hole in the clear part of the map.
 const points=h=>app.points()||[...h.fit,...h.line];
 function solve(){
  const h=app.hole(),v=app.view(),s=scene;if(!h||!v||!s||demId!==app.id())return null;
  const e=map.getContainer(),W=e.clientWidth,H=e.clientHeight,tall=H>W,b=v.bearing*RAD,cb=Math.cos(b),sb=Math.sin(b),D=H/2/Math.tan(map.transform._fov/2),c=Math.cos(VIEW*RAD),q=Math.sin(VIEW*RAD);
  const P=points(h).map(p=>{const x=(p[0]-s.w)*s.kx,y=(s.n-p[1])*s.ky;return[x*cb+y*sb,x*sb-y*cb,land(s,x,y)*times]}),level=P.reduce((n,p)=>n+p[2],0)/P.length;for(const p of P)p[2]-=level; // metres right, away and up from the hole's middle height
  const left=tall?34:64,right=tall?72:84,top=tall?190:130,low=Math.max(tall?130:110,app.low()),most=app.points()?5:1e9,mid=i=>(Math.min(...P.map(p=>p[i]))+Math.max(...P.map(p=>p[i])))/2;
  let r=mid(0),f=mid(1),k=1/app.mpp(v);
  for(let i=0;i<80;i++){
   const S=P.map(p=>{const X=(p[0]-r)*k,Y=(p[1]-f)*k,Z=p[2]*k,w=Math.max(.2*D,D+Y*q-Z*c);return[X*D/w,(Y*c+Z*q)*D/w]}),X=S.map(p=>p[0]),Y=S.map(p=>p[1]),x0=Math.min(...X),x1=Math.max(...X),y0=Math.min(...Y),y1=Math.max(...Y);
   r+=((x0+x1)/2-(left-right)/2)/k*.6;f+=((y0+y1)/2-(low-top)/2)/k/c*.35;
   k*=clamp(Math.min((W-left-right)/(x1-x0||1),(H-top-low)/(y1-y0||1)),.7,1.4)**.4;k=Math.min(k,most)} // most: pixels in a metre, so that a short shot is not shown from right above the ground
  // The library tells a camera by the ground it looks at, so follow the line of sight from the camera down to the ground.
  const far=D/k,spot=d=>{const ahead=f+(d-far)*q;return[r*cb+ahead*sb,r*sb-ahead*cb]};let d=far*.2;
  while(d<far*3&&level+(far-d)*c>land(s,...spot(d))*times)d+=1;
  const[x,y]=spot(d),lat=s.n-y/s.ky;
  return{center:[s.w+x/s.kx,lat],zoom:Math.log2(D/d*2*Math.PI*6378137*Math.cos(lat*RAD)/512),bearing:v.bearing,pitch:VIEW}}
 let nudges=0; // how often the camera may still be put right
 function fly(ms=1500){const to=!app.green()&&map.terrain&&!midMove()&&solve();if(!to)return false;map.easeTo({...to,duration:still?0:ms,essential:true});return true}
 // Look again once the move is over, in case the ground arrived late.
 function settle(){
  if(!nudges||!wanted||app.green()||!map.terrain||rise<1||map.getPitch()<30)return;nudges--;
  const h=app.hole(),e=map.getContainer(),W=e.clientWidth,H=e.clientHeight;if(!h)return;
  if((app.points()||h.fit).map(p=>map.project(p)).some(p=>p.x<10||p.x>W-10||p.y<70||p.y>H-70))fly(500)}
 for(const k of['pointerdown','wheel'])map.getContainer().addEventListener(k,()=>{nudges=0},{passive:true});

 // ---- the ground: heights as map tiles
 const at=(s,x,y)=>{x=clamp(x-.5,0,s.W-1.01);y=clamp(y-.5,0,s.H-1.01);const u=x|0,v=y|0,fx=x-u,fy=y-v,o=v*s.W+u;return(s.z[o]*(1-fx)+s.z[o+1]*fx)*(1-fy)+(s.z[o+s.W]*(1-fx)+s.z[o+s.W+1]*fx)*fy};
 // Past the edge of the survey the ground eases out to the course's average height.
 const land=(s,x,y)=>{const dx=Math.max(0,-x,x-s.W),dy=Math.max(0,-y,y-s.H),d=Math.hypot(dx,dy);if(!d)return at(s,x,y);
  if(s.mean===undefined){let q=0,n=0;for(let i=0;i<s.z.length;i+=997){q+=s.z[i];n++}s.mean=q/n}
  let v=0;const k=Math.min(d*.35,150);for(let i=-3;i<=3;i++)v+=at(s,x+(dy?i*k/3:0),y+(dx?i*k/3:0));return v/7+(s.mean-v/7)*ease(d/450)};
 maplibregl.addProtocol('ground',async q=>{
  const[z,x,y]=q.url.split('/').slice(-3).map(Number),s=scene,N=512,c=canvas(N,N);
  const g=c.getContext('2d'),d=g.createImageData(N,N),n=2**z;
  for(let j=0,o=0;j<N;j++){const lat=Math.atan(Math.sinh(Math.PI*(1-2*(y+(j+.5)/N)/n)))/RAD,Y=(s.n-lat)*s.ky;
   for(let i=0;i<N;i++,o+=4){const v=land(s,((x+(i+.5)/N)/n*360-180-s.w)*s.kx,Y)+32768;d.data[o]=v>>8;d.data[o+1]=v&255;d.data[o+2]=(v-Math.floor(v))*256;d.data[o+3]=255}}
  g.putImageData(d,0,0);return{data:await createImageBitmap(c,{premultiplyAlpha:'none',colorSpaceConversion:'none'}).catch(()=>createImageBitmap(c))}});
 // The library drapes a single large picture over only part of the ground, so the photo and the drawing are handed to it cut into map tiles.
 const sheets={};
 maplibregl.addProtocol('sheet',async q=>{
  const[name,,z,x,y]=q.url.replace('sheet://','').split('/'),s=sheets[name],N=512,c=canvas(N,N),g=c.getContext('2d');
  if(s){const k=N*2**z,P=s.corners.map(p=>{const m=maplibregl.MercatorCoordinate.fromLngLat(p);return[m.x*k-x*N,m.y*k-y*N]}),[A,B,,D]=P,W=s.pic.width,H=s.pic.height;
   g.imageSmoothingQuality='high';g.setTransform((B[0]-A[0])/W,(B[1]-A[1])/W,(D[0]-A[0])/H,(D[1]-A[1])/H,A[0],A[1]);g.drawImage(s.pic,0,0)}
  return{data:await createImageBitmap(c)}});
 let sheetCount=0;
 function lay(name,pic,corners,before,max){
  sheets[name]={pic,corners};const id='tilt-'+name;if(map.getLayer(id)){map.removeLayer(id);map.removeSource(id)}
  const X=corners.map(p=>p[0]),Y=corners.map(p=>p[1]);
  map.addSource(id,{type:'raster',tiles:[`sheet://${name}/${++sheetCount}/{z}/{x}/{y}`],tileSize:512,minzoom:12,maxzoom:max,bounds:[Math.min(...X),Math.min(...Y),Math.max(...X),Math.max(...Y)]});
  map.addLayer({id,type:'raster',source:id,paint:{'raster-fade-duration':0,'raster-opacity':strength(name),'raster-opacity-transition':{duration:0}}},before)}
 const peel=name=>{const id='tilt-'+name;delete sheets[name];if(map.getLayer(id)){map.removeLayer(id);map.removeSource(id)}};
 let photoOf='';
 async function photo(){
  const c=app.course();if(photoOf===c.id)return;photoOf=c.id;peel('photo');peel('wide');
  try{
   const pics=await Promise.all(['-wide',''].map(async s=>createImageBitmap(await(await fetch(`img/${c.id}${s}.jpg`)).blob())));
   if(app.course()!==c||photoOf!==c.id)return;
   const under=map.getLayer('tilt-art')?'tilt-art':'under-elev';[['wide',c.wide,15],['photo',c.img,18]].forEach(([n,[w,s,e,n_],most],i)=>lay(n,pics[i],[[w,n_],[e,n_],[e,s],[w,s]],under,most));
  }catch(e){console.warn(e);if(photoOf===c.id)photoOf=''} // the map keeps the photo it has
 }
 // The elevation colors, handed over again a moment after they were last painted.
 let colorsTimer=0,colorsOf=null;
 function colors(){
  const e=app.on()&&active()?app.elev():null;clearTimeout(colorsTimer);
  if(!e){if(!app.elev()){peel('elev');colorsOf=null}return}
  if(colorsOf===e.canvas+e.key){lift();return}
  colorsTimer=setTimeout(()=>{const e=app.elev();if(!e||!active())return;colorsOf=e.canvas+e.key;lay('elev',e.canvas,e.corners,app.above,17)},60)}
 const share=()=>ease((map.getPitch()-2)/FULL); // how far the ground has risen
 const strength=name=>ease((map.getPitch()-TILTED)/12)*(name==='elev'?app.elev()?.opacity??0:1);
 function lift(){
  const t=map.terrain;if(t){t.exaggeration=Math.max(.001,times*share()*rise);map.triggerRepaint()}
  if(map.getLayer('county'))map.setPaintProperty('county','raster-opacity',1-.7*share()); // far too coarse for a view towards the horizon
  for(const n of['wide','photo','art','elev'])if(map.getLayer('tilt-'+n))map.setPaintProperty('tilt-'+n,'raster-opacity',strength(n));
 }
 // `flat`: put the ground in place at no height, ready to rise as the map tilts. The library can't take new ground in the middle of a camera move that began without it.
 let rise=1;const midMove=()=>map._onEaseFrame&&!map._elevationCenter;
 function swell(){if(still){lift();return}const t0=performance.now();rise=0;const step=()=>{rise=ease((performance.now()-t0)/900);lift();if(rise<1&&map.terrain)requestAnimationFrame(step);else if(!map.isMoving())settle()};step()}
 async function ground(flat){
  const id=app.id();
  if(demId===id&&map.terrain||midMove())return;
  const s=await app.scene();if(!app.on()||app.id()!==id||midMove())return;
  if(demId!==id){map.setTerrain(null);if(map.getSource('ground'))map.removeSource('ground');scene=s;demId=id;
   map.addSource('ground',{type:'raster-dem',tiles:[`ground://${id}/{z}/{x}/{y}`],tileSize:256,encoding:'terrarium',minzoom:10,maxzoom:17})}
  if(!map.terrain&&(flat||map.getPitch()>.5)){map.setTerrain({source:'ground',exaggeration:.001});if(!flat&&map.getPitch()>12)swell();else rise=1;map.terrain.meshSize=phone.matches?128:192;
   map.setSky({'sky-color':'#7fb0d6','horizon-color':'#dbe7e6','fog-color':'#c9d8d2','sky-horizon-blend':.7,'horizon-fog-blend':.6,'fog-ground-blend':.75})}
  lift();
 }

 // ---- the hole without its trees, over a wider piece of ground than the flat view needs
 const keyOf=()=>{const h=app.hole(),v=app.view();return app.on()&&app.art()&&h&&v&&app.features().length?[app.id(),h.n,h.line[0],app.relief(),Math.round(v.bearing),v.W>v.H].join():''};
 // Until the new drawing is there, the flat one lies on the ground.
 let draped=null;
 function drape(){const flat=app.drawn();if(flat&&flat!==draped){draped=flat;lay('art',flat.canvas,flat.corners,'under-elev',18)}}
 async function picture(){
  const k=keyOf();if(!k){drop();return}if(k===key){if(!shown)drape();return}
  const h=app.hole(),v=app.view(),me=++job,mpp=app.mpp(v),wide=v.W>v.H,w=v.W*mpp*(wide?1.7:2.4),H=v.H*mpp*(wide?2.3:1.6),X=h.fit.map(p=>p[0]),Y=h.fit.map(p=>p[1]);key=k;shown=null;draped=null;peel('art');drape();
  app.status('Standing up the trees');
  try{
   const s=await app.scene(),r=await renderHole(app.id(),{lon:(Math.min(...X)+Math.max(...X))/2,lat:(Math.min(...Y)+Math.max(...Y))/2,bearing:v.bearing,w,h:H,px:Math.min(6,(phone.matches?2600:3600)/Math.max(w,H)),img:app.course().img,relief:app.relief(),stand:true},app.features(),h);
   if(me!==job)return;
   lay('art',r.canvas,r.corners,'under-elev',18);plant(r,v.bearing,h,s);
  }catch(e){console.error(e);if(me===job)key=''}
  if(me===job)app.status('');
 }
 function drop(){if(key)app.status('');key='';job++;shown=null;peel('art');map.triggerRepaint()}

 // ---- pictures of trees seen from the side, lit from the left, in grey: each tree adds its own color
 const rnd=i=>{const s=Math.sin(i*127.1+311.7)*43758.5453;return s-Math.floor(s)};
 function atlas(){
  const S=256,T=512,c=canvas(S*8,T),g=c.getContext('2d');
  const grey=(l,a=1)=>{const v=Math.round(clamp(l,0,1)*255);return`rgba(${v},${v},${Math.round(v*.96)},${a})`};
  for(let v=0;v<4;v++){ // conifers: drooping boughs, short at the top, dark near the trunk
   g.save();g.translate(S*v+S/2,0);g.fillStyle=grey(.2);g.fillRect(-4,T*.8,8,T*.2);
   for(let n=0;n<1500;n++){const u=n/1500,row=.02+.92*(1-u),y0=T*row,a=rnd(n+v*911)*2-1,side=a*(.62+.38*rnd(n*3.1+v)),gap=.84+.16*Math.sin(row*46+v*2+a*2);
    const R=S*.45*Math.pow(row,.82)*gap*(.86+.14*Math.sin(v*3+row*9)),x=side*R,y=y0+Math.abs(side)*R*.34,len=7+row*17;
    const l=.3+.24*(-side)+.16*(1-Math.abs(side))*rnd(n*1.7)+.13*(rnd(n*7.7+v)-.5)+.16*(1-row);
    g.strokeStyle=grey(l);g.lineWidth=2.2+row*2.4;g.lineCap='round';g.beginPath();g.moveTo(x-side*len*.5,y-len*.22);g.lineTo(x+side*len*.6+(rnd(n*5.3)-.5)*4,y+len*(.25+.2*rnd(n)));g.stroke()}
   g.restore()}
  for(let v=0;v<3;v++){ // broadleaf: a trunk and heaped clumps of leaves
   g.save();g.translate(S*(4+v)+S/2,0);g.strokeStyle=grey(.24);g.lineWidth=13;g.beginPath();g.moveTo(0,T);g.lineTo(0,T*.62);g.stroke();
   const clumps=Array.from({length:22},(_,i)=>{const a=rnd(i+v*71)*6.283,r=Math.sqrt(rnd(i*2.3+v*31));return[Math.cos(a)*r*S*.3,T*.44+Math.sin(a)*r*T*.27,S*(.13+.08*rnd(i*4.1+v))]}).sort((a,b)=>b[1]-a[1]);
   for(const[cx,cy,cr]of clumps)for(let n=0;n<130;n++){const a=rnd(n*1.3+cx)*6.283,r=Math.sqrt(rnd(n*2.9+cy))*cr,x=cx+Math.cos(a)*r,y=cy+Math.sin(a)*r;
    g.fillStyle=grey(.4-.17*x/(S*.4)-.22*(y-T*.44)/(T*.3)-.1*Math.sin(a)+.14*(rnd(n*9.1+cr)-.5));g.beginPath();g.ellipse(x,y,4+4*rnd(n),3+3*rnd(n*3),a,0,7);g.fill()}
   g.restore()}
  g.save();g.translate(S*7+S/2,0);g.fillStyle='#fff';g.fillRect(-4,6,8,T-6);g.fillStyle='#de7348';g.beginPath();g.moveTo(4,10);g.quadraticCurveTo(60,0,122,66);g.quadraticCurveTo(60,104,4,150);g.fill();g.restore(); // the flag
  return c}
 const TINTS=[[38,58,40],[46,68,40],[58,80,42],[74,94,48],[92,106,56],[104,88,56]];
 // Points every 8 m along the hole, to find the trees that would stand in front of it.
 const walk=(h,s)=>{const l=h.line.map(p=>[(p[0]-s.w)*s.kx,(s.n-p[1])*s.ky]),o=[];for(let i=1;i<l.length;i++){const[A,B]=[l[i-1],l[i]],n=Math.ceil(Math.hypot(B[0]-A[0],B[1]-A[1])/8);for(let k=0;k<=n;k++)o.push([A[0]+(B[0]-A[0])*k/n,A[1]+(B[1]-A[1])*k/n])}return o};
 const thin=(t,w,f)=>{const reach=t.tall*2+24;let a=1;for(const p of w.line){const x=p[0]-t.x,y=p[1]-t.y,deep=x*f[0]+y*f[1],side=Math.abs(-x*f[1]+y*f[0]);if(deep>-4&&deep<reach&&side<t.half+9)a=Math.min(a,.3+.7*ease((deep-reach*.6)/(reach*.4)))}return a};
 function plant(r,bearing,h,s){
  const n=r.upright.length/4,T=[];
  for(let i=0;i<n;i++){const[x,y,t,ti]=r.upright.slice(i*4,i*4+4),con=ti<2||(ti===2&&t>13),q=rnd(x*3.1+y*1.7),k=.88+.3*rnd(x+y*5.3),c=TINTS[ti];
   const rad=Math.min(6.2,1.7+t*.16)*1.2;T.push({x,y,z:at(s,x,y),tall:t*.8,half:con?Math.min(rad*1.1,t*.25):Math.max(rad,t*.32)*1.05,slot:con?Math.floor(q*4):4+Math.floor(q*3),c:c.map((p,j)=>p*k*(j===1?1:.96)/255*2.5),clear:1})}
  const gx=(h.green[0]-s.w)*s.kx,gy=(s.n-h.green[1])*s.ky;T.push({x:gx,y:gy,z:at(s,gx,gy),tall:26,half:6.5,slot:7,c:[1,1,1],clear:2});
  shown={T,n:T.length,line:walk(h,s),sun:r.sun*RAD+bearing*RAD,order:null,o:maplibregl.MercatorCoordinate.fromLngLat([s.w,s.n]),u:maplibregl.MercatorCoordinate.fromLngLat([s.w+1000/s.kx,s.n]).x-maplibregl.MercatorCoordinate.fromLngLat([s.w,s.n]).x};
  shown.u/=1000;shown.data=null;map.triggerRepaint()}
 const VS=`attribute vec2 q;attribute vec3 p;attribute vec4 s;attribute vec3 c;uniform mat4 m;uniform vec3 R,U,L;uniform float ex,grow,mid;varying vec2 v;varying vec3 col;varying float fl;
 void main(){vec3 g=vec3(p.xy,p.z*ex-.4-mid);vec3 w=g+R*q.x*s.y*mix(.6,1.,grow)+U*q.y*s.x*grow;gl_Position=m*vec4(w,1.);float side=s.w>1.5?1.:L.x;v=vec2((s.z+.5+q.x*side*.5)/8.,1.-q.y);col=c;fl=min(1.,s.w);}`;
 const FS=`precision mediump float;uniform sampler2D t;varying vec2 v;varying vec3 col;varying float fl;void main(){vec4 x=texture2D(t,v);if(x.a<.04)discard;gl_FragColor=vec4(x.rgb*col,x.a)*fl;}`;
 const wood={id:'wood',type:'custom',renderingMode:'3d',
  onAdd(_,gl){if(!gl.drawArraysInstanced)return; // an old device: no trees
   const sh=(k,t)=>{const o=gl.createShader(k);gl.shaderSource(o,t);gl.compileShader(o);if(!gl.getShaderParameter(o,gl.COMPILE_STATUS))console.error(gl.getShaderInfoLog(o));return o};
   const p=this.p=gl.createProgram();gl.attachShader(p,sh(gl.VERTEX_SHADER,VS));gl.attachShader(p,sh(gl.FRAGMENT_SHADER,FS));gl.linkProgram(p);
   this.a=Object.fromEntries(['q','p','s','c'].map(k=>[k,gl.getAttribLocation(p,k)]));this.u=Object.fromEntries(['m','R','U','L','ex','grow','mid','t'].map(k=>[k,gl.getUniformLocation(p,k)]));
   this.quad=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,this.quad);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,0,1,0,-1,1,1,1]),gl.STATIC_DRAW);this.buf=gl.createBuffer();
   this.tex=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,this.tex);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,false);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,atlas());gl.generateMipmap(gl.TEXTURE_2D);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE)},
  render(gl,matrix){
   const w=shown,grow=share()*rise;if(!this.p||!w||grow<.02||!map.terrain)return;
   const b=map.getBearing()*RAD,pit=map.getPitch()*RAD,{o,u}=w,M=matrix;
   // positions are metres east, south and up from the corner of the course
   const m=new Float32Array(16);for(let r=0;r<4;r++){m[r]=M[r]*u;m[4+r]=M[4+r]*u;m[8+r]=M[8+r]*u;m[12+r]=M[r]*o.x+M[4+r]*o.y+M[12+r]}
   if(!w.order||Math.abs(w.order-b)>.03||!w.data){w.order=b||1e-9;const f=[Math.sin(b),-Math.cos(b)];w.T.sort((p,q)=>(q.x-p.x)*f[0]+(q.y-p.y)*f[1]);
    const d=new Float32Array(w.n*10);w.T.forEach((t,i)=>d.set([t.x,t.y,t.z,t.tall,t.half,t.slot,t.clear===2?2:thin(t,w,f),...t.c],i*10));w.data=d;gl.bindBuffer(gl.ARRAY_BUFFER,this.buf);gl.bufferData(gl.ARRAY_BUFFER,d,gl.DYNAMIC_DRAW)}
   const lean=.45*Math.cos(pit),up=[Math.sin(b)*lean,-Math.cos(b)*lean,1]; // lean back a little when seen from higher up
   const lit=-(Math.cos(w.sun)*Math.cos(b)+Math.sin(w.sun)*Math.sin(b));
   if(gl.bindVertexArray)gl.bindVertexArray(null);
   gl.useProgram(this.p);gl.uniformMatrix4fv(this.u.m,false,m);gl.uniform3f(this.u.R,Math.cos(b),Math.sin(b),0);gl.uniform3f(this.u.U,...up);gl.uniform3f(this.u.L,lit>=0?1:-1,0,0);
   gl.uniform1f(this.u.ex,map.terrain.exaggeration);gl.uniform1f(this.u.grow,grow);gl.uniform1f(this.u.mid,map.transform.elevation);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,this.tex);gl.uniform1i(this.u.t,0);
   const A=this.a,at_=(k,n,s,o,d)=>{gl.enableVertexAttribArray(A[k]);gl.vertexAttribPointer(A[k],n,gl.FLOAT,false,s,o);gl.vertexAttribDivisor(A[k],d)};
   gl.bindBuffer(gl.ARRAY_BUFFER,this.quad);at_('q',2,0,0,0);gl.bindBuffer(gl.ARRAY_BUFFER,this.buf);at_('p',3,40,0,1);at_('s',4,40,12,1);at_('c',3,40,28,1);
   gl.enable(gl.DEPTH_TEST);gl.depthMask(false);gl.disable(gl.CULL_FACE);gl.disable(gl.STENCIL_TEST);gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
   gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,w.n);
   for(const k in A)gl.vertexAttribDivisor(A[k],0);gl.depthMask(true)}};

 // ---- keeping up with the map
 function refresh(){
  const ok=app.on();if(ok&&map.getMaxPitch()!==STEEPEST)map.setMaxPitch(STEEPEST);
  if(map.getLayer('tilt-art'))map.moveLayer('tilt-art','under-elev');paint();
  if(!ok){drop();for(const n of['photo','wide','elev'])peel(n);photoOf='';colorsOf=null;return}
  if(map.getPitch()>.5||wanted&&!app.green()){ground();photo();picture();colors()}else if(key&&key!==keyOf())drop();
 }
 const nextFrame=()=>{if(!app.on())return;if(!map.getLayer('wood')&&map.getLayer('under-elev'))map.addLayer(wood);refresh();lift()};
 map.on('pitch',nextFrame);
 map.on('pitchend',e=>{if(e.originalEvent&&app.on()&&!app.green())wanted=active()});
 map.on('moveend',()=>{
  if(map.terrain&&!map.isMoving())map._elevationFreeze=false; // the library leaves this on after a move, and the camera would then not follow the ground when its height changes
  if(map.terrain&&map.getPitch()<.5){map.setTerrain(null);lift()}
  if(!app.on()&&map.getPitch()<.5&&map.getMaxPitch())map.setMaxPitch(0); // only a hole with terrain can be tilted
  if(app.on()&&map.getPitch()>.5&&!map.terrain)ground();
  paint();setTimeout(()=>{if(!map.isMoving())settle()},30)});
 // Markers find their place on a move. The ground also shifts under them when its height changes or finer heights arrive, so tell them then too.
 let stood='',finer=false;const stand=()=>{const now=map.terrain?map.transform.elevation+','+map.terrain.exaggeration:'';if(now!==stood&&!map.isMoving()){stood=now;map.fire('move')}};
 map.on('render',stand);map.on('data',e=>{if(e.sourceId==='ground'&&e.tile)finer=true});
 map.on('idle',()=>{if(finer&&map.terrain){finer=false;map.fire('move')}}); // once for each batch: a move leads to another idle
 return{active,refresh,colors,read:()=>{read();paint();lift()},
  pitch:()=>{if(!app.on()||!wanted)return 0;nudges=2;return VIEW}, // for a move to a hole
  fly:()=>app.on()&&wanted&&map.getPitch()>30&&(nudges=2,fly()), // the same, when the ground is already there
  // Back to a view from before, exactly as it was. Its ground has to be there first, so that the camera ends at the right height.
  back:async v=>{nudges=0;map.stop();const h=app.hole();if(v.pitch>.5){await ground(true);if(app.hole()!==h||app.green())return}map.easeTo({...v,duration:still?0:1300,essential:true})},
  state:()=>({at:map.getCenter().toArray(),zoom:map.getZoom(),bearing:map.getBearing(),pitch:map.getPitch(),ground:!!map.terrain,height:map.terrain?.exaggeration??0,trees:shown?.n??0,moving:map.isMoving()})}; // for the site checks
};
