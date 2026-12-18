import test from 'node:test';
import assert from 'node:assert/strict';
import {createMonthlyPayroll,advanceMonthlyPayroll,validateMonthlyPayroll,monthlyPayrollView,nextMonthlyPayMinute} from '../web/domain/monthly-payroll.mjs';
import {MAX_MINUTE} from '../web/domain/clock.mjs';
import {maxMoneyCents} from '../web/domain/economy.mjs';

const m=(y,month,d,h=0,min=0)=>(Date.UTC(y,month-1,d,h,min)-Date.UTC(2030,0,1))/60000;
const tick=(state,liquidCents,to,paidMinutes=0,extra={})=>advanceMonthlyPayroll(state,liquidCents,{from:state.throughMinute,to,paidMinutes,...extra});

test('default salary remains a right until the next month begins',()=>{
 const s=createMonthlyPayroll({minute:0});
 const r=tick(s,'10000',480,480);
 assert.equal(r.liquidCents,'10000');assert.equal(r.state.pendingCents,'7200');
 assert.equal(r.accrual.amountCents,'7200');assert.deepEqual(r.cashEntries,[]);
 assert.equal(monthlyPayrollView(r.state).nextPayMinute,m(2030,2,1));
 const p=tick(r.state,'9000',m(2030,2,1));
 assert.equal(p.liquidCents,'16200');assert.equal(p.state.pendingCents,'0');
 assert.equal(p.receipt.amountCents,'7200');assert.equal(p.receipt.periodStartMinute,0);
 assert.equal(p.cashEntries.length,1);assert.equal(p.cashEntries[0].reason,'payroll.payment');
 assert.equal(s.pendingCents,'0');
});
test('hire on day 25 and pay on 30 only what was actually worked',()=>{
 const from=m(2030,1,25),due=m(2030,1,30);
 const s=createMonthlyPayroll({minute:from,payDay:30});
 const r=tick(s,'500',due,120,{practiceMinutes:90});
 assert.equal(r.liquidCents,'2300');assert.equal(r.receipt.amountCents,'1800');
 assert.deepEqual(r.receipt,{periodStartMinute:from,cutoffMinute:due,payMinute:due,amountCents:'1800'});
 assert.equal(r.accrual.practiceMinutes,90);
});
test('short months, leap year and year rollover are exact',()=>{
 assert.equal(nextMonthlyPayMinute(m(2030,1,31),31),m(2030,2,28));
 assert.equal(nextMonthlyPayMinute(m(2032,1,31),31),m(2032,2,29));
 assert.equal(nextMonthlyPayMinute(m(2100,1,31),31),m(2100,2,28));
 assert.equal(nextMonthlyPayMinute(m(2030,12,31),31),m(2031,1,31));
 assert.equal(nextMonthlyPayMinute(m(2030,12,31),1),m(2031,1,1));
 assert.equal(nextMonthlyPayMinute(MAX_MINUTE,1),null);
});
test('activation on a pay date does not invent an earlier payment',()=>{
 const at=m(2030,2,1);
 const s=createMonthlyPayroll({minute:at});
 assert.equal(s.lastReceipt,null);assert.equal(s.pendingCents,'0');
 const r=tick(s,'100',at+1);
 assert.equal(r.liquidCents,'100');assert.equal(r.receipt,null);
 assert.equal(monthlyPayrollView(r.state).nextPayMinute,m(2030,3,1));
});
test('work in final elapsed minute is included once and duplicate spans reject',()=>{
 const due=m(2030,2,1),s=createMonthlyPayroll({minute:due-1});
 const r=tick(s,'0',due,1);
 assert.equal(r.liquidCents,'15');assert.equal(r.receipt.amountCents,'15');
 assert.throws(()=>advanceMonthlyPayroll(r.state,r.liquidCents,{from:due-1,to:due,paidMinutes:1}),{code:'INVALID_PAYROLL_SPAN'});
 const after=tick(r.state,r.liquidCents,due+1,1);
 assert.equal(after.liquidCents,'15');assert.equal(after.state.pendingCents,'15');assert.equal(after.receipt,null);
});
test('fractional cents and unpaid time survive JSON reload and pay boundary',()=>{
 const due=m(2030,2,1);
 let s=createMonthlyPayroll({minute:due-2,remainder:59}),cash='0';
 let r=tick(s,cash,due-1,1,{hourlyRateCents:'1'});
 assert.equal(r.state.pendingCents,'1');assert.equal(r.state.remainder,0);
 s=JSON.parse(JSON.stringify(r.state));
 r=tick(s,cash,due,1,{hourlyRateCents:'1'});
 assert.equal(r.liquidCents,'1');assert.equal(r.state.remainder,1);
 r=tick(JSON.parse(JSON.stringify(r.state)),r.liquidCents,due+59,59,{hourlyRateCents:'1'});
 assert.equal(r.state.pendingCents,'1');assert.equal(r.state.remainder,0);
 const unpaid=tick(r.state,r.liquidCents,due+60,0);
 assert.equal(unpaid.accrual,null);assert.equal(unpaid.state.pendingCents,'1');
});
test('slicing a paid span does not change canonical salary facts',()=>{
 const due=m(2030,2,1),start=due-60,s=createMonthlyPayroll({minute:start});
 const whole=tick(s,'100',due,60,{hourlyRateCents:'901'});
 let state=s,liquidCents='100';
 for(let i=1;i<=60;i++){const r=tick(state,liquidCents,start+i,1,{hourlyRateCents:'901'});({state,liquidCents}=JSON.parse(JSON.stringify(r)));}
 assert.deepEqual(state,whole.state);assert.equal(liquidCents,whole.liquidCents);
});
test('unemployed periods have no cash transfer, even if cash is negative',()=>{
 const s=createMonthlyPayroll({minute:0});
 const r=tick(s,'-100',m(2030,2,1));
 assert.equal(r.liquidCents,'-100');assert.equal(r.receipt.amountCents,'0');assert.deepEqual(r.cashEntries,[]);
 const p=tick(r.state,r.liquidCents,m(2030,3,1));
 assert.equal(p.receipt.periodStartMinute,m(2030,2,1));assert.equal(p.liquidCents,'-100');
});
test('crossing a settlement without a split is rejected',()=>{
 const s=createMonthlyPayroll({minute:0});
 assert.throws(()=>tick(s,'0',m(2030,2,1)+1),{code:'PAYROLL_BOUNDARY_REQUIRED'});
 assert.throws(()=>tick(s,'0',1,2),{code:'INVALID_ACTIVITY_MINUTES'});
 assert.throws(()=>tick(s,'0',0),{code:'INVALID_PAYROLL_SPAN'});
});
test('overflow rejects the whole payment without mutating state or cash',()=>{
 const due=m(2030,2,1),s=createMonthlyPayroll({minute:due-1});
 const before=JSON.stringify(s);
 assert.throws(()=>tick(s,maxMoneyCents,due,1),{code:'MONEY_OVERFLOW'});
 assert.equal(JSON.stringify(s),before);
});
test('invalid saved states and tampered receipts fail closed',()=>{
 const s=createMonthlyPayroll({minute:0});
 for(const patch of [{pendingCents:'-1'},{pendingCents:'1'},{payDay:32},{remainder:60},{throughMinute:-1},{throughMinute:m(2030,2,1)},{extra:true}]){
  assert.throws(()=>validateMonthlyPayroll({...s,...patch}));
 }
 const p=tick(s,'0',m(2030,2,1)).state;
 assert.throws(()=>validateMonthlyPayroll({...p,lastReceipt:{...p.lastReceipt,payMinute:0}}));
 assert.throws(()=>validateMonthlyPayroll({...p,pendingCents:'1'}));
 const v=monthlyPayrollView(p);v.lastReceipt.amountCents='100';
 assert.equal(p.lastReceipt.amountCents,'0');
});
