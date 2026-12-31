// The app's side of the server in server/. It is used only where the site has one: deploying to Cloudflare sets golfLimits.api. On GitHub Pages `cloud` is null, and Clerk keeps people's items.
const cloud=golfLimits.api?(()=>{
 // Back from a payment or billing page (?pro=welcome, cancelled or billing): return to the hole the player left, before app.js reads the address.
 const u=new URL(location.href),came=u.searchParams.get('pro');let paid=came==='welcome';
 if(came){u.searchParams.delete('pro');try{const b=JSON.parse(localStorage.getItem('back'));if(!u.hash&&typeof b==='string')u.hash=b;localStorage.removeItem('back')}catch{}history.replaceState(history.state,'',u)}
 const token=async()=>window.Clerk?.session?await Clerk.session.getToken():null;
 const call=async(method,path,body,key)=>{const t=key||await token();return fetch(golfLimits.api+path,{method,body,headers:t?{authorization:`Bearer ${t}`}:{}})};
 const must=async r=>{if(!r.ok)throw Object.assign(Error(`The account could not be reached (${r.status}).`),{status:r.status,code:(await r.json().catch(()=>({}))).error});return r.json()};
 return{
  came,info:null, // what the server last said: {pro, until, ended, billing}
  get waiting(){return paid}, // paid, and Pro is not on yet
  // 'pro' or 'free'. Coming back from a payment, the news can take a few seconds to arrive.
  async tier(tries=paid?8:1){
   for(let i=0;i<tries;i++){if(i)await new Promise(r=>setTimeout(r,1500));this.info=await must(await call('GET',paid?'me?paid=1':'me'));if(this.info.pro){paid=false;return'pro'}}
   return'free';
  },
  // What sync.js reads and writes. On a player's first visit, what Clerk held is copied across once.
  store:{limit:900000,
   async read(){
    const r=await call('GET','items');if(r.status!==404)return must(r);
    if((await r.json()).error!=='new-player')throw Error('The account service is missing.'); // never mistake a broken server for an empty account
    await must(await call('POST','items',JSON.stringify(Clerk.user.unsafeMetadata||{})));return must(await call('GET','items'));
   },
   patch:async changes=>must(await call('PATCH','items',JSON.stringify(changes)))},
  // For roundsync.js. save answers {rev}, or {error, round} when the account keeps something else.
  rounds:{read:async since=>must(await call('GET',`rounds?since=${since}`)),drop:async id=>must(await call('DELETE',`rounds/${id}`)),
   save:async(id,r)=>{const a=await call('PUT',`rounds/${id}`,JSON.stringify(r));return a.status===409||a.status===403?a.json():must(a)}},
  everything:async()=>must(await call('GET','data')),
  // The payments stop first, and nothing else happens if that fails. Then Clerk, because it can refuse. The token still proves who this was for a minute after that.
  async remove(){
   const t=await token();if(this.info?.billing!==false)await must(await call('POST','stop',null,t));
   try{await Clerk.user.delete()}catch(e){throw Object.assign(e,{stopped:!!this.info?.billing})}
   for(let i=0;i<3;i++)try{await must(await call('DELETE','data',null,t));return true}catch(e){console.warn(e);await new Promise(r=>setTimeout(r,1000))}
   return false},
  pay:async every=>(await must(await call('POST','checkout',JSON.stringify({every})))).url,
  billing:async()=>(await must(await call('POST','portal'))).url,
  endTrial:async()=>must(await call('POST','trial-end')),
  async file(path,more){await tiers.ready;const t=await token();return fetch(path,{...more,headers:t?{authorization:`Bearer ${t}`}:{}})}};
})():null;
