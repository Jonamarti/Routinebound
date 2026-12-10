// #33 D/F: deterministic transport choices and read-only resource forecasts.
// Fuel is already paid for: the equivalent cost informs the decision but
// never creates another debit. Only the engine commits travelled metres.
import {currentWalkingPosition,currentBicyclePosition,currentCarPosition,nodePosition,samePosition,planTravel,carParkingAllowed} from './walking.mjs';
import {carRules,carFuelRequired,consumeCarFuel,microlitresPerLitre,validateCarFuel} from './car.mjs';
export const transportPreferences=Object.freeze(['auto','walk','prefer_car']);
export const minimumBikeSavingMinutes=2;
export const automaticCarRules=Object.freeze({minimumDistanceMeters:2000,minimumSavingMinutes:5,
 preferredSavingVsWalk:2,maxFuelCentsPerMinuteSaved:20});
export const transportPreference=s=>s.mobility?.preference??'auto';
export function validTransportPreference(value){return transportPreferences.includes(value);}
function check(ok,code){if(!ok)throw Object.assign(new Error(code),{code});}
export function transportResources(state){
 const car=state.mobility?.car;
 return {bicycle:currentBicyclePosition(state),car:car?{...car,position:currentCarPosition(state)}:null};
}
export function resourcesAfterLeg(leg){return {bicycle:leg.bicycleAfter,car:leg.carAfter};}
export function automaticTravelLeg(state,destination,{
 from=state.place,bicycle=currentBicyclePosition(state),car=transportResources(state).car,
 maxMinutes=Infinity,legacyDuration=30,urgent=false,carDeadline=true
}={}){
 check(maxMinutes===Infinity||(Number.isSafeInteger(maxMinutes)&&maxMinutes>=0),'INVALID_TRAVEL_WINDOW');
 check(typeof urgent==='boolean'&&typeof carDeadline==='boolean','INVALID_TRAVEL_WINDOW');
 if(!state.mobility)return {destination,mode:'walk',duration:from===destination?0:legacyDuration,meters:0,bicycleAfter:null,carAfter:null,
  fuelMicrolitres:0,fuelCostMicrocents:0,reason:'legacy'};
 const origin=from===null?currentWalkingPosition(state):nodePosition(from);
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
