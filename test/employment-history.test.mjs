import test from 'node:test';
import assert from 'node:assert/strict';
import {createEmploymentHistory,employmentAt,recordEmploymentEvent} from '../web/domain/employment-history.mjs';

const event=(eventId,kind,minute,relationshipId,extra={})=>({actorId:'alex',eventId,kind,minute,relationshipId,...extra});
const hire=event('a','hire',20,'shop');
const transfer=event('b','transfer',40,'shop',{nextRelationshipId:'cafe'});
const separate=event('c','separate',60,'cafe');
const rehire=event('d','hire',80,'cafe');
const record=(...events)=>events.reduce((h,e)=>recordEmploymentEvent(h,e).history,createEmploymentHistory('alex'));
const resume=x=>JSON.parse(JSON.stringify(x));

test('employment is unknown before an explicit hire; transfers never produce unemployment',()=>{
 const h=resume(record(hire,transfer,separate,rehire));
 assert.deepEqual(employmentAt(h,19),{status:'unknown',sinceMinute:null,relationshipId:null});
 assert.deepEqual(employmentAt(h,20),{status:'employed',sinceMinute:20,relationshipId:'shop'});
 assert.deepEqual(employmentAt(h,39),{status:'employed',sinceMinute:20,relationshipId:'shop'});
 assert.deepEqual(employmentAt(h,40),{status:'employed',sinceMinute:40,relationshipId:'cafe'});
 assert.deepEqual(employmentAt(h,60),{status:'unemployed',sinceMinute:60,relationshipId:null});
 assert.deepEqual(employmentAt(h,79),{status:'unemployed',sinceMinute:60,relationshipId:null});
 assert.deepEqual(employmentAt(h,80),{status:'employed',sinceMinute:80,relationshipId:'cafe'});
 assert.equal(employmentAt(createEmploymentHistory('other'),800).status,'unknown');
});

test('same event replay is idempotent and reuse with different facts is rejected',()=>{
 const h=record(hire,transfer);
 const next=recordEmploymentEvent(h,hire);
 assert.equal(next.status,'already_recorded');
 assert.equal(next.history,h);
 assert.throws(()=>recordEmploymentEvent(h,{...hire,minute:24}),{code:'EMPLOYMENT_EVENT_ID_CONFLICT'});
 assert.equal(h.events.length,2);
});

test('rejects unobserved separation, cross-actor events, stale relationships and ambiguous minute order',()=>{
 assert.throws(()=>record(separate),{code:'EMPLOYMENT_RELATIONSHIP_MISMATCH'});
 assert.throws(()=>record(hire,{...transfer,actorId:'other'}),{code:'INVALID_EMPLOYMENT_EVENT'});
 assert.throws(()=>record(hire,{...separate,minute:20}),{code:'EMPLOYMENT_EVENTS_OUT_OF_ORDER'});
 assert.throws(()=>record(hire,transfer,{...separate,relationshipId:'shop'}),{code:'EMPLOYMENT_RELATIONSHIP_MISMATCH'});
 assert.throws(()=>record(hire,rehire),{code:'EMPLOYMENT_ALREADY_ACTIVE'});
 assert.throws(()=>record(hire,{...transfer,nextRelationshipId:'shop'}),{code:'INVALID_EMPLOYMENT_EVENT'});
 assert.throws(()=>record(hire,{...transfer,minute:-1}),{code:'INVALID_EMPLOYMENT_EVENT'});
});

test('restore rejects noncanonical, duplicate or out of order history even before its first event',()=>{
 const h=resume(record(hire,transfer));
 const duplicate={...h,events:[...h.events,{...h.events[1],minute:50}]};
 assert.throws(()=>employmentAt(duplicate,0),{code:'INVALID_EMPLOYMENT_HISTORY'});
 const reversed={...h,events:h.events.slice().reverse()};
 assert.throws(()=>employmentAt(reversed,0));
 assert.throws(()=>employmentAt({...h,events:[hire]},0),{code:'INVALID_EMPLOYMENT_HISTORY'});
});
