// #33 G: a discretionary weekly fuel allowance, separate from the wallet.
// Automatic purchases use the same car.refuel transaction as manual ones.
import {clockParts,validMinute,MINUTES_PER_DAY} from './clock.mjs';
import {validMoney,economyRules,checkedAdd} from './economy.mjs';
import {carRules,microlitresPerLitre,quoteCarRefuel,validateCarFuel} from './car.mjs';
export const autoFuelRules=Object.freeze({
 defaultBudgetCents:'1600',lowMicrolitres:2*microlitresPerLitre,targetMicrolitres:10*microlitresPerLitre,
 housingReserveDays:7,legacyFoodReserveCents:'4200',forecastHours:24
});
const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
const nonnegative=x=>validMoney(x)&&BigInt(x)>=0n;
const max0=n=>n>0n?n:0n;
export function defaultFuelPolicy(minute){
 return {enabled:false,budgetCents:autoFuelRules.defaultBudgetCents,weekIndex:clockParts(minute).weekIndex,spentCents:'0'};
}
export function fuelPolicyAt(state,minute=state.timeline.minute){
 const p=state.mobility?.fuelPolicy??defaultFuelPolicy(minute),weekIndex=clockParts(minute).weekIndex;
 return p.weekIndex===weekIndex?{...p}:{...p,weekIndex,spentCents:'0'};
}
export function validateFuelPolicy(state){
 if(!Object.hasOwn(state.mobility??{},'fuelPolicy'))return true;
 const p=state.mobility.fuelPolicy,car=state.mobility.car;
 check(car&&p&&Object.keys(p).length===4&&typeof p.enabled==='boolean'&&nonnegative(p.budgetCents)&&
  nonnegative(p.spentCents)&&Number.isSafeInteger(p.weekIndex)&&p.weekIndex>=0&&p.weekIndex<=clockParts(state.timeline.minute).weekIndex,'INVALID_FUEL_POLICY');
 const spent=BigInt(p.spentCents),price=BigInt(carRules.priceCentsPerLitre);
 check(spent%price===0n&&spent<=BigInt(car.purchasedMicrolitres)*price/BigInt(microlitresPerLitre),'FUEL_BUDGET_CONSERVATION');
 return true;
}
export function configureFuelPolicy(state,{enabled,budgetCents}){
 check(state.mobility?.car,'CAR_UNAVAILABLE');
 check(typeof enabled==='boolean'&&nonnegative(budgetCents),'INVALID_FUEL_POLICY');
 const p=fuelPolicyAt(state);
 return {...p,enabled,budgetCents};
}
export function essentialReserveCents(state){
 // Conservative cash floor: a complete week of housing and food, without
 // presuming wages will be earned or a future calendar budget already spent.
 return (BigInt(economyRules.dailyHousing)*BigInt(autoFuelRules.housingReserveDays)+
  BigInt(state.food?.budgetCents??autoFuelRules.legacyFoodReserveCents)).toString();
}
export function quoteAutomaticFuel(state,car,completionMinute){
 const now=state.timeline.minute;
 check(validMinute(completionMinute)&&completionMinute>now,'INVALID_FUEL_WINDOW');
 if(!state.mobility?.fuelPolicy?.enabled||!car)return null;
 validateCarFuel(car);
 const p=fuelPolicyAt(state,completionMinute);
 const price=BigInt(carRules.priceCentsPerLitre);
 const budget=max0(BigInt(p.budgetCents)-BigInt(p.spentCents));
 // Housing at the exact completion minute is settled after the purchase,
 // but must still be covered by the retained essential cash reserve.
 const due=Math.floor(completionMinute/MINUTES_PER_DAY)-Math.floor(now/MINUTES_PER_DAY);
 const cash=max0(BigInt(state.moneyCents)-BigInt(due)*BigInt(economyRules.dailyHousing)-BigInt(essentialReserveCents(state)));
 const desired=Math.max(0,Math.ceil((autoFuelRules.targetMicrolitres-car.fuelMicrolitres)/microlitresPerLitre));
 const space=Math.floor((carRules.capacityMicrolitres-car.fuelMicrolitres)/microlitresPerLitre);
 const litres=Number([BigInt(Math.min(desired,space)),budget/price,cash/price].reduce((a,b)=>a<b?a:b));
 if(litres<1)return null;
 return {...quoteCarRefuel(car,litres),litres};
}
export function recordAutomaticFuel(state,costCents,minute){
 const p=fuelPolicyAt(state,minute);
 check(p.enabled&&nonnegative(costCents)&&costCents!=='0','INVALID_FUEL_POLICY');
 const spentCents=checkedAdd(p.spentCents,costCents);
 check(BigInt(spentCents)<=BigInt(p.budgetCents),'FUEL_BUDGET_LIMIT');
 return {...p,spentCents};
}
