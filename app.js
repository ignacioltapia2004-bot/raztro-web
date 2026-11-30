import { storedOwner, sessionAccount, changeAccount, rankRows, ownMark, shareMark, syncRuns, eraseCloud } from './cloud.js';
import { smoothFix, currentPace, segmentCalories, warmup, stickerPng, readRoutine, routineCalendar, enableRoutineNotifications, downloadBlob } from './run-tools.js';
import { createPlan, readPlan, beginnerSession, phaseAt, readWeight } from './training.js';
import { SOCIAL, profileLink, readAvatar, prepareAvatar } from './profile.js';
import { setupPwa } from './pwa.js';
import { COURSES, DEMO_RIVALS, RULES, Territory, distance, polygonForTrack, sampleCourse } from './geo.js';
import { GameMap } from './map.js';
import { LiveLocation, START_ACCURACY, STALE_AFTER, trackFixStatus } from './location.js';

const owner = storedOwner();
const GUEST_STORE = 'runn-club-zones-v1';
const GUEST_SETTINGS = 'runn-club-settings-v1';
const STORE_KEY = owner ? 'raztro-runs:' + owner : GUEST_STORE;
const SETTINGS_KEY = owner ? 'raztro-settings:' + owner : GUEST_SETTINGS;
const DRAFT_KEY = 'autosave_active_run';
const PRIVACY_KEY = 'raztro-gps-consent-v1';
let gpsConsent = false;
try { gpsConsent = localStorage.getItem(PRIVACY_KEY) === 'yes'; } catch {}
let transition = false;
let syncing;
let syncTimer;
const $ = (id) => document.getElementById(id);
const number = new Intl.NumberFormat('es-CL');
const decimals = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 2 });
const dates = new Intl.DateTimeFormat('es-CL', { day: 'numeric', month: 'short', year: 'numeric' });
const map = new GameMap($('map-canvas'), $('map-tiles'), $('map-scale'), $('map-attribution'));

const iconPaths = {
  download: '<path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18m-13 5 2.5 2.5L16 13"/>',
  activity: '<path d="M2 12h5l3-7 4 14 3-7h5"/>',
  home: '<path d="m3 10 9-7 9 7v10H3Zm6 10v-6h6v6"/>',
  chart: '<path d="M3 4v16h18M8 16v-4m5 4V8m5 8v-6"/>',
  history: '<path d="M3 11a9 9 0 1 1 1 6M3 6v5h5m4-3v5l3 2"/>',
  user: '<circle cx="12" cy="8" r="3.5"/><path d="M4 21v-2a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v2"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M10 3h4l1 3 3 1 2.5-1 2 3.5-2 2v3l2 2-2 3.5-2.5-1-3 1-1 3h-4l-1-3-3-1-2.5 1-2-3.5 2-2v-3l-2-2 2-3.5 2.5 1 3-1Z" transform="translate(1 1) scale(.91)"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  pin: '<path d="M19 10c0 5-7 11-7 11s-7-6-7-11a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  target: '<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4"/>',
  play: '<path d="m9 5 10 7-10 7Z" fill="currentColor" stroke="none"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/>',
  trophy: '<path d="M8 21h8m-4-4v4M7 4h10v8a5 5 0 0 1-10 0Zm0 2H3v3a4 4 0 0 0 4 4m10-7h4v3a4 4 0 0 1-4 4"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
};

