// Domestic economy laboratory, cut B. No DOM, clock mutation or wallet posting.
// The caller owns authorization, command atomicity, time and money settlement.
import {products,createInventory,createLot,validateInventory,receiveLot,availableQuantity,transferQuantity,purgeExpired} from './inventory.mjs';
import {quoteRatio} from './economy.mjs';
export const domesticRules=Object.freeze({
 capacities:Object.freeze({shop:40,bag:12,pantry:40}),
 stock:Object.freeze({rice:24,vegetables:16}),
 prices:Object.freeze({rice:'85',vegetables:'135'})
});
export const domesticActions=Object.freeze({
 'domestic.buy':Object.freeze({label:'Comprar provisiones',place:'work',energy:-2,stress:0}),
 'domestic.store':Object.freeze({label:'Guardar provisiones',place:'home',energy:-1,stress:0})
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
 const ids=new Set(),total=counts();
 for(const key of containers){
  const inv=d[key];validateInventory(inv);
  requireValue(inv.id===key&&inv.capacity===domesticRules.capacities[key],'DOMESTIC_CONTAINER');
  for(const lot of inv.lots){
   requireValue(!ids.has(lot.id),'DOMESTIC_DUPLICATE_ID');ids.add(lot.id);
   const match=/^(?:s:(0|[1-9]\d*)|t:(0|[1-9]\d*):(0|[1-9]\d*))$/.exec(lot.id);
   requireValue(match&&int(Number(match[1]??match[2]))&&Number(match[1]??match[2])<d.nextId,'DOMESTIC_ID');
   requireValue(lot.receivedHour<=hour&&(lot.expiresHour===null||lot.expiresHour>hour),'DOMESTIC_LOT_TIME');
   total[lot.product]=add(total[lot.product],lot.quantity);
  }
 }
 for(const map of [d.supplied,d.discarded]){
  requireValue(map&&Object.keys(map).length===productIds.length&&productIds.every(p=>Object.hasOwn(map,p)&&int(map[p])),'DOMESTIC_ACCOUNT');
 }
 for(const p of productIds)requireValue(add(total[p],d.discarded[p])===d.supplied[p],'INVENTORY_CONSERVATION');
 return true;
}
export function initializeDomestic(hour){
 requireValue(int(hour),'DOMESTIC_CLOCK');
 const d={hour,nextId:0,shop:createInventory('shop',domesticRules.capacities.shop),bag:createInventory('bag',domesticRules.capacities.bag),pantry:createInventory('pantry',domesticRules.capacities.pantry),supplied:counts(),discarded:counts()};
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
// Prepare exactly one transfer. Price derives from the declared catalog and
// quantity; no user-supplied prices or IDs, no new wallet balance here.
export function planDomestic(d,command,hour,place){
 requireValue(d!==null&&d!==undefined,'DOMESTIC_DISABLED');
 validateDomestic(d,hour);
 requireValue(command&&Object.hasOwn(domesticActions,command.type),'UNKNOWN_DOMESTIC_ACTION');
 const action=domesticActions[command.type];
 requireValue(place===action.place,'WRONG_LOCATION');
 const {product,quantity}=command;
 requireValue(typeof product==='string'&&Object.hasOwn(products,product),'UNKNOWN_PRODUCT');
 requireValue(int(quantity,1),'INVALID_QUANTITY');
 const buy=command.type==='domestic.buy';
 if(buy)requireValue(Object.hasOwn(domesticRules.prices,product),'NOT_FOR_SALE');
 const next=structuredClone(d),from=buy?'shop':'bag',to=buy?'bag':'pantry';
 const transfer=transferQuantity(next[from],next[to],{product,quantity,hour,transferId:nextId(next,'t')});
 next[from]=transfer.from;next[to]=transfer.to;
 const costCents=buy?quoteRatio(domesticRules.prices[product],String(quantity),'1','debit').amountCents:'0';
 validateDomestic(next,hour);
 return {domestic:next,activity:{...action,costCents},receipt:{...transfer.receipt,kind:buy?'purchase':'store',costCents}};
}
