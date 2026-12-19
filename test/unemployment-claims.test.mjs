import test from 'node:test';
import assert from 'node:assert/strict';
import {createUnemploymentClaims,validateUnemploymentClaims,recordUnemploymentApplication,
 recordUnemploymentDecision,settleRecordedUnemployment} from '../web/domain/unemployment-claims.mjs';

const opts=(overrides={})=>({policy:{id:'qa-only',lookbackMinutes:1000,minimumContributionMinutes:100,decisionDelayMinutes:5},
 employment:{status:'unemployed',sinceMinute:200},contributions:[{from:20,to:140}],
 schedule:[{dueMinute:300,amountCents:'600'}],minute:220,...overrides});
const input=(claimId='abc',actorId='p',minute=210)=>({claimId,actorId,minute});
const filed=(ledger=createUnemploymentClaims(),params=input())=>recordUnemploymentApplication(ledger,params).ledger;
const awarded=(ledger=filed(),claimId='abc',parameters=opts())=>recordUnemploymentDecision(ledger,claimId,parameters).ledger;
const payment=(changes={})=>({minute:300,employment:{status:'unemployed',sinceMinute:200},beneficiaryCents:'40',fundCents:'600',...changes});

test('same filing is idempotent and a reused ID cannot target someone else',()=>{
 const ledger=filed(), again=recordUnemploymentApplication(ledger,input());
 assert.equal(again.status,'already_filed');assert.equal(again.ledger,ledger);
 assert.throws(()=>recordUnemploymentApplication(ledger,input('abc','other')),{code:'DUPLICATE_CLAIM_ID'});
});
test('pending resolutions and denials do not claim any paid work',()=>{
 const l=filed();
 assert.equal(recordUnemploymentDecision(l,'abc',opts({minute:214})).ledger,l);
 const r=recordUnemploymentDecision(l,'abc',opts({contributions:[]}));
 assert.equal(r.reason,'insufficient_contributions');assert.deepEqual(r.ledger.claims[0].used,[]);
 assert.equal(recordUnemploymentDecision(r.ledger,'abc',opts()).status,'already_decided');
});
test('reserve only minimum work; same spell cannot grant a second award',()=>{
 const l=awarded();
 assert.deepEqual(l.claims[0].used,[{from:20,to:120}]);
 assert.equal(recordUnemploymentDecision(l,'abc',opts()).ledger,l);
 const b=filed(l,input('def','p',225));
 const r=recordUnemploymentDecision(b,'def',opts({minute:230}));
 assert.equal(r.reason,'spell_already_awarded'); assert.equal(r.ledger.claims[1].award,null);
});
test('a different employment spell cannot create a concurrent payable award',()=>{
 const l=filed(awarded(),input('def','p',410));
 const r=recordUnemploymentDecision(l,'def',opts({employment:{status:'unemployed',sinceMinute:400},
  schedule:[{dueMinute:500,amountCents:'600'}],minute:420}));
 assert.equal(r.reason,'active_award');
});
test('consumed work is unavailable on a later claim even after payments were exhausted',()=>{
 const settled=settleRecordedUnemployment(awarded(),'abc',payment()).ledger;
 const l=filed(settled,input('def','p',410));
 const newer={employment:{status:'unemployed',sinceMinute:400},
  schedule:[{dueMinute:500,amountCents:'600'}],minute:420};
 assert.equal(recordUnemploymentDecision(l,'def',opts(newer)).reason,'insufficient_contributions');
 // 20 untouched minutes of the first interval plus 80 from a new interval.
 const r=recordUnemploymentDecision(l,'def',opts({...newer,contributions:[{from:20,to:140},{from:250,to:330}]}));
 assert.equal(r.status,'awarded');assert.deepEqual(r.ledger.claims[1].used,[{from:120,to:140},{from:250,to:330}]);
});
test('actor budgets remain separate even when their historical work overlaps in time',()=>{
 const l=filed(awarded(),input('def','npc.1',210));
 const r=recordUnemploymentDecision(l,'def',opts());
 assert.equal(r.status,'awarded');assert.equal(r.ledger.claims[1].award.actorId,'npc.1');
 assert.equal(validateUnemploymentClaims(r.ledger),true);
});
test('ledger restoration cannot pay again, and failed transfer does not commit',()=>{
 const l=awarded();
 const denied=settleRecordedUnemployment(l,'abc',payment({fundCents:'599'}));
 assert.equal(denied.ledger,l);assert.equal(denied.fundCents,'599');
 const paid=settleRecordedUnemployment(l,'abc',payment());
 assert.equal(paid.ledger.claims[0].award.paidCount,1);
 assert.equal(paid.beneficiaryCents,'640');assert.equal(paid.fundCents,'0');
 const restored=JSON.parse(JSON.stringify(paid.ledger));
 const retry=settleRecordedUnemployment(restored,'abc',payment({fundCents:'600',beneficiaryCents:'640'}));
 assert.equal(retry.status,'already_settled_or_past');assert.equal(retry.ledger,restored);
 assert.equal(retry.receipt,null);
});
test('tampered saved claims cannot allocate the same contributions twice',()=>{
 const paid=settleRecordedUnemployment(awarded(),'abc',payment()).ledger;
 const r=recordUnemploymentDecision(filed(paid,input('def','p',410)),'def',opts({
  employment:{status:'unemployed',sinceMinute:400},schedule:[{dueMinute:500,amountCents:'600'}],
  contributions:[{from:250,to:350}],minute:420}));
 r.ledger.claims[1].used=[{from:20,to:120}];
 assert.throws(()=>validateUnemploymentClaims(r.ledger),{code:'REUSED_CONTRIBUTIONS'});
});
