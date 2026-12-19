// #124 F1: pure domain contract, deliberately not imported by the game.
// Neither this module nor the fixture prescribes live-world rates or terms.
import {validMinute} from './clock.mjs';
import {validMoney,canAfford,checkedAdd} from './economy.mjs';

const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
const positiveMoney=x=>validMoney(x)&&BigInt(x)>0n;
const id=x=>typeof x==='string'&&/^[A-Za-z0-9._-]{1,96}$/.test(x);
const duration=x=>validMinute(x)&&x>0;
const canonicalBalances=(beneficiaryCents,fundCents)=>{
 check(validMoney(beneficiaryCents)&&validMoney(fundCents)&&BigInt(fundCents)>=0n,'INVALID_BENEFIT_BALANCE');
};
function validatePolicy(p) {
 check(p&&id(p.id)&&duration(p.lookbackMinutes)&&duration(p.minimumContributionMinutes)&&
  p.minimumContributionMinutes<=p.lookbackMinutes&&validMinute(p.decisionDelayMinutes),'INVALID_BENEFIT_POLICY');
}
function validateSchedule(schedule,resolutionMinute) {
 check(Array.isArray(schedule)&&schedule.length>0&&schedule.length<=120&&schedule.every((entry,i)=>
  entry&&validMinute(entry.dueMinute)&&entry.dueMinute>(i?schedule[i-1].dueMinute:resolutionMinute)&&
  positiveMoney(entry.amountCents)),'INVALID_BENEFIT_SCHEDULE');
}
function employment(s) {
 check(s&&(s.status==='employed'||s.status==='unemployed')&&validMinute(s.sinceMinute),'INVALID_EMPLOYMENT_EVIDENCE');
 return s;
}

// Half-open, non-overlapping intervals of verified contribution, not agenda
// minutes. Clip to the configured retrospective window and job-loss boundary.
export function countQualifyingMinutes(intervals,from,to) {
 check(Array.isArray(intervals)&&validMinute(from)&&validMinute(to)&&from<=to,'INVALID_CONTRIBUTION_WINDOW');
 let minutes=0,previousEnd=0;
 for(const entry of intervals) {
  check(entry&&validMinute(entry.from)&&validMinute(entry.to)&&entry.from<entry.to&&
   entry.from>=previousEnd&&entry.to<=to,'INVALID_CONTRIBUTION_HISTORY');
  minutes+=Math.max(0,entry.to-Math.max(from,entry.from));
  previousEnd=entry.to;
 }
 return minutes;
}

export function fileUnemploymentClaim({claimId,actorId,minute}) {
 check(id(claimId)&&id(actorId)&&validMinute(minute),'INVALID_BENEFIT_APPLICATION');
 return {version:1,claimId,actorId,applicationMinute:minute};
}

// Claim timing and employment are evaluated before opening any contribution
// evidence. Reuse this exact retrospective window in the archive adapter.
export function unemploymentDecisionReadiness(application,{policy,employment:evidence,minute}) {
 check(application?.version===1&&id(application.claimId)&&id(application.actorId)&&
  validMinute(application.applicationMinute)&&validMinute(minute)&&minute>=application.applicationMinute,
  'INVALID_BENEFIT_APPLICATION');
 validatePolicy(policy);
 employment(evidence);
 check(evidence.sinceMinute<=minute,'INVALID_EMPLOYMENT_EVIDENCE');
 if(minute-application.applicationMinute<policy.decisionDelayMinutes)
  return {status:'pending',reason:'decision_delay',state:null};
 const facts={policyId:policy.id,decisionMinute:minute};
 if(evidence.status==='employed')return {status:'denied',reason:'employed',...facts,state:null};
 if(evidence.sinceMinute>application.applicationMinute)
  return {status:'denied',reason:'not_unemployed_at_application',...facts,state:null};
 const cutoff=evidence.sinceMinute;
 return {status:'check_contributions',from:Math.max(0,cutoff-policy.lookbackMinutes),to:cutoff,facts};
}