function icon(element, name) {
  element.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${iconPaths[name]}</svg>`;
}
document.querySelectorAll('[data-icon]').forEach(element => icon(element, element.dataset.icon));

function saneZone(zone) {
  return zone && typeof zone.id === 'string' && typeof zone.name === 'string'
    && Number.isFinite(zone.area) && Number.isFinite(zone.newArea) && Number.isFinite(zone.date)
    && Array.isArray(zone.points) && zone.points.length >= 3 && zone.points.length <= 7000
    && zone.points.every(point => point && Number.isFinite(point.lat) && Math.abs(point.lat) <= 90
      && Number.isFinite(point.lon) && Math.abs(point.lon) <= 180);
}

function saneActivity(run) {
  return run && ['demo','gps'].includes(run.mode) && typeof run.name === 'string'
    && Number.isFinite(run.date) && Number.isFinite(run.length) && run.length >= 0
    && Number.isFinite(run.elapsed) && run.elapsed >= 0;
}

function normalizeRun(run) {
  const id = typeof run.id === 'string' && run.id ? run.id
    : ['legacy',run.mode,run.date,run.elapsed,run.length,run.zoneId ?? ''].join(':');
  return {...run,id,points:Array.isArray(run.points) ? run.points.filter(validPoint).slice(0,RULES.maxPoints) : []};
}
function validPoint(p) {
  return p && Number.isFinite(p.lat) && Math.abs(p.lat)<=90 && Number.isFinite(p.lon) && Math.abs(p.lon)<=180;
}

function loadHistory(key = STORE_KEY) {
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    return {
      demo: Array.isArray(saved?.demo) ? saved.demo.filter(saneZone) : [],
      gps: Array.isArray(saved?.gps) ? saved.gps.filter(saneZone) : [],
      runs: Array.isArray(saved?.runs) ? saved.runs.filter(saneActivity).map(normalizeRun) : [],
      next: Number.isSafeInteger(saved?.next) && saved.next >= 0 ? saved.next % COURSES.length : 0,
    };
  } catch {
    return { demo: [], gps: [], runs: [], next: 0 };
  }
}

function loadSettings() {
  let saved;
  try { saved = JSON.parse(localStorage.getItem(SETTINGS_KEY)); } catch {}
  return {
    mode: saved?.mode === 'demo' ? 'demo' : 'gps',
    alias: typeof saved?.alias === 'string' ? saved.alias.slice(0,24) : '',
    streets: saved?.streets === true,
    awake: saved?.awake !== false,
    weight: readWeight(saved?.weight) ?? 70,
    routine: readRoutine(saved?.routine),
    profileAt: typeof saved?.profileAt === 'string' ? saved.profileAt : '',
    photo: readAvatar(saved?.photo),
    links: Object.fromEntries(Object.keys(SOCIAL).map(kind => [kind,profileLink(kind,saved?.links?.[kind])])),
    plan: readPlan(saved?.plan),
    follow: saved?.follow !== false,
    circle: saved?.circle !== false,
  };
}

const preferences = loadSettings();
let lastProfile = JSON.stringify(profileData(preferences));
const history = loadHistory();
const territory = { demo: new Territory(history.demo), gps: new Territory(history.gps) };
const state = {
  mode: preferences.mode,
  view: null,
  order: 'total',
  run: null,
  last: null,
  selected: null,
  focusMetrics: false,
};
const live = new LiveLocation(window.isSecureContext ? navigator.geolocation : null, onLocation);
const club = { entries: [], own: null, status: 'loading', request: null, saving: null };

function updateShareForm() {
  $('share-button').textContent = club.saving === 'share' ? 'Guardando…'
    : club.own ? 'Actualizar marca' : 'Compartir marca';
  $('remove-score').textContent = club.saving === 'remove' ? 'Retirando…' : 'Retirar mi marca';
  $('share-button').disabled = Boolean(!owner || club.saving || history.gps.length === 0);
  $('remove-score').hidden = !club.own;
  $('remove-score').disabled = Boolean(club.saving);
  if (!owner) $('share-feedback').textContent = 'Inicia sesión para publicar tu marca en el ranking.';
}

async function refreshClub() {
  if (state.mode !== 'gps') return;
  club.request?.controller.abort();
  const controller = new AbortController();
  const request = { controller };
  const timeout = setTimeout(() => controller.abort(),8000);
  club.request = request;
  club.status = 'loading';
  renderRank();
  try {
    const runners = await rankRows(state.order,controller.signal);
    if (club.request !== request) return;
    club.entries = runners;
    club.status = 'ready';
  } catch {
    if (club.request === request) club.status = 'error';
  } finally {
    clearTimeout(timeout);
    if (club.request === request) {
      club.request = null;
      renderRank();
    }
  }
}

async function loadOwn() {
  if (!owner) return;
  try {
    club.own = await ownMark(owner);
    if (club.own && !$('runner-alias').value) $('runner-alias').value = club.own.alias;
    updateShareForm();
  } catch {}
}

async function changeMark(publish) {
  if (!owner || club.saving || transition) return;
  club.saving = publish ? 'share' : 'remove';
  updateShareForm();
  try {
    if (publish && !(await synchronize())) throw Error('Primero sincroniza tus carreras GPS.');
    const alias = $('runner-alias').value.trim();
    const ok = await shareMark(owner,alias,publish);
    if (!ok) throw Error('No hay conquistas GPS elegibles en tu cuenta.');
    club.own = publish ? {alias} : null;
    $('share-feedback').textContent = publish ? 'Tu marca aparece en el ranking.' : 'Marca retirada.';
    if (state.view === 'ranking') void refreshClub();
  } catch (error) { $('share-feedback').textContent = error.message; }
  finally { club.saving = null; updateShareForm(); }
}

function shareScore(event) {
  event.preventDefault();
  void changeMark(true);
}
function removeScore() { void changeMark(false); }

function saveHistory() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(history));
    return true;
  } catch {
    return false;
  }
}

function formatArea(meters) {
  return meters >= 100_000 ? `${decimals.format(meters / 1_000_000)} km²` : `${number.format(meters)} m²`;
}

function formatDistance(meters) {
  return meters >= 1000 ? `${decimals.format(meters / 1000)} km` : `${number.format(Math.round(meters))} m`;
}

function getStats(zones) {
  return {
    zones: zones.length,
    total: zones.reduce((sum, zone) => sum + zone.newArea, 0),
    best: zones.reduce((maximum, zone) => Math.max(maximum, zone.area), 0),
  };
}

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function setPlace(ordered, index, metric) {
  if (index === 0) return 1;
  return ordered[index][metric] === ordered[index-1][metric] ? setPlace(ordered, index-1, metric) : index+1;
}

function renderRank() {
  const isDemo = state.mode === 'demo';
  const scores = getStats(history[state.mode]);
  const self = { name: 'Tú', initials: 'TÚ', ...scores, self: true };
  const runners = isDemo
    ? [...DEMO_RIVALS, self].sort((a,b) => b[state.order] - a[state.order] || a.name.localeCompare(b.name,'es'))
    : club.status === 'ready' ? club.entries.map(entry => ({
      ...entry, self: entry.isSelf === true, name: entry.alias, initials: entry.alias.substring(0,2).toUpperCase(),
    })) : [];
  const loading = !isDemo && club.status === 'loading';
  const failed = !isDemo && club.status === 'error';
  $('rank-context').textContent = isDemo ? 'Simulación' : 'Top 30';
  $('rank-retry').hidden = !failed;
  $('rank-status').hidden = !loading;
  textIfChanged($('rank-status'),loading ? 'Cargando ranking…' : '');
  $('leaderboard').setAttribute('aria-busy',String(loading));
  if (loading) {
    $('leaderboard').replaceChildren(...Array.from({length: 3},() => {
      const row = node('li','rank-skeleton');
      row.setAttribute('aria-hidden','true');
      row.append(node('span','skeleton-avatar'),node('span','skeleton-name'),node('span','skeleton-score'));
      return row;
    }));
    updateShareForm();
    return;
  }
  $('rank-info').hidden = false;
  $('rank-info').textContent = isDemo ? 'Clasificación con rivales de prueba.' : 'Marcas de beta compartidas por sus corredores.';
  if (!isDemo && runners.length === 0) {
    const messages = {
      error: 'No pudimos cargar el ranking. Revisa tu conexión.',
      ready: 'Todavía no hay marcas GPS compartidas.',
    };
    $('leaderboard').replaceChildren(node('li','rank-message',messages[club.status]));
    updateShareForm();
    return;
  }
  $('leaderboard').replaceChildren(...runners.map((runner,index) => {
    const item = node('li',runner.self ? 'you' : '');
    const hasRank = !isDemo || !runner.self || runner.zones > 0;
    const place = node('span','place',hasRank ? String(setPlace(runners,index,state.order)).padStart(2,'0') : '—');
    const avatar = node('span',runner.self ? 'avatar me' : 'avatar',runner.initials);
    avatar.setAttribute('aria-hidden','true');
    if (runner.color) {
      avatar.style.background = runner.color + '2e';
      avatar.style.color = runner.color;
    }
    const value = state.order === 'zones'
      ? `${runner.zones} ${runner.zones === 1 ? 'zona' : 'zonas'}`
      : formatArea(runner[state.order]);
    item.append(place,avatar,node('strong','runner-name',runner.name),node('span','score',value));
    return item;
  }));
  updateShareForm();
}

const pageTitles = {
  inicio: 'Tu vuelta', plan: 'Mi plan', estadisticas: 'Progreso', ranking: 'Ranking',
  historial: 'Historial', perfil: 'Perfil', configuracion: 'Configuración',
};
const viewNodes = [...document.querySelectorAll('[data-view]')];
const navLinks = [...document.querySelectorAll('[data-nav]')];
const modeButtons = [...document.querySelectorAll('[data-mode]')];

function saveSettings(next = preferences) {
  try {
    const profile = JSON.stringify(profileData(next));
    if (profile !== lastProfile) next.profileAt = new Date().toISOString();
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
    if (profile !== lastProfile) scheduleSync();
    lastProfile = profile;
    return true;
  } catch {
    return false;
  }
}

function elapsedTime(run) {
  return run?.elapsed ?? (run ? (run.hiddenAt ?? performance.now()) - run.started : 0);
}

function formatClock(milliseconds, alwaysHours = false) {
  const seconds = Math.max(0,Math.floor(milliseconds/1000));
  const clock = [Math.floor(seconds / 60) % 60, seconds % 60];
  if (seconds >= 3600 || alwaysHours) clock.unshift(Math.floor(seconds / 3600));
  return clock.map(part => String(part).padStart(2,'0')).join(':');
}

function setFeedback(message, tone = '') {
  const target = $('run-feedback');
  target.hidden = !message;
  target.dataset.tone = tone;
  if (target.textContent !== message) target.textContent = message;
}

function setStatus(target, text, tone = 'idle') {
  target.dataset.tone = tone;
  if (target.textContent !== text) target.textContent = text;
}

function textIfChanged(element, text) {
  if (element.textContent !== text) element.textContent = text;
}

function currentFixAge() {
  return live.fix ? Math.max(0,Date.now()-live.fix.timestamp) : null;
}

function drawMap() {
  const age = currentFixAge();
  map.update({
    zones: history[state.mode],
    active: state.run?.points ?? state.last?.points ?? [],
    preview: state.mode === 'demo' ? COURSES[history.next].points : [],
    runStatus: state.run ? 'running' : state.last ? 'ended' : 'idle',
    selected: state.selected,
    fix: state.mode === 'gps' ? live.fix : null,
    stale: age > STALE_AFTER,
    showAccuracy: preferences.circle,
  });
}

function renderDockGps() {
  const note = $('dock-gps');
  const messages = {
    off: '',
    locating: 'Buscando una señal GPS.',
    coarse: 'GPS impreciso. La ruta espera una mejor señal.',
    blocked: 'Permite la ubicación para registrar la ruta.',
    unavailable: 'Sin señal GPS. La ruta espera una nueva lectura.',
    unsupported: 'La ubicación no está disponible en este navegador.',
  };
  const message = currentFixAge() > STALE_AFTER
    ? 'Ubicación desactualizada. Esperando señal.'
    : messages[live.status] ?? '';
  note.hidden = state.mode !== 'gps' || state.view !== 'inicio' || !message;
  textIfChanged(note,note.hidden ? '' : message);
}

function renderLocation() {
  renderDockGps();
  const fix = live.fix;
  const age = currentFixAge();
  const isDemo = state.mode === 'demo';
  $('location-panel').hidden = isDemo;
  if (isDemo) {
    $('location-name').textContent = 'Temuco, Chile';
    $('location-detail').textContent = 'Mapa de simulación';
    return;
  }
  const stale = age > STALE_AFTER;
  const status = {
    off: ['Inactiva','idle',''],
    locating: ['Buscando','idle','Esperando una lectura del navegador.'],
    ready: ['En vivo','good',''],
    coarse: ['Aproximada','warn','La señal del dispositivo es demasiado amplia para trazar una carrera.'],
    blocked: ['Sin permiso','warn','Habilita la ubicación para este sitio y en los ajustes del dispositivo.'],
    unavailable: ['Sin señal','warn','El dispositivo aún no entrega una ubicación. Vuelve a intentar.'],
    unsupported: ['No disponible','warn','Abre Raztro con HTTPS en un navegador compatible.'],
  };
  const blockedInPreview = live.status === 'blocked' && window.top !== window.self;
  const [label,tone,message] = stale
    ? ['Última posición','warn','Esperando una lectura nueva del navegador.']
    : status[live.status];
  setStatus($('fix-badge'),label,tone);
  $('fix-accuracy').textContent = fix ? `± ${formatDistance(Math.ceil(fix.accuracy))}` : '—';
  $('fix-message').hidden = !message;
  $('fix-message').dataset.tone = tone;
  textIfChanged($('fix-message'),blockedInPreview ? 'Abre Raztro en una pestaña propia para revisar el permiso de ubicación.' : message);
  $('location-tab').hidden = !blockedInPreview;
  $('locate').disabled = live.status === 'locating' && !fix;
  $('locate-label').textContent = fix ? 'Centrar mi posición' : 'Mostrar mi ubicación';
  const streetsVisible = preferences.streets && navigator.onLine;
  const realMap = streetsVisible || fix || state.selected || history.gps.length || state.run?.points.length;
  $('location-name').textContent = fix ? 'Tu posición' : realMap ? 'Mapa de actividad' : 'Temuco, Chile';
  $('location-detail').textContent = fix
    ? stale ? 'Última lectura recibida' : live.status === 'coarse' ? 'Estimación del navegador' : 'Ubicación en vivo'
    : realMap ? (streetsVisible ? 'Calles de OpenStreetMap' : 'Vista de coordenadas') : 'Mapa de referencia';
  renderFixAge(age);
}

function renderFixAge(age) {
  const suffix = age === null ? '—' : age < 2000 ? 'Ahora' : age < 60_000
    ? `Hace ${Math.floor(age/1000)} s` : `Hace ${Math.floor(age/60_000)} min`;
  textIfChanged($('fix-age'),suffix);
}

function showMetrics() {
  const run = state.run ?? state.last;
  $('run-distance').textContent = formatDistance(run?.length ?? 0);
  $('run-return-label').textContent = run?.session ? 'Ritmo prom.' : 'Al inicio';
  $('run-return').textContent = run?.session
    ? run.length >= 20 ? `${formatClock(elapsedTime(run)*1000/run.length)} /km` : '—'
    : run?.points.length ? formatDistance(distance(run.points[0],run.points.at(-1))) : '—';
  $('pocket-distance').textContent = formatDistance(run?.length ?? 0);
  $('run-calories').textContent = run?.calories > 0 ? number.format(Math.round(run.calories)) : '—';
  drawMap();
  showClock();
}

function showClock() {
  const clock = formatClock(elapsedTime(state.run ?? state.last));
  $('run-time').dataset.long = String(clock.length > 5);
  textIfChanged($('run-time'),clock);
  textIfChanged($('pocket-time'),clock);
  if (state.run?.mode === 'gps') {
    const pace = currentPace(state.run.points);
    textIfChanged($('pace-current'),pace === null ? '—' : paceLabel(pace));
    textIfChanged($('pace-average'),averagePace(state.run));
  }
  textIfChanged($('run-label'),state.run ? 'Terminar' : 'Correr');
  const run = state.run;
  $('training-live').hidden = !run?.session;
  if (!run?.session) return;
  const elapsed = elapsedTime(run)/1000;
  const phase = phaseAt(run.session,elapsed);
  if (!phase) {
    if (document.visibilityState === 'visible') endRun('Sesión completada.','good');
    return;
  }
  textIfChanged($('training-phase'),phase.label);
  textIfChanged($('training-countdown'),formatClock(Math.ceil(phase.remaining)*1000));
  textIfChanged($('training-next'),phase.next ? 'Sigue: ' + phase.next : 'Último tramo');
  $('training-progress').value = 100 * elapsed/run.session.seconds;
}

function showControls() {
  const isDemo = state.mode === 'demo';
  for (const button of modeButtons) {
    button.setAttribute('aria-pressed',String(button.dataset.mode === state.mode));
    button.disabled = Boolean(state.run);
  }
  if (state.run) setStatus($('mode-status'),'En carrera','good');
  else if (state.last?.zone) setStatus($('mode-status'),'Zona conquistada','good');
  else setStatus($('mode-status'),state.last ? 'Finalizada' : 'Lista');
  $('basemap').hidden = isDemo;
  $('basemap').setAttribute('aria-pressed',String(preferences.streets));
  $('basemap').disabled = !navigator.onLine;
  $('basemap').title = navigator.onLine ? 'Calles de OpenStreetMap' : 'Las calles requieren conexión';
  $('basemap').setAttribute('aria-label',preferences.streets ? 'Ocultar calles' : 'Mostrar calles');
  $('focus-metrics').hidden = !state.run;
  $('live-pace').hidden = !state.run || isDemo;
  $('pocket-open').hidden = !state.run || isDemo;
  $('focus-metrics').setAttribute('aria-pressed',String(state.focusMetrics));
  $('focus-metrics').textContent = state.focusMetrics ? 'Ver mapa' : 'Ver solo métricas';
  $('map-window').closest('.map-card').hidden = state.focusMetrics;
  document.querySelector('.home').dataset.running = String(Boolean(state.run));
  $('run-options').hidden = Boolean(state.run);
  $('calorie-setup').hidden = isDemo || Boolean(preferences.weight);
  $('view-zone').hidden = !state.last?.zone;
  $('run-button').dataset.running = String(Boolean(state.run));
  $('run-button').setAttribute('aria-label',state.run ? 'Terminar carrera' : 'Correr');
  icon($('run-icon'),state.run ? 'stop' : 'play');
  $('history-context').textContent = isDemo ? 'Simulación' : 'Ubicación real';
  $('setting-awake').checked = preferences.awake;
  $('setting-follow').checked = preferences.follow;
  $('setting-circle').checked = preferences.circle;
  $('setting-streets').checked = preferences.streets;
  renderLocation();
  showClock();
}

function showTerritory() {
  const stats = getStats(history[state.mode]);
  $('total-area').textContent = formatArea(stats.total);
  $('total-zones').textContent = number.format(stats.zones);
}

function openZone(zone) {
  state.selected = zone;
  go('inicio');
  map.resize();
  drawMap();
  map.showZone(zone);
}

function activitySummary(title, subtitle, value, symbol, click) {
  const entry = node(click ? 'button' : 'div',click ? 'zone-item' : 'history-row');
  if (click) {
    entry.type = 'button';
    entry.addEventListener('click',click);
  }
  const glyph = node('span','row-icon');
  glyph.dataset.icon = symbol;
  icon(glyph,symbol);
  const caption = node('span');
  caption.append(node('strong','',title),node('small','',subtitle));
  entry.append(glyph,caption,node('span','row-value',value));
  return entry;
}

function renderHistory() {
  const zonesById = new Map(history[state.mode].map(zone => [zone.id,zone]));
  const activities = history.runs.filter(run => run.mode === state.mode).map(run => {
    const zone = zonesById.get(run.zoneId);
    return activitySummary(run.name,
      `${dates.format(run.date)} · ${zone ? 'Zona conquistada' : 'Actividad registrada'}${run.calories > 0 ? ` · ${number.format(run.calories)} kcal est.` : ''}`,
      `${formatClock(run.elapsed)} / ${formatDistance(run.length)}`,
      'activity',zone ? () => openZone(zone) : null);
  });
  $('activity-list').replaceChildren(...(activities.length ? activities : [node('p','empty-state','Aquí aparecerán tus carreras al terminarlas.')]));
  const zones = history[state.mode].map(zone => activitySummary(zone.name,
    `${dates.format(zone.date)} · ${formatArea(zone.newArea)} nuevos`,formatArea(zone.area),'pin',() => openZone(zone)));
  $('zone-list').replaceChildren(...(zones.length ? zones : [node('p','empty-state','Aún no tienes zonas conquistadas.')]));
}

function renderStats() {
  const activities = history.runs.filter(run => run.mode === state.mode);
  const distanceTotal = activities.reduce((sum,run) => sum+run.length,0);
  const duration = activities.reduce((sum,run) => sum+run.elapsed,0);
  const stats = getStats(history[state.mode]);
  const cards = [
    ['Carreras',number.format(activities.length)],['Distancia total',formatDistance(distanceTotal)],['Tiempo total',formatClock(duration,true)],
    ['Zonas conquistadas',number.format(stats.zones)],['Superficie total',formatArea(stats.total)],['Mayor zona',formatArea(stats.best)],
  ];
  const energy = activities.reduce((sum,run) => sum+(Number.isFinite(run.calories) && run.calories > 0 ? run.calories : 0),0);
  if (energy) cards.push(['Calorías estimadas',number.format(energy) + ' kcal']);
  $('summary-grid').replaceChildren(...cards.map(([title,value]) => {
    const panel = node('div','panel summary-card');
    panel.append(node('span','',title),node('strong','',value));
    return panel;
  }));
  const date = new Date();
  date.setHours(0,0,0,0);
  date.setDate(date.getDate()-6);
  const days = [];
  for (let index = 0; index < 7; index += 1) {
    const start = new Date(date);
    date.setDate(date.getDate()+1);
    const length = activities.reduce((sum,run) => run.date >= +start && run.date < +date ? sum+run.length : sum,0);
    days.push({ start, length });
  }
  const weekday = new Intl.DateTimeFormat('es-CL',{weekday:'short'});
  const max = Math.max(1,...days.map(day => day.length));
  $('week-total').textContent = formatDistance(days.reduce((sum,day) => sum+day.length,0));
  $('week-chart').replaceChildren(...days.map(({start,length}) => {
    const day = node('div','chart-day');
    const bar = node('span','chart-bar');
    const fill = node('i');
    bar.setAttribute('aria-hidden','true');
    fill.style.height = `${length/max*100}%`;
    bar.append(fill);
    day.append(node('span','chart-value',formatDistance(length)),bar,node('small','',weekday.format(start)));
    return day;
  }));
}

let profilePhoto = preferences.photo;
let photoSelection = 0;

function avatar(target, photo, alias) {
  if (!photo) {
    target.textContent = alias ? alias.slice(0,2).toUpperCase() : 'TÚ';
    return;
  }
  const image = node('img');
  image.alt = '';
  image.src = photo;
  target.replaceChildren(image);
}

function profileFeedback(message, warning = false) {
  const field = $('profile-feedback');
  field.hidden = !message;
  field.textContent = message;
  field.dataset.tone = warning ? 'warn' : '';
}

function renderPhotoDraft() {
  avatar($('profile-preview'),profilePhoto,preferences.alias);
  $('profile-clear').hidden = !profilePhoto;
}

function renderProfile() {
  $('profile-name').textContent = preferences.alias || 'Tu perfil';
  $('profile-title').textContent = preferences.alias || 'Tu perfil';
  avatar($('profile-avatar'),preferences.photo,preferences.alias);
  profilePhoto = preferences.photo;
  renderPhotoDraft();
  $('profile-alias').value = preferences.alias;
  $('profile-weight').value = preferences.weight ?? '';
  for (const kind of Object.keys(SOCIAL)) $('profile-'+kind).value = preferences.links[kind];
  $('profile-links').replaceChildren(...Object.entries(SOCIAL).filter(([kind]) => preferences.links[kind])
    .map(([kind,{label}]) => {
      const link = node('a','quiet-button',label);
      link.href = preferences.links[kind];
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      return link;
    }));
  if (!$('runner-alias').value) $('runner-alias').value = club.own?.alias ?? preferences.alias;
}

let editingPlan = false;

function planNotice(message, warning = false) {
  const field = $('plan-notice');
  field.hidden = !message;
  field.textContent = message;
  field.dataset.tone = warning ? 'warn' : '';
}

function renderPlan() {
  const plan = preferences.plan;
  const current = plan && beginnerSession(plan);
  $('plan-empty').hidden = Boolean(plan) && !editingPlan;
  $('plan-current').hidden = !plan;
  if (!plan) return;
  const goal = plan.days * 8;
  $('plan-progress').max = goal;
  $('plan-progress').value = plan.done;
  $('plan-count').textContent = `${plan.done} de ${goal} sesiones`;
  $('plan-week').textContent = current ? `Semana ${current.week} de 8` : 'Plan completado';
  $('plan-up-next').textContent = current
    ? `Sesión ${current.day} de ${plan.days} esta semana · ${Math.ceil(current.seconds/60)} min`
    : 'Completaste las ocho semanas.';
  $('plan-session').hidden = !current;
  $('plan-start').disabled = Boolean(state.run);
  $('plan-rebuild').disabled = Boolean(state.run);
  if (current) {
    const rows = [
      ['Calentamiento','5 min caminando'],
      ['Intervalos',`${current.repeats} × ${formatClock(current.jog*1000)} trote + ${formatClock(current.walk*1000)} caminata`],
      ['Vuelta a la calma','5 min caminando'],
    ];
    $('plan-intervals').replaceChildren(...rows.map(([label,value]) => {
      const row = node('div');
      row.append(node('dt','',label),node('dd','',value));
      return row;
    }));
  }
  $('plan-calendar').replaceChildren(...Array.from({length:8},(_,week) => {
    const session = beginnerSession(plan,week * plan.days);
    const done = Math.max(0,Math.min(plan.days,plan.done-week*plan.days));
    const item = node('li','',`Semana ${week+1} · ${done}/${plan.days} sesiones · trote de ${formatClock(session.jog*1000)}`);
    if (current?.week === week+1) item.setAttribute('aria-current','step');
    return item;
  }));
}

let wakeLock;
let wakePending = false;

async function syncWakeLock() {
  const eligible = () => state.run && state.mode === 'gps' && document.visibilityState === 'visible';
  if (!eligible()) {
    const lock = wakeLock;
    wakeLock = undefined;
    await lock?.release().catch(() => {});
    return;
  }
  if (wakeLock || wakePending || !navigator.wakeLock) return;
  wakePending = true;
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (!eligible()) {
      await lock.release();
      return;
    }
    wakeLock = lock;
    lock.addEventListener('release',() => {
      if (wakeLock === lock) wakeLock = undefined;
    },{once:true});
  } catch {
    // The browser can deny the request due to settings or power state.
  } finally {
    wakePending = false;
  }
}

function navigate(section) {
  const view = Object.hasOwn(pageTitles,section) ? section : 'inicio';
  if (state.view === view) return;
  state.view = view;
  renderDockGps();
  $('page-title').textContent = pageTitles[view];
  for (const panel of viewNodes) panel.hidden = panel.dataset.view !== view;
  for (const link of navLinks) {
    if (link.dataset.nav === view) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
  if (view === 'ranking') {
    if (state.mode === 'gps') void refreshClub();
    else renderRank();
  } else if (view === 'estadisticas') renderStats();
  else if (view === 'historial') renderHistory();
  else if (view === 'plan') renderPlan();
  else if (view === 'perfil') {
    renderProfile();
    void loadOwn();
    renderAccount();
  }
  if (view === 'configuracion') renderRoutine();
  window.scrollTo(0,0);
}

function go(view) {
  if (window.location.hash !== '#' + view) window.location.hash = view;
  navigate(view);
}

function endRun(message, tone) {
  const run = state.run;
  if (!run) return;
  run.elapsed = elapsedTime(run);
  if (run.timer !== null) window.clearInterval(run.timer);
  state.run = null;
  if ($('pocket').open) $('pocket').close();
  state.last = run;
  state.focusMetrics = false;
  void syncWakeLock();
  const plan = preferences.plan;
  if (run.session && run.elapsed >= run.session.seconds*1000 && plan?.done === run.session.index) {
    const next = { ...plan, done: plan.done+1 };
    if (saveSettings({ ...preferences, plan: next })) preferences.plan = next;
    else {
      message += ' El navegador no pudo guardar el avance del plan.';
      tone = 'warn';
    }
  }
  if (run.elapsed >= 1000 || run.points.length) {
    const record = {
      id:run.id, mode:state.mode,
      name:run.session ? `Semana ${run.session.week} · Sesión ${run.session.day}` : run.course?.name ?? 'Carrera',
      date:Date.now(), length:run.length, elapsed:Math.min(run.elapsed,RULES.maxDuration), points:run.points,
      zoneId:run.zone?.id ?? null, calories:run.calories ? Math.round(run.calories) : null,
      pending:Boolean(owner && state.mode === 'gps'),
    };
    history.runs.unshift(record);
    if (!saveHistory()) {
      message += ' El navegador no pudo guardar el historial. La última copia disponible sigue en el borrador.';
      tone = 'warn';
    } else clearDraft();
    scheduleSync();
  } else clearDraft();
  setFeedback(message,tone);
  showControls();
  showMetrics();
  showTerritory();
  renderHistory();
  renderStats();
  renderRank();
  renderPlan();
  if (run.elapsed >= 1000 || run.points.length) showSummary(run);
}

function completeCircuit(run) {
  const polygon = polygonForTrack(run.points);
  if (!polygon) {
    endRun('El recorrido se cruza. Para conquistar, dibuja un circuito simple.','warn');
    return;
  }
  const { area, newArea } = territory[state.mode].claim(polygon);
  if (newArea < RULES.newArea) {
    endRun(area >= RULES.newArea
      ? 'Circuito cerrado · menos de 1.000 m² nuevos.'
      : 'Circuito cerrado · área menor a 1.000 m².','warn');
    return;
  }
  const zone = {
    id: globalThis.crypto?.randomUUID?.() ?? String(Date.now()),
    name: run.course?.name ?? `Zona ${history.gps.length + 1}`,
    date: Date.now(),
    points: polygon.map(({lat,lon}) => ({lat,lon})),
    area,
    newArea,
  };
  history[state.mode].unshift(zone);
  run.zone = zone;
  if (state.mode === 'gps') $('share-feedback').textContent = 'Puedes compartir tu nueva marca.';
  endRun(`+${formatArea(newArea)} de territorio nuevo.`,'good');
}

function accept(point) {
  const run = state.run;
  const previous = run.points.at(-1);
  const initial = run.points[0];
  const back = initial ? distance(initial,point) : 0;
  const segment = previous ? distance(previous,point) : 0;
  run.points.push(point);
  run.length += segment;
  if (previous && run.weight) {
    run.calories += segmentCalories(run.weight,segment,(point.timestamp-previous.timestamp)/1000);
  }
  saveDraft(run);
  if (run.length > RULES.maxLength || run.points.length >= RULES.maxPoints) {
    endRun('Límite de distancia o puntos por circuito.','warn');
    return;
  }
  if (back >= RULES.leave) run.left = true;
  const near = back <= RULES.closure && (state.mode === 'demo' || point.accuracy <= START_ACCURACY);
  const closed = !run.near && near && run.left && run.length >= RULES.length && run.points.length >= 4;
  run.near = near;
  if (!run.session && closed) {
    completeCircuit(run);
    return;
  }
  setFeedback(!run.session && run.left && run.length >= RULES.length
    ? 'Vuelve al inicio para cerrar el circuito.' : '');
  showMetrics();
}

function startSimulation(run) {
  const samples = sampleCourse(run.course.points);
  let index = 0;
  const step = () => {
    if (state.run !== run) return;
    if (index < samples.length) accept(samples[index++]);
    else endRun('La simulación terminó con el circuito abierto.','warn');
  };
  run.timer = window.setInterval(step, matchMedia('(prefers-reduced-motion: reduce)').matches ? 45 : 98);
  step();
}

function onLocation(fix) {
  if (state.mode !== 'gps') return;
  renderLocation();
  drawMap();
  if (!state.run || state.run.hiddenAt != null) return;
  if (!fix) {
    if (live.status === 'blocked') setFeedback('Cronómetro activo. Falta el permiso para trazar la ruta.','warn');
    if (live.status === 'unavailable') setFeedback('Cronómetro activo. Esperando señal de ubicación.','warn');
    if (live.status === 'unsupported') setFeedback('Cronómetro activo. Ubicación no disponible en este navegador.','warn');
    return;
  }
  const run = state.run;
  if (!run.raw.length && fix.timestamp < run.fixAfter) return;
  const result = trackFixStatus(run.raw.at(-1) ?? run.points.at(-1),fix);
  if (result === 'accept') {
    if (run.fixAfter > (run.points.at(-1)?.timestamp ?? 0) && run.points.length
      && distance(run.points.at(-1),fix)>20) {
      endRun('Se interrumpió el GPS mientras la app estaba oculta. Guardamos el recorrido registrado.','warn');
      return;
    }
    accept(smoothFix(run.raw,fix));
  }
  else if (result === 'coarse') setFeedback('Cronómetro activo. Esperando una posición más precisa.','warn');
  else if (result === 'gap') endRun(state.run.session
    ? 'Se perdió la señal. Puedes repetir la sesión desde Mi plan.'
    : 'Se perdió la señal en parte del recorrido. Tiempo guardado.','warn');
  else if (result === 'jump') setFeedback('Esperando una lectura estable.','warn');
}

function switchMode(mode) {
  if (state.run || state.mode === mode) return;
  state.mode = mode;
  preferences.mode = mode;
  saveSettings();
  if (mode === 'demo') {
    club.request?.controller.abort();
    club.request = null;
    live.stop();
  }
  state.last = null;
  state.selected = null;
  map.setMode(mode,preferences.follow);
  map.setStreets(preferences.streets && navigator.onLine);
  setFeedback('');
  showControls();
  showMetrics();
  showTerritory();
  renderStats();
  renderHistory();
  renderRank();
  if (mode === 'gps') {
    void resumeAuthorizedLocation();
    if (state.view === 'ranking') void refreshClub();
  }
}

function toggleRun() {
  if (state.run) {
    endRun('Carrera guardada.');
    return;
  }
  if (!transition && !$('warmup').open) warmup(() => askGps(startRun));
}

function startRun(session = null) {
  if (transition || state.run) return;
  const course = state.mode === 'demo' ? COURSES[history.next] : null;
  state.selected = null;
  state.last = null;
  state.focusMetrics = false;
  $('map-options').open = false;
  setFeedback('');
  go('inicio');
  const run = state.run = {
    id:crypto.randomUUID(), mode:state.mode, raw:[], fixAfter:Date.now(), near:false,
    points: [], length: 0, left: false, timer: null, course, session,
    started: performance.now(), hiddenAt: null, calories: 0,
    weight: state.mode === 'gps' ? preferences.weight : null,
  };
  showControls();
  showMetrics();
  if (course) {
    history.next = (history.next + 1) % COURSES.length;
    map.recenter();
    startSimulation(run);
  } else {
    void syncWakeLock();
    if (preferences.follow) map.recenter();
    saveDraft(run);
    live.start();
  }
}

function locate() {
  state.selected = null;
  drawMap();
  map.recenter();
  if (state.mode === 'gps') askGps(() => live.start());
}

async function resumeAuthorizedLocation() {
  if (!gpsConsent || state.mode !== 'gps' || live.status !== 'off') return;
  try {
    const permission = await navigator.permissions?.query({name:'geolocation'});
    if (permission?.state === 'granted' && state.mode === 'gps' && live.status === 'off') live.start();
  } catch {}
}

for (const element of modeButtons) element.addEventListener('click', () => switchMode(element.dataset.mode));
for (const element of document.querySelectorAll('[data-rank]')) {
  element.addEventListener('click', () => {
    state.order = element.dataset.rank;
    for (const button of document.querySelectorAll('[data-rank]')) button.setAttribute('aria-pressed',String(button === element));
    if (state.mode === 'gps') void refreshClub();
    else renderRank();
  });
}

$('run-button').addEventListener('click',toggleRun);
$('rank-retry').addEventListener('click',() => void refreshClub());
$('view-zone').addEventListener('click',() => {
  const zone = state.last?.zone;
  if (!zone) return;
  openZone(zone);
  $('map-window').scrollIntoView({block: 'nearest'});
});
$('share-score').addEventListener('submit',shareScore);
$('remove-score').addEventListener('click',removeScore);
$('locate').addEventListener('click',locate);
$('zoom-in').addEventListener('click',() => map.changeZoom(1));
$('zoom-out').addEventListener('click',() => map.changeZoom(-1));
$('recenter').addEventListener('click',locate);
$('calorie-setup').addEventListener('click',event => {
  event.preventDefault();
  go('perfil');
  $('profile-edit').open = true;
  $('profile-weight').focus();
});
$('focus-metrics').addEventListener('click',() => {
  if (!state.run) return;
  state.focusMetrics = !state.focusMetrics;
  showControls();
  map.resize();
});
$('profile-file').addEventListener('change',async event => {
  const file = event.target.files[0];
  if (!file) return;
  const version = ++photoSelection;
  $('profile-save').disabled = true;
  profileFeedback('Preparando foto…');
  try {
    const photo = await prepareAvatar(file);
    if (version !== photoSelection) return;
    profilePhoto = photo;
    renderPhotoDraft();
    profileFeedback('Foto lista. Guarda el perfil para aplicarla.');
  } catch (error) {
    if (version === photoSelection) {
      profileFeedback(error.message === 'Elige una foto de hasta 15 MB.'
        ? error.message : 'La foto no se pudo abrir. Prueba un archivo JPEG o PNG.',true);
    }
  } finally {
    if (version === photoSelection) $('profile-save').disabled = false;
  }
});
$('profile-clear').addEventListener('click',() => {
  photoSelection += 1;
  profilePhoto = '';
  $('profile-file').value = '';
  $('profile-save').disabled = false;
  renderPhotoDraft();
  profileFeedback('Guarda el perfil para quitar la foto.');
});
$('profile-form').addEventListener('submit',event => {
  event.preventDefault();
  const input = $('profile-alias');
  const alias = input.value.normalize('NFC').trim();
  if (alias.length < 2) {
    input.focus();
    profileFeedback('Usa al menos dos caracteres para el apodo.',true);
    return;
  }
  const links = {};
  for (const [kind,{label}] of Object.entries(SOCIAL)) {
    const field = $('profile-'+kind);
    const raw = field.value.trim();
    links[kind] = profileLink(kind,raw);
    if (raw && !links[kind]) {
      field.focus();
      profileFeedback(`Revisa el enlace de ${label}. Usa una dirección HTTPS válida.`,true);
      return;
    }
  }
  const previous = preferences.alias;
  const next = { ...preferences, alias, links, photo: profilePhoto, weight: readWeight($('profile-weight').value) };
  if (!saveSettings(next)) {
    profileFeedback('El navegador no pudo guardar el perfil.',true);
    return;
  }
  Object.assign(preferences,next);
  showControls();
  if (!$('runner-alias').value || $('runner-alias').value === previous) $('runner-alias').value = alias;
  $('profile-file').value = '';
  renderProfile();
  profileFeedback('Perfil guardado.');
});

$('plan-form').addEventListener('submit',event => {
  event.preventDefault();
  if (state.run) {
    planNotice('Termina tu actividad antes de cambiar el plan.',true);
    return;
  }
  const plan = createPlan(Number($('plan-level').value),Number($('plan-days').value),preferences.plan);
  if (!saveSettings({ ...preferences, plan })) {
    $('plan-error').textContent = 'El navegador no pudo guardar el plan.';
    return;
  }
  $('plan-error').textContent = '';
  preferences.plan = plan;
  editingPlan = false;
  renderPlan();
  planNotice('Plan guardado en este dispositivo.');
});
$('plan-rebuild').addEventListener('click',() => {
  if (!preferences.plan || state.run) return;
  $('plan-level').value = preferences.plan.level;
  $('plan-days').value = preferences.plan.days;
  editingPlan = !editingPlan;
  renderPlan();
  if (editingPlan) $('plan-level').focus();
});
$('plan-start').addEventListener('click',() => {
  const session = preferences.plan && beginnerSession(preferences.plan);
  if (!session || state.run) return;
  switchMode('gps');
  warmup(() => askGps(() => startRun(session)));
});

function setStreets(enabled) {
  preferences.streets = enabled;
  map.setStreets(enabled && navigator.onLine);
  saveSettings();
  showControls();
}
$('basemap').addEventListener('click',() => setStreets(!preferences.streets));
$('setting-awake').addEventListener('change',event => {
  preferences.awake = event.target.checked;
  saveSettings();
  void syncWakeLock();
});
$('setting-streets').addEventListener('change',event => setStreets(event.target.checked));
$('setting-follow').addEventListener('change',event => {
  preferences.follow = event.target.checked;
  map.follow = preferences.follow;
  if (preferences.follow && state.mode === 'gps' && live.fix) {
    state.selected = null;
    drawMap();
    map.recenter();
  }
  saveSettings();
});
$('setting-circle').addEventListener('change',event => {
  preferences.circle = event.target.checked;
  saveSettings();
  drawMap();
});

window.addEventListener('hashchange',() => navigate(window.location.hash.slice(1)));
window.addEventListener('pagehide',() => {
  if (state.run) saveDraft(state.run);
  if (state.mode === 'gps') live.stop();
});
window.addEventListener('pageshow',() => {
  if (state.run?.mode === 'gps' && gpsConsent) live.start();
  else void resumeAuthorizedLocation();
});
document.addEventListener('visibilitychange',() => {
  const run = state.run;
  if (run && state.mode === 'gps') {
    if (document.visibilityState !== 'visible') {
      run.hiddenAt = performance.now();
      saveDraft(run);
    } else if (run.hiddenAt != null) {
      run.started += performance.now()-run.hiddenAt;
      run.hiddenAt = null;
      run.fixAfter = Date.now();
      run.raw = [];
      saveDraft(run);
      live.refresh();
    }
  }
  void syncWakeLock();
});
let wasStale = false;
let lastRefresh = 0;
window.setInterval(() => {
  if (state.run && state.run.hiddenAt == null) {
    if (elapsedTime(state.run) >= RULES.maxDuration) endRun('Límite de cuatro horas por carrera.','warn');
    else showClock();
  }
  if (state.mode !== 'gps' || !live.fix) return;
  const age = currentFixAge();
  renderFixAge(age);
  const stale = age > STALE_AFTER;
  if (stale !== wasStale) {
    wasStale = stale;
    renderLocation();
    drawMap();
  }
  const now = Date.now();
  if (age > 20_000 && now-lastRefresh > 20_000 && document.visibilityState === 'visible') {
    lastRefresh = now;
    live.refresh();
  }
},250);

restoreDraft();
map.setMode(state.mode,preferences.follow);
map.setStreets(preferences.streets && navigator.onLine);
if (new URLSearchParams(location.hash.slice(1)).has('access_token')) window.history.replaceState(null,'','#perfil');
navigate(window.location.hash.slice(1));
showControls();
showMetrics();
showTerritory();
renderRank();
renderProfile();

setupPwa({
  onInstallHelp: () => {
    go('configuracion');
    $('pwa-panel').scrollIntoView({block: 'nearest'});
  },
  isRunning: () => Boolean(state.run),
  onConnectionChange: () => {
    map.setStreets(preferences.streets && navigator.onLine);
    showControls();
    drawMap();
  },
});

function paceLabel(ms) {
  const seconds=Math.round(ms/1000);
  return Number.isFinite(seconds) && seconds>0
    ? `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')} min/km` : '—';
}

