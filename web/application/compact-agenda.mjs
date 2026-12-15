// #38 H2d: immutable shared agenda templates. One encoded slot string
// and one frozen dense planner adapter per unique week, not a retained
// object for each run. Human-readable runs are a derived diagnostic.
import {validDenseWeek} from '../domain/routines.mjs';
import {validMinute,clockParts} from '../domain/clock.mjs';
const check=(ok,code)=>{if(!ok)throw new RangeError(code);};
export const compactAgendaAlphabet='0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_';
function runsFor(week){
 const runs=[];
 for(let day=0;day<7;day++){
  let from=0;
  for(let to=1;to<=24;to++)if(to===24||week[day][to]!==week[day][from]){
   runs.push(Object.freeze({day,fromHour:from,toHour:to,activity:week[day][from]}));from=to;
  }
 }
 return Object.freeze(runs);
}
export function createCompactAgendaPool(catalog){
 const activities=Object.freeze(Object.keys(catalog).sort());
 check(activities.length>0&&activities.length<=compactAgendaAlphabet.length,'INVALID_COMPACT_CATALOG');
 const codes=new Map(activities.map((id,i)=>[id,compactAgendaAlphabet[i]]));
 const byContent=new Map(),templates=new Map();
 return Object.freeze({
  get size(){return templates.size;},
  intern(week){
   check(validDenseWeek(week,catalog),'INVALID_COMPACT_AGENDA');
   let slots='';
   for(const day of week)for(const id of day){
    const code=codes.get(id);check(code!==undefined,'INVALID_COMPACT_AGENDA');slots+=code;
   }
   if(byContent.has(slots))return byContent.get(slots);
   const id='agenda:'+templates.size,dense=Object.freeze(week.map(day=>Object.freeze([...day])));
   templates.set(id,Object.freeze({id,slots,week:dense,get runs(){return runsFor(dense);}}));
   byContent.set(slots,id);return id;
  },
  template(id){const t=templates.get(id);check(t,'UNKNOWN_COMPACT_AGENDA');return t;},
  plannedAt(id,minute){
   check(validMinute(minute),'INVALID_MINUTE');
   const p=clockParts(minute);return this.template(id).week[p.dayIndex][p.hour];
  },
  snapshot(){return [...templates.values()].map(({id,runs})=>({id,runs}));},
  encodedSnapshot(){return {activities:[...activities],templates:[...templates.values()].map(({id,slots})=>({id,slots}))};}
 });
}
