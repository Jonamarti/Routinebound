import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceMonthlyPayroll,createMonthlyPayroll,enableMonthlyPayrollContributionEvidence,
 validateMonthlyPayroll} from '../web/domain/monthly-payroll.mjs';

const due=31*1440;
const start=(at=due-60)=>enableMonthlyPayrollContributionEvidence(createMonthlyPayroll({minute:at}));
const move=(state,to,n,rate='900',balance='0')=>advanceMonthlyPayroll(state,balance,{
 from:state.throughMinute,to,paidMinutes:n,hourlyRateCents:rate
});

test('confirmed payroll work merges adjacency, preserves unpaid gaps and seals only at pay',()=>{
 let s=start();
 s=move(s,due-50,10).state;s=move(s,due-40,10).state;
 s=move(s,due-30,0).state;
 s=move(s,due-25,5).state;
 assert.deepEqual(s.contributionEvidence.open.spans,[{from:due-60,to:due-40},{from:due-30,to:due-25}]);
 assert.equal(s.contributionEvidence.settled,null);
 const p=move(s,due,25);
 assert.equal(p.receipt.amountCents,'750');
 assert.deepEqual(p.state.contributionEvidence.settled,{payMinute:due,amountCents:'750',
  spans:[{from:due-60,to:due-40},{from:due-30,to:due}],unlocatedMinutes:0});
 assert.deepEqual(p.state.contributionEvidence.open,{spans:[],unlocatedMinutes:0});
});

test('mixed aggregate minutes are counted as unlocated and not invented as contiguous',()=>{
 let s=start(due-10);
 s=move(s,due-5,2).state;
 const p=move(s,due,5);
 assert.equal(p.receipt.amountCents,'105');
 assert.deepEqual(p.state.contributionEvidence.settled.spans,[{from:due-5,to:due}]);
 assert.equal(p.state.contributionEvidence.settled.unlocatedMinutes,2);
});

test('the legacy state is unchanged, and the optional record is not inferred retroactively',()=>{
 let s=createMonthlyPayroll({minute:due-20});
 s=move(s,due-10,10).state;
 assert.equal(Object.hasOwn(s,'contributionEvidence'),false);
 assert.throws(()=>enableMonthlyPayrollContributionEvidence(s),{code:'PAYROLL_EVIDENCE_REQUIRES_NEW_PAYROLL'});
 const p=move(start(due-1),due,1,'1');
 assert.equal(p.receipt.amountCents,'0');
 assert.deepEqual(p.state.contributionEvidence.settled.spans,[]);
});

test('a restored payroll rejects misattributed settlements and non-canonical spans',()=>{
 const p=move(start(),due,60);
 const loaded=JSON.parse(JSON.stringify(p.state));
 assert.equal(validateMonthlyPayroll(loaded),true);
 assert.throws(()=>validateMonthlyPayroll({...loaded,contributionEvidence:{...loaded.contributionEvidence,
  settled:{...loaded.contributionEvidence.settled,payMinute:due-1}}}),{code:'INVALID_PAYROLL_EVIDENCE'});
 const q=move(start(),due-20,40).state;
 assert.throws(()=>validateMonthlyPayroll({...q,contributionEvidence:{...q.contributionEvidence,
  open:{spans:[{from:due-60,to:due-50},{from:due-50,to:due-20}],unlocatedMinutes:0}}}),
  {code:'INVALID_PAYROLL_EVIDENCE'});
});
