// #124 A: shared emergency-food institution, pure transactions only.
// No actor can obtain food merely by advancing time. The application must
// authorize the real visit, location and elapsed duration and commit the
// source bank and destination household inventory atomically.
import {validMinute,MINUTES_PER_DAY,MINUTES_PER_WEEK} from './clock.mjs';
import {validMoney,canAfford} from './economy.mjs';
import {foodRules,foodQuantity,preparedPortionsAt,validateMinuteFood,receiveFoodAidLots} from './minute-food.mjs';
import {validateNpcFood,receiveNpcFoodAid,npcFoodRules} from './npc-food.mjs';

const products=['rice','vegetables'];
const count=()=>({rice:0,vegetables:0});
const int=(n,min=0)=>Number.isSafeInteger(n)&&n>=min;
const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
const add=(a,b)=>{const n=a+b;check(int(n),'AID_QUANTITY_OVERFLOW');return n;};
const sum=values=>values.reduce(add,0);
const identifier=x=>typeof x==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(x);
const day=m=>Math.floor(m/MINUTES_PER_DAY);
const expiry=(p,created)=>p==='vegetables'?created+foodRules.vegetableMinutes:null;
const exact=(x,keys)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&
 Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const mapValid=x=>exact(x,products)&&products.every(p=>int(x[p]));
