// #24/#55: minute-native food inventory. Canonical time is supplied by the
// application, never stored as a second clock. Quantities are game portions.
import {clockParts,validMinute,addMinutes,MINUTES_PER_DAY,MINUTES_PER_WEEK} from './clock.mjs';
import {domesticRules} from './domestic.mjs';
import {validMoney,canAfford,checkedAdd,settleMinuteEnd} from './economy.mjs';
import {advanceMonthlyPayroll,monthlyPayrollView} from './monthly-payroll.mjs';
import {pairedMealOrigins,portionOrigins,validateMealOrigins} from './food-provenance.mjs';
const ingredients=['rice','vegetables'],products=[...ingredients,'meal'];
const containers=['shop','bag','pantry','fridge','freezer'];
export const foodRules=Object.freeze({
 capacities:Object.freeze({shop:40,bag:40,pantry:40,fridge:8,freezer:20}),
 stock:domesticRules.stock,prices:domesticRules.prices,maxBatch:14,
 refrigeratorMinutes:4*MINUTES_PER_DAY,freezerMinutes:30*MINUTES_PER_DAY,
 vegetableMinutes:3*MINUTES_PER_DAY,defaultBudgetCents:'4400'
});
export const foodActions=Object.freeze({
 'domestic.buy':Object.freeze({label:'Comprar ingredientes',place:'work',energy:-2}),
 'domestic.store':Object.freeze({label:'Guardar ingredientes',place:'home',energy:-1}),
 'domestic.cook':Object.freeze({label:'Cocinar por lotes',place:'home',energy:-2})
});
const int=(n,min=0)=>Number.isSafeInteger(n)&&n>=min;
const countMap=keys=>Object.fromEntries(keys.map(k=>[k,0]));
const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
const nonnegative=x=>validMoney(x)&&BigInt(x)>=0n;
const sum=(values)=>values.reduce((a,b)=>{const n=a+b;check(int(n),'FOOD_OVERFLOW');return n;},0);
const amount=(d,c,p)=>sum(d.lots.filter(l=>l.container===c&&(!p||l.product===p)).map(l=>l.quantity));
export const foodQuantity=amount;
export const preparedPortions=d=>sum([amount(d,'fridge','meal'),amount(d,'freezer','meal')]);
// Only portions surviving the entire action are available for that meal.
export const preparedPortionsAt=(d,minute)=>sum(d.lots.filter(l=>l.product==='meal'&&l.expires>minute).map(l=>l.quantity));
const capacity=(d,c)=>foodRules.capacities[c]-amount(d,c);
const expiry=(product,container,created)=>product==='rice'?null:created+(product==='vegetables'?foodRules.vegetableMinutes:container==='fridge'?foodRules.refrigeratorMinutes:foodRules.freezerMinutes);
function addLot(d,container,product,quantity,created,origin){
 if(!quantity)return;
 check(int(d.nextId+1),'FOOD_OVERFLOW');
 const record={id:d.nextId++,container,product,quantity,created,expires:expiry(product,container,created)};
 if(d.provenance&&container!=='shop'){
  if(product==='meal')record.origins=origin;else record.origin=origin;
 }
 d.lots.push(record);
}
function supply(d,product,n,minute){addLot(d,'shop',product,n,minute);d.supplied[product]=sum([d.supplied[product],n]);}
function mapValid(map,keys){return map&&Object.keys(map).length===keys.length&&keys.every(k=>Object.hasOwn(map,k)&&int(map[k]));}
function validateConfig(config){
 check(config&&['automatic','manual'].includes(config.mode)&&int(config.target,1)&&config.target<=foodRules.maxBatch&&nonnegative(config.budgetCents),'FOOD_CONFIG');
}
export function createMinuteFood(minute=0){
 check(validMinute(minute),'INVALID_MINUTE');
 const d={version:1,nextId:0,lots:[],supplied:countMap(ingredients),bought:countMap(ingredients),
  shopWaste:countMap(ingredients),homeWaste:countMap(products),cooked:0,eaten:0,
  mode:'automatic',target:14,budgetCents:foodRules.defaultBudgetCents,weekIndex:clockParts(minute).weekIndex,weekSpentCents:'0'};
 for(const p of ingredients)supply(d,p,foodRules.stock[p],minute);
 validateMinuteFood(d,minute);return d;
}
export function validateMinuteFood(d,minute){
 check(validMinute(minute)&&d&&d.version===1&&int(d.nextId)&&Array.isArray(d.lots),'FOOD_STATE');
 validateConfig(d);
 check(d.weekIndex===clockParts(minute).weekIndex&&nonnegative(d.weekSpentCents),'FOOD_BUDGET');
 const ids=new Set();
 for(const l of d.lots){
  check(l&&int(l.id)&&l.id<d.nextId&&!ids.has(l.id)&&containers.includes(l.container)&&products.includes(l.product)&&int(l.quantity,1)&&validMinute(l.created)&&l.created<=minute,'FOOD_LOT');
  ids.add(l.id);
  check(l.product==='meal'?['fridge','freezer'].includes(l.container):['shop','bag','pantry'].includes(l.container),'FOOD_LOCATION');
  check(l.expires===expiry(l.product,l.container,l.created)&&(l.expires===null||l.expires>minute),'FOOD_EXPIRY');
 }
 for(const c of containers)check(amount(d,c)<=foodRules.capacities[c],'FOOD_CAPACITY');
 for(const m of [d.supplied,d.bought,d.shopWaste])check(mapValid(m,ingredients),'FOOD_ACCOUNT');
 // Aid is a distinct source, not a purchase or a new shop supply. A
 // household that has never received aid has a zero donation ledger.
 if(Object.hasOwn(d,'aidReceived'))check(mapValid(d.aidReceived,ingredients),'FOOD_ACCOUNT');
 check(mapValid(d.homeWaste,products)&&int(d.cooked)&&int(d.eaten),'FOOD_ACCOUNT');
 for(const p of ingredients){
  check(sum([amount(d,'shop',p),d.shopWaste[p],d.bought[p]])===d.supplied[p],'FOOD_SUPPLY_CONSERVATION');
  check(sum([amount(d,'bag',p),amount(d,'pantry',p),d.homeWaste[p],d.cooked])===sum([d.bought[p],d.aidReceived?.[p]??0]),'FOOD_INGREDIENT_CONSERVATION');
 }
 check(sum([preparedPortions(d),d.homeWaste.meal,d.eaten])===d.cooked,'FOOD_MEAL_CONSERVATION');
 const lifetime=ingredients.reduce((n,p)=>n+BigInt(d.bought[p])*BigInt(foodRules.prices[p]),0n);
 check(BigInt(d.weekSpentCents)<=lifetime,'FOOD_BUDGET');
 validateMealOrigins(d);
 return true;
}
// Domain-only lab seam. No command, browser toggle or default migration
// enables this. Past lots explicitly remain unknown.
export function enableMinuteFoodProvenance(d,minute){
 validateMinuteFood(d,minute);
 if(d.provenance)return d;
 const next=structuredClone(d);
 next.provenance=1;
 for(const lot of next.lots){
  if(lot.container==='shop')continue;
  if(lot.product==='meal')lot.origins=[{quantity:lot.quantity,rice:'unknown',vegetables:'unknown'}];
  else lot.origin='unknown';
 }
 validateMinuteFood(next,minute);
 return next;
}
// Internal receiver for a verified transfer from the world food bank.
// Preserve donor lot age and expiry. The paired source withdrawal and
// this destination must commit in one world transaction.
export function receiveFoodAidLots(d,lots,minute){
 validateMinuteFood(d,minute);
 check(Array.isArray(lots)&&lots.length>0,'FOOD_AID_LOTS');
 for(const l of lots){
  check(l&&ingredients.includes(l.product)&&int(l.quantity,1)&&validMinute(l.created)&&l.created<=minute&&
   l.expires===expiry(l.product,'bag',l.created)&&(l.expires===null||l.expires>minute),'FOOD_AID_LOTS');
 }
 check(sum(lots.map(l=>l.quantity))<=capacity(d,'bag'),'FOOD_CAPACITY');
 const next=structuredClone(d);
 next.aidReceived??=countMap(ingredients);
 for(const l of lots){
  addLot(next,'bag',l.product,l.quantity,l.created,'aid');
  next.aidReceived[l.product]=sum([next.aidReceived[l.product],l.quantity]);
 }
 validateMinuteFood(next,minute);
 return next;
}
export function configureMinuteFood(d,config,minute){
 validateMinuteFood(d,minute);validateConfig(config);
 return {...d,mode:config.mode,target:config.target,budgetCents:config.budgetCents};
}
export function advanceMinuteFood(d,from,to){
 check(validMinute(from)&&validMinute(to)&&to===from+1,'FOOD_CLOCK');
 const midnight=to%MINUTES_PER_DAY===0;
 if(!midnight&&!d.lots.some(l=>l.expires!==null&&l.expires<=to))return d;
 validateMinuteFood(d,from);
 const next=structuredClone(d);
 for(const l of next.lots.filter(l=>l.expires!==null&&l.expires<=to)){
  const waste=l.container==='shop'?next.shopWaste:next.homeWaste;
  waste[l.product]=sum([waste[l.product],l.quantity]);
 }
 next.lots=next.lots.filter(l=>l.expires===null||l.expires>to);
 if(midnight){
  const week=clockParts(to).weekIndex;
  if(week!==next.weekIndex){next.weekIndex=week;next.weekSpentCents='0';}
  for(const p of ingredients)supply(next,p,Math.max(0,foodRules.stock[p]-amount(next,'shop',p)),to);
 }
 validateMinuteFood(next,to);return next;
}
// Project only real inventory boundaries, without adding a clock or mutating
// the input. This is equivalent to advancing each intervening minute.
export function forecastMinuteFood(d,from,to){
 validateMinuteFood(d,from);
 check(validMinute(to)&&to>=from&&to-from<=MINUTES_PER_WEEK,'FOOD_CLOCK');
 let next=d,now=from;
 while(now<to){
  const midnight=(Math.floor(now/MINUTES_PER_DAY)+1)*MINUTES_PER_DAY;
  const boundary=next.lots.reduce((n,l)=>l.expires===null?n:Math.min(n,l.expires),midnight);
  if(boundary>to)break;
  next=advanceMinuteFood(next,boundary-1,boundary);now=boundary;
 }
 return next;
}
function take(d,locations,product,quantity,{freshest=false}={}){
 const lots=d.lots.filter(l=>locations.includes(l.container)&&l.product===product)
  .sort((a,b)=>freshest?(b.created-a.created||a.id-b.id):((a.expires??Infinity)-(b.expires??Infinity)||a.created-b.created||a.id-b.id));
 check(sum(lots.map(l=>l.quantity))>=quantity,'FOOD_STOCK');
 const taken=[];let remaining=quantity;
 for(const l of lots){
  if(!remaining)break;
  const n=Math.min(l.quantity,remaining),picked={...l,quantity:n};
  if(d.provenance&&l.product==='meal'){
   picked.origins=portionOrigins(l.origins,0,n);
   l.origins=portionOrigins(l.origins,n,l.quantity-n);
  }
  taken.push(picked);l.quantity-=n;remaining-=n;
 }
 d.lots=d.lots.filter(l=>l.quantity>0);return taken;
}
function basket(q){
 check(mapValid(q,ingredients)&&sum(ingredients.map(p=>q[p]))>0&&ingredients.every(p=>q[p]<=foodRules.maxBatch),'FOOD_BASKET');
 return q;
}
export function foodDuration(id,params={}){
 if(id==='domestic.buy'){basket(params.quantities);return 20;}
 if(id==='domestic.store')return 5;
 if(id==='domestic.cook'){check(int(params.quantity,1)&&params.quantity<=foodRules.maxBatch,'FOOD_BATCH');return 24+9*params.quantity;}
 if(id==='eat')return 25;
 throw Object.assign(new Error('FOOD_ACTION'),{code:'FOOD_ACTION'});
}
// Transaction quote and result use only the real inventory at completion.
// The caller owns the wallet and commits inventory, needs and money together.
export function planMinuteFood(d,id,params,minute,place,balance){
 validateMinuteFood(d,minute);foodDuration(id,params);check(validMoney(balance),'INVALID_MONEY');
 check(place===(id==='domestic.buy'?'work':'home'),'WRONG_LOCATION');
 const next=structuredClone(d);let costCents='0',quantity=0,consumedOrigins;
 if(id==='domestic.buy'){
  const q=basket(params.quantities);quantity=sum(ingredients.map(p=>q[p]));
  check(quantity<=capacity(next,'bag'),'FOOD_CAPACITY');
  costCents=ingredients.reduce((n,p)=>n+BigInt(q[p])*BigInt(foodRules.prices[p]),0n).toString();
  check(canAfford(balance,costCents),'INSUFFICIENT_FUNDS');
  check(BigInt(next.weekSpentCents)+BigInt(costCents)<=BigInt(next.budgetCents),'FOOD_BUDGET_LIMIT');
  for(const p of ingredients){
   for(const l of take(next,['shop'],p,q[p],{freshest:p==='vegetables'}))addLot(next,'bag',p,l.quantity,l.created,'purchased');
   next.bought[p]=sum([next.bought[p],q[p]]);
  }
  next.weekSpentCents=checkedAdd(next.weekSpentCents,costCents);
 }else if(id==='domestic.store'){
  quantity=amount(next,'bag');check(quantity>0,'FOOD_STOCK');
  check(quantity<=capacity(next,'pantry'),'FOOD_CAPACITY');
  for(const p of ingredients)for(const l of take(next,['bag'],p,amount(next,'bag',p)))addLot(next,'pantry',p,l.quantity,l.created,l.origin);
 }else if(id==='domestic.cook'){
  quantity=params.quantity;
  check(quantity<=capacity(next,'fridge')+capacity(next,'freezer'),'FOOD_CAPACITY');
  const [rice,vegetables]=ingredients.map(p=>take(next,['pantry'],p,quantity));
  const chilled=Math.min(quantity,capacity(next,'fridge'));
  const origins=next.provenance?pairedMealOrigins(rice,vegetables,quantity):null;
  addLot(next,'fridge','meal',chilled,minute,origins&&portionOrigins(origins,0,chilled));
  addLot(next,'freezer','meal',quantity-chilled,minute,origins&&portionOrigins(origins,chilled,quantity-chilled));
  next.cooked=sum([next.cooked,quantity]);
 }else{
  quantity=1;const [consumed]=take(next,['fridge','freezer'],'meal',1);
  if(next.provenance)consumedOrigins=consumed.origins[0];
  next.eaten=sum([next.eaten,1]);
 }
 validateMinuteFood(next,minute);
 return {food:next,costCents,quantity,...(consumedOrigins?{consumedOrigins}:{})};
}

// Predict completion with the same ordering as the live transaction.
// The start check still requires current cash. Only already earned wages
// actually settled before the final minute can affect the food ledger.
export function quoteMinuteFoodCompletion(d,id,params,minute,place,balance,monthlyPayroll=null){
 const end=addMinutes(minute,foodDuration(id,params));
 const projected=forecastMinuteFood(d,minute,end);
 let projectedBalance=balance,projectedPayroll=monthlyPayroll;
 for(let midnight=(Math.floor(minute/MINUTES_PER_DAY)+1)*MINUTES_PER_DAY;midnight<end;midnight+=MINUTES_PER_DAY){
  if(projectedPayroll&&monthlyPayrollView(projectedPayroll).nextPayMinute===midnight){
   const paid=advanceMonthlyPayroll(projectedPayroll,projectedBalance,{from:projectedPayroll.throughMinute,to:midnight,paidMinutes:0});
   projectedPayroll=paid.state;
   projectedBalance=paid.liquidCents;
  }
  projectedBalance=settleMinuteEnd(projectedBalance,id,{},midnight,false).balance;
 }
 return planMinuteFood(projected,id,params,end,place,projectedBalance);
}
