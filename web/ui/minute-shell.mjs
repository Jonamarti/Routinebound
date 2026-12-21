// Shared map camera and gesture primitives; view/navigation state never
// mutates the simulated world. Travel is still an explicit engine command.
import {world} from '../world.mjs';
import {districtPlaces,buildingAtPlace,districtPlaceCapacity} from '../domain/district.mjs';
import {localNpcContacts} from '../application/npc-perception.mjs';
import {playerRelationship} from '../application/world-relationships.mjs';
import {npcSocialSessions} from '../domain/npc-social-state.mjs';
import {playerKnowledge,isStranger} from '../domain/npc-identities.mjs';
import {activePopulationIds} from '../application/minute-population.mjs';
import {currentWalkingPosition,walkingCoordinates,walkingProgress,walkingRouteGeometry,currentBicyclePosition,currentCarPosition} from '../domain/walking.mjs';
import {busRules} from '../domain/bus-service.mjs';
import {carFuelRequired,microlitresPerLitre} from '../domain/car.mjs';
import {clockParts,MAX_MINUTE} from '../domain/clock.mjs';
import {dayNames} from '../domain/routines.mjs';
import {initialCamera,zoomCamera,panCamera,centerCamera,cameraTransform} from './map-camera.mjs';
import {mountMapGestures} from './map-gestures.mjs';

