// #124 F2: inactive claim ledger. The caller must pass authoritative employment
// and actual contributions, and atomically persist the returned ledger + balances.
import {validMinute} from './clock.mjs';
import {countQualifyingMinutes,fileUnemploymentClaim,resolveUnemploymentClaim,
 settleUnemploymentBenefit,unemploymentDecisionReadiness,validateUnemploymentAward} from './unemployment-benefit.mjs';

import {contributionArchiveWindow,validateContributionArchive} from './contribution-archive.mjs';
import {employmentAt} from './employment-history.mjs';

const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
const byStart=(a,b)=>a.from-b.from||a.to-b.to;
const overlaps=(a,b)=>a.from<b.to&&b.from<a.to;
const sameApplication=(a,b)=>a.claimId===b.claimId&&a.actorId===b.actorId&&a.applicationMinute===b.applicationMinute;
const sortSpans=rows=>rows.slice().sort(byStart);

export function createUnemploymentClaims() {return {version:1,claims:[]};}
export function validateUnemploymentClaims(ledger) {
 check(ledger?.version===1&&Array.isArray(ledger.claims),'INVALID_CLAIMS_LEDGER');
 const ids=new Set(),awards=new Map(),claimedSpells=new Map(),active=new Set();
 for(const r of ledger.claims) {
  check(r?.application?.version===1&&Array.isArray(r.used),'INVALID_CLAIM_RECORD');
  fileUnemploymentClaim({...r.application,minute:r.application.applicationMinute});
  const a=r.application;
  check(!ids.has(a.claimId),'DUPLICATE_CLAIM_ID');ids.add(a.claimId);
  if(r.status==='pending') {
   check(r.decisionMinute===null&&r.reason===null&&r.award===null&&r.used.length===0,'INVALID_CLAIM_RECORD');
  } else {
   check(validMinute(r.decisionMinute)&&r.decisionMinute>=a.applicationMinute,'INVALID_CLAIM_RECORD');
   if(r.status==='denied') {
    check(['employed','not_unemployed_at_application','insufficient_contributions','active_award','spell_already_awarded']
     .includes(r.reason)&&r.award===null&&r.used.length===0,'INVALID_CLAIM_RECORD');
   } else {
    check(r.status==='awarded'&&r.reason===null,'INVALID_CLAIM_RECORD');
    validateUnemploymentAward(r.award);
    check(sameApplication(r.award,a)&&r.award.resolutionMinute===r.decisionMinute,'INVALID_AWARD_OWNER');
    check(countQualifyingMinutes(r.used,0,r.award.unemploymentSinceMinute)===r.award.qualifyingMinutes,
     'INVALID_USED_CONTRIBUTIONS');
    const spells=claimedSpells.get(a.actorId)??new Set();
    check(!spells.has(r.award.unemploymentSinceMinute),'DUPLICATE_BENEFIT_SPELL');
    spells.add(r.award.unemploymentSinceMinute);claimedSpells.set(a.actorId,spells);
    if(r.award.paidCount<r.award.schedule.length) {
     check(!active.has(a.actorId),'MULTIPLE_ACTIVE_AWARDS');active.add(a.actorId);
    }
    const seen=awards.get(a.actorId)??[];
    check(r.used.every(s=>!seen.some(p=>overlaps(s,p))),'REUSED_CONTRIBUTIONS');
    awards.set(a.actorId,seen.concat(r.used));
   }
  }
 }
 return true;
}
const current=(ledger,id)=>{
 const i=ledger.claims.findIndex(r=>r.application.claimId===id);
 check(i>=0,'CLAIM_NOT_FOUND');return [i,ledger.claims[i]];
};
function replace(ledger,i,row){
 const next={...ledger,claims:ledger.claims.map((r,j)=>i===j?row:r)};
 validateUnemploymentClaims(next);return next;
}

export function recordUnemploymentApplication(ledger,input) {
 validateUnemploymentClaims(ledger);
 const application=fileUnemploymentClaim(input), before=ledger.claims.find(r=>r.application.claimId===application.claimId);
 if(before) {
  check(sameApplication(before.application,application),'DUPLICATE_CLAIM_ID');
  return {status:'already_filed',ledger};
 }
 const row={application,status:'pending',decisionMinute:null,reason:null,award:null,used:[]};
 return {status:'filed',ledger:{...ledger,claims:[...ledger.claims,row]}};
}

// Validate ordering/non-overlap on the complete supplied evidence before clipping.
function available(inputs,prior,from,to){
 countQualifyingMinutes(inputs,from,to);
 const used=sortSpans(prior),result=[];
 for(const raw of inputs) {
  let left=Math.max(from,raw.from);
  for(const s of used) {
   if(s.to<=left)continue;
   if(s.from>=raw.to)break;
   if(left<s.from)result.push({from:left,to:s.from});
   left=Math.max(left,s.to);
   if(left>=raw.to)break;
  }
  if(left<raw.to)result.push({from:left,to:raw.to});
 }
 return result;
}
// Reserve only the configured minimum, not the claimant's whole work history.
// Earliest qualifying minutes first is an explicit deterministic lab policy.
function takeMinimum(rows,total){
 let left=total;const out=[];
 for(const r of rows) {
  if(left===0)break;
  const n=Math.min(r.to-r.from,left);
  if(n>0)out.push({from:r.from,to:r.from+n});
  left-=n;
 }
 return out;
}

