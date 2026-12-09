import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,load,plannedAt} from '../web/engine.mjs';
import {executeCommand} from '../web/application/commands.mjs';
import {initializeDomestic,validateDomestic} from '../web/domain/domestic.mjs';
import {menuWeek} from '../web/domain/menu.mjs';
import {needKeys} from '../web/domain/needs.mjs';

function run(s,c,options){
 const r=executeCommand(s,c,options);assert.ok(r.ok,r.code+': '+r.error);return r;
}
function fixture(budgetCents,mode='automatic'){
 const s=initial('basic');s.domestic=initializeDomestic(0);
 return run(s,{type:'menu.configure',mode,budgetCents,dailyTargets:[2,2,2,2,2,3,3]}).state;
}
function inspect(start,hours){
 let s=start;let totalSpent=0n,weekSpent=0n,meals=0,missed=0,minHealth=s.health;
 for(let i=0;i<hours;i++){
  const before=s,planned=plannedAt(before),r=run(s,{type:'advance',hours:1});
  s=r.state;assert.equal(s.hour,before.hour+1);assert.equal(r.trace.length,1);
  assert.ok(validateDomestic(s.domestic,s.hour));
  const t=r.trace[0];
  const spend=t.moneyLedger.filter(e=>e.reason==='inventory.purchase').reduce((a,e)=>a-BigInt(e.deltaCents),0n);
  const delta=t.moneyLedger.reduce((a,e)=>a+BigInt(e.deltaCents),0n);
  assert.equal(BigInt(s.moneyCents)-BigInt(before.moneyCents),delta);
  weekSpent+=spend;totalSpent+=spend;
  assert.ok(weekSpent<=BigInt(before.domestic.menu.budgetCents));
  if(menuWeek(s.hour)!==menuWeek(before.hour))weekSpent=0n;
  assert.equal(BigInt(s.domestic.menu.spentCents),weekSpent);
  if(t.code==='AUTO_PROVISION')assert.ok(['rest','eat','study','train','social'].includes(planned));
  const consumed=s.domestic.eaten-before.domestic.eaten;
  assert.ok(consumed===0||consumed===1);meals+=consumed;
  if(planned==='eat'&&!consumed)missed++;
  for(const key of needKeys)assert.ok(Number.isFinite(s[key])&&s[key]>=0&&s[key]<=100);
  minHealth=Math.min(minHealth,s.health);
  if(i===167)s=load(JSON.stringify(s));
 }
 assert.equal(s.domestic.eaten-start.domestic.eaten,meals);
 return {state:s,metrics:{purchaseCents:totalSpent.toString(),meals,missedMealSlots:missed,minHealth,finalHealth:s.health,cooked:s.domestic.cooked,discardedMeals:s.domestic.discarded.meal}};
}
for(const budget of ['0','1100','4400','10000']){
 test('two weeks: routine, ledger and stock conservation with budget '+budget,t=>{
  const start=fixture(budget),r=inspect(start,336);
  const batch=run(start,{type:'advance',hours:336},{traceLimit:400});
  assert.equal(batch.traceCount,336);assert.deepEqual(batch.state,r.state);
  if(budget==='0'){assert.equal(r.metrics.purchaseCents,'0');assert.equal(r.metrics.meals,0);}
  if(budget==='4400'||budget==='10000'){assert.ok(r.metrics.meals>=14,JSON.stringify(r.metrics));assert.ok(r.metrics.finalHealth>0,JSON.stringify(r.metrics));}
  t.diagnostic(JSON.stringify(r.metrics));
 });
}
test('manual mode does not silently provision during two weeks',()=>{
 const r=inspect(fixture('4400','manual'),336);
 assert.equal(r.metrics.purchaseCents,'0');assert.equal(r.metrics.meals,0);
});
test('existing ordinary save remains unchanged by the menu feature over a week',()=>{
 const s=initial('basic'),a=run(s,{type:'advance',hours:168}).state;
 let b=s;for(let i=0;i<168;i++)b=run(b,{type:'advance',hours:1}).state;
 assert.deepEqual(a,b);assert.equal(a.domestic,null);
});
