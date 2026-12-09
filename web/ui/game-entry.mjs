// Select the game entry without touching local storage or starting either engine.
// Relative URLs preserve GitHub Pages project paths and local server paths.
export function gameEntryUrl(href){
 const current=new URL(href);
 const hourly=current.searchParams.get('debug')==='1'||current.searchParams.get('mode')==='hourly';
 const target=new URL(hourly?'hourly.html':'minute.html',current);
 target.search=current.search;
 target.hash=current.hash;
 return target.href;
}
