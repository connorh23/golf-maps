// The app's side of the server in server/. It is used only where the site has one: deploying to Cloudflare sets golfLimits.api. On GitHub Pages `cloud` is null, and Clerk keeps people's items.
const cloud=golfLimits.api?(()=>{
 const token=async()=>window.Clerk?.session?await Clerk.session.getToken():null;
 const call=async(method,path,body,key)=>{const t=key||await token();return fetch(golfLimits.api+path,{method,body,headers:t?{authorization:`Bearer ${t}`}:{}})};
 const must=async r=>{if(!r.ok)throw Error(`The account could not be reached (${r.status}).`);return r.json()};
 return{
  // 'pro' or 'free'. Coming back from a payment, the news can take a few seconds to arrive.
  async tier(){
   const u=new URL(location.href),paid=u.searchParams.get('pro')==='welcome';let pro=false;
   for(let i=0;i<(paid?8:1);i++){if(i)await new Promise(r=>setTimeout(r,1500));pro=(await must(await call('GET','me'))).pro;if(pro)break}
   if(paid){u.searchParams.delete('pro');history.replaceState(history.state,'',u)}
   return pro?'pro':'free';
  },
  // What sync.js reads and writes. On a player's first visit, what Clerk held is copied across once.
  store:{limit:900000,
   async read(){
    const r=await call('GET','items');if(r.status!==404)return must(r);
    if((await r.json()).error!=='new-player')throw Error('The account service is missing.'); // never mistake a broken server for an empty account
    await must(await call('POST','items',JSON.stringify(Clerk.user.unsafeMetadata||{})));return must(await call('GET','items'));
   },
   patch:async changes=>must(await call('PATCH','items',JSON.stringify(changes)))},
  everything:async()=>must(await call('GET','data')),
  // Clerk goes first, because it can refuse. The token still proves who this was for a minute after that.
  async remove(){const t=await token();await Clerk.user.delete();for(let i=0;i<3;i++)try{await must(await call('DELETE','data',null,t));return}catch(e){console.warn(e);await new Promise(r=>setTimeout(r,1000))}},
  pay:async()=>(await must(await call('POST','checkout'))).url,
  async file(path){await tiers.ready;const t=await token();return fetch(path,{headers:t?{authorization:`Bearer ${t}`}:{}})}};
})():null;
