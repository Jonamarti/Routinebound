import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mountHybridPilot} from '../web/ui/hybrid-pilot.mjs';
import {createHybridPilotSession,hybridPilotSaveKey} from '../web/application/hybrid-pilot-session.mjs';
import {createMinuteGame,executeMinuteCommand,loadMinuteGame,minuteDurations} from '../web/application/minute-engine.mjs';
import {createMinuteTemplateLibrary,minuteTemplatePrefix,hybridPilotTemplatePrefix} from '../web/application/routine-templates.mjs';

const weekOf=id=>Array.from({length:7},()=>Array(24).fill(id));
const ordinarySave='routinebound-minute-lab-v2',hourlySave='routinebound-v1';
const key=hybridPilotTemplatePrefix+'sample',ordinaryKey=minuteTemplatePrefix+'sample';
const sample={version:1,id:'sample',name:'Semana nueva',week:weekOf('water')};
const run=(s,c)=>{const r=executeMinuteCommand(s,c);assert(r.ok,r.code);return r.state;};
function fixture(minute=8635){
 let s=createMinuteGame({profile:'basic',walking:true,population:true,minute,week:weekOf('rest')});
 s=run(s,{type:'neighborhood.enable'});
 return run(s,{type:'npcSocial.configure',enabled:true});
}
function store(state=fixture()){
 let fail=false;
 const data=new Map([[hybridPilotSaveKey,JSON.stringify(state)],[key,JSON.stringify(sample)],
  [ordinaryKey,JSON.stringify({...sample,name:'Ordinaria',week:weekOf('sleep')})],
  [ordinarySave,'ordinary-sentinel'],[hourlySave,'hourly-sentinel']]);
 const reads=[],writes=[];
 const storage={get length(){return data.size},key:i=>[...data.keys()][i]??null,
  getItem(k){reads.push(k);return data.get(k)??null;},
  setItem(k,v){if(fail)throw Error('quota');writes.push(k);data.set(k,v);},
  removeItem(k){if(fail)throw Error('quota');writes.push(k);data.delete(k);}};
 return {data,reads,writes,storage,fail:value=>{fail=value;}};
}
function assertOrdinary(s){
 assert.equal(s.data.get(ordinarySave),'ordinary-sentinel');
 assert.equal(s.data.get(hourlySave),'hourly-sentinel');
 assert.equal(s.data.get(ordinaryKey),JSON.stringify({...sample,name:'Ordinaria',week:weekOf('sleep')}));
 assert(!s.reads.some(k=>k===ordinarySave||k===hourlySave||k.startsWith(minuteTemplatePrefix)));
 assert(!s.writes.some(k=>k===ordinarySave||k===hourlySave||k.startsWith(minuteTemplatePrefix)));
}
function mount(s,{confirm=()=>true,locks={request:async(_name,fn)=>fn()}}={}){
 const html=readFileSync(new URL('../web/hybrid-pilot.html',import.meta.url),'utf8');
 const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]);
 assert.equal(new Set(ids).size,ids.length);
 let focused;
 class Element{
  constructor(tag){this.tagName=tag;this.textContent='';this.children=[];this.attributes={};this.dataset={};this.value='';this.hidden=false;this.disabled=false;}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this.children=nodes;}
  setAttribute(k,v){this.attributes[k]=v;}
  focus(){focused=this;}
  querySelectorAll(selector){
   const tags=selector.split(',');
   const result=[];
   function visit(node){if(!(node instanceof Element))return;if(tags.includes(node.tagName))result.push(node);for(const child of node.children)visit(child);}
   for(const child of this.children)visit(child);
   return result;
  }
 }
 const nodes=Object.fromEntries(ids.map(id=>[id,new Element(id)]));
 for(const [id,n] of Object.entries({plus1:1,plus5:5,plus15:15,hour:60,day:1440}))nodes['p-'+id].dataset.advance=String(n);
 nodes['p-duration'].value='10';nodes['p-mode'].value='exclusive';
 let seq=0;const queue=new Map();
 const doc={getElementById:id=>nodes[id]??null,createElement:tag=>new Element(tag),get activeElement(){return focused;}};
 const win={localStorage:s.storage,navigator:{locks},confirm,addEventListener(){},setTimeout(fn){const id=++seq;queue.set(id,fn);return id;},clearTimeout:id=>queue.delete(id)};
 mountHybridPilot({doc,win});
 const p=id=>nodes['p-'+id],m=id=>nodes['m-'+id];
 function click(id){const n=p(id);assert(n&&!n.disabled,id);return n.onclick();}
 function rowButton(label,index=0){const row=m('template-list').children[index],button=row.children.find(x=>x.textContent===label);assert(button,label);button.onclick();return row;}
 function open(schedule=false){const row=rowButton(schedule?'Programar próximo lunes':'Aplicar ahora');
  return {row,confirm:row.children.find(x=>x.textContent===(schedule?'Confirmar programación':'Confirmar aplicación')),
   cancel:row.children.find(x=>x.textContent==='Cancelar')};}
 function submit(form){let prevented=false;const result=form.onsubmit({preventDefault(){prevented=true;}});assert(prevented);return result;}
 function drain(){let budget=500;while(queue.size){assert(budget-->0,'timer loop');const [id,fn]=queue.entries().next().value;queue.delete(id);fn();}}
 return {p,m,click,rowButton,open,submit,drain,focused:()=>focused};
}
const saved=s=>loadMinuteGame(s.data.get(hybridPilotSaveKey));
test('pilot namespace is isolated and JSON is portable without sharing an ID or active game',()=>{
 const s=store(),before=new Map(s.data);
 const pilot=createMinuteTemplateLibrary({storage:s.storage,catalog:minuteDurations,prefix:hybridPilotTemplatePrefix,newId:()=> 'imported'});
 assert.deepEqual(pilot.list().entries,[sample]);assertOrdinary(s);
 const json=pilot.exportJSON(sample);
 assert.deepEqual(Object.keys(JSON.parse(json)).sort(),['format','name','version','week']);
 const copy=pilot.importJSON(json);assert.equal(copy.id,'imported');assert.deepEqual(copy.week,sample.week);
 pilot.remove(sample);before.delete(key);before.set(hybridPilotTemplatePrefix+'imported',JSON.stringify(copy));
 assert.deepEqual(s.data,before);assertOrdinary(s);
 const ordinary=createMinuteTemplateLibrary({storage:s.storage,catalog:minuteDurations,newId:()=> 'transfer'});
 const normalCopy=ordinary.importJSON(json);assert.deepEqual(normalCopy.week,sample.week);
 assert.equal(s.data.get(minuteTemplatePrefix+'transfer'),JSON.stringify(normalCopy));
 assert.equal(s.data.get(hybridPilotTemplatePrefix+'imported'),JSON.stringify(copy));
});
test('preview is read-only and a replacement at identical facts cannot reuse old confirmation',()=>{
 const s=store(),p=createHybridPilotSession({storage:s.storage});p.start(4,{replace:true});assert(p.save().ok);
 const player=p.view().observation.player,cmd={type:'routine.scheduleWeek',name:sample.name,week:sample.week,
  expectedMinute:player.timeline.minute,expectedServedSlot:player.servedSlot,expectedWeek:player.week};
 const before=p.view(),bytes=new Map(s.data),writes=s.writes.length;
 const preview=p.previewRoutine(cmd);assert(preview.ok,preview.code);assert.equal(preview.at,8640);
 assert.deepEqual(p.view(),before);assert.deepEqual(s.data,bytes);assert.equal(s.writes.length,writes);
 assert(!Object.hasOwn(preview,'state'));assert(!Object.hasOwn(preview,'population'));
 p.start(4,{replace:true});
 const replacement=p.view();assert.deepEqual(replacement.observation,before.observation);
 assert.equal(p.confirmRoutine(preview).code,'ROUTINE_PREVIEW_STALE');assert.deepEqual(p.view(),replacement);
 assert.deepEqual(s.data,bytes);
 const second=p.previewRoutine(cmd);assert(second.ok);assert(p.execute({type:'initiative.configure',enabled:true}).ok);
 assert.equal(p.confirmRoutine(second).code,'ROUTINE_PREVIEW_STALE');assertOrdinary(s);
});
test('mounted pilot schedules, saves explicitly, reloads and activates the detached snapshot',async()=>{
 const s=store(),x=mount(s),before=new Map(s.data);
 assert.equal(x.m('template-list').children.length,1);assert.equal(x.m('template-list').children[0].children[0].textContent,sample.name);
 const no=x.open(true);assert(no.confirm);assert.equal(x.focused(),no.cancel);
 assert.match(no.row.children[0].textContent,/lunes 2030-01-07 a las 00:00/);
 no.cancel.onclick();assert.deepEqual(s.data,before);
 x.open(true).confirm.onclick();
 assert.deepEqual(s.data,before);assert.equal(s.writes.length,0);
 assert.match(x.m('template-status').textContent,/Pulsa Guardar prueba/);
 assert.match(x.p('routine-schedule-note').textContent,/Semana nueva.*2030-01-07/);
 assert.match(x.p('storage').textContent,/Cambios sin guardar/);
 await x.click('save');assert.deepEqual(s.writes,[hybridPilotSaveKey]);
 const queued=saved(s);assert.deepEqual(queued.week,weekOf('rest'));assert.equal(queued.timeline.minute,8635);
 assert.deepEqual(queued.routineSchedule.week,sample.week);
 const reloaded=mount(s);assert.match(reloaded.p('routine-schedule-note').textContent,/Semana nueva/);
 s.data.set(key,JSON.stringify({...sample,week:weekOf('sleep')}));
 reloaded.click('plus5');reloaded.drain();
 assert.equal(reloaded.p('clock').dataset.minute,'8640');assert(reloaded.p('routine-schedule-cancel').hidden);
 assert.match(reloaded.p('routine-schedule-note').textContent,/Se aplicó/);
 assert.deepEqual(saved(s),queued);
 await reloaded.click('save');const done=saved(s);
 assert.equal(done.timeline.minute,8640);assert.equal(done.routineSchedule,undefined);assert.deepEqual(done.week,sample.week);
 assertOrdinary(s);
});
test('immediate application keeps the previous checkpoint on save failure and can save on retry',async()=>{
 const s=store(),x=mount(s),before=new Map(s.data);
 x.open().confirm.onclick();
 assert.match(x.m('template-status').textContent,/Rutina aplicada a la prueba.*Guardar prueba/);
 assert.equal(x.p('clock').dataset.minute,'8635');assert.deepEqual(s.data,before);
 s.fail(true);await x.click('save');assert.deepEqual(s.data,before);
 assert.match(x.p('storage').textContent,/No se pudo guardar/);assert.match(x.p('storage').textContent,/Cambios sin guardar/);
 s.fail(false);await x.click('save');assert.deepEqual(saved(s).week,sample.week);
 assert.equal(saved(s).timeline.minute,8635);assert.equal(saved(s).routineSchedule,undefined);
 assert.equal(s.data.get(key),before.get(key));assertOrdinary(s);
});
test('pending cancellation requires consent and remains an explicit checkpoint',async()=>{
 const s=store();let consent=false;const x=mount(s,{confirm:()=>consent});
 x.open(true).confirm.onclick();await x.click('save');const queued=saved(s),before=new Map(s.data);
 x.click('routine-schedule-cancel');assert.deepEqual(s.data,before);assert(!x.p('routine-schedule-cancel').hidden);
 consent=true;x.click('routine-schedule-cancel');
 assert(x.p('routine-schedule-cancel').hidden);assert.equal(x.focused(),x.p('routine-schedule-note'));
 assert.match(x.m('template-status').textContent,/Programación cancelada.*Guardar prueba/);
 assert.deepEqual(saved(s),queued);
 await x.click('save');const after=saved(s);assert.equal(after.routineSchedule,undefined);
 assert.deepEqual(after.week,queued.week);assert.equal(after.timeline.minute,queued.timeline.minute);assertOrdinary(s);
});
test('changed template and running or intervening advance cannot silently confirm a preview',()=>{
 const s=store(),x=mount(s),original=new Map(s.data);
 const stale=x.open(true);s.data.set(key,JSON.stringify({...sample,name:'Cambiada'}));stale.confirm.onclick();
 assert.match(x.m('template-status').textContent,/ha cambiado/);assert.equal(s.writes.length,0);
 s.data.set(key,original.get(key));
 // The list now holds the changed snapshot; remount to read the current copy.
 const y=mount(s),p=y.open(true);
 y.click('plus1');p.confirm.onclick();
 assert.match(y.m('template-status').textContent,/Pausa el avance/);assert.equal(y.focused(),p.cancel);
 y.drain();p.confirm.onclick();
 assert.match(y.m('template-status').textContent,/cambió desde/);
 assert.deepEqual(s.data,original);assert.equal(s.writes.length,0);
 assert(y.p('routine-schedule-cancel').hidden);assertOrdinary(s);
});
test('mounted library capture and transfer only write experimental template keys',async()=>{
 const s=store(),x=mount(s);x.m('template-name').value='Capturada';await x.submit(x.m('template-form'));
 assert.equal(x.m('template-list').children.length,2);
 const captureKey=s.writes[0];assert(captureKey.startsWith(hybridPilotTemplatePrefix));
 assert.deepEqual(JSON.parse(s.data.get(captureKey)).week,weekOf('rest'));
 x.rowButton('Exportar JSON',0);
 const portable=JSON.parse(x.m('template-export-text').value);assert.equal(portable.name,'Capturada');
 assert.deepEqual(portable.week,weekOf('rest'));
 x.m('template-import-text').value=JSON.stringify({...portable,name:'Importada'});
 await x.submit(x.m('template-import-form'));assert.equal(x.m('template-list').children.length,3);
 assert(s.writes.every(k=>k.startsWith(hybridPilotTemplatePrefix)));
 assert.equal(saved(s).timeline.minute,8635);assert.deepEqual(saved(s).week,weekOf('rest'));assertOrdinary(s);
});