export const foodBankRules=Object.freeze({
 capacityPerProduct:240,dailyDonationPortions:60,packagePortions:4,reservePortions:2,
 maxDailyVisits:60,cooldownMinutes:2*MINUTES_PER_DAY,openMinute:480,closeMinute:1200,visitMinutes:20
});
function validateRules(r){
 check(exact(r,Object.keys(foodBankRules))&&Object.values(r).every(n=>int(n,1))&&
  r.capacityPerProduct<=100000&&r.dailyDonationPortions<=r.capacityPerProduct&&
  r.packagePortions<=foodRules.maxBatch&&r.capacityPerProduct>=r.packagePortions&&
  r.reservePortions<=r.packagePortions&&r.cooldownMinutes>=MINUTES_PER_DAY&&
  r.maxDailyVisits<=100000&&r.openMinute<r.closeMinute&&r.closeMinute<=MINUTES_PER_DAY&&
  r.visitMinutes<=r.closeMinute-r.openMinute,'AID_POLICY');
}
export const bankStock=(b,p)=>sum(b.lots.filter(l=>l.product===p).map(l=>l.quantity));
export function validateFoodBank(b){
 check(exact(b,['version','id','place','rules','activatedAt','throughMinute','nextId','lots','supplied','given','waste','dayVisits','totalVisits','lastVisitByActor'])&&
  b.version===1&&identifier(b.id)&&identifier(b.place)&&validMinute(b.activatedAt)&&validMinute(b.throughMinute)&&
  b.activatedAt<=b.throughMinute&&int(b.nextId)&&Array.isArray(b.lots)&&
  [b.supplied,b.given,b.waste].every(mapValid)&&int(b.dayVisits)&&int(b.totalVisits)&&
  b.lastVisitByActor&&typeof b.lastVisitByActor==='object'&&!Array.isArray(b.lastVisitByActor),'AID_STATE');
 validateRules(b.rules);
 const seen=new Set();
 for(const l of b.lots){
  check(exact(l,['id','product','quantity','created','expires'])&&int(l.id)&&l.id<b.nextId&&!seen.has(l.id)&&
   products.includes(l.product)&&int(l.quantity,1)&&validMinute(l.created)&&l.created>=b.activatedAt&&l.created<=b.throughMinute&&
   l.expires===expiry(l.product,l.created)&&(l.expires===null||l.expires>b.throughMinute),'AID_LOT');
  seen.add(l.id);
 }
 for(const p of products){
  const n=bankStock(b,p);
  check(n<=b.rules.capacityPerProduct&&sum([n,b.given[p],b.waste[p]])===b.supplied[p]&&
   b.given[p]===b.totalVisits*b.rules.packagePortions,'AID_CONSERVATION');
 }
 const claims=Object.entries(b.lastVisitByActor);
 check(b.totalVisits>=claims.length&&b.dayVisits<=b.rules.maxDailyVisits,'AID_VISIT_COUNT');
 for(const [id,m] of claims){
  check(identifier(id)&&validMinute(m)&&m>=b.activatedAt+b.rules.visitMinutes&&m<=b.throughMinute&&
   m%MINUTES_PER_DAY>=b.rules.openMinute+b.rules.visitMinutes&&
   m%MINUTES_PER_DAY<=b.rules.closeMinute,'AID_VISIT_HISTORY');
 }
 check(b.dayVisits===claims.filter(([,m])=>day(m)===day(b.throughMinute)).length,'AID_VISIT_COUNT');
 return true;
}
function donate(b,minute,receipts){
 for(const p of products){
  const n=Math.min(b.rules.dailyDonationPortions,b.rules.capacityPerProduct-bankStock(b,p));
  if(!n)continue;
  const id=b.nextId;b.nextId=add(id,1);
  b.lots.push({id,product:p,quantity:n,created:minute,expires:expiry(p,minute)});
  b.supplied[p]=add(b.supplied[p],n);
  receipts.push({reason:'aid.donation',source:'donor.abstract',target:b.id,product:p,quantity:n,minute,lotId:id});
 }
}
function expire(b,minute,receipts){
 const kept=[];
 for(const l of b.lots){
  if(l.expires!==null&&l.expires<=minute){
   b.waste[l.product]=add(b.waste[l.product],l.quantity);
   receipts.push({reason:'aid.expired',source:b.id,product:l.product,quantity:l.quantity,minute:l.expires,lotId:l.id});
  }else kept.push(l);
 }
 b.lots=kept;
}
export function createFoodBank({minute=0,id='food-bank',place='food-bank',rules={}}={}){
 check(validMinute(minute),'INVALID_MINUTE');
 const b={version:1,id,place,rules:{...foodBankRules,...rules},activatedAt:minute,throughMinute:minute,nextId:0,
  lots:[],supplied:count(),given:count(),waste:count(),dayVisits:0,totalVisits:0,lastVisitByActor:{}};
 validateRules(b.rules);
 const receipts=[];donate(b,minute,receipts);validateFoodBank(b);
 return {bank:b,receipts};
}
// All callers use the world minute. A second call at the same instant
// never creates another donation. No more than one week per command.
export function advanceFoodBank(source,to){
 validateFoodBank(source);
 check(validMinute(to)&&to>=source.throughMinute&&to-source.throughMinute<=MINUTES_PER_WEEK,'AID_CLOCK');
 const b=structuredClone(source),receipts=[];
 for(let m=(day(b.throughMinute)+1)*MINUTES_PER_DAY;m<=to;m+=MINUTES_PER_DAY){
  expire(b,m,receipts);b.dayVisits=0;donate(b,m,receipts);
 }
 expire(b,to,receipts);b.throughMinute=to;
 validateFoodBank(b);return {bank:b,receipts};
}
export function foodAidEligibility(bank,actor){
 validateFoodBank(bank);
 const now=bank.throughMinute;
 check(actor?.timeline?.minute===now&&validMoney(actor.moneyCents),'AID_ACTOR_CLOCK');
 check(!(actor.food&&actor.npcFood),'AID_AMBIGUOUS_INVENTORY');
 let available,price;
 if(actor.npcFood){
  validateNpcFood(actor.npcFood,now);
  available=actor.npcFood.reserve;price=BigInt(npcFoodRules.portionCostCents);
 }else{
  if(!actor.food)return {eligible:false,reason:'AID_INVENTORY_REQUIRED'};
  validateMinuteFood(actor.food,now);
  const owned=p=>foodQuantity(actor.food,'bag',p)+foodQuantity(actor.food,'pantry',p);
  available=preparedPortionsAt(actor.food,now)+Math.min(...products.map(owned));price=sumPrice();
 }
 const shortfall=Math.max(0,bank.rules.reservePortions-available);
 const minimumCost=(BigInt(shortfall)*price).toString();
 const eligible=shortfall>0&&!canAfford(actor.moneyCents,minimumCost);
 return {eligible,available,minimumCostCents:minimumCost,
  reason:eligible?'AID_ELIGIBLE':shortfall===0?'AID_FOOD_AVAILABLE':'AID_CAN_AFFORD_FOOD'};
}
function sumPrice(){return products.reduce((n,p)=>n+BigInt(foodRules.prices[p]),0n);}
function withdraw(b,p,n){
 const lots=b.lots.filter(l=>l.product===p).sort((a,z)=>
  a.created-z.created||a.id-z.id);
 const taken=[];let remaining=n;
 for(const l of lots){
  if(!remaining)break;
  const quantity=Math.min(remaining,l.quantity);
  taken.push({...l,quantity});l.quantity-=quantity;remaining-=quantity;
 }
 check(remaining===0,'AID_STOCK');
 b.lots=b.lots.filter(l=>l.quantity>0);
 return taken;
}
// Service hours only: no promise about location, stock, cooldown, or eligibility.
export function foodAidServiceOpen(rules,from,to=from+rules.visitMinutes){
 return validMinute(from)&&validMinute(to)&&day(from)===day(to)&&
  from%MINUTES_PER_DAY>=rules.openMinute&&to%MINUTES_PER_DAY<=rules.closeMinute;
}
// Time left before this visitor can start another collection. This is
// independent of service hours, stock and eligibility.
export function foodAidCooldownRemaining(bank,actorId,minute){
 const last=Object.hasOwn(bank.lastVisitByActor,actorId)?bank.lastVisitByActor[actorId]:null;
 return last===null?0:Math.max(0,bank.rules.cooldownMinutes-(minute-last));
}
// Settle an application-owned, completed visit. A snapshot with no money is
// insufficient by itself: the caller must supply its real authorized visit.
// Do not expose this domain function as a UI command accepting arbitrary
// location/time; the future world integration must derive both from state.
export function settleFoodAidVisit(source,actorId,actor,{from,to}){
 validateFoodBank(source);
 const r=source.rules;
 check(identifier(actorId)&&validMinute(from)&&validMinute(to)&&
  from>=source.activatedAt&&to===source.throughMinute&&to-from===r.visitMinutes&&actor?.timeline?.minute===to,'AID_VISIT_TIME');
 check(actor.place===source.place&&(!actor.mobility||actor.mobility.position?.node===source.place),'AID_WRONG_LOCATION');
 check(foodAidServiceOpen(r,from,to),'AID_CLOSED');
 check(foodAidCooldownRemaining(source,actorId,from)===0,'AID_COOLDOWN');
 const eligibility=foodAidEligibility(source,actor);
 check(eligibility.eligible,eligibility.reason);
 check(source.dayVisits<r.maxDailyVisits,'AID_DAILY_CAPACITY');
 check(products.every(p=>bankStock(source,p)>=r.packagePortions),'AID_STOCK');
 // Validate both sides before returning either. A full bag or other failure
 // leaves the source bank, visit history and household untouched.
 const bank=structuredClone(source),lots=products.flatMap(p=>withdraw(bank,p,r.packagePortions));
 const destination=actor.npcFood?{npcFood:receiveNpcFoodAid(actor.npcFood,r.packagePortions,to)}:{food:receiveFoodAidLots(actor.food,lots,to)};
 for(const p of products)bank.given[p]=add(bank.given[p],r.packagePortions);
 bank.lastVisitByActor={...bank.lastVisitByActor,[actorId]:to};
 bank.dayVisits=add(bank.dayVisits,1);bank.totalVisits=add(bank.totalVisits,1);
 validateFoodBank(bank);
 return {bank,...destination,receipt:{reason:'aid.collection',source:bank.id,target:actorId,minute:to,from,
  costCents:'0',lots,quantities:Object.fromEntries(products.map(p=>[p,r.packagePortions]))}};
}

