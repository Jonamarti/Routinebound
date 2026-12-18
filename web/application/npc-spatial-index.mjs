// #38 H4a: route-aware location index, isolated from production state.
// Stationary locations use public place/private residence buckets.
// Travelers are indexed by their route envelope; exact positions are
// projected only for relevant query candidates. An explicit committed
// change feed is mandatory for cancellations, departures and arrivals.
import {validMinute} from '../domain/clock.mjs';
import {districtPlace,isResidentialPlace,residenceForUnit} from '../domain/district.mjs';
import {simulationWalkingGraph,validateWalkingPosition,validateWalkingRoute,walkingProgress,samePosition,currentWalkingPosition} from '../domain/walking.mjs';
import {npcIdentity,perceivedNpcName} from '../domain/npc-identities.mjs';
import {activePopulationIds,npcActor} from './minute-population.mjs';
import {npcPerceptionMeters,pedestrian,streetDistance} from './npc-perception.mjs';
import {EventQueue} from './event-queue.mjs';

const check=(ok,code)=>{if(!ok)throw new RangeError(code);};
const edges=new Map(simulationWalkingGraph.edges.map(e=>[e.id,e])),incident=new Map();
for(const e of edges.values())for(const node of [e.a,e.b]){
 const list=incident.get(node)??[];list.push(e.id);incident.set(node,list);
}
const edgeKey=id=>'edge:'+id,nodeKey=id=>'node:'+id;
function placeKey(place,home){
 if(!districtPlace(place))return null;
 if(!isResidentialPlace(place))return 'public:'+place;
 return residenceForUnit(home)?.place===place?'private:'+home:null;
}
function location(a){return a.place===null?null:placeKey(a.place,a.home);}
function positionKeys(p){return [p.node!==undefined?nodeKey(p.node):edgeKey(p.edge)];}
function keysFor(a){
 if(a.place!==null){const k=location(a);return k?[k]:[];}
 if(!a.travel)return positionKeys(a.position);
 if(a.travel.route.mode!=='walk')return [];
 const keys=new Set(positionKeys(a.position));
 for(const leg of a.travel.route.segments){
  const e=edges.get(leg.edge);
  keys.add(edgeKey(e.id));keys.add(nodeKey(e.a));keys.add(nodeKey(e.b));
 }
 return [...keys];
}
function queryKeys(origin){
 if(origin.node!==undefined)return [nodeKey(origin.node),...(incident.get(origin.node)??[]).map(edgeKey)];
 const e=edges.get(origin.edge);
 return [edgeKey(origin.edge),nodeKey(e.a),nodeKey(e.b)];
}
function currentPosition(a,minute){
 return a.travel?walkingProgress(a.travel.route,minute-a.travel.start).position:{...a.position};
}
// Derive only geometry, identity and stable order; no skill or private
// agenda fields. Actor may be a compact registry's spatialActor view.
export function npcSpatialAnchor(id,actor,order){
 const n=npcIdentity(id);check(n&&id!=='p'&&actor?.mobility,'INVALID_SPATIAL_ACTOR');
 const a=actor.timeline.activity;
 return {id,order,home:n.home,minute:actor.timeline.minute,place:actor.place,
  position:structuredClone(actor.mobility.position),
  travel:a?.id==='travel'?{start:a.start,end:a.end,route:structuredClone(a.route)}:null};
}
function prepare(a,minute){
 check(a&&typeof a.id==='string'&&a.id.length>0&&Number.isSafeInteger(a.order)&&a.order>=0&&
  a.minute===minute&&(a.place===null||districtPlace(a.place)),'INVALID_SPATIAL_ANCHOR');
 const copy=structuredClone(a);
 validateWalkingPosition(copy.position);
 if(copy.travel!==null){
  const t=copy.travel;validateWalkingRoute(t.route);
  check(copy.place===null&&validMinute(t.start)&&validMinute(t.end)&&t.start<=minute&&minute<t.end&&
   t.end-t.start===t.route.duration&&samePosition(copy.position,t.route.origin),'INVALID_SPATIAL_ROUTE');
 }else check(copy.place===(copy.position.node??null),'INVALID_SPATIAL_POSITION');
 return {anchor:copy,keys:keysFor(copy)};
}
export function createNpcSpatialIndex(minute,anchors){
 return buildNpcSpatialIndex(minute,anchors);
}
// Only a private fork can seed diagnostic counters. Rebuild derived route
// expiry from detached anchors, retaining the same absolute clock.
function buildNpcSpatialIndex(minute,anchors,initialMetrics=null){
 check(validMinute(minute)&&Array.isArray(anchors),'INVALID_SPATIAL_MINUTE');
 const entries=new Map(),buckets=new Map(),expiry=new EventQueue(),orders=new Set();
 let now=minute,transacting=false;
 const metrics={inserted:0,replaced:0,queries:0,candidateChecks:0,routeProjections:0};
 function add(e){
  const a=e.anchor;entries.set(a.id,e);
  for(const key of e.keys){let bucket=buckets.get(key);if(!bucket){bucket=new Set();buckets.set(key,bucket);}bucket.add(a.id);}
  if(a.travel)expiry.set(a.id,a.travel.end);
 }
 function remove(e){
  const id=e.anchor.id;expiry.cancel(id);
  for(const key of e.keys){const bucket=buckets.get(key);bucket.delete(id);if(!bucket.size)buckets.delete(key);}
 }
 function ordered(ids){return [...ids].sort((a,b)=>entries.get(a).anchor.order-entries.get(b).anchor.order);}
 for(const a of anchors){
  const e=prepare(a,minute);
  check(!entries.has(a.id)&&!orders.has(a.order),'DUPLICATE_SPATIAL_ID');
  orders.add(a.order);add(e);metrics.inserted++;
 }
 if(initialMetrics)Object.assign(metrics,initialMetrics);
 return Object.freeze({
  fork(){
   check(!transacting,'INVALID_SPATIAL_TRANSACTION');
   return buildNpcSpatialIndex(now,[...entries.values()].map(({anchor})=>({...anchor,minute:now})),metrics);
  },
  get minute(){return now;},get size(){return entries.size;},get nextArrival(){return expiry.peek()?.minute??null;},
  metrics(){return {...metrics,buckets:buckets.size,activeRoutes:([...buckets.keys()].filter(k=>k.startsWith('edge:'))).length};},
  // No scan for omitted stationary or continuing route anchors. All
  // location/route changes must be delivered by the canonical transaction.
  // Expired routes require a fresh anchor even if the actor is not queried.
  // Validate every replacement first, restore heap if a required arrival
  // was omitted, then publish the whole change batch.
  reconcile(at,changed=[],inspect=null){
   check(!transacting&&validMinute(at)&&at>=now&&Array.isArray(changed)&&
    (inspect===null||typeof inspect==='function'),'INVALID_SPATIAL_MINUTE');
   const updates=new Map();
   for(const a of changed){
    const old=entries.get(a.id);
    check(old&&!updates.has(a.id)&&a.order===old.anchor.order&&a.home===old.anchor.home,'INVALID_SPATIAL_REPLACEMENT');
    updates.set(a.id,prepare(a,at));
   }
   const due=[];
   while(expiry.peek()?.minute<=at)due.push(expiry.pop());
   if(due.some(e=>!updates.has(e.key))){
    for(const e of due)expiry.set(e.key,e.minute,e.phase);
    throw new RangeError('SPATIAL_ARRIVAL_RECONCILIATION_REQUIRED');
   }
   const previousMinute=now,previousMetrics={...metrics},previous=new Map();
   for(const [id,e] of updates){previous.set(id,entries.get(id));remove(entries.get(id));add(e);metrics.replaced++;}
   now=at;transacting=true;
   try{return inspect===null?undefined:inspect();}
   catch(error){
    for(const [id,e] of previous){remove(entries.get(id));add(e);}
    now=previousMinute;Object.assign(metrics,previousMetrics);throw error;
   }finally{transacting=false;}
  },
  // Group only stationary residents in locations where conversation is
  // allowed. Stable original roster order within groups and across groups.
  meetingGroups(){
   const result=[];
   for(const [key,ids] of buckets){
    if(!(key.startsWith('public:')||key.startsWith('private:'))||ids.size<2)continue;
    const members=ordered(ids),a=entries.get(members[0]).anchor;
    result.push({location:key.startsWith('private:')?'home:'+a.home:a.place,place:a.place,ids:members});
   }
   return result.sort((a,b)=>entries.get(a.ids[0]).anchor.order-entries.get(b.ids[0]).anchor.order);
  },
  // A read-only stationary candidate set for internal consent decisions.
  // Never exposes the occupants of a different apartment, moving actors
  // or other position data. Keep ordinary perception/query counters intact.
  stationaryIds(observer,home){
   check(observer?.timeline.minute===now&&observer.mobility,'STALE_SPATIAL_OBSERVATION');
   if(observer.place===null)return [];
   const key=placeKey(observer.place,home);
   if(key===null)return [];
   return ordered(buckets.get(key)??[]).filter(id=>{
    const a=entries.get(id).anchor;
    return a.place===observer.place&&location(a)===key;
   });
  },
  query(observer,home,{track=true}={}){
   check(observer?.timeline.minute===now&&observer.mobility,'STALE_SPATIAL_OBSERVATION');
   check(typeof track==='boolean','INVALID_SPATIAL_QUERY_MODE');
   if(track)metrics.queries++;
   let keys,origin=null;
   if(observer.place!==null){const k=placeKey(observer.place,home);keys=k?[k]:[];}
   else if(!pedestrian(observer))return [];
   else{origin=currentWalkingPosition(observer);keys=queryKeys(origin);}
   const candidates=new Set();
   for(const key of keys)for(const id of buckets.get(key)??[])candidates.add(id);
   const contacts=[];
   for(const id of ordered(candidates)){
    const a=entries.get(id).anchor;if(track)metrics.candidateChecks++;
    if(origin===null){
     if(a.place===observer.place&&location(a)===keys[0])contacts.push({id,position:{...a.position},context:'place'});
     continue;
    }
    if(a.place!==null||a.travel&&a.travel.route.mode!=='walk')continue;
    if(track&&a.travel)metrics.routeProjections++;
    const position=currentPosition(a,now);
    if(streetDistance(origin,position)<=npcPerceptionMeters)contacts.push({id,position,context:'street'});
   }
   return contacts;
  }
 });
}
export function createWorldSpatialIndex(state){
 const ids=activePopulationIds(state.population);
 return createNpcSpatialIndex(state.timeline.minute,ids.map((id,order)=>npcSpatialAnchor(id,npcActor(state,id),order)));
}
export function indexedLocalNpcContacts(state,index){
 if(!state.population||!state.mobility)return [];
 check(index.minute===state.timeline.minute,'STALE_SPATIAL_OBSERVATION');
 return index.query(state,npcIdentity('p').home).map(({id,position,context})=>({id,name:perceivedNpcName(state,id),position,context}));
}
