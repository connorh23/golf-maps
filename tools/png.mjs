// Reads and writes the height grids: 8-bit RGB PNG files without interlacing.
import {crc32,deflateSync,inflateSync} from 'node:zlib';
const SIGN=Buffer.from([137,80,78,71,13,10,26,10]);
const paeth=(a,b,c)=>{const p=a+b-c,x=Math.abs(p-a),y=Math.abs(p-b),z=Math.abs(p-c);return x<=y&&x<=z?a:y<=z?b:c};
export function readPng(file){ // {w, h, rgb}
  if(!file.subarray(0,8).equals(SIGN))throw Error('not a PNG file');
  let w,h;const parts=[];
  for(let i=8;i<file.length;){
    const n=file.readUInt32BE(i),type=file.toString('latin1',i+4,i+8),d=file.subarray(i+8,i+8+n);i+=n+12;
    if(type==='IHDR'){w=d.readUInt32BE(0);h=d.readUInt32BE(4);if(d[8]!==8||d[9]!==2||d[12])throw Error('not an 8-bit RGB PNG file without interlacing')}
    else if(type==='IDAT')parts.push(d);
  }
  const raw=inflateSync(Buffer.concat(parts)),row=w*3,rgb=Buffer.alloc(row*h);
  for(let y=0;y<h;y++){
    const f=raw[y*(row+1)],from=y*(row+1)+1,o=y*row;
    for(let x=0;x<row;x++){
      const a=x>2?rgb[o+x-3]:0,b=y?rgb[o+x-row]:0,c=x>2&&y?rgb[o+x-row-3]:0;
      rgb[o+x]=raw[from+x]+(f===0?0:f===1?a:f===2?b:f===3?(a+b)>>1:paeth(a,b,c));
    }
  }
  return{w,h,rgb};
}
export function writePng({w,h,rgb}){
  const row=w*3,raw=Buffer.alloc((row+1)*h),tries=[1,2,4].map(f=>({f,line:Buffer.alloc(row)}));
  for(let y=0;y<h;y++){
    const o=y*row;let best;
    for(const t of tries){ // the filter that leaves the smallest numbers packs best
      let sum=0;
      for(let x=0;x<row;x++){
        const a=x>2?rgb[o+x-3]:0,b=y?rgb[o+x-row]:0,c=x>2&&y?rgb[o+x-row-3]:0;
        const v=(rgb[o+x]-(t.f===1?a:t.f===2?b:paeth(a,b,c)))&255;t.line[x]=v;sum+=v<128?v:256-v;
      }
      if(!best||sum<best.sum)best={sum,...t};
    }
    raw[y*(row+1)]=best.f;best.line.copy(raw,y*(row+1)+1);
  }
  const chunk=(type,d)=>{const b=Buffer.alloc(d.length+12);b.writeUInt32BE(d.length,0);b.write(type,4,'latin1');d.copy(b,8);b.writeUInt32BE(crc32(b.subarray(4,8+d.length)),8+d.length);return b};
  const head=Buffer.alloc(13);head.writeUInt32BE(w,0);head.writeUInt32BE(h,4);head[8]=8;head[9]=2;
  return Buffer.concat([SIGN,chunk('IHDR',head),chunk('IDAT',deflateSync(raw,{level:9})),chunk('IEND',Buffer.alloc(0))]);
}
