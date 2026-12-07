import {domesticActions,hasPreparedMeal} from './domain/domestic.mjs';
import {world} from './world.mjs';
import {initial,activities,load,dayNames,dayIndex,plannedAt} from './engine.mjs';
import {executeCommand,createTraceBuffer} from './application/commands.mjs';
import {needKeys} from './domain/needs.mjs';
import {economyRules,canAfford,formatEuros} from './domain/economy.mjs';
const debugMode=new URLSearchParams(location.search).get('debug')==='1';
const saveKey=debugMode?'routinebound-debug-v1':'routinebound-v1';
const traces=createTraceBuffer();
let s=initial(),timer=null,editDay=dayIndex(0),saveWarning='',speed=1,refreshDebug=()=>{},commandWarning='';
try{const raw=localStorage.getItem(saveKey);if(raw)s=load(raw);editDay=dayIndex(s.hour)}catch{saveWarning='No se pudo cargar la partida anterior. No se sobrescribirá hasta que avances o guardes una rutina.'}
const $=id=>document.getElementById(id);
const views=['world','profile','contacts','routine','economy','journal','settings'];
let activeView='world',activeContact=null;
const needLabels={energy:'Energía',satiety:'Saciedad',hydration:'Hidratación',hygiene:'Higiene',health:'Salud',stress:'Estrés'};
const criticalNeed=k=>k==='stress'?s[k]>75:s[k]<25;
function showView(view){if(!views.includes(view))return;activeView=view;for(const id of views){$('view-'+id).hidden=id!==view;const tab=$('tab-'+id);if(id===view)tab.setAttribute('aria-current','page');else tab.removeAttribute('aria-current')}renderView()}
for(const view of views)$('tab-'+view).onclick=()=>showView(view);
const el=(tag,text,cls)=>{let n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n};
function btn(text,fn,disabled=false){let b=el('button',text);b.disabled=disabled;b.onclick=fn;return b}
function contactRelation(player,npc){return player.parents.includes(npc.id)?'Familia':player.friends.includes(npc.id)?'Amistad':'Conocido'}
function renderContacts(){
 const player=world.npcs.find(n=>n.id==='p'), known=world.npcs.filter(n=>player.parents.includes(n.id)||player.friends.includes(n.id));
 const selected=known.find(n=>n.id===activeContact);
 $('contacts').hidden=!!selected;$('contact-detail').hidden=!selected;
 if(!selected){
  // The reference fixture contains already known contacts, not a discovery system.
  // Build once when the list is shown; preserve focus while time advances.
  if(!$('contacts').children.length)for(const npc of known){
   const b=btn(npc.name,()=>{activeContact=npc.id;renderContacts();$('contact-back').focus()});
   b.id='contact-'+npc.id;b.className='contact-card';b.append(el('small',contactRelation(player,npc)));$('contacts').append(b)
  }
  return
 }
 const info=$('contact-info');info.replaceChildren(el('h3',selected.name),el('p',contactRelation(player,selected)),el('p',selected.age+' años · '+selected.job),el('p','Intereses, horarios y otros datos: todavía no disponibles en el prototipo.'));
}
$('contact-back').onclick=()=>{const id=activeContact;activeContact=null;renderContacts();$('contact-'+id)?.focus()};
function save(){try{localStorage.setItem(saveKey,JSON.stringify(s));saveWarning=''}catch{saveWarning='No se pudo guardar localmente.'}}
function pause(){if(timer){clearInterval(timer);timer=null}$('auto').textContent='Automático'}
function run(command,manual=true){if(manual)pause();const result=executeCommand(s,command);if(!result.ok){pause();commandWarning=result.code+(result.attemptedHour===null?'':' · hora '+result.attemptedHour);render();return result}commandWarning='';s=result.state;traces.append(result.trace);save();render();return result}
function render(){
 const date=new Date(Date.UTC(2030,0,1)+s.hour*3600000);
 let g=el('div','','stats');for(const [k,v] of [['Fecha',date.toISOString().slice(0,10)],['Hora',dayNames[dayIndex(s.hour)]+' '+String(s.hour%24).padStart(2,'0')+':00'],['Dinero',formatEuros(s.moneyCents)+' €'],['Próxima actividad',activities[plannedAt(s)].label]]){let n=el('div',k,'stat');n.append(el('strong',v));g.append(n)}$('stats').replaceChildren(g);
 const critical=needKeys.filter(criticalNeed).map(k=>needLabels[k]+': '+Math.round(s[k])+'%');
 const urgent=$('urgent'), urgentText=critical.length?'Atención · '+critical.join(' · '):'';urgent.hidden=!critical.length;if(urgent.textContent!==urgentText)urgent.textContent=urgentText;
 $('last').textContent=s.last?'Última acción: '+(activities[s.last.actual]??domesticActions[s.last.actual]).label+(s.last.detail?' · '+s.last.detail:''):'Tu historia comienza en casa.';
 $('warning').textContent=[saveWarning,commandWarning].filter(Boolean).join(' · ');
 $('event').replaceChildren();if(s.event){pause();let e=el('div',(s.event==='project'?'Sara propone un proyecto.':'Sesión especial de judo.')+' ¿Invertir '+formatEuros(economyRules.opportunityCost)+' €?','event');e.append(document.createElement('br'),btn('Aceptar',()=>run({type:'event.resolve',accept:true}),!canAfford(s.moneyCents,economyRules.opportunityCost)),btn('Rechazar',()=>run({type:'event.resolve',accept:false})));$('event').append(e)}
 $('hour').disabled=$('day').disabled=$('week').disabled=$('auto').disabled=!!s.event;
 renderView();refreshDebug();
}
function renderView(){
 const focused=document.activeElement?.id;
 if(activeView==='profile'){
 const player=world.npcs.find(n=>n.id==='p');
 $('player-profile').replaceChildren(el('p',player.name+' · '+player.age+' años · '+player.job),el('p','Familia: '+world.npcs.filter(n=>player.parents.includes(n.id)).map(n=>n.name).join(', ')),el('p','Intereses e historia personal: todavía no disponibles en el prototipo.'));
 $('needs').replaceChildren();for(const k of needKeys){const n=needLabels[k];let row=el('div',n+' '+Math.round(s[k])+'%','row'),p=document.createElement('progress');p.max=100;p.value=s[k];p.setAttribute('aria-label',n);if(criticalNeed(k))row.classList.add('critical');row.append(p);$('needs').append(row)}
 $('skills').replaceChildren();for(const [k,n] of Object.entries({coding:'Programación',judo:'Judo',social:'Social'})){let row=el('div',n+' '+s.skills[k].toFixed(1),'row'),p=document.createElement('progress');p.max=100;p.value=s.skills[k];p.setAttribute('aria-label',n);row.append(p);$('skills').append(row)}

 }else if(activeView==='world'){
 let map=el('div','','map');for(const p of world.places){let b=btn(p.icon+' '+p.name,()=>run({type:'move',id:p.id}),!!s.event);b.id='place-'+p.id;b.style.left=p.x+'%';b.style.top=p.y+'%';if(p.id===s.place)b.className='current';map.append(b)}$('map').replaceChildren(map);
 let loc=world.places.find(p=>p.id===s.place);$('location').replaceChildren(el('p',loc.description));if(loc.rooms){let r=el('div','','rooms');for(const name of loc.rooms)r.append(el('span',name));$('location').append(r)}
 $('actions').replaceChildren();for(const [id,a] of Object.entries(activities))if(id!=='travel'&&(!a.place||a.place===s.place)){const realMeal=id==='eat'&&s.domestic!==null;const b=btn(a.label+(realMeal?' · ración preparada':a.costCents?' · '+formatEuros(a.costCents)+' €':''),()=>run({type:'activity',id}),!!s.event||(realMeal?!hasPreparedMeal(s.domestic,s.hour):!canAfford(s.moneyCents,a.costCents??'0')));b.id='action-'+id;$('actions').append(b)}

 }else if(activeView==='routine'){
 const today=dayIndex(s.hour), slots=s.week[today], blocks=[];
 for(let i=0;i<24;i++){const last=blocks.at(-1);if(last?.id===slots[i])last.end=i+1;else blocks.push({id:slots[i],start:i,end:i+1})}
 const hour=h=>String(h).padStart(2,'0')+':00';
 $('routine-summary').textContent='Hoy · '+dayNames[today]+' · Próxima actividad: '+activities[plannedAt(s)].label;
 $('agenda').replaceChildren(...blocks.map(b=>el('li',hour(b.start)+'–'+hour(b.end)+' · '+activities[b.id].label,b.start<=s.hour%24&&s.hour%24<b.end?'current-slot':'')));
 $('days').replaceChildren();dayNames.forEach((name,i)=>{let b=btn(name,()=>{pause();editDay=i;render()});b.id='routine-day-'+i;b.setAttribute('aria-pressed',String(i===editDay));if(i===editDay)b.className='selected';$('days').append(b)});
 $('routine').replaceChildren();s.week[editDay].forEach((a,i)=>{let r=el('label',String(i).padStart(2,'0')+':00','row'),sel=document.createElement('select');if(editDay===dayIndex(s.hour)&&i===s.hour%24)r.classList.add('current-slot');for(const [id,v] of Object.entries(activities)){let o=el('option',v.label);o.value=id;sel.append(o)}sel.id='routine-slot-'+i;sel.value=a;sel.onfocus=pause;sel.onchange=()=>run({type:'routine.set',day:editDay,hour:i,id:sel.value});r.append(sel);$('routine').append(r)});
 }else if(activeView==='contacts')renderContacts();
 else if(activeView==='economy')$('economy-info').replaceChildren(el('p','Saldo disponible: '+formatEuros(s.moneyCents)+' €'),el('p','Ingreso por hora de trabajo: '+formatEuros(activities.work.incomeCents)+' €'),el('p',(s.domestic!==null?'Comida de la despensa (laboratorio)':'Comida: '+formatEuros(activities.eat.costCents)+' €')+' · Gastos diarios de vivienda y servicios: '+formatEuros(economyRules.dailyHousing)+' €'),el('p','Inventario y presupuesto detallado: pendientes.'));
 else if(activeView==='journal')$('log').replaceChildren(...s.log.map(t=>el('div',t,'log')));
 const target=focused&&$(focused);if(target&&target!==document.activeElement&&!target.disabled&&$('view-'+activeView).contains(target))target.focus({preventScroll:true});
}
$('hour').onclick=()=>run({type:'advance',hours:1});$('day').onclick=()=>run({type:'advance',hours:24});$('week').onclick=()=>run({type:'advance',hours:168});
$('auto').onclick=()=>{if(timer)pause();else{timer=setInterval(()=>run({type:'advance',hours:1},false),Math.max(16,600/speed));$('auto').textContent='Pausar'}};
$('copydays').onclick=()=>{pause();if(confirm('¿Copiar este día a los cinco días laborables?')){run({type:'routine.copyWorkdays',day:editDay})}};
$('defaultdays').onclick=()=>{pause();if(confirm('¿Restaurar las rutinas semanales predeterminadas?')){run({type:'routine.restore'})}};
$('reset').onclick=()=>{pause();if(confirm('¿Reiniciar partida?')){editDay=dayIndex(0);activeContact=null;s=initial();traces.clear();commandWarning='';save();render()}};render();

if(debugMode){const {mountDebug}=await import('./debug/ui.mjs');refreshDebug=mountDebug({getState:()=>s,commit:next=>{pause();s=next;save();render()},getTrace:()=>traces.read(),appendTrace:records=>traces.append(records),pause,setSpeed:n=>{speed=n},loadNormal:()=>{const raw=localStorage.getItem('routinebound-v1');if(!raw)throw Error('No hay partida normal guardada');const next=load(raw);s=next;traces.clear();save();render()}});document.body.classList.add('debug-mode');}
