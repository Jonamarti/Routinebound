import test from 'node:test';import assert from 'node:assert/strict';import {initial,step,advance,learn,decay,move,decide,load,validRoutine} from '../web/engine.mjs';import {world,validateWorld} from '../web/world.mjs';
test('reference world',()=>{assert.equal(validateWorld(world),true);assert.equal(world.building.units.length,20)});
test('routine budget',()=>{assert.ok(validRoutine(initial().routine));assert.ok(!validRoutine([...initial().routine,'sleep']))});
test('learning diminishes',()=>{assert.ok(learn(0)>learn(90)-90);assert.ok(learn(99)<=100);assert.ok(decay(80,80)<80)});
test('travel uses time',()=>{let s=move(initial(),'gym');assert.equal(s.hour,1);assert.equal(s.place,'gym');assert.equal(move(s,'gym'),s)});
test('determinism and save',()=>{let a=advance(initial(),500),b=advance(initial(),500);assert.deepEqual(a,b);assert.deepEqual(load(JSON.stringify(a)),a);assert.throws(()=>load('{}'))});
test('event pauses and resolves once',()=>{let s=initial();s.place='school';s.skills.coding=4.9;s.memory.coding=4.9;s=step(s,'study');assert.equal(s.event,'project');assert.equal(step(s),s);let t=decide(s,true);assert.equal(t.money,s.money-10);assert.equal(t.event,null);assert.equal(decide(t,true),t)});
test('long simulation bounded',()=>{let s=initial();for(let i=0;i<8760;i++){s=s.event?decide(s,false):step(s);assert.ok(s.energy>=0&&s.energy<=100);assert.ok(Number.isFinite(s.money));for(const v of Object.values(s.skills))assert.ok(v>=0&&v<=100)}assert.ok(s.hour>8700)});
