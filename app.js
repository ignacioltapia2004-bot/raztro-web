import { renderBodyJournal, eraseBodyJournal } from './body-progress.js';
import { recordedRoutes, suggestions } from './routes.js';
import { buildGpx } from './gpx.js';
import { sessionAccount, watchAuth, changeAccount, signInWithProvider, requestPasswordReset, updatePassword, rankRows, ownMark, shareMark, syncRuns, eraseCloud, deleteOwnAccount, communityZones as fetchCommunityZones, myPublishedZoneIds, watchSharedZones, publishZone, communityRouteApi } from './cloud.js';
import { smoothFix, currentPace, segmentCalories, stickerImage, readRoutine, routineCalendar, enableRoutineNotifications, downloadBlob, uuidV4 } from './run-tools.js';
import { readWeight } from './training.js';
import { SOCIAL, profileLink, readAvatar, prepareAvatar, authFeedback, passwordValidation } from './profile.js';
import { setupPwa } from './pwa.js';
import { RULES, Territory, distance, polygonForTrack } from './geo.js';
import { GameMap } from './map.js';
import { LiveLocation, START_ACCURACY, STALE_AFTER, trackFixStatus } from './location.js';

const GUEST_STORE = 'runn-club-zones-v1';
const GUEST_SETTINGS = 'runn-club-settings-v1';
let owner = null;
let authUser = null;
let STORE_KEY = GUEST_STORE;
let SETTINGS_KEY = GUEST_SETTINGS;
const DRAFT_KEY = 'autosave_active_run';
const PRIVACY_KEY = 'raztro-gps-consent-v1';
const ZONE_PUBLICATION_QUEUE = 'raztro-zone-publication-queue-v1';
const LOCAL_DATA_VERSION = 2;
const localMigration = { runs: 0, zones: 0, backups: [], blocked: new Set() };
let gpsConsent = false;
try { gpsConsent = localStorage.getItem(PRIVACY_KEY) === 'yes'; } catch {}
let transition = false;
let syncing;
let syncTimer;
let syncRetryCount = 0;
let authReady = false;
let authExpired = false;
let deferredOwner;
let authStarted=false;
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
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2m6-10a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm7-7.8a4 4 0 0 1 0 7.6m3 10v-2a4 4 0 0 0-3-3.87"/>',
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
  const client_run_id = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(run.client_run_id ?? '')
    ? run.client_run_id : uuidV4();
  return {...run,id,client_run_id,points:Array.isArray(run.points) ? run.points.filter(validPoint).slice(0,RULES.maxPoints) : []};
}
function validPoint(p) {
  return p && Number.isFinite(p.lat) && Math.abs(p.lat)<=90 && Number.isFinite(p.lon) && Math.abs(p.lon)<=180;
}

function loadHistory(key = STORE_KEY) {
  try {
    const raw = localStorage.getItem(key);
    const saved = JSON.parse(raw);
    if (saved !== null && (typeof saved !== 'object' || Array.isArray(saved))) {
      localMigration.blocked.add(key);
      return { demo: [], gps: [], runs: [], next: 0 };
    }
    if (saved && !['demo','gps','runs'].some(name => Array.isArray(saved[name]))
        && !Number.isFinite(Number(saved.schemaVersion))) {
      localMigration.blocked.add(key);
      return { demo: [], gps: [], runs: [], next: 0 };
    }
    if (saved && ['demo','gps','runs'].some(name => saved[name] != null && !Array.isArray(saved[name]))) {
      localMigration.blocked.add(key);
      return { demo: [], gps: [], runs: [], next: 0 };
    }
    const next = {
      ...saved,
      schemaVersion: LOCAL_DATA_VERSION,
      demo: Array.isArray(saved?.demo) ? saved.demo.filter(saneZone) : [],
      gps: Array.isArray(saved?.gps) ? saved.gps.filter(saneZone) : [],
      runs: Array.isArray(saved?.runs) ? saved.runs.filter(saneActivity).map(normalizeRun) : [],
      next: 0,
    };
    const lostRecords = ['demo','gps','runs'].some(name => Array.isArray(saved?.[name]) && saved[name].length !== next[name].length);
    if (lostRecords && raw) {
      const backupKey = 'raztro-recovery-backup-v2:' + encodeURIComponent(key);
      try {
        if (!localStorage.getItem(backupKey)) localStorage.setItem(backupKey,raw);
        if (localStorage.getItem(backupKey) !== raw) localMigration.blocked.add(key);
        else if (!localMigration.backups.includes(backupKey)) localMigration.backups.push(backupKey);
      } catch { localMigration.blocked.add(key); }
    }
    const changedRuns = Array.isArray(saved?.runs) && saved.runs.some((run,index)=>run.client_run_id!==next.runs[index]?.client_run_id);
    const needsVersion = Number(saved?.schemaVersion || 0) < LOCAL_DATA_VERSION;
    if ((changedRuns || needsVersion || lostRecords) && !localMigration.blocked.has(key)) {
      const serialized = JSON.stringify(next);
      localStorage.setItem(key,serialized);
      const verify = JSON.parse(localStorage.getItem(key));
      if (verify?.schemaVersion !== LOCAL_DATA_VERSION || verify.runs?.length !== next.runs.length
          || verify.gps?.length !== next.gps.length || verify.demo?.length !== next.demo.length) {
        if (raw) localStorage.setItem(key,raw);
        localMigration.blocked.add(key);
      } else {
        localMigration.runs = Math.max(localMigration.runs,next.runs.length);
        localMigration.zones = Math.max(localMigration.zones,next.gps.length);
      }
    }
    return next;
  } catch {
    try { if (localStorage.getItem(key)) localMigration.blocked.add(key); } catch { localMigration.blocked.add(key); }
    return { demo: [], gps: [], runs: [], next: 0 };
  }
}

function loadSettings() {
  let saved;
  try { saved = JSON.parse(localStorage.getItem(SETTINGS_KEY)); } catch {}
  return {
    mode: 'gps',
    alias: typeof saved?.alias === 'string' ? saved.alias.slice(0,24) : '',
    streets: saved?.streets === true,
    awake: saved?.awake !== false,
    weight: readWeight(saved?.weight) ?? 70,
    routine: readRoutine(saved?.routine),
    profileAt: typeof saved?.profileAt === 'string' ? saved.profileAt : '',
    photo: readAvatar(saved?.photo),
    links: Object.fromEntries(Object.keys(SOCIAL).map(kind => [kind,profileLink(kind,saved?.links?.[kind])])),
    follow: saved?.follow !== false,
    circle: saved?.circle !== false,
  };
}

let preferences = loadSettings();
let lastProfile = JSON.stringify(profileData(preferences));
let history = loadHistory();
let territory = { demo: new Territory(history.demo), gps: new Territory(history.gps) };
const state = {
  mode: 'gps',
  view: null,
  order: 'total',
  run: null,
  last: null,
  selected: null,
  focusMetrics: false,
  showCommunityZones: true,
};
const live = new LiveLocation(window.isSecureContext ? navigator.geolocation : null, onLocation);
const club = { entries: [], own: null, status: 'loading', request: null, saving: null };
const community = { zones: [], publishedIds: new Set(), loading: false, fetchedAt: 0, lastBounds: '', error: false };
let communityRefreshTimer;
let communityRequest;
let zoneQueueBusy = false;
let zoneQueueRetryCount = 0;
let zoneForSharing = null;

function updateShareForm() {
  $('share-button').textContent = club.saving === 'share' ? 'Guardando…'
    : club.own ? 'Actualizar marca' : 'Compartir marca';
  $('remove-score').textContent = club.saving === 'remove' ? 'Retirando…' : 'Retirar mi marca';
  $('share-button').disabled = Boolean(!isAuthenticated() || club.saving || history.gps.length === 0);
  $('remove-score').hidden = !club.own;
  $('remove-score').disabled = Boolean(club.saving);
  if (!isAuthenticated()) $('share-feedback').textContent = 'Inicia sesión para publicar tu marca en el ranking.';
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
  } catch (error) {
    handleAuthFailure(error);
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
  if (!isAuthenticated()) return;
  try {
    club.own = await ownMark();
    if (club.own && !$('runner-alias').value) $('runner-alias').value = club.own.alias;
    updateShareForm();
  } catch (error) { handleAuthFailure(error); }
}

async function changeMark(publish) {
  if (!isAuthenticated()) { openAccount('publish'); return; }
  if (club.saving || transition) return;
  club.saving = publish ? 'share' : 'remove';
  updateShareForm();
  try {
    if (publish && !(await synchronize())) throw Error('Primero sincroniza tus carreras GPS.');
    const alias = $('runner-alias').value.trim();
    const ok = await shareMark(alias,publish);
    if (!ok) throw Error('No hay conquistas GPS elegibles en tu cuenta.');
    club.own = publish ? {alias} : null;
    $('share-feedback').textContent = publish ? 'Tu marca aparece en el ranking.' : 'Marca retirada.';
    if (state.view === 'ranking') void refreshClub();
  } catch (error) {
    handleAuthFailure(error);
    $('share-feedback').textContent = authFeedback(error);
  }
  finally { club.saving = null; updateShareForm(); }
}

function shareScore(event) {
  event.preventDefault();
  void changeMark(true);
}
function removeScore() { void changeMark(false); }

function saveHistory(next = history) {
  if (localMigration.blocked.has(STORE_KEY)) return false;
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(next));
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
  const runners = club.status === 'ready' ? club.entries.map(entry => ({
      ...entry, self: entry.isSelf === true, name: entry.alias, initials: entry.alias.substring(0,2).toUpperCase(),
    })) : [];
  const loading = club.status === 'loading';
  const failed = club.status === 'error';
  $('rank-context').textContent = 'Top 30';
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
  $('rank-info').textContent = 'Marcas de beta compartidas por sus corredores.';
  if (runners.length === 0) {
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
    const hasRank = !runner.self || runner.zones > 0;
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
  hoy: 'Hoy', entrenar: 'Entrenar', comidas: 'Comidas', recomposicion: 'Mi evolución',
  inicio: 'Correr', estadisticas: 'Progreso', ranking: 'Ranking',
  historial: 'Historial', perfil: 'Perfil', configuracion: 'Configuración',
};
const viewNodes = [...document.querySelectorAll('[data-view]')];
const navLinks = [...document.querySelectorAll('[data-nav]')];
const journalViews = new Set(['hoy','entrenar','comidas','recomposicion']);
const navParent = { historial: 'recomposicion', estadisticas: 'recomposicion', configuracion: 'perfil' };

