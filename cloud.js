import { createCommunityRoutesApi } from './community-routes.js';
const URL = 'https://rzoaorucysyrivjyzhlh.supabase.co';
const KEY = 'sb_publishable_hvLjR2Lf4Ln6RYb9lsd84Q__eQ6uF3U';
let clientPromise;
const loadSupabase = () => import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.89.0/+esm');
let authSubscription;
let authSnapshot = { user: null, session: null };
const authListeners = new Set();

function appRedirectUrl() {
  return window.location.origin + window.location.pathname;
}

async function database() {
  clientPromise ??= loadSupabase()
    .then(({createClient}) => createClient(URL,KEY,{
      auth: {
        storageKey: 'raztro-auth',
        detectSessionInUrl: true,
        flowType: 'pkce',
        autoRefreshToken: true,
        persistSession: true,
      },
    }))
    .catch(error => {
      clientPromise = undefined;
      throw error;
    });
  return clientPromise;
}

function authError(error) {
  const message = String(error?.message ?? error ?? '');
  const expired = error?.status === 401 || error?.code === '401'
    || /invalid jwt|jwt expired|token is expired|session.*expired/i.test(message);
  const result = new Error(expired
    ? 'Tu sesión caducó. Vuelve a iniciar sesión para sincronizar.'
    : message || 'No se pudo completar la solicitud. Inténtalo de nuevo.');
  result.status = error?.status;
  result.code = error?.code;
  result.authExpired = expired;
  return result;
}

function requireData(result) {
  if (result.error) throw authError(result.error);
  return result.data;
}

export async function watchAuth(callback) {
  const client = await database();
  authListeners.add(callback);
  if (!authSubscription) {
    const {data} = client.auth.onAuthStateChange((event,session) => {
      authSnapshot = {event,session,user:session?.user ?? null};
      for (const listener of authListeners) listener(event,session);
    });
    authSubscription = data.subscription;
  }
  const {data,error} = await client.auth.getSession();
  if (error) throw authError(error);
  authSnapshot = {event:'INITIAL_SESSION',session:data.session,user:data.session?.user ?? null};
  callback('INITIAL_SESSION',data.session);
  return () => authListeners.delete(callback);
}

export function cachedAuthUser() {
  return authSnapshot.user;
}

export async function sessionAccount() {
  const client = await database();
  const {data,error} = await client.auth.getSession();
  if (error) throw authError(error);
  authSnapshot = {event:'SESSION_CHECK',session:data.session,user:data.session?.user ?? null};
  return data.session?.user ?? null;
}

export async function changeAccount(action,email,password) {
  const client = await database();
  const redirectTo = appRedirectUrl();
  if (action === 'logout') {
    requireData(await client.auth.signOut({scope:'local'}));
    return {changed:true};
  }
  if (action === 'signup') {
    const data = requireData(await client.auth.signUp({
      email,password,options:{emailRedirectTo:redirectTo},
    }));
    return {changed:Boolean(data.session),confirmationRequired:!data.session};
  }
  const data = requireData(await client.auth.signInWithPassword({email,password}));
  return {changed:Boolean(data.session),confirmationRequired:false};
}

export async function signInWithProvider(provider) {
  if (!['google','apple'].includes(provider)) throw new Error('Proveedor de acceso no disponible.');
  const client = await database();
  const {data,error} = await client.auth.signInWithOAuth({
    provider,
    options:{redirectTo:appRedirectUrl()},
  });
  if (error) throw authError(error);
  return data;
}

export async function requestPasswordReset(email) {
  const client = await database();
  const {data,error} = await client.auth.resetPasswordForEmail(email,{redirectTo:appRedirectUrl()});
  if (error) throw authError(error);
  return data;
}

export async function updatePassword(password) {
  const client = await database();
  const {data,error} = await client.auth.updateUser({password});
  if (error) throw authError(error);
  return data;
}

async function authenticatedClient() {
  const client = await database();
  const {data,error} = await client.auth.getSession();
  if (error) throw authError(error);
  const user = data.session?.user;
  if (!user?.id) throw new Error('Inicia sesión para continuar.');
  authSnapshot = {event:'SESSION_CHECK',session:data.session,user};
  return {client,user,session:data.session};
}

