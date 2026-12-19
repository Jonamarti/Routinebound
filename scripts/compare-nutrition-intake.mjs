import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
const root=process.argv[2]??'reports';
const days=Number(process.argv[3]??35);
const npcs=Number(process.argv[4]??100);
assert([100,500].includes(npcs)&&Number.isSafeInteger(days)&&days>0&&days<=90);
const map=['reserves','bank'];
const audit=(mode,aid)=>JSON.parse(readFileSync(root+'/'+mode+'-'+npcs+'-stress-'+aid+'.json','utf8'));
const sum=rows=>rows.reduce((n,x)=>n+x.portions,0);
const npc=r=>r.rows.filter(x=>x.actorId!=='p');
const player=r=>r.rows.find(x=>x.actorId==='p');
const summary={days,npcs,scope:npcs+' same NPCs plus Alex; all reserves on; only bank differs; no scripted Alex visits'};
let cohort=null;
for(const aid of map){
 const g=audit('granular',aid),h=audit('hybrid',aid);
 for(const r of [g,h]){
  assert.equal(r.sha,process.env.GITHUB_SHA);
  assert.equal(r.aid,aid);assert.equal(r.scenario,'stress');assert.equal(r.complete,true);
  assert.equal(r.days,days);assert.equal(r.npcs,npcs);assert.equal(r.intakeDays.length,days);
  assert.deepEqual(r.errors,[]);
  assert.equal('bank'===aid,!!r.final.bank);
 }
 assert.deepEqual(g.stressed,h.stressed);
 const economic=({saveBytes:_,...row})=>row;
 assert.deepEqual(g.daily.map(economic),h.daily.map(economic));
 assert.deepEqual(g.actors,h.actors);
 assert.deepEqual(g.intakeDays,h.intakeDays);
 const sameCohort={ids:Object.keys(g.actors),stressed:g.stressed,initial:g.daily[0].totalCashCents};
 if(cohort)assert.deepEqual(sameCohort,cohort);
 cohort=sameCohort;
 let totalNpc=0,totalPlayer=0;
 const perActor=new Map(), noMealDays=Object.fromEntries(cohort.ids.map(id=>[id,0]));
 for(const [i,d] of g.intakeDays.entries()){
  assert.equal(d.minute,(i+1)*1440);
  assert.deepEqual(d.rows.map(x=>x.actorId),cohort.ids);
  for(const entry of d.rows){
   assert.equal(entry.status,'observed');
   assert.equal(entry.from,i*1440);assert.equal(entry.toInclusive,d.minute);
   assert(Number.isSafeInteger(entry.portions)&&entry.portions>=0);
   if(entry.actorId==='p')assert.deepEqual(entry.recipePortions,{rice:entry.portions,vegetables:entry.portions});
   else assert.equal(entry.recipePortions,null);
   if(entry.portions===0)noMealDays[entry.actorId]++;
   perActor.set(entry.actorId,(perActor.get(entry.actorId)??0)+entry.portions);
  }
  totalNpc+=sum(npc(d));totalPlayer+=player(d).portions;
  assert.equal(totalNpc,g.daily[i+1].npcFood.consumed-g.daily[0].npcFood.consumed);
 }
 const vals=Object.values(noMealDays);
 summary[aid]={totalNpc,totalPlayer,npcMealsInStressedCohort:g.stressed.filter(id=>id!=='p').reduce((n,id)=>n+perActor.get(id),0),
  npcDaysWithoutMeals:vals.reduce((a,b)=>a+b,0)-noMealDays.p,
  playerDaysWithoutMeals:noMealDays.p,npcEverDayWithoutMeals:cohort.ids.filter(id=>id!=='p'&&noMealDays[id]>0).length,
  finalCriticalHunger:g.final.criticalHunger,bankVisits:g.final.bank?.visits??0,
  minimumSampledHealth:Math.min(...g.daily.map(d=>d.minHealth)),
  peakSampledNegativeBalances:Math.max(...g.daily.map(d=>d.negativeBalances)),
  daysAroundSalary:Object.fromEntries([30,31,32,58,59,60,89,90].filter(day=>day<=days).map(day=>{
   const d=g.daily[day];
   return [day,{criticalHunger:d.criticalHunger,zeroHealth:d.zeroHealth,negativeBalances:d.negativeBalances,
    totalPaidCents:d.totalPaidCents,openWagesCents:d.totalPendingCents,
    alexCashCents:d.player.cashCents,alexPendingCents:d.player.pendingCents}];
  }))};
}
writeFileSync(root+'/intake-summary.json',JSON.stringify(summary,null,2)+'\n');
console.log('NUTRITION_INTAKE_SUMMARY '+JSON.stringify(summary));
