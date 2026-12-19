// #124 C: NPC household food at aggregate resolution, independent of LOD.
// No individual groceries, recipes, refrigerator or spoilage simulation.
// One budget per canonical Monday-based week; actual purchases debit cash,
// stock carries across weeks, and only a completed meal consumes a portion.
import {clockParts,validMinute} from './clock.mjs';
import {validMoney,checkedAdd} from './economy.mjs';
import {foodRules} from './minute-food.mjs';

export const npcFoodRules=Object.freeze({
 weeklyBudgetCents:foodRules.defaultBudgetCents,
 portionCostCents:(BigInt(foodRules.prices.rice)+BigInt(foodRules.prices.vegetables)).toString(),
 targetPortions:20,capacity:24
});
const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
const int=n=>Number.isSafeInteger(n)&&n>=0;
const cost=BigInt(npcFoodRules.portionCostCents),budget=BigInt(npcFoodRules.weeklyBudgetCents);
const keys=['version','weekIndex','weekSpentCents','reserve','purchased','donated','consumed','totalSpentCents'];
export function createNpcFood(minute){
 check(validMinute(minute),'INVALID_MINUTE');
 return {version:1,weekIndex:clockParts(minute).weekIndex,weekSpentCents:'0',reserve:0,purchased:0,donated:0,consumed:0,totalSpentCents:'0'};
}
export function validateNpcFood(s,minute){
 check(validMinute(minute)&&s&&typeof s==='object'&&!Array.isArray(s)&&Object.keys(s).length===keys.length&&keys.every(k=>Object.hasOwn(s,k))&&
  s.version===1&&int(s.weekIndex)&&s.weekIndex<=clockParts(minute).weekIndex&&
  [s.reserve,s.purchased,s.donated,s.consumed].every(int)&&s.reserve<=npcFoodRules.capacity&&
  validMoney(s.weekSpentCents)&&validMoney(s.totalSpentCents),'NPC_FOOD_STATE');
 const spent=BigInt(s.weekSpentCents),total=BigInt(s.totalSpentCents);
 check(spent>=0n&&spent<=budget&&spent<=total&&spent%cost===0n&&
  total===BigInt(s.purchased)*cost&&BigInt(s.reserve)+BigInt(s.consumed)===BigInt(s.purchased)+BigInt(s.donated),'NPC_FOOD_CONSERVATION');
 return true;
}
export function quoteNpcMeal(s,liquidCents,minute){
 validateNpcFood(s,minute);check(validMoney(liquidCents),'INVALID_MONEY');
 const weekIndex=clockParts(minute).weekIndex;
 const spent=weekIndex===s.weekIndex?BigInt(s.weekSpentCents):0n;
 if(s.reserve>0)return {available:true,quantity:0,costCents:'0',weekIndex};
 const available=BigInt(liquidCents)>0n?BigInt(liquidCents):0n;
 const limit=(budget-spent)<available?budget-spent:available;
 const affordable=limit/cost;
 const quantity=Number(affordable>BigInt(npcFoodRules.targetPortions)?BigInt(npcFoodRules.targetPortions):affordable);
 return {available:quantity>0,quantity,costCents:(BigInt(quantity)*cost).toString(),weekIndex};
}
export function npcCanEat(actor){
 return quoteNpcMeal(actor.npcFood,actor.moneyCents,actor.timeline.minute).available;
}
// Preparation may buy an affordable batch when an actual meal starts.
// Canceling the meal retains purchased food: neither the cash purchase
// nor stock disappears. No purchase occurs merely because a week passes.
export function prepareNpcMeal(s,liquidCents,minute){
 const q=quoteNpcMeal(s,liquidCents,minute);
 check(q.available,'NPC_FOOD_UNAVAILABLE');
 if(!q.quantity)return {state:s,liquidCents,receipts:[]};
 const debit=(-BigInt(q.costCents)).toString(),after=checkedAdd(liquidCents,debit);
 const next={...s,weekIndex:q.weekIndex,
  weekSpentCents:checkedAdd(q.weekIndex===s.weekIndex?s.weekSpentCents:'0',q.costCents),
  reserve:s.reserve+q.quantity,purchased:s.purchased+q.quantity,
  totalSpentCents:checkedAdd(s.totalSpentCents,q.costCents)};
 validateNpcFood(next,minute);
 return {state:next,liquidCents:after,receipts:[{reason:'npc.food.purchase',target:'food-market.abstract',minute,quantity:q.quantity,
  deltaCents:debit,beforeCents:liquidCents,afterCents:after}]};
}
export function consumeNpcMeal(s,minute){
 validateNpcFood(s,minute);check(s.reserve>0,'NPC_FOOD_UNAVAILABLE');
 const next={...s,reserve:s.reserve-1,consumed:s.consumed+1};validateNpcFood(next,minute);return next;
}
// Internal destination half of a future authorized shared bank transfer.
// It is NOT a public grant command. Source stock must be debited in the
// same world transaction. No cash, satiety or health change occurs here.
export function receiveNpcFoodAid(s,quantity,minute){
 validateNpcFood(s,minute);
 check(int(quantity)&&quantity>0&&quantity<=npcFoodRules.capacity-s.reserve,'NPC_FOOD_CAPACITY');
 const next={...s,reserve:s.reserve+quantity,donated:s.donated+quantity};validateNpcFood(next,minute);return next;
}