export async function rankRows(order,signal) {
  const client = await database();
  const data = requireData(await client.from('leaderboard')
    .select('alias,total,zones,best').order(order,{ascending:false}).order('alias').limit(30).abortSignal(signal));
  return data.map(row=>({...row,total:Number(row.total),zones:Number(row.zones),best:Number(row.best)}));
}

export async function syncRuns(pending,profile,expectedOwner) {
  const {user,session} = await authenticatedClient();
  if (!expectedOwner || user.id !== expectedOwner || !session.access_token
      || pending.some(({run})=>run.user_id !== expectedOwner)) {
    throw new Error('Cambió la cuenta. La sincronización se detuvo; tus carreras siguen guardadas aquí.');
  }
  // Keep every request in this batch tied to the checked account, even if another tab changes the live session.
  const {createClient} = await loadSupabase();
  const client = createClient(URL,KEY,{accessToken:async()=>session.access_token});
  for (let first=0;first<pending.length;first+=12) {
    const rows=pending.slice(first,first+12).map(({run,zone})=>({
      id:run.id, client_run_id:run.client_run_id, owner_id:user.id,
      ended_at:new Date(run.date).toISOString(),
      distance_m:Math.round(run.length), duration_ms:Math.round(run.elapsed),
      result:run, zone,
    }));
    requireData(await client.from('runs').upsert(rows,{
      onConflict:'owner_id,client_run_id',ignoreDuplicates:true,
    }));
  }
  if (profile) requireData(await client.rpc('raztro_save_settings',{
    p_payload:profile.payload,p_updated:profile.updated,
  }));
  const settings=requireData(await client.from('raztro_settings')
    .select('payload,updated_at').eq('owner_id',user.id).maybeSingle());
  const results=[];
  for (let first=0;;first+=100) {
    const rows=requireData(await client.from('runs').select('result,zone')
      .eq('owner_id',user.id).order('ended_at',{ascending:false}).order('id').range(first,first+99));
    results.push(...rows);
    if (rows.length<100) break;
  }
  return {results,settings,user};
}

export async function shareMark(alias,publish) {
  const {client,user} = await authenticatedClient();
  if (!user.id) throw new Error('Inicia sesión para publicar tu marca.');
  return requireData(await client.rpc('raztro_publish',{p_alias:alias,p_publish:publish}));
}

export function communityRouteApi(expectedOwner=null) {
  return createCommunityRoutesApi(async (name,params)=>{
    const auth = expectedOwner ? await authenticatedClient() : null;
    if (auth && auth.user.id!==expectedOwner) throw new Error('Cambió la cuenta. Vuelve a abrir el resumen.');
    const client = auth?.client ?? await database();
    return requireData(await client.rpc(name,params));
  });
}

export async function communityZones(bounds,signal) {
  const client = await database();
  return requireData(await client.rpc('raztro_public_zones',{
    p_south:bounds.south,p_west:bounds.west,p_north:bounds.north,p_east:bounds.east,
  }).abortSignal(signal));
}

export async function myPublishedZoneIds() {
  const {client} = await authenticatedClient();
  return requireData(await client.rpc('raztro_my_published_zones'));
}

export async function watchSharedZones(callback) {
  const client = await database();
  const channel = client.channel('raztro-shared-zones')
    .on('postgres_changes',{event:'*',schema:'public',table:'shared_zones'},callback)
    .subscribe();
  return () => { void client.removeChannel(channel); };
}

export async function publishZone(zone,publish) {
  const {client} = await authenticatedClient();
  return requireData(await client.rpc('raztro_publish_recovered_zone',{p_zone:zone,p_publish:publish}));
}

export async function ownMark() {
  const {client,user} = await authenticatedClient();
  return requireData(await client.from('raztro_rankings').select('alias')
    .eq('owner_id',user.id).maybeSingle());
}

export async function eraseCloud() {
  const {client} = await authenticatedClient();
  requireData(await client.rpc('raztro_erase'));
}

export async function deleteOwnAccount() {
  const {client} = await authenticatedClient();
  requireData(await client.rpc('delete_own_account'));
  try { await client.auth.signOut({scope:'local'}); } catch {}
  try { localStorage.removeItem('raztro-auth'); } catch {}
}

export async function closeLocalSession() {
  const client = await database();
  requireData(await client.auth.signOut({scope:'local'}));
}
