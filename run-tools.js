import { distance } from './geo.js';
const $ = id => document.getElementById(id);
const DAYS = ['SU','MO','TU','WE','TH','FR','SA'];
const MOVES = ['Rotación de tobillos','Balanceo dinámico de piernas','Skipping suave en el lugar','Zancadas frontales'];
const MINUTE = 60_000;

export function uuidV4() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  if (!globalThis.crypto?.getRandomValues) throw new Error('Este dispositivo no puede crear un identificador seguro.');
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map(value=>value.toString(16).padStart(2,'0')).join('');
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}

export function smoothFix(samples, fix) {
  samples.push(fix);
  if (samples.length > 3) samples.shift();
  const n = samples.length;
  const lat = samples.reduce((sum,p) => sum+p.lat,0)/n;
  const lon = fix.lon + samples.reduce((sum,p) => sum+((p.lon-fix.lon+540)%360-180),0)/n;
  return {...fix,lat,lon:(lon+540)%360-180};
}

export function currentPace(points, now = Date.now()) {
  if (points.length < 2 || now-points.at(-1).timestamp > 20_000) return null;
  const from = now-20_000;
  let meters = 0, span = 0;
  for (let i=points.length-1;i>0 && points[i].timestamp>from;i--) {
    const p=points[i-1], q=points[i];
    const dt=q.timestamp-p.timestamp;
    if (dt <= 0 || dt > 35_000) continue;
    const portion=(q.timestamp-Math.max(from,p.timestamp))/dt;
    meters += distance(p,q)*portion;
    span += dt*portion;
  }
  span += Math.max(0,now-points.at(-1).timestamp);
  return meters >= 3.5 && span > 0 ? span*1000/meters : null;
}

export function segmentCalories(kg,meters,seconds) {
  if (!(kg>0 && meters>0 && seconds>0 && seconds<=35)) return 0;
  const speed=meters/seconds*3.6;
  const met=speed<6 ? 3.5 : speed<9 ? 7 : speed<12 ? 9.8 : 11.5;
  return met*kg*seconds/3600;
}

export function warmup(start) {
  const dialog=$('warmup');
  const begin=Date.now();
  let timer;
  const finish=() => {
    if (!dialog.open) return;
    dialog.close();
    start();
  };
  function tick() {
    const elapsed=Math.min(120,Math.floor((Date.now()-begin)/1000));
    if (elapsed===120) { if (document.visibilityState==='visible') finish(); return; }
    const index=Math.floor(elapsed/30);
    $('warmup-figure').dataset.move=index;
    $('warmup-exercise').textContent=MOVES[index];
    $('warmup-time').textContent=String(30-elapsed%30)+' s';
    $('warmup-progress').value=elapsed;
  }
  $('warmup-skip').onclick=finish;
  $('warmup-cancel').onclick=() => dialog.close();
  dialog.addEventListener('close',() => clearInterval(timer),{once:true});
  dialog.showModal();
  tick();
  timer=setInterval(tick,250);
}

export function readRoutine(value) {
  if (!Array.isArray(value?.days) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value.time)) return null;
  const days=[...new Set(value.days.filter(day => Number.isInteger(day) && day>=0 && day<=6))].sort();
  return days.length ? {days,time:value.time} : null;
}

export function routineCalendar(routine,now=new Date()) {
  const [h,m]=routine.time.split(':').map(Number);
  const start=new Date(now);
  start.setHours(h,m,0,0);
  while (start<=now || !routine.days.includes(start.getDay())) start.setDate(start.getDate()+1);
  const pad=n=>String(n).padStart(2,'0');
  const localDate=d=>d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate())+'T'+pad(d.getHours())+pad(d.getMinutes())+'00';
  const utc=now.toISOString().replace(/[-:]/g,'').replace(/\.\d+Z$/,'Z');
  return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Raztro//Rutina//ES','CALSCALE:GREGORIAN',
    'BEGIN:VEVENT','UID:raztro-'+routine.days.join('')+'-'+h+pad(m)+'@raztro','DTSTAMP:'+utc,
    'DTSTART:'+localDate(start),'DURATION:PT30M','RRULE:FREQ=WEEKLY;BYDAY='+routine.days.map(day=>DAYS[day]).join(','),
    'SUMMARY:Trote con Raztro','BEGIN:VALARM','TRIGGER:PT0M','ACTION:DISPLAY',
    'DESCRIPTION:Hora de trotar con Raztro','END:VALARM','END:VEVENT','END:VCALENDAR',''].join('\r\n');
}

export async function enableRoutineNotifications() {
  if (!('Notification' in window) || !navigator.serviceWorker) return 'Importa el calendario para recibir los avisos.';
  try {
    const permission=await Notification.requestPermission();
    if (permission!=='granted') return 'Importa el calendario para recibir los avisos.';
    const registration=await navigator.serviceWorker.getRegistration();
    registration?.active?.postMessage({type:'routine-confirmed'});
    return 'Permiso guardado. Importa el calendario para programar los avisos.';
  } catch { return 'Importa el calendario para recibir los avisos.'; }
}

export function downloadBlob(blob,name) {
  const url=URL.createObjectURL(blob);
  const anchor=document.createElement('a');
  anchor.href=url;
  anchor.download=name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(()=>URL.revokeObjectURL(url),30_000);
}

export async function stickerPng(points, conquered, metrics) {
  const canvas=document.createElement('canvas');
  canvas.width=1080;
  canvas.height=1920;
  const ctx=canvas.getContext('2d');
  const lime='#CCFF00';
  if (points.length>1) {
    const origin=points[0];
    const c=Math.max(.00001,Math.cos(origin.lat*Math.PI/180));
    const xy=points.map(p=>[((p.lon-origin.lon+540)%360-180)*c,origin.lat-p.lat]);
    const xs=xy.map(p=>p[0]), ys=xy.map(p=>p[1]);
    const minX=Math.min(...xs), minY=Math.min(...ys);
    const width=Math.max(...xs)-minX, height=Math.max(...ys)-minY;
    const scale=Math.min(780/Math.max(width,1e-9),610/Math.max(height,1e-9));
    ctx.beginPath();
    xy.forEach(([x,y],i) => ctx[i===0?'moveTo':'lineTo'](540+(x-minX-width/2)*scale,810+(y-minY-height/2)*scale));
    ctx.lineWidth=12;
    ctx.lineCap=ctx.lineJoin='round';
    ctx.strokeStyle=lime;
    ctx.shadowColor='#000b';
    ctx.shadowBlur=15;
    if (conquered) ctx.closePath();
    ctx.stroke();
  }
  ctx.textAlign='center';
  ctx.lineJoin='round';
  ctx.shadowColor='#000a';
  ctx.shadowBlur=11;
  function text(value,x,y,size,color) {
    ctx.font=`700 ${size}px system-ui, sans-serif`;
    ctx.strokeStyle='#181818aa';
    ctx.lineWidth=4;
    ctx.strokeText(value,x,y);
    ctx.fillStyle=color;
    ctx.fillText(value,x,y);
  }
  metrics.forEach(([label,value],i)=>{
    const x=i%2===0?300:780;
    const y=1300+Math.floor(i/2)*145;
    text(value,x,y,65,'#fff');
    text(label,x,y+50,33,'#fff');
  });
  const logo=new Image();
  logo.src=new URL('./icons/raztro.svg',import.meta.url).href;
  try { await logo.decode(); ctx.drawImage(logo,443,1612,194,194); } catch {}
  text('RAZTRO',540,1860,48,lime);
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('No se pudo crear el PNG.')),'image/png'));
}