export function recordUnemploymentDecision(ledger,claimId,inputs) {
 validateUnemploymentClaims(ledger);
 const [i,r]=current(ledger,claimId);
 if(r.status!=='pending')return {status:'already_decided',reason:r.reason,ledger};
 const basic=resolveUnemploymentClaim(r.application,inputs);
 if(basic.status==='pending')return {status:'pending',reason:basic.reason,ledger};
 const denied=reason=>({status:'denied',reason,
  ledger:replace(ledger,i,{...r,status:'denied',decisionMinute:inputs.minute,reason})});
 if(basic.status==='denied')return denied(basic.reason);
 const own=ledger.claims.filter(c=>c.award&&c.application.actorId===r.application.actorId);
 if(own.some(c=>c.award.unemploymentSinceMinute===basic.state.unemploymentSinceMinute))return denied('spell_already_awarded');
 if(own.some(c=>c.award.paidCount<c.award.schedule.length))return denied('active_award');
 const cutoff=basic.state.unemploymentSinceMinute, policy=inputs.policy;
 const remaining=available(inputs.contributions,own.flatMap(c=>c.used),Math.max(0,cutoff-policy.lookbackMinutes),cutoff);
 const used=takeMinimum(remaining,policy.minimumContributionMinutes);
 const decision=resolveUnemploymentClaim(r.application,{...inputs,contributions:used});
 if(decision.status!=='awarded')return denied(decision.reason);
 return {status:'awarded',reason:null,ledger:replace(ledger,i,
  {...r,status:'awarded',decisionMinute:inputs.minute,award:decision.state,used})};
}

// #124 F5: optional authoritative adapter, not called by either live engine.
// The current decision can only see periods already settled at its timestamp.
export function recordUnemploymentDecisionFromArchive(ledger,claimId,{archive,...inputs}) {
 validateUnemploymentClaims(ledger);
 const [,record]=current(ledger,claimId);
 if(record.status!=='pending')return {status:'already_decided',reason:record.reason,ledger};
 const gate=unemploymentDecisionReadiness(record.application,inputs);
 const decide=contributions=>recordUnemploymentDecision(ledger,claimId,{...inputs,contributions});
 if(gate.status!=='check_contributions'||gate.from===gate.to)return decide([]);
 const hold=reason=>({status:'pending',reason,ledger});
 if(archive==null)return hold('missing_contribution_period');
 validateContributionArchive(archive);
 check(archive.actorId===record.application.actorId,'CLAIM_CONTRIBUTION_ACTOR_MISMATCH');
 const availableArchive={...archive,periods:archive.periods.filter(p=>p.to<=inputs.minute)};
 const evidence=contributionArchiveWindow(availableArchive,gate.from,gate.to);
 if(evidence.coverage==='missing_period')return hold('missing_contribution_period');
 if(evidence.coverage==='unlocated_work')return hold('unlocated_contribution_work');
 return decide(evidence.spans);
}

// #124 F7: derive employment at the two relevant instants. Missing
// evidence is pending, not a fictional loss of work or a reason to deny.
// Deliberately inactive: no engine currently supplies accepted job events.
export function recordUnemploymentDecisionFromHistory(ledger,claimId,{archive,history,policy,minute,schedule}) {
 validateUnemploymentClaims(ledger);
 const [,record]=current(ledger,claimId);
 if(record.status!=='pending')return {status:'already_decided',reason:record.reason,ledger};
 const application=record.application;
 check(validMinute(minute)&&minute>=application.applicationMinute,'INVALID_BENEFIT_APPLICATION');
 if(history!=null)check(history.actorId===application.actorId,'CLAIM_EMPLOYMENT_ACTOR_MISMATCH');
 const pending=()=>({status:'pending',reason:'missing_employment_history',ledger});
 if(history==null)return pending();
 const filed=employmentAt(history,application.applicationMinute);
 const now=employmentAt(history,minute);
 if(filed.status==='unknown'||now.status==='unknown')return pending();
 return recordUnemploymentDecisionFromArchive(ledger,claimId,{archive,policy,minute,schedule,employment:now});
}

export function settleRecordedUnemployment(ledger,claimId,cash) {
 validateUnemploymentClaims(ledger);
 const [i,r]=current(ledger,claimId);
 check(r.status==='awarded','CLAIM_NOT_AWARDED');
 const result=settleUnemploymentBenefit(r.award,cash);
 const next=result.status==='paid'?replace(ledger,i,{...r,award:result.state}):ledger;
 return {status:result.status,ledger:next,beneficiaryCents:result.beneficiaryCents,
  fundCents:result.fundCents,receipt:result.receipt};
}
