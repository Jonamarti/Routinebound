// #33 A: explicit pedestrian graph for the fictitious district. Metres are
// provisional world-scale values, not distances inferred from screen pixels.
import {world} from '../world.mjs';
export const walkingMetersPerMinute=80;
const nodes=Object.freeze(Object.fromEntries(world.places.map(p=>[p.id,Object.freeze({x:p.x,y:p.y})])));
const edges=Object.freeze([
 ['home','work',960],['home','park',880],['work','gym',880],['park','gym',960],
 ['home','school',640],['work','school',640],['park','school',640],['gym','school',640]
].map(([a,b,meters])=>Object.freeze({id:a+':'+b,a,b,meters})));
export const walkingGraph=Object.freeze({nodes,edges});
const edgeById=id=>edges.find(e=>e.id===id);
const isNode=id=>typeof id==='string'&&Object.hasOwn(nodes,id);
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
function shortest(from,to){
 const queue=[{node:from,meters:0,segments:[]}],seen=new Set();
 while(queue.length){
  queue.sort((a,b)=>a.meters-b.meters||(a.node<b.node?-1:a.node>b.node?1:0));
  const p=queue.shift();
  if(seen.has(p.node))continue;
  if(p.node===to)return p.segments;
  seen.add(p.node);
  for(const e of edges){
   if(e.a!==p.node&&e.b!==p.node)continue;
   const forward=e.a===p.node,node=forward?e.b:e.a;
   if(!seen.has(node))queue.push({node,meters:p.meters+e.meters,
    segments:[...p.segments,segment(e,forward?0:e.meters,forward?e.meters:0)]});
  }
 }
 throw Object.assign(new Error('NO_ROUTE'),{code:'NO_ROUTE'});
}
const distance=segments=>segments.reduce((n,s)=>n+s.meters,0);
export function planWalking(origin,destination){
 validateWalkingPosition(origin);check(isNode(destination),'NO_ROUTE');
 let segments;
 if(origin.node!==undefined)segments=shortest(origin.node,destination);
 else{
  const e=edgeById(origin.edge);
  const a=[segment(e,origin.offset,0),...shortest(e.a,destination)];
  const b=[segment(e,origin.offset,e.meters),...shortest(e.b,destination)];
  segments=distance(a)<=distance(b)?a:b;
 }
 const meters=distance(segments);
 return {mode:'walk',origin:{...origin},destination,segments,meters,duration:meters/walkingMetersPerMinute};
}
export function validateWalkingRoute(route){
 check(route&&route.mode==='walk','INVALID_WALK_ROUTE');
 const expected=planWalking(route.origin,route.destination);
 check(route.meters===expected.meters&&route.duration===expected.duration&&route.duration>0&&
  Array.isArray(route.segments)&&route.segments.length===expected.segments.length&&route.segments.every((s,i)=>{
   const e=expected.segments[i];return s&&s.edge===e.edge&&s.from===e.from&&s.to===e.to&&s.meters===e.meters;
  }),'INVALID_WALK_ROUTE');return true;
}
export function walkingProgress(route,elapsed){
 validateWalkingRoute(route);
 check(Number.isSafeInteger(elapsed)&&elapsed>=0&&elapsed<=route.duration,'INVALID_WALK_PROGRESS');
 const travelled=elapsed*walkingMetersPerMinute;
 let remaining=travelled,position=route.origin,segmentIndex=0;
 for(const s of route.segments){
  const e=edgeById(s.edge);
  if(remaining<s.meters){
   position=atEdge(e,s.from+Math.sign(s.to-s.from)*remaining);
   break;
  }
  remaining-=s.meters;position=atEdge(e,s.to);segmentIndex++;
 }
 return {position:{...position},travelledMeters:travelled,remainingMeters:route.meters-travelled,segmentIndex};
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
export function validateWalkingState(state){
 const m=state.mobility,a=state.timeline.activity;
 check(m&&m.version===1,'INVALID_WALK_STATE');validateWalkingPosition(m.position);
 if(a?.id==='travel'){
  validateWalkingRoute(a.route);
  check(state.place===null&&a.route.destination===a.destination&&a.end-a.start===a.route.duration&&
   (m.position.node!==undefined?m.position.node===a.route.origin.node:m.position.edge===a.route.origin.edge&&m.position.offset===a.route.origin.offset),'INVALID_WALK_STATE');
 }else{
  check(state.place===(m.position.node??null),'INVALID_WALK_STATE');
  check(!a||!Object.hasOwn(a,'route'),'INVALID_WALK_STATE');
 }
 return true;
}
export function travelEstimate(state,destination,from=state.place,legacyDuration=30){
 if(!state.mobility)return from===destination?0:legacyDuration;
 const origin=from===null?currentWalkingPosition(state):nodePosition(from);
 return planWalking(origin,destination).duration;
}
