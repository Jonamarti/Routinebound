import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,load,step} from '../web/engine.mjs';
import {executeCommand} from '../web/application/commands.mjs';
import {initializeDomestic,validateDomestic} from '../web/domain/domestic.mjs';
import {availableQuantity} from '../web/domain/inventory.mjs';
import {runScenario} from '../web/debug/core.mjs';
const lab=(hour=0,place='work',moneyCents='45000')=>({...initial('basic'),hour,place,moneyCents,domestic:initializeDomestic(hour)});
const buy=(s,quantity=4,product='rice')=>executeCommand(s,{type:'domestic.buy',product,quantity});
test('v4 migrates to dormant v5 and legacy meals unchanged',()=>{
 const s=initial(),{domestic,...old}=s;
 const t=load(JSON.stringify({...old,version:4}));assert.deepEqual(t,s);assert.equal(t.version,5);
 assert.equal(step(t,'eat').moneyCents,'44700');assert.equal(buy(t).code,'DOMESTIC_DISABLED');
 assert.throws(()=>load(JSON.stringify({...old,version:5})));
 assert.throws(()=>load(JSON.stringify({...s,version:4})));
});
test('exact purchase posts once and consumes one hour with inventory trace',()=>{
 const s=lab(),original=structuredClone(s);const r=buy(s);
 assert.ok(r.ok,r.error);assert.deepEqual(s,original);assert.equal(r.state.hour,1);
 assert.equal(r.state.moneyCents,'44660');assert.equal(r.state.last.actual,'domestic.buy');
 assert.equal(availableQuantity(r.state.domestic.bag,'rice',1),4);
 assert.equal(r.trace[0].moneyLedger[0].deltaCents,'-340');
 assert.equal(r.trace[0].inventoryLedger[0].kind,'purchase');
 assert.equal(r.trace[0].inventoryLedger[0].quantity,4);
 assert.deepEqual(load(JSON.stringify(r.state)),r.state);
});
test('unaffordable or wrong-location purchases reject whole command',()=>{
 for(const [s,code] of [[lab(0,'work','339'),'INSUFFICIENT_FUNDS'],[lab(0,'home'),'WRONG_LOCATION']]){
  const before=structuredClone(s),r=buy(s);assert.equal(r.code,code);assert.equal(r.state,s);assert.deepEqual(s,before);assert.deepEqual(r.trace,[]);
 }
 const a=buy(lab(0,'work','340'));assert.ok(a.ok);assert.equal(a.state.moneyCents,'0');
});
test('midnight purchase settles cost and housing, and reconciles replenishment',()=>{
 const r=buy(lab(23));assert.ok(r.ok,r.error);assert.equal(r.state.hour,24);assert.equal(r.state.moneyCents,'43460');
 assert.deepEqual(r.trace[0].moneyLedger.map(x=>x.deltaCents),['-340','-1200']);
 assert.deepEqual(r.trace[0].inventoryLedger.map(x=>x.kind),['purchase','supply']);
 assert.equal(r.state.domestic.supplied.rice,28);
});
test('move and store preserve food age and never debit purchase twice',()=>{
 const p=buy(lab(),3,'vegetables');assert.ok(p.ok,p.error);
 const m=executeCommand(p.state,{type:'move',id:'home'});assert.ok(m.ok,m.error);
 const r=executeCommand(m.state,{type:'domestic.store',product:'vegetables',quantity:3});
 assert.ok(r.ok,r.error);assert.equal(r.state.hour,3);assert.equal(r.state.moneyCents,p.state.moneyCents);
 assert.equal(r.state.domestic.pantry.lots[0].expiresHour,72);assert.deepEqual(r.trace[0].moneyLedger,[]);
 assert.equal(r.trace[0].inventoryLedger[0].kind,'store');
});
test('hour advancement expires and replenishes stock with causal receipts',()=>{
 const p=buy(lab(),1,'vegetables');assert.ok(p.ok,p.error);
 const r=executeCommand(p.state,{type:'advance',hours:71},{traceLimit:71});assert.ok(r.ok,r.error);
 assert.equal(r.state.hour,72);assert.equal(availableQuantity(r.state.domestic.bag,'vegetables',72),0);
 assert.ok(r.trace.flatMap(t=>t.inventoryLedger).some(x=>x.kind==='expire'));
 assert.ok(validateDomestic(r.state.domestic,72));
});
test('debug fixture and commands are deterministic and use normal validation',()=>{
 const commands=['scenario.load domestic','player.teleport work','domestic.buy rice 4','player.teleport home','domestic.store rice 4','domestic.inspect'];
 const a=runScenario(commands),b=runScenario(commands);assert.ok(a.ok,JSON.stringify(a.results));assert.deepEqual(a,b);
 assert.equal(availableQuantity(a.state.domestic.pantry,'rice',a.state.hour),4);
 assert.equal(runScenario(['domestic.buy rice 4']).ok,false);
});
