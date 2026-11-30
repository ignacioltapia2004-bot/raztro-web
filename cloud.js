const URL = 'https://rzoaorucysyrivjyzhlh.supabase.co';
const KEY = 'sb_publishable_hvLjR2Lf4Ln6RYb9lsd84Q__eQ6uF3U';
const OWNER = 'raztro-account';
let sdk;
export function storedOwner() {
  try { return localStorage.getItem(OWNER) || null; } catch { return null; }
}
async function database() {
  if (!navigator.onLine) throw new Error('Sin conexión. Tu actividad queda en este dispositivo.');
  sdk ??= import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.89.0/+esm').then(({createClient}) =>
    createClient(URL,KEY,{auth:{storageKey:'raztro-auth',detectSessionInUrl:false}})).catch(error => {
      sdk=undefined;
      throw error;
    });
  return sdk;
}
function requireData(result) {
  if (result.error) throw new Error(result.error.message);
  return result.data;
}
export async function sessionAccount() {
  const client=await database();
  const data=requireData(await client.auth.getSession());
  return data.session?.user ?? null;
}
export async function changeAccount(action,email,password) {
  const client=await database();
  if (action==='logout') {
    requireData(await client.auth.signOut({scope:'local'}));
    localStorage.removeItem(OWNER);
    return {changed:true};
  }
  const data=requireData(await (action==='signup'
    ? client.auth.signUp({email,password,options:{emailRedirectTo:new globalThis.URL('./',location.href).href}})
    : client.auth.signInWithPassword({email,password})));
  if (!data.session) return {changed:false};
  localStorage.setItem(OWNER,data.session.user.id);
  return {changed:true};
}
async function ownDatabase(owner) {
  const client=await database();
  const current=requireData(await client.auth.getSession()).session?.user;
  if (!owner || current?.id!==owner) throw new Error('Inicia sesión en esta cuenta para sincronizar.');
  return client;
}
export async function rankRows(order,signal) {
  const client=await database();
  const data=requireData(await client.from('leaderboard')
    .select('alias,total,zones,best').order(order,{ascending:false}).order('alias').limit(30).abortSignal(signal));
  return data.map(row=>({...row,total:Number(row.total),zones:Number(row.zones),best:Number(row.best)}));
}
export async function syncRuns(owner, pending, profile) {
  const client=await ownDatabase(owner);
  for (let first=0;first<pending.length;first+=12) {
    const rows=pending.slice(first,first+12).map(({run,zone})=>({
      id:run.id, owner_id:owner, ended_at:new Date(run.date).toISOString(),
      distance_m:Math.round(run.length), duration_ms:Math.round(run.elapsed),
      result:run, zone,
    }));
    requireData(await client.from('runs').upsert(rows,{onConflict:'owner_id,id',ignoreDuplicates:true}));
  }
  if (profile) requireData(await client.rpc('raztro_save_settings',{p_payload:profile.payload,p_updated:profile.updated}));
  const settings=requireData(await client.from('raztro_settings').select('payload,updated_at').eq('owner_id',owner).maybeSingle());
  const results=[];
  for (let first=0;;first+=100) {
    const rows=requireData(await client.from('runs').select('result,zone').eq('owner_id',owner)
      .order('ended_at',{ascending:false}).order('id').range(first,first+99));
    results.push(...rows);
    if (rows.length<100) break;
  }
  return {results,settings};
}
export async function shareMark(owner,alias,publish) {
  const client=await ownDatabase(owner);
  return requireData(await client.rpc('raztro_publish',{p_alias:alias,p_publish:publish}));
}
export async function ownMark(owner) {
  const client=await ownDatabase(owner);
  return requireData(await client.from('raztro_rankings').select('alias').eq('owner_id',owner).maybeSingle());
}
export async function eraseCloud(owner) {
  const client=await ownDatabase(owner);
  requireData(await client.rpc('raztro_erase'));
}
