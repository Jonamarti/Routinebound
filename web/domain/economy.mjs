// Exact signed cents, stored as canonical decimal strings (JSON-safe).
// BigInt arithmetic avoids floating-point and preserves the existing rich scenarios.
export const maxMoneyCents='900719925474099199';
const MAX=BigInt(maxMoneyCents);
export const economyRules=Object.freeze({
  initialBalance:'45000', hourlyWage:'900', mealCost:'300', dailyHousing:'1200', opportunityCost:'1000'
});
const canonical=/^(?:0|-?[1-9]\d{0,17})$/;
function requireMoney(ok,code){if(!ok)throw Object.assign(new Error(code),{code});}
export function validMoney(value){
  if(typeof value!=='string'||!canonical.test(value))return false;
  const n=BigInt(value);return n>=-MAX&&n<=MAX;
}
const validCost=cost=>validMoney(cost)&&BigInt(cost)>=0n;
function checkedCents(value){
  requireMoney(value>=-MAX&&value<=MAX,'MONEY_OVERFLOW');return value.toString();
}
export function checkedAdd(balance,delta){
  requireMoney(validMoney(balance)&&validMoney(delta),'INVALID_MONEY');
  return checkedCents(BigInt(balance)+BigInt(delta));
}
export function differenceCents(after,before){
  requireMoney(validMoney(after)&&validMoney(before),'INVALID_MONEY');
  return (BigInt(after)-BigInt(before)).toString();
}
export function canAfford(balance,cost){
  requireMoney(validMoney(balance)&&validCost(cost),'INVALID_MONEY');
  return cost==='0'||BigInt(balance)>=BigInt(cost);
}
// Inputs are euros as text; never convert currency through Number.
export function parseEuros(text){
  requireMoney(typeof text==='string'&&/^-?\d{1,16}(?:[.,]\d{1,2})?$/.test(text),'INVALID_MONEY');
  const negative=text.startsWith('-');
  const [whole,fraction='']=text.replace(/^-/,'').split(/[.,]/);
  const cents=BigInt(whole)*100n+BigInt(fraction.padEnd(2,'0'));
  return checkedCents(negative?-cents:cents);
}
export function formatEuros(cents,separator=','){
  requireMoney(validMoney(cents)&&(separator===','||separator==='.'),'INVALID_MONEY');
  const n=BigInt(cents),abs=n<0n?-n:n;
  return (n<0n?'-':'')+(abs/100n).toString()+separator+(abs%100n).toString().padStart(2,'0');
}
export function migrateLegacyEuros(value){
  requireMoney(Number.isSafeInteger(value),'INVALID_LEGACY_MONEY');
  return checkedCents(BigInt(value)*100n);
}
// Round once at settlement, not per intermediate calculation. A debit (player
// pays) uses ceil, a credit (player receives) uses floor. Exact residual is
// the counterparty's benefit, in fractions of a cent; a matched transfer
// must use the quoted amount on both sides, never independently round each side.
export function quoteRatio(amountCents,numerator,denominator,direction){
  requireMoney(validCost(amountCents),'INVALID_MONEY');
  requireMoney(typeof numerator==='string'&&/^(?:0|[1-9]\d{0,17})$/.test(numerator)&&
    typeof denominator==='string'&&/^[1-9]\d{0,17}$/.test(denominator),'INVALID_RATIO');
  requireMoney(direction==='debit'||direction==='credit','INVALID_DIRECTION');
  const n=BigInt(amountCents)*BigInt(numerator),d=BigInt(denominator);
  const quotient=n/d,remainder=n%d;
  const extra=direction==='debit'&&remainder!==0n?1n:0n;
  const adjustment=direction==='debit'?(extra*d-remainder):remainder;
  return {amountCents:checkedCents(quotient+extra),direction,
    roundingBenefitNumerator:adjustment.toString(),roundingBenefitDenominator:denominator};
}
function settle(balance,movements){
  requireMoney(validMoney(balance),'INVALID_MONEY');
  const entries=[];
  for(const {reason,target,deltaCents,requiresFunds} of movements){
    if(requiresFunds)requireMoney(canAfford(balance,(-BigInt(deltaCents)).toString()),'INSUFFICIENT_FUNDS');
    const beforeCents=balance;
    balance=checkedAdd(balance,deltaCents);
    entries.push({reason,target,deltaCents,beforeCents,afterCents:balance});
  }
  return {balance,entries};
}
export function settleHour(balance,id,activity,hourAfter){
  requireMoney(Number.isSafeInteger(hourAfter)&&hourAfter>0,'INVALID_SETTLEMENT_HOUR');
  const income=activity.incomeCents===undefined?'0':activity.incomeCents;
  const cost=activity.costCents===undefined?'0':activity.costCents;
  requireMoney(validCost(income)&&validCost(cost),'INVALID_MONEY');
  requireMoney(canAfford(balance,cost),'INSUFFICIENT_FUNDS');
  const movements=[];
  if(income!=='0')movements.push({reason:'activity.income',target:id,deltaCents:income,requiresFunds:false});
  if(cost!=='0')movements.push({reason:id==='domestic.buy'?'inventory.purchase':'activity.cost',target:id,deltaCents:(-BigInt(cost)).toString(),requiresFunds:true});
  if(hourAfter%24===0)movements.push({reason:'daily.housing',target:'housing',deltaCents:(-BigInt(economyRules.dailyHousing)).toString(),requiresFunds:false});
  return settle(balance,movements);
}
export function settleOpportunity(balance,event,accept){
  requireMoney(typeof accept==='boolean','INVALID_DECISION');
  return settle(balance,accept?[{reason:'event.investment',target:event,deltaCents:(-BigInt(economyRules.opportunityCost)).toString(),requiresFunds:true}]:[]);
}


 // Minute-native accrual: carry fractions of a cent until earned in full.
 // Paid presence is deliberately independent of practice/attention.
 export function settlePaidMinutes(balance,{elapsedMinutes,paidMinutes,practiceMinutes=paidMinutes,hourlyRateCents=economyRules.hourlyWage,remainder=0}){
   requireMoney(validMoney(balance)&&validCost(hourlyRateCents),'INVALID_MONEY');
   requireMoney(Number.isSafeInteger(elapsedMinutes)&&elapsedMinutes>=0&&
     Number.isSafeInteger(paidMinutes)&&paidMinutes>=0&&paidMinutes<=elapsedMinutes&&
     Number.isSafeInteger(practiceMinutes)&&practiceMinutes>=0&&practiceMinutes<=elapsedMinutes,'INVALID_ACTIVITY_MINUTES');
   requireMoney(Number.isInteger(remainder)&&remainder>=0&&remainder<60,'INVALID_PAYROLL_REMAINDER');
   // A valid carry is always below one cent; without any paid minutes
   // it cannot create a receipt. Keep the public input validation above.
   if(paidMinutes===0)return {balance,entries:[],remainder,elapsedMinutes,paidMinutes,practiceMinutes};
   const accrued=BigInt(hourlyRateCents)*BigInt(paidMinutes)+BigInt(remainder);
   const credit=checkedCents(accrued/60n);
   const result=settle(balance,credit==='0'?[]:[{reason:'activity.income',target:'work',deltaCents:credit,requiresFunds:false}]);
   return {...result,remainder:Number(accrued%60n),elapsedMinutes,paidMinutes,practiceMinutes};
 }

