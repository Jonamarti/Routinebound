// Read-only provisioning decisions. Protect scheduled work and sleep;
// discretionary time can be used to acquire and cook food when stock is low.
import {clockParts,MAX_MINUTE} from './clock.mjs';
import {foodRules,foodDuration,foodQuantity,preparedPortions,preparedPortionsAt,planMinuteFood,quoteMinuteFoodCompletion} from './minute-food.mjs';
import {minutePlannedAt} from './minute-routines.mjs';
import {readMinuteNeeds} from './minute-needs.mjs';
import {automaticTravelLeg,transportResources,resourcesAfterLeg} from './transport-policy.mjs';
const ingredients=['rice','vegetables'];
const protectedSlot=id=>id==='work'||id==='sleep';
const foodBlocks=new Set(['FOOD_STOCK','FOOD_CAPACITY','FOOD_BUDGET_LIMIT','INSUFFICIENT_FUNDS']);
export const isFoodBlock=code=>foodBlocks.has(code);
function nextObligation(s,catalog){
 const now=s.timeline.minute,p=clockParts(now);
 for(let h=1;h<=168;h++){
  const minute=(p.legacyHour+h)*60;
  if(minute>MAX_MINUTE)break;
  const id=minutePlannedAt(s.week,minute);
  if(protectedSlot(id))return {minute,place:catalog[id].place};
 }
 return {minute:Math.min(MAX_MINUTE,now+10080),place:null};
}
export function planFoodProvision(s,catalog,durations){
 const d=s.food;
 if(!d||d.mode!=='automatic')return null;
 const now=s.timeline.minute,p=clockParts(now),planned=minutePlannedAt(s.week,now);
 const ready=preparedPortionsAt(d,now+durations.eat),served=s.servedSlot===p.legacyHour;
 if(protectedSlot(planned)||(!served&&['water','hygiene'].includes(planned))||
    (!served&&planned==='eat'&&ready>0)||ready>1)return null;
 const needs=readMinuteNeeds(s.needs);
 const obligation=nextObligation(s,catalog);
 const vehicles=transportResources(s),available=obligation.minute-now;
 const trip=(from,to,resources=vehicles,maxMinutes=available,departureMinute=now)=>automaticTravelLeg(s,to,{from,...resources,maxMinutes,departureMinute,legacyDuration:durations.travel});
 // Future reserves use the actual onward departure time, parked vehicles,
 // remaining fuel, and cash after the proposed purchases and fares.
 const fits=(duration,place,resources=vehicles,costCents='0')=>{
  const left=available-duration;
  if(left<0)return false;
  const future=resources.cashCents===undefined?resources:{...resources,cashCents:(BigInt(resources.cashCents)-BigInt(costCents)).toString()};
  return !obligation.place||trip(place,obligation.place,future,left,now+duration).duration<=left;
 };
 if(needs.hydration<30)return (!s.mobility||fits(durations.water,s.place))?{id:'water',duration:durations.water,planned,reason:'urgent_care'}:null;
 // In an urgent empty-meal state, a lot that cannot survive even the
 // smallest cook is already unusable. Count it for physical capacity and
 // eventual waste, but not as a substitute for a fresh purchase.
 const bag=foodQuantity(d,'bag'),pantry=foodQuantity(d,'pantry');
 // Provisioning cannot cook before reaching home and storing carried ingredients.
 // Project only the shortest batch on the actual transport policy; no stock or clock mutation.
 const urgentCookEnd=!ready&&needs.satiety<25?now+
  (s.place==='home'?0:trip(s.place,'home').duration)+
  (bag>0?foodDuration('domestic.store',{}):0)+foodDuration('domestic.cook',{quantity:1}):null;
 const owned=product=>urgentCookEnd===null?foodQuantity(d,'bag',product)+foodQuantity(d,'pantry',product):
  d.lots.filter(l=>(l.container==='bag'||l.container==='pantry')&&l.product===product&&
    (l.expires===null||l.expires>urgentCookEnd)).reduce((n,l)=>n+l.quantity,0);
 const missing=n=>Object.fromEntries(ingredients.map(k=>[k,Math.max(0,n-owned(k))]));
 let target=0;
 for(let n=Math.max(0,d.target-ready);n>0;n--){
  const q=missing(n),units=q.rice+q.vegetables;
  const cost=ingredients.reduce((a,k)=>a+BigInt(q[k])*BigInt(foodRules.prices[k]),0n);
  if(units+bag>foodRules.capacities.bag||units+bag+pantry>foodRules.capacities.pantry)continue;
  if(ingredients.some(k=>q[k]>foodQuantity(d,'shop',k)))continue;
  if(cost>0n&&(cost>BigInt(s.moneyCents)||cost+BigInt(d.weekSpentCents)>BigInt(d.budgetCents)))continue;
  if(n>foodRules.capacities.fridge+foodRules.capacities.freezer-preparedPortions(d))continue;
  target=n;break;
 }
 if(!target)return null;
 const choose=(id,params,place,reason)=>{
  const duration=foodDuration(id,params);
  try{planMinuteFood(d,id,params,now,s.place,s.moneyCents);const q=quoteMinuteFoodCompletion(d,id,params,now,s.place,s.moneyCents,s.monthlyPayroll);if(!fits(duration,place,vehicles,q.costCents))return null;}
  catch(e){if(isFoodBlock(e.code))return null;throw e;}
  return {id,duration,planned,reason,...params};
 };
 const travel=(destination,leg=trip(s.place,destination))=>leg.duration>0&&fits(leg.duration,destination,resourcesAfterLeg(leg))?
  {id:'travel',duration:leg.duration,planned,reason:'food_provision',destination,mode:leg.mode,transportReason:leg.reason,...(leg.mode==='car'?{fuelMicrolitres:leg.fuelMicrolitres,fuelCostMicrocents:leg.fuelCostMicrocents}:leg.mode==='bus'?{fareCents:leg.fareCents,boardMinute:leg.boardMinute,arrivalMinute:leg.arrivalMinute}:{})}:null;
 if(s.place==='home'&&bag>0)return choose('domestic.store',{},'home','food_provision');
 const q=missing(target);
 if(q.rice+q.vegetables>0){
  if(s.place==='work')return choose('domestic.buy',{quantities:q},'work','food_provision');
  // Do not depart for an errand if there is not even time to shop before work/sleep.
  const leg=trip(s.place,'work');
  const purchaseCost=ingredients.reduce((a,k)=>a+BigInt(q[k])*BigInt(foodRules.prices[k]),0n).toString();
  return fits(leg.duration+foodDuration('domestic.buy',{quantities:q}),'work',resourcesAfterLeg(leg),purchaseCost)?travel('work',leg):null;
 }
 if(s.place!=='home'){
  const cook=foodDuration('domestic.cook',{quantity:target});
  const leg=trip(s.place,'home'),time=leg.duration+(bag>0?5:0)+cook;
  if(fits(time,'home',resourcesAfterLeg(leg))||(ready===0&&needs.satiety<25&&fits(leg.duration+(bag>0?5:0)+33,'home',resourcesAfterLeg(leg))))return travel('home',leg);
  return null;
 }
 if(ingredients.every(k=>foodQuantity(d,'pantry',k)>=target)){
  const batch=choose('domestic.cook',{quantity:target},'home','food_provision');
  if(batch)return batch;
  // A hungry character may cook a smaller real batch in a short window.
  if(!ready&&needs.satiety<25)for(let n=target-1;n>0;n--){
   const partial=choose('domestic.cook',{quantity:n},'home','food_provision');
   if(partial)return partial;
  }
 }
 return null;
}
