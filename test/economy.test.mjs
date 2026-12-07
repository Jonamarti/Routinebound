import test from 'node:test';
import assert from 'node:assert/strict';
import {economyRules,validMoney,checkedAdd,canAfford,settleHour,settleOpportunity,maxMoneyCents,parseEuros} from '../web/domain/economy.mjs';
import {initial,activities,step,decide,load} from '../web/engine.mjs';
import {executeCommand} from '../web/application/commands.mjs';
import {runScenario} from '../web/debug/core.mjs';
const MAX=BigInt(maxMoneyCents), cents=n=>n.toString(), euros=n=>parseEuros(String(n));
function assertLedger(before,after,entries){
  let balance=BigInt(before);
  for(const entry of entries){
    assert.equal(entry.beforeCents,cents(balance));
    assert.ok(validMoney(entry.deltaCents));
    balance+=BigInt(entry.deltaCents);
    assert.equal(entry.afterCents,cents(balance));
    assert.ok(validMoney(entry.afterCents));
  }
  assert.equal(after,cents(balance));
}
function pending(){
  const s=initial();s.place='school';s.skills.coding=4.9;s.memory.coding=4.9;
  return step(s,'study');
}
test('legacy economy amounts and exact signed cent limits',()=>{
  assert.deepEqual(economyRules,{initialBalance:'45000',hourlyWage:'900',mealCost:'300',dailyHousing:'1200',opportunityCost:'1000'});
  assert.equal(initial().moneyCents,'45000');
  for(const value of [cents(MAX),cents(-MAX),'0','1','-1'])assert.ok(validMoney(value));
  for(const value of [undefined,null,NaN,Infinity,-Infinity,1,1.2,'1.2','01','-0',cents(MAX+1n),cents(-MAX-1n)])assert.equal(validMoney(value),false);
  assert.equal(checkedAdd(cents(MAX-1n),'1'),cents(MAX));assert.equal(checkedAdd(cents(-MAX+1n),'-1'),cents(-MAX));
  assert.throws(()=>checkedAdd(cents(MAX),'1'),{code:'MONEY_OVERFLOW'});
  assert.throws(()=>checkedAdd(cents(-MAX),'-1'),{code:'MONEY_OVERFLOW'});
  assert.throws(()=>checkedAdd('0','.1'),{code:'INVALID_MONEY'});
});
test('affordability allows free actions in debt but voluntary purchases require funds',()=>{
  for(const balance of ['-1000','0','299'])assert.equal(canAfford(balance,'300'),false);
  for(const balance of ['300','301',cents(MAX)])assert.equal(canAfford(balance,'300'),true);
  assert.equal(canAfford(cents(-MAX),'0'),true);
  for(const bad of ['-1','.01',NaN,Infinity,3,null])assert.throws(()=>canAfford('10000',bad),{code:'INVALID_MONEY'});
  assert.throws(()=>canAfford(Infinity,'300'),{code:'INVALID_MONEY'});
});
test('salary, food and housing have distinct ordered receipts',()=>{
  const wage=settleHour('10000','work',activities.work,24);
  assert.deepEqual(wage,{balance:'9700',entries:[{reason:'activity.income',target:'work',deltaCents:'900',beforeCents:'10000',afterCents:'10900'},{reason:'daily.housing',target:'housing',deltaCents:'-1200',beforeCents:'10900',afterCents:'9700'}]});
  const meal=settleHour('300','eat',activities.eat,24);
  assert.equal(meal.balance,'-1200');assert.deepEqual(meal.entries.map(e=>e.deltaCents),['-300','-1200']);assertLedger('300','-1200',meal.entries);
  assert.deepEqual(settleHour('0','rest',activities.rest,1),{balance:'0',entries:[]});
});
test('settlements reject bad values and insufficient funds without creating resources',()=>{
  assert.throws(()=>settleHour('299','eat',activities.eat,1),{code:'INSUFFICIENT_FUNDS'});
  assert.throws(()=>settleOpportunity('999','project',true),{code:'INSUFFICIENT_FUNDS'});
  for(const bad of ['-1','.5',NaN,Infinity,null,3]){
    assert.throws(()=>settleHour('10000','custom',{costCents:bad},1),{code:'INVALID_MONEY'});
    assert.throws(()=>settleHour('10000','custom',{incomeCents:bad},1),{code:'INVALID_MONEY'});
  }
  assert.throws(()=>settleHour('0','rest',{},0),{code:'INVALID_SETTLEMENT_HOUR'});
  assert.deepEqual(settleHour('-100','rest',{},24),{balance:'-1300',entries:[{reason:'daily.housing',target:'housing',deltaCents:'-1200',beforeCents:'-100',afterCents:'-1300'}]});
});
test('unsafe intermediate arithmetic cannot be hidden by later midnight costs',()=>{
  assert.throws(()=>settleHour(cents(MAX-899n),'work',activities.work,24),{code:'MONEY_OVERFLOW'});
  assert.equal(settleHour(cents(MAX-900n),'work',activities.work,24).balance,cents(MAX-1200n));
  assert.throws(()=>settleHour(cents(-MAX),'rest',{},24),{code:'MONEY_OVERFLOW'});
  const s={...initial('basic'),place:'work',hour:23,moneyCents:cents(MAX-899n)};
  const r=executeCommand(s,{type:'activity',id:'work'});
  assert.equal(r.code,'MONEY_OVERFLOW');assert.equal(r.state,s);assert.equal(r.attemptedHour,23);
  assert.deepEqual(r.trace,[]);
});
test('legacy balance and actual receipts agree in every activity across profiles, funds and midnight',()=>{
  let cells=0;
  for(const profile of ['full','learning','basic'])for(const hour of [0,23])for(const money of [-5,0,2,3,100])for(const [id,a] of Object.entries(activities)){
    const s={...initial(profile),hour,moneyCents:euros(money),place:a.place??'home'};
    const before=structuredClone(s);
    const r=executeCommand(s,{type:'activity',id});assert.ok(r.ok,profile+' '+id+' '+money);
    const actual=r.state.last.actual;
    const activityDelta=actual==='work'?9:actual==='eat'?-3:0;
    const expected=money+activityDelta-(hour===23?12:0);
    assert.equal(r.state.moneyCents,euros(expected));assert.equal(r.trace[0].delta.moneyCents,euros(expected-money));
    assertLedger(s.moneyCents,euros(expected),r.trace[0].moneyLedger);assert.deepEqual(s,before);
    cells++;
  }
  assert.equal(cells,300);
});
test('event purchase is charged once; rejection and duplicate resolution have no debit',()=>{
  const s={...pending(),moneyCents:'1000'};assert.equal(s.event,'project');
  const a=executeCommand(s,{type:'event.resolve',accept:true});
  assert.ok(a.ok);assert.equal(a.state.moneyCents,'0');assert.equal(a.state.hour,s.hour);
  assert.deepEqual(a.trace[0].moneyLedger,[{reason:'event.investment',target:'project',deltaCents:'-1000',beforeCents:'1000',afterCents:'0'}]);
  assert.deepEqual(a.state,decide(s,true));
  assert.equal(executeCommand(a.state,{type:'event.resolve',accept:true}).code,'NO_EVENT');
  const b=executeCommand(s,{type:'event.resolve',accept:false});
  assert.ok(b.ok);assert.equal(b.state.moneyCents,'1000');assert.deepEqual(b.trace[0].moneyLedger,[]);
  const c=executeCommand({...s,moneyCents:'999'},{type:'event.resolve',accept:true});
  assert.equal(c.code,'INSUFFICIENT_FUNDS');assert.equal(c.state.moneyCents,'999');assert.equal(c.state.event,'project');assert.deepEqual(c.trace,[]);
});
test('travel and unaffordable or substituted plans do not debit the planned action',()=>{
  const s={...initial(),place:'gym',moneyCents:'300'};
  const a=executeCommand(s,{type:'activity',id:'eat'});
  assert.ok(a.ok);assert.equal(a.state.last.actual,'travel');assert.equal(a.state.place,'home');assert.deepEqual(a.trace[0].moneyLedger,[]);
  const b=executeCommand(a.state,{type:'activity',id:'eat'});assert.equal(b.state.moneyCents,'0');assert.equal(b.trace[0].moneyLedger[0].deltaCents,'-300');
  const c=executeCommand({...s,place:'home',moneyCents:'299'},{type:'activity',id:'eat'});
  assert.equal(c.state.last.actual,'rest');assert.equal(c.state.moneyCents,'299');assert.deepEqual(c.trace[0].moneyLedger,[]);
  const d=executeCommand({...initial(),place:'work',hydration:1},{type:'activity',id:'work'});
  assert.equal(d.state.last.actual,'water');assert.deepEqual(d.trace[0].moneyLedger,[]);
});
test('late overflow rolls back an entire multi-hour command and its ledger',()=>{
  const s={...initial('basic'),place:'work',moneyCents:cents(MAX-900n)};
  s.week[1][0]='work';s.week[1][1]='work';
  const before=structuredClone(s);
  const r=executeCommand(s,{type:'advance',hours:2});
  assert.equal(r.ok,false);assert.equal(r.code,'MONEY_OVERFLOW');assert.equal(r.attemptedHour,1);
  assert.equal(r.state,s);assert.deepEqual(s,before);assert.deepEqual(r.trace,[]);assert.equal(r.traceCount,0);
});
test('weekly ledger reconciles all balances and save continuation preserves receipts',()=>{
  for(const profile of ['basic','learning','full']){
    const s={...initial(profile),moneyCents:'45017'};let current=s;let records=[];
    while(current.hour<168){
      const command=current.event?{type:'event.resolve',accept:true}:{type:'advance',hours:168-current.hour};
      const r=executeCommand(current,command,{traceLimit:200});assert.ok(r.ok);
      assert.equal(r.traceDropped,0);records.push(...r.trace);current=r.state;
    }
    assertLedger(s.moneyCents,current.moneyCents,records.flatMap(r=>r.moneyLedger));
    assert.equal(records.reduce((sum,r)=>sum+BigInt(r.delta.moneyCents),0n),BigInt(current.moneyCents)-BigInt(s.moneyCents));
    assert.deepEqual(executeCommand(load(JSON.stringify(current)),{type:'advance',hours:24}),executeCommand(current,{type:'advance',hours:24}));
  }
});
test('debug injections preserve exact bounds and normal actions use the same accounting',()=>{
  const s=runScenario(['profile.set basic','money.set 1000000000000000','money.add 0.01']);
  assert.equal(s.ok,false);assert.equal(s.state.moneyCents,'100000000000000000');
  assert.equal(runScenario(['money.set 3.201']).ok,false);
  const a=runScenario(['profile.set basic','money.set 3,17','time.advance 24h']);
  const b=executeCommand({...initial('basic'),moneyCents:'317'},{type:'advance',hours:24});
  assert.ok(a.ok);assert.ok(b.ok);assert.deepEqual(a.state,b.state);
});
test('routine edits, unchanged moves and pending event waits generate no transactions',()=>{
  const s=initial();
  const a=executeCommand(s,{type:'routine.set',day:1,hour:0,id:'work'});
  assert.ok(a.ok);assert.deepEqual(a.trace[0].moneyLedger,[]);assert.equal(a.state.moneyCents,s.moneyCents);
  const b=executeCommand(s,{type:'move',id:'home'});assert.equal(b.code,'ALREADY_THERE');assert.deepEqual(b.trace,[]);assert.equal(b.state.moneyCents,s.moneyCents);
  const p=pending(),c=executeCommand(p,{type:'advance',hours:10});
  assert.ok(c.ok);assert.equal(c.code,'EVENT_PENDING');assert.deepEqual(c.trace,[]);assert.equal(c.state.moneyCents,p.moneyCents);
});
