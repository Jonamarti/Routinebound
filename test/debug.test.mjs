import test from 'node:test';
import assert from 'node:assert/strict';
import {initial} from '../web/engine.mjs';
import {createDebug,runScenario,storageKey,normalKey,debugKey,validate,moneyLimitCents} from '../web/debug/core.mjs';
function session(){let state=initial(),paused=0,speed=1;const api=createDebug({getState:()=>state,commit:s=>{state=s},pause:()=>paused++,setSpeed:n=>{speed=n}});return {api,state:()=>state,paused:()=>paused,speed:()=>speed}}
test('isolated storage keys',()=>{assert.equal(storageKey(false),normalKey);assert.equal(storageKey(true),debugKey);assert.notEqual(normalKey,debugKey)});
test('set/add money and skill coherence',()=>{const {api,state}=session();assert.ok(api.execute('money.set 999000000000000').ok);assert.ok(api.execute('money.add 100').ok);assert.equal(state().moneyCents,'99900000000010000');assert.ok(api.execute('skill.set judo 100').ok);assert.equal(state().skills.judo,100);assert.equal(state().memory.judo,100);assert.equal(state().idle.judo,0);assert.ok(api.execute('world.validate').ok)});
test('invalid inputs never mutate state',()=>{const {api,state}=session();const before=structuredClone(state());for(const cmd of ['money.set Infinity','money.set NaN','money.set 1e50','money.set 3.201','money.set 1000000000000001','money.add -1000000000000001','skill.set __proto__ 5','skill.set charisma 100','needs.set health -1','needs.set __proto__ 2','time.advance 999d','player.teleport missing','constructor','money.set 3 4','scenario.load __proto__']){assert.equal(api.execute(cmd).ok,false,cmd);assert.deepEqual(state(),before)}});
test('read snapshots are detached',()=>{const {api,state}=session();const copy=api.getState();copy.moneyCents='0';api.execute('state.get').result.skills.judo=999;assert.equal(state().moneyCents,'45000');assert.equal(state().skills.judo,0)});
test('needs, snapshots, undo',()=>{const {api,state}=session();assert.ok(api.execute('snapshot.save start').ok);assert.ok(api.execute('needs.set health 10').ok);assert.equal(state().health,10);assert.ok(api.execute('needs.restore').ok);assert.equal(state().health,100);assert.equal(state().stress,0);assert.ok(api.execute('debug.undo').ok);assert.equal(state().health,10);assert.ok(api.execute('snapshot.load start').ok);assert.deepEqual(state(),initial())});
test('time, event interruption and teleport',()=>{const {api,state,paused,speed}=session();assert.ok(api.execute('time.speed 20').ok);assert.equal(speed(),20);assert.ok(api.execute('player.teleport gym').ok);assert.equal(state().place,'gym');assert.equal(state().hour,0);assert.ok(api.execute('time.advance 7d').ok);assert.ok(state().hour<=168&&state().hour>0);if(state().event){const hour=state().hour;assert.ok(api.execute('time.advance 24h').ok);assert.equal(state().hour,hour);assert.ok(api.execute('event.resolve reject').ok)}assert.ok(paused()>0)});
test('scenario reproducibility and safe numeric extremes',()=>{const commands=['scenario.load rich','skill.maxall','needs.restore','time.advance 7d'];const a=runScenario(commands),b=runScenario(commands);assert.ok(a.ok);assert.deepEqual(a,b);assert.ok(BigInt(a.state.moneyCents)<=BigInt(moneyLimitCents));for(const n of Object.values(a.state.skills))assert.ok(n<=100);assert.ok(runScenario(['scenario.load survival','world.validate']).ok)});
test('report state, history and validation',()=>{const {api}=session();api.execute('money.set 10000');api.execute('invalid');const r=api.report();assert.equal(r.seed,2030);assert.equal(r.state.moneyCents,'1000000');assert.equal(r.history.length,2);assert.ok(r.validation.ok);r.state.moneyCents='0';assert.equal(api.getState().moneyCents,'1000000');assert.throws(()=>validate({...initial(),moneyCents:Infinity}));assert.throws(()=>validate({...initial(),moneyCents:'1.2'}));assert.throws(()=>validate({...initial(),event:'project'}))});

test('provision quote is read-only and execution records actual transactions',()=>{
 let state=initial(),records=[],commits=0;
 const api=createDebug({getState:()=>state,commit:s=>{state=s;commits++},appendTrace:r=>records.push(...r)});
 assert.ok(api.execute('scenario.load domestic').ok);
 const before=structuredClone(state),n=commits;
 const q=api.execute('domestic.quote 2 4.40');
 assert.ok(q.ok);assert.equal(q.result.purchaseCents,'440');assert.equal(q.result.projectedHours,7);
 assert.deepEqual(state,before);assert.equal(commits,n);
 const r=api.execute('domestic.provision 2 4.40');
 assert.ok(r.ok);assert.equal(r.result.status,'COMPLETED');assert.equal(r.result.purchaseCents,'440');
 assert.equal(state.hour,7);assert.equal(state.moneyCents,'44560');assert.equal(records.length,7);
 assert.equal(state.domestic.cooked,2);
 assert.ok(api.execute('debug.undo').ok);assert.deepEqual(state,before);
});
test('provision blocked or invalid input does not commit or create undo entries',()=>{
 let state=initial(),commits=0;
 const api=createDebug({getState:()=>state,commit:s=>{state=s;commits++}});
 const r=api.execute('domestic.provision 2 5');
 assert.ok(r.ok);assert.equal(r.result.reason,'DOMESTIC_DISABLED');assert.equal(commits,0);
 assert.equal(api.execute('debug.undo').ok,false);
 assert.ok(api.execute('scenario.load domestic').ok);
 const before=structuredClone(state),n=commits;
 for(const cmd of ['domestic.provision 0 5','domestic.quote 5 5','domestic.provision 2 -1','domestic.quote 2 NaN']){
  assert.equal(api.execute(cmd).ok,false);assert.deepEqual(state,before);
 }
 const b=api.execute('domestic.provision 2 0');
 assert.ok(b.ok);assert.equal(b.result.status,'BLOCKED');assert.equal(commits,n);
});
test('provision partial result and ready no-op are distinguishable',()=>{
 const {api,state}=session();assert.ok(api.execute('scenario.load domestic').ok);
 const r=api.execute('domestic.provision 2 2.20');
 assert.ok(r.ok);assert.equal(r.result.status,'PARTIAL');assert.equal(r.result.purchaseCents,'220');
 const before=structuredClone(state());
 const ready=api.execute('domestic.provision 1 0');
 assert.ok(ready.ok);assert.equal(ready.result.status,'READY');assert.deepEqual(state(),before);
});