test('keyboard jump retains status focus without taking focus again after user moves it',()=>{
 const s=store(fixture(100)),x=mount(s);const b=x.p('plus5');b.focus();b.onclick({detail:0});
 assert.equal(x.focused(),x.p('status'));x.p('save').focus();x.drain();assert.equal(x.focused(),x.p('save'));assert.equal(x.p('clock').dataset.minute,'105');assertOrdinary(s);
});
test('pointer jump does not redirect focus to the keyboard status',()=>{
 const s=store(fixture(100)),x=mount(s);const b=x.p('plus5');b.focus();b.onclick({detail:1});
 assert.equal(x.focused(),b);x.drain();assert.equal(x.focused(),b);assert.equal(x.p('clock').dataset.minute,'105');assertOrdinary(s);
});

test('keyboard decisions return focus only when the chosen panel disappears; save remains explicit',async()=>{
 let state=createMinuteGame({profile:'full',walking:true,population:true,place:'park',minute:1200,week:weekOf('rest')});
 state=run(state,{type:'neighborhood.enable'});
 for(const actor of Object.values(state.population.actors)){actor.place='park';actor.mobility.position={node:'park'};actor.week=weekOf('social');}
 state=run(state,{type:'npcSocial.configure',enabled:true});
 const invitationStore=store(state),seed=createHybridPilotSession({storage:invitationStore.storage});
 assert(seed.execute({type:'initiative.configure',enabled:true}).ok);
 let invitation=seed.execute({type:'routine.advance',minutes:15});if(invitation.code!=='INVITATION_PENDING')invitation=seed.execute({type:'routine.advance',minutes:15});assert.equal(invitation.code,'INVITATION_PENDING');assert(seed.save().ok);
 const event=structuredClone(state);event.event='project';event.seen.push('project');
 const pending=[['event',event,'event.resolve'],['invitation',JSON.parse(invitationStore.data.get(hybridPilotSaveKey)),'initiative.respond']];
 for(const [panel,fixture,type] of pending)for(const accept of [true,false])for(const detail of [0,1]){
  const s=store(fixture),oracleStorage=store(fixture),oracle=createHybridPilotSession({storage:oracleStorage.storage});
  const x=mount(s),before=new Map(s.data),button=x.p(panel+'-'+(accept?'accept':'reject'));
  assert.equal(x.p(panel).hidden,false);assert.equal(button.disabled,false);
  button.focus();button.onclick({detail});
  assert.equal(x.p(panel).hidden,true);assert.equal(x.focused(),detail===0?x.p('status'):button);
  assert.deepEqual(s.data,before);assert.equal(s.writes.length,0);
  assert(oracle.execute({type,accept}).ok);assert(oracle.save().ok);await x.click('save');
  assert.equal(s.data.get(hybridPilotSaveKey),oracleStorage.data.get(hybridPilotSaveKey));assertOrdinary(s);
 }
});


