import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,load} from '../web/engine.mjs';
import {initializeDomestic,planDomestic,advanceDomestic} from '../web/domain/domestic.mjs';
import {planProvision,executeProvision} from '../web/application/provisioning.mjs';
import {executeCommand} from '../web/application/commands.mjs';
import {availableQuantity} from '../web/domain/inventory.mjs';
const lab=(hour=0)=>({...initial('basic'),hour,domestic:initializeDomestic(hour)});
const count=(s,p)=>availableQuantity(s.domestic.pantry,p,s.hour);
test('empty pantry plans purchase, transport, storage and cooking without mutation',()=>{
 const s=lab(),before=structuredClone(s),p=planProvision(s);
 assert.deepEqual(s,before);assert.equal(p.status,'PLANNED');assert.equal(p.purchaseCents,'440');
 assert.deepEqual(p.commands.map(c=>c.type),['move','domestic.buy','domestic.buy','move','domestic.store','domestic.store','domestic.cook']);
 assert.equal(p.projectedHours,7);assert.equal(p.projectedPortions,2);
});
test('execution matches ordinary commands and projected wallet',()=>{
 const s=lab(),r=executeProvision(s),p=r.plan;
 let manual=s;for(const c of p.commands){const m=executeCommand(manual,c);assert.ok(m.ok,m.code);manual=m.state;}
 assert.equal(r.status,'COMPLETED');assert.deepEqual(r.state,manual);assert.equal(count(r.state,'meal'),2);
 assert.equal(r.purchaseCents,p.purchaseCents);assert.equal(r.state.moneyCents,p.projectedBalanceCents);
 assert.deepEqual(load(JSON.stringify(r.state)),r.state);
});
test('budget and actual funds permit partial or no provision',()=>{
 for(const options of [{budgetCents:'220'},{budgetCents:'880'}]){
  const s={...lab(),moneyCents:'220'},r=executeProvision(s,options);
  assert.equal(r.status,'PARTIAL');assert.equal(r.purchaseCents,'220');assert.equal(count(r.state,'meal'),1);
 }
 const s={...lab(),moneyCents:'219'},r=executeProvision(s);
 assert.equal(r.status,'BLOCKED');assert.equal(r.state,s);assert.equal(r.purchaseCents,'0');
});
test('already prepared food avoids extra purchases and elapsed time',()=>{
 const first=executeProvision(lab()).state,r=executeProvision(first);
 assert.equal(r.status,'READY');assert.equal(r.state,first);assert.deepEqual(r.trace,[]);
});
test('existing raw inventory is reused with zero purchase allowance',()=>{
 let s=lab();for(const product of ['rice','vegetables']){
  s.domestic=planDomestic(s.domestic,{type:'domestic.buy',product,quantity:2},0,'work').domestic;
  s.domestic=planDomestic(s.domestic,{type:'domestic.store',product,quantity:2},0,'home').domestic;
 }
 const r=executeProvision(s,{budgetCents:'0'});
 assert.equal(r.status,'COMPLETED');assert.equal(r.purchaseCents,'0');assert.equal(r.state.hour,1);
});
test('midnight obligations included and projection deterministic after reload',()=>{
 const s=lab(22),r=executeProvision(s);
 assert.equal(r.status,'COMPLETED');assert.equal(r.state.moneyCents,'43360');
 assert.equal(r.state.moneyCents,r.plan.projectedBalanceCents);
 assert.deepEqual(r,executeProvision(load(JSON.stringify(s))));
});
test('disabled laboratory and invalid parameters fail closed',()=>{
 assert.equal(planProvision(initial()).reason,'DOMESTIC_DISABLED');
 for(const options of [{targetPortions:0},{targetPortions:5},{budgetCents:'-1'},{budgetCents:'1.2'}]){
  assert.throws(()=>planProvision(lab(),options));
 }
});
test('fresh plan accounts for stock expiring while travelling',()=>{
 let s=lab();
 s.domestic=planDomestic(s.domestic,{type:'domestic.buy',product:'vegetables',quantity:2},0,'work').domestic;
 s.domestic=planDomestic(s.domestic,{type:'domestic.store',product:'vegetables',quantity:2},0,'home').domestic;
 for(let i=0;i<70;i++){const hour=s.hour+1;s={...s,hour,domestic:advanceDomestic(s.domestic,hour).domestic};}
 const r=executeProvision(s);
 assert.equal(r.status,'COMPLETED');assert.equal(count(r.state,'meal'),2);assert.equal(r.purchaseCents,'440');
});
