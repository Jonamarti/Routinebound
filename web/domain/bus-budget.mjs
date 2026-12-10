// #33 I: opt-in allowance for automatic tickets. Manual tickets are outside
// this allowance; the cash ledger still charges every boarding exactly once.
import {clockParts,validMinute,MINUTES_PER_DAY} from './clock.mjs';
import {validMoney,economyRules,checkedAdd} from './economy.mjs';
import {busRules} from './bus-service.mjs';
import {essentialReserveCents} from './fuel-budget.mjs';
export const busPolicyRules=Object.freeze({defaultBudgetCents:'1200',minimumSavingMinutes:5,maxCentsPerMinuteSaved:30});
const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
const nonnegative=x=>validMoney(x)&&BigInt(x)>=0n;
export function defaultBusPolicy(minute){return {enabled:false,budgetCents:busPolicyRules.defaultBudgetCents,weekIndex:clockParts(minute).weekIndex,spentCents:'0'};}
export function busPolicyAt(state,minute=state.timeline.minute,policy=state.mobility?.busPolicy??defaultBusPolicy(minute)){
 const weekIndex=clockParts(minute).weekIndex;
 return policy.weekIndex===weekIndex?{...policy}:{...policy,weekIndex,spentCents:'0'};
}
export function validateBusPolicy(state){
 if(!Object.hasOwn(state.mobility??{},'busPolicy'))return true;
 const p=state.mobility.busPolicy;
 check(p&&Object.keys(p).length===4&&typeof p.enabled==='boolean'&&nonnegative(p.budgetCents)&&nonnegative(p.spentCents)&&
  Number.isSafeInteger(p.weekIndex)&&p.weekIndex>=0&&p.weekIndex<=clockParts(state.timeline.minute).weekIndex&&
  BigInt(p.spentCents)%BigInt(busRules.fareCents)===0n,'INVALID_BUS_POLICY');return true;
}
export function configureBusPolicy(state,{enabled,budgetCents}){
 check(state.mobility,'MOBILITY_DISABLED');
 check(typeof enabled==='boolean'&&nonnegative(budgetCents),'INVALID_BUS_POLICY');
 return {...busPolicyAt(state),enabled,budgetCents};
}
export function projectedCash(cashCents,from,to){
 check(validMinute(from)&&validMinute(to)&&from<=to,'INVALID_TRANSPORT_WINDOW');
 return (BigInt(cashCents)-BigInt(Math.floor(to/MINUTES_PER_DAY)-Math.floor(from/MINUTES_PER_DAY))*BigInt(economyRules.dailyHousing)).toString();
}
export function automaticFareAllowed(state,route,{cashCents=state.moneyCents,asOfMinute=state.timeline.minute,busPolicy=state.mobility?.busPolicy}={}){
 if(!busPolicy?.enabled)return false;
 const policy=busPolicyAt(state,route.boardMinute,busPolicy),fare=BigInt(route.fareCents);
 return BigInt(policy.spentCents)+fare<=BigInt(policy.budgetCents)&&
  BigInt(projectedCash(cashCents,asOfMinute,route.arrivalMinute))-fare>=BigInt(essentialReserveCents(state));
}
export function recordAutomaticFare(state,fareCents,minute,policy=state.mobility?.busPolicy){
 const p=busPolicyAt(state,minute,policy);
 check(p.enabled&&fareCents===busRules.fareCents,'INVALID_BUS_POLICY');
 const spentCents=checkedAdd(p.spentCents,fareCents);
 check(BigInt(spentCents)<=BigInt(p.budgetCents),'BUS_BUDGET_LIMIT');
 return {...p,spentCents};
}
