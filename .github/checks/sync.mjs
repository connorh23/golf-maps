// Runs sync.js in pretend browsers that share one pretend account, and checks that nothing is lost or brought back.
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {isDeepStrictEqual as same} from 'node:util';

const code=readFileSync(new URL('../../sync.js',import.meta.url),'utf8');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const clean=(o,p)=>{for(const[k,v]of Object.entries(p))if(v===null)delete o[k];else if(typeof v==='object')o[k]=clean(o[k]??{},v);else o[k]=v;return o}; // how Clerk merges
function account(max=8192){
  const a={data:{},writes:0,read:async()=>structuredClone(a.data),patch:async p=>{
    const next=clean(structuredClone(a.data),JSON.parse(JSON.stringify(p)));
    if(JSON.stringify(next).length>max)throw Object.assign(Error('full'),{errors:[{code:'form_param_exceeds_allowed_size'}]});
    a.data=next;a.writes++}};
  return a;
}
function browser(){
  const kept=new Map(),notes=[],heard={};
  const localStorage={getItem:k=>kept.has(k)?kept.get(k):null,setItem:(k,v)=>void kept.set(k,String(v)),removeItem:k=>void kept.delete(k)};
  const box={localStorage,TextEncoder,setTimeout,clearTimeout,console:{warn(){}},document:{addEventListener(){},hidden:false},addEventListener:(t,f)=>{heard[t]=f},CustomEvent:class{constructor(type,o){this.type=type;this.detail=o?.detail}},dispatchEvent:e=>{if(e.type==='account-note')notes.push(e.detail.text)}};
  box.window=box;vm.runInNewContext(code,box);
  const b={notes,click:()=>heard.click(),start:(id,store)=>box.accountSync.start(id,store),stop:()=>box.accountSync.stop(),clear:()=>box.accountSync.clear(),get:k=>JSON.parse(kept.get(k)??'null'),set:(k,v)=>kept.set(k,JSON.stringify(v)),
    async sync(id,store){box.accountSync.stop();box.accountSync.start(id,store);await wait(15);box.accountSync.stop()}};
  return b;
}
const plan=(note,at=1.7e12,more={})=>({...more,tee:[-122.123456,47.654321],drive:[-122.1251,47.6532],green:[-122.1277,47.6519],note,at});
const bag=d=>Array.from({length:13},(_,i)=>({club:i?`${i} iron`:'Driver',yds:d-i*10}));

export async function syncProblems(){
  const bad=[],is=(what,got,want)=>{if(!same(JSON.parse(JSON.stringify(got??null)),want))bad.push(`sync.js: ${what}: got ${JSON.stringify(got)?.slice(0,200)}`)};
  let store=account(),A=browser(),B=browser();
  A.set('bag',bag(260));A.set('plans',{'x/0/1':plan('Aim left; "carry" the bunker\nthen lay up'),'x/0/2':plan('é & <b>',1.7e12,{shape:{aim:1.5}})});A.set('favorites',{x:{on:true,at:1},'y/0/3':{on:false,at:1}});A.set('rendering',0);
  await A.sync('u1',store);await B.sync('u1',store);
  is('a second device gets the plans',B.get('plans'),A.get('plans'));
  is('a second device gets the clubs',B.get('bag'),bag(260));
  is('a second device gets the settings',B.get('rendering'),0);
  is('a second device gets the favorites',Object.keys(B.get('favorites')),['x']);

  const {'x/0/1':_,...rest}=B.get('plans');B.set('plans',rest);await B.sync('u1',store);
  A.set('plans',{...A.get('plans'),'x/0/3':plan('new')});await A.sync('u1',store);await B.sync('u1',store);
  is('a deleted plan stays deleted and a new one arrives',Object.keys(A.get('plans')).sort(),['x/0/2','x/0/3']);
  is('both devices agree',B.get('plans'),A.get('plans'));

  A.set('plans',{...A.get('plans'),'x/0/3':plan('older',1.8e12)});B.set('plans',{...B.get('plans'),'x/0/3':plan('newer',1.9e12)});
  await B.sync('u1',store);await A.sync('u1',store);await B.sync('u1',store);
  is('the newer of two edits wins',[A,B].map(b=>b.get('plans')['x/0/3'].note),['newer','newer']);

  const C=browser();C.set('plans',{'x/0/9':plan('made before signing in')});await C.sync('u1',store);
  is('plans made before the first sign-in are kept',Object.keys(C.get('plans')).sort(),['x/0/2','x/0/3','x/0/9']);
  const other=account();C.set('plans',{...C.get('plans'),'x/0/4':plan('not saved yet')});await C.sync('u2',other);
  is("one person's plans do not go into another's account",other.data.plan&&Object.keys(other.data.plan.x),['0/4']);

  const writes=store.writes;await A.sync('u1',store);await A.sync('u1',store);
  is('nothing is sent when nothing changed',store.writes-writes,0);
  store.data.plan.x['0/8']='from a later version';await A.sync('u1',store);await A.sync('u1',store);
  is('an item this version cannot read is left alone',store.data.plan.x['0/8'],'from a later version');

  const saved=structuredClone(store.data);A.clear();await A.sync('u1',store);
  is('emptying a browser and signing in again deletes nothing from the account',store.data,saved);
  is('and brings everything back',A.get('plans')?.['x/0/3'].note,'newer');

  // Saved while a sync is still sending: the plan goes out with the next one, without waiting for another change.
  const slow=account(),quick=slow.patch,E=browser();slow.patch=async p=>{await wait(40);await quick(p)};
  E.set('rendering',1);E.start('u4',slow);await wait(15);E.set('plans',{'x/0/1':plan('saved during a sync')});E.click();await wait(1500);E.stop();
  is('a plan saved during a sync reaches the account',Object.keys(slow.data.plan?.x??{}),['0/1']);

  for(const max of[8192,7000]){
    const full=account(max),D=browser(),many={};for(let i=1;i<=120;i++)many[`the-golf-club-at-newcastle/0/${i}`]=plan('n'.repeat(80),1.7e12+i*1000);
    D.set('plans',many);D.set('bag',bag(250));await D.sync('u3',full);await wait(10);
    const n=Object.keys(full.data.plan?.['the-golf-club-at-newcastle']??{}).length;
    is(`a full account (${max}) keeps clubs`,!!full.data.bag,true);
    is(`a full account (${max}) holds many plans`,n>40&&n<120,true);
    is(`a full account (${max}) leaves every plan in the browser`,Object.keys(D.get('plans')).length,120);
    is(`a full account (${max}) tells the player`,/full/.test(D.notes.at(-2)),true);
    if(max===8192)syncProblems.holds=n;
  }
  return bad;
}
