import test from 'node:test';
import assert from 'node:assert/strict';
import {detailedFixture,compactFixture,encodeCompactCheckpoint,decodeCompactCheckpoint,compareCompactRoutines,verifyCompactRoutineReplay} from '../scripts/compare-compact-routine.mjs';

test('compact kernel comparison uses independent workers and equal retained projection fingerprints',()=>{
 const r=compareCompactRoutines({npcs:4,minutes:120,pairs:1,repeats:1});
 assert.match(r.fingerprint,/^[a-f0-9]{64}$/);assert.equal(r.actors,4);assert.equal(r.pairs,1);
 assert(r.retainedProjectionBytes>0&&r.serializedStateBytes.compactMedian>0);
 assert(r.advanceRatioMedian>0&&r.cpuMs.ratioMedian>0&&r.peakRssKiB.ratioMedian>0);
 assert(r.compactMetrics.frontierDispatches>0);assert(r.agendaTemplates>0);
 assert.throws(()=>compareCompactRoutines({npcs:101}));
});
test('compact checkpoint restores shared templates and rejects missing, duplicate and invalid state without advancing',()=>{
 const input=compactFixture(detailedFixture(10)),raw=encodeCompactCheckpoint(input);
 const restored=decodeCompactCheckpoint(raw);
 assert.equal(encodeCompactCheckpoint(restored),raw);assert.notEqual(restored.pool,input.pool);
 const edit=fn=>{const s=JSON.parse(raw);fn(s);return JSON.stringify(s);};
 assert.throws(()=>decodeCompactCheckpoint(edit(s=>{s.templates[0].runs[0].fromHour=1;})));
 assert.throws(()=>decodeCompactCheckpoint(edit(s=>{s.templates.push(s.templates[0]);})));
 assert.throws(()=>decodeCompactCheckpoint(edit(s=>{s.residents[0].agendaId='missing';})));
 assert.throws(()=>decodeCompactCheckpoint(edit(s=>{s.residents[0].needs.health=-1;})));
 assert.throws(()=>decodeCompactCheckpoint(edit(s=>{s.residents.push(s.residents[0]);})));
 assert.equal(encodeCompactCheckpoint(input),raw);
});
test('compact routine daily replay compares all retained fields and conservation totals across independent reloads',()=>{
 const r=verifyCompactRoutineReplay({npcs:10,days:2});
 assert.equal(r.actorMinutes,28800);assert.equal(r.checkpoints.length,2);
 assert.equal(r.checkpoints[1].minute,2880);assert.equal(r.peakPending,10);
 assert(r.frontierDispatches>0&&r.paidMinutes>0&&r.walkedMeters>0);
 assert.match(r.traceFingerprint,/^[a-f0-9]{64}$/);
 assert.throws(()=>verifyCompactRoutineReplay({days:29}));
});
