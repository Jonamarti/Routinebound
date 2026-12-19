// #124 F4: inactive archive for contiguous, settled payroll evidence of one actor.
// No claim policy, integration hook, history pruning, or old-save inference.
import {validMinute} from './clock.mjs';
import {validMoney} from './economy.mjs';
import {nextMonthlyPayMinute,validateMonthlyPayroll} from './monthly-payroll.mjs';

const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
const actorKey=x=>typeof x==='string'&&/^[A-Za-z0-9._-]{1,96}$/.test(x);
const copySpans=spans=>spans.map(({from,to})=>({from,to}));
function validatePeriod(p,from,payDay){
 check(p&&p.from===from&&p.to===nextMonthlyPayMinute(from,payDay)&&validMinute(p.to)&&
  validMoney(p.amountCents)&&BigInt(p.amountCents)>=0n&&Array.isArray(p.spans)&&
  Number.isSafeInteger(p.unlocatedMinutes)&&p.unlocatedMinutes>=0,'INVALID_ARCHIVE_PERIOD');
 let end=p.from,total=p.unlocatedMinutes;
 for(const [i,s] of p.spans.entries()){
  check(s&&validMinute(s.from)&&validMinute(s.to)&&s.from<s.to&&s.from>=p.from&&s.to<=p.to&&
   (i===0?s.from>=end:s.from>end),'INVALID_ARCHIVE_SPANS');
  end=s.to;total+=s.to-s.from;
 }
 check(total<=p.to-p.from&&(p.amountCents!=='0'||p.spans.length===0),'INVALID_ARCHIVE_PERIOD');
}
export function validateContributionArchive(a){
 check(a?.version===1&&actorKey(a.actorId)&&validMinute(a.activatedAt)&&
  Number.isSafeInteger(a.payDay)&&a.payDay>=1&&a.payDay<=31&&Array.isArray(a.periods),'INVALID_CONTRIBUTION_ARCHIVE');
 let minute=a.activatedAt;
 for(const p of a.periods){validatePeriod(p,minute,a.payDay);minute=p.to;}
 return true;
}
export function createContributionArchive(actorId,payroll){
 validateMonthlyPayroll(payroll);
 check(actorKey(actorId)&&payroll.contributionEvidence&&payroll.throughMinute===payroll.activatedAt,
  'ARCHIVE_REQUIRES_NEW_TRACKED_PAYROLL');
 return {version:1,actorId,activatedAt:payroll.activatedAt,payDay:payroll.payDay,periods:[]};
}
// The authoritative caller supplies actor ID and the committed month's payroll,
// not a proposed decision cutoff or an estimated number of work minutes.
export function archiveSettledContributionPeriod(a,actorId,payroll){
 validateContributionArchive(a);validateMonthlyPayroll(payroll);
 check(actorId===a.actorId&&a.activatedAt===payroll.activatedAt&&a.payDay===payroll.payDay&&
  payroll.contributionEvidence,'ARCHIVE_PAYROLL_MISMATCH');
 const receipt=payroll.lastReceipt, settled=payroll.contributionEvidence.settled;
 if(!receipt)return {status:'not_settled',archive:a};
 const p={from:receipt.periodStartMinute,to:receipt.payMinute,amountCents:receipt.amountCents,
  unlocatedMinutes:settled.unlocatedMinutes,spans:copySpans(settled.spans)};
 const duplicate=a.periods.find(x=>x.to===p.to);
 if(duplicate){
  check(duplicate.from===p.from&&duplicate.amountCents===p.amountCents&&
   duplicate.unlocatedMinutes===p.unlocatedMinutes&&duplicate.spans.length===p.spans.length&&
   duplicate.spans.every((s,i)=>s.from===p.spans[i].from&&s.to===p.spans[i].to),'ARCHIVE_SETTLEMENT_CHANGED');
  return {status:'already_archived',archive:a};
 }
 const previous=a.periods.at(-1)?.to??a.activatedAt;
 check(p.from===previous,'ARCHIVE_MISSING_PERIOD');
 validatePeriod(p,previous,a.payDay);
 return {status:'archived',archive:{...a,periods:[...a.periods,p]}};
}
export function contributionArchiveWindow(a,from,to){
 validateContributionArchive(a);
 check(validMinute(from)&&validMinute(to)&&from<to,'INVALID_ARCHIVE_WINDOW');
 const spans=[],unlocatedPeriods=[];
 const through=a.periods.at(-1)?.to??a.activatedAt;
 for(const p of a.periods){
  if(p.to<=from||p.from>=to)continue;
  // Do not attribute any ambiguous aggregate to a subwindow, even partially.
  if(p.unlocatedMinutes>0)unlocatedPeriods.push({from:p.from,to:p.to});
  for(const s of p.spans){
   const f=Math.max(from,s.from),t=Math.min(to,s.to);
   if(f>=t)continue;
   if(spans.at(-1)?.to===f)spans.at(-1).to=t;
   else spans.push({from:f,to:t});
  }
 }
 return {
  from,to,trackedFrom:a.activatedAt,trackedThrough:through,
  coverage:from<a.activatedAt||to>through?'missing_period':
   unlocatedPeriods.length>0?'unlocated_work':'all_settled_periods',
  spans,unlocatedPeriods
 };
}
