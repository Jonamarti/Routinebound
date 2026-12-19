// #124 F6 laboratory only. Record accepted employment events, never infer them
// from scheduled shifts, wages, or a gap in work. This module has no live writer.
import {validMinute} from './clock.mjs';

const validId=x=>typeof x==='string'&&/^[A-Za-z0-9._-]{1,96}$/.test(x);
const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
const keys=['actorId','eventId','kind','minute','relationshipId','nextRelationshipId'];

function canonicalEvent(event, actorId) {
 check(event&&event.actorId===actorId&&validId(event.eventId)&&validMinute(event.minute)&&
  validId(event.relationshipId)&&['hire','separate','transfer'].includes(event.kind),'INVALID_EMPLOYMENT_EVENT');
 const next=event.nextRelationshipId??null;
 check(event.kind==='transfer'?validId(next)&&next!==event.relationshipId:next===null,'INVALID_EMPLOYMENT_EVENT');
 return {actorId,eventId:event.eventId,kind:event.kind,minute:event.minute,
  relationshipId:event.relationshipId,nextRelationshipId:next};
}
function transition(current,event) {
 const {kind,relationshipId,nextRelationshipId,minute}=event;
 if(kind==='hire'){
  check(current.status!=='employed','EMPLOYMENT_ALREADY_ACTIVE');
  return {status:'employed',sinceMinute:minute,relationshipId};
 }
 check(current.status==='employed'&&current.relationshipId===relationshipId,'EMPLOYMENT_RELATIONSHIP_MISMATCH');
 if(kind==='transfer')return {status:'employed',sinceMinute:minute,relationshipId:nextRelationshipId};
 return {status:'unemployed',sinceMinute:minute,relationshipId:null};
}
const unknown=()=>({status:'unknown',sinceMinute:null,relationshipId:null});
const same=(a,b)=>keys.every(k=>a[k]===b[k]);

export function createEmploymentHistory(actorId){
 check(validId(actorId),'INVALID_EMPLOYMENT_ACTOR');
 return {version:1,actorId,events:[]};
}

function replay(history,asOfMinute){
 check(history?.version===1&&validId(history.actorId)&&Array.isArray(history.events),'INVALID_EMPLOYMENT_HISTORY');
 const ids=new Set();
 let last=-1, state=unknown(), at=unknown();
 for(const input of history.events){
  const event=canonicalEvent(input,history.actorId);
  check(same(event,input)&&!ids.has(event.eventId),'INVALID_EMPLOYMENT_HISTORY');
  check(event.minute>last,'EMPLOYMENT_EVENTS_OUT_OF_ORDER');
  last=event.minute;ids.add(event.eventId);
  state=transition(state,event);
  if(last<=asOfMinute)at=state;
 }
 return {at,state,last};
}

export function employmentAt(history,minute){
 check(validMinute(minute),'INVALID_EMPLOYMENT_MINUTE');
 return replay(history,minute).at;
}

export function recordEmploymentEvent(history,input){
 const {state,last}=replay(history,-1);
 const event=canonicalEvent(input,history.actorId);
 const previous=history.events.find(e=>e.eventId===event.eventId);
 if(previous){
  check(same(previous,event),'EMPLOYMENT_EVENT_ID_CONFLICT');
  return {status:'already_recorded',history};
 }
 check(event.minute>last,'EMPLOYMENT_EVENTS_OUT_OF_ORDER');
 transition(state,event);
 return {status:'recorded',history:{...history,events:[...history.events,event]}};
}
