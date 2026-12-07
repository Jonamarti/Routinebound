export const world={version:1,seed:2030,name:'Vespera',places:[
{id:'home',name:'Casa · bloque 01',x:20,y:25,icon:'⌂',description:'Piso familiar, barrio Norte.',rooms:['Dormitorio','Cocina','Salón','Baño']},
{id:'work',name:'Comercio',x:72,y:25,icon:'▣',description:'Pequeño comercio de barrio.'},
{id:'park',name:'Parque',x:20,y:72,icon:'♧',description:'Senderos, bancos y reuniones vecinales.'},
{id:'gym',name:'Dojo',x:72,y:72,icon:'◇',description:'Entrenamiento y vida social.'},
{id:'school',name:'Biblioteca',x:46,y:48,icon:'▤',description:'Estudio y formación.'}],
building:{id:'b01',floors:5,units:Array.from({length:20},(_,i)=>({id:'b01-'+(i+1),floor:1+Math.floor(i/4),number:1+i%4})),shops:[{id:'b01-l1',use:'comercio'},{id:'b01-l2',use:'vacante'}]},
npcs:[{id:'p',name:'Alex',age:18,home:'b01-1',job:'Estudiante',parents:['m'],friends:['f']},{id:'m',name:'Elena',age:44,home:'b01-1',job:'Electricista',parents:[],friends:[]},{id:'f',name:'Sara',age:19,home:'b01-2',job:'Estudiante',parents:[],friends:['p']}]};
export function validateWorld(w){const ids=new Set(w.npcs.map(n=>n.id)),units=new Set(w.building.units.map(u=>u.id));if(ids.size!==w.npcs.length||units.size!==w.building.units.length)throw Error('duplicate');for(const n of w.npcs){if(!units.has(n.home))throw Error('home');for(const p of n.parents){const parent=w.npcs.find(x=>x.id===p);if(!parent||parent.age<n.age+16)throw Error('parent')}for(const f of n.friends){if(f===n.id||!ids.has(f)||!w.npcs.find(x=>x.id===f).friends.includes(n.id))throw Error('friend')}}return true}
