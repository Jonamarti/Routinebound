import test from 'node:test';
import assert from 'node:assert/strict';
import {maxMoneyCents} from '../web/domain/economy.mjs';
import {fileUnemploymentClaim,resolveUnemploymentClaim,settleUnemploymentBenefit,
 countQualifyingMinutes,nextUnemploymentBenefitMinute,validateUnemploymentAward} from '../web/domain/unemployment-benefit.mjs';

const facts=()=>({policy:{id:'qa-only',lookbackMinutes:1000,minimumContributionMinutes:500,decisionDelayMinutes:100},
 employment:{status:'unemployed',sinceMinute:2000},contributions:[{from:500,to:1200},{from:1400,to:1800}],
 schedule:[{dueMinute:44640,amountCents:'12000'},{dueMinute:84960,amountCents:'12000'}],minute:2200});
const app=(actorId='p')=>fileUnemploymentClaim({claimId:'qa-'+actorId,actorId,minute:2100});
const claim=(actorId='p')=>resolveUnemploymentClaim(app(actorId),facts()).state;
const pay=(minute=44640)=>({minute,employment:facts().employment,beneficiaryCents:'7',fundCents:'24000'});

test('eligibility clips completed work to the configured lookback',()=>{
 assert.equal(countQualifyingMinutes(facts().contributions,1000,2000),600);
 const r=resolveUnemploymentClaim(app(),facts());
 assert.equal(r.status,'awarded');assert.equal(r.qualifyingMinutes,600);
 assert.equal(nextUnemploymentBenefitMinute(r.state),44640);
});
test('reject overlap, duplicate and work not yet completed at unemployment',()=>{
 for(const bad of [[{from:0,to:5},{from:0,to:5}],[{from:0,to:10},{from:5,to:11}],[{from:0,to:21}],[{from:1,to:1}]])
  assert.throws(()=>countQualifyingMinutes(bad,0,20),{code:'INVALID_CONTRIBUTION_HISTORY'});
});
test('filing is explicit and the configured decision delay is observed',()=>{
 const f=facts();f.minute=2199;
 assert.equal(resolveUnemploymentClaim(app(),f).status,'pending');
 f.minute++;assert.equal(resolveUnemploymentClaim(app(),f).status,'awarded');
 assert.throws(()=>resolveUnemploymentClaim(null,f),{code:'INVALID_BENEFIT_APPLICATION'});
});
test('employment status and insufficient contributions deny distinctly',()=>{
 const f=facts();f.employment={status:'employed',sinceMinute:2150};
 assert.equal(resolveUnemploymentClaim(app(),f).reason,'employed');
 f.employment={status:'unemployed',sinceMinute:2150};
 assert.equal(resolveUnemploymentClaim(app(),f).reason,'not_unemployed_at_application');
 f.employment=facts().employment;f.contributions=[];
 assert.equal(resolveUnemploymentClaim(app(),f).reason,'insufficient_contributions');
});
test('invalid schedule cannot create a backdated or duplicate payment',()=>{
 for(const minute of [2200,84960]) {
  const f=facts();f.schedule[0].dueMinute=minute;
  assert.throws(()=>resolveUnemploymentClaim(app(),f),{code:'INVALID_BENEFIT_SCHEDULE'});
 }
});
test('settlement moves exact cents between separately supplied balances',()=>{
 const s=claim(),p=pay();Object.freeze(s);Object.freeze(p);
 const r=settleUnemploymentBenefit(s,p);
 assert.equal(r.status,'paid');assert.equal(r.beneficiaryCents,'12007');assert.equal(r.fundCents,'12000');
 assert.equal(BigInt(r.beneficiaryCents)+BigInt(r.fundCents),BigInt(p.beneficiaryCents)+BigInt(p.fundCents));
 assert.equal(s.paidCount,0);assert.equal(r.state.paidCount,1);assert.equal(r.receipt.installment,1);
});
test('JSON restore preserves past, repeat and exhaustion behavior',()=>{
 const p=pay();const first=settleUnemploymentBenefit(claim(),p);
 const loaded=JSON.parse(JSON.stringify(first.state));
 assert.equal(validateUnemploymentAward(loaded),true);
 assert.equal(settleUnemploymentBenefit(loaded,{...p,beneficiaryCents:first.beneficiaryCents,fundCents:first.fundCents}).status,
  'already_settled_or_past');
 const next=settleUnemploymentBenefit(loaded,{...p,minute:84960,beneficiaryCents:first.beneficiaryCents,fundCents:first.fundCents});
 assert.equal(next.fundCents,'0');assert.equal(next.beneficiaryCents,'24007');assert.equal(next.receipt.installment,2);
 assert.equal(nextUnemploymentBenefitMinute(next.state),null);
 assert.equal(settleUnemploymentBenefit(next.state,{...p,minute:84961}).status,'exhausted');
});
test('too early, missed boundary or reemployment never produce cash',()=>{
 const s=claim();
 for(const [p,out] of [[pay(44639),'not_due'],[pay(44641),'reconciliation_required'],
  [{...pay(),employment:{status:'employed',sinceMinute:44640}},'employment_reconciliation_required'],
  [{...pay(),employment:{status:'unemployed',sinceMinute:43000}},'employment_reconciliation_required']]){
  const r=settleUnemploymentBenefit(s,p);assert.equal(r.status,out);assert.equal(r.state,s);
  assert.equal(r.receipt,null);assert.equal(r.fundCents,p.fundCents);assert.equal(r.beneficiaryCents,p.beneficiaryCents);
 }
});
test('fund shortage and cent overflow leave the prior award intact',()=>{
 const s=claim(),p=pay();Object.freeze(s);
 assert.equal(settleUnemploymentBenefit(s,{...p,fundCents:'11999'}).status,'fund_insufficient');
 assert.throws(()=>settleUnemploymentBenefit(s,{...p,beneficiaryCents:maxMoneyCents}),{code:'MONEY_OVERFLOW'});
 assert.equal(s.paidCount,0);assert.equal(s.lastReceipt,null);
});
test('same rules for Alex and NPC; receipts retain actor identity',()=>{
 const a=settleUnemploymentBenefit(claim('p'),pay()),b=settleUnemploymentBenefit(claim('npc.1'),pay());
 assert.equal(a.beneficiaryCents,b.beneficiaryCents);assert.equal(a.fundCents,b.fundCents);
 assert.notEqual(a.receipt.actorId,b.receipt.actorId);
 assert.throws(()=>validateUnemploymentAward({...a.state,lastReceipt:b.receipt}),{code:'INVALID_BENEFIT_RECEIPT'});
});
