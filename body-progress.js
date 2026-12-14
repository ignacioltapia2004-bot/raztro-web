// Private, device-only journal. Never sends health records or photos to Supabase.
const sessions = new WeakMap();
const empty = () => ({version:1, entries:[], settings:{interval:28, plan:true}});
const day = (d=new Date()) => [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
let database;
function db(){
  if(!database) database=new Promise((resolve,reject)=>{
    const r=indexedDB.open('raztro-private-journal',1);
    r.onupgradeneeded=()=>r.result.createObjectStore('journals');
    r.onsuccess=()=>resolve(r.result); r.onerror=()=>reject(r.error);
  }).catch(e=>{database=null;throw e;});
  return database;
}
async function operation(mode, action){
  const d=await db();
  return new Promise((resolve,reject)=>{
    const tx=d.transaction('journals',mode);
    const req=action(tx.objectStore('journals'));
    tx.oncomplete=()=>resolve(req.result);
    tx.onerror=()=>reject(tx.error); tx.onabort=()=>reject(tx.error);
  });
}
export async function eraseBodyJournal(owner){
  if(owner) await operation('readwrite',s=>s.delete(owner));
}
const read=owner=>operation('readonly',s=>s.get(owner));
const write=(owner,data)=>operation('readwrite',s=>s.put(data,owner));
const plan=[
 ['Domingo','Descanso',[]],
 ['Lunes','Push',['Flexiones','Flexiones pike','Flexiones cerradas','Elevaciones laterales']],
 ['Martes','Piernas y core',['Sentadilla controlada','Puente de glúteos','Dead bug','Plancha']],
 ['Miércoles','Recuperación',[]],
 ['Jueves','Pull',['Remo con mochila','Remo unilateral','Curl de bíceps','Ángeles invertidos']],
 ['Viernes','Full body',['Flexiones','Remo con mochila','Peso muerto rumano','Elevaciones laterales','Crunch invertido']],
 ['Sábado','Recuperación',[]]
];
const fields={
 meal:[['name','Alimento / plato','text',true],['portion','Porción (g, unidades, etc.)','text'],['kcal','Energía estimada (kcal)','number',false,0,10000],['protein','Proteína (g)','number',false,0,1000],['carbs','Carbohidratos (g)','number',false,0,1500],['fat','Grasa (g)','number',false,0,1000]],
 exercise:[['name','Ejercicio','text',true],['sets','Series','number',false,1,100],['reps','Repeticiones por serie','number',false,1,1000],['load','Carga (kg)','number',false,0,500],['minutes','Duración (min)','number',false,0,600],['effort','Esfuerzo percibido (1–10)','number',false,1,10]],
 checkin:[['weight','Peso (kg)','number',false,20,500],['waist','Cintura (cm)','number',false,20,300],['chest','Pecho (cm)','number',false,20,300],['arm','Brazo (cm)','number',false,10,150],['hips','Cadera (cm)','number',false,20,300],['thigh','Muslo (cm)','number',false,10,200],['sleep','Sueño (h)','number',false,0,24],['water','Agua (L)','number',false,0,20],['energy','Energía (1–5)','number',false,1,5],['pain','Molestia (0–10)','number',false,0,10],['steps','Pasos del día (total)','number',false,0,200000],['activeKcal','Calorías activas del día (total del reloj / Salud)','number',false,0,10000],['walkKm','Caminata fuera de GPS (km)','number',false,0,150],['walkMinutes','Caminata fuera de GPS (min)','number',false,0,1440]],
 run:[['km','Distancia (km)','number',true,0.01,300],['minutes','Tiempo (min)','number',false,0,1800]],
 photo:[]
};
const labels={meal:'Comida',exercise:'Fuerza',checkin:'Check-in',run:'Carrera manual',photo:'Foto'};
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
function input(label,name,type='text',required=false,min,max){
 const l=el('label',label);const i=el('input');i.name=name;i.type=type;i.required=required;
 if(type==='number'){i.step='any';if(min!=null)i.min=min;if(max!=null)i.max=max;} else if(type==='text')i.maxLength=180;
 l.append(i);return l;
}
function button(label,fn){const b=el('button',label,'quiet-button');b.type='button';b.onclick=fn;return b;}
function select(label,name,choices){const l=el('label',label),s=el('select');s.name=name;for(const c of choices){const o=el('option',c);o.value=c;s.append(o);}l.append(s);return l;}
function card(title){const c=el('section',null,'panel page-panel bj-card');c.append(el('h2',title));return c;}
function download(data){const url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));const a=el('a');a.href=url;a.download='raztro-diario-privado-'+day()+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
async function photoData(file){
 if(!file || file.size>20*1024*1024 || !file.type.startsWith('image/'))throw Error('Elige una imagen de hasta 20 MB.');
 const url=URL.createObjectURL(file);
 try{const im=new Image();im.src=url;await im.decode();
 const ratio=Math.min(1,1200/Math.max(im.width,im.height));const c=el('canvas');c.width=Math.max(1,Math.round(im.width*ratio));c.height=Math.max(1,Math.round(im.height*ratio));c.getContext('2d').drawImage(im,0,0,c.width,c.height);return c.toDataURL('image/jpeg',.8);
 }finally{URL.revokeObjectURL(url);}
}
function sum(rows,key){return rows.reduce((a,r)=>a+(Number.isFinite(r[key])?r[key]:0),0);}
function gpsRows(runs){return (runs||[]).filter(r=>r.mode==='gps'&&Number.isFinite(r.date)&&Number.isFinite(r.length)&&r.length>=0).map(r=>({date:day(new Date(r.date)),km:r.length/1000,minutes:(r.elapsed||0)/60000,kcal:Number.isFinite(r.calories)&&r.calories>0?r.calories:null,zone:!!r.zoneId}));}
function validBackup(d){
 if(!d||d.version!==1||!Array.isArray(d.entries)||d.entries.length>20000)return false;
 const ids=new Set();
 return d.entries.every(e=>{
  if(!e||typeof e.id!=='string'||ids.has(e.id)||!Object.hasOwn(fields,e.type)||!/^\d{4}-\d{2}-\d{2}$/.test(e.date)||!Number.isFinite(Date.parse(e.date)))return false;
  ids.add(e.id);
  if(e.notes!=null&&(typeof e.notes!=='string'||e.notes.length>1000))return false;
  if(e.type==='meal'&&!['Desayuno','Almuerzo','Once','Cena','Snack','Otro'].includes(e.mealType))return false;
  if(e.type==='photo'&&(typeof e.image!=='string'||!/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(e.image)||e.image.length>2000000||!['Frente','Perfil','Espalda'].includes(e.pose)))return false;
  return fields[e.type].every(([k,,t,required,min,max])=>e[k]==null?!required:t==='number'?Number.isFinite(e[k])&&e[k]>=min&&e[k]<=max:typeof e[k]==='string'&&e[k].length<=180);
 });
}
function draw(root,s){
 const active=()=>sessions.get(root)===s;
 const data=s.data;
 root.replaceChildren();
 root.append(el('p','RAZTRO / HYBRID FITNESS','bj-kicker'));
 const link=(label,hash,primary=false)=>{const l=el('a',label,primary?'secondary-button':'quiet-button');l.href=hash;return l;};
 const status=el('p','','page-note');status.setAttribute('role','status');
 const persist=async(next)=>{
  if(!active()||s.busy)return false;
  s.busy=true;
  try{await write(s.owner,next);if(!active())return false;s.data=next;draw(root,s);return true;}
  catch{if(active())status.textContent='No se pudo guardar. Revisa el espacio disponible e inténtalo de nuevo.';return false;}
  finally{s.busy=false;}
 };
 const controls=card('Resumen diario');
 const date=input('Fecha','date','date',true);date.querySelector('input').value=s.date;date.onchange=()=>{s.date=date.querySelector('input').value||day();draw(root,s);};controls.append(date);
 const summary=el('div',null,'bj-grid');summary.dataset.journalSummary='';controls.append(summary);root.append(controls);
 const coach=card('Tu misión de hoy');const coachContent=el('div',null,'bj-coach');coach.append(coachContent);root.append(coach);
 function metric(label,val){const c=el('div',null,'bj-stat');c.append(el('small',label),el('strong',val));return c;}
 const latest=(rows,key)=>[...rows].reverse().find(e=>Number.isFinite(e[key]))?.[key];
 const activityFor=(date)=>{const rows=s.data.entries.filter(e=>e.date===date);const gps=gpsRows(s.runs).filter(e=>e.date===date);const checks=rows.filter(e=>e.type==='checkin');return {rows,gps,checks,exercise:rows.filter(e=>e.type==='exercise'),manual:rows.filter(e=>e.type==='run'),meals:rows.filter(e=>e.type==='meal')};};
 function dailyXp(date){const x=activityFor(date), steps=latest(x.checks,'steps')||0;return (x.exercise.length?50:0)+(x.gps.length||x.manual.length||steps>0||latest(x.checks,'walkMinutes')>0?40:0)+(x.meals.length?20:0)+(x.checks.length?20:0);}
 function activeEnergy(x){const imported=latest(x.checks,'activeKcal');if(imported!=null)return {value:imported,label:'Total diario informado · incluye actividades, no se suman de nuevo'};
  const weight=latest([...s.data.entries].filter(e=>e.type==='checkin'&&e.date<=s.date).sort((a,b)=>a.date.localeCompare(b.date)),'weight')||s.weight;
  const sources=x.gps.filter(r=>r.kcal!=null).map(r=>r.kcal);
  if(Number.isFinite(weight)&&weight>0){for(const r of x.manual)if(r.km>0)sources.push(.9*weight*r.km);
   const minutes=sum(x.exercise,'minutes');if(minutes>0)sources.push(2.5*3.5*weight/200*minutes);
   const walk=latest(x.checks,'walkMinutes');if(walk>0)sources.push(2.3*3.5*weight/200*walk);
  }return {value:sources.length?Math.round(sources.reduce((v,n)=>v+n,0)):null,label:'Estimación parcial GPS + actividades manuales; no incluye metabolismo basal'};
 }
 s.updateGps=()=>{
  if(!active())return;
  const today=s.data.entries.filter(e=>e.date===s.date),meals=today.filter(e=>e.type==='meal'),gps=gpsRows(s.runs).filter(e=>e.date===s.date);
  const start=new Date(s.date+'T12:00:00');start.setDate(start.getDate()-6);const from=day(start);
  const weekly=s.data.entries.filter(e=>e.date>=from&&e.date<=s.date);const weekGps=gpsRows(s.runs).filter(e=>e.date>=from&&e.date<=s.date);
  const x=activityFor(s.date);const energy=activeEnergy(x);const steps=latest(x.checks,'steps');const totalKm=sum(gps,'km')+sum(x.manual,'km');const dates=new Set([...s.data.entries.map(e=>e.date),...gpsRows(s.runs).map(r=>r.date)]);const xp=[...dates].reduce((n,d)=>n+dailyXp(d),0);const dayXp=dailyXp(s.date);
  const schedule=plan[new Date(s.date+'T12:00:00').getDay()]||plan[0];const pain=latest(x.checks,'pain'),sleep=latest(x.checks,'sleep'),readiness=latest(x.checks,'energy');const caution=pain>0;const light=sleep!=null&&sleep<6||readiness!=null&&readiness<=2;
  const advice=caution?'Registra y recupera: evita cargar la zona con dolor. No trotes con dolor o hinchazón.':light?'Hoy prioriza descanso o una sesión ligera, sin exigirte.':schedule[2].length?'Sesión silenciosa: '+schedule[1]+'. Trabaja a ritmo controlado, sin llegar al fallo.':'Recuperación o actividad suave si estás sin molestias y autorizado a correr.';
  coachContent.replaceChildren(el('p','NIVEL '+(1+Math.floor(xp/300))+' · '+xp+' XP','bj-kicker'),el('h3',advice),el('p','+'+dayXp+' XP en esta fecha. La constancia importa más que las calorías.','page-note'));
  const bar=el('progress');bar.max=300;bar.value=xp%300;bar.setAttribute('aria-label','Experiencia hacia el siguiente nivel');coachContent.append(bar);
  const quick=el('div',null,'bj-quick');quick.append(link('Entrenar','#entrenar',true),link('Registrar comida','#comidas'),link('Correr / conquistar','#inicio'),link('Check-in / fotos','#recomposicion'),link('Ranking territorial','#ranking'),link('Mi perfil','#perfil'));coachContent.append(quick);
  const fuel=el('p',energy.label,'page-note');coachContent.append(fuel,el('p','Los registros corporales y de nutrición son locales, no se comparten en el ranking.','page-note'));
  const total=(key,unit)=>meals.some(e=>Number.isFinite(e[key]))?Math.round(sum(meals,key)*10)/10+' '+unit:'—';
  const walkKm=latest(x.checks,'walkKm'),walkMin=latest(x.checks,'walkMinutes');
  const weight=latest([...s.data.entries].filter(e=>e.type==='checkin'&&e.date<=s.date).sort((a,b)=>a.date.localeCompare(b.date)),'weight')||s.weight;
  const walkingEstimate=Number.isFinite(weight)&&weight>0&&walkMin>0?Math.round(2.3*3.5*weight/200*walkMin):null;
  const workoutEstimate=Number.isFinite(weight)&&weight>0&&sum(x.exercise,'minutes')>0?Math.round(2.5*3.5*weight/200*sum(x.exercise,'minutes')):null;
  const values={
   steps:['Pasos',steps==null?'—':String(steps)],active:['Calorías activas',energy.value==null?'—':energy.value+' kcal'],
   run:['Running total',totalKm.toFixed(2)+' km'],gps:['GPS Raztro',sum(gps,'km').toFixed(2)+' km'],manual:['Running manual',sum(x.manual,'km').toFixed(2)+' km'],
   walk:['Caminata manual',walkKm==null?'—':walkKm.toFixed(2)+' km'],walkKcal:['Caminata manual · est.',walkingEstimate==null?'—':walkingEstimate+' kcal'],
   strength:['Ejercicios registrados',String(x.exercise.length)],strengthKcal:['Fuerza · est.',workoutEstimate==null?'—':workoutEstimate+' kcal'],
   intake:['Energía registrada',total('kcal','kcal')+(s.data.settings?.calorieGoal?' / '+s.data.settings.calorieGoal+' kcal':'')],
   protein:['Proteína registrada',total('protein','g')+(s.data.settings?.proteinGoal?' / '+s.data.settings.proteinGoal+' g':'')],
   carbs:['Carbohidratos',total('carbs','g')],fat:['Grasas',total('fat','g')],meals:['Comidas',String(meals.length)],
   gpsWeek:['GPS · 7 días',sum(weekGps,'km').toFixed(2)+' km'],strengthWeek:['Fuerza · 7 días',String(new Set(weekly.filter(e=>e.type==='exercise').map(e=>e.date)).size)+' días']
  };
  const cards={hoy:['steps','active','run','strength','intake','protein'],entrenar:['strength','strengthKcal','run','walk','walkKcal','active'],comidas:['intake','protein','carbs','fat','meals'],recomposicion:Object.keys(values)};
  summary.replaceChildren(...(cards[s.view]||cards.hoy).map(k=>metric(...values[k])));
 };
 s.updateGps();
 const personal=card('Mi objetivo');const goalForm=el('form',null,'stack-form bj-form');
 const goal=input('Objetivo personal','goal');goal.querySelector('input').value=typeof data.settings?.goal==='string'?data.settings.goal:'Ganar fuerza y mejorar mi composición corporal';
 const pGoal=input('Objetivo de proteína (g/día, opcional)','proteinGoal','number',false,1,500);pGoal.querySelector('input').value=data.settings?.proteinGoal??'';
 const strengthGoal=input('Días de fuerza por semana (opcional)','strengthGoal','number',false,1,7);strengthGoal.querySelector('input').value=data.settings?.strengthGoal??'';
 const goalSave=el('button','Guardar objetivos','secondary-button');goalSave.type='submit';const cGoal=input('Objetivo energético (kcal/día, opcional)','calorieGoal','number',false,1,10000);cGoal.querySelector('input').value=data.settings?.calorieGoal??'';goalForm.append(goal,pGoal,cGoal,strengthGoal,goalSave);goalForm.onsubmit=e=>{e.preventDefault();const values=new FormData(goalForm);void persist({...s.data,settings:{...s.data.settings,goal:String(values.get('goal')).trim(),proteinGoal:values.get('proteinGoal')?Number(values.get('proteinGoal')):null,calorieGoal:values.get('calorieGoal')?Number(values.get('calorieGoal')):null,strengthGoal:values.get('strengthGoal')?Number(values.get('strengthGoal')):null}});};personal.append(goalForm);root.append(personal);
 const train=card('Rutina sin impacto');const schedule=plan[new Date(s.date+'T12:00:00').getDay()]||plan[0];train.append(el('p',schedule[0]+' · '+schedule[1]),el('p','Sesiones orientativas. Descansa si hay dolor; no fuerces el trote ni entrenes una zona lesionada.','page-note'));
 const prescriptions={'Flexiones':[2,10],'Flexiones pike':[2,8],'Flexiones cerradas':[2,8],'Elevaciones laterales':[2,15],'Sentadilla controlada':[2,12],'Puente de glúteos':[2,15],'Dead bug':[2,10],'Plancha':[2,null],'Remo con mochila':[2,12],'Remo unilateral':[2,10],'Curl de bíceps':[2,12],'Ángeles invertidos':[2,12],'Peso muerto rumano':[2,12],'Crunch invertido':[2,12]};
 const currentCheck=data.entries.filter(e=>e.date===s.date&&e.type==='checkin');const currentPain=latest(currentCheck,'pain');if(currentPain>0)train.append(el('p','Has informado dolor. Evita ejercicios que carguen la zona afectada; busca evaluación si persiste o hay hinchazón.','page-note'));
 for(const name of schedule[2]){const done=data.entries.some(e=>e.type==='exercise'&&e.date===s.date&&e.name===name);const [sets,reps]=prescriptions[name]||[2,10];const b=button((done?'✓ ':'+ ')+name+' · '+sets+' × '+(reps??'30 s'),()=>{if(done)return;s.type='exercise';draw(root,s);const form=root.querySelector('[data-entry-form]');form.elements.name.value=name;form.elements.sets.value=sets;form.elements.reps.value=reps??'';if(reps==null)form.elements.notes.value='30 segundos por serie';form.scrollIntoView({block:'start'});});b.disabled=done;train.append(b);}
 const rest=el('p','Descanso entre series: 60–120 segundos','page-note');const restBtn=button('Temporizador · 60 s',()=>{clearInterval(s.timer);const until=Date.now()+60000;rest.textContent='Descanso: 60 s';s.timer=setInterval(()=>{if(!active()||!rest.isConnected||root.closest('[hidden]')||s.view!=='entrenar'){clearInterval(s.timer);return;}const left=Math.max(0,Math.ceil((until-Date.now())/1000));rest.textContent=left?'Descanso: '+left+' s':'Descanso completo';if(!left)clearInterval(s.timer);},250);});train.append(rest,restBtn);root.append(train);
 const entry=card('Agregar registro');const tabs=el('div',null,'bj-tabs');
 for(const t of (s.view==='comidas'?['meal']:s.view==='entrenar'?['exercise','run']:['checkin','photo','run'])){const b=button(labels[t],()=>{s.type=t;draw(root,s);});b.setAttribute('aria-pressed',String(s.type===t));tabs.append(b);}entry.append(tabs);
 const f=el('form',null,'stack-form bj-form');f.dataset.entryForm='';
 if(s.type==='meal')f.append(select('Momento','mealType',['Desayuno','Almuerzo','Once','Cena','Snack','Otro']));
 for(const args of fields[s.type])f.append(input(args[1],args[0],args[2],args[3],args[4],args[5]));
 if(s.type==='photo'){f.append(select('Ángulo','pose',['Frente','Perfil','Espalda']));const l=input('Foto privada (opcional en tu seguimiento)','image','file',true);l.querySelector('input').accept='image/*';f.append(l,el('p','Usa una iluminación y postura similares. No se calcula grasa corporal a partir de imágenes.','page-note'));}
 if(s.type==='meal'){const recent=[...data.entries].reverse().filter(e=>e.type==='meal'&&e.name);const unique=[...new Map(recent.slice(0,30).reverse().map(e=>[e.name,e])).values()].reverse().slice(0,5);if(unique.length){const shortcuts=el('div',null,'bj-quick');for(const item of unique)shortcuts.append(button(item.name,()=>{for(const [key] of fields.meal)f.elements[key].value=item[key]??'';f.elements.mealType.value=item.mealType;}));f.prepend(shortcuts);}}
 if(s.type==='exercise')f.append(el('p','Duración efectiva de este ejercicio, no de toda la sesión. No repitas el tiempo en varias filas.','page-note'));
 if(s.type==='checkin')f.append(el('p','Pasos y calorías activas son totales diarios, no incrementos. Si ingresas el total de Apple Salud, sustituye nuestras estimaciones para evitar duplicados. Caminata manual: solo si no está ya en GPS.','page-note'));
 if(s.type==='run')f.append(el('p','Solo para carreras que no estén registradas en el GPS de Raztro; se muestran aparte.','page-note'));
 const note=el('label','Notas opcionales');const ta=el('textarea');ta.name='notes';ta.maxLength=1000;note.append(ta);f.append(note);
 const save=el('button','Guardar registro','secondary-button');save.type='submit';f.append(save);
 f.onsubmit=async e=>{
  e.preventDefault();if(!active()||s.busy)return;
  const form=new FormData(f), type=s.type;
  const row={id:crypto.randomUUID(),type,date:s.date,notes:String(form.get('notes')||'').trim()};
  for(const [key,,kind] of fields[type]){const v=String(form.get(key)||'').trim();if(v)row[key]=kind==='number'?Number(v):v;}
  if(type==='checkin'&&!fields.checkin.some(([key])=>row[key]!=null)&&!row.notes){status.textContent='Agrega al menos una medida o nota.';return;}
  if(type==='meal')row.mealType=String(form.get('mealType'));
  if(type==='photo'){save.disabled=true;try{row.pose=String(form.get('pose'));row.image=await photoData(form.get('image'));}catch(err){status.textContent=err.message;save.disabled=false;return;}}
  if(!active())return;save.disabled=true;const ok=await persist({...s.data,entries:[...s.data.entries,row]});if(!ok)save.disabled=false;
 };entry.append(f,status);root.append(entry);
 const progress=card('Tendencias y comparación');
 const days=[...data.entries].filter(e=>e.type==='checkin').sort((a,b)=>a.date.localeCompare(b.date));
 for(const [key,title,unit] of [['weight','Peso','kg'],['waist','Cintura','cm'],['sleep','Sueño','h']]){
  const vals=days.filter(e=>Number.isFinite(e[key]));const last=vals.slice(-8);const block=el('div',null,'bj-trend');block.append(el('h3',title));
  if(!last.length)block.append(el('p','Sin registros','page-note'));else{const min=Math.min(...last.map(e=>e[key])),max=Math.max(...last.map(e=>e[key]));for(const r of last){const line=el('div',null,'bj-trend-row');const bar=el('span',null,'bj-bar');const fill=el('i');fill.style.width=(max===min?60:15+85*(r[key]-min)/(max-min))+'%';bar.append(fill);line.append(el('small',r.date.slice(5)),bar,el('small',r[key]+' '+unit));block.append(line);}block.append(el('p','Cambio entre primer y último registro: '+(Math.round((vals.at(-1)[key]-vals[0][key])*10)/10)+' '+unit,'page-note'));}
  progress.append(block);
 }
 const photos=data.entries.filter(e=>e.type==='photo').sort((a,b)=>a.date.localeCompare(b.date));
 const interval=[14,28,42,56].includes(data.settings?.interval)?data.settings.interval:28;
 const latestPhoto=photos.at(-1);const due=!latestPhoto||(+new Date(day()+'T12:00:00')-+new Date(latestPhoto.date+'T12:00:00'))/86400000>=interval;
 progress.append(el('h3','Fotos de progreso'),el('p',due?'Si quieres, puedes agregar una nueva foto de seguimiento.':'Última foto: '+latestPhoto.date+'. Recordatorio cada '+interval+' días.','page-note'));
 const frequency=select('Intervalo de recordatorio al abrir','frequency',['14','28','42','56']);frequency.querySelector('select').value=String(interval);frequency.onchange=()=>void persist({...s.data,settings:{...s.data.settings,interval:Number(frequency.querySelector('select').value)}});progress.append(frequency);
 const pose=select('Comparar ángulo','comparePose',['Frente','Perfil','Espalda']);pose.querySelector('select').value=s.pose;progress.append(pose);
 const comparison=el('div',null,'bj-photos');progress.append(comparison);
 function showPhotos(){comparison.replaceChildren();const matching=photos.filter(p=>p.pose===s.pose);for(const idx of [0,1]){const col=el('div');const sel=el('select');sel.setAttribute('aria-label',idx?'Foto reciente':'Foto inicial');for(const p of matching){const opt=el('option',p.date);opt.value=p.id;sel.append(opt);}if(!matching.length){col.append(el('p','Sin fotos de este ángulo','page-note'));}else{sel.value=matching[idx?matching.length-1:0].id;const img=el('img');img.alt='Foto de seguimiento';const update=()=>{img.src=matching.find(p=>p.id===sel.value).image;};sel.onchange=update;update();col.append(sel,img);}comparison.append(col);}}
 pose.onchange=()=>{s.pose=pose.querySelector('select').value;showPhotos();};showPhotos();root.append(progress);
 const log=card('Historial');const list=el('div',null,'bj-log');
 for(const e of [...data.entries].filter(e=>e.date===s.date).reverse()){
  const line=el('div',null,'bj-log-row');line.dataset.kind=e.type;const text=el('div');text.append(el('strong',labels[e.type]+(e.name?' · '+e.name:e.pose?' · '+e.pose:'')));
  const values=fields[e.type].filter(([k])=>k!=='name'&&e[k]!=null).map(([k,l])=>l+': '+e[k]);if(e.notes)values.push(e.notes);text.append(el('small',values.join(' · '),'page-note'));
  line.append(text,button('Eliminar',()=>{if(confirm('¿Eliminar este registro privado?'))void persist({...s.data,entries:s.data.entries.filter(r=>r.id!==e.id)});}));list.append(line);
 }if(!list.childElementCount)list.append(el('p','No hay registros privados para esta fecha.','page-note'));log.append(list);root.append(log);
 const backup=card('Tus datos');backup.append(el('p','Este diario usa almacenamiento privado por cuenta dentro del navegador, no es un sistema de cifrado ni una copia en la nube.','page-note'));backup.append(el('p','La copia incluye fotos y datos personales sin cifrar. Guárdala en un lugar seguro. El navegador puede borrar datos locales; no hay sincronización de este diario entre equipos.','page-note'),button('Exportar copia JSON',()=>download(s.data)));
 const imp=input('Restaurar copia JSON','backup','file');imp.querySelector('input').accept='.json,application/json';imp.onchange=async()=>{try{const file=imp.querySelector('input').files[0];if(!file||file.size>100*1024*1024)throw Error('Archivo no válido o demasiado grande.');const incoming=JSON.parse(await file.text());if(!validBackup(incoming))throw Error('Copia no válida.');if(active()&&confirm('¿Reemplazar el diario local por esta copia?'))await persist({version:1,entries:incoming.entries,settings:{interval:[14,28,42,56].includes(incoming.settings?.interval)?incoming.settings.interval:28,goal:typeof incoming.settings?.goal==='string'?incoming.settings.goal.slice(0,180):'',proteinGoal:Number.isFinite(incoming.settings?.proteinGoal)&&incoming.settings.proteinGoal>=1&&incoming.settings.proteinGoal<=500?incoming.settings.proteinGoal:null,calorieGoal:Number.isFinite(incoming.settings?.calorieGoal)&&incoming.settings.calorieGoal>0&&incoming.settings.calorieGoal<=10000?incoming.settings.calorieGoal:null,strengthGoal:Number.isFinite(incoming.settings?.strengthGoal)&&incoming.settings.strengthGoal>=1&&incoming.settings.strengthGoal<=7?incoming.settings.strengthGoal:null}});}catch(e){if(active())status.textContent=e.message;}};backup.append(imp,button('Borrar diario local',()=>{if(confirm('¿Eliminar todas las comidas, medidas, ejercicios y fotos locales?'))void persist(empty());}));root.append(backup);
 const health=card('Actividad del iPhone');health.append(el('p','Importa un archivo JSON desde Archivos o Atajos, o registra los totales manualmente en Progreso. No hay conexión directa a Apple Salud. Formato: {"date":"AAAA-MM-DD","steps":5000,"activeKcal":300,"sleep":7.5}. Campos numéricos opcionales; no se suman varias importaciones del mismo día.','page-note'));
 const healthStatus=el('p','','page-note');healthStatus.setAttribute('role','status');const healthFile=input('Importar resumen diario','health','file');healthFile.querySelector('input').accept='.json,application/json';
 healthFile.onchange=async()=>{try{const file=healthFile.querySelector('input').files[0];if(!file||file.size>100000)throw Error('Archivo no válido.');const v=JSON.parse(await file.text());if(!v||typeof v.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v.date)||!Number.isFinite(Date.parse(v.date))||day(new Date(v.date+'T12:00:00'))!==v.date||v.date>day())throw Error('Fecha no válida.');const row={id:crypto.randomUUID(),type:'checkin',date:v.date,source:'health-summary',notes:'Resumen importado desde archivo'};for(const [k,max] of [['steps',200000],['activeKcal',10000],['sleep',24]])if(v[k]!=null){if(!Number.isFinite(v[k])||v[k]<0||v[k]>max)throw Error('Valor no válido: '+k);row[k]=v[k];}if(!['steps','activeKcal','sleep'].some(k=>row[k]!=null))throw Error('No hay valores para importar.');if(!active())return;s.date=v.date;const entries=s.data.entries.filter(e=>!(e.type==='checkin'&&e.source==='health-summary'&&e.date===v.date));if(!await persist({...s.data,entries:[...entries,row]}))healthStatus.textContent='No se pudo importar.';}catch(e){healthStatus.textContent=e.message;}};
 health.append(healthFile,healthStatus,link('Ingresar manualmente','#recomposicion'));root.append(health);
 if(s.view==='hoy'){controls.before(coach);for(const c of [personal,train,entry,progress,log,backup])c.remove();}
 if(s.view==='entrenar'){train.append(link('Abrir carrera GPS','#inicio'));for(const c of [coach,personal,progress,backup,health])c.remove();}
 if(s.view==='comidas'){for(const c of [coach,personal,train,progress,backup,health])c.remove();}
 if(s.view==='recomposicion'){for(const c of [coach,train,health])c.remove();root.prepend(link('Estadísticas GPS','#estadisticas'));}
 if(s.view==='entrenar'||s.view==='comidas'){for(const line of [...list.children]){if(line.dataset.kind&&!(s.view==='entrenar'?['exercise','run']:['meal']).includes(line.dataset.kind))line.remove();}if(!list.childElementCount)list.append(el('p','Aún no hay registros de esta categoría.','page-note'));}
}
export function renderBodyJournal(root,{owner,runs,view='hoy',weight}){
 if(!root)return;
 const prev=sessions.get(root);
 const typeFor=v=>v==='entrenar'?'exercise':v==='comidas'?'meal':'checkin';
 if(prev?.owner===owner){prev.runs=runs;prev.weight=weight;if(prev.view!==view){clearInterval(prev.timer);prev.view=view;prev.type=typeFor(view);if(prev.data)draw(root,prev);}else prev.updateGps?.();return;}
 if(prev)clearInterval(prev.timer);
 const s={owner,runs,weight,view,date:day(),type:typeFor(view),pose:'Frente',busy:false};sessions.set(root,s);root.replaceChildren();
 if(!owner){const link=el('a','Ir a mi perfil','quiet-button');link.href='#perfil';const map=el('a','Abrir mapa GPS','secondary-button');map.href='#inicio';root.append(el('p','Inicia sesión para separar tu entrenador y diario de otras cuentas de este dispositivo. Puedes seguir usando el GPS sin cuenta.','page-note'),link,map);return;}
 root.append(el('p','Abriendo tu diario privado…','page-note'));
 read(owner).then(data=>{if(sessions.get(root)!==s)return;s.data=data||empty();draw(root,s);}).catch(()=>{if(sessions.get(root)===s)root.replaceChildren(el('p','El almacenamiento local no está disponible. Vuelve a abrir Raztro en un navegador compatible.','page-note'));});
}
