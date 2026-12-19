import test from 'node:test';
import assert from 'node:assert/strict';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {mandatoryHousingBeforePayroll,monthlyPayrollLines} from '../web/ui/monthly-payroll-view.mjs';

const day=1440;
const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code);return r;};
const init=(minute,payDay)=>run(createMinuteGame({profile:'basic',place:'home',minute}),{type:'payroll.monthly.enable',payDay}).state;
test('only actual mandatory housing debits strictly before pay count, including month clamp',()=>{
 for(const [minute,payDay,expected] of [[1439,2,0],[1440,3,0],[650,3,1],[31*day-1,1,0],[58*day-90,31,0]]){
  let s=init(minute,payDay);
  const initial=structuredClone(s),quote=mandatoryHousingBeforePayroll(s);
  assert.deepEqual(s,initial);
  let count=0,sameMinute=0,split=false;
  while(s.timeline.minute<quote.due){
   const amount=Math.min(60,quote.due-s.timeline.minute);
   const started=run(s,{type:'activity.start',id:'rest',duration:amount}).state;
   const r=run(started,{type:'advance',minutes:amount});
   const number=r.receipts.filter(e=>e.reason==='daily.housing').length;
   if(r.state.timeline.minute===quote.due)sameMinute+=number;else count+=number;
   s=r.state;
   if(!split){s=loadMinuteGame(JSON.stringify(s));split=true;}
  }
  assert.equal(quote.days,expected);
  assert.equal(quote.days,count);
  assert.equal(quote.amountCents,String(count*1200));
  assert.equal(sameMinute,1);
 }
});
test('pending wages are excluded from the housing warning and no legacy warning is added',()=>{
 const legacy=createMinuteGame({profile:'basic'});
 assert.equal(mandatoryHousingBeforePayroll(legacy),null);
 assert.deepEqual(monthlyPayrollLines(legacy),[]);
 let before=createMinuteGame({profile:'basic',place:'work',minute:650});
 before.moneyCents='100';
 before=run(before,{type:'payroll.monthly.enable',payDay:3}).state;
 const shift=run(before,{type:'activity.start',id:'work',duration:15}).state;
 const s=run(shift,{type:'advance',minutes:15}).state;
 assert.equal(s.monthlyPayroll.pendingCents,'225');
 assert.equal(mandatoryHousingBeforePayroll(s).shortfallCents,'1100');
 assert.match(monthlyPayrollLines(s).join(' '),/sin comida ni transporte.*faltan 11,00/);
});