test('guardado pendiente en interfaz no anuncia éxito ni escribe si el juego cambia',async()=>{
 const s=store(fixture(100)),before=s.data.get(hybridPilotSaveKey);let release;
 const locks={request(name,fn){assert.equal(name,hybridPilotSaveKey);return new Promise(resolve=>{release=()=>resolve(fn());});}};
 const x=mount(s,{locks});x.click('plus5');x.drain();const pending=x.click('save');
 assert(x.p('save').disabled);assert.match(x.p('save-timing').textContent,/pendiente/i);assert.equal(s.data.get(hybridPilotSaveKey),before);
 x.click('plus5');x.drain();release();await pending;
 assert(!x.p('save').disabled);assert.match(x.p('storage').textContent,/Cambios sin guardar/);assert.match(x.p('save-timing').textContent,/fallido/);assert.equal(s.data.get(hybridPilotSaveKey),before);assert.equal(x.p('clock').dataset.minute,'110');
});
test('sin bloqueo nativo el guardado de interfaz rechaza sin perder cambios',async()=>{
 const s=store(fixture(100)),before=s.data.get(hybridPilotSaveKey),x=mount(s,{locks:null});x.click('plus5');x.drain();await x.click('save');
 assert.equal(s.data.get(hybridPilotSaveKey),before);assert.match(x.p('storage').textContent,/No se puede garantizar/);assert.match(x.p('storage').textContent,/Cambios sin guardar/);assert.match(x.p('save-timing').textContent,/fallido/);
});