function averagePace(run) {
  return run.length>=3.5 ? paceLabel(elapsedTime(run)*1000/run.length) : '—';
}

function askGps(action) {
  if (state.mode !== 'gps' || gpsConsent) { action(); return; }
  const dialog=$('privacy');
  $('privacy-accept').onclick=() => {
    gpsConsent=true;
    try { localStorage.setItem(PRIVACY_KEY,'yes'); } catch {}
    dialog.close();
    action();
  };
  if (!dialog.open) dialog.showModal();
}

function draftKey() { return owner ? DRAFT_KEY + ':' + owner : DRAFT_KEY; }

function saveDraft(run) {
  if (run.mode!=='gps') return;
  const {id,points,length,left,near,session,calories,weight}=run;
  try {
    localStorage.setItem(draftKey(),JSON.stringify({
      id,points,length,left,near,session,calories,weight,elapsed:elapsedTime(run),
    }));
  } catch {
    setFeedback('No queda espacio para guardar nuevos puntos en este navegador.','warn');
  }
}

function clearDraft() {
  try { localStorage.removeItem(draftKey()); } catch {}
}

function restoreDraft() {
  if (!gpsConsent) return;
  let draft;
  try { draft=JSON.parse(localStorage.getItem(draftKey())); } catch { return; }
  if (!draft || typeof draft.id!=='string' || !Array.isArray(draft.points)
    || !draft.points.every(p=>validPoint(p)&&Number.isFinite(p.timestamp))
    || draft.points.length>RULES.maxPoints || !Number.isFinite(draft.elapsed)
    || draft.elapsed<0 || draft.elapsed>RULES.maxDuration
    || !Number.isFinite(draft.length) || draft.length<0) return;
  if (history.runs.some(row=>row.id===draft.id)) { clearDraft(); return; }
  state.mode='gps';
  state.run={...draft,mode:'gps',raw:[],fixAfter:Date.now(),course:null,timer:null,
    hiddenAt:null,started:performance.now()-draft.elapsed,calories:Math.max(0,Number(draft.calories)||0)};
  window.history.replaceState(null,'','#inicio');
  setFeedback('Carrera recuperada. Buscando una nueva señal GPS.','good');
  live.start();
  void syncWakeLock();
}

