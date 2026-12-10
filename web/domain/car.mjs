// #33 E: exact vehicle fuel accounting. One litre = 1,000,000 microlitres.
// The provisional 75 microlitres/metre corresponds to 7.5 L/100 km.
export const carRules=Object.freeze({
 costCents:'240000',purchaseMinutes:30,shop:'work',fuelStation:'work',refuelMinutes:5,
 metersPerMinute:400,consumptionPerMeter:75,capacityMicrolitres:40_000_000,
 initialMicrolitres:5_000_000,priceCentsPerLitre:160,
 parkingNodes:Object.freeze(['home','work','school','gym'])
});
const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
const nonnegative=n=>Number.isSafeInteger(n)&&n>=0;
export const microlitresPerLitre=1_000_000;
export function carFuelRequired(meters){
 check(nonnegative(meters),'INVALID_CAR_DISTANCE');
 const fuel=meters*carRules.consumptionPerMeter;
 check(nonnegative(fuel),'INVALID_CAR_DISTANCE');return fuel;
}
export function createCar(position){
 return {position:{...position},fuelMicrolitres:carRules.initialMicrolitres,purchasedMicrolitres:0,usedMicrolitres:0};
}
export function validateCarFuel(car){
 check(car&&typeof car==='object'&&Object.keys(car).length===4&&Object.hasOwn(car,'position')&&
  nonnegative(car.fuelMicrolitres)&&car.fuelMicrolitres<=carRules.capacityMicrolitres&&
  nonnegative(car.purchasedMicrolitres)&&car.purchasedMicrolitres%microlitresPerLitre===0&&nonnegative(car.usedMicrolitres)&&
  car.usedMicrolitres%carRules.consumptionPerMeter===0,'INVALID_CAR_FUEL');
 check(BigInt(carRules.initialMicrolitres)+BigInt(car.purchasedMicrolitres)===BigInt(car.fuelMicrolitres)+BigInt(car.usedMicrolitres),'CAR_FUEL_CONSERVATION');
 return true;
}
export function consumeCarFuel(car,meters){
 validateCarFuel(car);
 const fuel=carFuelRequired(meters);
 check(fuel<=car.fuelMicrolitres,'INSUFFICIENT_FUEL');
 const next={...car,fuelMicrolitres:car.fuelMicrolitres-fuel,usedMicrolitres:car.usedMicrolitres+fuel};
 validateCarFuel(next);return next;
}
export function quoteCarRefuel(car,litres){
 validateCarFuel(car);
 check(Number.isSafeInteger(litres)&&litres>=1&&litres<=40,'INVALID_FUEL_QUANTITY');
 const quantity=litres*microlitresPerLitre;
 check(car.fuelMicrolitres+quantity<=carRules.capacityMicrolitres,'FUEL_TANK_CAPACITY');
 const next={...car,fuelMicrolitres:car.fuelMicrolitres+quantity,purchasedMicrolitres:car.purchasedMicrolitres+quantity};
 validateCarFuel(next);
 return {car:next,costCents:String(litres*carRules.priceCentsPerLitre),microlitres:quantity};
}
