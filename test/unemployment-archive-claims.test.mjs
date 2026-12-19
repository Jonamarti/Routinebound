import test from 'node:test';
import assert from 'node:assert/strict';
import {advanceMonthlyPayroll,createMonthlyPayroll,enableMonthlyPayrollContributionEvidence} from '../web/domain/monthly-payroll.mjs';
import {createContributionArchive,archiveSettledContributionPeriod} from '../web/domain/contribution-archive.mjs';
import {createUnemploymentClaims,recordUnemploymentApplication,recordUnemploymentDecisionFromArchive,
 recordUnemploymentDecisionFromHistory,settleRecordedUnemployment} from '../web/domain/unemployment-claims.mjs';

import {createEmploymentHistory,recordEmploymentEvent} from '../web/domain/employment-history.mjs';

const payday=31*1440, second=59*1440, start=payday-60;
const policy={id:'test',lookbackMinutes:60,minimumContributionMinutes:30,decisionDelayMinutes:2};
const open=(actorId='p',since=payday)=>recordUnemploymentApplication(createUnemploymentClaims(),
 {claimId:'c',actorId,minute:since+2}).ledger;
function query(archive,{since=payday,minute=since+4,...extra}={}){
 return {archive,policy,employment:{status:'unemployed',sinceMinute:since},
  minute,schedule:[{dueMinute:minute+4,amountCents:'100'}],...extra};
}
function fixture(paidMinutes=60,actorId='p'){
 const payroll=enableMonthlyPayrollContributionEvidence(createMonthlyPayroll({minute:start}));
 const initial=createContributionArchive(actorId,payroll);
 const step=(p,to,paidMinutes)=>advanceMonthlyPayroll(p,'0',{from:p.throughMinute,to,paidMinutes}).state;
 const atFirst=step(payroll,payday,paidMinutes);
 const first=archiveSettledContributionPeriod(initial,actorId,atFirst).archive;
 const next=step(step(atFirst,payday+10,10),second,0);
 const closed=archiveSettledContributionPeriod(first,actorId,next).archive;
 return {initial,first,closed};
}
const decide=(ledger,input)=>recordUnemploymentDecisionFromArchive(ledger,'c',input);

test('actor payroll receipt through stored JSON can fund exactly one adjudicated fictional claim',()=>{
 const l=open(),data=fixture();
 const award=decide(l,query(JSON.parse(JSON.stringify(data.first))));
 assert.equal(award.status,'awarded');
 assert.deepEqual(award.ledger.claims[0].used,[{from:start,to:start+30}]);
 assert.equal(decide(award.ledger,query(null)).status,'already_decided');
 const funds={minute:payday+8,employment:{status:'unemployed',sinceMinute:payday},
  beneficiaryCents:'20',fundCents:'200'};
 const paid=settleRecordedUnemployment(award.ledger,'c',funds);
 assert.deepEqual([paid.status,paid.beneficiaryCents,paid.fundCents],['paid','120','100']);
 assert.equal(settleRecordedUnemployment(paid.ledger,'c',{...funds,beneficiaryCents:'120',fundCents:'100'}).status,
  'already_settled_or_past');
});
test('absent archive, no settled months and missing historical prefix are not treated as lack of eligibility',()=>{
 const l=open(),data=fixture();
 for(const input of [query(null),query(data.initial),query(data.first,{policy:{...policy,lookbackMinutes:61}})]){
  assert.deepEqual(decide(l,input),{status:'pending',reason:'missing_contribution_period',ledger:l});
 }
});
test('a later archive cannot backdate an adjudication into a month still open at its decision time',()=>{
 const since=payday+10,l=open('p',since),data=fixture();
 assert.deepEqual(decide(l,query(data.closed,{since})),
  {status:'pending',reason:'missing_contribution_period',ledger:l});
 assert.equal(decide(l,query(data.closed,{since,minute:second})).status,'awarded');
});
test('unlocated work leaves the ledger untouched and cannot be replaced by supplied generic spans',()=>{
 const l=open(),data=fixture(35);
 assert.deepEqual(decide(l,query(data.first,{contributions:[{from:start,to:payday}]})),
  {status:'pending',reason:'unlocated_contribution_work',ledger:l});
});
test('fully observed zero work is distinguishable from missing history',()=>{
 const l=open(),data=fixture(0);
 const result=decide(l,query(data.first));
 assert.equal(result.status,'denied');assert.equal(result.reason,'insufficient_contributions');
 assert.deepEqual(result.ledger.claims[0].used,[]);
});
test('different actors cannot share an archive',()=>{
 assert.throws(()=>decide(open(),query(fixture(60,'other').first)),{code:'CLAIM_CONTRIBUTION_ACTOR_MISMATCH'});
});
test('delay, already employed, and an empty epoch window are decided without requiring an archive',()=>{
 const l=open();
 assert.equal(decide(l,query(null,{minute:payday+2})).reason,'decision_delay');
 assert.equal(decide(l,query(null,{employment:{status:'employed',sinceMinute:payday}})).reason,'employed');
 assert.equal(decide(open('p',0),query(null,{since:0})).reason,'insufficient_contributions');
});

test('employment and payroll archives jointly support one decision without inventing employment',()=>{
 const l=open(),data=fixture();
 const update=(h,eventId,kind,minute,relationshipId,more={})=>recordEmploymentEvent(h,
  {actorId:'p',eventId,kind,minute,relationshipId,...more}).history;
 const empty=createEmploymentHistory('p');
 const hired=update(empty,'hire','hire',start,'shop');
 const lost=update(hired,'lost','separate',payday,'shop');
 const laterRehire=update(lost,'later','hire',payday+5,'other');
 const decideByHistory=(history,extra={})=>recordUnemploymentDecisionFromHistory(l,'c',
  {...query(data.first),history,...extra});
 for(const h of [null,empty,update(empty,'late','hire',payday+3,'shop')]){
  assert.deepEqual(decideByHistory(h),{status:'pending',reason:'missing_employment_history',ledger:l});
 }
 assert.throws(()=>decideByHistory(createEmploymentHistory('other')),{code:'CLAIM_EMPLOYMENT_ACTOR_MISMATCH'});
 assert.deepEqual(decideByHistory(lost,{archive:null}),
  {status:'pending',reason:'missing_contribution_period',ledger:l});
 assert.equal(decideByHistory(lost,{minute:payday+2}).reason,'decision_delay');
 const restored=JSON.parse(JSON.stringify(laterRehire));
 const award=decideByHistory(restored,{employment:{status:'employed',sinceMinute:start}});
 assert.equal(award.status,'awarded');
 assert.deepEqual(award.ledger.claims[0].used,[{from:start,to:start+30}]);
 assert.equal(decideByHistory(laterRehire,{minute:payday+5}).reason,'employed');
 const moved=update(hired,'transfer','transfer',payday,'shop',{nextRelationshipId:'other'});
 assert.equal(decideByHistory(moved).reason,'employed');
 const differentSpell=update(laterRehire,'nextLoss','separate',payday+6,'other');
 assert.equal(decideByHistory(differentSpell,{minute:payday+6}).reason,'not_unemployed_at_application');
});