export function resolveUnemploymentClaim(application,{policy,employment,contributions,schedule,minute}) {
 const gate=unemploymentDecisionReadiness(application,{policy,employment,minute});
 if(gate.status!=='check_contributions')return gate;
 const cutoff=gate.to,facts=gate.facts;
 const qualifyingMinutes=countQualifyingMinutes(contributions,gate.from,cutoff);
 if(qualifyingMinutes<policy.minimumContributionMinutes)
  return {status:'denied',reason:'insufficient_contributions',qualifyingMinutes,...facts,state:null};
 validateSchedule(schedule,minute);
 const state={version:1,claimId:application.claimId,actorId:application.actorId,policyId:policy.id,
  unemploymentSinceMinute:cutoff,applicationMinute:application.applicationMinute,resolutionMinute:minute,
  qualifyingMinutes,schedule:schedule.map(({dueMinute,amountCents})=>({dueMinute,amountCents})),
  paidCount:0,lastReceipt:null};
 return {status:'awarded',reason:null,qualifyingMinutes,...facts,state};
}

export function validateUnemploymentAward(s) {
 check(s?.version===1&&id(s.claimId)&&id(s.actorId)&&id(s.policyId)&&
  validMinute(s.unemploymentSinceMinute)&&validMinute(s.applicationMinute)&&validMinute(s.resolutionMinute)&&
  s.unemploymentSinceMinute<=s.applicationMinute&&s.applicationMinute<=s.resolutionMinute&&
  duration(s.qualifyingMinutes)&&s.qualifyingMinutes<=s.unemploymentSinceMinute,'INVALID_BENEFIT_AWARD');
 validateSchedule(s.schedule,s.resolutionMinute);
 check(Number.isSafeInteger(s.paidCount)&&s.paidCount>=0&&s.paidCount<=s.schedule.length,'INVALID_BENEFIT_AWARD');
 if(s.paidCount===0)check(s.lastReceipt===null,'INVALID_BENEFIT_RECEIPT');
 else{
  const entry=s.schedule[s.paidCount-1],r=s.lastReceipt;
  check(r&&r.claimId===s.claimId&&r.actorId===s.actorId&&r.installment===s.paidCount&&
   r.dueMinute===entry.dueMinute&&r.amountCents===entry.amountCents,'INVALID_BENEFIT_RECEIPT');
 }
 return true;
}

export function nextUnemploymentBenefitMinute(s) {
 validateUnemploymentAward(s);
 return s.schedule[s.paidCount]?.dueMinute??null;
}

// The caller commits both balances and the returned award together or neither.
// Repeated application to an already committed award cannot pay the same item.
// There is no implicit catch-up, version migration or creation of fund money.
export function settleUnemploymentBenefit(s,{minute,employment:evidence,beneficiaryCents,fundCents}) {
 const next=nextUnemploymentBenefitMinute(s);
 check(validMinute(minute),'INVALID_BENEFIT_MINUTE');
 canonicalBalances(beneficiaryCents,fundCents);
 employment(evidence);
 check(evidence.sinceMinute<=minute,'INVALID_EMPLOYMENT_EVIDENCE');
 const unchanged=status=>({status,state:s,beneficiaryCents,fundCents,receipt:null});
 if(s.lastReceipt&&minute<=s.lastReceipt.dueMinute)return unchanged('already_settled_or_past');
 if(next===null)return unchanged('exhausted');
 if(minute<next)return unchanged('not_due');
 if(minute>next)return unchanged('reconciliation_required');
 if(evidence.status==='employed'||evidence.sinceMinute!==s.unemploymentSinceMinute)
  return unchanged('employment_reconciliation_required');
 const entry=s.schedule[s.paidCount];
 if(!canAfford(fundCents,entry.amountCents))return unchanged('fund_insufficient');
 const recipient=checkedAdd(beneficiaryCents,entry.amountCents);
 const fund=checkedAdd(fundCents,(-BigInt(entry.amountCents)).toString());
 const receipt={claimId:s.claimId,actorId:s.actorId,installment:s.paidCount+1,
  dueMinute:entry.dueMinute,amountCents:entry.amountCents};
 return {status:'paid',state:{...s,paidCount:receipt.installment,lastReceipt:{...receipt}},
  beneficiaryCents:recipient,fundCents:fund,receipt};
}