export const minuteViews=Object.freeze(['world','profile','contacts','routine','economy','journal','settings']);
export function mountMinuteShell({doc,getState,render,getAvailability=()=>({availableMinutes:0,code:'POPULATION_DISABLED'}),isBusy=()=>false,onTalk=()=>{}}){
 const $=id=>doc.getElementById('m-'+id);
 const el=(tag,txt='')=>{const n=doc.createElement(tag);n.textContent=txt;return n;};
 const scene=$('map-scene'),frame=$('map'),markers=new Map();
 const walker=el('span');walker.id='m-walker';walker.className='walking-marker';walker.hidden=true;walker.setAttribute('aria-label','Posición del personaje');scene.append(walker);
 const bicycle=el('span','🚲');bicycle.id='m-bicycle-marker';bicycle.className='bicycle-marker';bicycle.hidden=true;bicycle.setAttribute('aria-label','Bicicleta aparcada');scene.append(bicycle);
 const car=el('span','🚗');car.id='m-car-marker';car.className='car-marker';car.hidden=true;car.setAttribute('aria-label','Coche estacionado');scene.append(car);
 let camera=initialCamera(),view='world',contact=null,contactOrigin='contacts',nearbySignature=null;
 const player=world.npcs.find(n=>n.id==='p');
 const contacts=world.npcs.filter(n=>player.parents.includes(n.id)||player.friends.includes(n.id));
 const relation=n=>player.parents.includes(n.id)?'Familia':player.friends.includes(n.id)?'Amistad':'Conocido';
 let contactListScroll=null;
 const knownContacts=state=>[...contacts.map(n=>playerKnowledge(state,n.id)),...activePopulationIds(state.population).filter(isStranger).map(id=>playerKnowledge(state,id)).filter(Boolean)];
 const npcMarkers=new Map();
 function ensureNpcMarker(id){
  if(npcMarkers.has(id))return;
  const marker=el('span');marker.id='m-npc-'+id;marker.className='npc-marker';marker.hidden=true;scene.append(marker);npcMarkers.set(id,marker);
 }
 for(const n of contacts)ensureNpcMarker(n.id);
 function showView(id){
  if(!minuteViews.includes(id))return;
  if(id!=='contacts')contactListScroll=null;
  view=id;
  for(const name of minuteViews){
   $('view-'+name).hidden=name!==id;
   if(name===id)$('tab-'+name).setAttribute('aria-current','page');
   else $('tab-'+name).removeAttribute('aria-current');
  }
 }
 for(const id of minuteViews)$('tab-'+id).onclick=()=>showView(id);
 $('view-agenda').onclick=()=>{showView('routine');$('tab-routine').focus();};
 function updateCamera(){
  scene.style.transform=cameraTransform(camera);frame.setAttribute('data-detail',camera.zoom>=2?'near':'district');
  $('map-zoom').textContent=Math.round(camera.zoom*100)+' %';
  $('map-plus').disabled=camera.zoom>=3;$('map-minus').disabled=camera.zoom<=1;
  for(const id of ['map-up','map-down','map-left','map-right'])$(id).disabled=camera.zoom===1;
  for(const p of districtPlaces){const marker=markers.get(p.id);marker.style.transform='translate(-50%, -50%) scale('+1/camera.zoom+')';
   if(p.shortLabel)marker.textContent=p.icon+' '+(camera.zoom<2?p.shortLabel:p.name);
  }
  walker.style.transform='translate(-50%, -50%) scale('+1/camera.zoom+')';
  bicycle.style.transform='translate(-50%, -145%) scale('+1/camera.zoom+')';
  car.style.transform='translate(65%, -145%) scale('+1/camera.zoom+')';
  for(const marker of npcMarkers.values())marker.style.transform='translate(-50%, 55%) scale('+1/camera.zoom+')';
 }
 for(const p of districtPlaces){
  const n=el('button',p.icon+' '+(p.shortLabel??p.name)+(busRules.stops.includes(p.id)?' · L1':''));n.id='m-place-'+p.id;n.style.left=p.x+'%';n.style.top=p.y+'%';
  n.onclick=()=>{$('destination').value=p.id;render();};scene.append(n);markers.set(p.id,n);
 }
 $('map-plus').onclick=()=>{camera=zoomCamera(camera,.5);updateCamera();};
 $('map-minus').onclick=()=>{camera=zoomCamera(camera,-.5);updateCamera();};
 $('map-center').onclick=()=>{const state=getState(),position=state.mobility?walkingCoordinates(currentWalkingPosition(state)):districtPlaces.find(p=>p.id===state.place);camera=centerCamera(camera,position);updateCamera();};
 for(const [id,dx,dy] of [['map-up',0,20],['map-down',0,-20],['map-left',20,0],['map-right',-20,0]])
  $(id).onclick=()=>{camera=panCamera(camera,dx,dy);updateCamera();};
 mountMapGestures(frame,{surface:scene,getCamera:()=>camera,setCamera:c=>{camera=c;updateCamera();}});
 const encounterMessages={SECONDARY_INCOMPATIBLE:'Necesitas una actividad principal compatible en este lugar.',SECONDARY_BUSY:'Ya hay una acción secundaria en curso.',POPULATION_DISABLED:'Activa primero la población autónoma.',NPC_NOT_NEARBY:'Debéis coincidir físicamente.',NPC_IN_TRANSIT:'Está en tránsito; conversa cuando coincidáis en un lugar.',NPC_BUSY:'Ahora no está disponible.',NPC_NO_TIME:'No hay tiempo suficiente antes de otra actividad.',ACTIVITY_BUSY:'Termina tu actividad antes de conversar.',ENCOUNTER_BUSY:'Ya hay una conversación en curso.',EVENT_PENDING:'Resuelve la decisión pendiente.'};
 const contactButtons=new Map(),contactSearch=$('contact-search'),contactFilter=$('contact-filter'),noContacts=$('contact-no-matches');
 const searchText=value=>String(value??'').trim().normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('es');
 function filterPublicContacts(list){
  if(!contactSearch)return;
  const query=searchText(contactSearch.value);
  let matches=0;
  for(const n of list){
   const b=contactButtons.get(n.id),shown=!query||searchText(n.name).includes(query);
   if(b)b.hidden=!shown;
   if(shown)matches++;
  }
  noContacts.hidden=!query||matches>0;
 }
 if(contactSearch)contactSearch.oninput=()=>filterPublicContacts(knownContacts(getState()));
 function refreshContactButtons(list){
  if(list.length===contactButtons.size&&list.every(n=>contactButtons.has(n.id)))return;
  contactButtons.clear();$('contacts').replaceChildren();
  for(const n of list){
   const b=el('button',n.name);b.id='m-contact-'+n.id;b.className='contact-card';b.append(el('small',relation(n)));
   b.onclick=()=>openContact(n.id,'contacts');$('contacts').append(b);contactButtons.set(n.id,b);
  }
 }
 function renderContact(){
  const state=getState(),list=knownContacts(state),local=localNpcContacts(state);
  refreshContactButtons(list);filterPublicContacts(list);
  const known=list.find(p=>p.id===contact),observed=local.find(p=>p.id===contact);
  // An unidentified person has no remote profile. Leaving perception
  // removes their temporary detail, rather than tracking them by ID.
  const n=known??(observed?{id:observed.id,name:observed.name}:null);
  const previous=contact,lostDetail=!!contact&&!n&&view==='contacts'&&$('contact-detail').contains(doc.activeElement);
  if(!n)contact=null;
  $('contacts').hidden=!!n;$('contact-detail').hidden=!n;if(contactFilter)contactFilter.hidden=!!n;
  const snapshot=state,views=list.map(person=>playerRelationship(snapshot,person.id)).filter(Boolean);
  $('relationships-summary').textContent=views.length?'Tus vínculos · '+views.length+' contactos · '+views.filter(v=>v.category.endsWith('cercana')).length+' cercanos · '+views.filter(v=>v.category==='Amistad'||v.category==='Familia').length+' familia/amistad · '+views.filter(v=>v.category==='Contacto conocido').length+' conocidos.':snapshot.population?'Relaciones dinámicas aún no activadas.':'Contactos conocidos.';
  if(!n){if(lostDetail)returnFocus(previous,contactOrigin);$('talk-start').disabled=true;$('talk-mode').disabled=true;$('contact-info').replaceChildren();$('talk-status').textContent='';return;}
  const near=!!observed,history=state.encounters?.history[n.id];
  $('contact-info').replaceChildren(el('h3',n.name),el('p',known?relation(n):'Persona desconocida'));
  if(!isStranger(n.id))$('contact-info').append(el('p',n.age+' años · '+n.job));
  else if(!known)$('contact-info').append(el('p','Todavía no sabes su nombre. Puedes presentarte si está disponible.'));
  else{
   $('contact-info').append(el('p',n.job?'Ocupación: '+n.job:'Ocupación aún desconocida.'));
   $('contact-info').append(el('p',n.interest?'Interés: '+n.interest:'Intereses aún desconocidos.'));
  }
  $('contact-info').append(el('p',!state.population?'Horarios e intereses: aún no simulados.':near?'Está cerca de ti.':'No sabes dónde está ahora.'));
  if(state.population){
   if(history){
    const p=clockParts(history.lastMinute),pad=v=>String(v).padStart(2,'0');
    $('contact-info').append(el('p','Última conversación: día '+(p.day+1)+' · '+pad(p.hour)+':'+pad(p.minute)+'.'),el('p','Conversaciones: '+history.sessions+' · '+history.minutes+' min compartidos.'));
   }else $('contact-info').append(el('p','Aún no habéis conversado desde que se activó la población.'));
  }
  const bond=playerRelationship(state,n.id);
  if(bond)$('contact-info').append(el('h4','Tu vínculo'),el('p',bond.category+' · Cercanía: '+bond.closeness+'/100 · Confianza: '+bond.trust+'/100'),el('p',bond.trend+'.'));
  const mode=$('talk-mode').value,q=getAvailability(n.id,mode),duration=Number($('talk-duration').value),busy=isBusy();
  $('talk-mode').disabled=busy;
  $('talk-duration').disabled=busy||q.code!=='OK';
  $('talk-start').disabled=busy||q.code!=='OK'||![5,10,15].includes(duration)||duration>q.availableMinutes;
  $('talk-status').textContent=q.code==='OK'?'Disponible hasta '+q.availableMinutes+' min'+(mode==='secondary'?' sin detener la actividad principal':'')+(duration>q.availableMinutes?'. Elige una duración menor.':'.'):encounterMessages[q.code]??'No disponible.';
 }
 $('talk-start').onclick=()=>{if(contact&&!$('talk-start').disabled)onTalk(contact,Number($('talk-duration').value),$('talk-mode').value);};
 function openContact(id,origin){
  contactListScroll=origin==='contacts'?doc.scrollingElement?.scrollTop??null:null;
  contact=id;contactOrigin=origin;
  $('contact-back').textContent=origin==='world'?'← Volver al mapa':'← Volver a contactos';
  showView('contacts');renderContact();if(contact)$('contact-back').focus();
 }
 function returnFocus(id,origin){
  showView(origin);
  const control=origin==='world'?$('nearby-'+id):contactButtons.get(id);
  const visibleControl=control&&!control.hidden?control:null;
  const target=visibleControl??(origin==='contacts'?contactSearch:null)??$('tab-'+origin);
  const position=origin==='contacts'&&visibleControl?contactListScroll:null;
  contactListScroll=null;
  const page=doc.scrollingElement;
  if(position===null||!page)target.focus();
  else{
   // Hiding the long list clamps document scroll while the detail is open.
   target.focus({preventScroll:true});
   page.scrollTop=position;
  }
 }
 $('contact-back').onclick=()=>{const id=contact;contact=null;renderContact();returnFocus(id,contactOrigin);};
 $('player-profile').replaceChildren(el('p',player.name+' · '+player.age+' años · '+player.job),
  el('p','Familia: '+contacts.filter(n=>player.parents.includes(n.id)).map(n=>n.name).join(', ')),
  el('p','Intereses e historia personal: todavía no disponibles.'));
 function drawLine(id,points){
  $(id).setAttribute('points',points.map(p=>p.x+','+p.y).join(' '));
 }
 function arrivalLabel(minute,duration){
  if(duration>MAX_MINUTE-minute)return 'Fuera del límite temporal';
  const p=clockParts(minute+duration),pad=n=>String(n).padStart(2,'0');
  return 'Llegada: '+dayNames[p.dayIndex]+' '+pad(p.hour)+':'+pad(p.minute);
 }
 function refresh(state,route=null,travelError=''){
  const nearby=localNpcContacts(state);
  const meetings=npcSocialSessions(state.npcSocial)
   .filter(m=>m.participants.every(id=>nearby.some(n=>n.id===id&&n.context==='place')))
   .map(m=>m.participants.map(id=>nearby.find(n=>n.id===id).name).join(' y ')+' están conversando.');
  const signature=JSON.stringify([!!state.population,nearby.map(n=>[n.id,n.name,n.context]),meetings]);
  if(signature!==nearbySignature){
   const list=$('nearby-npcs'),focused=doc.activeElement;
   const focusedNearby=view==='world'&&focused?.id.startsWith('m-nearby-')&&list.contains(focused);
   list.replaceChildren(...(nearby.length?nearby.map(n=>{
    const row=el('div'),b=el('button',n.name+(n.context==='street'?' · En la calle':' · En este lugar'));
    b.id='m-nearby-'+n.id;b.onclick=()=>openContact(n.id,'world');
    row.append(b);return row;
   }):[el('p',state.population?'No ves a nadie cerca.':'Población autónoma aún no activada.')]),
    ...meetings.map(message=>el('p',message)));
   nearbySignature=signature;
   if(focusedNearby)(doc.getElementById(focused.id)??$('tab-world')).focus();
  }
  for(const n of nearby)ensureNpcMarker(n.id);
  for(const [id,marker] of npcMarkers){
   const person=nearby.find(n=>n.id===id&&n.context==='street');marker.hidden=!person;
   if(person){
    const p=walkingCoordinates(person.position);marker.style.left=p.x+'%';marker.style.top=p.y+'%';
    marker.textContent=person.name;marker.setAttribute('aria-label',person.name+' cerca');
   }else{marker.style.left='';marker.style.top='';marker.textContent='';marker.removeAttribute('aria-label');}
  }
  renderContact();
  const loc=districtPlaces.find(p=>p.id===state.place);
  const selected=districtPlaces.find(p=>p.id===$('destination').value)??loc??districtPlaces[0];
  for(const p of districtPlaces){
   const b=markers.get(p.id);b.textContent=p.icon+' '+(camera.zoom<2?p.shortLabel??p.name:p.name)+(state.mobility&&busRules.stops.includes(p.id)?' · L1':'');b.className=(p.id===loc?.id?'current ':'')+(p.id===selected.id?'selected-place':'');
   b.setAttribute('aria-label',p.name+(state.mobility&&busRules.stops.includes(p.id)?' · Parada L1':'')+(p.id===loc?.id?' (ubicación actual)':' · Consultar'));
   b.setAttribute('aria-pressed',String(p.id===selected.id));
   if(p.id===loc?.id)b.setAttribute('aria-current','location');else b.removeAttribute('aria-current');
  }
  $('selected-name').textContent=selected.name;$('selected-description').textContent=selected.description;
  const building=buildingAtPlace(selected.id),capacity=districtPlaceCapacity(selected.id);
  $('selected-facts').textContent=building?building.floors+' plantas · '+building.units.length+' viviendas · '+building.shops.length+' locales':capacity?capacity.label+' · capacidad prevista: '+capacity.limit:'';
  $('location').replaceChildren(el('p',loc?loc.description:'En la vía pública. No estás dentro de ningún edificio.'));
  if(loc?.rooms){const rooms=el('div');rooms.className='rooms';for(const name of loc.rooms)rooms.append(el('span',name));$('location').append(rooms);}
  if(state.mobility){
   const position=currentWalkingPosition(state),coords=walkingCoordinates(position);
   walker.hidden=position.node!==undefined&&state.timeline.activity?.id!=='travel';
   walker.style.left=coords.x+'%';walker.style.top=coords.y+'%';
   const parked=currentBicyclePosition(state);
   bicycle.hidden=!parked||state.timeline.activity?.route?.mode==='bike';
   if(parked){const p=walkingCoordinates(parked);bicycle.style.left=p.x+'%';bicycle.style.top=p.y+'%';}
   const parkedCar=currentCarPosition(state);
   car.hidden=!parkedCar||state.timeline.activity?.route?.mode==='car';
   if(parkedCar){const p=walkingCoordinates(parkedCar);car.style.left=p.x+'%';car.style.top=p.y+'%';}
   $('walk-overlay').style.display='';
   drawLine('bus-line',busRules.stops.map(node=>walkingCoordinates({node})));
   walker.className='walking-marker';
   const active=state.timeline.activity?.id==='travel'?state.timeline.activity:null;
   // Selecting another location previews an alternative but never changes
   // the route in progress until the explicit redirect command succeeds.
   const preview=(!active||active.destination!==selected.id)&&route?.duration?walkingRouteGeometry(route).remaining:[];
   drawLine('walk-preview',preview);
   $('travel-quote').textContent=travelError||(!route?'Selecciona un destino viable.':route.duration?route.meters+' m · '+route.duration+' min '+(route.mode==='car'?'en coche':route.mode==='bike'?'en bicicleta':route.mode==='bus'?'en autobús y a pie':'a pie')+' · '+arrivalLabel(route.mode==='bus'?route.startMinute:state.timeline.minute,route.duration)+(route.mode==='car'?' · '+(carFuelRequired(route.meters)/microlitresPerLitre).toLocaleString('es-ES',{minimumFractionDigits:2,maximumFractionDigits:6})+' L del depósito · Sin cargo directo':''):'Ya estás en este lugar.');
   if(active){
    const elapsed=state.timeline.minute-active.start,p=walkingProgress(active.route,elapsed),geometry=walkingRouteGeometry(active.route,elapsed);
    drawLine('walk-done',geometry.traversed);drawLine('walk-ahead',geometry.remaining);
    $('location').append(el('p',p.travelledMeters+' m recorridos · '+p.remainingMeters+' m restantes · '+arrivalLabel(state.timeline.minute,active.end-state.timeline.minute)));
    if(active.route.mode==='bus'){
     if(active.transitFarePaid&&['ride','dwell'].includes(p.phase))walker.className+=' transit-marker';
     $('location').append(el('p',p.phase==='wait'?'Esperando en la parada L1.':p.phase==='ride'?(active.transitFarePaid?'En el autobús L1. Solo puedes bajar en una parada.':'Autobús en la parada L1. Listo para subir.'):p.phase==='dwell'?'Autobús detenido en una parada. Puedes bajar aquí.':'Caminando entre el destino y la parada.'));
    }
   }else{drawLine('walk-done',[]);drawLine('walk-ahead',[]);}
  }else{walker.hidden=true;bicycle.hidden=true;car.hidden=true;$('walk-overlay').style.display='none';drawLine('walk-done',[]);drawLine('walk-ahead',[]);drawLine('walk-preview',[]);drawLine('bus-line',[]);$('travel-quote').textContent=selected.id===state.place?'Ya estás en este lugar.':'Duración provisional: 30 min';}
  updateCamera();
 }
 function reset(){contact=null;contactListScroll=null;if(contactSearch)contactSearch.value='';renderContact();camera=initialCamera();showView('world');}
 showView(view);renderContact();updateCamera();
 return {refresh,reset,getView:()=>view};
}
