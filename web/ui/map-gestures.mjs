import {panCamera,zoomAround} from './map-camera.mjs';

// Browser-only input adapter. The simulation has no access to these events.
// Buttons, keyboard activation and the destination list remain independent.
export function mountMapGestures(frame,{getCamera,setCamera,surface=frame}){
 const onMap=e=>e.target===frame||surface.contains(e.target);
 const points=new Map();let start=null,moved=false,suppressClick=false;
 const point=e=>({x:e.clientX,y:e.clientY});
 const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
 const midpoint=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
 const percent=(p,r)=>({x:100*(p.x-r.left)/r.width,y:100*(p.y-r.top)/r.height});
 const rebase=()=>{
  const [a,b]=points.values();start=a?{camera:getCamera(),a,b}:null;
 };
 const capture=()=>{for(const id of points.keys()){try{frame.setPointerCapture(id)}catch{/* pointer already released */}}};
 frame.addEventListener('pointerdown',e=>{
  if(!onMap(e)||(e.pointerType==='mouse'&&e.button!==0)||points.size>=2)return;
  if(!points.size){moved=false;suppressClick=false}
  points.set(e.pointerId,point(e));rebase();
  if(points.size===2){moved=true;suppressClick=true;capture()}
 });
 frame.addEventListener('pointermove',e=>{
  if(!points.has(e.pointerId))return;points.set(e.pointerId,point(e));
  if(!start)return;
  const r=frame.getBoundingClientRect();if(!r.width||!r.height)return;
  const [a,b]=points.values();
  if(b&&start.b){
   const initialDistance=distance(start.a,start.b);
   if(initialDistance<1)return;
   setCamera(zoomAround(start.camera,start.camera.zoom*distance(a,b)/initialDistance,percent(midpoint(start.a,start.b),r),percent(midpoint(a,b),r)));
  }else if(!b){
   if(!moved&&distance(a,start.a)<6)return;
   if(!moved){moved=true;suppressClick=true;capture()}
   setCamera(panCamera(start.camera,100*(a.x-start.a.x)/r.width,100*(a.y-start.a.y)/r.height));
  }
  if(moved)e.preventDefault();
 });
 const end=e=>{
  if(!points.has(e.pointerId))return;points.delete(e.pointerId);rebase();
  if(!points.size)moved=false;
 };
 frame.addEventListener('pointerup',end);
 frame.addEventListener('pointercancel',end);
 frame.addEventListener('lostpointercapture',end);
 frame.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse'&&!moved)end(e)});
 frame.addEventListener('click',e=>{
  if(suppressClick&&onMap(e)&&e.detail!==0){e.preventDefault();e.stopImmediatePropagation();suppressClick=false}
 },true);
 frame.addEventListener('wheel',e=>{
  // Leave browser zoom shortcuts alone; a normal wheel over the map zooms it.
  if(!onMap(e)||e.ctrlKey||e.metaKey||!e.deltaY)return;
  const r=frame.getBoundingClientRect();if(!r.width||!r.height)return;
  const camera=getCamera();
  const next=zoomAround(camera,camera.zoom-Math.sign(e.deltaY)*.25,percent(point(e),r));
  if(next.zoom===camera.zoom)return;
  e.preventDefault();setCamera(next);
 },{passive:false});
}