// Ordinary inability to collect is an economic outcome, not a transaction
// failure. Invalid clocks, location, state or duplicate claim IDs are
// programming errors and abort the entire batch before publication.
const denialCodes=new Set(['AID_COOLDOWN','AID_FOOD_AVAILABLE','AID_CAN_AFFORD_FOOD',
 'AID_DAILY_CAPACITY','AID_STOCK','FOOD_CAPACITY','NPC_FOOD_CAPACITY']);
export function settleFoodAidClaims(source,claims){
 validateFoodBank(source);
 check(Array.isArray(claims),'AID_CLAIMS');
 const seen=new Set(),now=source.throughMinute;
 for(const claim of claims){
  check(claim&&identifier(claim.actorId)&&!seen.has(claim.actorId)&&
   claim.to===now&&validMinute(claim.from)&&claim.actor?.timeline?.minute===now&&
   !!(claim.actor.food||claim.actor.npcFood),'AID_CLAIMS');
  seen.add(claim.actorId);
 }
 // Every claim is a completed visit at the same frontier. Stable identity
 // is the deterministic tie-breaker, never screen distance or LOD.
 const ordered=[...claims].sort((a,b)=>a.actorId<b.actorId?-1:a.actorId>b.actorId?1:0);
 let bank=source;const transfers=[],denials=[];
 for(const {actorId,actor,from,to} of ordered){
  try{
   const {bank:next,...transfer}=settleFoodAidVisit(bank,actorId,actor,{from,to});
   bank=next;transfers.push({actorId,...transfer});
  }catch(e){
   if(!denialCodes.has(e.code))throw e;
   denials.push({reason:'aid.denied',source:source.id,target:actorId,minute:to,from,code:e.code});
  }
 }
 return {bank,transfers,denials};
}
