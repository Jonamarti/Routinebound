import test from 'node:test';
import assert from 'node:assert/strict';
import {economyRules,validMoney,checkedAdd,canAfford,settleHour,settleOpportunity} from '../web/domain/economy.mjs';
import {initial,activities,step,move,decide,load} from '../web/engine.mjs';
import {executeCommand} from '../web/application/commands.mjs';
import {runScenario} from '../web/debug/core.mjs';

const MAX=Number.MAX_SAFE_INTEGER;
function assertLedger(before,after,entries){
  let balance=before;
  for(const entry of entries){
    assert.equal(entry.before,balance);
    assert.ok(validMoney(entry.delta));
    balance+=entry.delta;
    assert.equal(entry.after,balance);
    assert.ok(validMoney(balance));
  }
  assert.equal(after,balance);
}
function pending(){
  const s=initial();s.place='school';s.skills.coding=4.9;s.memory.coding=4.9;
  return step(s,'study');
}
test('legacy economy amounts and exact signed integer limits',()=>{
  assert.deepEqual(economyRules,{initialBalance:450,hourlyWage:9,mealCost:3,dailyHousing:12,opportunityCost:10});
  assert.equal(initial().money,450);
  assert.ok(validMoney(MAX));assert.ok(validMoney(-MAX));assert.ok(validMoney(0));
  for(const value of [undefined,null,NaN,Infinity,-Infinity,'1',1.2,MAX+1,-MAX-1])assert.equal(validMoney(value),false);
  assert.equal(checkedAdd(MAX-1,1),MAX);assert.equal(checkedAdd(-MAX+1,-1),-MAX);
  assert.throws(()=>checkedAdd(MAX,1),{code:'MONEY_OVERFLOW'});
  assert.throws(()=>checkedAdd(-MAX,-1),{code:'MONEY_OVERFLOW'});
  assert.throws(()=>checkedAdd(0,.1),{code:'INVALID_MONEY'});
});
test('affordability allows free actions in debt but voluntary purchases require funds',()=>{
  for(const balance of [-10,0,2])assert.equal(canAfford(balance,3),false);
  for(const balance of [3,4,MAX])assert.equal(canAfford(balance,3),true);
  assert.equal(canAfford(-MAX,0),true);
  for(const bad of [-1,.01,NaN,Infinity,'3',null])assert.throws(()=>canAfford(100,bad),{code:'INVALID_MONEY'});
  assert.throws(()=>canAfford(Infinity,3),{code:'INVALID_MONEY'});
});
test('salary, food and housing have distinct ordered receipts',()=>{
  const wage=settleHour(100,'work',activities.work,24);
  assert.deepEqual(wage,{balance:97,entries:[{reason:'activity.income',target:'work',delta:9,before:100,after:109},{reason:'daily.housing',target:'housing',delta:-12,before:109,after:97}]});
  const meal=settleHour(3,'eat',activities.eat,24);
  assert.equal(meal.balance,-12);assert.deepEqual(meal.entries.map(e=>e.delta),[-3,-12]);assertLedger(3,-12,meal.entries);
  assert.deepEqual(settleHour(0,'rest',activities.rest,1),{balance:0,entries:[]});
});
test('settlements reject bad values and insufficient funds without creating resources',()=>{
  assert.throws(()=>settleHour(2,'eat',activities.eat,1),{code:'INSUFFICIENT_FUNDS'});
  assert.throws(()=>settleOpportunity(9,'project',true),{code:'INSUFFICIENT_FUNDS'});
  for(const bad of [-1,.5,NaN,Infinity,null,'3']){
    assert.throws(()=>settleHour(100,'custom',{cost:bad},1),{code:'INVALID_MONEY'});
    assert.throws(()=>settleHour(100,'custom',{money:bad},1),{code:'INVALID_MONEY'});
  }
  assert.throws(()=>settleHour(0,'rest',{},0),{code:'INVALID_SETTLEMENT_HOUR'});
  assert.deepEqual(settleHour(-1,'rest',{},24),{balance:-13,entries:[{reason:'daily.housing',target:'housing',delta:-12,before:-1,after:-13}]});
});
test('unsafe intermediate arithmetic cannot be hidden by later midnight costs',()=>{
  assert.throws(()=>settleHour(MAX-8,'work',activities.work,24),{code:'MONEY_OVERFLOW'});
  assert.equal(settleHour(MAX-9,'work',activities.work,24).balance,MAX-12);
  assert.throws(()=>settleHour(-MAX,'rest',{},24),{code:'MONEY_OVERFLOW'});
  const s={...initial('basic'),place:'work',hour:23,money:MAX-8};
  const r=executeCommand(s,{type:'activity',id:'work'});
  assert.equal(r.code,'MONEY_OVERFLOW');assert.equal(r.state,s);assert.equal(r.attemptedHour,23);
  assert.deepEqual(r.trace,[]);
});
test('legacy balance and actual receipts agree in every activity across profiles, funds and midnight',()=>{
  let cells=0;
  for(const profile of ['full','learning','basic'])for(const hour of [0,23])for(const money of [-5,0,2,3,100])for(const [id,a] of Object.entries(activities)){
    const s={...initial(profile),hour,money,place:a.place??'home'};
    const before=structuredClone(s);
    const r=executeCommand(s,{type:'activity',id});assert.ok(r.ok,profile+' '+id+' '+money);
    const actual=r.state.last.actual;
    const activityDelta=actual==='work'?9:actual==='eat'?-3:0;
    const expected=money+activityDelta-(hour===23?12:0);
    assert.equal(r.state.money,expected);assert.equal(r.trace[0].delta.money,expected-money);
    assertLedger(money,expected,r.trace[0].moneyLedger);assert.deepEqual(s,before);
    cells++;
  }
  assert.equal(cells,300);
});
test('event purchase is charged once; rejection and duplicate resolution have no debit',()=>{
  const s={...pending(),money:10};assert.equal(s.event,'project');
  const a=executeCommand(s,{type:'event.resolve',accept:true});
  assert.ok(a.ok);assert.equal(a.state.money,0);assert.equal(a.state.hour,s.hour);
  assert.deepEqual(a.trace[0].moneyLedger,[{reason:'event.investment',target:'project',delta:-10,before:10,after:0}]);
  assert.deepEqual(a.state,decide(s,true));
  assert.equal(executeCommand(a.state,{type:'event.resolve',accept:true}).code,'NO_EVENT');
  const b=executeCommand(s,{type:'event.resolve',accept:false});
  assert.ok(b.ok);assert.equal(b.state.money,10);assert.deepEqual(b.trace[0].moneyLedger,[]);
  const c=executeCommand({...s,money:9},{type:'event.resolve',accept:true});
  assert.equal(c.code,'INSUFFICIENT_FUNDS');assert.equal(c.state.money,9);assert.equal(c.state.event,'project');assert.deepEqual(c.trace,[]);
});
test('travel and unaffordable or substituted plans do not debit the planned action',()=>{
  const s={...initial(),place:'gym',money:3};
  const a=executeCommand(s,{type:'activity',id:'eat'});
  assert.ok(a.ok);assert.equal(a.state.last.actual,'travel');assert.equal(a.state.place,'home');assert.deepEqual(a.trace[0].moneyLedger,[]);
  const b=executeCommand(a.state,{type:'activity',id:'eat'});assert.equal(b.state.money,0);assert.equal(b.trace[0].moneyLedger[0].delta,-3);
  const c=executeCommand({...s,place:'home',money:2},{type:'activity',id:'eat'});
  assert.equal(c.state.last.actual,'rest');assert.equal(c.state.money,2);assert.deepEqual(c.trace[0].moneyLedger,[]);
  const d=executeCommand({...initial(),place:'work',hydration:1},{type:'activity',id:'work'});
  assert.equal(d.state.last.actual,'water');assert.deepEqual(d.trace[0].moneyLedger,[]);
});
test('late overflow rolls back an entire multi-hour command and its ledger',()=>{
  const s={...initial('basic'),place:'work',money:MAX-9};
  s.week[1][0]='work';s.week[1][1]='work';
  const before=structuredClone(s);
  const r=executeCommand(s,{type:'advance',hours:2});
  assert.equal(r.ok,false);assert.equal(r.code,'MONEY_OVERFLOW');assert.equal(r.attemptedHour,1);
  assert.equal(r.state,s);assert.deepEqual(s,before);assert.deepEqual(r.trace,[]);assert.equal(r.traceCount,0);
});
test('weekly ledger reconciles all balances and save continuation preserves receipts',()=>{
  for(const profile of ['basic','learning','full']){
    const s=initial(profile);let current=s;let records=[];
    while(current.hour<168){
      const command=current.event?{type:'event.resolve',accept:true}:{type:'advance',hours:168-current.hour};
      const r=executeCommand(current,command,{traceLimit:200});assert.ok(r.ok);
      assert.equal(r.traceDropped,0);records.push(...r.trace);current=r.state;
    }
    assertLedger(s.money,current.money,records.flatMap(r=>r.moneyLedger));
    assert.equal(records.reduce((sum,r)=>sum+r.delta.money,0),current.money-s.money);
    assert.deepEqual(executeCommand(load(JSON.stringify(current)),{type:'advance',hours:24}),executeCommand(current,{type:'advance',hours:24}));
  }
});
test('debug injections preserve whole-euro bounds and normal actions use the same accounting',()=>{
  const s=runScenario(['profile.set basic','money.set 1000000000000000','money.add 1']);
  assert.equal(s.ok,false);assert.equal(s.state.money,1000000000000000);
  assert.equal(runScenario(['money.set 3.2']).ok,false);
  const a=runScenario(['profile.set basic','money.set 3','time.advance 24h']);
  const b=executeCommand({...initial('basic'),money:3},{type:'advance',hours:24});
  assert.ok(a.ok);assert.ok(b.ok);assert.deepEqual(a.state,b.state);
});
test('routine edits, unchanged moves and pending event waits generate no transactions',()=>{
  const s=initial();
  const a=executeCommand(s,{type:'routine.set',day:1,hour:0,id:'work'});
  assert.ok(a.ok);assert.deepEqual(a.trace[0].moneyLedger,[]);assert.equal(a.state.money,s.money);
  const b=executeCommand(s,{type:'move',id:'home'});assert.equal(b.code,'ALREADY_THERE');assert.deepEqual(b.trace,[]);assert.equal(b.state.money,s.money);
  const p=pending(),c=executeCommand(p,{type:'advance',hours:10});
  assert.ok(c.ok);assert.equal(c.code,'EVENT_PENDING');assert.deepEqual(c.trace,[]);assert.equal(c.state.money,p.money);
});
