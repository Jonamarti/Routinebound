import test from 'node:test';
import assert from 'node:assert/strict';
import {validDenseWeek} from '../web/domain/routines.mjs';
import {sameWeek,validateScheduledWorkCapacity} from '../web/domain/student-employment.mjs';
import {createMinuteGame,executeMinuteCommand,validateMinuteGame,loadMinuteGame,minuteActivities,minuteDurations} from '../web/application/minute-engine.mjs';
import {activePopulationIds,npcActor,npcWeek} from '../web/application/minute-population.mjs';
import {npcIdentity} from '../web/domain/npc-identities.mjs';
import {districtPlace,isResidentialPlace,residenceForUnit} from '../web/domain/district.mjs';
import {autonomousLeisureWindow} from '../web/application/minute-encounters.mjs';
import {minutePlannedAt} from '../web/domain/minute-routines.mjs';
import {npcSocialRules,proposeNpcEncounters,validateNpcSocial} from '../web/application/npc-social.mjs';
import {npcPairKey,npcSocialSessions,npcHistoryMap,npcLastContactMap} from '../web/domain/npc-social-state.mjs';
import {matchLocalNpcCandidates} from '../web/domain/local-npc-matching.mjs';
import {benchmarkWorld,benchmarkAdvance} from '../scripts/benchmark-minute.mjs';
const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const reload=s=>loadMinuteGame(JSON.stringify(s));
const propose=s=>proposeNpcEncounters(s,minuteActivities,minuteDurations);
// The pre-L5a candidate construction, including singleton and cooldown
// actors. The matcher is unchanged. This reference tests exact outputs,
// not an assumed equivalence based on final encounter counts.
function reference(s){
 const p=s.npcSocial,now=s.timeline.minute;
 if(!p?.enabled||s.event||s.initiative?.pending||now<=p.startedAt||now%npcSocialRules.interval!==0)return [];
 const busy=new Set(npcSocialSessions(p).flatMap(a=>a.participants));
 if(s.encounters?.active)busy.add(s.encounters.active.npcId);
 const candidates=[];
 for(const [order,id] of activePopulationIds(s.population).entries()){
  if(busy.has(id))continue;
  const a=npcActor(s,id),place=a.place;
  if(!districtPlace(place))continue;
  const home=npcIdentity(id)?.home;
  const loc=isResidentialPlace(place)?(residenceForUnit(home)?.place===place?'home:'+home:null):place;
  if(loc===null)continue;
  const availableMinutes=autonomousLeisureWindow(a,minuteActivities,minuteDurations);
  if(availableMinutes<npcSocialRules.minimumDuration)continue;
  candidates.push({id,order,location:loc,place,availableMinutes,social:minutePlannedAt(a.week,now)==='social'});
 }
 return matchLocalNpcCandidates(candidates,{minute:now,interval:npcSocialRules.interval,pairCooldown:npcSocialRules.cooldown,
  preferredDuration:npcSocialRules.preferredDuration,minimumDuration:npcSocialRules.minimumDuration,
  histories:npcHistoryMap(p),lastContacts:npcLastContactMap(p)}).sessions;
}
const large=(social=true)=>benchmarkWorld({npcs:50,studentJobs:true,social});
test('dense minute week validator accepts all canonical activities and rejects missing or non-string slots',()=>{
 const valid=weekOf('rest');
 for(const [i,id] of Object.keys(minuteDurations).entries())valid[0][i]=id;
 assert(validDenseWeek(valid,minuteDurations));
 for(const edit of [w=>delete w[0],w=>delete w[2][4],w=>w.pop(),w=>w[0].pop(),w=>w[0]=null,
  w=>w[0][0]='unknown',w=>w[0][0]=['rest'],w=>w[0][0]=null,w=>w[0][0]=42]){
  const w=structuredClone(valid);edit(w);
  assert.equal(validDenseWeek(w,minuteDurations),false);
  assert.throws(()=>createMinuteGame({week:w}),{code:'MINUTE_ROUTINE'});
 }
});
test('week equality is dense, exact, and does not retain or mutate either input',()=>{
 const a=weekOf('rest'),b=structuredClone(a);
 assert(sameWeek(a,b));b[6][23]='work';assert(!sameWeek(a,b));b[6][23]='rest';
 assert(sameWeek(a,b));delete b[0];assert(!sameWeek(a,b));
 const c=weekOf('rest'),d=weekOf('rest');delete c[0][0];delete d[0][0];
 assert(!sameWeek(c,d));assert(!sameWeek(a,null));assert.deepEqual(a,weekOf('rest'));
});
test('canonical employee reference templates never leak mutable weeks to a saved actor or another fixture',()=>{
 const s=large(false),t=large(false),id='g3-12';
 assert(validateMinuteGame(s));assert(validateMinuteGame(t));
 const base=npcWeek(id),other=npcWeek(id);base[0][10]='rest';
 assert.equal(other[0][10],'study');
 assert.notEqual(s.population.actors[id].week,t.population.actors[id].week);
 assert.notEqual(s.population.actors[id].week[0],t.population.actors[id].week[0]);
 s.population.actors[id].week[0][18]='rest';
 assert.throws(()=>validateMinuteGame(s),{code:'INVALID_STUDENT_SHIFT'});
 assert(validateMinuteGame(t));assert.deepEqual(reload(t),t);
 assert.equal(t.population.actors[id].week[0][18],'work');
});
test('a mutable student or worker save is revalidated after every public command, including after warming templates',()=>{
 const s=large(false);assert(validateMinuteGame(s));
 for(const [id,edit,code] of [
  ['g3-12',a=>a.week[0][18]='rest','INVALID_STUDENT_SHIFT'],
  ['g2-6',a=>delete a.week[2][1],'MINUTE_ROUTINE'],
  ['g3-11',a=>a.week[2][2]='invalid','MINUTE_ROUTINE'],
  ['g3-12',a=>a.workplace='work3','INVALID_NPC_SITES']
 ]){
  const copy=structuredClone(s);assert(validateMinuteGame(copy));edit(copy.population.actors[id]);
  const r=executeMinuteCommand(copy,{type:'routine.advance',minutes:1});
  assert.equal(r.ok,false);assert.equal(r.code,code);assert.equal(r.state,copy);assert.equal(r.elapsed,0);
 }
 assert(validateMinuteGame(s));
});
test('actual mutable work schedules still count toward capacity and partial/foreign cohorts remain invalid',()=>{
 const s=large(false);assert.deepEqual(validateScheduledWorkCapacity(s.population.actors),{work:9,work2:10,work3:7,work4:6});
 const copy=structuredClone(s);
 // Existing full-time workers at the first new shop add evening shifts
 // overlapping its six part-time students.
 for(const id of activePopulationIds(copy.population)){
  const a=copy.population.actors[id];
  if(a.workplace==='work3'&&npcIdentity(id).job!=='Estudiante')a.week[0][18]='work';
 }
 assert.throws(()=>validateMinuteGame(copy),{code:'DISTRICT_SHIFT_CAPACITY'});
 for(const edit of [
  x=>delete x.population.actors['g3-1'],
  x=>x.population.actors['foreign']=structuredClone(x.population.actors['g3-1']),
  x=>{x.population.actors.foreign=x.population.actors['g3-1'];delete x.population.actors['g3-1'];},
  x=>x.population.version=3
 ]){
  const y=structuredClone(s);edit(y);assert.throws(()=>validateMinuteGame(y),{code:'INVALID_POPULATION'});
 }
 assert(validateMinuteGame(s));
});
test('pruned candidate search exactly matches the old construction at all quarter-hour boundaries of a real 50-NPC day',()=>{
 let s=large();const first=structuredClone(s);let compared=0,meetings=0;
 // Advance to one minute before each boundary; temporarily disable only
 // NPC proposals for that final minute to inspect the actual candidates
 // before reservations. Re-enable the same existing policy for the query.
 for(let minute=15;minute<=1440;minute+=15){
  const near=benchmarkAdvance(s,14).state;
  const quiet={...near,npcSocial:{...near.npcSocial,enabled:false}};
  const boundary=benchmarkAdvance(quiet,1).state;
  boundary.npcSocial={...boundary.npcSocial,enabled:true};
  assert(validateMinuteGame(boundary));
  assert.deepEqual(propose(boundary),reference(boundary),'minute '+minute);
  const actual=benchmarkAdvance(near,1);
  const started=npcSocialSessions(actual.state.npcSocial).filter(a=>a.start===minute);
  assert.deepEqual(started,reference(boundary));
  meetings+=started.length;compared++;s=actual.state;
 }
 assert.equal(compared,96);assert(meetings>0);
 assert.deepEqual(s,benchmarkAdvance(first,1440).state);
});
test('pruning preserves private dwelling separation, cooldown, reservation and stable public ordering',()=>{
 let s=large();s.timeline.minute=1200;
 // These are pure proposal fixtures, not a forged committed history.
 // Only non-students get modified test agendas.
 const ids=['g3-1','g3-3','g3-5','g3-7','g3-9'];
 for(const [id,a] of Object.entries(s.population.actors)){
  const home=residenceForUnit(npcIdentity(id).home).place;
  a.place=home;a.mobility.position={node:home};a.activity=null;
 }
 for(const id of ids){
  const a=s.population.actors[id];a.place='park';a.mobility.position={node:'park'};a.week=weekOf('social');
 }
 const key=npcPairKey(ids[0],ids[1]);
 s.npcSocial.history[key]={participants:ids.slice(0,2),sessions:1,minutes:10,firstMinute:1185,lastMinute:1195};
 const chosen=propose(s);assert.deepEqual(chosen,reference(s));assert(chosen.length>0);
 assert(chosen.every(a=>a.participants.every(id=>!ids.slice(0,2).includes(id))));
 s.encounters={active:{npcId:ids[2]},history:{}};
 assert.deepEqual(propose(s),reference(s));
 s.encounters=undefined;
 // Same building, separate dwellings: no eligible pair there.
 for(const id of ids.slice(2)){
  const a=s.population.actors[id];a.place='home2';a.mobility.position={node:'home2'};a.week=weekOf('rest');
 }
 assert.deepEqual(propose(s),reference(s));
 assert(propose(s).every(a=>a.place!=='home2'));
});
test('indexed history validation accepts real completed pairs and still rejects reversed or unknown participants and forged cooldowns',()=>{
 const s=benchmarkAdvance(large(),1440).state;
 assert(validateNpcSocial(s));assert(validateMinuteGame(s));
 const [key,h]=Object.entries(s.npcSocial.history)[0];assert(h);
 for(const edit of [
  x=>x.npcSocial.history[key].participants.reverse(),
  x=>x.npcSocial.history[key].participants[1]='unknown',
  x=>x.npcSocial.history[key].firstMinute=0,
  x=>x.npcSocial.history[key].lastMinute=x.timeline.minute+1,
  x=>x.npcSocial.history[key].minutes+=5000
 ]){
  const copy=structuredClone(s);edit(copy);
  assert.throws(()=>validateNpcSocial(copy),{code:'INVALID_NPC_SOCIAL_HISTORY'});
 }
 assert.deepEqual(reload(s),s);
});
