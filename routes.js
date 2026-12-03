import { distance } from './geo.js';

// © OpenStreetMap contributors. Source: pedestrian ways inside park way 107636231.
// Mapped route only: access, surfaces and conditions have not been checked on foot.
const coords = [[-38.747949,-72.600442],[-38.747951,-72.600247],[-38.748002,-72.600245],[-38.748061,-72.600223],[-38.74827,-72.599887],[-38.748327,-72.599801],[-38.748384,-72.599721],[-38.748446,-72.599622],[-38.748606,-72.599918],[-38.748696,-72.599852],[-38.749927,-72.599199],[-38.750134,-72.599118],[-38.750202,-72.59911],[-38.750494,-72.598937],[-38.750806,-72.598661],[-38.750902,-72.598576],[-38.751077,-72.598962],[-38.75112,-72.599073],[-38.751157,-72.599186],[-38.751188,-72.599303],[-38.751208,-72.599396],[-38.751224,-72.599491],[-38.751312,-72.600258],[-38.751389,-72.600781],[-38.7514,-72.60087],[-38.751404,-72.600959],[-38.751401,-72.601048],[-38.75139,-72.601137],[-38.751372,-72.601224],[-38.751346,-72.601312],[-38.751312,-72.601395],[-38.751272,-72.601474],[-38.751224,-72.601546],[-38.751171,-72.601612],[-38.751113,-72.601669],[-38.750907,-72.601819],[-38.750705,-72.601977],[-38.750493,-72.602156],[-38.750287,-72.602345]];
const outward = coords.map(([lat,lon])=>({lat,lon}));
const oneTrip = [...outward,...outward.slice(0,-1).reverse()];
const baseLength = oneTrip.slice(1).reduce((sum,point,i)=>sum+distance(oneTrip[i],point),0);
export const routes = [1,2,3].map(trips=>({
  id:'isla-cautin-'+trips, title:['Isla Cautín · vuelta corta','Isla Cautín · dos vueltas','Isla Cautín · tres vueltas'][trips-1],
  start:'Sendero interior, sector poniente del parque', trips,
  points:oneTrip, length:Math.round(baseLength*trips),
  minutes:Math.ceil(baseLength*trips/1000*7),
}));
export const routeById = id=>routes.find(route=>route.id===id);
export function suggestions(minutes){
  const budget=Number(minutes);
  return budget>0 ? routes.filter(route=>route.minutes<=budget).sort((a,b)=>b.minutes-a.minutes) : routes;
}
