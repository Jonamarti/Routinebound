// #123 A: pure monthly wage accrual and settlement, not wired to the game.
// Time is the canonical minute since 2030-01-01. Calendar arithmetic is UTC
// solely to avoid host timezone/DST; the fictional calendar has no DST.
// First cut: cutoff and payment coincide at 00:00 on the selected day.
// Day 1 (default) pays the preceding month; 29–31 clamp to month length.
// The application must split spans at the due minute and pass only actual
// paid presence. No agenda-derived entitlement, retroactive credit or float.
import {validMinute,MAX_MINUTE} from './clock.mjs';
import {validMoney,checkedAdd,settlePaidMinutes,economyRules} from './economy.mjs';
import {newContributionEvidence,validateContributionEvidence,advanceContributionEvidence} from './payroll-contribution-evidence.mjs';

const EPOCH=Date.UTC(2030,0,1),MS_PER_MINUTE=60000;
const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
const dayValid=d=>Number.isSafeInteger(d)&&d>=1&&d<=31;
const carryValid=r=>Number.isInteger(r)&&r>=0&&r<60;
const nonnegative=x=>validMoney(x)&&BigInt(x)>=0n;
const fields=(value,keys)=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
 Object.keys(value).length===keys.length&&keys.every(k=>Object.hasOwn(value,k));
function monthPay(year,month,payDay){
 const first=new Date(Date.UTC(year,month,1));
 const y=first.getUTCFullYear(),m=first.getUTCMonth();
 const days=new Date(Date.UTC(y,m+1,0)).getUTCDate();
 return (Date.UTC(y,m,Math.min(payDay,days))-EPOCH)/MS_PER_MINUTE;
}
function monthAt(minute){
 const d=new Date(EPOCH+minute*MS_PER_MINUTE);
 return [d.getUTCFullYear(),d.getUTCMonth()];
}
export function nextMonthlyPayMinute(minute,payDay=1){
 check(validMinute(minute)&&dayValid(payDay),'INVALID_PAYROLL_CALENDAR');
 const [y,m]=monthAt(minute);
 let due=monthPay(y,m,payDay);
 if(due<=minute)due=monthPay(y,m+1,payDay);
 return due<=MAX_MINUTE?due:null;
}
function previousPay(minute,payDay){
 const [y,m]=monthAt(minute),due=monthPay(y,m,payDay);
 return due<=minute?due:monthPay(y,m-1,payDay);
}
const stateKeys=['version','payDay','activatedAt','throughMinute','pendingCents','remainder','lastReceipt'];
const receiptKeys=['periodStartMinute','cutoffMinute','payMinute','amountCents'];
export function validateMonthlyPayroll(s){
 const track=s!==null&&s!==undefined&&Object.hasOwn(s,'contributionEvidence');
 check(fields(s,track?[...stateKeys,'contributionEvidence']:stateKeys)&&s.version===1&&dayValid(s.payDay)&&
  validMinute(s.activatedAt)&&validMinute(s.throughMinute)&&s.activatedAt<=s.throughMinute&&
  nonnegative(s.pendingCents)&&carryValid(s.remainder),'INVALID_MONTHLY_PAYROLL');
 const latest=previousPay(s.throughMinute,s.payDay),r=s.lastReceipt;
 if(latest<=s.activatedAt)check(r===null,'INVALID_PAYROLL_RECEIPT');
 else{
  check(fields(r,receiptKeys)&&r.cutoffMinute===latest&&r.payMinute===latest&&
   r.periodStartMinute===Math.max(s.activatedAt,previousPay(latest-1,s.payDay))&&
   nonnegative(r.amountCents),'INVALID_PAYROLL_RECEIPT');
  if(s.throughMinute===latest)check(s.pendingCents==='0','INVALID_MONTHLY_PAYROLL');
 }
 if(s.throughMinute===s.activatedAt)check(s.pendingCents==='0','INVALID_MONTHLY_PAYROLL');
 if(track)validateContributionEvidence(s.contributionEvidence,s);
 return true;
}
export function createMonthlyPayroll({minute,payDay=1,remainder=0}){
 const s={version:1,payDay,activatedAt:minute,throughMinute:minute,pendingCents:'0',remainder,lastReceipt:null};
 validateMonthlyPayroll(s);return s;
}
// Lab opt-in only at initial activation: never infer a past work history.
export function enableMonthlyPayrollContributionEvidence(s){
 validateMonthlyPayroll(s);
 check(s.throughMinute===s.activatedAt&&!Object.hasOwn(s,'contributionEvidence'),'PAYROLL_EVIDENCE_REQUIRES_NEW_PAYROLL');
 return {...s,contributionEvidence:newContributionEvidence()};
}
export function monthlyPayrollView(s){
 validateMonthlyPayroll(s);
 const due=nextMonthlyPayMinute(s.throughMinute,s.payDay);
 return {pendingCents:s.pendingCents,remainder:s.remainder,nextCutoffMinute:due,nextPayMinute:due,
  lastReceipt:s.lastReceipt===null?null:{...s.lastReceipt}};
}
// A single pure transaction for a contiguous nonempty span. The caller
// owns the clock, splits at payroll due boundaries, and commits state and
// cash together with the other systems or neither. No implicit catch-up.
export function advanceMonthlyPayroll(s,liquidCents,{from,to,paidMinutes,practiceMinutes=paidMinutes,hourlyRateCents=economyRules.hourlyWage}){
 validateMonthlyPayroll(s);
 check(validMoney(liquidCents),'INVALID_MONEY');
 check(validMinute(from)&&validMinute(to)&&from===s.throughMinute&&to>from,'INVALID_PAYROLL_SPAN');
 const due=nextMonthlyPayMinute(from,s.payDay);
 check(due===null||to<=due,'PAYROLL_BOUNDARY_REQUIRED');
 const accrued=settlePaidMinutes(s.pendingCents,{elapsedMinutes:to-from,paidMinutes,practiceMinutes,hourlyRateCents,remainder:s.remainder});
 const amount=(BigInt(accrued.balance)-BigInt(s.pendingCents)).toString();
 const accrual=paidMinutes===0?null:{reason:'payroll.accrued',from,to,paidMinutes,practiceMinutes,
  amountCents:amount,pendingBeforeCents:s.pendingCents,pendingAfterCents:accrued.balance,
  remainderBefore:s.remainder,remainderAfter:accrued.remainder};
 const next={...s,throughMinute:to,pendingCents:accrued.balance,remainder:accrued.remainder,
  lastReceipt:s.lastReceipt===null?null:{...s.lastReceipt}};
 let balance=liquidCents,receipt=null;
 const cashEntries=[];
 if(to===due){
  // Pay the final elapsed minute before the cutoff, then clear the right.
  // An abstract employer is the counterparty, not a closed world economy.
  balance=checkedAdd(liquidCents,accrued.balance);
  receipt={periodStartMinute:Math.max(s.activatedAt,previousPay(to-1,s.payDay)),
   cutoffMinute:to,payMinute:to,amountCents:accrued.balance};
  next.pendingCents='0';next.lastReceipt={...receipt};
  if(receipt.amountCents!=='0')cashEntries.push({reason:'payroll.payment',target:'employer.abstract',
   minute:to,deltaCents:receipt.amountCents,beforeCents:liquidCents,afterCents:balance});
 }
 if(Object.hasOwn(s,'contributionEvidence')){
  next.contributionEvidence=advanceContributionEvidence(s.contributionEvidence,
   {from,to,paidMinutes,hourlyRateCents},receipt);
 }
 validateMonthlyPayroll(next);
 return {state:next,liquidCents:balance,accrual,receipt,cashEntries};
}
