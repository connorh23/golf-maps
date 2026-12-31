// Accounts, handled by Clerk (https://clerk.com). The map works the same signed in or out.
// Paste the publishable key from https://dashboard.clerk.com/~/api-keys here. It starts with pk_ and is safe to publish. Never put the secret key (sk_) in this repository.
// While this is empty, or if Clerk can't be reached, the account row stays hidden.
const CLERK_KEY='pk_test_Y29ycmVjdC1odW1wYmFjay00NTE1LmNsZXJrLmFjY291bnRzLmRldiQ';

(async function begin(){
 if(!CLERK_KEY||tiers.trying)return;
 if(navigator.onLine===false){tiers.unreachable();addEventListener('online',begin,{once:true});return} // a saved course was opened without a signal
 const row=document.getElementById('account'),signIn=document.getElementById('sign-in'),user=document.getElementById('user');
 const appearance={variables:{colorPrimary:'var(--pick)',colorPrimaryForeground:'var(--onpick)',colorBackground:'var(--bg)',colorForeground:'var(--ink)',colorMutedForeground:'var(--soft)',colorNeutral:'var(--ink)',colorInput:'var(--bg)',colorInputForeground:'var(--ink)',fontFamily:'Archivo,system-ui,sans-serif',borderRadius:'2px'}};
 try{
  const host=atob(CLERK_KEY.split('_')[2]).replace(/\$$/,''); // the key holds the address of this app's Clerk server
  const load=(path,key)=>new Promise((done,fail)=>{const s=document.createElement('script');s.src=`https://${host}/npm/@clerk/${path}`;s.crossOrigin='anonymous';if(key)s.dataset.clerkPublishableKey=key;s.onload=done;s.onerror=()=>fail(Error(`${s.src} did not load`));document.head.append(s)});
  await Promise.all([load('ui@1/dist/ui.browser.js'),load('clerk-js@6/dist/clerk.browser.js',CLERK_KEY)]);
  await Clerk.load({ui:{ClerkUI:window.__internal_ClerkUICtor},appearance,afterSignOutUrl:location.pathname}); // without this Clerk goes to / after signing out, which is outside this site on GitHub Pages
 }catch(e){console.warn('Sign-in is not available.',e);tiers.unreachable();return}
 let shown=false;
 const openSignIn=()=>Clerk.openSignIn({withSignUp:true,fallbackRedirectUrl:location.href,signUpFallbackRedirectUrl:location.href}); // back to the same hole
 tiers.account={signIn:openSignIn,remove:()=>cloud?cloud.remove():Clerk.user.delete().then(()=>true),raw:async()=>cloud?cloud.everything():Clerk.user.unsafeMetadata,info:()=>({name:Clerk.user.fullName||'',email:Clerk.user.primaryEmailAddress?.emailAddress||'',since:Clerk.user.createdAt})};
 let now=null;
 // With a server, it says who has Pro and keeps the items.
 const enter=async who=>{
  if(now===who.id)return;now=who.id;let tier;
  try{tier=await cloud.tier()}catch(e){console.warn(e);tier=tiers.tier==='pro'?'pro':'free'}
  if(now===who.id){tiers.set(tier,who);if(cloud.waiting)tiers.late();accountSync.start(who.id,cloud.store)}
 };
 Clerk.addListener(({user:who})=>{
  signIn.hidden=!!who;user.hidden=!who;row.hidden=false;
  if(who&&!shown)Clerk.mountUserButton(user,{showName:true});
  if(!who&&shown)Clerk.unmountUserButton(user);
  shown=!!who;
  if(cloud&&who){enter(who);return}
  now=null;
  // Without a server, Clerk keeps the person's clubs, plans, settings and favorites as "unsafe metadata": only they can read it through this page, and they can change it, which is fine for their own data.
  if(who)accountSync.start(who.id,{read:async()=>{await Clerk.user.reload();return Clerk.user.unsafeMetadata},patch:changes=>Clerk.user.updateMetadata({unsafeMetadata:changes})});
  else accountSync.stop();
  if(who!==undefined)tiers.set(!who?'guest':who.publicMetadata?.pro===true?'pro':'free',who); // publicMetadata can't be changed from the browser, only in the Clerk dashboard. undefined: Clerk is still working it out
 });
 signIn.onclick=()=>tiers.signIn();
})();
