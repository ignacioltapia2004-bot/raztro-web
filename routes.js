import { distance } from './geo.js';
import { STALE_AFTER } from './location.js';

const SAMPLE_COUNT = 25;
const MAX_OPTIONS = 3;
const km = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 });
const compareIds = (a,b) => a === b ? 0 : a < b ? -1 : 1;
const sortOptions = (a,b) => b.repeats-a.repeats || b.recentAt-a.recentAt || compareIds(a.id,b.id);

function validPoint(p) {
  return p && Number.isFinite(p.lat) && Math.abs(p.lat)<=90
    && Number.isFinite(p.lon) && Math.abs(p.lon)<=180 && !p.breakBefore;
}

function profile(run) {
  if (!run || run.mode!=='gps' || run.hasGap || typeof run.id!=='string' || !run.id.trim()
    || !Number.isFinite(run.date) || !Number.isFinite(run.elapsed) || run.elapsed<=0
    || !Number.isFinite(run.length) || run.length<=0 || !Array.isArray(run.points)
    || run.points.length<2 || !run.points.every(validPoint)) return null;

  const points = run.points.map(({lat,lon})=>({lat,lon}));
  const lengths = [0];
  for (let i=1;i<points.length;i++) {
    const before=run.points[i-1].timestamp, after=run.points[i].timestamp;
    if (Number.isFinite(before) && Number.isFinite(after) && (after<=before || after-before>STALE_AFTER)) return null;
    lengths.push(lengths[i-1]+distance(points[i-1],points[i]));
  }
  const geometryLength = lengths.at(-1);
  if (geometryLength<=0) return null;

  // Sample by distance, not recorded speed or GPS point frequency. Treat the
  // oldest track as the group's anchor, so A~B and B~C cannot chain A into C.
  let end = 1;
  const samples = Array.from({length:SAMPLE_COUNT},(_,i)=>{
    if (i===0) return points[0];
    if (i===SAMPLE_COUNT-1) return points.at(-1);
    const target = i*geometryLength/(SAMPLE_COUNT-1);
    while (end<points.length-1 && lengths[end]<target) end++;
    const a=points[end-1], b=points[end];
    const t=(target-lengths[end-1])/(lengths[end]-lengths[end-1]);
    const lonDelta=((b.lon-a.lon+540)%360)-180;
    return {lat:a.lat+(b.lat-a.lat)*t,lon:((a.lon+lonDelta*t+540)%360)-180};
  });
  return {run,points,samples,geometryLength};
}

function sameRoute(anchor, candidate) {
  const {samples:a,geometryLength:lenA}=anchor;
  const {samples:b,geometryLength:lenB}=candidate;
  if (Math.abs(lenA-lenB)>Math.max(12,Math.max(lenA,lenB)*.08)) return false;
  for (const reversed of [false,true]) {
    const get=i=>b[reversed ? b.length-1-i : i];
    if (distance(a[0],get(0))>18 || distance(a.at(-1),get(a.length-1))>18) continue;
    let sum=0, off=0;
    for (let i=0;i<a.length;i++) {
      const d=distance(a[i],get(i));
      if (d>22) { off=a.length; break; }
      if (d>12) off++;
      sum+=d;
    }
    if (off<=2 && sum/a.length<=7) return true;
  }
  return false;
}

function median(values) {
  const sorted=[...values].sort((a,b)=>a-b);
  const i=Math.floor(sorted.length/2);
  return sorted.length%2 ? sorted[i] : (sorted[i-1]+sorted[i])/2;
}

// Callers pass only the runner's own completed activity history. Geometry
// contains coordinates, never times, and is not sent to a routing provider.
export function recordedRoutes(runs) {
  const eligible = Array.isArray(runs) ? runs.map(profile).filter(Boolean) : [];
  eligible.sort((a,b)=>a.run.date-b.run.date || compareIds(a.run.id,b.run.id));
  const groups=[], ids=new Set(), clientIds=new Set();
  for (const candidate of eligible) {
    const {run}=candidate;
    if (ids.has(run.id) || (run.client_run_id && clientIds.has(run.client_run_id))) continue;
    ids.add(run.id);
    if (run.client_run_id) clientIds.add(run.client_run_id);
    const group=groups.find(({anchor})=>sameRoute(anchor,candidate));
    if (group) {
      group.durations.push(run.elapsed);
      group.recentAt=run.date;
    } else {
      groups.push({anchor:candidate,durations:[run.elapsed],recentAt:run.date});
    }
  }
  return groups.map(({anchor,durations,recentAt})=>{
    const {run,points}=anchor;
    const name=typeof run.name==='string' ? run.name.trim() : '';
    return {
      id:'personal:'+run.id,
      title:name && name.toLowerCase()!=='carrera' ? name : 'Recorrido de '+km.format(run.length/1000)+' km',
      start:'Inicio de tu recorrido',
      points,
      length:run.length,
      minutes:Math.max(1,Math.ceil(median(durations)/60000)),
      repeats:durations.length,
      recentAt,
      source:'personal',
    };
  }).sort(sortOptions);
}

export function suggestions(minutes, catalog) {
  if (!Array.isArray(catalog)) return [];
  const budget=Number(minutes);
  return catalog.filter(route=>!Number.isFinite(budget) || budget<=0 || route.minutes<=budget)
    .sort(sortOptions).slice(0,MAX_OPTIONS);
}
