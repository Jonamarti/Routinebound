// #38 L6b: prospective allocation for the next immutable cohort.
// These rows are capacity/agenda templates, not registered NPC identities.
// L6c can attach persistent identity data without recomputing assignments.
const freeze=Object.freeze;
const homes=freeze([
 ...Array.from({length:5},(_,i)=>'b01-'+(16+i)),
 ...Array.from({length:5},(_,i)=>'b03-'+(16+i)),
 ...Array.from({length:14},(_,i)=>'b04-'+(1+i)),
 ...Array.from({length:13},(_,i)=>'b05-'+(1+i)),
 ...Array.from({length:13},(_,i)=>'b06-'+(1+i))
]);
const groups=freeze([
 freeze({pairs:7,workplace:'work5',school:'school3',start:8}),
 freeze({pairs:6,workplace:'work6',school:'school3',start:9}),
 freeze({pairs:6,workplace:'work7',school:'school4',start:10}),
 freeze({pairs:6,workplace:'work8',school:'school4',start:9})
]);
const assignments=groups.flatMap(g=>Array.from({length:g.pairs},()=>g));
export const prospectiveDistrictResidents=freeze(homes.map((home,i)=>{
 const student=i%2===1,g=assignments[Math.floor(i/2)];
 return freeze({id:'g4-'+(i+1),home,job:student?'Estudiante':'Dependiente',
  ...(student?{studyPlace:g.school,studyStartHour:g.start+1,
   partTimeWorkplace:g.workplace,partTimeStartHour:g.start+8}:{workplace:g.workplace,workStartHour:g.start}),
  socialPlace:i<10?'park':'park2',trainingPlace:i<10?'gym':'gym2',weekendPhase:Math.floor(i/2)%6});
}));
const check=(ok,code)=>{if(!ok)throw Object.assign(new Error(code),{code});};
function morning(day,start){
 for(let h=0;h<start-3;h++)day[h]='sleep';
 day[start-3]='hygiene';day[start-2]='eat';day[start-1]='travel';
 day[23]='sleep';
}
function fill(day,from,to,id){for(let h=from;h<to;h++)day[h]=id;}
function weekday(n){
 const day=Array(24).fill('rest');
 if(n.job==='Estudiante'){
  const start=n.studyStartHour,shift=n.partTimeStartHour,end=shift+4;
  check([9,10,11].includes(start)&&shift===start+7,'INVALID_PROSPECTIVE_SCHEDULE');
  morning(day,start);fill(day,start,start+4,'study');
  day[start+4]='travel';day[start+5]='eat';day[start+6]='travel';
  // This is the base agenda, before the existing employment policy adds
  // its four paid hours. Do not steal study, meals or sleep for the shift.
  if(end<22)day[end]='travel';
  day[Math.min(end+1,22)]='eat';
 }else{
  const start=n.workStartHour,end=start+8;
  check([8,9,10].includes(start),'INVALID_PROSPECTIVE_SCHEDULE');
  morning(day,start);fill(day,start,end,'work');
  day[end]='travel';day[end+1]='eat';day[end+2]='social';
  day[end+3]='travel';day[end+4]='eat';
 }
 return day;
}
function weekend(n,d){
 const day=Array(24).fill('rest'),phase=n.weekendPhase;
 check(Number.isInteger(phase)&&phase>=0&&phase<6,'INVALID_PROSPECTIVE_SCHEDULE');
 const start=10+(phase+d)%3;
 morning(day,start);
 day[start]=phase%2===(d-5)?'train':'social';
 day[start+1]='travel';day[start+2]='eat';
 const evening=16+(phase+d)%3;
 day[evening-1]='travel';day[evening]='social';day[evening+1]='travel';
 day[evening+2]='eat';
 return day;
}
export function prospectiveDistrictWeek(n){
 // No dependency on simulation clocks, random numbers or current state.
 // A fresh mutable agenda is returned on each call.
 return Array.from({length:7},(_,d)=>d<5?weekday(n):weekend(n,d));
}
