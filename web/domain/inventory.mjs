// Pure discrete inventory primitives. No clock, wallet, persistence or UI mutation.
// Quantity is a safe integer in the product's declared unit; capacity is a
// provisional count of units, not mass/volume. Every operation is all-or-nothing.
export const products=Object.freeze({
 rice:Object.freeze({unit:'portion',shelfHours:null}),
 vegetables:Object.freeze({unit:'portion',shelfHours:72}),
 meal:Object.freeze({unit:'portion',shelfHours:48})
});
const int=(n,min=0)=>Number.isSafeInteger(n)&&n>=min;
const id=x=>typeof x==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,95}$/.test(x);
function requireValue(ok,code){if(!ok)throw Object.assign(new Error(code),{code});}
function checkedAdd(a,b){const n=a+b;requireValue(int(n),'QUANTITY_OVERFLOW');return n;}
function validateHour(hour){requireValue(int(hour),'INVALID_HOUR');}
function validateProduct(product){requireValue(typeof product==='string'&&Object.hasOwn(products,product),'UNKNOWN_PRODUCT');}
function validateLot(lot){
 requireValue(lot&&id(lot.id)&&int(lot.quantity,1)&&int(lot.createdHour)&&int(lot.receivedHour)&&lot.receivedHour>=lot.createdHour,'INVALID_LOT');
 validateProduct(lot.product);
 const shelf=products[lot.product].shelfHours;
 const expires=shelf===null?null:checkedAdd(lot.createdHour,shelf);
 requireValue(lot.expiresHour===expires&&(expires===null||lot.receivedHour<expires),'INVALID_EXPIRY');
}
export function usedCapacity(inv){return inv.lots.reduce((sum,l)=>checkedAdd(sum,l.quantity),0);}
export function validateInventory(inv){
 requireValue(inv&&id(inv.id)&&int(inv.capacity)&&Array.isArray(inv.lots),'INVALID_INVENTORY');
 const seen=new Set();
 for(const lot of inv.lots){validateLot(lot);requireValue(!seen.has(lot.id),'DUPLICATE_LOT');seen.add(lot.id);}
 requireValue(usedCapacity(inv)<=inv.capacity,'CAPACITY_EXCEEDED');return true;
}
export function createInventory(inventoryId,capacity){
 const inv={id:inventoryId,capacity,lots:[]};validateInventory(inv);return inv;
}
function validateAt(inv,hour){
 validateHour(hour);validateInventory(inv);
 requireValue(inv.lots.every(l=>l.receivedHour<=hour),'FUTURE_LOT');
}
const expired=(lot,hour)=>lot.expiresHour!==null&&hour>=lot.expiresHour;
const copy=inv=>({...inv,lots:inv.lots.map(l=>({...l}))});
export function createLot({id:lotId,product,quantity,createdHour}){
 validateProduct(product);validateHour(createdHour);
 const shelf=products[product].shelfHours;
 const lot={id:lotId,product,quantity,createdHour,receivedHour:createdHour,expiresHour:shelf===null?null:checkedAdd(createdHour,shelf)};
 validateLot(lot);return lot;
}
// Receipts contain actual accepted quantities. Reused lot IDs may merge only
// when provenance and receipt hour match; transferring between containers never
// resets the production date or expiry. Callers own globally unique source IDs.
function insert(inv,lot){
 const match=inv.lots.find(x=>x.id===lot.id);
 if(match){
  requireValue(['product','createdHour','expiresHour','receivedHour'].every(k=>match[k]===lot[k]),'LOT_ID_CONFLICT');
  match.quantity=checkedAdd(match.quantity,lot.quantity);
 }else inv.lots.push({...lot});
}
export function receiveLot(inv,lot,hour){
 validateAt(inv,hour);validateLot(lot);
 requireValue(lot.receivedHour<=hour,'FUTURE_LOT');
 requireValue(!expired(lot,hour),'EXPIRED_LOT');
 requireValue(lot.quantity<=inv.capacity-usedCapacity(inv),'CAPACITY_EXCEEDED');
 const next=copy(inv);insert(next,{...lot,receivedHour:hour});validateInventory(next);
 return {inventory:next,receipt:{kind:'receive',inventoryId:inv.id,product:lot.product,quantity:lot.quantity,lotId:lot.id,hour}};
}
export function availableQuantity(inv,product,hour){
 validateAt(inv,hour);validateProduct(product);
 return inv.lots.filter(l=>l.product===product&&!expired(l,hour)).reduce((sum,l)=>checkedAdd(sum,l.quantity),0);
}
// FIFO by receipt hour, then canonical lot ID; no locale-dependent ordering.
function fifo(a,b){return a.receivedHour-b.receivedHour||(a.id<b.id?-1:a.id>b.id?1:0);}
export function removeQuantity(inv,product,quantity,hour){
 validateAt(inv,hour);validateProduct(product);requireValue(int(quantity,1),'INVALID_QUANTITY');
 requireValue(availableQuantity(inv,product,hour)>=quantity,'INSUFFICIENT_STOCK');
 const next=copy(inv),removed=[];let remaining=quantity;
 for(const lot of next.lots.filter(l=>l.product===product&&!expired(l,hour)).sort(fifo)){
  if(!remaining)break;const n=Math.min(remaining,lot.quantity);
  removed.push({...lot,quantity:n});lot.quantity-=n;remaining-=n;
 }
 next.lots=next.lots.filter(l=>l.quantity>0);
 validateInventory(next);
 return {inventory:next,lots:removed,receipt:{kind:'remove',inventoryId:inv.id,product,quantity,hour,lots:removed.map(({id,quantity})=>({id,quantity}))}};
}
// Transfer preserves age; a moved fragment gets a caller-provided fresh ID
// derived from a unique transfer ID and its ordinal, avoiding ambiguous merges
// when fragments from the same origin return on different dates.
export function transferQuantity(from,to,{product,quantity,hour,transferId}){
 validateAt(from,hour);validateAt(to,hour);requireValue(from.id!==to.id,'SAME_INVENTORY');
 requireValue(id(transferId)&&transferId.length<=70,'INVALID_TRANSFER_ID');
 requireValue(int(quantity,1),'INVALID_QUANTITY');
 requireValue(quantity<=to.capacity-usedCapacity(to),'CAPACITY_EXCEEDED');
 const withdrawal=removeQuantity(from,product,quantity,hour),next=copy(to),movements=[];
 for(const [index,lot] of withdrawal.lots.entries()){
  const moved={...lot,id:transferId+':'+index,receivedHour:hour};
  requireValue(!next.lots.some(x=>x.id===moved.id)&&!from.lots.some(x=>x.id===moved.id),'LOT_ID_CONFLICT');
  insert(next,moved);movements.push({sourceLotId:lot.id,targetLotId:moved.id,quantity:lot.quantity,expiresHour:lot.expiresHour});
 }
 validateInventory(next);
 return {from:withdrawal.inventory,to:next,receipt:{kind:'transfer',transferId,from:from.id,to:to.id,product,quantity,hour,lots:movements}};
}
export function purgeExpired(inv,hour){
 validateAt(inv,hour);
 const discarded=inv.lots.filter(l=>expired(l,hour)).sort(fifo).map(l=>({...l}));
 const next={...inv,lots:inv.lots.filter(l=>!expired(l,hour)).map(l=>({...l}))};
 return {inventory:next,receipt:{kind:'expire',inventoryId:inv.id,hour,quantity:discarded.reduce((sum,l)=>checkedAdd(sum,l.quantity),0),lots:discarded}};
}