// Called exactly once after a committed elapsed minute. One-time purchases
// are charged only upon completion; housing is due once at each midnight.
export function settleMinuteEnd(balance,id,activity,minuteAfter,completed){
 requireMoney(Number.isSafeInteger(minuteAfter)&&minuteAfter>0&&minuteAfter<=6_000_000_000&&typeof completed==='boolean','INVALID_SETTLEMENT_MINUTE');
 const cost=activity.costCents??'0';
 requireMoney(validCost(cost),'INVALID_MONEY');
 // Most ordinary minutes contain no completion cost or midnight charge.
 // Preserve validation, but avoid the empty settlement work.
 if((!completed||cost==='0')&&minuteAfter%1440!==0){
  requireMoney(validMoney(balance),'INVALID_MONEY');return {balance,entries:[]};
 }
 const movements=[];
 if(completed&&cost!=='0')movements.push({reason:id==='domestic.buy'?'inventory.purchase':(id==='bicycle.buy'||id==='car.buy')?'vehicle.purchase':id==='car.refuel'?'vehicle.fuel':'activity.cost',target:id,deltaCents:(-BigInt(cost)).toString(),requiresFunds:true});
 if(minuteAfter%1440===0)movements.push({reason:'daily.housing',target:'housing',deltaCents:(-BigInt(economyRules.dailyHousing)).toString(),requiresFunds:false});
 return settle(balance,movements);
}

// A ticket is paid on boarding, independently of minute-end housing.
export function settleTransitFare(balance,line,fareCents){
 requireMoney(typeof line==='string'&&line.length>0&&validCost(fareCents)&&fareCents!=='0','INVALID_TRANSIT_FARE');
 return settle(balance,[{reason:'transport.fare',target:line,deltaCents:(-BigInt(fareCents)).toString(),requiresFunds:true}]);
}
