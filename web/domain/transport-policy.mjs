// #33 D: deterministic automatic transport decisions. No inventory or clock
// mutation; future legs carry the predicted bicycle position explicitly.
import {currentWalkingPosition,currentBicyclePosition,nodePosition,samePosition,planTravel} from './walking.mjs';
export const transportPreferences=Object.freeze(['auto','walk']);
export const minimumBikeSavingMinutes=2;
export const transportPreference=s=>s.mobility?.preference??'auto';
export function validTransportPreference(value){return transportPreferences.includes(value);}
function check(ok,code){if(!ok)throw Object.assign(new Error(code),{code});}
export function automaticTravelLeg(state,destination,{
 from=state.place,bicycle=currentBicyclePosition(state),maxMinutes=Infinity,legacyDuration=30
}={}){
 check(maxMinutes===Infinity||(Number.isSafeInteger(maxMinutes)&&maxMinutes>=0),'INVALID_TRAVEL_WINDOW');
 if(!state.mobility)return {destination,mode:'walk',duration:from===destination?0:legacyDuration,meters:0,bicycleAfter:null,reason:'legacy'};
 const origin=from===null?currentWalkingPosition(state):nodePosition(from);
 const walk=planTravel(origin,destination,'walk');
 const result=(route,reason)=>({destination,mode:route.mode,duration:route.duration,meters:route.meters,
  bicycleAfter:route.mode==='bike'?nodePosition(destination):bicycle?{...bicycle}:null,reason});
 if(walk.duration===0)return result(walk,'already_at_destination');
 if(transportPreference(state)==='walk')return result(walk,'walking_preference');
 if(!samePosition(origin,bicycle))return result(walk,bicycle?'bicycle_elsewhere':'no_bicycle');
 const bike=planTravel(origin,destination,'bike');
 const saving=walk.duration-bike.duration;
 // Prioritise a tight scheduled arrival; also avoid leaving a co-located
 // bike on the road just because the last short leg takes the same minute.
 if(bike.duration<=maxMinutes&&walk.duration>maxMinutes)return result(bike,'deadline');
 if(origin.edge!==undefined)return result(bike,'recover_from_road');
 if(saving>=minimumBikeSavingMinutes)return result(bike,'faster_available_bicycle');
 return result(walk,'short_walk');
}
