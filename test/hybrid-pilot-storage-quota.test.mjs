import test from 'node:test';
import assert from 'node:assert/strict';
import {createHybridPilotSession,hybridPilotSaveKey} from '../web/application/hybrid-pilot-session.mjs';
const original='routinebound-minute-lab-v2';
test('quota failure has a stable code and preserves old save and confirmed memory',()=>{
 let fail=false;const m=new Map([[original,'ordinary']]);const storage={getItem:k=>m.get(k)??null,setItem:(k,v)=>{if(fail&&k===hybridPilotSaveKey)throw new DOMException('quota','QuotaExceededError');m.set(k,v)}};
 const session=createHybridPilotSession({storage});session.start(25);assert(session.save().ok);const old=m.get(hybridPilotSaveKey);
 assert(session.execute({type:'routine.advance',minutes:15}).ok);fail=true;
 const failed=session.save();assert.equal(failed.ok,false);assert.equal(failed.code,'PILOT_STORAGE_QUOTA_EXCEEDED');assert.match(session.view().storageWarning,/espacio/i);assert.equal(session.view().dirty,true);assert.equal(session.view().observation.minute,15);assert.equal(m.get(hybridPilotSaveKey),old);
 fail=false;assert(session.save().ok);assert.equal(createHybridPilotSession({storage}).view().observation.minute,15);assert.equal(m.get(original),'ordinary');
});
test('unknown numeric storage error code is not leaked as a domain code',()=>{
 const s=createHybridPilotSession({storage:{getItem:()=>null,setItem:()=>{throw Object.assign(new Error('device'),{code:123})}}});s.start(4);assert.equal(s.save().code,'PILOT_STORAGE_WRITE_FAILED');assert(s.view().dirty);
});
