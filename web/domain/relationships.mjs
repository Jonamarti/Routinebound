// #39 B: sparse directional bonds, projected lazily at the canonical minute.
// Scores use basis points (0..10000); only actual contact writes anchors.
import {validMinute,MINUTES_PER_DAY} from './clock.mjs';
export const relationshipScale=10000;
export const relationshipRules=Object.freeze({
 family:Object.freeze({floor:5000,halfLifeDays:90}),
 friend:Object.freeze({floor:1500,halfLifeDays:42}),
 acquaintance:Object.freeze({floor:500,halfLifeDays:14})
});
const responses=Object.freeze({
 reserved:Object.freeze({closenessPerUnit:3,trustPerUnit:1}),
 steady:Object.freeze({closenessPerUnit:4,trustPerUnit:2}),
 warm:Object.freeze({closenessPerUnit:5,trustPerUnit:2})
});
export const dailyContactCap=30;
const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
const idValid=id=>typeof id==='string'&&id.length>0&&id.length<=128;
const score=n=>Number.isSafeInteger(n)&&n>=0&&n<=relationshipScale;
const day=minute=>Math.floor(minute/MINUTES_PER_DAY);
export function relationshipKey(from,to){
 check(idValid(from)&&idValid(to)&&from!==to,'INVALID_RELATIONSHIP_ID');
 return JSON.stringify([from,to]);
}
function profile(kind,response){
 check(Object.hasOwn(relationshipRules,kind)&&Object.hasOwn(responses,response),'INVALID_RELATIONSHIP_PROFILE');
 return relationshipRules[kind];
}
export function createRelationshipStore(minute,definitions){
 check(validMinute(minute)&&Array.isArray(definitions),'INVALID_RELATIONSHIP_STORE');
 const edges={};
 for(const {from,to,kind,response,closeness,trust} of definitions){
  const key=relationshipKey(from,to);
  check(!Object.hasOwn(edges,key),'DUPLICATE_RELATIONSHIP');
  const rule=profile(kind,response);
  check(score(closeness)&&closeness>=rule.floor&&score(trust),'INVALID_RELATIONSHIP_SCORE');
  edges[key]={from,to,kind,response,closeness,trust,anchorMinute:minute,contactDay:null,creditedMinutes:0};
 }
 return {version:1,startedAt:minute,edges};
}
export function validateRelationshipStore(store,minute,allowedIds=null){
 check(validMinute(minute)&&store&&store.version===1&&Object.keys(store).length===3&&
  validMinute(store.startedAt)&&store.startedAt<=minute&&store.edges&&typeof store.edges==='object'&&
  !Array.isArray(store.edges),'INVALID_RELATIONSHIP_STORE');
 for(const [key,e] of Object.entries(store.edges)){
  check(e&&Object.keys(e).length===9&&relationshipKey(e.from,e.to)===key&&
   (!allowedIds||(allowedIds.has(e.from)&&allowedIds.has(e.to))),'INVALID_RELATIONSHIP_EDGE');
  const rule=profile(e.kind,e.response);
  check(score(e.closeness)&&e.closeness>=rule.floor&&score(e.trust)&&validMinute(e.anchorMinute)&&
   store.startedAt<=e.anchorMinute&&e.anchorMinute<=minute,'INVALID_RELATIONSHIP_SCORE');
  check(Number.isSafeInteger(e.creditedMinutes)&&e.creditedMinutes>=0&&e.creditedMinutes<=dailyContactCap&&
   (e.contactDay===null?e.creditedMinutes===0&&e.anchorMinute===store.startedAt:
    Number.isSafeInteger(e.contactDay)&&e.contactDay>=day(store.startedAt)&&e.contactDay===day(e.anchorMinute-1)&&
    e.creditedMinutes>0&&e.creditedMinutes<=e.anchorMinute-store.startedAt),'INVALID_RELATIONSHIP_CONTACT');
 }
 return true;
}
export function projectRelationship(edge,minute){
 check(edge&&validMinute(minute)&&minute>=edge.anchorMinute,'INVALID_RELATIONSHIP_TIME');
 const rule=profile(edge.kind,edge.response);
 // The residual is never identity loss. No trust penalty for absence alone.
 // Round only the projection, never repeatedly materialize decayed snapshots.
 const elapsedDays=(minute-edge.anchorMinute)/MINUTES_PER_DAY;
 const closeness=Math.round(rule.floor+(edge.closeness-rule.floor)*Math.pow(2,-elapsedDays/rule.halfLifeDays));
 return {closeness,trust:edge.trust};
}
const units=n=>4*Math.min(n,10)+2*Math.min(Math.max(0,n-10),10)+Math.min(Math.max(0,n-20),10);
function updateEdge(edge,start,end){
 check(start>=edge.anchorMinute,'RELATIONSHIP_OVERLAP');
 let next={...edge};
 // Sessions can end exactly at midnight; minutes belong to the day on
 // which they were spent, not the day on which the transaction closes.
 for(let t=start;t<end;){
  const d=day(t),stop=Math.min(end,(d+1)*MINUTES_PER_DAY);
  const old=next.contactDay===d?next.creditedMinutes:0;
  const credited=Math.min(dailyContactCap,old+stop-t);
  const weight=units(credited)-units(old);
  // No gain after exhausting the allowance. Don't refresh the decay
  // anchor just by splitting/repeating uncredited sessions.
  if(weight>0){
   const creditEnd=t+credited-old;
   const value=projectRelationship(next,creditEnd),r=responses[next.response];
   next={...next,closeness:Math.min(relationshipScale,value.closeness+weight*r.closenessPerUnit),
    trust:Math.min(relationshipScale,value.trust+weight*r.trustPerUnit),
    anchorMinute:creditEnd,contactDay:d,creditedMinutes:credited};
  }
  t=stop;
 }
 return next;
}
export function recordRelationshipContact(store,from,to,start,end){
 check(validMinute(start)&&validMinute(end)&&store.startedAt<=start&&start<=end&&end-start<=MINUTES_PER_DAY,
  'INVALID_RELATIONSHIP_TIME');
 const a=relationshipKey(from,to),b=relationshipKey(to,from);
 check(Object.hasOwn(store.edges,a)&&Object.hasOwn(store.edges,b),'UNKNOWN_RELATIONSHIP');
 if(start===end)return store;
 const edges={...store.edges,[a]:updateEdge(store.edges[a],start,end),[b]:updateEdge(store.edges[b],start,end)};
 return {...store,edges};
}
export function relationshipView(store,from,to,minute){
 if(!store)return null;
 const edge=store.edges[relationshipKey(from,to)];
 if(!edge)return null;
 const value=projectRelationship(edge,minute);
 const closeness=Math.round(value.closeness/100),trust=Math.round(value.trust/100);
 const category=edge.kind==='family'?(closeness>=70?'Familia cercana':'Familia'):
  closeness>=75?'Amistad cercana':closeness>=40?'Amistad':'Contacto conocido';
 const trend=edge.closeness-value.closeness>=100?'Menor cercanía desde el último contacto':
  edge.contactDay!==null&&minute-edge.anchorMinute<=7*MINUTES_PER_DAY?'Contacto reciente':'Vínculo estable';
 return {closeness,trust,category,trend};
}
