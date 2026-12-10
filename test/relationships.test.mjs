import test from 'node:test';
import assert from 'node:assert/strict';
import {MINUTES_PER_DAY,MAX_MINUTE} from '../web/domain/clock.mjs';
import {createRelationshipStore,validateRelationshipStore,projectRelationship,recordRelationshipContact,relationshipKey,relationshipView,dailyContactCap} from '../web/domain/relationships.mjs';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame} from '../web/application/minute-engine.mjs';
import {playerRelationship} from '../web/application/world-relationships.mjs';
const DAY=MINUTES_PER_DAY,key=relationshipKey;
const pair=(id='b',kind='friend',initial=6500)=>[
 {from:'a',to:id,kind,response:'steady',closeness:initial,trust:6800},
 {from:id,to:'a',kind,response:'reserved',closeness:initial,trust:6000}
];
const game=(options={})=>createMinuteGame({profile:'learning',walking:true,population:true,minute:1140,week:Array.from({length:7},()=>Array(24).fill('rest')),...options});
const run=(s,command)=>{const r=executeMinuteCommand(s,command);assert.ok(r.ok,r.code+': '+r.error);return r;};
const reject=(state,command,code)=>{const r=executeMinuteCommand(state,command);assert.equal(r.ok,false);assert.equal(r.code,code);assert.equal(r.state,state);};
const talk=(s,npcId='m',duration=5)=>run(s,{type:'encounter.start',npcId,duration}).state;
const advance=(s,minutes)=>run(s,{type:'advance',minutes});
const auto=(s,minutes)=>run(s,{type:'routine.advance',minutes});
test('directional bonds project analytically without writing the clock or erasing identity and trust',()=>{
 const s=createRelationshipStore(0,[...pair('b','friend'),...pair('c','family',7800)]),before=structuredClone(s);
 assert.equal(projectRelationship(s.edges[key('a','b')],42*DAY).closeness,4000);
 assert.equal(projectRelationship(s.edges[key('a','c')],90*DAY).closeness,6400);
 assert.equal(projectRelationship(s.edges[key('a','b')],MAX_MINUTE).closeness,1500);
 assert.equal(projectRelationship(s.edges[key('a','c')],MAX_MINUTE).closeness,5000);
 assert.equal(projectRelationship(s.edges[key('a','b')],MAX_MINUTE).trust,6800);
 assert.equal(relationshipView(s,'a','b',MAX_MINUTE).category,'Contacto conocido');
 assert.equal(relationshipView(s,'a','c',MAX_MINUTE).category,'Familia');
 assert.equal(relationshipView(s,'a','missing',0),null);
 assert.deepEqual(s,before);assert.ok(validateRelationshipStore(s,MAX_MINUTE));
});
test('contact affects both directions independently with distinct receptivity and no fabricated equality',()=>{
 const s=createRelationshipStore(0,pair()),r=recordRelationshipContact(s,'a','b',0,10);
 assert.equal(s.edges[key('a','b')].closeness,6500);
 // Ten minutes also decay the original bond by one basis point.
 assert.equal(r.edges[key('a','b')].closeness,6659);
 assert.equal(r.edges[key('b','a')].closeness,6619);
 assert.equal(r.edges[key('a','b')].trust,6880);
 assert.equal(r.edges[key('b','a')].trust,6040);
 assert.equal(r.edges[key('a','b')].creditedMinutes,10);
 assert.equal(r.edges[key('a','b')].anchorMinute,10);
 assert.ok(validateRelationshipStore(r,10));
 assert.equal(recordRelationshipContact(r,'a','b',10,10),r);
 assert.throws(()=>recordRelationshipContact(r,'a','b',9,11),{code:'RELATIONSHIP_OVERLAP'});
});
test('diminishing gains and daily cap prevent repeated conversations refreshing scores indefinitely',()=>{
 let s=createRelationshipStore(0,pair());
 s=recordRelationshipContact(s,'a','b',0,10);
 const first=s.edges[key('a','b')].closeness;
 s=recordRelationshipContact(s,'a','b',10,20);
 const second=s.edges[key('a','b')].closeness;
 s=recordRelationshipContact(s,'a','b',20,30);
 const third=s.edges[key('a','b')].closeness;
 assert.equal(first-6500,159);
 assert.ok(second-first<=80&&second-first>=79);
 assert.ok(third-second<=40&&third-second>=39);
 assert.equal(s.edges[key('a','b')].creditedMinutes,dailyContactCap);
 const after=recordRelationshipContact(s,'a','b',31,120);
 assert.deepEqual(after,s);
 assert.equal(after.edges[key('a','b')].anchorMinute,30);
 const combined=recordRelationshipContact(createRelationshipStore(0,pair()),'a','b',0,120);
 assert.equal(combined.edges[key('a','b')].anchorMinute,30);
 assert.ok(Math.abs(combined.edges[key('a','b')].closeness-third)<=2);
});
test('calendar midnight attributes actual minutes to the correct day and restores a fresh daily cap',()=>{
 const s=createRelationshipStore(DAY-30,pair());
 const first=recordRelationshipContact(s,'a','b',DAY-30,DAY);
 assert.equal(first.edges[key('a','b')].contactDay,0);
 assert.equal(first.edges[key('a','b')].creditedMinutes,30);
 assert.ok(validateRelationshipStore(first,DAY));
 const second=recordRelationshipContact(first,'a','b',DAY,DAY+5);
 assert.equal(second.edges[key('a','b')].contactDay,1);
 assert.equal(second.edges[key('a','b')].creditedMinutes,5);
 assert.ok(second.edges[key('a','b')].trust>first.edges[key('a','b')].trust);
 const cross=recordRelationshipContact(createRelationshipStore(DAY-5,pair()),'a','b',DAY-5,DAY+5);
 assert.equal(cross.edges[key('a','b')].contactDay,1);
 assert.equal(cross.edges[key('a','b')].creditedMinutes,5);
 assert.ok(validateRelationshipStore(cross,DAY+5));
});
test('reunion recovers some closeness after prolonged absence without removing residual or overfilling scores',()=>{
 let s=createRelationshipStore(0,pair());
 const before=projectRelationship(s.edges[key('a','b')],100*DAY);
 const r=recordRelationshipContact(s,'a','b',100*DAY,100*DAY+15);
 assert.ok(projectRelationship(r.edges[key('a','b')],100*DAY+15).closeness>before.closeness);
 assert.ok(r.edges[key('a','b')].closeness<6500);
 assert.equal(before.trust,6800);
 s=createRelationshipStore(0,pair('b','friend',9999));
 for(let d=0;d<120;d++)s=recordRelationshipContact(s,'a','b',d*DAY,d*DAY+30);
 assert.ok(validateRelationshipStore(s,120*DAY));
 for(const e of Object.values(s.edges)){assert.ok(e.closeness<=10000);assert.ok(e.trust<=10000);}
});
test('sparse fixture of 20 frequent and 200 occasional contacts preserves all identities with different closeness',t=>{
 const frequent=Array.from({length:20},(_,i)=>'regular-'+i),occasional=Array.from({length:200},(_,i)=>'occasional-'+i);
 const ids=[...frequent,...occasional];let s=createRelationshipStore(0,ids.flatMap(id=>pair(id)));
 // 20 ten-minute conversations per day = 200 minutes. Occasional
 // contacts get five minutes once across 56 days, at distinct times.
 for(let d=0;d<56;d++){
  for(let i=0;i<frequent.length;i++)s=recordRelationshipContact(s,'a',frequent[i],d*DAY+i*10,d*DAY+i*10+10);
  for(let i=d;i<occasional.length;i+=56){
   const start=d*DAY+200+Math.floor(i/56)*5;
   s=recordRelationshipContact(s,'a',occasional[i],start,start+5);
  }
 }
 const minute=56*DAY,average=group=>group.reduce((n,id)=>n+projectRelationship(s.edges[key('a',id)],minute).closeness,0)/group.length/100;
 const a=average(frequent),b=average(occasional);
 assert.ok(a>b+20);assert.equal(Object.keys(s.edges).length,440);assert.ok(validateRelationshipStore(s,minute));
 assert.ok(occasional.every(id=>relationshipView(s,'a',id,minute)!==null));
 t.diagnostic(JSON.stringify({contacts:220,edges:440,frequentMean:a,occasionalMean:b}));
});
test('invalid sparse graph identifiers, profiles, scores and future anchors reject',()=>{
 assert.throws(()=>createRelationshipStore(0,[...pair(),...pair()]),{code:'DUPLICATE_RELATIONSHIP'});
 assert.throws(()=>relationshipKey('a','a'),{code:'INVALID_RELATIONSHIP_ID'});
 const s=createRelationshipStore(0,pair());
 for(const mutate of [
  x=>x.edges[key('a','b')].closeness=10001,
  x=>x.edges[key('a','b')].trust=-1,
  x=>x.edges[key('a','b')].response='invented',
  x=>x.edges[key('a','b')].anchorMinute=1,
  x=>x.edges[key('a','b')].creditedMinutes=31,
  x=>x.edges[key('a','b')].to='other'
 ]){
  const copy=structuredClone(s);mutate(copy);assert.throws(()=>validateRelationshipStore(copy,0,new Set(['a','b'])));
 }
});
test('new population seeds only four existing edges; explicit legacy upgrade preserves all old history and time',()=>{
 const s=game(),before=structuredClone(s);
 assert.equal(Object.keys(s.relationships.edges).length,4);
 assert.equal(s.relationships.startedAt,1140);
 assert.deepEqual(playerRelationship(s,'m'),{closeness:78,trust:82,category:'Familia cercana',trend:'Vínculo estable'});
 assert.equal(playerRelationship(s,'f').closeness,65);
 assert.equal(playerRelationship(s,'missing'),null);
 reject(s,{type:'relationships.enable'},'RELATIONSHIPS_ALREADY_ENABLED');
 reject(createMinuteGame({walking:true}),{type:'relationships.enable'},'POPULATION_DISABLED');
 const legacy=structuredClone(s);delete legacy.relationships;
 const contacted=advance(talk(loadMinuteGame(JSON.stringify(legacy)),'m',5),5).state;
 assert.equal(contacted.relationships,undefined);
 const upgraded=run(contacted,{type:'relationships.enable'});
 assert.equal(upgraded.elapsed,0);assert.equal(upgraded.state.relationships.startedAt,1145);
 assert.equal(upgraded.state.moneyCents,contacted.moneyCents);
 assert.deepEqual(upgraded.state.encounters,contacted.encounters);
 assert.equal(playerRelationship(upgraded.state,'m').closeness,78);
 assert.deepEqual(s,before);
});
test('actual conversation completion changes only the relevant directional pair at the exact end boundary',()=>{
 const s=game(),a=talk(s,'m',15),part=advance(a,4);
 assert.deepEqual(a.relationships,s.relationships);assert.deepEqual(part.state.relationships,s.relationships);
 const r=auto(loadMinuteGame(JSON.stringify(part.state)),60);
 const expected=recordRelationshipContact(s.relationships,'p','m',1140,1155);
 assert.deepEqual(r.state.relationships,expected);
 assert.equal(r.state.timeline.minute,1204);assert.equal(r.state.encounters.history.m.minutes,15);
 assert.deepEqual(r.state.relationships.edges[key('p','f')],s.relationships.edges[key('p','f')]);
 assert.equal(r.state.relationships.edges[key('m','p')].anchorMinute,1155);
 assert.ok(r.state.relationships.edges[key('m','p')].closeness>s.relationships.edges[key('m','p')].closeness);
 assert.equal(r.state.relationships.edges[key('p','m')].anchorMinute,1155);
});
test('zero cancellation does not award contact; partial cancellation updates exactly positive minutes once',()=>{
 const s=game(),a=talk(s,'m',10);
 const immediate=run(a,{type:'encounter.cancel'}).state;
 assert.deepEqual(immediate.relationships,s.relationships);
 const part=advance(a,3).state;
 const done=run(part,{type:'activity.cancel'}).state;
 assert.deepEqual(done.relationships,recordRelationshipContact(s.relationships,'p','m',1140,1143));
 assert.equal(done.encounters.history.m.minutes,3);
 reject(done,{type:'encounter.cancel'},'NO_ENCOUNTER');
 assert.deepEqual(loadMinuteGame(JSON.stringify(done)),done);
});
test('one-minute reloads and batched routine advance yield exactly the same contact anchor and projections',()=>{
 const s=talk(game(),'m',15),whole=auto(s,90);
 let current=s;
 for(let i=0;i<90;i++)current=loadMinuteGame(JSON.stringify(auto(current,1).state));
 assert.deepEqual(current,whole.state);
 assert.deepEqual(playerRelationship(current,'m'),playerRelationship(whole.state,'m'));
 assert.equal(current.relationships.edges[key('p','m')].anchorMinute,1155);
});
test('time alone does not write relationship anchors; projected absence is visible even when remote',()=>{
 const s=game(),start=playerRelationship(s,'f');
 const r=auto(s,10080);
 assert.deepEqual(r.state.relationships,s.relationships);
 assert.ok(playerRelationship(r.state,'f').closeness<start.closeness);
 assert.equal(playerRelationship(r.state,'f').trust,start.trust);
 const before=structuredClone(r.state);
 for(let i=0;i<100;i++)playerRelationship(r.state,'f');
 assert.deepEqual(r.state,before);
});
test('world save validation rejects unknown edges, mismatched reciprocal anchors and fabricated scoring before contact',()=>{
 const s=game();
 for(const mutate of [
  x=>delete x.relationships.edges[key('p','f')],
  x=>x.relationships.edges[key('p','f')].kind='family',
  x=>x.relationships.edges[key('p','f')].closeness=9000,
  x=>x.relationships.startedAt=1141,
  x=>x.population.actors.m.relationships=structuredClone(x.relationships)
 ]){
  const copy=structuredClone(s);mutate(copy);assert.throws(()=>loadMinuteGame(JSON.stringify(copy)));
 }
 const done=advance(talk(s,'m',5),5).state;
 for(const mutate of [
  x=>x.relationships.edges[key('p','m')].creditedMinutes=4,
  x=>delete x.encounters.history.m,
  x=>x.relationships.edges[key('p','m')].anchorMinute=1144
 ]){
  const copy=structuredClone(done);mutate(copy);assert.throws(()=>loadMinuteGame(JSON.stringify(copy)));
 }
});
