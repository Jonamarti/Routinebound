// #33 H: deterministic daily service, independent of the map and the wallet.
// Stop identifiers coincide with existing public entrances; no second clock.
import {validMinute,MINUTES_PER_DAY,MAX_MINUTE} from './clock.mjs';
export const busRules=Object.freeze({
 line:'L1',stops:Object.freeze(['home','work','school','gym']),
 segmentMeters:Object.freeze([960,640,640]),speedMetersPerMinute:320,
 dwellMinutes:1,headwayMinutes:20,firstForward:360,lastForward:1360,
 firstReverse:370,lastReverse:1370,maxWaitMinutes:30,fareCents:'150'
});
const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
export function busDirection(reverse=false){
 const stops=reverse?[...busRules.stops].reverse():[...busRules.stops];
 const metres=reverse?[...busRules.segmentMeters].reverse():[...busRules.segmentMeters];
 let arrival=0;
 return stops.map((node,i)=>{
  if(i)arrival+=metres[i-1]/busRules.speedMetersPerMinute+(i===1?0:busRules.dwellMinutes);
  return {node,arrival,departure:i===stops.length-1?null:arrival+(i===0?0:busRules.dwellMinutes)};
 });
}
export function nextBusService(boardStop,alightStop,readyMinute){
 check(validMinute(readyMinute),'INVALID_MINUTE');
 const a=busRules.stops.indexOf(boardStop),b=busRules.stops.indexOf(alightStop);
 check(a>=0&&b>=0&&a!==b,'BUS_NO_CONNECTION');
 const reverse=b<a,stops=busDirection(reverse);
 const from=stops.findIndex(s=>s.node===boardStop),to=stops.findIndex(s=>s.node===alightStop);
 const board=stops[from],alight=stops[to];
 const first=reverse?busRules.firstReverse:busRules.firstForward,last=reverse?busRules.lastReverse:busRules.lastForward;
 const day=Math.floor(readyMinute/MINUTES_PER_DAY)*MINUTES_PER_DAY;
 // Maximum wait is intentionally bounded; after last service do not
 // silently wait until the next morning. A trip never crosses midnight.
 const base=day+first+Math.max(0,Math.ceil((readyMinute-(day+first+board.departure))/busRules.headwayMinutes))*busRules.headwayMinutes;
 const boardMinute=base+board.departure,alightMinute=base+alight.arrival;
 check(base<=day+last&&boardMinute-readyMinute<=busRules.maxWaitMinutes&&alightMinute<=MAX_MINUTE,'BUS_NO_SERVICE');
 const hops=[];
 for(let i=from;i<to;i++){
  const origin=stops[i],destination=stops[i+1];
  hops.push({from:origin.node,to:destination.node,depart:base+origin.departure,arrive:base+destination.arrival});
 }
 return {line:busRules.line,direction:reverse?'reverse':'forward',terminalDeparture:base,boardStop,alightStop,
  boardMinute,alightMinute,waitMinutes:boardMinute-readyMinute,hops,fareCents:busRules.fareCents};
}