function showSummary(run) {
  if (document.visibilityState!=='visible') return;
  const dialog=$('finish-summary');
  const metrics=[
    ['Distancia',formatDistance(run.length)],['Ritmo promedio',averagePace(run)],
    ['Tiempo',formatClock(run.elapsed)],['Zona conquistada',formatArea(run.zone?.area ?? 0)],
  ];
  $('finish-metrics').replaceChildren(...[...metrics,['Calorías estimadas',run.mode==='gps' ? Math.round(run.calories)+' kcal' : '—']].map(([label,value])=>{
    const line=document.createElement('div');
    line.append(node('dt','',label),node('dd','',value));
    return line;
  }));
  const download=$('sticker-save'), share=$('sticker-share'), status=$('sticker-status');
  let sticker;
  status.textContent='Preparando sticker…';
  download.disabled=true;
  share.hidden=true;
  download.onclick=()=>{ if (sticker) downloadBlob(sticker,'raztro-carrera.png'); };
  share.onclick=async ()=>{
    try { await navigator.share({files:[sticker]}); }
    catch (error) { if (error.name!=='AbortError') status.textContent='Descarga el PNG y compártelo desde tu galería.'; }
  };
  stickerPng(run.zone?.points ?? run.points,Boolean(run.zone),metrics.map(([label,value])=>[label,value.replace(' min/km',' /km')]))
    .then(blob=>{
      if (state.last!==run) return;
      sticker=new File([blob],'raztro-carrera.png',{type:'image/png'});
      download.disabled=false;
      share.hidden=!(navigator.canShare && navigator.canShare({files:[sticker]}));
      status.textContent='';
    }).catch(()=>{ status.textContent='No se pudo crear el sticker en este navegador.'; });
  if (!dialog.open) dialog.showModal();
}

