import test from 'node:test';
import assert from'node:assert/strict';
import {createHybridPlayerTransactionLab,loadHybridPlayerTransactionLab} from '../web/application/hybrid-transition-lab.mjs';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {activePopulationIds} from '../web/application/minute-population.mjs';
import {currentWalkingPosition} from '../web/domain/walking.mjs';
const go=(state,command)=>{const r=executeMinuteCommand(state,command);assert(r.ok,r.code);return r;};
const owned=(l,c)=>{const r=l.execute(c);assert(r.ok,r.code);return r;};
const options={deferQuietSleep:true,reuseDetailedDrafts:true};
const weeks=Array.from({length:7},()=>Array(24).fill('rest'));
const cmd={type:'travel.redirect',destination:'school'};
const view=l=>[l.saveCanonical(),l.inspectRepresentations(),l.socialView(),l.playerEncounterView()];
test('real walking retarget rolls back a failed handoff and canonical fallback continues from the exact position',()=>{
 let s=createMinuteGame({profile:'basic',walking:true,minute:1425,population:true,week:weeks});
 s=go(s,{type:'neighborhood.enable'}).state;
 for(const n of Object.values(s.population.actors)){n.place='home';n.mobility.position={node:'home'};n.week=structuredClone(weeks);}
 s=go(s,{type:'npcSocial.configure',enabled:true}).state;
 const ids=activePopulationIds(s.population);assert.equal(ids.length,4);
 const l=createHybridPlayerTransactionLab(s,options);
 l.applyDetailPlan({minute:1425,lod0:['p'],lod1:ids,lod2:[],lod3:[],lod4:[]});
 owned(l,{type:'activity.start',id:'rest',duration:9});owned(l,{type:'advance',minutes:9});
 owned(l,{type:'activity.start',id:'travel',destination:'work',mode:'walk'});
 const a=owned(l,{type:'advance',minutes:5});assert.equal(a.travelMeters.walk,400);assert.equal(a.state.timeline.minute,1439);assert.equal(a.state.place,null);
 const last=l.saveCanonical(), restarted=loadHybridPlayerTransactionLab(last,options);
 assert.deepEqual(restarted.snapshot(),l.snapshot());
 const p=loadMinuteGame(last),pos=currentWalkingPosition(p);
 assert.deepEqual(pos,{edge:'home:work',offset:400});
 for(const owner of [l,restarted]){
  const before=view(owner);
  const x=owner.execute(cmd);assert.equal(x.code,'HYBRID_OWNED_UNSUPPORTED');assert.equal(x.unsupported,true);assert.deepEqual(view(owner),before);
  const bad=owner.fallbackCanonical({...cmd,destination:'no-such-place'});assert.equal(bad.ok,false);assert.deepEqual(view(owner),before);
  assert.throws(()=>owner.fallbackCanonical(cmd,{failBeforeCommit:true}),{code:'HYBRID_TEST_PRECOMMIT_FAILURE'});assert.deepEqual(view(owner),before);
  const redirected=owner.fallbackCanonical(cmd),expected=go(p,cmd);assert.deepEqual(redirected,expected);
  assert.equal(redirected.elapsed,0);assert.deepEqual(redirected.receipts,[]);assert.equal(redirected.state.place,null);
  assert.deepEqual(redirected.state.timeline.activity.route.origin,pos);assert.equal(redirected.state.timeline.activity.route.meters,1040);
  assert.equal(redirected.state.timeline.activity.end,1452);assert.throws(()=>owner.snapshot(),{code:'HYBRID_OWNER_RETIRED'});
  const step={type:'advance',minutes:1};
  const clock=go(redirected.state,step);assert.equal(clock.state.timeline.minute,1440);assert.equal(clock.state.place,null);assert.equal(clock.travelMeters.walk,80);
  const second=go(loadMinuteGame(JSON.stringify(clock.state)),{type:'advance',minutes:12});assert.equal(second.travelMeters.walk,960);
  const whole=go(redirected.state,{type:'advance',minutes:13});
  assert.deepEqual(second.state,whole.state);assert.deepEqual([...clock.receipts,...second.receipts],whole.receipts);
  assert.deepEqual(whole.receipts.map(x=>[x.reason,x.deltaCents]),[['daily.housing','-1200']]);assert.equal(whole.state.moneyCents,'43800');
  assert.equal(whole.state.place,'school');assert.equal(whole.state.timeline.minute,1452);
 }
});
