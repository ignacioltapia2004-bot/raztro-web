const test=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const source=readFileSync(path.join(__dirname,'..','cloud.js'),'utf8');
const sync=source.slice(source.indexOf('export async function syncRuns'),source.indexOf('export async function shareMark')).replace('export ','');
function fixture(owner='a') {
  const calls=[];
  const client={
    rpc:async()=>({data:null}),
    from:table=>({
      upsert:async rows=>{calls.push(rows);return {data:null};},
      select:()=>({eq:(_,id)=>({
        maybeSingle:async()=>({data:null}),
        order:()=>({order:()=>({range:async()=>({data:[]})})}),
      })}),
    }),
  };
  let auth={access_token:'token-a'};
  const scope=vm.createContext({
    authenticatedClient:async()=>({user:{id:owner},session:auth}),
    requireData:res=>res.data,
    loadSupabase:async()=>{
      // Changing the live session cannot change the captured request identity.
      auth={access_token:'token-b'};
      return {createClient:(_,__,options)=>{calls.push(options.accessToken());return client;}};
    },
    URL:'https://example.test',KEY:'publishable',
  });
  vm.runInContext(sync,scope);
  return {sync:scope.syncRuns,calls};
}
const run={id:'r',client_run_id:'id',user_id:'a',date:1,length:1,elapsed:1};
test('sync rejects session changes and mixed-owner records before networking',async()=>{
  for(const [owner,record] of [['b',run],['a',{...run,user_id:'b'}]]) {
    const f=fixture(owner);
    await assert.rejects(f.sync([{run:record}],null,'a'),/Cambió la cuenta/);
    assert.equal(f.calls.length,0);
  }
});
test('sync uses captured bearer and explicitly labels the checked owner',async()=>{
  const f=fixture();
  await f.sync([{run,zone:null}],null,'a');
  assert.equal(await f.calls[0],'token-a');
  assert.equal(f.calls[1][0].owner_id,'a');
});
