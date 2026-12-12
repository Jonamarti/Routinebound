// #4 / #38 L3b: provisional part-time roster, not a labour market.
// Occupation/identity is unchanged. Shifts share finite scheduled posts.
import {residenceForUnit,workplaceCapacity} from './district.mjs';
const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
export function studentShift(identity){
 if(identity?.id==='p'||identity?.job!=='Estudiante')return null;
 const residence=residenceForUnit(identity.home);
 check(residence,'UNKNOWN_DISTRICT_RESIDENCE');
 // Future cohorts may have an explicit part-time site independently of
 // their residential block. Existing assignments retain their shifts.
 if(Object.hasOwn(identity,'partTimeWorkplace')){
  check(workplaceCapacity(identity.partTimeWorkplace)>0,'UNKNOWN_DISTRICT_WORKPLACE');
  const startHour=identity.partTimeStartHour??18;
  check([16,17,18].includes(startHour),'INVALID_STUDENT_SHIFT');
  return {workplace:identity.partTimeWorkplace,startHour,endHour:startHour+4};
 }
 return residence.place==='home2'?{workplace:'work2',startHour:16,endHour:20}:
  {workplace:'work',startHour:18,endHour:22};
}
export function sameWeek(a,b){
 if(!Array.isArray(a)||!Array.isArray(b)||a.length!==7||b.length!==7)return false;
 for(let d=0;d<7;d++){
  const day=a[d],other=b[d];
  if(!Array.isArray(day)||!Array.isArray(other)||day.length!==24||other.length!==24)return false;
  for(let h=0;h<24;h++)if(typeof day[h]!=='string'||day[h]!==other[h])return false;
 }
 return true;
}
export function studentEmploymentWeek(base,identity){
 const shift=studentShift(identity);
 check(shift,'NOT_STUDENT_EMPLOYMENT');
 const week=base.map(day=>[...day]);
 const flexible=new Set(['rest','travel','train','social']);
 const change=(day,h,id)=>{
  check(flexible.has(day[h]),'STUDENT_ROUTINE_CUSTOM');day[h]=id;
 };
 for(let d=0;d<5;d++){
  const day=week[d];
  if(Object.hasOwn(identity,'partTimeStartHour')){
   // The prospective cohort supplies its own protected meal, travel and
   // sleep template. Reserve the preceding flexible hour for the commute.
   change(day,shift.startHour-1,'travel');
  }else if(shift.startHour===18){
   change(day,17,'travel');
  }else{
   change(day,20,'travel');change(day,21,'rest');
  }
  for(let h=shift.startHour;h<shift.endHour;h++)change(day,h,'work');
 }
 return week;
}
// Conservative scheduled capacity: reserve one original commerce slot
// for Alex at every hour, independently of his mutable personal agenda.
// All other residents count only during scheduled paid work. This does
// not claim a shop's actual demand, cash reserves or real-time admission.
export function validateScheduledWorkCapacity(actors){
 const slots={work:Array(168).fill(1),work2:Array(168).fill(0)};
 for(const actor of Object.values(actors)){
  const workplace=actor.workplace??'work',limit=workplaceCapacity(workplace);
  check(limit>0,'UNKNOWN_DISTRICT_WORKPLACE');
  const hours=slots[workplace]??=(Array(168).fill(0));
  for(let d=0;d<7;d++)for(let h=0;h<24;h++)if(actor.week[d][h]==='work'){
   const i=d*24+h;hours[i]++;
   check(hours[i]<=limit,'DISTRICT_SHIFT_CAPACITY');
  }
 }
 return Object.fromEntries(Object.entries(slots).map(([id,hours])=>[id,Math.max(...hours)]));
}
