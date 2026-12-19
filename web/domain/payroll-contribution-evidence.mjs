// #124 F3: optional, prospective evidence from the existing payroll kernel.
// Latest period only; not a replacement for durable employment history.
import {validMinute} from './clock.mjs';

const check=(ok)=>{if(!ok)throw Object.assign(new Error('INVALID_PAYROLL_EVIDENCE'),{code:'INVALID_PAYROLL_EVIDENCE'});};
const empty=()=>({spans:[],unlocatedMinutes:0});
export const newContributionEvidence=()=>({version:1,open:empty(),settled:null});

function validatePeriod(p,from,to){
 check(p&&Array.isArray(p.spans)&&Number.isSafeInteger(p.unlocatedMinutes)&&p.unlocatedMinutes>=0);
 let end=from, sum=p.unlocatedMinutes;
 for(const [i,s] of p.spans.entries()){
  check(s&&validMinute(s.from)&&validMinute(s.to)&&s.from<s.to&&s.from>=from&&s.to<=to&&
   (i===0?s.from>=end:s.from>end));  // canonical: neighboring blocks were coalesced
  end=s.to;sum+=s.to-s.from;
 }
 check(sum<=to-from);
}
export function validateContributionEvidence(e,s){
 check(e?.version===1);
 const receipt=s.lastReceipt;
 validatePeriod(e.open,receipt?.payMinute??s.activatedAt,s.throughMinute);
 if(!receipt){check(e.settled===null);return;}
 const settled=e.settled;
 check(settled&&settled.payMinute===receipt.payMinute&&settled.amountCents===receipt.amountCents);
 validatePeriod(settled,receipt.periodStartMinute,receipt.payMinute);
 if(receipt.amountCents==='0')check(settled.spans.length===0);
}
export function advanceContributionEvidence(prior,{from,to,paidMinutes,hourlyRateCents},receipt){
 let open=prior.open;
 if(paidMinutes>0&&BigInt(hourlyRateCents)>0n){
  if(paidMinutes===to-from){
   const spans=open.spans.slice(),last=spans.at(-1);
   if(last?.to===from)spans[spans.length-1]={from:last.from,to};
   else spans.push({from,to});
   open={...open,spans};
  }else{
   // A non-contiguous aggregate does not say which minutes were worked.
   open={...open,unlocatedMinutes:open.unlocatedMinutes+paidMinutes};
  }
 }
 if(!receipt)return {...prior,open};
 // Do not expose a zero-amount payday as confirmed paid work. Keep
 // ambiguous positive-rate time counted separately rather than guessing.
 const settled={payMinute:receipt.payMinute,amountCents:receipt.amountCents,
  spans:receipt.amountCents==='0'?[]:open.spans,
  unlocatedMinutes:open.unlocatedMinutes};
 return {...prior,open:empty(),settled};
}
