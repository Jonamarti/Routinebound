// #38 H2b: immutable shared agenda templates. Resident records retain
// only a template key; no mutable agenda or future event list per person.
// Run-length representation is the compact template. A single shared
// frozen dense view per unique template adapts the existing planner.
import {validDenseWeek} from '../domain/routines.mjs';
import {validMinute,clockParts} from '../domain/clock.mjs';
const check=(ok,code)=>{if(!ok)throw new RangeError(code);};
export function createCompactAgendaPool(catalog){
 const byContent=new Map(),templates=new Map();
 return Object.freeze({
  get size(){return templates.size;},
  intern(week){
   check(validDenseWeek(week,catalog),'INVALID_COMPACT_AGENDA');
   const key=JSON.stringify(week);
   if(byContent.has(key))return byContent.get(key);
   const id='agenda:'+templates.size;
   const runs=[];
   for(let day=0;day<7;day++){
    let from=0;
    for(let to=1;to<=24;to++)if(to===24||week[day][to]!==week[day][from]){
     runs.push(Object.freeze({day,fromHour:from,toHour:to,activity:week[day][from]}));from=to;
    }
   }
   const dense=Object.freeze(week.map(day=>Object.freeze([...day])));
   templates.set(id,Object.freeze({id,runs:Object.freeze(runs),week:dense}));
   byContent.set(key,id);return id;
  },
  template(id){const t=templates.get(id);check(t,'UNKNOWN_COMPACT_AGENDA');return t;},
  plannedAt(id,minute){
   check(validMinute(minute),'INVALID_MINUTE');
   const p=clockParts(minute);return this.template(id).week[p.dayIndex][p.hour];
  },
  snapshot(){return [...templates.values()].map(({id,runs})=>({id,runs}));}
 });
}
