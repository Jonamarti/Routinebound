// Core single-wallet accounting. Whole euros, signed safe integers; no clock or state mutation.
// External counterparties are abstract in this prototype, not yet simulated accounts.
export const economyRules=Object.freeze({
  initialBalance:450, hourlyWage:9, mealCost:3, dailyHousing:12, opportunityCost:10
});
export const validMoney=amount=>Number.isSafeInteger(amount);
function requireMoney(ok,code){if(!ok)throw Object.assign(new Error(code),{code});}
function validCost(cost){return validMoney(cost)&&cost>=0;}
export function checkedAdd(balance,delta){
  requireMoney(validMoney(balance)&&validMoney(delta),'INVALID_MONEY');
  const next=balance+delta;
  requireMoney(validMoney(next),'MONEY_OVERFLOW');
  return next;
}
export function canAfford(balance,cost){
  requireMoney(validMoney(balance)&&validCost(cost),'INVALID_MONEY');
  return cost===0||balance>=cost;
}
// Post actual movements in order, never silently round or allow an unsafe intermediate.
// A fresh result is returned only after all entries succeed.
function settle(balance,movements){
  requireMoney(validMoney(balance),'INVALID_MONEY');
  const entries=[];
  for(const {reason,target,delta,requiresFunds} of movements){
    if(requiresFunds)requireMoney(canAfford(balance,-delta),'INSUFFICIENT_FUNDS');
    const before=balance;
    balance=checkedAdd(balance,delta);
    entries.push({reason,target,delta,before,after:balance});
  }
  return {balance,entries};
}
export function settleHour(balance,id,activity,hourAfter){
  requireMoney(Number.isSafeInteger(hourAfter)&&hourAfter>0,'INVALID_SETTLEMENT_HOUR');
  const income=activity.money===undefined?0:activity.money;
  const cost=activity.cost===undefined?0:activity.cost;
  requireMoney(validCost(income)&&validCost(cost),'INVALID_MONEY');
  requireMoney(canAfford(balance,cost),'INSUFFICIENT_FUNDS');
  const movements=[];
  if(income)movements.push({reason:'activity.income',target:id,delta:income,requiresFunds:false});
  if(cost)movements.push({reason:'activity.cost',target:id,delta:-cost,requiresFunds:true});
  // Housing is mandatory and may create debt; voluntary purchases never do.
  if(hourAfter%24===0)movements.push({reason:'daily.housing',target:'housing',delta:-economyRules.dailyHousing,requiresFunds:false});
  return settle(balance,movements);
}
export function settleOpportunity(balance,event,accept){
  requireMoney(typeof accept==='boolean','INVALID_DECISION');
  return settle(balance,accept?[{reason:'event.investment',target:event,delta:-economyRules.opportunityCost,requiresFunds:true}]:[]);
}
