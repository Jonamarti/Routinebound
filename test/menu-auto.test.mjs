import test from 'node:test';
import assert from 'node:assert/strict';
import {initial,load} from '../web/engine.mjs';
import {executeCommand} from '../web/application/commands.mjs';
import {initializeDomestic,validateDomestic} from '../web/domain/domestic.mjs';
import {availableQuantity} from '../web/domain/inventory.mjs';
const config={type:'menu.configure',mode:'automatic',budgetCents:'4400',dailyTargets:Array(7).fill(2)};
function run(s,c){const r=executeCommand(s,c);assert.ok(r.ok,r.code+': '+r.error);return r;}
function lab(action='rest',options={}){
 const s=initial('basic');s.domestic=initializeDomestic(0);s.week=Array.from({length:7},()=>Array(24).fill(action));
 return run(s,{...config,...options}).state;
}
test('automatic leisure provisions a two-day batch in seven hourly transactions',()=>{
 const s=lab(),r=run(s,{type:'advance',hours:7});
 assert.equal(r.state.hour,7);assert.equal(r.state.domestic.cooked,4);assert.equal(r.state.domestic.menu.spentCents,'880');
 assert.equal(r.state.moneyCents,'44120');assert.equal(r.trace.length,7);
 assert.ok(r.trace.every(t=>t.code==='AUTO_PROVISION'));
 assert.equal(availableQuantity(r.state.domestic.pantry,'meal',7),4);
 assert.ok(validateDomestic(r.state.domestic,7));assert.equal(s.domestic.cooked,0);
});
test('hourly and batched automatic advancement are equivalent including reload',()=>{
 const s=lab(),a=run(s,{type:'advance',hours:12}).state;
 let b=s;for(let i=0;i<12;i++){b=run(b,{type:'advance',hours:1}).state;if(i===4)b=load(JSON.stringify(b));}
 assert.deepEqual(a,b);
});
test('manual mode, explicit actions and scheduled work are not overridden',()=>{
 for(const [s,c] of [[lab('rest',{mode:'manual'}),{type:'advance',hours:7}],[lab(),{type:'activity',id:'rest'}],[lab('work'),{type:'advance',hours:1}]]){
  const r=run(s,c);assert.equal(r.state.domestic.menu.spentCents,'0');assert.ok(r.trace.every(t=>t.code!=='AUTO_PROVISION'));
 }
});
test('automatic purchases respect remaining weekly budget and fallback to one portion',()=>{
 const r=run(lab('rest',{budgetCents:'220'}),{type:'advance',hours:10});
 assert.equal(r.state.domestic.menu.spentCents,'220');assert.equal(r.state.domestic.cooked,1);
 assert.equal(r.state.moneyCents,'44780');
 const blocked=run(lab('rest',{budgetCents:'0'}),{type:'advance',hours:2});
 assert.equal(blocked.state.domestic.cooked,0);assert.equal(blocked.state.moneyCents,'45000');
});
test('urgent thirst and fatigue take precedence over provisioning',()=>{
 for(const needs of [{hydration:5},{energy:5}]){
  const r=run({...lab(),...needs},{type:'advance',hours:1});
  assert.notEqual(r.trace[0].code,'AUTO_PROVISION');assert.equal(r.state.domestic.menu.spentCents,'0');
 }
});
test('scheduled meal slots consume real food before planning further purchases',()=>{
 let s=lab('eat');const prep=run(s,{type:'advance',hours:7});
 assert.equal(prep.state.domestic.cooked,4);
 s=run(prep.state,{type:'advance',hours:1}).state;
 assert.equal(s.domestic.eaten,1);assert.equal(s.domestic.menu.spentCents,'880');
});

test('urgent hunger consumes a prepared portion instead of replenishing stock',()=>{
 let s=run(lab(),{type:'advance',hours:7}).state;
 s=run(s,{type:'domestic.eat'}).state;
 s={...s,satiety:5,hydration:85,energy:85};
 const r=run(s,{type:'advance',hours:1});
 assert.equal(r.state.domestic.eaten,2);assert.notEqual(r.trace[0].code,'AUTO_PROVISION');
 assert.equal(r.state.domestic.menu.spentCents,'880');
});

test('sufficient ready reserve leaves flexible leisure intact',()=>{
 const s=run(lab(),{type:'advance',hours:7}).state;
 const afterMeal=run(s,{type:'domestic.eat'}).state;
 const r=run({...afterMeal,satiety:85,energy:85,hydration:85},{type:'advance',hours:1});
 assert.equal(r.trace[0].actual,'rest');assert.equal(r.state.domestic.menu.spentCents,'880');
 assert.equal(availableQuantity(r.state.domestic.pantry,'meal',r.state.hour),3);
});