function renderRoutine() {
  const routine=preferences.routine;
  for (const box of $('routine-form').querySelectorAll('[name=days]')) box.checked=Boolean(routine?.days.includes(Number(box.value)));
  $('routine-time').value=routine?.time ?? '07:30';
  $('routine-ics').hidden=!routine;
}

function profileData(settings) {
  const {alias,weight,photo,links,plan,routine}=settings;
  return {alias,weight,photo,links,plan,routine};
}

function renderAccount() {
  $('account-form').hidden=Boolean(owner);
  $('account-sync').hidden=!owner;
  $('account-import').hidden=!owner || !loadHistory(GUEST_STORE).runs.some(run=>run.mode==='gps');
  $('account-logout').hidden=!owner;
}

function scheduleSync() {
  if (!owner || transition || !navigator.onLine) return;
  clearTimeout(syncTimer);
  syncTimer=setTimeout(()=>void synchronize(),600);
}

async function synchronize() {
  if (syncing) return syncing;
  if (!owner || !navigator.onLine || transition) return false;
  syncing=(async ()=>{
    try {
      if ((await sessionAccount())?.id!==owner) {
        $('account-status').textContent='La sesión caducó. Cierra sesión y vuelve a entrar para sincronizar.';
        return false;
      }
      const pending=history.runs.filter(run=>run.mode==='gps' && run.pending).map(run=>({
        run:{...run,pending:false}, zone:history.gps.find(zone=>zone.id===run.zoneId) ?? null,
      }));
      const profileStamp=preferences.profileAt;
      const result=await syncRuns(owner,pending,profileStamp ? {updated:profileStamp,payload:profileData(preferences)} : null);
      for (const id of new Set(pending.map(({run})=>run.id))) {
        const local=history.runs.find(run=>run.id===id);
        if (local) local.pending=false;
      }
      let changed=false;
      const runIds=new Set(history.runs.map(run=>run.id)), zoneIds=new Set(history.gps.map(zone=>zone.id));
      for (const remote of result.results) {
        if (saneActivity(remote.result) && typeof remote.result.id==='string' && !runIds.has(remote.result.id)) {
          history.runs.push(normalizeRun({...remote.result,pending:false}));
          runIds.add(remote.result.id);
          changed=true;
        }
        if (saneZone(remote.zone) && !zoneIds.has(remote.zone.id)) {
          history.gps.push(remote.zone);
          zoneIds.add(remote.zone.id);
          changed=true;
        }
      }
      if (changed) {
        history.runs.sort((a,b)=>b.date-a.date);
        history.gps.sort((a,b)=>b.date-a.date);
        territory.gps=new Territory(history.gps);
        showMetrics();
        showTerritory();
        renderHistory();
        renderStats();
      }
      saveHistory();
      if (result.settings && new Date(result.settings.updated_at)>new Date(preferences.profileAt || 0)) {
        const data=result.settings.payload;
        Object.assign(preferences,{
          alias:typeof data.alias==='string'?data.alias.slice(0,24):'',
          weight:readWeight(data.weight)??70, photo:readAvatar(data.photo),
          links:Object.fromEntries(Object.keys(SOCIAL).map(kind=>[kind,profileLink(kind,data.links?.[kind])])),
          plan:readPlan(data.plan), routine:readRoutine(data.routine),
          profileAt:new Date(result.settings.updated_at).toISOString(),
        });
        localStorage.setItem(SETTINGS_KEY,JSON.stringify(preferences));
        lastProfile=JSON.stringify(profileData(preferences));
        if (!$('profile-edit').open) renderProfile();
        renderPlan();
        renderRoutine();
      }
      $('account-status').textContent='Tus carreras y perfil están sincronizados.';
      if (state.view==='ranking' && state.mode==='gps') void refreshClub();
      return true;
    } catch {
      $('account-status').textContent='Sincronización pendiente. Verifica la conexión y la configuración de Supabase.';
      return false;
    }
  })();
  try { return await syncing; } finally { syncing=null; }
}

