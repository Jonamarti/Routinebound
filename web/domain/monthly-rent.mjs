// #127 first prospective contract, deliberately not wired to live gameplay.
// Policy: one agreed charge at the next calendar due boundary, no proration,
// no automatic transfer, increase, borrowing, eviction or historical debt.
import {validMinute} from './clock.mjs';
import {validMoney,canAfford,checkedAdd} from './economy.mjs';
import {nextMonthlyPayMinute} from './monthly-payroll.mjs';

const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
const key=x=>typeof x==='string'&&/^[A-Za-z0-9._-]{1,96}$/.test(x);
const positive=x=>validMoney(x)&&BigInt(x)>0n;
const nonnegative=x=>validMoney(x)&&BigInt(x)>=0n;

export function validateMonthlyRent(s){
 check(s?.version===1&&[s.contractId,s.unitId,s.tenantId,s.ownerId].every(key)&&s.tenantId!==s.ownerId&&
  validMinute(s.activatedAt)&&validMinute(s.throughMinute)&&s.throughMinute>=s.activatedAt&&
  Number.isSafeInteger(s.dueDay)&&s.dueDay>=1&&s.dueDay<=31&&positive(s.rentCents)&&
  Array.isArray(s.obligations),'INVALID_RENT_CONTRACT');
 const ids=new Set();
 let due=nextMonthlyPayMinute(s.activatedAt,s.dueDay);
 for(const row of s.obligations){
  check(due!==null&&row?.dueMinute===due&&due<=s.throughMinute&&row.amountCents===s.rentCents&&
   nonnegative(row.outstandingCents)&&Array.isArray(row.payments),'INVALID_RENT_OBLIGATION');
  let paid=0n,last=due;
  for(const p of row.payments){
   check(key(p?.paymentId)&&!ids.has(p.paymentId)&&validMinute(p.minute)&&p.minute>=last&&
    p.minute<=s.throughMinute&&positive(p.amountCents),'INVALID_RENT_PAYMENT');
   paid+=BigInt(p.amountCents);ids.add(p.paymentId);last=p.minute;
  }
  check(BigInt(row.outstandingCents)+paid===BigInt(row.amountCents),'RENT_DEBT_CONSERVATION');
  due=nextMonthlyPayMinute(due,s.dueDay);
 }
 check(due===null||due>s.throughMinute,'RENT_MISSING_OBLIGATION');
 return true;
}

export function createMonthlyRent({contractId,unitId,tenantId,ownerId,minute,dueDay,rentCents}){
 const s={version:1,contractId,unitId,tenantId,ownerId,activatedAt:minute,throughMinute:minute,dueDay,rentCents,obligations:[]};
 validateMonthlyRent(s);return s;
}
export function advanceMonthlyRent(s,to){
 validateMonthlyRent(s);
 check(validMinute(to)&&to>=s.throughMinute,'INVALID_RENT_CLOCK');
 if(to===s.throughMinute)return s;
 const obligations=s.obligations.slice();
 for(let due=nextMonthlyPayMinute(s.throughMinute,s.dueDay);due!==null&&due<=to;due=nextMonthlyPayMinute(due,s.dueDay)){
  obligations.push({dueMinute:due,amountCents:s.rentCents,outstandingCents:s.rentCents,payments:[]});
 }
 const next={...s,throughMinute:to,obligations};validateMonthlyRent(next);return next;
}

// This pure plan must be committed with BOTH accounts by a future owner. No
// debit on rejection, no settlement from a preview, and no inferred new cash.
export function planMonthlyRentPayment(s,{paymentId,minute,dueMinute,tenantId,ownerId,amountCents,tenantCents,ownerCents}){
 validateMonthlyRent(s);
 check(key(paymentId)&&validMinute(minute)&&validMinute(dueMinute)&&positive(amountCents)&&
  validMoney(tenantCents)&&validMoney(ownerCents)&&tenantId===s.tenantId&&ownerId===s.ownerId,'INVALID_RENT_PAYMENT');
 const unchanged=status=>({status,state:s,tenantCents,ownerCents,receipt:null});
 const prior=s.obligations.find(row=>row.payments.some(p=>p.paymentId===paymentId));
 if(prior){
  const found=prior.payments.find(p=>p.paymentId===paymentId);
  check(prior.dueMinute===dueMinute&&found.minute===minute&&found.amountCents===amountCents,'RENT_PAYMENT_ID_CONFLICT');
  return unchanged('already_paid');
 }
 check(minute===s.throughMinute&&minute>=dueMinute,'INVALID_RENT_CLOCK');
 const row=s.obligations.find(r=>r.dueMinute===dueMinute);
 check(row,'RENT_OBLIGATION_NOT_FOUND');
 if(BigInt(amountCents)>BigInt(row.outstandingCents))return unchanged('exceeds_outstanding');
 if(!canAfford(tenantCents,amountCents))return unchanged('insufficient_funds');
 const debit=(-BigInt(amountCents)).toString();
 const t=checkedAdd(tenantCents,debit),o=checkedAdd(ownerCents,amountCents);
 const payment={paymentId,minute,amountCents};
 const obligations=s.obligations.map(r=>r!==row?r:{...r,outstandingCents:checkedAdd(r.outstandingCents,debit),payments:[...r.payments,payment]});
 const next={...s,obligations};validateMonthlyRent(next);
 return {status:'paid',state:next,tenantCents:t,ownerCents:o,
  receipt:{...payment,dueMinute,contractId:s.contractId,unitId:s.unitId,tenantId,ownerId}};
}
