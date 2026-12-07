import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,load,step} from '../web/engine.mjs';
import {executeCommand} from '../web/application/commands.mjs';
import {initializeDomestic,planDomestic,advanceDomestic,validateDomestic,hasPreparedMeal} from '../web/domain/domestic.mjs';
import {availableQuantity} from '../web/domain/inventory.mjs';
import {runScenario} from '../web/debug/core.mjs';
const lab=(hour=0)=>({...initial('basic'),hour,place:'home',domestic:initializeDomestic(hour)});
const command=(s,c)=>{const r=executeCommand(s,c);assert.ok(r.ok,r.code+': '+r.error);return r;};
const cook=(quantity=4)=>({type:'domestic.cook',recipe:'rice-vegetables',quantity});
const eat={type:'domestic.eat'};
const count=(s,p)=>availableQuantity(s.domestic.pantry,p,s.hour);
function stocked(hour=0,quantity=4){
 let d=initializeDomestic(hour);
 for(const product of ['rice','vegetables']){
  d=planDomestic(d,{type:'domestic.buy',product,quantity},hour,'work').domestic;
  d=planDomestic(d,{type:'domestic.store',product,quantity},hour,'home').domestic;
 }
 return {...lab(hour),domestic:d};
}
test('batch transforms exact raw units into prepared meals and reconciles trace',()=>{
 const s=stocked(),before=structuredClone(s),r=command(s,cook());
 assert.deepEqual(s,before);assert.equal(r.state.hour,1);assert.equal(count(r.state,'rice'),0);assert.equal(count(r.state,'vegetables'),0);
 assert.equal(count(r.state,'meal'),4);assert.equal(r.state.domestic.cooked,4);assert.equal(r.state.domestic.eaten,0);
 assert.equal(r.state.moneyCents,s.moneyCents);assert.deepEqual(r.trace[0].moneyLedger,[]);
 const receipt=r.trace[0].inventoryLedger[0];assert.equal(receipt.kind,'cook');assert.equal(receipt.output.quantity,4);assert.deepEqual(receipt.inputs.map(x=>x.quantity),[4,4]);
 assert.ok(validateDomestic(r.state.domestic,1));
});
test('failed batch is atomic when second ingredient is absent',()=>{
 const s=lab();let d=s.domestic;d=planDomestic(d,{type:'domestic.buy',product:'rice',quantity:4},0,'work').domestic;
 s.domestic=planDomestic(d,{type:'domestic.store',product:'rice',quantity:4},0,'home').domestic;
 const before=structuredClone(s),r=executeCommand(s,cook());assert.equal(r.code,'INSUFFICIENT_STOCK');assert.equal(r.state,s);assert.deepEqual(s,before);assert.equal(count(s,'rice'),4);
});
test('invalid recipes, batches, wrong locations and disabled mode fail closed',()=>{
 const s=stocked();
 for(const [state,c,code] of [[s,{...cook(),recipe:'unknown'},'UNKNOWN_RECIPE'],[s,cook(0),'INVALID_BATCH'],[s,cook(5),'INVALID_BATCH'],[s,cook(1.2),'INVALID_BATCH'],[{...s,place:'work'},cook(),'WRONG_LOCATION'],[initial(),cook(),'DOMESTIC_DISABLED'],[s,{...eat,quantity:2},'INVALID_QUANTITY']]){
  const r=executeCommand(state,c);assert.equal(r.code,code);assert.equal(r.state,state);
 }
});
test('eating consumes one actual portion even in debt without duplicate food charge',()=>{
 const s=command(stocked(),cook()).state;s.moneyCents='-200';s.satiety=10;
 const r=command(s,eat);assert.equal(count(r.state,'meal'),3);assert.equal(r.state.domestic.eaten,1);assert.equal(r.state.moneyCents,'-200');
 assert.equal(r.state.satiety,55);assert.equal(r.state.hour,s.hour+1);assert.deepEqual(r.trace[0].moneyLedger,[]);assert.equal(r.trace[0].inventoryLedger[0].kind,'consume');
});
test('empty pantry rejects explicit eating and planned eating falls back without food or payment',()=>{
 const s=lab();s.satiety=10;
 assert.equal(executeCommand(s,eat).code,'INSUFFICIENT_STOCK');
 const r=command(s,{type:'activity',id:'eat'});assert.equal(r.state.last.actual,'rest');assert.equal(r.state.satiety,7);
 assert.equal(r.state.moneyCents,s.moneyCents);assert.equal(r.state.domestic.eaten,0);assert.deepEqual(r.trace[0].inventoryLedger,[]);
});
test('scheduled and urgent-care eating use the same physical portions and ledger',()=>{
 const s=command(stocked(),cook()).state;s.moneyCents='0';s.satiety=10;s.hydration=85;s.energy=85;
 const scheduled=command(s,{type:'activity',id:'eat'});assert.equal(scheduled.state.last.actual,'eat');assert.equal(count(scheduled.state,'meal'),3);
 assert.equal(scheduled.trace[0].inventoryLedger[0].kind,'consume');assert.equal(scheduled.state.moneyCents,'0');
 const urgent=command(s,{type:'activity',id:'work'});assert.equal(urgent.state.last.actual,'eat');assert.equal(urgent.state.last.planned,'work');assert.equal(count(urgent.state,'meal'),3);
});
test('travel to prepared meal does not consume it before arrival',()=>{
 const s=command(stocked(),cook()).state;s.place='work';const r=command(s,{type:'activity',id:'eat'});
 assert.equal(r.state.place,'home');assert.equal(r.state.last.actual,'travel');assert.equal(count(r.state,'meal'),4);assert.deepEqual(r.trace[0].inventoryLedger,[]);
});
test('midnight eating charges housing only and applies one elapsed hour',()=>{
 let s=command(stocked(22),cook()).state;assert.equal(s.hour,23);
 const r=command(s,eat);assert.equal(r.state.hour,24);assert.equal(r.state.moneyCents,'43800');
 assert.deepEqual(r.trace[0].moneyLedger.map(x=>x.deltaCents),['-1200']);assert.equal(count(r.state,'meal'),3);
});
test('prepared meals expire at 48 hours and cannot be consumed or re-cooked',()=>{
 let s=command(stocked(),cook()).state;
 for(let h=2;h<=48;h++){s={...s,hour:h,domestic:advanceDomestic(s.domestic,h).domestic};}
 assert.equal(count(s,'meal'),0);assert.equal(s.domestic.discarded.meal,4);assert.equal(hasPreparedMeal(s.domestic,48),false);
 assert.equal(executeCommand(s,eat).code,'INSUFFICIENT_STOCK');assert.equal(executeCommand(s,cook()).code,'INSUFFICIENT_STOCK');
});
test('v5 active laboratory migration preserves inventory, wallet and clock, no free stock',()=>{
 const s=stocked(17),{cooked,eaten,...oldDomestic}=s.domestic;
 const r=load(JSON.stringify({...s,version:5,domestic:oldDomestic}));assert.deepEqual(r,s);assert.equal(r.version,6);
 assert.throws(()=>load(JSON.stringify({...s,version:5})));
 assert.throws(()=>load(JSON.stringify({...s,domestic:{...s.domestic,cooked:1}})));
 assert.deepEqual(load(JSON.stringify(r)),r);
});
test('debug buy store cook eat and snapshot continuation are deterministic',()=>{
 const cmds=['scenario.load domestic','player.teleport work','domestic.buy rice 4','domestic.buy vegetables 4','player.teleport home','domestic.store rice 4','domestic.store vegetables 4','domestic.cook rice-vegetables 4','domestic.eat'];
 const a=runScenario(cmds),b=runScenario(cmds);assert.ok(a.ok,JSON.stringify(a.results));assert.deepEqual(a,b);assert.equal(count(a.state,'meal'),3);
 assert.equal(a.state.moneyCents,'44120');assert.equal(a.state.domestic.eaten,1);assert.deepEqual(load(JSON.stringify(a.state)),a.state);
});
test('dormant normal gameplay unchanged and active lab week never creates food',()=>{
 const normal=initial('basic'),n=command(normal,{type:'activity',id:'eat'});assert.equal(n.state.moneyCents,'44700');
 let s=command(stocked(),cook()).state;
 const a=command(s,{type:'advance',hours:168}),b=command(load(JSON.stringify(s)),{type:'advance',hours:168});
 assert.deepEqual(a,b);assert.equal(a.state.domestic.cooked,4);assert.equal(a.state.domestic.eaten+a.state.domestic.discarded.meal,4);
 assert.ok(validateDomestic(a.state.domestic,a.state.hour));
});
