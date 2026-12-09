// Read-only provisioning decisions. Protect scheduled work and sleep;
// discretionary time can be used to acquire and cook food when stock is low.
import {clockParts,MAX_MINUTE} from './clock.mjs';
import {foodRules,foodDuration,foodQuantity,preparedPortions,preparedPortionsAt,planMinuteFood,quoteMinuteFoodCompletion} from './minute-food.mjs';
import {minutePlannedAt} from './minute-routines.mjs';
import {readMinuteNeeds} from './minute-needs.mjs';
import {travelEstimate} from './walking.mjs';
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
 if(needs.hydration<30)return {id:'water',duration:durations.water,planned,reason:'urgent_care'};
 const obligation=nextObligation(s,catalog);
 const trip=(from,to)=>travelEstimate(s,to,from,durations.travel);
 const fits=(duration,place)=>now+duration+(obligation.place?trip(place,obligation.place):0)<=obligation.minute;
 const owned=product=>foodQuantity(d,'bag',product)+foodQuantity(d,'pantry',product);
 const missing=n=>Object.fromEntries(ingredients.map(k=>[k,Math.max(0,n-owned(k))]));
 const bag=foodQuantity(d,'bag'),pantry=foodQuantity(d,'pantry');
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
  if(!fits(duration,place))return null;
  try{planMinuteFood(d,id,params,now,s.place,s.moneyCents);quoteMinuteFoodCompletion(d,id,params,now,s.place,s.moneyCents);}
  catch(e){if(isFoodBlock(e.code))return null;throw e;}
  return {id,duration,planned,reason,...params};
 };
 const travel=destination=>{const duration=trip(s.place,destination);return duration>0&&fits(duration,destination)?{id:'travel',duration,planned,reason:'food_provision',destination}:null;};
 if(s.place==='home'&&bag>0)return choose('domestic.store',{},'home','food_provision');
 const q=missing(target);
 if(q.rice+q.vegetables>0){
  if(s.place==='work')return choose('domestic.buy',{quantities:q},'work','food_provision');
  // Do not depart for an errand if there is not even time to shop before work/sleep.
  return fits(trip(s.place,'work')+foodDuration('domestic.buy',{quantities:q}),'work')?travel('work'):null;
 }
 if(s.place!=='home'){
  const cook=foodDuration('domestic.cook',{quantity:target});
  const time=trip(s.place,'home')+(bag>0?5:0)+cook;
  if(fits(time,'home')||(ready===0&&needs.satiety<25&&fits(trip(s.place,'home')+(bag>0?5:0)+33,'home')))return travel('home');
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
