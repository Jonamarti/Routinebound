import test from 'node:test';
import assert from 'node:assert/strict';
import {createNpcSpatialIndex,npcSpatialAnchor,createWorldSpatialIndex,indexedLocalNpcContacts} from '../web/application/npc-spatial-index.mjs';
import {createHybridTransitionLab} from '../web/application/hybrid-transition-lab.mjs';
import {localNpcContacts} from '../web/application/npc-perception.mjs';
import {npcActor,activePopulationIds,replaceNpcActor} from '../web/application/minute-population.mjs';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {npcIdentity} from '../web/domain/npc-identities.mjs';
import {currentWalkingPosition} from '../web/domain/walking.mjs';
import {benchmarkWorld,benchmarkAdvance} from '../scripts/benchmark-minute.mjs';
const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code+': '+r.error);return r;};
const actor=options=>createMinuteGame({profile:'learning',walking:true,...options});
const move=(a,destination)=>run(a,{type:'activity.start',id:'travel',destination}).state;
const advance=(a,minutes)=>run(a,{type:'advance',minutes}).state;
const observerAt=(minute,place='home')=>actor({minute,place});
const anchor=(id,a,order)=>npcSpatialAnchor(id,a,order);
test('spatial location buckets preserve public grouping and apartment privacy',()=>{
 let world=actor({population:true,place:'home',minute:1200});
 world=run(world,{type:'neighborhood.enable'}).state;
 for(const id of activePopulationIds(world.population)){
  const a=world.population.actors[id];a.place='home';a.mobility.position={node:'home'};
 }
 const index=createWorldSpatialIndex(world);
 assert.deepEqual(indexedLocalNpcContacts(world,index),localNpcContacts(world));
 assert(index.query(world,npcIdentity('p').home).length<index.size);
 assert(!index.query(world,npcIdentity('p').home).some(x=>x.id==='n2'));
 const park=actor({place:'park',minute:1200});
 const ids=activePopulationIds(world.population);
 index.reconcile(1200,ids.map((id,i)=>anchor(id,park,i)));
 assert.equal(index.meetingGroups().length,1);assert.deepEqual(index.meetingGroups()[0].ids,ids);
 assert.deepEqual(index.query(park,npcIdentity('p').home).map(x=>x.id),ids);
});
test('route envelopes locate moving NPCs at exact street distances without refreshing their minute anchors',()=>{
 const traveler=move(actor({minute:480}),'work'),index=createNpcSpatialIndex(480,[anchor('m',traveler,0)]);
 const player=move(actor({minute:480}),'work');
 for(let t=480;t<traveler.timeline.activity.end;t++){
  index.reconcile(t);
  const a=t===480?player:advance(player,t-480);
  const result=index.query(a,npcIdentity('p').home);
  assert.deepEqual(result.map(x=>x.id),['m']);
  assert.deepEqual(result[0].position,currentWalkingPosition(a));
 }
 assert.equal(index.metrics().replaced,0);
 const end=traveler.timeline.activity.end;
 const before=index.metrics();
 assert.throws(()=>index.reconcile(end),/SPATIAL_ARRIVAL_RECONCILIATION_REQUIRED/);
 assert.equal(index.minute,end-1);assert.deepEqual(index.metrics(),before);
 const arrived=advance(traveler,end-480);
 index.reconcile(end,[anchor('m',arrived,0)]);
 assert.deepEqual(index.query(observerAt(end,'work'),npcIdentity('p').home).map(x=>x.id),['m']);
 assert.equal(index.nextArrival,null);
 assert.throws(()=>index.query(player,npcIdentity('p').home),/STALE_SPATIAL_OBSERVATION/);
});
test('replacement cancels obsolete route deadlines, validates batch before publishing, and retains stable order',()=>{
 const a=move(actor(),'work'),b=move(actor(),'park'),idx=createNpcSpatialIndex(0,[anchor('m',a,0),anchor('f',b,1)]);
 const stopped=run(advance(a,1),{type:'activity.cancel'}).state;
 const good=anchor('m',stopped,0),bad={...anchor('f',advance(b,1),1),order:0};
 assert.throws(()=>idx.reconcile(1,[good,bad]),/INVALID_SPATIAL_REPLACEMENT/);
 assert.equal(idx.minute,0);assert.equal(idx.metrics().replaced,0);
 idx.reconcile(1,[good]);assert.equal(idx.metrics().replaced,1);
 assert.equal(idx.nextArrival,b.timeline.activity.end);
 const arrived=advance(b,b.timeline.activity.end);
 idx.reconcile(arrived.timeline.minute,[anchor('f',arrived,1)]);
 assert.equal(idx.nextArrival,null);
 assert.equal(idx.size,2);
});
test('compact spatial reads preserve representation and position without learning materialization',()=>{
 const lab=createHybridTransitionLab({learningMode:'reduced'}),a=move(actor(),'work');
 lab.register('m',a);lab.demote('m');
 const index=createNpcSpatialIndex(0,[anchor('m',lab.spatialActor('m'),0)]);
 lab.advanceHybrid(5);index.reconcile(5);
 const before=lab.inspectRepresentations();
 const player=advance(a,5);
 assert.deepEqual(index.query(player,npcIdentity('p').home).map(x=>x.id),['m']);
 assert.equal(lab.view('m').lod,3);assert.deepEqual(lab.inspectRepresentations(),before);
});
test('100 real resident day reconciles indexed perception and stationary groups against canonical observations',()=>{
 let world=benchmarkWorld({npcs:100,social:true,studentJobs:true});
 const ids=activePopulationIds(world.population),index=createWorldSpatialIndex(world);
 let prior=new Map(ids.map((id,i)=>[id,anchor(id,npcActor(world,id),i)])),observations=0,contacts=0,updates=0;
 const stable=a=>JSON.stringify([a.home,a.place,a.position,a.travel]);
 for(let minute=0;minute<=1440;minute+=15){
  if(minute>0)world=benchmarkAdvance(world,15).state;
  const changed=[];
  for(const [i,id] of ids.entries()){
   const a=anchor(id,npcActor(world,id),i);
   if(stable(a)!==stable(prior.get(id)))changed.push(a);
   prior.set(id,a);
  }
  index.reconcile(minute,changed);updates+=changed.length;
  const expected=localNpcContacts(world),actual=indexedLocalNpcContacts(world,index);
  assert.deepEqual(actual,expected,'minute '+minute);contacts+=actual.length;observations++;
  // Independent canonical perception is the oracle, including travel and
  // apartment privacy. This narrower candidate query adds no facts.
  const metricsBefore=index.metrics();
  assert.deepEqual(index.stationaryIds(world,npcIdentity('p').home),expected.filter(c=>c.context==='place').map(c=>c.id),'stationary minute '+minute);
  assert.deepEqual(index.metrics(),metricsBefore);
  // Reconstruct independent canonical stationary grouping, not a second
  // implementation of social consent or matchmaking.
  const groups=new Map();
  for(const id of ids){
   const a=npcActor(world,id);
   if(a.place===null)continue;
   const home=prior.get(id).home;
   const {isResidentialPlace,residenceForUnit}=district;
   const key=isResidentialPlace(a.place)?residenceForUnit(home)?.place===a.place?'home:'+home:null:a.place;
   if(key===null)continue;
   if(!groups.has(key))groups.set(key,{location:key,place:a.place,ids:[]});
   groups.get(key).ids.push(id);
  }
  assert.deepEqual(index.meetingGroups(),[...groups.values()].filter(g=>g.ids.length>1));
  if(minute===720)world=loadMinuteGame(JSON.stringify(world));
 }
 assert.equal(observations,97);assert.equal(index.size,100);
 assert(index.metrics().candidateChecks<observations*100);
 console.log('HYBRID_SPATIAL_SHADOW '+JSON.stringify({npcs:100,observations,contacts,anchorReplacements:updates,
  canonicalPopulationVisits:observations*100,...index.metrics(),scope:'shadow change feed derived from full scan; not integrated speedup'}));
});
import * as district from '../web/domain/district.mjs';
