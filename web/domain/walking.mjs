// #33 A: explicit pedestrian graph for the fictitious district. Metres are
// provisional world-scale values, not distances inferred from screen pixels.
import {districtPlaces,districtWalkingEdges,simulationPlaces,simulationWalkingEdges,actorMayUsePlace,scaleSectorOfPlace} from './district.mjs';
import {carRules,carFuelRequired,validateCarFuel} from './car.mjs';
import {busRules,nextBusService} from './bus-service.mjs';
import {validMinute,addMinutes,MINUTES_PER_DAY} from './clock.mjs';
import {canAfford,economyRules} from './economy.mjs';
export const walkingMetersPerMinute=80;
export const bicycleMetersPerMinute=240;
export const travelSpeeds=Object.freeze({walk:walkingMetersPerMinute,bike:bicycleMetersPerMinute,car:carRules.metersPerMinute});
export const bicycleRules=Object.freeze({costCents:'12000',purchaseMinutes:10,shop:'work'});
const nodes=Object.freeze(Object.fromEntries(simulationPlaces.map(p=>[p.id,Object.freeze({x:p.x,y:p.y})])));
const edges=Object.freeze([
 ['home','work',960],['home','park',880],['work','gym',880],['park','gym',960],
 ['home','school',640],['work','school',640],['park','school',640],['gym','school',640],
 ...simulationWalkingEdges
].map(([a,b,meters])=>Object.freeze({id:a+':'+b,a,b,meters})));
const legacyNodes=Object.freeze(Object.fromEntries(districtPlaces.map(p=>[p.id,nodes[p.id]])));
const legacyEdges=Object.freeze(edges.slice(0,8+districtWalkingEdges.length));
export const walkingGraph=Object.freeze({nodes:legacyNodes,edges:legacyEdges});
export const simulationWalkingGraph=Object.freeze({nodes,edges});
const byId=new Map(edges.map(e=>[e.id,e])),incident=new Map();
for(const e of edges)for(const n of [e.a,e.b]){const a=incident.get(n)??[];a.push(e);incident.set(n,a);}
const edgeById=id=>byId.get(id);
const isNode=id=>typeof id==='string'&&Object.hasOwn(nodes,id);
const mayUseEdge=(actor,id)=>{const e=edgeById(id);return !e||actorMayUsePlace(actor,e.a)&&actorMayUsePlace(actor,e.b);};
export const actorMayUsePosition=(actor,p)=>!p||(p.node!==undefined?actorMayUsePlace(actor,p.node):mayUseEdge(actor,p.edge));
// Called at actor ingress and before publication, including saved in-flight
// journeys and parked vehicles. The raw graph utilities are geometry only.
export function validateActorScaleAccess(actor){
 const a=actor.timeline.activity,m=actor.mobility;
 for(const id of [actor.place,actor.workplace,actor.studyPlace,actor.socialPlace,actor.trainingPlace,a?.destination])
  check(actorMayUsePlace(actor,id),'SCALE_SITE_FORBIDDEN');
 for(const p of [m?.position,m?.bicycle?.position,m?.car?.position,a?.route?.origin])
  check(actorMayUsePosition(actor,p),'SCALE_SITE_FORBIDDEN');
 if(a?.route)check(a.route.segments.every(s=>mayUseEdge(actor,s.edge)),'SCALE_SITE_FORBIDDEN');
 return true;
}
const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
export function nodePosition(node){check(isNode(node),'NO_ROUTE');return {node};}
export function validateWalkingPosition(p){
 check(p&&typeof p==='object','INVALID_WALK_POSITION');
 if(Object.hasOwn(p,'node'))check(Object.keys(p).length===1&&isNode(p.node),'INVALID_WALK_POSITION');
 else{
  const edge=edgeById(p.edge);
  check(Object.keys(p).length===2&&edge&&Number.isSafeInteger(p.offset)&&p.offset>0&&p.offset<edge.meters&&p.offset%walkingMetersPerMinute===0,'INVALID_WALK_POSITION');
 }
 return true;
}
function atEdge(e,offset){
 if(offset===0)return nodePosition(e.a);
 if(offset===e.meters)return nodePosition(e.b);
 return {edge:e.id,offset};
}
function segment(e,from,to){return {edge:e.id,from,to,meters:Math.abs(to-from)};}
export const carParkingAllowed=node=>carRules.parkingNodes.includes(node);
const carEdgeAllowed=e=>carParkingAllowed(e.a)&&carParkingAllowed(e.b);
function validateCarPosition(p){
 validateWalkingPosition(p);
 check(p.node!==undefined?carParkingAllowed(p.node):carEdgeAllowed(edgeById(p.edge)),'CAR_ACCESS');return true;
}
function shortest(from,to,mode){
 // Each sector has exactly one attachment to the legacy graph. No shortest
 // route between endpoints needs to enter an unrelated sector.
 const fromSector=scaleSectorOfPlace(from),toSector=scaleSectorOfPlace(to);
 const queue=[{node:from,meters:0,segments:[]}],seen=new Set();
 while(queue.length){
  queue.sort((a,b)=>a.meters-b.meters||(a.node<b.node?-1:a.node>b.node?1:0));
  const p=queue.shift();
  if(seen.has(p.node))continue;
  if(p.node===to)return p.segments;
  seen.add(p.node);
  for(const e of (incident.get(p.node)??[])){
   const sector=scaleSectorOfPlace(e.a)??scaleSectorOfPlace(e.b);
   if(sector!==null&&sector!==fromSector&&sector!==toSector)continue;
   if(mode==='car'&&!carEdgeAllowed(e))continue;
   if(e.a!==p.node&&e.b!==p.node)continue;
   const forward=e.a===p.node,node=forward?e.b:e.a;
   if(!seen.has(node))queue.push({node,meters:p.meters+e.meters,
    segments:[...p.segments,segment(e,forward?0:e.meters,forward?e.meters:0)]});
  }
 }
 throw Object.assign(new Error('NO_ROUTE'),{code:'NO_ROUTE'});
}
const distance=segments=>segments.reduce((n,s)=>n+s.meters,0);
export function planTravel(origin,destination,mode='walk'){
 validateWalkingPosition(origin);check(isNode(destination),'NO_ROUTE');
 check(typeof mode==='string'&&Object.hasOwn(travelSpeeds,mode),'INVALID_TRAVEL_MODE');
 if(mode==='car'){
  check(carParkingAllowed(destination),'CAR_PARKING');validateCarPosition(origin);
 }
 let segments;
 if(origin.node!==undefined)segments=shortest(origin.node,destination,mode);
 else{
  const e=edgeById(origin.edge);
  const a=[segment(e,origin.offset,0),...shortest(e.a,destination,mode)];
  const b=[segment(e,origin.offset,e.meters),...shortest(e.b,destination,mode)];
  segments=distance(a)<=distance(b)?a:b;
 }
 const meters=distance(segments);
 return {mode,origin:{...origin},destination,segments,meters,duration:Math.ceil(meters/travelSpeeds[mode])};
}
export const planWalking=(origin,destination)=>planTravel(origin,destination,'walk');
// A multimodal trip has at most one ride and real pedestrian connections.
// Bus stops use public entrances at four existing places; park connects
// to the nearest stop on foot. Roadside origins use the actual edge offset.
function nearestBusStop(origin){
 const routes=busRules.stops.map(stop=>planWalking(origin,stop));
 routes.sort((a,b)=>a.meters-b.meters||a.destination.localeCompare(b.destination,'en'));
 return routes[0];
}
function busSegment(from,to){
 const e=edges.find(e=>(e.a===from&&e.b===to)||(e.b===from&&e.a===to));
 check(e&&e.meters%busRules.speedMetersPerMinute===0,'BUS_GRAPH');
 return segment(e,e.a===from?0:e.meters,e.a===to?0:e.meters);
}
export function planBusTravel(origin,destination,startMinute){
 validateWalkingPosition(origin);check(isNode(destination),'NO_ROUTE');check(validMinute(startMinute),'INVALID_MINUTE');
 const access=nearestBusStop(origin),egressStop=nearestBusStop(nodePosition(destination)).destination;
 check(access.destination!==egressStop,'BUS_NO_CONNECTION');
 const egress=planWalking(nodePosition(egressStop),destination);
 const service=nextBusService(access.destination,egressStop,addMinutes(startMinute,access.duration));
 const legs=[];
 const add=(kind,minutes,segments=[])=>{if(minutes>0)legs.push({kind,minutes,segments,meters:distance(segments)});};
 add('walk',access.duration,access.segments);
 add('wait',service.waitMinutes);
 for(let i=0;i<service.hops.length;i++){
  const hop=service.hops[i];
  if(i)add('dwell',hop.depart-service.hops[i-1].arrive);
  const s=busSegment(hop.from,hop.to),minutes=hop.arrive-hop.depart;
  check(s.meters===minutes*busRules.speedMetersPerMinute,'BUS_GRAPH');
  add('ride',minutes,[s]);
 }
 add('walk',egress.duration,egress.segments);
 const segments=legs.flatMap(l=>l.segments);
 const arrivalMinute=addMinutes(service.alightMinute,egress.duration);
 return {mode:'bus',origin:{...origin},destination,segments,meters:distance(segments),
  duration:arrivalMinute-startMinute,startMinute,arrivalMinute,
  line:service.line,direction:service.direction,terminalDeparture:service.terminalDeparture,
  boardStop:service.boardStop,alightStop:service.alightStop,boardMinute:service.boardMinute,
  alightMinute:service.alightMinute,waitMinutes:service.waitMinutes,
  walkMinutes:access.duration+egress.duration,rideMinutes:service.alightMinute-service.boardMinute,
  fareCents:service.fareCents,legs};
}
function sameSegment(s,e){return !!s&&s.edge===e.edge&&s.from===e.from&&s.to===e.to&&s.meters===e.meters;}
function sameSegments(a,b){return Array.isArray(a)&&a.length===b.length&&a.every((s,i)=>sameSegment(s,b[i]));}
function validateBusRoute(route){
 const expected=planBusTravel(route.origin,route.destination,route.startMinute);
 for(const k of ['mode','destination','meters','duration','startMinute','arrivalMinute','line','direction','terminalDeparture',
  'boardStop','alightStop','boardMinute','alightMinute','waitMinutes','walkMinutes','rideMinutes','fareCents']){
  check(route[k]===expected[k],'INVALID_BUS_ROUTE');
 }
 check(sameSegments(route.segments,expected.segments)&&Array.isArray(route.legs)&&route.legs.length===expected.legs.length&&
  route.legs.every((l,i)=>{const e=expected.legs[i];return l&&l.kind===e.kind&&l.minutes===e.minutes&&l.meters===e.meters&&sameSegments(l.segments,e.segments);}),
  'INVALID_BUS_ROUTE');
 return true;
}
function busDistances(route,elapsed){
 let left=elapsed,walkedMeters=0,busMeters=0,phase='arrived';
 for(const leg of route.legs){
  const n=Math.min(left,leg.minutes);
  if(leg.kind==='walk')walkedMeters+=Math.min(leg.meters,n*walkingMetersPerMinute);
  if(leg.kind==='ride')busMeters+=Math.min(leg.meters,n*busRules.speedMetersPerMinute);
  left-=n;
  if(n<leg.minutes){phase=leg.kind;break;}
 }
 return {walkedMeters,busMeters,phase};
}
export function validateWalkingRoute(route){
 if(route?.mode==='bus')return validateBusRoute(route);
 check(route&&typeof route.mode==='string'&&Object.hasOwn(travelSpeeds,route.mode),'INVALID_WALK_ROUTE');
 const expected=planTravel(route.origin,route.destination,route.mode);
 check(route.meters===expected.meters&&route.duration===expected.duration&&route.duration>0&&
  Array.isArray(route.segments)&&route.segments.length===expected.segments.length&&route.segments.every((s,i)=>{
   const e=expected.segments[i];return s&&s.edge===e.edge&&s.from===e.from&&s.to===e.to&&s.meters===e.meters;
  }),'INVALID_WALK_ROUTE');return true;
}
export function walkingProgress(route,elapsed){
 validateWalkingRoute(route);
 check(Number.isSafeInteger(elapsed)&&elapsed>=0&&elapsed<=route.duration,'INVALID_WALK_PROGRESS');
 const bus=route.mode==='bus'?busDistances(route,elapsed):null;
 const travelled=bus?bus.walkedMeters+bus.busMeters:Math.min(route.meters,elapsed*travelSpeeds[route.mode]);
 let remaining=travelled,position=route.origin,segmentIndex=0;
 for(const s of route.segments){
  const e=edgeById(s.edge);
  if(remaining<s.meters){
   position=atEdge(e,s.from+Math.sign(s.to-s.from)*remaining);
   break;
  }
  remaining-=s.meters;position=atEdge(e,s.to);segmentIndex++;
 }
 return {position:{...position},travelledMeters:travelled,remainingMeters:route.meters-travelled,segmentIndex,...(bus??{})};
}
export function walkingCoordinates(p){
 validateWalkingPosition(p);
 if(p.node!==undefined)return {...nodes[p.node]};
 const e=edgeById(p.edge),a=nodes[e.a],b=nodes[e.b],f=p.offset/e.meters;
 return {x:a.x+(b.x-a.x)*f,y:a.y+(b.y-a.y)*f};
}
// Presentation geometry uses the exact same segments and elapsed minutes as
// the authoritative walk. Preview, completed and remaining paths are read-only.
export function walkingRouteGeometry(route,elapsed=0){
 const progress=walkingProgress(route,elapsed);
 const origin=walkingCoordinates(route.origin);
 const ends=route.segments.map(s=>walkingCoordinates(atEdge(edgeById(s.edge),s.to)));
 const current=walkingCoordinates(progress.position);
 const traversed=[origin,...ends.slice(0,progress.segmentIndex)];
 const last=traversed.at(-1);
 if(last.x!==current.x||last.y!==current.y)traversed.push(current);
 return {traversed,remaining:[current,...ends.slice(progress.segmentIndex)],current};
}
export function createWalkingState(place){return {version:1,position:nodePosition(place)};}
export function currentWalkingPosition(state){
 if(!state.mobility)return null;
 const a=state.timeline.activity;
 return a?.id==='travel'?walkingProgress(a.route,state.timeline.minute-a.start).position:{...state.mobility.position};
}
export function samePosition(a,b){
 return !!a&&!!b&&(a.node!==undefined?a.node===b.node:b.node===undefined&&a.edge===b.edge&&a.offset===b.offset);
}
// A moving bicycle shares the rider's authoritative position. Otherwise it
// remains parked at its stored node/road offset, independently of the player.
export function currentBicyclePosition(state){
 const bike=state.mobility?.bicycle;
 if(!bike)return null;
 const a=state.timeline.activity;
 return a?.id==='travel'&&a.route?.mode==='bike'?currentWalkingPosition(state):{...bike.position};
}
export function bicycleAvailable(state){
 return !!state.mobility&&samePosition(currentBicyclePosition(state),currentWalkingPosition(state));
}
export function currentCarPosition(state){
 const car=state.mobility?.car;
 if(!car)return null;
 const a=state.timeline.activity;
 return a?.id==='travel'&&a.route?.mode==='car'?currentWalkingPosition(state):{...car.position};
}
export function carAvailable(state){
 return !!state.mobility&&samePosition(currentCarPosition(state),currentWalkingPosition(state));
}
export function busFareAffordable(state,route){
 const due=Math.floor(route.boardMinute/MINUTES_PER_DAY)-Math.floor(state.timeline.minute/MINUTES_PER_DAY);
 return canAfford(state.moneyCents,route.fareCents)&&BigInt(state.moneyCents)-BigInt(Math.max(0,due))*BigInt(economyRules.dailyHousing)>=BigInt(route.fareCents);
}
export function canCancelTravel(state){
 const a=state.timeline.activity;
 if(a?.route?.mode!=='bus')return true;
 const elapsed=state.timeline.minute-a.start,p=walkingProgress(a.route,elapsed);
 return p.phase!=='ride'||p.position.node!==undefined;
}
export function quotePhysicalTravel(state,destination,mode='walk'){
 check(state.mobility!=null,'MOBILITY_DISABLED');
 check(actorMayUsePlace(state,destination)&&actorMayUsePosition(state,currentWalkingPosition(state)),'SCALE_SITE_FORBIDDEN');
 if(mode==='bus'){
  const route=planBusTravel(currentWalkingPosition(state),destination,state.timeline.minute);
  check(busFareAffordable(state,route),'INSUFFICIENT_FUNDS');return route;
 }
 check(typeof mode==='string'&&Object.hasOwn(travelSpeeds,mode),'INVALID_TRAVEL_MODE');
 if(mode==='bike')check(bicycleAvailable(state),'BICYCLE_UNAVAILABLE');
 if(mode==='car')check(carAvailable(state),'CAR_UNAVAILABLE');
 const route=planTravel(currentWalkingPosition(state),destination,mode);
 if(mode==='car')check(carFuelRequired(route.meters)<=state.mobility.car.fuelMicrolitres,'INSUFFICIENT_FUEL');
 return route;
}
export function validateWalkingState(state){
 const m=state.mobility,a=state.timeline.activity;
 check(m&&m.version===1,'INVALID_WALK_STATE');validateWalkingPosition(m.position);
 if(Object.hasOwn(m,'preference'))check(['auto','walk','prefer_car'].includes(m.preference),'INVALID_TRANSPORT_PREFERENCE');
 if(m.bicycle!=null){
  check(typeof m.bicycle==='object'&&Object.keys(m.bicycle).length===1&&Object.hasOwn(m.bicycle,'position'),'INVALID_BICYCLE');
  validateWalkingPosition(m.bicycle.position);
 }
 if(m.car!=null){validateCarFuel(m.car);validateCarPosition(m.car.position);}
 if(a?.id==='travel'){
  validateWalkingRoute(a.route);
  check(state.place===null&&a.route.destination===a.destination&&a.end-a.start===a.route.duration&&
   samePosition(m.position,a.route.origin),'INVALID_WALK_STATE');
  if(a.route.mode==='bus'){
   check(a.route.startMinute===a.start&&typeof a.transitFarePaid==='boolean'&&a.transitFarePaid===(state.timeline.minute>a.route.boardMinute),'INVALID_BUS_FARE');
   if(!a.transitFarePaid)check(busFareAffordable(state,a.route),'INSUFFICIENT_FUNDS');
  }else check(!Object.hasOwn(a,'transitFarePaid'),'INVALID_BUS_FARE');
  if(a.route.mode==='bike')check(m.bicycle&&samePosition(m.bicycle.position,a.route.origin),'INVALID_BICYCLE_ROUTE');
  if(a.route.mode==='car'){
   check(m.car&&samePosition(m.car.position,a.route.origin),'INVALID_CAR_ROUTE');
   const remaining=Math.max(0,a.route.meters-(state.timeline.minute-a.start)*travelSpeeds.car);
   check(m.car.fuelMicrolitres>=carFuelRequired(remaining),'INSUFFICIENT_FUEL');
  }
 }else{
  check(state.place===(m.position.node??null),'INVALID_WALK_STATE');
  check(!a||!Object.hasOwn(a,'route'),'INVALID_WALK_STATE');
  check(!a||!Object.hasOwn(a,'transitFarePaid'),'INVALID_BUS_FARE');
 }
 return true;
}
export function travelEstimate(state,destination,from=state.place,legacyDuration=30){
 check(actorMayUsePlace(state,destination)&&actorMayUsePlace(state,from),'SCALE_SITE_FORBIDDEN');
 if(!state.mobility)return from===destination?0:legacyDuration;
 const origin=from===null?currentWalkingPosition(state):nodePosition(from);
 check(actorMayUsePosition(state,origin),'SCALE_SITE_FORBIDDEN');
 return planWalking(origin,destination).duration;
}
