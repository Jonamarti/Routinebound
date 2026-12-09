// Domestic economy laboratory, cut B. No DOM, clock mutation or wallet posting.
// The caller owns authorization, command atomicity, time and money settlement.
import {products,createInventory,createLot,validateInventory,receiveLot,availableQuantity,transferQuantity,purgeExpired,removeQuantity} from './inventory.mjs';
import {validateMenu,advanceMenu,recordMenuPurchase} from './menu.mjs';
import {quoteRatio} from './economy.mjs';
export const domesticRules=Object.freeze({
 capacities:Object.freeze({shop:40,bag:12,pantry:40}),
 stock:Object.freeze({rice:24,vegetables:16}),
 prices:Object.freeze({rice:'85',vegetables:'135'})
});
// One balanced-for-gameplay recipe fixture; nutritional variety is a later cut.
export const recipes=Object.freeze({'rice-vegetables':Object.freeze({label:'Arroz con verduras',inputs:Object.freeze({rice:1,vegetables:1}),maxPortions:4,output:'meal'})});
export const domesticActions=Object.freeze({
 'domestic.buy':Object.freeze({label:'Comprar provisiones',place:'work',energy:-2,stress:0}),
 'domestic.store':Object.freeze({label:'Guardar provisiones',place:'home',energy:-1,stress:0}),
 'domestic.cook':Object.freeze({label:'Cocinar',place:'home',energy:-2,stress:0}),
 'domestic.eat':Object.freeze({label:'Comer ración preparada',place:'home',energy:2,satiety:48,hydration:36})
});
const containers=Object.keys(domesticRules.capacities);
const productIds=Object.keys(products);
const int=(n,min=0)=>Number.isSafeInteger(n)&&n>=min;
function requireValue(ok,code){if(!ok)throw Object.assign(new Error(code),{code});}
function add(a,b){const n=a+b;requireValue(int(n),'QUANTITY_OVERFLOW');return n;}
const counts=()=>Object.fromEntries(productIds.map(p=>[p,0]));
function nextId(d,prefix){const n=d.nextId;d.nextId=add(n,1);return prefix+':'+n;}
function supply(d,product,quantity,hour,receipts){
 if(quantity===0)return;
 const lot=createLot({id:nextId(d,'s'),product,quantity,createdHour:hour});
 const r=receiveLot(d.shop,lot,hour);d.shop=r.inventory;
 d.supplied[product]=add(d.supplied[product],quantity);receipts.push({...r.receipt,kind:'supply'});
}
export function validateDomestic(d,hour){
 requireValue(int(hour)&&d&&typeof d==='object'&&d.hour===hour&&int(d.nextId),'DOMESTIC_CLOCK');
 if(Object.hasOwn(d,'menu'))validateMenu(d.menu,hour);
 const ids=new Set(),total=counts();
 for(const key of containers){
  const inv=d[key];validateInventory(inv);
  requireValue(inv.id===key&&inv.capacity===domesticRules.capacities[key],'DOMESTIC_CONTAINER');
  for(const lot of inv.lots){
   requireValue(!ids.has(lot.id),'DOMESTIC_DUPLICATE_ID');ids.add(lot.id);
   const match=/^(?:(?:s|c):(0|[1-9]\d*)|t:(0|[1-9]\d*):(0|[1-9]\d*))$/.exec(lot.id);
   requireValue(match&&int(Number(match[1]??match[2]))&&Number(match[1]??match[2])<d.nextId,'DOMESTIC_ID');
   requireValue(lot.receivedHour<=hour&&(lot.expiresHour===null||lot.expiresHour>hour),'DOMESTIC_LOT_TIME');
   requireValue(lot.product!=='meal'||key==='pantry','DOMESTIC_MEAL_LOCATION');
   total[lot.product]=add(total[lot.product],lot.quantity);
  }
 }
 for(const map of [d.supplied,d.discarded]){
  requireValue(map&&Object.keys(map).length===productIds.length&&productIds.every(p=>Object.hasOwn(map,p)&&int(map[p])),'DOMESTIC_ACCOUNT');
 }
 requireValue(int(d.cooked)&&int(d.eaten)&&d.eaten<=d.cooked&&d.supplied.meal===0,'DOMESTIC_FOOD_ACCOUNT');
 // Each cooked portion transforms one rice and one vegetable portion into one meal.
 for(const p of ['rice','vegetables'])requireValue(add(add(total[p],d.discarded[p]),d.cooked)===d.supplied[p],'INVENTORY_CONSERVATION');
 requireValue(add(add(total.meal,d.discarded.meal),d.eaten)===d.cooked,'INVENTORY_CONSERVATION');
 return true;
}
export function initializeDomestic(hour){
 requireValue(int(hour),'DOMESTIC_CLOCK');
 const d={hour,nextId:0,shop:createInventory('shop',domesticRules.capacities.shop),bag:createInventory('bag',domesticRules.capacities.bag),pantry:createInventory('pantry',domesticRules.capacities.pantry),supplied:counts(),discarded:counts(),cooked:0,eaten:0};
 const receipts=[];
 for(const p of Object.keys(domesticRules.stock))supply(d,p,domesticRules.stock[p],hour,receipts);
 validateDomestic(d,hour);
 return d;
}
// Expiration and replenishment are explicit, deterministic supply/waste movements.
// No elapsed-hour shortcuts: one call for each actual hour, including travel.
export function advanceDomestic(d,hour){
 requireValue(d!==null&&hour===d?.hour+1,'DOMESTIC_CLOCK');
 validateDomestic(d,hour-1);
 const next=structuredClone(d),receipts=[];
 next.hour=hour;
 if(Object.hasOwn(next,'menu'))next.menu=advanceMenu(next.menu,hour);
 for(const key of containers){
  const p=purgeExpired(next[key],hour);next[key]=p.inventory;
  if(p.receipt.quantity){
   for(const lot of p.receipt.lots)next.discarded[lot.product]=add(next.discarded[lot.product],lot.quantity);
   receipts.push(p.receipt);
  }
 }
 if(hour%24===0){
  for(const product of Object.keys(domesticRules.stock)){
   const qty=domesticRules.stock[product]-availableQuantity(next.shop,product,hour);
   if(qty>0)supply(next,product,qty,hour,receipts);
  }
 }
 validateDomestic(next,hour);
 return {domestic:next,receipts};
}
// Shared availability query for routine planning and browser display.
export function hasPreparedMeal(d,hour){return d!==null&&availableQuantity(d.pantry,'meal',hour)>0;}
// Prepare exactly one operation. Price derives from the declared catalog and
// quantity; no user-supplied prices or IDs, no new wallet balance here.
export function planDomestic(d,command,hour,place){
 requireValue(d!==null&&d!==undefined,'DOMESTIC_DISABLED');
 validateDomestic(d,hour);
 requireValue(command&&Object.hasOwn(domesticActions,command.type),'UNKNOWN_DOMESTIC_ACTION');
 const action=domesticActions[command.type];
 requireValue(place===action.place,'WRONG_LOCATION');
 const {product,quantity}=command;
 if(command.type==='domestic.cook'){
  requireValue(typeof command.recipe==='string'&&Object.hasOwn(recipes,command.recipe),'UNKNOWN_RECIPE');
  const recipe=recipes[command.recipe];requireValue(int(quantity,1)&&quantity<=recipe.maxPortions,'INVALID_BATCH');
  const next=structuredClone(d),inputs=[];
  for(const [ingredient,perPortion] of Object.entries(recipe.inputs)){
   const r=removeQuantity(next.pantry,ingredient,perPortion*quantity,hour);
   next.pantry=r.inventory;inputs.push(r.receipt);
  }
  const lot=createLot({id:nextId(next,'c'),product:recipe.output,quantity,createdHour:hour});
  const output=receiveLot(next.pantry,lot,hour);next.pantry=output.inventory;next.cooked=add(next.cooked,quantity);
  validateDomestic(next,hour);
  return {domestic:next,activity:{...action,costCents:'0'},receipt:{kind:'cook',recipe:command.recipe,quantity,hour,inputs,output:output.receipt,costCents:'0'}};
 }
 if(command.type==='domestic.eat'){
  requireValue(quantity===undefined||quantity===1,'INVALID_QUANTITY');
  const next=structuredClone(d),r=removeQuantity(next.pantry,'meal',1,hour);
  next.pantry=r.inventory;next.eaten=add(next.eaten,1);validateDomestic(next,hour);
  return {domestic:next,activity:{...action,costCents:'0'},receipt:{...r.receipt,kind:'consume',costCents:'0'}};
 }
 requireValue(typeof product==='string'&&Object.hasOwn(products,product),'UNKNOWN_PRODUCT');
 requireValue(int(quantity,1),'INVALID_QUANTITY');
 const buy=command.type==='domestic.buy';
 if(buy)requireValue(Object.hasOwn(domesticRules.prices,product),'NOT_FOR_SALE');
 const next=structuredClone(d),from=buy?'shop':'bag',to=buy?'bag':'pantry';
 const transfer=transferQuantity(next[from],next[to],{product,quantity,hour,transferId:nextId(next,'t')});
 next[from]=transfer.from;next[to]=transfer.to;
 const costCents=buy?quoteRatio(domesticRules.prices[product],String(quantity),'1','debit').amountCents:'0';
 if(buy&&Object.hasOwn(next,'menu'))next.menu=recordMenuPurchase(next.menu,costCents,hour);
 validateDomestic(next,hour);
 return {domestic:next,activity:{...action,costCents},receipt:{...transfer.receipt,kind:buy?'purchase':'store',costCents}};
}
