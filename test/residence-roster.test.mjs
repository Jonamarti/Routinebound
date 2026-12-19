import test from 'node:test';
import assert from 'node:assert/strict';
import {createHybridPilotWorld} from '../web/application/hybrid-pilot-session.mjs';
import {loadMinuteGame} from '../web/application/minute-engine.mjs';
import {auditResidenceRoster} from '../web/debug/residence-roster.mjs';

test('Alex and Elena share one actual unit, not the entire residential route node',()=>{
 const s=createHybridPilotWorld(100), before=JSON.stringify(s), r=auditResidenceRoster(s);
 assert.equal(r.npcCount,100);
 assert.equal(r.routeNodes,6);
 assert.equal(r.catalogUnits,120);
 assert.equal(r.assignedUnits,100);
 assert.deepEqual(r.sharedUnits,[{id:'b01-1',residents:['p','m']}]);
 assert.equal(r.authoredOnly.length,21);
 assert.ok(r.authoredOnly.includes('p')&&r.authoredOnly.includes('m'));
 assert.equal(r.withoutKnownAssignment,20);
 assert.equal(r.verifiedRentOffers,0);
 assert.equal(JSON.stringify(s),before);
 assert.deepEqual(auditResidenceRoster(loadMinuteGame(before)),r);
});
test('only enabled sectors enter the catalogue at 500 and 1000 NPC',()=>{
 for(const size of [500,1000]){
  const r=auditResidenceRoster(createHybridPilotWorld(size));
  assert.equal(r.npcCount,size);
  assert.equal(r.assignedUnits,size);
  assert.ok(r.catalogUnits>size);
  assert.ok(r.routeNodes<r.catalogUnits);
  assert.equal(r.verifiedRentOffers,0);
  assert.equal(r.offerStatus,'ownership_and_availability_unmodeled');
 }
});
test('over-capacity and unknown units are rejected rather than advertised',()=>{
 const s=createHybridPilotWorld(4);
 const duplicate=structuredClone(s);
 duplicate.population.actors.f.residenceUnit='b01-1';
 assert.throws(()=>auditResidenceRoster(duplicate),{code:'RESIDENCE_CAPACITY_EXCEEDED'});
 s.population.actors.f.residenceUnit='does-not-exist';
 assert.throws(()=>auditResidenceRoster(s),{code:'UNKNOWN_RESIDENCE_UNIT'});
});
