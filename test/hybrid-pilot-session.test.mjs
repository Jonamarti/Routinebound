import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHybridPilotSession,createHybridPilotWorld,hybridPilotSaveKey,hybridPilotStops} from '../web/application/hybrid-pilot-session.mjs';
import {createHybridPlayerTransactionLab} from '../web/application/hybrid-transition-lab.mjs';
import {loadMinuteGame} from '../web/application/minute-engine.mjs';
import {activePopulationIds} from '../web/application/minute-population.mjs';
import {minuteSaveKey} from '../web/minute-lab.mjs';
const store=(initial={})=>{
 const data=new Map(Object.entries(initial)),reads=[],writes=[];
 return {data,reads,writes,getItem(k){reads.push(k);return data.get(k)??null;},setItem(k,v){writes.push(k);data.set(k,v);}};
};
test('pilot creation uses real canonical cohort and keeps normal storage isolated',()=>{
 const storage=store({[minuteSaveKey]:'normal-sentinel','routinebound-v1':'hourly-sentinel'});
 const session=createHybridPilotSession({storage});assert(!session.view().ready);
 assert.deepEqual(storage.reads,[hybridPilotSaveKey]);
 const v=session.start(4);assert(v.ready&&v.dirty);assert.equal(v.npcs,4);assert.equal(v.observation.minute,0);
 assert.equal(v.detail.detailed+v.detail.compact,4);assert.equal(storage.writes.length,0);
 assert.equal(activePopulationIds(createHybridPilotWorld(250).population).length,250);
 assert.equal(storage.data.get(minuteSaveKey),'normal-sentinel');
 assert.throws(()=>session.start(10),{code:'PILOT_REPLACE_CONFIRMATION_REQUIRED'});
});
test('pilot commands and local detail reconciliation have detached player observations and never save per tick',()=>{
 const storage=store(),s=createHybridPilotSession({storage});s.start(10);
 const r=s.execute({type:'routine.advance',minutes:15});assert(r.ok,r.code);assert.equal(r.elapsed,15);
 assert.equal(s.view().observation.minute,15);assert.equal(s.view().detail.minute,15);
 assert(!Object.hasOwn(r,'state')&&!Object.hasOwn(r,'populationAdvance'));
 assert.equal(storage.writes.length,0);
 const v=s.view();v.observation.player.moneyCents='0';v.detail.detailed=999;
 assert.notEqual(s.view().observation.player.moneyCents,'0');assert.notEqual(s.view().detail.detailed,999);
 assert.throws(()=>s.execute({type:'routine.advance',minutes:16}),{code:'PILOT_INVALID_STEP'});
 assert.throws(()=>s.execute({type:'npcSocial.configure',enabled:false}),{code:'PILOT_COMMAND_UNSUPPORTED'});
 assert.equal(s.view().observation.minute,15);
});
test('explicit checkpoint reload preserves canonical facts and does not advance time',()=>{
 const storage=store(),s=createHybridPilotSession({storage});s.start(4);s.execute({type:'routine.advance',minutes:15});
 const before=s.view().observation,save=s.save();assert(save.ok);assert(!s.view().dirty);
 assert.deepEqual(storage.writes,[hybridPilotSaveKey]);
 const raw=storage.data.get(hybridPilotSaveKey);assert.equal(loadMinuteGame(raw).timeline.minute,15);
 const loaded=createHybridPilotSession({storage});assert.deepEqual(loaded.view().observation,before);assert(!loaded.view().dirty);
 assert.equal(storage.data.get(hybridPilotSaveKey),raw);
});
test('corrupt save remains until explicit replacement and successful save; invalid cohort never erases bytes',()=>{
 const storage=store({[hybridPilotSaveKey]:'broken'}),s=createHybridPilotSession({storage});
 assert(!s.view().ready&&s.view().replaceRequired&&s.view().storageWarning);
 assert.throws(()=>s.start(4),{code:'PILOT_REPLACE_CONFIRMATION_REQUIRED'});
 assert.throws(()=>s.start(42,{replace:true}),{code:'PILOT_INVALID_POPULATION'});
 s.start(4,{replace:true});assert.equal(storage.data.get(hybridPilotSaveKey),'broken');
 assert(s.save().ok);assert.equal(loadMinuteGame(storage.data.get(hybridPilotSaveKey)).timeline.minute,0);
});
test('quota rejection leaves last confirmed checkpoint and current dirty owner intact',()=>{
 const storage=store(),s=createHybridPilotSession({storage});s.start(4);assert(s.save().ok);
 const raw=storage.data.get(hybridPilotSaveKey);s.execute({type:'routine.advance',minutes:5});
 storage.setItem=()=>{throw new Error('quota');};
 assert(!s.save().ok);assert(s.view().dirty);assert.equal(s.view().observation.minute,5);
 assert.equal(storage.data.get(hybridPilotSaveKey),raw);assert(s.view().storageWarning);
});
test('owner detail reconciliation changes no canonical facts and returns aggregate counts only',()=>{
 const world=createHybridPilotWorld(10),lab=createHybridPlayerTransactionLab(world,{deferQuietSleep:true,reuseDetailedDrafts:true,leanOwnedProjection:true,cacheOwnedValidation:true});
 const before=lab.saveCanonical(),obs=lab.observe(),detail=lab.reconcilePlayerDetail();
 assert.deepEqual(Object.keys(detail),['minute','detailed','compact','blocked']);
 assert.equal(detail.detailed+detail.compact,10);assert.equal(lab.saveCanonical(),before);assert.deepEqual(lab.observe(),obs);
 assert(!hybridPilotStops({ok:true,elapsed:15,code:'OK'}));
 for(const code of ['EVENT_PENDING','INVITATION_PENDING','CLOCK_HORIZON'])assert(hybridPilotStops({ok:true,elapsed:3,code}));
 assert(hybridPilotStops({ok:true,elapsed:3,code:'OK',detailWarning:'error'}));
});
test('browser pilot is an explicit separate entry, normal granular entry remains unchanged',()=>{
 const read=p=>readFileSync(new URL('../web/'+p,import.meta.url),'utf8');
 assert.match(read('hybrid-pilot.html'),/src="hybrid-pilot-entry\.mjs"/);
 assert.match(read('minute.html'),/src="minute-lab-entry\.mjs"/);
 assert.match(read('minute.html'),/href="hybrid-pilot\.html"/);
 assert.doesNotMatch(read('game-entry.mjs'),/hybrid-pilot/);
});