function isAuthenticated() { return Boolean(authUser?.id && owner === authUser.id && !authExpired); }

function handleAuthFailure(error) {
  if (!error?.authExpired) return;
  authExpired=true;
  authUser=null;
  renderAccount();
  updateShareForm();
}

function sessionStoreKey(id) { return id ? `raztro-runs:${id}` : GUEST_STORE; }
function sessionSettingsKey(id) { return id ? `raztro-settings:${id}` : GUEST_SETTINGS; }

function persistLocalContext() {
  saveHistory();
  try { localStorage.setItem(SETTINGS_KEY,JSON.stringify(preferences)); } catch {}
}

function switchLocalOwner(nextOwner) {
  if (owner === nextOwner) return false;
  if (state.run) {
    deferredOwner = nextOwner;
    return false;
  }
  persistLocalContext();
  owner = nextOwner;
  STORE_KEY = sessionStoreKey(owner);
  SETTINGS_KEY = sessionSettingsKey(owner);
  preferences = loadSettings();
  lastProfile = JSON.stringify(profileData(preferences));
  history = loadHistory();
  if (owner) {
    history.runs = history.runs.map(run=>({...run,user_id:run.user_id ?? owner}));
    saveHistory();
  }
  territory = {demo:new Territory(history.demo),gps:new Territory(history.gps)};
  state.mode = 'gps';
  map.setMode('gps',preferences.follow);
  map.setStreets(preferences.streets && navigator.onLine);
  state.last = null;
  state.selected = null;
  club.entries = [];
  club.own = null;
  club.status = 'loading';
  renderProfile();
  renderStats();
  renderHistory();
  renderRank();
  showControls();
  showMetrics();
  showTerritory();
  if (!state.run) restoreDraft();
  renderRouteOptions();
  return true;
}

function openAccount(intent='profile') {
  if (state.run || transition) {
    $('account-status').textContent='Termina la carrera antes de cambiar o crear una cuenta.';
    return;
  }
  try {
    sessionStorage.setItem('post_auth_intent',intent);
    sessionStorage.setItem('raztro_return_tab',state.view || 'perfil');
  } catch {}
  $('account-modal-feedback').textContent='';
  $('account-form').hidden=false;
  $('recovery-email-form').hidden=true;
  $('account-entry').hidden=false;
  $('account-modal-title').textContent='Cuenta RAZTRO';
  $('account-submit').textContent='Iniciar sesión';
  $('account-submit').value='login';
  $('account-create-link').textContent='Crear cuenta';
  $('account-password').autocomplete='current-password';
  if (!$('account-modal').open) $('account-modal').showModal();
}

function clearOAuthUrl() {
  const url = new URL(location.href);
  for (const key of ['code','error','error_code','error_description','state']) url.searchParams.delete(key);
  if (/access_token|refresh_token|token_type|expires_in/.test(url.hash)) url.hash='';
  historyReplace(url);
}

function historyReplace(url) {
  window.history.replaceState(null,'',url.pathname+url.search+url.hash);
}

function restorePostAuthIntent() {
  let intent='',tab='';
  try {
    intent=sessionStorage.getItem('post_auth_intent') || '';
    tab=sessionStorage.getItem('raztro_return_tab') || '';
    sessionStorage.removeItem('post_auth_intent');
    sessionStorage.removeItem('raztro_return_tab');
  } catch {}
  if (intent==='sync') {
    go('perfil');
    void synchronize();
  } else if (intent==='publish' || intent==='ranking') {
    go('ranking');
  } else if (intent==='ranking') go('ranking');
  else if (intent==='profile') go('perfil');
  else if (intent.startsWith('share-zone:')) {
    go('historial');
    const zone = history.gps.find(item => item.id === intent.slice('share-zone:'.length));
    if (zone) openZoneSharing(zone);
    else { go('perfil'); $('account-status').textContent='Importa tus carreras guardadas en este dispositivo y luego podrás publicar su zona.'; }
  } else if (pageTitles[tab]) go(tab);
  $('account-modal').close();
  clearOAuthUrl();
}

function importDecisionKey(id) { return `raztro-import-decision:${id}`; }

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

const routeUI = { id:null, visible:true };
let catalogHistory, catalogSize=-1, personalCatalog=[];
const publicRouteState={available:false,status:'loading',visible:true,items:[],bounds:'',request:0,loadedAt:0};
let publicRouteTimer;
async function refreshPublicRoutes(force=false) {
  if (state.run || !map.width || !map.height)return;
  if (!navigator.onLine) { publicRouteState.status='offline'; renderRouteOptions(); return; }
  const bounds=map.getBounds();
  const key=[bounds.south,bounds.west,bounds.north,bounds.east].map(x=>x.toFixed(3)).join(',');
  if(!force && key===publicRouteState.bounds && Date.now()-publicRouteState.loadedAt<60_000)return;
  const request=++publicRouteState.request;
  publicRouteState.bounds=key;
  publicRouteState.loadedAt=Date.now();
  try {
    const items=await communityRouteApi().list(bounds);
    if(request!==publicRouteState.request)return;
    publicRouteState.available=true;
    publicRouteState.status='ready';
    publicRouteState.items=items;
    if (routeUI.id?.startsWith('community:') && !routeById(routeUI.id) && !state.run) routeUI.id=null;
  } catch(error) {
    if(request!==publicRouteState.request)return;
    publicRouteState.status=error?.code==='COMMUNITY_ROUTES_UNAVAILABLE'?'disabled':'error';
    publicRouteState.available=false;
    publicRouteState.items=[];
  }
  renderRouteOptions();
  drawMap();
}
function publicRouteChoices() {
  const minutes=Number($('time-goal').value);
  return publicRouteState.items.filter(route=>!minutes || route.minutes<=minutes).slice(0,6);
}
function routeCatalog() {
  if (catalogHistory!==history.runs || catalogSize!==history.runs.length) {
    catalogHistory=history.runs;
    catalogSize=history.runs.length;
    personalCatalog=recordedRoutes(catalogHistory);
  }
  return personalCatalog;
}
const routeById=id=>routeCatalog().find(route=>route.id===id) ?? publicRouteState.items.find(route=>route.id===id);
const matchingRoutes=()=>suggestions($('time-goal').value,routeCatalog());
const timePills=[...document.querySelectorAll('[data-time]')];
function setRunTime(value) {
  $('time-goal').value=value;
  $('time-goal-label').textContent=Number(value)>0 ? value+' minutos seleccionados' : '15, 25 o 40 minutos';
  for(const button of timePills) button.setAttribute('aria-pressed',String(button.dataset.time===value));
}
for(const button of timePills) button.addEventListener('click',()=>{
  if(state.run)return;
  setRunTime(button.dataset.time);
  if(![...matchingRoutes(),...publicRouteChoices()].some(route=>route.id===routeUI.id))routeUI.id=null;
  renderRouteOptions();drawMap();
});
function setLayersFromStorage() {
  try {
    routeUI.visible = localStorage.getItem('raztro-layer-routes') !== 'off';
    publicRouteState.visible = localStorage.getItem('raztro-layer-public-routes') !== 'off';
    state.showCommunityZones = localStorage.getItem('raztro-layer-zones') !== 'off';
  } catch {}
}
function routeFavorites() {
  try {
    const ids=JSON.parse(localStorage.getItem('raztro-route-favorites:'+(owner ?? 'guest')));
    return Array.isArray(ids) ? ids.filter(routeById) : [];
  } catch { return []; }
}
function renderRouteOptions() {
  const active=Boolean(state.run);
  $('routes-panel').hidden=active;
  $('community-routes-panel').hidden=active;
  $('public-map-shortcut').hidden=active;
  $('routes-body').hidden=!routeUI.visible;
  $('routes-toggle').setAttribute('aria-pressed',String(routeUI.visible));
  $('routes-toggle').textContent=routeUI.visible ? 'Rutas: visibles' : 'Rutas: ocultas';
  const choices=matchingRoutes();
  const selected=routeById(routeUI.id);
  const favs=routeFavorites();
  const list=$('routes-list');
  const routeButton=route=>{
    const button=node('button','quiet-button',route.title+' · '+formatDistance(route.length)+' · ~'+route.minutes+' min'+(route.repeats>1?' · '+route.repeats+' salidas':''));
    button.type='button';
    button.setAttribute('aria-pressed',String(route.id===routeUI.id));
    button.addEventListener('click',()=>selectRoute(route));
    return button;
  };
  list.replaceChildren(...choices.map(routeButton));
  const publicChoices=publicRouteChoices();
  const toggle=$('public-routes-toggle');
  toggle.hidden=!publicRouteState.available;
  toggle.setAttribute('aria-pressed',String(publicRouteState.visible));
  toggle.textContent=publicRouteState.visible?'En el mapa':'Fuera del mapa';
  $('community-routes-list').replaceChildren(...publicChoices.map((route,index)=>{
    const button=node('button','public-route-card');
    button.type='button';
    button.setAttribute('aria-pressed',String(route.id===routeUI.id));
    button.append(node('strong','','Ruta pública '+(index+1)), node('small','',formatDistance(route.length)+' · ~'+route.minutes+' min'));
    button.addEventListener('click',()=>selectRoute(route));
    return button;
  }));
  const messages={
    loading:'Buscando rutas de la comunidad…',
    offline:'Conéctate a internet para ver las rutas públicas.',
    disabled:'Las rutas comunitarias todavía no están habilitadas.',
    error:'No pudimos cargar las rutas públicas. Vuelve a abrir el mapa para reintentar.',
    ready:publicChoices.length?'Aportes de corredores. Revisa el acceso antes de salir.':'Aún no hay rutas públicas que coincidan con esta zona y tu tiempo.',
  };
  textIfChanged($('community-routes-status'),messages[publicRouteState.status]);
  const actionHome=$(selected?.community?'public-route-selection':'private-route-selection');
  if($('route-detail').parentElement!==actionHome) actionHome.append($('route-detail'),$('route-actions'));
  if(!choices.length)list.append(node('p','page-note',routeCatalog().length ? 'Ninguna ruta guardada coincide con ese tiempo. Prueba otra meta o corre libre.' : 'Guarda una carrera GPS continua para poder repetir su recorrido aquí.'));
  $('route-detail').hidden=!selected;
  $('route-actions').hidden=!selected;
  if(selected){
    const d=live.fix && live.fix.accuracy<=START_ACCURACY && currentFixAge()<=STALE_AFTER ? ' · Inicio a '+formatDistance(distance(live.fix,selected.points[0]))+' en línea recta' : '';
    $('route-detail').textContent=selected.start+' · '+formatDistance(selected.length)+' · aprox. '+selected.minutes+(selected.community?' min a 7 min/km':' min según tu registro')+d+'. Comprueba el acceso y las condiciones.';
    $('route-save').hidden=Boolean(selected.community);
    $('route-save').setAttribute('aria-pressed',String(favs.includes(selected.id)));
    $('route-save').textContent=favs.includes(selected.id)?'Quitar de favoritas':'Guardar favorita';
  }
  $('route-favorites').replaceChildren(...favs.map(id=>{
    const route=routeById(id);
    const button=node('button','quiet-button',route.title);
    button.type='button';
    button.disabled=active;
    button.addEventListener('click',()=>{
      if(state.run)return;
      if(!matchingRoutes().some(x=>x.id===route.id))setRunTime('0');
      go('inicio'); selectRoute(route);
    });
    return button;
  }));
  if(!favs.length)$('route-favorites').append(node('p','page-note','Guarda una sugerencia desde Inicio para repetirla aquí.'));
}
function selectRoute(route) {
  if(state.run)return;
  routeUI.id=route.id;
  if(route.community) publicRouteState.visible=true;
  else routeUI.visible=true;
  try {localStorage.setItem(route.community?'raztro-layer-public-routes':'raztro-layer-routes','on');} catch {}
  state.selected=null;
  renderRouteOptions(); drawMap(); map.showZone(route);
}
function offerGpx(run,button,status) {
  button.hidden=!(run.mode==='gps' && run.points?.length);
  $('gpx-privacy').hidden=button.hidden;
  button.onclick=()=>{
    const gpx=buildGpx(run);
    if(!gpx){status.textContent='No hay puntos GPS válidos para exportar.';return;}
    downloadBlob(new Blob([gpx],{type:'application/gpx+xml'}),'raztro-carrera.gpx');
    status.textContent='Archivo GPX preparado. Tú decides si lo compartes.';
  };
}

