// #33 D/F: deterministic transport choices and read-only resource forecasts.
// Fuel is already paid for: the equivalent cost informs the decision but
// never creates another debit. Only the engine commits travelled metres.
import {currentWalkingPosition,currentBicyclePosition,currentCarPosition,nodePosition,samePosition,planTravel,carParkingAllowed,planBusTravel,actorMayUsePosition} from './walking.mjs';
import {actorMayUsePlace} from './district.mjs';
import {carRules,carFuelRequired,consumeCarFuel,microlitresPerLitre,validateCarFuel} from './car.mjs';
import {validMinute,MAX_MINUTE} from './clock.mjs';
import {busPolicyRules,automaticFareAllowed,recordAutomaticFare,projectedCash} from './bus-budget.mjs';
export const transportPreferences=Object.freeze(['auto','walk','prefer_car']);
export const minimumBikeSavingMinutes=2;
export const automaticCarRules=Object.freeze({minimumDistanceMeters:2000,minimumSavingMinutes:5,
 preferredSavingVsWalk:2,maxFuelCentsPerMinuteSaved:20});
export const transportPreference=s=>s.mobility?.preference??'auto';
export function validTransportPreference(value){return transportPreferences.includes(value);}
function check(ok,code){if(!ok)throw Object.assign(new Error(code),{code});}
export function transportResources(state){
 const car=state.mobility?.car;
 return {bicycle:currentBicyclePosition(state),car:car?{...car,position:currentCarPosition(state)}:null,
  ...(state.mobility?.busPolicy?.enabled?{cashCents:state.moneyCents,asOfMinute:state.timeline.minute,busPolicy:{...state.mobility.busPolicy}}:{})};
}
export function resourcesAfterLeg(leg){return {bicycle:leg.bicycleAfter,car:leg.carAfter,...(leg.transitAfter??{})};}
function privateTravelLeg(state,destination,{
 from=state.place,bicycle=currentBicyclePosition(state),car=transportResources(state).car,
 maxMinutes=Infinity,legacyDuration=30,urgent=false,carDeadline=true
}={}){
 check(maxMinutes===Infinity||(Number.isSafeInteger(maxMinutes)&&maxMinutes>=0),'INVALID_TRAVEL_WINDOW');
 check(typeof urgent==='boolean'&&typeof carDeadline==='boolean','INVALID_TRAVEL_WINDOW');
 check(actorMayUsePlace(state,destination)&&actorMayUsePlace(state,from),'SCALE_SITE_FORBIDDEN');
 if(!state.mobility)return {destination,mode:'walk',duration:from===destination?0:legacyDuration,meters:0,bicycleAfter:null,carAfter:null,
  fuelMicrolitres:0,fuelCostMicrocents:0,reason:'legacy'};
 const origin=from===null?currentWalkingPosition(state):nodePosition(from);
 check(actorMayUsePosition(state,origin),'SCALE_SITE_FORBIDDEN');
 const walk=planTravel(origin,destination,'walk');
 const result=(route,reason)=>{
  const fuel=route.mode==='car'?carFuelRequired(route.meters):0;
  return {destination,mode:route.mode,duration:route.duration,meters:route.meters,
   bicycleAfter:route.mode==='bike'?nodePosition(destination):bicycle?{...bicycle}:null,
   carAfter:route.mode==='car'?{...consumeCarFuel(car,route.meters),position:nodePosition(destination)}:car?{...car,position:{...car.position}}:null,
   fuelMicrolitres:fuel,fuelCostMicrocents:fuel*carRules.priceCentsPerLitre,reason};
 };
 if(walk.duration===0)return result(walk,'already_at_destination');
 const preference=transportPreference(state);
 if(preference==='walk')return result(walk,'walking_preference');
 let alternative=walk,reason=bicycle?'bicycle_elsewhere':'no_bicycle';
 if(samePosition(origin,bicycle)){
  const bike=planTravel(origin,destination,'bike');
  const saving=walk.duration-bike.duration;
  reason='short_walk';
  if(bike.duration<=maxMinutes&&walk.duration>maxMinutes){alternative=bike;reason='deadline';}
  else if(origin.edge!==undefined){alternative=bike;reason='recover_from_road';}
  else if(saving>=minimumBikeSavingMinutes){alternative=bike;reason='faster_available_bicycle';}
 }
 // No remote use or unsupported parking. The remaining tank must cover
 // both the proposed drive and a subsequent direct drive to the station.
 if(car&&samePosition(origin,car.position)&&carParkingAllowed(destination)){
  validateCarFuel(car);
  let drive=null;
  try{drive=planTravel(origin,destination,'car');}
  catch(e){if(!['CAR_ACCESS','CAR_PARKING','NO_ROUTE'].includes(e.code))throw e;}
  if(drive){
   const fuel=carFuelRequired(drive.meters);
   const reserve=carFuelRequired(planTravel(nodePosition(destination),carRules.fuelStation,'car').meters);
   const saving=alternative.duration-drive.duration;
   if(fuel+reserve<=car.fuelMicrolitres){
    if(carDeadline&&saving>0&&drive.duration<=maxMinutes&&alternative.duration>maxMinutes)return result(drive,'car_deadline');
    if(carDeadline&&saving>0&&urgent&&alternative.duration>maxMinutes)return result(drive,'car_reduce_lateness');
    if(origin.edge!==undefined&&preference==='prefer_car'&&drive.duration<=alternative.duration)return result(drive,'car_recover_from_road');
    // Optional car trips must justify their equivalent fuel cost. Explicit
    // preference permits short trips, but never a slower trip than cycling.
    const affordableTime=saving>0&&fuel*carRules.priceCentsPerLitre<=saving*automaticCarRules.maxFuelCentsPerMinuteSaved*microlitresPerLitre;
    if(affordableTime&&preference==='prefer_car'&&walk.duration-drive.duration>=automaticCarRules.preferredSavingVsWalk)
     return result(drive,'preferred_car');
    if(affordableTime&&drive.meters>=automaticCarRules.minimumDistanceMeters&&saving>=automaticCarRules.minimumSavingMinutes)
     return result(drive,'car_long_trip');
   }
  }
 }
 return result(alternative,reason);
}

