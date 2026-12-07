import test from 'node:test';
import assert from 'node:assert/strict';
import {parseEuros,formatEuros,validMoney,checkedAdd,quoteRatio,migrateLegacyEuros,maxMoneyCents,differenceCents,settleHour} from '../web/domain/economy.mjs';
import {initial,load} from '../web/engine.mjs';
import {executeCommand,assertState} from '../web/application/commands.mjs';
import {runScenario,inspectorFields} from '../web/debug/core.mjs';
test('exact decimal input and Spanish display without floating point',()=>{
  for(const [text,cents,display] of [['35,17','3517','35,17'],['39','3900','39,00'],['0.01','1','0,01'],['-0.01','-1','-0,01'],['-0.00','0','0,00'],['12.3','1230','12,30'],['999000000000000.99','99900000000000099','999000000000000,99']]){
    assert.equal(parseEuros(text),cents);assert.equal(formatEuros(cents),display);assert.equal(parseEuros(formatEuros(cents,'.')),cents);
  }
  for(const v of ['1.001','1e3','1,000.00','Infinity','NaN','',null,3.17,' 1','+1','1,'])assert.throws(()=>parseEuros(v),{code:'INVALID_MONEY'});
});
test('35.17 divided by two favors the counterparty in both directions',()=>{
  assert.deepEqual(quoteRatio('3517','1','2','debit'),{amountCents:'1759',direction:'debit',roundingBenefitNumerator:'1',roundingBenefitDenominator:'2'});
  assert.deepEqual(quoteRatio('3517','1','2','credit'),{amountCents:'1758',direction:'credit',roundingBenefitNumerator:'1',roundingBenefitDenominator:'2'});
});
test('interest and share valuation use the same rational rounding policy',()=>{
  assert.equal(quoteRatio('3126','1','10','debit').amountCents,'313');
  assert.equal(quoteRatio('3126','1','10','credit').amountCents,'312');
  assert.equal(quoteRatio('3900','25','100','credit').amountCents,'975');
  assert.equal(quoteRatio('3900','25','100','debit').roundingBenefitNumerator,'0');
});
test('rounding is exact across the declared amount/rate matrix',()=>{
  let cells=0;
  for(const amount of ['0','1','2','99','100','3517','99999999999999999'])for(const n of ['0','1','2','7'])for(const d of ['1','2','3','100','10000']){
    const N=BigInt(amount)*BigInt(n),D=BigInt(d);
    const debit=quoteRatio(amount,n,d,'debit'),credit=quoteRatio(amount,n,d,'credit');
    const hi=BigInt(debit.amountCents),lo=BigInt(credit.amountCents);
    assert.ok(hi*D>=N&&hi*D-N<D);
    assert.ok(lo*D<=N&&N-lo*D<D);
    assert.equal(BigInt(debit.roundingBenefitNumerator),hi*D-N);
    assert.equal(BigInt(credit.roundingBenefitNumerator),N-lo*D);
    assert.ok(hi-lo===0n||hi-lo===1n);cells++;
  }
  assert.equal(cells,140);
});
test('reject invalid directions, ratios, negative amounts and overflow',()=>{
  for(const [a,n,d,dir] of [['-1','1','2','credit'],['1','-1','2','credit'],['1','1','0','debit'],['1','1','2','other'],['1',1,'2','credit'],['1','01','2','debit']])assert.throws(()=>quoteRatio(a,n,d,dir));
  assert.throws(()=>quoteRatio(maxMoneyCents,'2','1','debit'),{code:'MONEY_OVERFLOW'});
});
test('exact matched transfer and repeated cent changes conserve money',()=>{
  const q=quoteRatio('3517','1','2','debit');
  let player='3517',counterparty='0';
  player=checkedAdd(player,(-BigInt(q.amountCents)).toString());counterparty=checkedAdd(counterparty,q.amountCents);
  assert.equal(BigInt(player)+BigInt(counterparty),3517n);
  let balance='0';for(let i=0;i<1000;i++)balance=checkedAdd(balance,'1');
  assert.equal(balance,'1000');for(let i=0;i<1000;i++)balance=checkedAdd(balance,'-1');assert.equal(balance,'0');
});
test('v3 migration exact including rich and negative legacy balances',()=>{
  for(const money of [0,450,-17,999000000000000,Number.MAX_SAFE_INTEGER,-Number.MAX_SAFE_INTEGER]){
    const {moneyCents,domestic,...old}=initial('basic');
    const migrated=load(JSON.stringify({...old,version:3,money}));
    assert.equal(migrated.version,5);assert.equal(migrated.moneyCents,(BigInt(money)*100n).toString());assert.equal(Object.hasOwn(migrated,'money'),false);
    assert.deepEqual(load(JSON.stringify(migrated)),migrated);
    assert.equal(migrateLegacyEuros(money),migrated.moneyCents);
  }
});
test('invalid and ambiguous saves are rejected rather than silently rounded',()=>{
  const s=initial(),{moneyCents,domestic,...old}=s;
  for(const money of [1.01,NaN,Infinity,'450',null,Number.MAX_SAFE_INTEGER+1])assert.throws(()=>load(JSON.stringify({...old,version:3,money})));
  assert.throws(()=>load(JSON.stringify({...s,version:3,money:450})));
  assert.throws(()=>load(JSON.stringify({...s,money:450})));
  for(const bad of [45000,'450.00','045000','-0','900719925474099200',null])assert.throws(()=>assertState({...s,moneyCents:bad}));
});
test('debug fractional balances, inspector and JSON trace preserve all digits',()=>{
  const r=runScenario(['profile.set basic','money.set 999000000000000,99','money.add 0.01','money.add -0.02']);
  assert.ok(r.ok);assert.equal(r.state.moneyCents,'99900000000000098');
  assert.equal(inspectorFields(r.state)[0].value,'999000000000000.98');
  assert.deepEqual(load(JSON.stringify(r.state)),r.state);
  const s={...initial(),moneyCents:'3517',place:'home'},a=executeCommand(s,{type:'activity',id:'eat'});
  assert.ok(a.ok);assert.equal(a.state.moneyCents,'3217');assert.equal(a.trace[0].delta.moneyCents,'-300');
  assert.deepEqual(JSON.parse(JSON.stringify(a)),a);
});
test('fractional activity prices, one-cent boundaries and large deltas remain exact',()=>{
  const a=settleHour('3900','custom',{costCents:'3517'},1);
  assert.equal(a.balance,'383');assert.equal(a.entries[0].deltaCents,'-3517');
  assert.throws(()=>settleHour('3516','custom',{costCents:'3517'},1),{code:'INSUFFICIENT_FUNDS'});
  assert.equal(differenceCents(maxMoneyCents,'-'+maxMoneyCents),(2n*BigInt(maxMoneyCents)).toString());
  assert.equal(formatEuros(maxMoneyCents),'9007199254740991,99');
  assert.equal(validMoney(parseEuros('9007199254740991.99')),true);
  assert.throws(()=>parseEuros('9007199254740992.00'),{code:'MONEY_OVERFLOW'});
});

test('v2 migration preserves schedule and euros, adding default module configuration once',()=>{
 const s=initial(),{moneyCents,modules,domestic,...old}=s;
 const legacy={...old,version:2,money:3517};
 const result=load(JSON.stringify(legacy));
 assert.equal(result.version,5);assert.equal(result.moneyCents,'351700');
 assert.deepEqual(result.week,s.week);assert.deepEqual(result.modules,s.modules);
 assert.deepEqual(load(JSON.stringify(result)),result);
});
test('planner and settlement agree at exact meal affordability boundary',()=>{
 for(const [moneyCents,actual,after] of [['299','rest','299'],['300','eat','0'],['301','eat','1']]){
  const s={...initial(),moneyCents,place:'home',satiety:10};
  const r=executeCommand(s,{type:'activity',id:'eat'});
  assert.equal(r.ok,true);assert.equal(r.state.last.actual,actual);assert.equal(r.state.moneyCents,after);
  assert.equal(r.trace[0].delta.moneyCents,actual==='eat'?'-300':'0');
 }
});
