import test from 'node:test';
import assert from 'node:assert/strict';
import {activities,initial,step,advance,load,plannedAt as enginePlannedAt} from '../web/engine.mjs';
import {dayNames,dayIndex,defaultWeek,validRoutine,validWeek,plannedAt,nextDestination,planAction} from '../web/domain/routines.mjs';
import {executeCommand} from '../web/application/commands.mjs';

const pay=balance=>cost=>cost==='0'||BigInt(balance)>=BigInt(cost);
const plan=(state,id,balance='10000000')=>planAction(state,id,activities,pay(balance));
const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));

// Frozen 0.2.5 decision order, expressed separately from the extracted planner.
function legacy(state,action,canPay){
 if(state.event)return {kind:'blocked',reason:'event_pending',planned:action};
 if(action==='travel'){
  let destination=state.place;
  for(let offset=1;offset<=24;offset++){
   const h=state.hour+offset;
   const candidate=activities[state.week[(Math.floor(h/24)+1)%7][h%24]];
   if(candidate.place){destination=candidate.place;break}
  }
  return {kind:'travel',reason:'explicit_travel',planned:action,destination};
 }
 let id=action;
 if(state.hydration<12&&id!=='sleep'&&id!=='eat')id='water';
 else if(state.energy<10&&(activities[id].energy||0)<0)id='sleep';
 else if(state.satiety<12&&canPay(activities.eat.costCents)&&id!=='sleep'&&id!=='eat')id='eat';
 const selected=activities[id];
 if(!canPay(selected.costCents??'0'))return {kind:'activity',reason:'unaffordable',planned:action,actual:'rest'};
 if(selected.place&&state.place!==selected.place)return {kind:'travel',reason:'required_place',planned:action,destination:selected.place};
 return {kind:'activity',reason:id===action?'scheduled':'urgent_care',planned:action,actual:id};
}

test('routine calendar starts Tuesday and wraps the seven-day week',()=>{
 const s=initial();assert.equal(dayNames[dayIndex(0)],'Martes');assert.equal(dayIndex(144),0);assert.equal(dayIndex(168),1);
 for(let h=0;h<336;h++)assert.equal(plannedAt(s,h),enginePlannedAt(s,h));
 const w=defaultWeek();assert.ok(validWeek(w,activities));assert.ok(validRoutine(w[0],activities));
 w[0][0]='rest';assert.equal(w[1][0],'sleep');assert.equal(defaultWeek()[0][0],'sleep');
 w[0][0]='unknown';assert.equal(validWeek(w,activities),false);
 assert.equal(validRoutine(Array(23).fill('sleep'),activities),false);
});
test('travel scans following 24 hours, across midnight, then falls back to current location',()=>{
 const s={...initial(),hour:23,place:'park',week:weekOf('rest')};
 s.week[2][4]='work';assert.equal(nextDestination(s,activities),'work');
 s.week[2][4]='rest';assert.equal(nextDestination(s,activities),'park');
 s.week[2][23]='train';assert.equal(nextDestination(s,activities),'gym');
 s.week[2][23]='rest';s.week[3][0]='study';assert.equal(nextDestination(s,activities),'park');
});
test('planner matches frozen decision policy for care, routing and cost boundaries',()=>{
 const base=initial();let cells=0;
 for(const hour of [9,23,96,167])for(const place of ['home','work','gym','park','school'])
 for(const energy of [9,10,85])for(const hydration of [11,12,85])for(const satiety of [11,12,85])
 for(const balance of ['-1','0',(BigInt(activities.eat.costCents)-1n).toString(),activities.eat.costCents])for(const action of Object.keys(activities)){
  const s={...base,hour,place,energy,hydration,satiety};
  assert.deepEqual(plan(s,action,balance),legacy(s,action,pay(balance)));cells++;
 }
 assert.equal(cells,4*5*3*3*3*4*Object.keys(activities).length);
});
test('pending event blocks and invalid activities fail; planner never mutates the input',()=>{
 const s=initial(),original=structuredClone(s);
 assert.throws(()=>plan(s,'unknown'),/activity/);
 assert.equal(plan({...s,event:'project'},'unknown').kind,'blocked');
 Object.freeze(s);Object.freeze(s.week);s.week.forEach(Object.freeze);
 assert.equal(plan(s,'work').kind,'travel');assert.deepEqual(s,original);
});
test('explicit travel bypasses care but normal demanding actions use it',()=>{
 const s={...initial(),place:'home',hour:9,hydration:1};
 assert.equal(plan(s,'travel').destination,'work');
 assert.equal(plan(s,'work').actual,'water');
 const t=step(s,'travel');assert.equal(t.place,'work');assert.equal(t.last.actual,'travel');
 const u=step(s,'work');assert.deepEqual(u.last,{planned:'work',actual:'water',detail:'Cuidado prioritario'});
});
test('routing is a single executed hour; no hypothetical work or study occurs',()=>{
 const s={...initial(),place:'home',hour:10};
 const t=step(s,'work');assert.equal(t.place,'work');assert.equal(t.hour,s.hour+1);
 assert.equal(t.last.planned,'work');assert.equal(t.last.actual,'travel');
 assert.equal(t.skills.coding,s.skills.coding);
 const u=step(t,'work');assert.equal(u.last.actual,'work');assert.equal(u.hour,s.hour+2);
});
test('weekly command uses the same planner as step and survives save/load',()=>{
 const s=initial('basic');const r=executeCommand(s,{type:'advance',hours:168},{traceLimit:168});
 assert.equal(r.ok,true);assert.equal(r.traceCount,168);assert.equal(r.traceDropped,0);
 assert.deepEqual(r.state,advance(s,168));assert.deepEqual(load(JSON.stringify(r.state)),r.state);
 const restored=load(JSON.stringify(advance(s,84)));
 assert.deepEqual(advance(restored,84),r.state);
});