// Apply the same timed service to real and projected trips. Disabled
// automatic transit preserves the existing private-transport contract.
export function automaticTravelLeg(state,destination,options={}){
 const {from=state.place,departureMinute=state.timeline.minute,maxMinutes=Infinity,urgent=false,carDeadline=true,
  cashCents=state.moneyCents,asOfMinute=state.timeline.minute,busPolicy=state.mobility?.busPolicy}=options;
 const base=privateTravelLeg(state,destination,options);
 if(!busPolicy?.enabled||!state.mobility)return base;
 check(validMinute(departureMinute)&&validMinute(asOfMinute)&&departureMinute>=asOfMinute,'INVALID_TRANSPORT_WINDOW');
 const projected=leg=>{
  const arrival=departureMinute+leg.duration;
  // Horizon overflow is handled by the engine before the actual activity.
  if(arrival>MAX_MINUTE)return leg;
  const fare=leg.mode==='bus'?leg.fareCents:'0';
  const policy=leg.mode==='bus'?recordAutomaticFare(state,fare,leg.boardMinute,busPolicy):{...busPolicy};
  return {...leg,transitAfter:{cashCents:(BigInt(projectedCash(cashCents,asOfMinute,arrival))-BigInt(fare)).toString(),
   asOfMinute:arrival,busPolicy:policy}};
 };
 if(transportPreference(state)==='walk'||!base.duration)return projected(base);
 const origin=from===null?currentWalkingPosition(state):nodePosition(from);
 let route;
 try{route=planBusTravel(origin,destination,departureMinute);}
 catch(e){if(!['BUS_NO_CONNECTION','BUS_NO_SERVICE','CLOCK_OVERFLOW'].includes(e.code))throw e;return projected(base);}
 if(!automaticFareAllowed(state,route,{cashCents,asOfMinute,busPolicy}))return projected(base);
 const saving=base.duration-route.duration;
 // The fare is a real additional expense. Keep the chosen private mode
 // unless the timetable makes public transport genuinely worthwhile.
 const deadline=carDeadline&&saving>0&&route.duration<=maxMinutes&&base.duration>maxMinutes;
 const late=carDeadline&&urgent&&saving>0&&base.duration>maxMinutes;
 const worthwhile=saving>=busPolicyRules.minimumSavingMinutes&&BigInt(route.fareCents)<=BigInt(saving*busPolicyRules.maxCentsPerMinuteSaved);
 if(!deadline&&!late&&!worthwhile)return projected(base);
 // A voluntary journey should not cause extra lateness when the private
 // alternative would arrive sooner. The two deadline cases are explicit.
 return projected({...base,mode:'bus',duration:route.duration,meters:route.meters,
  bicycleAfter:options.bicycle===undefined?currentBicyclePosition(state):options.bicycle,
  carAfter:options.car===undefined?transportResources(state).car:options.car,
  fuelMicrolitres:0,fuelCostMicrocents:0,fareCents:route.fareCents,
  boardMinute:route.boardMinute,arrivalMinute:route.arrivalMinute,
  accessMinutes:route.legs[0]?.kind==='walk'?route.legs[0].minutes:0,
  reason:deadline?'bus_deadline':late?'bus_reduce_lateness':'bus_time_value'});
}