test('template mutations wait on a separate namespace lock and reject a stale selected copy',async()=>{
 const s=store(),before=s.data.get(hybridPilotSaveKey);let release,requests=0;
 const locks={request(name,fn){assert.equal(name,hybridPilotTemplatePrefix+'writer');requests++;return new Promise((resolve,reject)=>{release=()=>{try{resolve(fn());}catch(error){reject(error);}};});}};
 const x=mount(s,{locks});const row=x.rowButton('Renombrar'),editor=row.children[0];
 const input=editor.children[0].children.find(node=>node.tagName==='input');
 const save=editor.children.find(node=>node.textContent==='Guardar nombre');
 const cancel=editor.children.find(node=>node.textContent==='Cancelar');
 input.value='No debe sobrescribir';const pending=x.submit(editor);await Promise.resolve();
 assert.equal(requests,1);assert(save.disabled&&cancel.disabled&&input.disabled);
 assert.match(x.m('template-status').textContent,/Esperando/);
 x.submit(editor);cancel.onclick();assert.equal(requests,1);assert.equal(s.writes.length,0);
 const updated=JSON.stringify({...sample,name:'Gana otra pestaña'});s.data.set(key,updated);
 release();await pending;
 assert.equal(s.data.get(key),updated);assert.equal(s.data.get(hybridPilotSaveKey),before);
 assert.match(x.m('template-status').textContent,/ha cambiado/);assert.equal(s.writes.length,0);
 assertOrdinary(s);
});
test('template edits refuse when native lock is unavailable but export remains read-only',async()=>{
 const s=store(),before=new Map(s.data),x=mount(s,{locks:null});
 x.m('template-name').value='No guardar';await x.submit(x.m('template-form'));
 assert.match(x.m('template-status').textContent,/No se puede garantizar/);
 assert.equal(x.m('template-name').value,'No guardar');assert.deepEqual(s.data,before);
 x.rowButton('Exportar JSON');assert.equal(JSON.parse(x.m('template-export-text').value).name,sample.name);
 assert.deepEqual(s.data,before);assert.equal(s.writes.length,0);assertOrdinary(s);
});
