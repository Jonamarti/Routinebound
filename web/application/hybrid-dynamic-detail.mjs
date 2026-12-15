// #38 H3c: stateful, read-only detail policy for committed observations.
// The caller owns dependencies and the authoritative world clock.
// Promotions are immediate; less detail requires continuous eligibility.
// No second actor store, invented contacts, or LOD4 population here.
import {validMinute,MAX_MINUTE,MINUTES_PER_WEEK} from '../domain/clock.mjs';
import {activePopulationIds} from './minute-population.mjs';
import {hybridDetailPlan} from './hybrid-detail-policy.mjs';
import {EventQueue} from './event-queue.mjs';

export const hybridDetailDefaults=Object.freeze({detailGraceMinutes:60,knownGraceMinutes:180});
const check=(ok,code)=>{if(!ok)throw new RangeError(code);};
const duration=n=>Number.isSafeInteger(n)&&n>=0&&n<=MINUTES_PER_WEEK;
const keyValid=k=>typeof k==='string'&&k.length>0&&k.length<=256;
const deadline=(minute,grace)=>grace<=MAX_MINUTE-minute?minute+grace:null;
export function createDynamicHybridDetailPolicy({detailGraceMinutes=hybridDetailDefaults.detailGraceMinutes,
 knownGraceMinutes=hybridDetailDefaults.knownGraceMinutes}={}){
 check(duration(detailGraceMinutes)&&duration(knownGraceMinutes),'INVALID_HYBRID_GRACE');
 let previous=new Map(),lastMinute=null,last=null;
 return Object.freeze({
  current(){return last===null?null:structuredClone(last);},
  reconcile(state,{dependencies=[],localContacts=null}={}){
   const minute=state?.timeline?.minute;
   check(validMinute(minute)&&(lastMinute===null||minute>=lastMinute),'INVALID_HYBRID_OBSERVATION');
   const ids=activePopulationIds(state.population),active=new Set(ids),keys=new Set(),pins=new Map();
   const queue=new EventQueue();
   check(Array.isArray(dependencies),'INVALID_HYBRID_DEPENDENCY');
   for(const d of dependencies){
    check(d&&keyValid(d.key)&&!keys.has(d.key)&&active.has(d.id)&&
     (d.until===null||validMinute(d.until)),'INVALID_HYBRID_DEPENDENCY');
    keys.add(d.key);
    if(d.until!==null&&d.until<=minute)continue; // end-exclusive leases
    if(!pins.has(d.id))pins.set(d.id,[]);
    pins.get(d.id).push({key:d.key,until:d.until});
    if(d.until!==null)queue.set('dependency:'+d.key,d.until,0);
   }
   for(const leases of pins.values())leases.sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0);
   const desired=hybridDetailPlan(state,{dependencyIds:[...pins.keys()],localContacts});
   const targets=new Map([1,2,3].flatMap(lod=>desired['lod'+lod].map(id=>[id,lod])));
   const next=new Map(),plan={minute,lod0:['p'],lod1:[],lod2:[],lod3:[],lod4:[],
    reasons:{},desired:{},dependencies:{},pending:[],transitions:[],nextDeadline:null};
   for(const id of ids){
    const target=targets.get(id),old=previous.get(id);
    let lod=old?.lod??target,pending=null;
    if(target<lod)lod=target;
    else if(target>lod){
     const grace=lod===1?detailGraceMinutes:knownGraceMinutes;
     const since=old?.pending?.target===target?old.pending.since:minute;
     const at=deadline(since,grace);
     // At a late observation, start a new grace period rather than
     // retroactively assuming an unobserved disappearance.
     if(at!==null&&at<=minute)lod=target;
     else pending={target,since,deadline:at};
    }
    const entry={lod,pending};next.set(id,entry);
    plan['lod'+lod].push(id);plan.desired[id]=target;
    plan.reasons[id]=[...desired.reasons[id],...(pending?['demotion-grace']:[])];
    if(pins.has(id))plan.dependencies[id]=pins.get(id);
    if(!old||old.lod!==lod)plan.transitions.push({id,from:old?.lod??null,to:lod});
    if(pending){
     plan.pending.push({id,...pending});
     if(pending.deadline!==null)queue.set('demotion:'+id,pending.deadline,1);
    }
   }
   // Dropped residents cannot retain a stale demotion event.
   plan.nextDeadline=queue.peek()?.minute??null;
   previous=next;lastMinute=minute;last=structuredClone(plan);
   return plan;
  }
 });
}
