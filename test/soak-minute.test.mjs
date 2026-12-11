import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {runMinuteSoak,verifySoakParity} from '../scripts/soak-minute.mjs';
import {benchmarkAdvance,benchmarkWorld} from '../scripts/benchmark-minute.mjs';
import {npcSocialHistories} from '../web/domain/npc-social-state.mjs';
const sorted=x=>Array.isArray(x)?x.map(sorted):x&&typeof x==='object'?
 Object.fromEntries(Object.keys(x).sort().map(k=>[k,sorted(x[k])])):x;
const fingerprint=x=>createHash('sha256').update(JSON.stringify(sorted(x))).digest('hex');
const script=fileURLToPath(new URL('../scripts/soak-minute.mjs',import.meta.url));
test('one-day soak matches the existing 25-NPC integrated benchmark, including actual social history',()=>{
 const initial=benchmarkWorld({npcs:25,social:true}),r=benchmarkAdvance(initial,1440);
 const a=runMinuteSoak({npcs:25,social:true,days:1});
 const c=a.checkpoints[0],histories=npcSocialHistories(r.state.npcSocial);
 assert.equal(c.stateFingerprint,fingerprint(r.state));
 assert.equal(c.saveBytes,Buffer.byteLength(JSON.stringify(r.state)));
 assert.equal(c.actors,26);assert.equal(c.actorMinutes,37440);
 assert.equal(c.completedSessions,histories.reduce((n,h)=>n+h.sessions,0));
 assert.equal(c.distinctPairs,histories.length);
 assert.equal(c.relationshipEdges,4+histories.length*2);
 assert.equal(c.receipts,r.receipts.length+Object.values(r.npcReports).reduce((n,p)=>n+p.receipts.length,0));
 assert.match(c.traceFingerprint,/^[a-f0-9]{64}$/);
 assert.equal(a.dailyObservations.length,1);assert.equal(c.memory,null);
});
test('seven-day social soak preserves state and ordered receipts across independently reloaded daily and weekly commands',()=>{
 const o={npcs:10,social:true,days:7};
 const daily=runMinuteSoak(o),weekly=runMinuteSoak({...o,chunkDays:7});
 assert.deepEqual(verifySoakParity(daily,weekly),[7]);
 assert.deepEqual(daily.checkpoints.map(c=>c.day),[1,7]);
 assert.equal(daily.dailyObservations.length,7);
 const last=daily.checkpoints.at(-1);
 assert.equal(last.actorMinutes,11*7*1440);assert(last.completedSessions>0);
 assert.equal(last.relationshipEdges,4+last.distinctPairs*2);
 assert(last.receipts>0);
});
test('non-social replay preserves the same economy and activity trace and creates no NPC relationship history',()=>{
 const o={npcs:10,social:false,days:2};
 const daily=runMinuteSoak(o),weekly=runMinuteSoak({...o,chunkDays:7});
 assert.deepEqual(verifySoakParity(daily,weekly),[2]);
 const c=daily.checkpoints.at(-1);
 assert.equal(c.completedSessions,0);assert.equal(c.distinctPairs,0);assert.equal(c.relationshipEdges,4);
 assert.equal(c.actorMinutes,11*2*1440);assert(c.paidMinutes>0);
 // A trace or state mismatch must fail even when final money and time agree.
 const forged=structuredClone(weekly);forged.checkpoints[0].traceFingerprint='invalid';
 assert.throws(()=>verifySoakParity(daily,forged),/Replay mismatch.*traceFingerprint/);
 const forgedState=structuredClone(weekly);forgedState.checkpoints[0].stateFingerprint='invalid';
 assert.throws(()=>verifySoakParity(daily,forgedState),/Replay mismatch.*stateFingerprint/);
});
test('isolated soak CLI reports a real memory sample and verifies both chunk cadences',()=>{
 const r=spawnSync(process.execPath,[script,'--days=1','--npcs=10','--social=off'],{encoding:'utf8',timeout:30000});
 assert.equal(r.status,0,r.stderr||r.stdout);
 const lines=r.stdout.trim().split('\n');
 const env=JSON.parse(lines.find(l=>l.startsWith('SOAK_ENV ')).slice('SOAK_ENV '.length));
 assert.equal(env.npcs,10);assert.equal(env.days,1);
 const records=lines.filter(l=>l.startsWith('SOAK_CHECKPOINT ')).map(l=>JSON.parse(l.slice('SOAK_CHECKPOINT '.length)));
 assert.deepEqual(records.map(c=>c.chunkDays),[1,7]);
 for(const c of records){
  assert(c.memory.heapUsedBytes>0);assert(c.memory.rssBytes>0);assert(c.memory.peakRssKiB>0);
  assert(c.advanceMs>=0);assert.equal(c.day,1);
 }
 const parity=JSON.parse(lines.find(l=>l.startsWith('SOAK_PARITY ')).slice('SOAK_PARITY '.length));
 assert.deepEqual(parity.verifiedDays,[1]);
 assert.equal(parity.stateFingerprint,records[0].stateFingerprint);
});
test('soak rejects unsupported populations, durations, chunk lengths and policy types',()=>{
 for(const bad of [{npcs:50},{days:0},{days:29},{chunkDays:8},{social:'yes'}])
  assert.throws(()=>runMinuteSoak(bad));
 const r=spawnSync(process.execPath,[script,'--days=29'],{encoding:'utf8',timeout:30000});
 assert.notEqual(r.status,0);
});
