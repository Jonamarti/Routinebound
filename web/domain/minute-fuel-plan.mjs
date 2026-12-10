// #33 G: read-only fuel provisioning. A detour never reserves money or
// adds fuel; it proposes a real car journey followed by a normal refuel.
import {clockParts,MAX_MINUTE,MINUTES_PER_HOUR} from './clock.mjs';
import {minutePlannedAt} from './minute-routines.mjs';
import {readMinuteNeeds} from './minute-needs.mjs';
import {currentWalkingPosition,carParkingAllowed,samePosition,nodePosition,planTravel} from './walking.mjs';
import {carRules,carFuelRequired,consumeCarFuel} from './car.mjs';
import {transportPreference,transportResources,automaticTravelLeg} from './transport-policy.mjs';
import {autoFuelRules,quoteAutomaticFuel} from './fuel-budget.mjs';
const protectedSlot=id=>id==='work'||id==='sleep';
const discrete=new Set(['eat','water','hygiene']);

// Conservative demand estimate, not a second simulation: potential car
// distance between successive car-accessible planned locations over the
// next 24 hours, plus the final return to the station. No fuel or time moves.
export function forecastFuelDemand(state,catalog){
 const car=transportResources(state).car;
 if(!car)return 0;
 let position=car.position,meters=0;
 const start=clockParts(state.timeline.minute).legacyHour;
 for(let h=0;h<autoFuelRules.forecastHours;h++){
  const minute=(start+h)*MINUTES_PER_HOUR;
  if(minute>MAX_MINUTE)break;
  const place=catalog[minutePlannedAt(state.week,minute)].place;
  if(!carParkingAllowed(place))continue;
  const leg=planTravel(position,place,'car');
  meters+=leg.meters;position=nodePosition(place);
 }
 meters+=planTravel(position,carRules.fuelStation,'car').meters;
 return carFuelRequired(meters);
}
export function planFuelProvision(s,catalog,durations){
 if(!s.mobility?.fuelPolicy?.enabled||transportPreference(s)==='walk')return null;
 const resources=transportResources(s),car=resources.car;
 const origin=currentWalkingPosition(s);
 if(!car||!samePosition(origin,car.position))return null;
 const station=carRules.fuelStation,now=s.timeline.minute,p=clockParts(now);
 const planned=minutePlannedAt(s.week,now);
 // Food provisioning runs first. Do not steal protected blocks, scheduled
 // meals/aseo/drinks or urgent personal care to top up a vehicle.
 if(protectedSlot(planned)||(discrete.has(planned)&&s.servedSlot!==p.legacyHour))return null;
 const needs=readMinuteNeeds(s.needs);
 if(needs.hydration<30||needs.satiety<25||needs.energy<12||(s.place==='home'&&needs.hygiene<20))return null;
 const demand=forecastFuelDemand(s,catalog);
 if(car.fuelMicrolitres>Math.max(autoFuelRules.lowMicrolitres,demand))return null;
 const atStation=s.place===station;
 // Balanced mode fills opportunistically; only explicit car preference
 // authorises a dedicated driving errand away from the station.
 if(!atStation&&transportPreference(s)!=='prefer_car')return null;
 const leg=planTravel(origin,station,'car'),fuel=carFuelRequired(leg.meters);
 if(fuel>car.fuelMicrolitres)return null;
 const completion=now+leg.duration+carRules.refuelMinutes;
 if(completion>MAX_MINUTE||completion>(p.legacyHour+1)*MINUTES_PER_HOUR)return null;
 const arrived={...consumeCarFuel(car,leg.meters),position:nodePosition(station)};
 const quote=quoteAutomaticFuel(s,arrived,completion);
 if(!quote)return null;
 // Do not set off unless the projected purchase and onward departure fit.
 // Future legs see the tank after the proposed fill and the actual parked bike.
 for(let h=1;h<=168;h++){
  const deadline=(p.legacyHour+h)*MINUTES_PER_HOUR;
  if(deadline>MAX_MINUTE)break;
  const id=minutePlannedAt(s.week,deadline);
  if(!protectedSlot(id))continue;
  const left=deadline-completion;
  if(left<0)return null;
  const onward=automaticTravelLeg(s,catalog[id].place,{from:station,bicycle:resources.bicycle,car:quote.car,maxMinutes:left,departureMinute:completion,cashCents:(BigInt(s.moneyCents)-BigInt(quote.costCents)).toString(),legacyDuration:durations.travel});
  if(onward.duration>left)return null;
  break;
 }
 if(atStation)return {id:'car.refuel',duration:carRules.refuelMinutes,planned,reason:'fuel_provision',litres:quote.litres};
 return {id:'travel',duration:leg.duration,planned,reason:'fuel_provision',destination:station,mode:'car',transportReason:'fuel_station',
  fuelMicrolitres:fuel,fuelCostMicrocents:fuel*carRules.priceCentsPerLitre};
}
