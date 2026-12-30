// The free part of the terrain: contour lines and heights around a course's sample holes (`sample` in courses/<id>.json, holes of its first set).
// topo/<id>-sample.json holds the contour lines within 75 m of those holes. scene/<id>-sample.png is a grid of the same size as the full one,
// with the full heights within 75 m and, beyond that, only the broad shape of the land, so that the app can use either file without knowing which it has.
const NEAR=75,FADE=60,BLOCK=128; // metres
// Metres from a point to a hole's outline, 0 inside it. The outline (`fit`) is a convex shape around the hole.
function away(x,y,shape){
  let d=Infinity,inside=false;
  for(let i=0,j=shape.length-1;i<shape.length;j=i++){
    const[ax,ay]=shape[j],[bx,by]=shape[i],dx=bx-ax,dy=by-ay,t=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy||1)));
    d=Math.min(d,Math.hypot(x-ax-t*dx,y-ay-t*dy));
    if((ay>y)!==(by>y)&&x<(bx-ax)*(y-ay)/(by-ay)+ax)inside=!inside;
  }
  return inside?0:d;
}
const outlines=(course,scene)=>course.sets[0].holes.filter(h=>course.sample.includes(h.n)).map(h=>h.fit.map(([lon,lat])=>[(lon-scene.w)*scene.kx,(scene.n-lat)*scene.ky]));
export function sampleLines(course,scene,lines){
  const shapes=outlines(course,scene),out=[];
  for(const[ft,lon,lat,...steps]of lines){
    const pts=[[lon,lat]];for(let i=0;i<steps.length;i+=2)pts.push([pts.at(-1)[0]+steps[i],pts.at(-1)[1]+steps[i+1]]);
    const near=pts.map(([a,b])=>{const x=(a/1e6-scene.w)*scene.kx,y=(scene.n-b/1e6)*scene.ky;return shapes.some(s=>away(x,y,s)<=NEAR)});
    for(let i=0;i<pts.length;i++){
      if(!near[i])continue;let j=i;while(near[j+1])j++;
      if(j>i)out.push([ft,...pts[i],...pts.slice(i+1,j+1).flatMap((p,k)=>[p[0]-pts[i+k][0],p[1]-pts[i+k][1]])]);i=j;
    }
  }
  return'[\n'+out.map(l=>JSON.stringify(l)).join(',\n')+'\n]\n';
}
export function sampleHeights(course,scene,{w,h,rgb}){
  const z=new Uint16Array(w*h);for(let i=0;i<z.length;i++)z[i]=rgb[i*3]*256+rgb[i*3+1];
  const bw=Math.ceil(w/BLOCK),bh=Math.ceil(h/BLOCK),sum=new Float64Array(bw*bh),n=new Uint32Array(bw*bh);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const k=(y/BLOCK|0)*bw+(x/BLOCK|0);sum[k]+=z[y*w+x];n[k]++}
  const mean=(x,y)=>{const k=Math.min(bh-1,Math.max(0,y))*bw+Math.min(bw-1,Math.max(0,x));return sum[k]/n[k]};
  const broad=(x,y)=>{const u=(x+.5)/BLOCK-.5,v=(y+.5)/BLOCK-.5,i=Math.floor(u),j=Math.floor(v),a=u-i,b=v-j;
    return(mean(i,j)*(1-a)+mean(i+1,j)*a)*(1-b)+(mean(i,j+1)*(1-a)+mean(i+1,j+1)*a)*b};
  const shapes=outlines(course,scene).map(s=>({s,x0:Math.min(...s.map(p=>p[0]))-NEAR-FADE,x1:Math.max(...s.map(p=>p[0]))+NEAR+FADE,y0:Math.min(...s.map(p=>p[1]))-NEAR-FADE,y1:Math.max(...s.map(p=>p[1]))+NEAR+FADE}));
  const out=Buffer.alloc(w*h*3);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    let d=Infinity;for(const{s,x0,x1,y0,y1}of shapes)if(x>=x0&&x<=x1&&y>=y0&&y<=y1)d=Math.min(d,away(x+.5,y+.5,s));
    const i=y*w+x;let v=z[i];
    if(d>NEAR){const t=Math.min(1,(d-NEAR)/FADE),k=t*t*(3-2*t);v=v*(1-k)+broad(x,y)*k;v=k===1?Math.round(v/5)*5:Math.round(v)} // steps of 5 cm keep the file small
    out[i*3]=v>>8;out[i*3+1]=v&255;
  }
  return{w,h,rgb:out};
}
