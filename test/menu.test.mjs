import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,load} from '../web/engine.mjs';
import {executeCommand} from '../web/application/commands.mjs';
import {initializeDomestic,advanceDomestic} from '../web/domain/domestic.mjs';
import {menuWeek,menuSummary} from '../web/domain/menu.mjs';
import {runScenario} from '../web/debug/core.mjs';
const lab=(hour=0)=>({...initial('basic'),hour,domestic:initializeDomestic(hour)});
const config={type:'menu.configure',mode:'automatic',budgetCents:'4400',dailyTargets:[2,2,2,2,2,3,3]};
function run(s,c){const r=executeCommand(s,c);assert.ok(r.ok,r.code+': '+r.error);return r.state;}
test('menu configuration is persisted without changing time, inventory or balance',()=>{
 const s=lab(),next=run(s,config);
 assert.deepEqual(load(JSON.stringify(next)),next);
 const {menu,...stock}=next.domestic;assert.deepEqual(stock,s.domestic);
 assert.equal(next.hour,s.hour);assert.equal(next.moneyCents,s.moneyCents);
 assert.equal(menuSummary(menu,0).targetPortions,2);assert.equal(menu.spentCents,'0');
 assert.equal(Object.hasOwn(s.domestic,'menu'),false);
});
test('menu tracks actual purchase costs and preserves spending across configuration changes',()=>{
 let s=run(lab(),config);s=run(s,{type:'move',id:'work'});
 s=run(s,{type:'domestic.buy',product:'rice',quantity:2});
 assert.equal(s.domestic.menu.spentCents,'170');
 s=run(s,{...config,mode:'manual',budgetCents:'100'});
 assert.equal(s.domestic.menu.spentCents,'170');assert.equal(menuSummary(s.domestic.menu,s.hour).remainingCents,'0');
 s=run(s,{type:'domestic.buy',product:'vegetables',quantity:2});
 assert.equal(s.domestic.menu.spentCents,'440');
});
test('Monday rollover resets spend but preserves preferences and inventory conservation',()=>{
 let s=run({...lab(142),place:'work'},config);
 s=run(s,{type:'domestic.buy',product:'rice',quantity:2});
 assert.equal(s.hour,143);assert.equal(s.domestic.menu.spentCents,'170');
 s=run(s,{type:'domestic.buy',product:'rice',quantity:1});
 assert.equal(s.hour,144);assert.equal(s.domestic.menu.spentCents,'0');
 assert.equal(menuWeek(143),0);assert.equal(menuWeek(144),1);
 assert.deepEqual(s.domestic.menu.dailyTargets,config.dailyTargets);
 s=run(s,{type:'domestic.buy',product:'rice',quantity:1});
 assert.equal(s.domestic.menu.spentCents,'85');
});
test('invalid configurations and disabled domestic domain fail atomically',()=>{
 const s=lab();for(const c of [{...config,mode:'other'},{...config,budgetCents:'-1'},{...config,dailyTargets:[2]},{...config,dailyTargets:[1,2,3,4,0,2,3]}]){
  const r=executeCommand(s,c);assert.equal(r.ok,false);assert.equal(r.state,s);
 }
 assert.equal(executeCommand(initial(),config).code,'DOMESTIC_DISABLED');
});
test('failed purchase cannot inflate spending; old saves remain valid',()=>{
 let s=run(lab(),config);s=run(s,{type:'move',id:'work'});s={...s,moneyCents:'0'};
 const r=executeCommand(s,{type:'domestic.buy',product:'rice',quantity:1});
 assert.equal(r.ok,false);assert.equal(r.state,s);assert.equal(s.domestic.menu.spentCents,'0');
 assert.deepEqual(load(JSON.stringify(lab())),lab());
 assert.deepEqual(load(JSON.stringify(initial())),initial());
 assert.throws(()=>load(JSON.stringify({...s,domestic:{...s.domestic,menu:{...s.domestic.menu,weekIndex:99}}})));
});
test('laboratory menu commands expose weekly preferences without activating routines',()=>{
 const r=runScenario(['scenario.load domestic','menu.configure automatic 44 2,2,2,2,2,3,3','menu.inspect']);
 assert.ok(r.ok);assert.equal(r.results.at(-1).result.remainingCents,'4400');assert.equal(r.state.hour,0);
 assert.equal(r.state.domestic.cooked,0);
});
