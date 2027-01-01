// Averages over the rounds in My rounds: scores, putts, greens, fairways and how far each club goes. Part of Pro. Loads with rounds.js.
{
const mean=l=>l.reduce((a,b)=>a+b,0)/l.length,middle=l=>{const s=[...l].sort((a,b)=>a-b),i=s.length>>1;return s.length%2?s[i]:(s[i-1]+s[i])/2};
const FEW=3; // a club with fewer shots than this has no distance yet
// The sums. rounds: finished ones. result(r): {score,typed,played}. yards(a,b). Every figure comes with how much it rests on.
function work(rounds,result,yards){
 const holes=rounds.flatMap(r=>r.holes).filter(h=>h.score!=null),scored=[18,9].map(n=>{const l=rounds.filter(r=>r.holes.length===n).map(result).filter(s=>s.score&&(s.typed||s.played===n)).map(s=>s.score);return{holes:n,n:l.length,value:l.length?mean(l):null,best:l.length?Math.min(...l):null}});
 const putts=holes.filter(h=>h.putts!=null),greens=putts.filter(h=>h.par),pars=[3,4,5].map(par=>{const l=holes.filter(h=>h.par===par);return{par,n:l.length,value:l.length?mean(l.map(h=>h.score)):null}});
 // A green is hit when two putts from there make par. A fairway when the tee shot on a par 4 or 5 came to rest on it, or on the green. A tee shot that was hit again missed.
 const hit=greens.filter(h=>h.score-h.putts<=h.par-2).length,tee=[];
 for(const h of rounds.flatMap(r=>r.holes))if(h.par>3&&h.shots.length&&!(h.shots[0].guess||h.shots[1]?.guess)){const to=h.shots[1];if(to?to.lie:h.end)tee.push(!to||to.lie==='fairway'||to.lie==='green')}
 // Clubs: from the shots with a club that the player picked. Not out of sand or trees, and not on holes with a penalty, where the next shot may be from a drop.
 const by=new Map();
 for(const h of rounds.flatMap(r=>r.holes))if(!h.pen)h.shots.forEach((s,k)=>{const next=h.shots[k+1],to=next?.at||h.end;if(!s.club||s.guess||s.guessClub||next?.guess||!to||['bunker','trees','green'].includes(s.lie))return;const d=yards(s.at,to);if(d<1)return;if(!by.has(s.club))by.set(s.club,[]);by.get(s.club).push(d)});
 // Chips would pull a club down, so shots under 60% of its usual long one are left out. The middle one counts, not the average, so that a topped ball changes little.
 const clubs=[...by].map(([club,l])=>{const long=[...l].sort((a,b)=>b-a)[Math.floor(l.length/4)],full=l.filter(d=>d>=long*.6);return{club,n:full.length,value:full.length>=FEW?Math.round(middle(full)):null,longest:Math.round(Math.max(...l))}}).sort((a,b)=>(b.value??b.longest)-(a.value??a.longest));
 return{scored,pars,putts:{n:putts.length,value:putts.length?mean(putts.map(h=>h.putts))*18:null,three:putts.filter(h=>h.putts>2).length},greens:{n:greens.length,hit},fairways:{n:tee.length,hit:tee.filter(Boolean).length},clubs};
}
let last=0; // how many of the latest rounds count, 0 for all
async function open(){
 const{el,button,show,list,rounds:all}=golfRounds.kit;let rounds;
 try{rounds=(await all()).filter(r=>r.done!==false)}catch(e){console.warn(e);return list()}
 rounds.sort((a,b)=>b.played.localeCompare(a.played)||b.at-a.at);
 const some=last?rounds.slice(0,last):rounds,w=work(some,golfRounds.result,golfApp.yards),one=v=>v.toFixed(1),many=(n,name)=>`${n} ${n===1?name:name+'s'}`,share=x=>Math.round(x.hit/x.n*100)+'%';
 const big=(value,name,text)=>el('div',{},el('b',{className:'num',textContent:value}),el('span',{textContent:name}),el('small',{textContent:text}));
 const figures=[...w.scored.filter(s=>s.n).map(s=>big(one(s.value),`Score, ${s.holes} holes`,`${many(s.n,'round')}, best ${s.best}`)),...(w.putts.n?[big(one(w.putts.value),'Putts in 18 holes',`${many(w.putts.n,'hole')}, ${w.putts.three} with 3 or more`)]:[]),
  ...(w.greens.n?[big(share(w.greens),'Greens hit',`${w.greens.hit} of ${w.greens.n}, with two putts left for par`)]:[]),...(w.fairways.n?[big(share(w.fairways),'Fairways hit',`${w.fairways.hit} of ${w.fairways.n}, on par 4s and 5s`)]:[])];
 const pars=w.pars.filter(p=>p.n),ways=[[0,'All rounds'],[20,'Last 20'],[5,'Last 5']].filter(([n])=>!n||rounds.length>n),bag=new Map(golfApp.log.bag().map(c=>[c.club,c.yds]));
 const pick=el('div',{className:'seg'},...ways.map(([n,textContent])=>{const b=el('button',{type:'button',textContent,onclick:()=>{last=n;open()}});b.setAttribute('aria-pressed',n===last);return b}));pick.setAttribute('role','group');pick.setAttribute('aria-label','Rounds that count');
 const table=(heads,rows)=>el('table',{className:'plain'},el('thead',{},el('tr',{},...heads.map(t=>el('th',{scope:'col',textContent:t})))),el('tbody',{},...rows.map(([a,...l])=>el('tr',{},el('th',{scope:'row'},a),...l.map(t=>el('td',{className:'num',textContent:t}))))));
 const body=[...(ways.length>1?[pick]:[]),figures.length?el('div',{className:'figures'},...figures):el('p',{textContent:'Averages show here once a round has a score.'}),
  ...(pars.length?[el('h3',{textContent:'Score by par'}),table(['Holes','Average','Played'],pars.map(p=>[`Par ${p.par}`,p.value.toFixed(2),p.n]))]:[]),
  el('h3',{textContent:'How far your clubs go'}),...(w.clubs.length?[table(['Club','Usual','Longest','In your bag'],w.clubs.map(c=>[el('button',{type:'button',className:'link',textContent:c.club,onclick:()=>golfClubs.open(c.club)}),c.value===null?`${c.n} of ${FEW} shots`:c.value,c.longest,bag.get(c.club)??'\u2013'])),el('p',{className:'soft',textContent:'Yards along the map, from shots with a club. Usual is the middle one of the full shots. Shots from sand and trees and holes with penalties are left out.'})]:[el('p',{className:'soft',textContent:`Pick the club of your shots on the map. After ${FEW} shots with a club, its distance shows here.`})])];
 show('Averages',[el('div',{className:'handicap'},...body)],[button('Your clubs',()=>golfClubs.open()),button('Back',list,'main')]);
}
globalThis.golfStats={open,work};
}