$('pocket-open').addEventListener('click',()=>{
  const dialog=$('pocket');
  dialog.showModal();
  void syncWakeLock();
});
$('pocket').addEventListener('cancel',event=>event.preventDefault());
let unlock;
const button=$('pocket-unlock');
function cancelUnlock() { clearTimeout(unlock); unlock=null; }
button.addEventListener('pointerdown',()=>{
  cancelUnlock();
  unlock=setTimeout(()=>$('pocket').close(),900);
});
for (const event of ['pointerup','pointercancel','pointerleave','blur']) button.addEventListener(event,cancelUnlock);
button.addEventListener('click',event=>{ if (event.detail===0) $('pocket').close(); });
$('finish-close').onclick=()=>$('finish-summary').close();
$('privacy-close').onclick=()=>$('privacy').close();
$('privacy-open').onclick=()=>{
  $('privacy-accept').onclick=()=>{
    gpsConsent=true;
    try { localStorage.setItem(PRIVACY_KEY,'yes'); } catch {}
    $('privacy').close();
  };
  $('privacy').showModal();
};
$('routine-form').addEventListener('submit',event=>{
  event.preventDefault();
  const routine=readRoutine({time:$('routine-time').value,days:new FormData(event.target).getAll('days').map(Number)});
  const status=$('routine-status');
  if (!routine) { status.textContent='Selecciona al menos un día.'; return; }
  const next={...preferences,routine};
  if (!saveSettings(next)) { status.textContent='No pudimos guardar el horario.'; return; }
  Object.assign(preferences,next);
  renderRoutine();
  status.textContent='Rutina guardada.';
  void enableRoutineNotifications().then(message=>{ status.textContent=message; });
});
$('routine-ics').onclick=()=>{
  if (preferences.routine) downloadBlob(new Blob([routineCalendar(preferences.routine)],{type:'text/calendar;charset=utf-8'}),'raztro-rutina.ics');
};
$('account-form').addEventListener('submit',async event=>{
  event.preventDefault();
  if (state.run || transition || $('warmup').open) return;
  transition=true;
  const form=event.target;
  try {
    const action=event.submitter?.value==='signup'?'signup':'login';
    const password=$('account-password').value;
    if (action==='signup' && password.length<10) throw Error('Usa al menos 10 caracteres.');
    const result=await changeAccount(action,$('account-email').value,password);
    form.reset();
    if (result.changed) location.reload();
    else $('account-status').textContent='Confirma tu correo y luego inicia sesión.';
  } catch (error) { $('account-status').textContent=error.message; }
  finally { transition=false; }
});
$('account-sync').onclick=()=>void synchronize();
$('account-import').onclick=()=>{
  if (state.run || transition || syncing) return;
  const prior=loadHistory(GUEST_STORE);
  const known=new Set(history.runs.map(run=>run.id)), zones=new Set(history.gps.map(zone=>zone.id));
  history.runs.push(...prior.runs.filter(run=>run.mode==='gps'&&!known.has(run.id)).map(run=>({...run,pending:true})));
  history.runs.sort((a,b)=>b.date-a.date);
  history.gps.push(...prior.gps.filter(zone=>!zones.has(zone.id)));
  territory.gps=new Territory(history.gps);
  saveHistory();
  showTerritory();
  renderHistory();
  scheduleSync();
};
$('account-logout').onclick=async ()=>{
  if (state.run || transition || syncing || club.saving || $('warmup').open) return;
  transition=true;
  try { await changeAccount('logout'); location.reload(); }
  catch { $('account-status').textContent='Conéctate a internet e intenta cerrar sesión nuevamente.'; }
  finally { transition=false; }
};
$('erase-data').onclick=async ()=>{
  const notice=$('erase-status');
  if (state.run || transition || syncing || club.saving || $('warmup').open) {
    notice.textContent='Termina la carrera o espera que finalice la sincronización.';
    return;
  }
  if (!confirm(owner ? '¿Borrar tu historial, perfil, horario y ranking en tu cuenta y sus copias en este navegador?'
    : '¿Borrar tu historial, perfil y horario de este navegador?')) return;
  transition=true;
  try {
    if (owner) await eraseCloud(owner);
    for (const key of [STORE_KEY,SETTINGS_KEY,draftKey(),PRIVACY_KEY,...(owner ? [] : ['runn-club-ranking-token-v1'])])
      localStorage.removeItem(key);
    location.reload();
  } catch { notice.textContent='El borrado no se completó. Revisa tu conexión y tu sesión.'; }
  finally { transition=false; }
};
window.addEventListener('online',scheduleSync);
renderAccount();
scheduleSync();
