// Presentation-only camera. Coordinates and offsets are percentages of the
// unscaled scene. Never feed camera state back into the simulation.
const clamp=(v,min,max)=>Math.min(max,Math.max(min,v));
export const initialCamera=()=>({zoom:1,x:0,y:0});
export function cameraAt(zoom,x=0,y=0){
 const z=clamp(Number.isFinite(zoom)?zoom:1,1,3);
 if(z===1)return initialCamera();
 const edge=(z-1)*50;
 return {zoom:z,x:clamp(Number.isFinite(x)?x:0,-edge,edge),y:clamp(Number.isFinite(y)?y:0,-edge,edge)};
}
export function zoomCamera(camera,delta){const z=clamp(camera.zoom+delta,1,3);return cameraAt(z,camera.x*z/camera.zoom,camera.y*z/camera.zoom)}
export function panCamera(camera,dx,dy){return cameraAt(camera.zoom,camera.x+dx,camera.y+dy)}
export function centerCamera(camera,place){return cameraAt(camera.zoom,(50-place.x)*camera.zoom,(50-place.y)*camera.zoom)}
export function cameraTransform(camera){return 'translate('+camera.x+'%, '+camera.y+'%) scale('+camera.zoom+')'}

// Keep the scene point under a cursor or pinch midpoint stationary, except
// when clamping at the boundary. Anchors are percentages of the viewport.
export function zoomAround(camera,zoom,from,to=from){
 const z=clamp(Number.isFinite(zoom)?zoom:camera.zoom,1,3);
 const ratio=z/camera.zoom;
 return cameraAt(z,to.x-50-(from.x-50-camera.x)*ratio,to.y-50-(from.y-50-camera.y)*ratio);
}