function drawMap() {
  const age = currentFixAge();
  map.update({
    zones: state.showCommunityZones ? history[state.mode] : state.selected ? history[state.mode].filter(zone=>zone.id===state.selected.id) : [],
    suggested: !state.selected ? (state.run
      ? [state.run.suggestedRoute ?? routeById(state.run.routeId)].filter(Boolean)
      : (routeUI.id && routeById(routeUI.id) ? [routeById(routeUI.id)] : [...matchingRoutes(),...publicRouteChoices()])
      ).filter(route=>route.community?publicRouteState.visible:routeUI.visible).map(route=>({...route,selected:route.id===(state.run?.routeId ?? routeUI.id)})) : [],
    active: state.run?.points ?? state.last?.points ?? [],
    preview: [],
    runStatus: state.run ? 'running' : state.last ? 'ended' : 'idle',
    selected: state.selected,
    fix: state.mode === 'gps' ? live.fix : null,
    stale: age > STALE_AFTER,
    showAccuracy: preferences.circle,
    ownerId: owner,
    communityZones: state.showCommunityZones ? community.zones : [],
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
  note.hidden = state.view !== 'inicio' || !message;
  textIfChanged(note,note.hidden ? '' : message);
}

function renderLocation() {
  renderDockGps();
  const fix = live.fix;
  const age = currentFixAge();
  $('location-panel').hidden = false;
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
  setStatus($('run-gps-badge'),'GPS '+label.toLowerCase(),tone);
  $('run-gps-status').hidden=!state.run;
  $('run-gps-retry').hidden=!state.run || !['blocked','unavailable','unsupported'].includes(live.status);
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
  $('run-return-label').textContent = 'Ritmo prom.';
  $('run-return').textContent = run?.length >= 20 ? `${formatClock(elapsedTime(run)*1000/run.length)} /km` : '—';
  $('pocket-distance').textContent = formatDistance(run?.length ?? 0);
  $('run-calories').textContent = run?.calories > 0 ? number.format(Math.round(run.calories)) : '—';
  drawMap();
  showClock();
}

function showClock() {
  const clock = formatClock(elapsedTime(state.run ?? state.last));
  const active = state.run;
  const goal = $('time-goal-status');
  goal.hidden = !active?.goalMinutes;
  if (!goal.hidden) {
    const remaining = Math.max(0, active.goalMinutes * 60_000 - elapsedTime(active));
    textIfChanged(goal, remaining ? 'Meta de tiempo · ' + formatClock(remaining) + ' restantes' : 'Meta de tiempo cumplida · tú decides cuándo finalizar');
    if (remaining <= active.goalMinutes * 30_000 && !active.halfway && !active.finalized) {
      active.halfway = true;
      $('time-goal-cue').hidden = false;
      saveDraft(active);
    }
  }
  $('run-time').dataset.long = String(clock.length > 5);
  textIfChanged($('run-time'),clock);
  textIfChanged($('pocket-time'),clock);
  if (state.run?.mode === 'gps') {
    const start = Math.max(0, state.run.points.findLastIndex(p=>p.breakBefore));
    const pace = state.run.signalLost || state.run.hiddenAt != null ? null : currentPace(state.run.points.slice(start));
    textIfChanged($('pace-current'),pace === null ? '—' : paceLabel(pace));
    textIfChanged($('pace-average'),averagePace(state.run));
  }
  const run = state.run;
}

function renderRunAction() {
  const needsGps = state.mode === 'gps' && ['blocked','unavailable'].includes(live.status);
  const label = state.run?.finalized ? 'Reintentar guardado' : state.run ? 'Finalizar y guardar' : needsGps ? 'Activar GPS' : 'Correr libre';
  textIfChanged($('run-label'),label);
  $('run-button').dataset.running = String(Boolean(state.run));
  $('run-button').setAttribute('aria-label',label);
  icon($('run-icon'),state.run ? 'stop' : needsGps ? 'target' : 'play');
}

function showControls() {
  const run = state.run;
  $('time-goal-picker').hidden = Boolean(run);
  if (run) $('time-goal-picker').open = false;
  $('routes-panel').hidden = Boolean(run);
  $('community-routes-panel').hidden = Boolean(run);
  $('public-map-shortcut').hidden = Boolean(run);
  $('time-goal-cue').hidden = !run?.halfway;
  $('run-pause').hidden = !run || Boolean(run.finalized || run.limit);
  $('run-pause').textContent = run?.hiddenAt != null ? 'Reanudar' : 'Pausar';
  $('claim-option').hidden = !run?.circuit || Boolean(run.hasGap) || Boolean(run.finalized);
  if (run?.finalized) setStatus($('mode-status'),'Sin guardar','warn');
  else if (run?.hiddenAt != null) setStatus($('mode-status'),'En pausa','warn');
  else if (run) setStatus($('mode-status'),'En carrera','good');
  else if (state.last?.zone) setStatus($('mode-status'),'Zona conquistada','good');
  else setStatus($('mode-status'),state.last ? 'Finalizada' : 'Lista');
  $('basemap').hidden = false;
  $('basemap').setAttribute('aria-pressed',String(preferences.streets));
  $('basemap').disabled = !navigator.onLine;
  $('basemap').title = navigator.onLine ? 'Calles de OpenStreetMap' : 'Las calles requieren conexión';
  $('basemap').setAttribute('aria-label',preferences.streets ? 'Ocultar calles' : 'Mostrar calles');
  $('community-zones-toggle').setAttribute('aria-pressed',String(state.showCommunityZones));
  $('community-zones-toggle').setAttribute('aria-label','Zonas');
  $('community-legend').hidden = !state.showCommunityZones;
  $('focus-metrics').hidden = !state.run;
  const detailsOpen = Boolean(state.run && !state.focusMetrics);
  $('run-return-metric').hidden = Boolean(state.run && !detailsOpen);
  $('run-calories-metric').hidden = Boolean(state.run && !detailsOpen);
  $('live-pace').hidden = !detailsOpen;
  $('run-gps-status').hidden = !state.run;
  $('run-gps-retry').hidden = !state.run || !['blocked','unavailable','unsupported'].includes(live.status);
  $('pocket-open').hidden = !state.run;
  $('focus-metrics').setAttribute('aria-pressed',String(state.focusMetrics));
  $('focus-metrics').textContent = state.focusMetrics ? 'Ver mapa y detalles' : 'Ocultar detalles';
  $('map-window').closest('.map-card').hidden = state.focusMetrics;
  document.querySelector('.home').dataset.running = String(Boolean(state.run));
  $('run-options').hidden = Boolean(state.run);
  $('calorie-setup').hidden = Boolean(preferences.weight);
  $('view-zone').hidden = !state.last?.zone;
  renderRunAction();
  $('history-context').textContent = 'Ubicación real';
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

function isZonePublished(zone) { return community.publishedIds.has(zone.id); }
function zoneSyncStatus(zone) {
  if (isZonePublished(zone)) return 'Publicada · visible para otros corredores';
  if (readZonePublicationQueue().some(item=>item.owner_id===owner && item.zone?.id===zone.id)) return 'Pendiente de publicación · se enviará al recuperar conexión';
  const run = history.runs.find(item => item.zoneId === zone.id && item.mode === 'gps');
  if (!isAuthenticated()) return 'Guardada en este dispositivo · pendiente de importar';
  if (run?.pending) return 'Pendiente de sincronización';
  if (!run) return 'Guardada localmente · sin carrera asociada';
  return 'Pendiente de publicación';
}
function readZonePublicationQueue() {
  try {
    const rows=JSON.parse(localStorage.getItem(ZONE_PUBLICATION_QUEUE) || '[]');
    return Array.isArray(rows) ? rows.filter(item=>item && typeof item.owner_id==='string' && typeof item.publish==='boolean' && saneZone(item.zone)) : [];
  } catch { return []; }
}
function writeZonePublicationQueue(rows) {
  try {
    localStorage.setItem(ZONE_PUBLICATION_QUEUE,JSON.stringify(rows));
    return JSON.parse(localStorage.getItem(ZONE_PUBLICATION_QUEUE) || 'null')?.length===rows.length;
  } catch { return false; }
}
function queueZonePublication(zone,publish) {
  const rows=readZonePublicationQueue().filter(item=>!(item.owner_id===owner && item.zone.id===zone.id));
  rows.push({owner_id:owner,zone:{...zone},publish,queued_at:Date.now()});
  return writeZonePublicationQueue(rows);
}
async function processZonePublicationQueue() {
  if (zoneQueueBusy || !isAuthenticated() || !navigator.onLine) return;
  zoneQueueBusy=true;
  let failed=false, changed=false;
  try {
    const actor=owner;
    for (const item of readZonePublicationQueue().filter(entry=>entry.owner_id===actor)) {
      try {
        await publishZone(item.zone,item.publish);
        const remaining=readZonePublicationQueue().filter(entry=>!(entry.owner_id===item.owner_id && entry.zone.id===item.zone.id));
        if (!writeZonePublicationQueue(remaining)) throw Error('No se pudo guardar el estado de sincronización.');
        changed=true;
      } catch { failed=true; break; }
    }
    if (changed && owner===actor) {
      await refreshMyPublishedZones();
      await refreshCommunityZones(true);
      if (state.view==='historial') renderHistory();
    }
    if (failed && owner===actor && navigator.onLine) {
      zoneQueueRetryCount+=1;
      setTimeout(()=>void processZonePublicationQueue(),Math.min(60_000,2_000*2**Math.min(zoneQueueRetryCount-1,5)));
    } else if (!failed) zoneQueueRetryCount=0;
  } finally { zoneQueueBusy=false; }
}
function openZoneSharing(zone) {
  zoneForSharing = zone;
  const gpsZone = history.gps.some(item => item.id === zone.id);
  $('zone-publish-toggle').hidden = !gpsZone;
  $('zone-share-title').textContent = zone.name;
  $('zone-share-status').textContent = isZonePublished(zone) ? 'Esta zona ya está publicada y aparece en rojo para otros corredores.' : 'Tu recorrido completo seguirá privado. Solo se compartirá el contorno de esta zona.';
  $('zone-publish-toggle').textContent = isZonePublished(zone) ? 'Retirar publicación' : 'Publicar zona';
  $('zone-publish-toggle').disabled = false;
  $('zone-share-modal').showModal();
}
async function refreshCommunityZones(force=false) {
  if (!map.width || !map.height || !navigator.onLine) {
    community.error = !navigator.onLine;
    updateCommunityStatus();
    return;
  }
  const bounds = map.getBounds();
  const boundsKey = [bounds.south,bounds.west,bounds.north,bounds.east].map(value=>Number(value).toFixed(3)).join(':');
  if (!force && boundsKey === community.lastBounds && Date.now()-community.fetchedAt < 60000) return;
  communityRequest?.abort();
  const controller = new AbortController();
  communityRequest = controller;
  community.loading = true;
  updateCommunityStatus();
  try {
    const rows = await fetchCommunityZones(bounds,controller.signal);
    if (communityRequest !== controller) return;
    community.zones = rows.map(row => ({id:row.zone_id,owner_id:row.owner_id,name:row.alias || 'Corredor',alias:row.alias || 'Corredor',area:Number(row.area),newArea:Number(row.new_area),points:row.points,date:Date.parse(row.created_at) || Date.now()})).filter(saneZone);
    community.fetchedAt = Date.now();
    community.lastBounds = boundsKey;
    community.error = false;
  } catch (error) { if (error?.name !== 'AbortError' && communityRequest === controller) community.error = true; }
  finally {
    if (communityRequest !== controller) return;
    communityRequest = null;
    community.loading = false;
    drawMap();
    $('community-legend').hidden = !state.showCommunityZones;
    updateCommunityStatus();
    if (state.view === 'historial') renderHistory();
  }
}
function updateCommunityStatus() {
  const status = $('community-status');
  const retry = $('community-retry');
  if (!status || !retry) return;
  const rivalCount = community.zones.filter(zone => zone.owner_id !== owner).length;
  status.textContent = community.loading ? 'Cargando territorios…'
    : community.error ? 'No se pudieron cargar los territorios'
      : rivalCount ? `${rivalCount} zonas de otros corredores`
        : 'No hay zonas rivales en esta área';
  retry.hidden = !community.error;
}
async function refreshMyPublishedZones() {
  if (!isAuthenticated()) { community.publishedIds = new Set(); return; }
  try {
    const rows = await myPublishedZoneIds();
    community.publishedIds = new Set(rows.map(row=>row.zone_id));
    if (state.view === 'historial') renderHistory();
  } catch (error) { handleAuthFailure(error); }
}
async function toggleCommunityZones() {
  state.showCommunityZones = !state.showCommunityZones;
  try {localStorage.setItem('raztro-layer-zones',state.showCommunityZones?'on':'off');} catch {}
  drawMap();
  $('community-zones-toggle').setAttribute('aria-pressed',String(state.showCommunityZones));
  $('community-zones-toggle').setAttribute('aria-label','Zonas');
  $('community-legend').hidden = !state.showCommunityZones;
  if (state.showCommunityZones) await refreshCommunityZones();
  drawMap();
}
async function toggleZonePublication() {
  const zone = zoneForSharing;
  if (!zone) return;
  if (!isAuthenticated()) {
    $('zone-share-modal').close();
    openAccount('profile');
    try { sessionStorage.setItem('post_auth_intent','share-zone:' + zone.id); sessionStorage.setItem('raztro_return_tab','historial'); } catch {}
    return;
  }
  const publishing = !isZonePublished(zone);
  const button = $('zone-publish-toggle');
  if (!navigator.onLine) {
    if (!queueZonePublication(zone,publishing)) {
      $('zone-share-status').textContent='No se pudo guardar la publicación pendiente. Libera espacio en el dispositivo e inténtalo de nuevo.';
      return;
    }
    $('zone-share-status').textContent=publishing
      ? 'Zona guardada localmente. Se publicará automáticamente al recuperar conexión.'
      : 'Retirada guardada localmente. Se sincronizará al recuperar conexión.';
    button.textContent='Pendiente de conexión';
    button.disabled=false;
    renderHistory();
    $('zone-share-modal').close();
    return;
  }
  button.disabled = true;
  $('zone-share-status').textContent = publishing ? 'Publicando solo el contorno…' : 'Retirando la publicación…';
  try {
    const ok = await publishZone(zone,publishing);
    if (!ok) throw Error('No se pudo publicar esta zona. Revisa la conexión e inténtalo de nuevo.');
    await refreshCommunityZones(true);
    await refreshMyPublishedZones();
    $('zone-share-status').textContent = publishing ? 'Zona publicada. Otros corredores ya pueden verla en rojo.' : 'Publicación retirada. La zona solo vuelve a ser visible para ti.';
    $('zone-publish-toggle').textContent = publishing ? 'Retirar publicación' : 'Publicar zona';
    if (state.view === 'historial') renderHistory();
  } catch (error) {
    if (queueZonePublication(zone,publishing)) {
      $('zone-share-status').textContent='El cambio quedó guardado localmente y se reintentará automáticamente.';
      if (state.view==='historial') renderHistory();
      if (navigator.onLine) setTimeout(()=>void processZonePublicationQueue(),2_000);
    } else $('zone-share-status').textContent = error.message || 'No se pudo actualizar la publicación. Inténtalo de nuevo.';
  }
  finally { button.disabled = false; }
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
    const route = typeof run.routeId === 'string' ? routeById(run.routeId) : null;
    const zone = zonesById.get(run.zoneId);
    return activitySummary(route?.title ?? run.name,
      `${dates.format(run.date)} · ${zone ? 'Zona conquistada' : 'Actividad registrada'}${run.calories > 0 ? ` · ${number.format(run.calories)} kcal est.` : ''}`,
      `${formatClock(run.elapsed)} / ${formatDistance(run.length)}`,
      'activity',run.points?.length ? () => { const replay={...run,zone,savedMessage:run.pending?'Guardada aquí · Sincronización pendiente':'Guardada'}; state.last=replay; showSummary(replay); } : zone ? () => openZone(zone) : null);
  });
  $('activity-list').replaceChildren(...(activities.length ? activities : [node('p','empty-state','Aquí aparecerán tus carreras al terminarlas.')]));
  const zones = history[state.mode].map(zone => activitySummary(zone.name,
    `${dates.format(zone.date)} · ${formatArea(zone.newArea)} nuevos · ${zoneSyncStatus(zone)}`,formatArea(zone.area),'pin',() => openZoneSharing(zone)));
  $('zone-list').replaceChildren(...(zones.length ? zones : [node('p','empty-state','Aún no tienes zonas conquistadas.')]));
}

function renderBodyProgress() {
  renderBodyJournal($('body-progress'), {owner:isAuthenticated()?owner:null,runs:history.runs,view:journalViews.has(state.view)?state.view:'hoy',weight:preferences.weight});
}

function renderStats() {
  if (journalViews.has(state.view)) renderBodyProgress();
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

let wakeLock;
let wakePending = false;

async function syncWakeLock() {
  const eligible = () => preferences.awake && state.run && state.run.hiddenAt == null && !state.run.finalized && document.visibilityState === 'visible';
  if (!eligible()) {
    const lock = wakeLock;
    wakeLock = undefined;
    await lock?.release().catch(() => {});
    return;
  }
  if (wakeLock || wakePending) return;
  if (!navigator.wakeLock) { setFeedback('Este navegador no puede mantener la pantalla activa. Mantén RAZTRO abierta durante la carrera.','warn'); return; }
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
    setFeedback('No se pudo mantener la pantalla activa. Mantén RAZTRO abierta durante la carrera.','warn');
  } finally {
    wakePending = false;
  }
}

function navigate(section) {
  const view = Object.hasOwn(pageTitles,section) ? section : 'hoy';
  if (state.view === view) return;
  state.view = view;
  renderDockGps();
  $('page-title').textContent = pageTitles[view];
  for (const panel of viewNodes) panel.hidden = panel.dataset.view !== (journalViews.has(view)?'recomposicion':view);
  const activeTab = navParent[view] ?? view;
  for (const link of navLinks) {
    if (link.dataset.nav === activeTab) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
  if (journalViews.has(view)) renderBodyProgress();
  if (view === 'inicio') {
    renderRouteOptions();
    if (state.showCommunityZones) void refreshCommunityZones();
    void refreshPublicRoutes();
  } else if (view === 'ranking') {
    void refreshClub();
  } else if (view === 'estadisticas') { renderStats();renderRouteOptions(); }
  else if (view === 'historial') { renderHistory(); void refreshCommunityZones(); void refreshMyPublishedZones(); }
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
  if (!run.finalized) {
    run.elapsed = Math.min(elapsedTime(run),RULES.maxDuration);
    run.finishedAt = Date.now();
    run.finalized = true;
    run.claimTerritory = Boolean(run.circuit && !run.hasGap && $('run-claim').checked);
    if (run.timer !== null) window.clearInterval(run.timer);
    if ($('pocket').open) $('pocket').close();
    live.stop();
  }
  if (run.elapsed >= 1000 || run.points.length) {
    run.client_run_id ??= uuidV4();
    if (run.claimTerritory && !run.zone) {
      const polygon = polygonForTrack(run.points.slice(0,run.circuit));
      if (polygon) {
        const {area,newArea} = new Territory(history[run.mode]).claim(polygon);
        if (newArea >= RULES.newArea) run.zone = {
          id:uuidV4(), name:'Zona ' + (history.gps.length+1), date:run.finishedAt,
          points:polygon.map(({lat,lon})=>({lat,lon})), area, newArea,
        };
      }
    }
    const draftSaved=saveDraft(run);
    const record = {
      id:run.id, mode:run.mode, name:'Carrera', date:run.finishedAt, length:run.length,
      elapsed:run.elapsed, points:run.points, zoneId:run.zone?.id ?? null,
      calories:run.calories ? Math.round(run.calories) : null,
      client_run_id:run.client_run_id, user_id:owner, pending:Boolean(owner && run.mode==='gps'),
      hasGap:Boolean(run.hasGap), routeId:run.routeId ?? null,
    };
    const next = {...history, runs:[record,...history.runs.filter(row=>row.id!==run.id)]};
    if (run.zone && !history[run.mode].some(zone=>zone.id===run.zone.id)) next[run.mode]=[run.zone,...history[run.mode]];
    if (!saveHistory(next)) {
      showControls();
      setFeedback(draftSaved
        ? 'No se pudo guardar en el historial. Hay un borrador: libera espacio y pulsa Reintentar guardado.'
        : 'No se pudo guardar ni actualizar el borrador. No cierres la app: libera espacio y pulsa Reintentar guardado.','warn');
      void syncWakeLock();
      return;
    }
    history=next;
    if (run.zone) territory[run.mode]=new Territory(history[run.mode]);
    run.savedMessage=record.pending ? 'Guardada en este dispositivo · Sincronización pendiente' : 'Guardada en este dispositivo';
  }
  clearDraft();
  state.run = null;
  state.last = run;
  state.focusMetrics = false;
  void syncWakeLock();
  setFeedback(run.savedMessage || message,run.savedMessage ? 'good' : tone);
  showControls();
  showMetrics();
  showTerritory();
  renderHistory();
  renderStats();
  renderRank();
  scheduleSync();
  if (deferredOwner !== undefined) {
    const nextOwner=deferredOwner;
    deferredOwner=undefined;
    window.setTimeout(()=>switchLocalOwner(nextOwner),0);
  }
  if (run.savedMessage) showSummary(run);
}

function interruptRun(run) {
  run.hasGap = true;
  run.signalLost = true;
  run.skipNextSegment = true;
  run.raw = [];
  saveDraft(run);
}

function freezeRunAtLimit(run) {
  run.limit = true;
  run.hiddenAt = performance.now();
  saveDraft(run);
  live.stop();
  showControls();
  setFeedback('Llegaste al límite de registro. Finaliza para guardar lo registrado.','warn');
  void syncWakeLock();
}

function accept(point) {
  const run = state.run;
  const previous = run.points.at(-1);
  const initial = run.points[0];
  const back = initial ? distance(initial,point) : 0;
  const segment = previous && !run.skipNextSegment ? distance(previous,point) : 0;
  if (previous && run.skipNextSegment) point.breakBefore=true;
  run.skipNextSegment = false;
  run.signalLost = false;
  run.points.push(point);
  run.length += segment;
  if (previous && segment > 0 && run.weight) {
    run.calories += segmentCalories(run.weight,segment,(point.timestamp-previous.timestamp)/1000);
  }
  saveDraft(run);
  if (run.length >= RULES.maxLength || run.points.length >= RULES.maxPoints) {
    freezeRunAtLimit(run);
    return;
  }
  if (back >= RULES.leave) run.left = true;
  const near = back <= RULES.closure && point.accuracy <= START_ACCURACY;
  const closed = !run.near && near && run.left && run.length >= RULES.length && run.points.length >= 4;
  run.near = near;
  if (closed && !run.hasGap && !run.circuit && polygonForTrack(run.points)) {
    run.circuit=run.points.length;
    saveDraft(run);
    showControls();
    setFeedback('Circuito detectado. Puedes seguir corriendo y sumar la zona al finalizar.','good');
  } else if (point.breakBefore) {
    showControls();
    setFeedback('GPS recuperado. El tramo sin señal no se incluyó en tu distancia.','warn');
  }
  showMetrics();
}

function onLocation(fix) {
  if (state.mode !== 'gps') return;
  renderLocation();
  renderRunAction();
  drawMap();
  if (!state.run || state.run.hiddenAt != null || state.run.finalized) return;
  if (!fix) {
    if (live.status === 'blocked') setFeedback('Cronómetro activo. Falta el permiso para trazar la ruta.','warn');
    if (live.status === 'unavailable' || live.status === 'blocked') {
      if (state.run.points.length && !state.run.signalLost) interruptRun(state.run);
      setFeedback('Cronómetro activo. No se mide distancia hasta recuperar el GPS.','warn');
    }
    if (live.status === 'unsupported') setFeedback('Cronómetro activo. Ubicación no disponible en este navegador.','warn');
    return;
  }
  const run = state.run;
  if (!run.raw.length && fix.timestamp < run.fixAfter) return;
  const result = trackFixStatus(run.skipNextSegment ? null : run.raw.at(-1) ?? run.points.at(-1),fix);
  if (result === 'accept') {
    accept(smoothFix(run.raw,fix));
  }
  else if (result === 'coarse') setFeedback('Cronómetro activo. Esperando una posición más precisa.','warn');
  else if (result === 'gap') {
    interruptRun(run);
    accept(smoothFix(run.raw,fix));
  }
  else if (result === 'jump') setFeedback('Esperando una lectura estable.','warn');
}

function toggleRun() {
  if (state.run) {
    endRun('Carrera guardada.');
    return;
  }
  if (!transition) askGps(startRun);
}

function startRun(route=null) {
  if (transition || state.run) return;
  state.selected = null;
  state.last = null;
  state.focusMetrics = true;
  setFeedback('');
  go('inicio');
  const run = state.run = {
    id:crypto.randomUUID(), client_run_id:uuidV4(), mode:state.mode, raw:[], fixAfter:Date.now(), near:false,
    routeId:route?.id ?? null,
    suggestedRoute:route,
    goalMinutes:[15,25,40].includes(Number($('time-goal').value)) ? Number($('time-goal').value) : 0,
    points: [], length: 0, left: false, timer: null,
    started: performance.now(), hiddenAt: null, calories: 0,
    weight: preferences.weight,
  };
  $('run-claim').checked=false;
  $('resume-run-yes').hidden=false;
  $('resume-run-finish').textContent='Finalizar y guardar';
  showControls();
  showMetrics();
  void syncWakeLock();
  if (preferences.follow) map.recenter();
  saveDraft(run);
  live.start();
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

for (const element of document.querySelectorAll('[data-rank]')) {
  element.addEventListener('click', () => {
    state.order = element.dataset.rank;
    for (const button of document.querySelectorAll('[data-rank]')) button.setAttribute('aria-pressed',String(button === element));
    void refreshClub();
  });
}

$('run-gps-retry').addEventListener('click',() => askGps(() => {
  live.stop();
  live.start();
}));
$('run-button').addEventListener('click',() => {
  if (state.run) return toggleRun();
  if (state.mode === 'gps' && ['blocked','unavailable'].includes(live.status)) {
    locate();
    $('location-panel').scrollIntoView({block:'center',behavior:'smooth'});
    return;
  }
  toggleRun();
});
$('rank-publish').addEventListener('click',() => {
  if (!isAuthenticated()) { openAccount('publish'); return; }
  go('perfil');
  const target = $('share-score');
  target.scrollIntoView({block:'center',behavior:'smooth'});
  $('runner-alias').focus({preventScroll:true});
});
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

// El plan personalizado vuelve en una versión posterior.
function setStreets(enabled) {
  preferences.streets = enabled;
  map.setStreets(enabled && navigator.onLine);
  saveSettings();
  showControls();
}
$('basemap').addEventListener('click',() => setStreets(!preferences.streets));
$('public-map-shortcut').addEventListener('click',()=>{
  $('public-routes-title').focus({preventScroll:true});
  $('community-routes-panel').scrollIntoView({block:'nearest'});
  if(!publicRouteState.available)void refreshPublicRoutes(true);
});
$('public-routes-toggle').addEventListener('click',()=>{
  publicRouteState.visible=!publicRouteState.visible;
  if (!publicRouteState.visible && routeById(routeUI.id)?.community) routeUI.id=null;
  try {localStorage.setItem('raztro-layer-public-routes',publicRouteState.visible?'on':'off');} catch {}
  renderRouteOptions();drawMap();
});
$('routes-toggle').addEventListener('click',()=>{
  routeUI.visible=!routeUI.visible;
  if (!routeUI.visible && routeById(routeUI.id)?.source==='personal') routeUI.id=null;
  try {localStorage.setItem('raztro-layer-routes',routeUI.visible?'on':'off');} catch {}
  renderRouteOptions();drawMap();
});
$('route-start').onclick=()=>{
  const route=routeById(routeUI.id);
  if(route && !state.run)askGps(()=>startRun(route));
};
$('route-save').onclick=()=>{
  const route=routeById(routeUI.id);
  if(!route || state.run)return;
  const ids=routeFavorites();
  const next=ids.includes(route.id)?ids.filter(id=>id!==route.id):[...ids,route.id];
  try {localStorage.setItem('raztro-route-favorites:'+(owner ?? 'guest'),JSON.stringify(next));}
  catch { $('route-detail').textContent='No se pudo guardar la favorita en este navegador.'; return; }
  renderRouteOptions();
};
setLayersFromStorage();
$('community-zones-toggle').addEventListener('click',() => void toggleCommunityZones());
$('community-retry').addEventListener('click',() => void refreshCommunityZones(true));
$('zone-publish-toggle').addEventListener('click',() => void toggleZonePublication());
$('zone-open-map').addEventListener('click',() => { if (!zoneForSharing) return; $('zone-share-modal').close(); openZone(zoneForSharing); });
$('zone-share-close').addEventListener('click',() => $('zone-share-modal').close());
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
  if (state.run) {
    if (state.run.hiddenAt == null && !state.run.finalized) {
      state.run.hiddenAt = performance.now();
      state.run.background = true;
      if (state.run.points.length) interruptRun(state.run);
    }
    saveDraft(state.run);
  }
  live.stop();
});
window.addEventListener('pageshow',() => {
  if (state.run?.background && !state.run.finalized && !$('resume-run-modal').open) {
    $('resume-run-message').textContent='La app estuvo en segundo plano o se bloqueó la pantalla. El GPS puede haberse pausado. ¿Quieres continuar o guardar lo registrado?';
    $('resume-run-modal').showModal();
  } else if (!state.run) void resumeAuthorizedLocation();
});
document.addEventListener('visibilitychange',() => {
  const run = state.run;
  if (run && state.mode === 'gps') {
    if (document.visibilityState !== 'visible') {
      if (run.hiddenAt == null && !run.finalized) {
        run.hiddenAt=performance.now();
        run.background=true;
        if (run.points.length) interruptRun(run);
      }
      saveDraft(run);
      live.stop();
    } else if (run.background && !run.finalized) {
      $('resume-run-message').textContent='La app estuvo en segundo plano o se bloqueó la pantalla. El GPS puede haberse pausado. ¿Quieres continuar o guardar lo registrado?';
      if (!$('resume-run-modal').open) $('resume-run-modal').showModal();
    }
  }
  void syncWakeLock();
});
let wasStale = false;
let lastRefresh = 0;
window.setInterval(() => {
  if (state.run && state.run.hiddenAt == null) {
    if (elapsedTime(state.run) >= RULES.maxDuration) freezeRunAtLimit(state.run);
    else showClock();
  }
  if (state.mode !== 'gps' || !live.fix) return;
  const age = currentFixAge();
  renderFixAge(age);
  const stale = age > STALE_AFTER;
  if (stale !== wasStale) {
    const run=state.run;
    if (stale && run && run.hiddenAt == null && !run.finalized && run.points.length && !run.signalLost) {
      interruptRun(run);
      setFeedback('GPS interrumpido. El tiempo sigue; la distancia no aumenta.','warn');
    }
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
map.onViewportChange = () => {
  clearTimeout(publicRouteTimer);
  publicRouteTimer=setTimeout(()=>void refreshPublicRoutes(),650);
  if (!state.showCommunityZones) return;
  clearTimeout(communityRefreshTimer);
  communityRefreshTimer = setTimeout(() => void refreshCommunityZones(),650);
};
void watchSharedZones(() => {
  clearTimeout(communityRefreshTimer);
  communityRefreshTimer = setTimeout(() => void refreshCommunityZones(true),350);
}).catch(() => {});
if (new URLSearchParams(location.hash.slice(1)).has('access_token')) window.history.replaceState(null,'','#perfil');
navigate(window.location.hash.slice(1));
void refreshCommunityZones(true);
void refreshPublicRoutes(true);
void refreshMyPublishedZones();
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

function draftKey() { return DRAFT_KEY + ':' + (owner ?? 'guest'); }

function saveDraft(run) {
  if (run.mode!=='gps') return false;
  const {id,client_run_id,points,length,left,near,calories,weight,circuit,goalMinutes,halfway,hasGap,
    finalized,finishedAt,claimTerritory,limit,routeId}=run;
  try {
    localStorage.setItem(draftKey(),JSON.stringify({
      id,client_run_id,points,length,left,near,calories,weight,circuit,goalMinutes,halfway,hasGap,
      finalized,finishedAt,claimTerritory,limit,routeId,elapsed:Math.min(elapsedTime(run),RULES.maxDuration),
    }));
    return true;
  } catch {
    setFeedback('No queda espacio para guardar nuevos puntos en este navegador.','warn');
    return false;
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
  const savedElapsed=draft.elapsed;
  state.run={...draft,mode:'gps',raw:[],fixAfter:Date.now(),timer:null,
    circuit:Number.isInteger(draft.circuit)&&draft.circuit<=draft.points.length ? draft.circuit : null,
    goalMinutes:[15,25,40].includes(draft.goalMinutes) ? draft.goalMinutes : 0,
    elapsed:draft.finalized ? savedElapsed : undefined,finishedAt:Number.isFinite(draft.finishedAt) ? draft.finishedAt : Date.now(),hiddenAt:performance.now(),
    started:performance.now()-savedElapsed,calories:Math.max(0,Number(draft.calories)||0)};
  $('run-claim').checked=false;
  $('resume-run-yes').hidden=Boolean(draft.finalized || draft.limit);
  $('resume-run-finish').textContent=draft.finalized ? 'Reintentar guardado' : 'Finalizar y guardar';
  window.history.replaceState(null,'','#inicio');
  const progress = formatClock(savedElapsed) + ' · ' + formatDistance(draft.length);
  if (draft.finalized) {
    setFeedback('Guardado pendiente. Reintenta para añadir la carrera al historial.','warn');
    $('resume-run-message').textContent='Borrador recuperado · ' + progress + '. La carrera aún no está en tu historial.';
  } else if (draft.limit) {
    setFeedback('Se alcanzó el límite de registro. Puedes guardar lo recuperado.','warn');
    $('resume-run-message').textContent='Borrador recuperado · ' + progress + '. Finaliza para guardarlo en tu historial.';
  } else {
    setFeedback('Borrador recuperado. Puedes reanudar o finalizar.','good');
    $('resume-run-message').textContent='Borrador recuperado · ' + progress + '. ¿Quieres reanudar o finalizar y guardar?';
  }
  if (!$('resume-run-modal').open) $('resume-run-modal').showModal();
}

function configureCommunityShare(run) {
  const group=$('community-share'), preview=$('community-preview'), publish=$('community-publish');
  const retract=$('community-retract'), status=$('community-share-status'), shape=$('community-preview-shape');
  group.hidden=!publicRouteState.available || !isAuthenticated() || run.mode!=='gps' || !run.points?.length
    || !history.runs.some(record=>record.id===run.id && record.user_id===owner);
  group.open=false;
  preview.hidden=false;
  preview.disabled=false;
  publish.hidden=true;
  retract.hidden=true;
  shape.setAttribute('hidden','');
  status.textContent='';
  if(group.hidden)return;
  const shareOwner=owner, api=communityRouteApi(shareOwner);
  const stillCurrent=()=>owner===shareOwner && isAuthenticated() && state.last===run && $('finish-summary').open;
  async function refreshMine() {
    const mine=await api.mine();
    if(!stillCurrent())return;
    const shared=mine.some(item=>item.runId===run.id);
    retract.hidden=!shared;
    preview.hidden=shared;
    if(shared)status.textContent='Este tramo está publicado. Puedes retirarlo sin borrar tu carrera.';
  }
  group.ontoggle=()=>{if(group.open && stillCurrent())void refreshMine().catch(()=>{});};
  preview.onclick=async()=>{
    if(!stillCurrent())return;
    preview.disabled=true; publish.hidden=true; shape.setAttribute('hidden','');
    status.textContent='Preparando el tramo público…';
    try {
      if (history.runs.find(record=>record.id===run.id)?.pending && !(await synchronize())) {
        throw new Error('Sincroniza esta carrera antes de compartirla.');
      }
      if(!stillCurrent())return;
      const track=await api.preview(run.id);
      if(!stillCurrent())return;
      const pts=track?.points ?? [];
      if(pts.length<3)throw new Error('No queda un tramo continuo apto para compartir.');
      const x=pts.map(p=>p.lon*Math.cos(pts[0].lat*Math.PI/180)), y=pts.map(p=>p.lat);
      const x0=Math.min(...x), y0=Math.min(...y);
      const dx=Math.max(...x)-x0, dy=Math.max(...y)-y0;
      const scale=Math.min(210/Math.max(dx,1e-8),90/Math.max(dy,1e-8));
      shape.querySelector('polyline').setAttribute('points',pts.map((_,i)=>
        [120+(x[i]-x0-dx/2)*scale,60-(y[i]-y0-dy/2)*scale].map(v=>v.toFixed(2)).join(',')
      ).join(' '));
      shape.removeAttribute('hidden'); publish.hidden=false;
      status.textContent='Tramo que se publicará: '+formatDistance(track.length)+'. Tu carrera completa seguirá privada.';
    } catch(error) { if(stillCurrent())status.textContent=authFeedback(error); }
    finally { if(stillCurrent())preview.disabled=false; }
  };
  publish.onclick=async()=>{
    if(!stillCurrent() || publish.hidden || publish.disabled)return;
    publish.disabled=true; preview.disabled=true;
    try {
      await api.publish(run.id);
      if(stillCurrent()){publish.hidden=true;shape.setAttribute('hidden','');await refreshMine();}
      void refreshPublicRoutes(true);
    } catch(error) { if(stillCurrent())status.textContent=authFeedback(error); }
    finally {publish.disabled=false; if(stillCurrent())preview.disabled=false;}
  };
  retract.onclick=async()=>{
    if(!stillCurrent())return;
    retract.disabled=true;
    try {
      await api.retract(run.id);
      if(stillCurrent()){retract.hidden=true;preview.hidden=false;status.textContent='Ruta retirada. La carrera sigue en tu historial.';}
      void refreshPublicRoutes(true);
    } catch(error) { if(stillCurrent())status.textContent=authFeedback(error); }
    finally {retract.disabled=false;}
  };
}

function showSummary(run) {
  if (document.visibilityState!=='visible') return;
  const dialog=$('finish-summary');
  $('finish-save-state').textContent=run.savedMessage;
  $('finish-gap').hidden=!run.hasGap;
  offerGpx(run,$('finish-gpx'),$('sticker-status'));
  configureCommunityShare(run);
  const metrics=[
    ['Distancia',formatDistance(run.length)],['Ritmo promedio',averagePace(run)],
    ['Tiempo',formatClock(run.elapsed)],['Zona conquistada',formatArea(run.zone?.area ?? 0)],
  ];
  $('finish-view-zone').hidden=!run.zone;
  $('finish-metrics').replaceChildren(...[...metrics,['Calorías estimadas',run.mode==='gps' ? Math.round(run.calories)+' kcal' : '—']].map(([label,value])=>{
    const line=document.createElement('div');
    line.append(node('dt','',label),node('dd','',value));
    return line;
  }));
  const share=$('sticker-share'), status=$('sticker-status');
  let images;
  status.textContent='Preparando la imagen de tu carrera…';
  share.disabled=true;
  const shareFile=async(file,name)=>{
    if (!file) return;
    if (!navigator.share || !navigator.canShare?.({files:[file]})) {
      status.textContent='Este navegador no ofrece la hoja para guardar en Fotos. Descargamos el archivo para abrirlo desde Descargas.';
      downloadBlob(file,name);
      return;
    }
    try { await navigator.share({files:[file],title:'Mi carrera en RAZTRO'}); }
    catch (error) { if (error.name!=='AbortError') status.textContent='No se pudo abrir la hoja para compartir. Prueba la descarga del archivo.'; }
  };
  share.onclick=()=>shareFile(images?.png,'raztro-carrera.png');
  stickerImage(run.zone?.points ?? run.points,Boolean(run.zone),metrics.map(([label,value])=>[label,value.replace(' min/km',' /km')]),'image/png')
    .then(pngBlob=>{
      if (state.last!==run) return;
      images={png:new File([pngBlob],'raztro-carrera.png',{type:'image/png'})};
      share.disabled=false;
      status.textContent='Comparte la tarjeta o guárdala como imagen.';
    }).catch(()=>{ status.textContent='No se pudo preparar la tarjeta. Tu carrera sigue guardada.'; });
  if (!dialog.open) dialog.showModal();
}

function renderRoutine() {
  const routine=preferences.routine;
  for (const box of $('routine-form').querySelectorAll('[name=days]')) box.checked=Boolean(routine?.days.includes(Number(box.value)));
  $('routine-time').value=routine?.time ?? '07:30';
  $('routine-ics').hidden=!routine;
}

function profileData(settings) {
  const {alias,weight,photo,links,routine}=settings;
  return {alias,weight,photo,links,routine};
}

function renderAccount() {
  if (journalViews.has(state.view) || !isAuthenticated()) renderBodyProgress();
  const active=isAuthenticated();
  $('account-state-label').textContent=active?'Sesión activa':authExpired?'Sesión caducada':'Modo local';
  $('account-state-label').dataset.tone=active?'good':authExpired?'warn':'idle';
  $('account-status').textContent=active
    ? (authUser.email ? `${authUser.email} · ` : '')+(history.runs.some(run=>run.pending && run.user_id===owner)?'Carreras pendientes de sincronizar.':'Carreras y perfil listos para sincronizar.')
    : authExpired?'Tu sesión caducó. Vuelve a iniciar sesión para sincronizar.'
    :'Tus carreras se guardan en este dispositivo. Inicia sesión para sincronizarlas.';
  if (localMigration.runs || localMigration.zones) $('account-status').textContent += ` · Datos locales comprobados: ${localMigration.runs} carreras, ${localMigration.zones} territorios.`;
  if (localMigration.backups.length) $('account-status').textContent += ' Se preservó una copia antes de corregir datos antiguos.';
  if (localMigration.blocked.size) $('account-status').textContent += ' Una copia antigua se conservó porque no pudo verificarse la migración.';
  $('account-open').hidden=active;
  $('account-sync').hidden=!active;
  const guestData = loadHistory(GUEST_STORE);
  $('account-import').hidden=!active || !(guestData.runs.length || guestData.gps.length);
  $('account-logout').hidden=!active;
  $('account-delete').hidden=!active;
}

function scheduleSync(delay=600) {
  if (!isAuthenticated() || transition || !navigator.onLine) return;
  clearTimeout(syncTimer);
  syncTimer=setTimeout(()=>void synchronize(),delay);
}

async function synchronize() {
  if (syncing) return syncing;
  if (!isAuthenticated()) { openAccount('sync'); return false; }
  if (!navigator.onLine || transition) return false;
  const syncingOwner=owner;
  syncing=(async ()=>{
    try {
      if ((await sessionAccount())?.id!==syncingOwner) throw Object.assign(new Error('Tu sesión caducó. Vuelve a iniciar sesión para sincronizar.'),{authExpired:true});
      const pending=history.runs.filter(run=>run.mode==='gps' && run.pending && run.user_id===syncingOwner).map(run=>({
        run:{...run,pending:false}, zone:history.gps.find(zone=>zone.id===run.zoneId) ?? null,
      }));
      const profileStamp=preferences.profileAt;
      const result=await syncRuns(pending,profileStamp ? {updated:profileStamp,payload:profileData(preferences)} : null,syncingOwner);
      if (owner!==syncingOwner || authUser?.id!==syncingOwner) return false;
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
        renderRouteOptions();
      }
      saveHistory();
      renderHistory();
      if (result.settings && new Date(result.settings.updated_at)>new Date(preferences.profileAt || 0)) {
        const data=result.settings.payload;
        Object.assign(preferences,{
          alias:typeof data.alias==='string'?data.alias.slice(0,24):'',
          weight:readWeight(data.weight)??70, photo:readAvatar(data.photo),
          links:Object.fromEntries(Object.keys(SOCIAL).map(kind=>[kind,profileLink(kind,data.links?.[kind])])),
          routine:readRoutine(data.routine),
          profileAt:new Date(result.settings.updated_at).toISOString(),
        });
        localStorage.setItem(SETTINGS_KEY,JSON.stringify(preferences));
        lastProfile=JSON.stringify(profileData(preferences));
        if (!$('profile-edit').open) renderProfile();
              renderRoutine();
      }
      const recoveredZones=result.results.filter(row=>saneZone(row.zone)).length;
      $('account-status').textContent=`Sincronización completa: ${result.results.length} carreras y ${recoveredZones} territorios revisados.`;
      syncRetryCount=0;
      if (state.view==='ranking' && state.mode==='gps') void refreshClub();
      renderAccount();
      return true;
    } catch (error) {
      if (error.authExpired) {
        authExpired=true;
        authUser=null;
        renderAccount();
        updateShareForm();
        $('account-status').textContent='Tu sesión caducó. Vuelve a iniciar sesión para sincronizar.';
      } else {
        $('account-status').textContent=authFeedback(error);
        if (navigator.onLine && isAuthenticated()) {
          syncRetryCount += 1;
          scheduleSync(Math.min(60_000,2_000 * 2 ** Math.min(syncRetryCount-1,5)));
        }
      }
      return false;
    }
  })();
  try { return await syncing; } finally { syncing=null; }
}

function guestRunCount() {
  return loadHistory(GUEST_STORE).runs.length;
}

function guestZoneCount() {
  return loadHistory(GUEST_STORE).gps.length;
}

function maybeOfferGuestImport() {
  if (!isAuthenticated() || !(guestRunCount() || guestZoneCount())) return;
  let decision='';
  try { decision=localStorage.getItem(importDecisionKey(owner)) || ''; } catch {}
  if (decision) return;
  $('import-runs-message').textContent=`Hay ${guestRunCount()} carreras y ${guestZoneCount()} territorios guardados en este dispositivo. Se conservarán aquí y puedes importar una copia a tu cuenta. ¿Continuar?`;
  if (!$('import-runs-modal').open) $('import-runs-modal').showModal();
}

function importGuestRuns() {
  if (!isAuthenticated()) return;
  const prior=loadHistory(GUEST_STORE);
  const knownRuns=new Set(history.runs.map(run=>run.client_run_id));
  for (const run of prior.runs) {
    if (knownRuns.has(run.client_run_id)) continue;
    history.runs.push({...run,user_id:owner,pending:run.mode==='gps'});
    knownRuns.add(run.client_run_id);
  }
  for (const mode of ['gps','demo']) {
    const knownZones=new Set(history[mode].map(zone=>zone.id));
    history[mode].push(...prior[mode].filter(zone=>!knownZones.has(zone.id)));
  }
  history.runs.sort((a,b)=>b.date-a.date);
  territory={demo:new Territory(history.demo),gps:new Territory(history.gps)};
  saveHistory();
  try { localStorage.setItem(importDecisionKey(owner),'imported'); } catch {}
  renderHistory(); renderStats(); showTerritory(); renderAccount(); renderRouteOptions();
  $('import-runs-modal').close();
  scheduleSync();
}

function cleanAuthRedirect() {
  const url=new URL(location.href);
  const hadOAuth=url.searchParams.has('code') || url.searchParams.has('error')
    || /access_token|refresh_token|token_type|expires_in/.test(url.hash);
  if (!hadOAuth) return false;
  for (const key of ['code','error','error_code','error_description','state']) url.searchParams.delete(key);
  if (/access_token|refresh_token|token_type|expires_in/.test(url.hash)) url.hash='';
  historyReplace(url);
  return true;
}

async function handleAuthEvent(event,session) {
  if (event==='PASSWORD_RECOVERY') {
    authUser=session?.user ?? authUser;
    authExpired=false;
    if (authUser?.id && owner!==authUser.id) switchLocalOwner(authUser.id);
    $('account-modal').close();
    $('new-password-feedback').textContent='';
    if (!$('new-password-modal').open) $('new-password-modal').showModal();
    $('new-password').focus();
    return;
  }
  const nextUser=session?.user ?? null;
  authUser=nextUser;
  authExpired=false;
  const oldOwner=owner;
  if (owner!== (nextUser?.id ?? null)) switchLocalOwner(nextUser?.id ?? null);
  authReady=true;
  renderAccount();
  updateShareForm();
  if (nextUser) {
    const hasIntent=(()=>{try{return Boolean(sessionStorage.getItem('post_auth_intent')||sessionStorage.getItem('raztro_return_tab'));}catch{return false;}})();
    const redirected=cleanAuthRedirect();
    if (hasIntent || redirected) restorePostAuthIntent();
    void refreshMyPublishedZones();
    void processZonePublicationQueue();
    if (event==='SIGNED_IN' || (event==='INITIAL_SESSION' && oldOwner!==nextUser.id)) maybeOfferGuestImport();
    scheduleSync();
  } else if (event==='SIGNED_OUT') {
    authExpired=false;
    community.publishedIds=new Set();
    clearTimeout(syncTimer);
    renderAccount();
    updateShareForm();
    if (state.view==='historial') renderHistory();
    if (state.view==='ranking') void refreshClub();
  }
}

function beginAuth() {
  if (authStarted) return;
  authStarted=true;
  const callback=(event,session)=>queueMicrotask(()=>void handleAuthEvent(event,session));
  void watchAuth(callback).catch(error=>{
      authStarted=false;
      authReady=true;
      $('account-status').textContent=authFeedback(error);
      renderAccount();
    });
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
$('finish-view-route').onclick=()=>{
  $('finish-summary').close();
  state.focusMetrics=false;
  state.selected=null;
  go('inicio');
  drawMap();
  map.recenter();
};
$('finish-view-zone').onclick=()=>{
  const zone=state.last?.zone;
  if (!zone) return;
  $('finish-summary').close();
  openZone(zone);
};
function resumeRun() {
  const run=state.run;
  if (!run || run.finalized || run.limit || run.hiddenAt == null) return;
  run.started+=performance.now()-run.hiddenAt;
  run.hiddenAt=null;
  run.background=false;
  run.fixAfter=Date.now();
  run.raw=[];
  run.skipNextSegment=true;
  $('resume-run-modal').close();
  setFeedback('Carrera reanudada. El tramo durante la pausa no se mide.','good');
  if (run.points.length && !run.hasGap) interruptRun(run);
  live.start();
  saveDraft(run);
  showControls();
  showMetrics();
  void syncWakeLock();
}
$('resume-run-yes').onclick=resumeRun;
$('run-pause').onclick=()=>{
  const run=state.run;
  if (!run || run.finalized || run.limit) return;
  if (run.hiddenAt != null) return resumeRun();
  run.hiddenAt=performance.now();
  if (run.points.length) interruptRun(run);
  saveDraft(run);
  live.stop();
  showControls();
  showMetrics();
  void syncWakeLock();
};
$('resume-run-finish').onclick=()=>{
  if (!state.run) { $('resume-run-modal').close(); return; }
  $('resume-run-modal').close();
  endRun('Carrera interrumpida finalizada y guardada.','warn');
};
$('resume-run-modal').addEventListener('cancel',event=>event.preventDefault());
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
  if (state.run || transition) return;
  transition=true;
  try {
    const action=$('account-submit').value==='signup'?'signup':'login';
    const password=$('account-password').value;
    if (action==='signup') {
      const invalid=passwordValidation(password);
      if (invalid) throw new Error(invalid);
    }
    const result=await changeAccount(action,$('account-email').value.trim(),password);
    $('account-password').value='';
    if (action==='signup' && result.confirmationRequired)
      $('account-modal-feedback').textContent='Cuenta creada. Revisa tu correo y confirma la dirección antes de iniciar sesión.';
    else if (result.changed) $('account-modal-feedback').textContent='Acceso correcto. Cargando tu cuenta…';
  } catch (error) { $('account-modal-feedback').textContent=authFeedback(error); }
  finally { transition=false; }
});
$('account-sync').onclick=()=>void synchronize();
$('account-open').onclick=()=>openAccount('profile');
$('account-close').onclick=()=>$('account-modal').close();
$('account-create-link').onclick=()=>{
  const signup=$('account-submit').value!=='signup';
  $('account-modal-title').textContent=signup?'Crear cuenta RAZTRO':'Cuenta RAZTRO';
  $('account-submit').value=signup?'signup':'login';
  $('account-submit').textContent=signup?'Crear cuenta':'Iniciar sesión';
  $('account-create-link').textContent=signup?'Ya tengo cuenta':'Crear cuenta';
  $('account-password').autocomplete=signup?'new-password':'current-password';
  $('account-modal-feedback').textContent='';
};
$('account-forgot').onclick=()=>{
  $('account-modal-title').textContent='Recuperar contraseña';
  $('account-form').hidden=true;
  $('account-entry').hidden=true;
  $('recovery-email-form').hidden=false;
  $('recovery-email').value=$('account-email').value;
  $('account-modal-feedback').textContent='';
  $('recovery-email').focus();
};
$('recovery-back').onclick=()=>{
  $('account-modal-title').textContent='Cuenta RAZTRO';
  $('account-form').hidden=false;
  $('account-entry').hidden=false;
  $('recovery-email-form').hidden=true;
};
$('recovery-email-form').addEventListener('submit',async event=>{
  event.preventDefault();
  try {
    await requestPasswordReset($('recovery-email').value.trim());
    $('account-modal-feedback').textContent='Si el correo corresponde a una cuenta, recibirás un enlace para definir una nueva contraseña.';
  } catch (error) { $('account-modal-feedback').textContent=authFeedback(error); }
});
for (const [id,provider,label] of [['oauth-apple','apple','Apple'],['oauth-google','google','Google']]) {
  $(id).addEventListener('click',async()=>{
    if (state.run || transition) return;
    $('account-modal-feedback').textContent=`Abriendo acceso con ${label}…`;
    try { await signInWithProvider(provider); }
    catch (error) { $('account-modal-feedback').textContent=authFeedback(error); }
  });
}
$('new-password-modal').addEventListener('cancel',event=>event.preventDefault());
$('new-password-form').addEventListener('submit',async event=>{
  event.preventDefault();
  const password=$('new-password').value;
  const invalid=passwordValidation(password,$('confirm-password').value);
  if (invalid) { $('new-password-feedback').textContent=invalid; return; }
  $('save-new-password').disabled=true;
  try {
    await updatePassword(password);
    $('new-password-feedback').textContent='Contraseña actualizada.';
    $('new-password-form').reset();
    $('new-password-modal').close();
    restorePostAuthIntent();
    renderAccount();
    scheduleSync();
  } catch (error) { $('new-password-feedback').textContent=authFeedback(error); }
  finally { $('save-new-password').disabled=false; }
});
$('account-import').onclick=()=>maybeOfferGuestImport();
$('import-runs-yes').onclick=importGuestRuns;
$('import-runs-no').onclick=()=>{
  if (isAuthenticated()) try { localStorage.setItem(importDecisionKey(owner),'declined'); } catch {}
  $('import-runs-modal').close();
};
$('import-runs-modal').addEventListener('cancel',event=>{
  event.preventDefault();
  $('import-runs-no').click();
});
$('account-logout').onclick=async ()=>{
  if (state.run || transition || syncing || club.saving) return;
  transition=true;
  try { await changeAccount('logout'); }
  catch (error) { $('account-status').textContent=authFeedback(error); }
  finally { transition=false; }
};
$('account-delete').onclick=async()=>{
  if (!isAuthenticated() || state.run || transition || syncing || club.saving) return;
  if (!confirm('Esta acción eliminará tu cuenta RAZTRO y los datos sincronizados. No se puede deshacer. ¿Continuar?')) return;
  if (!confirm('Confirmación final: elimina también las carreras y el perfil asociados a esta cuenta. ¿Eliminar mi cuenta?')) return;
  transition=true;
  try {
    const journalOwner=owner;
    await deleteOwnAccount();
    await eraseBodyJournal(journalOwner);
    for (let index=localStorage.length-1;index>=0;index--) {
      const key=localStorage.key(index);
      if (key && (key.startsWith('raztro-') || key===GUEST_STORE || key===GUEST_SETTINGS || key===DRAFT_KEY || key.startsWith(DRAFT_KEY+':')))
        localStorage.removeItem(key);
    }
    try { sessionStorage.removeItem('post_auth_intent'); sessionStorage.removeItem('raztro_return_tab'); } catch {}
    location.reload();
  } catch (error) { handleAuthFailure(error); $('account-status').textContent=authFeedback(error); }
  finally { transition=false; }
};
$('erase-data').onclick=async ()=>{
  const notice=$('erase-status');
  if (state.run || transition || syncing || club.saving) {
    notice.textContent='Termina la carrera o espera que finalice la sincronización.';
    return;
  }
  if (!confirm(isAuthenticated() ? '¿Borrar tu historial, perfil, horario y ranking en tu cuenta y sus copias en este navegador?'
    : '¿Borrar tu historial, perfil y horario de este navegador?')) return;
  transition=true;
  try {
    if (isAuthenticated()) await eraseCloud();
    await eraseBodyJournal(owner);
    for (const key of [STORE_KEY,SETTINGS_KEY,draftKey(),PRIVACY_KEY,'raztro-route-favorites:'+(owner ?? 'guest')])
      localStorage.removeItem(key);
    location.reload();
  } catch (error) { handleAuthFailure(error); notice.textContent='El borrado no se completó. '+authFeedback(error); }
  finally { transition=false; }
};
window.addEventListener('online',()=>{ void refreshPublicRoutes(true); beginAuth(); scheduleSync(); void processZonePublicationQueue(); });
renderAccount();
beginAuth();
