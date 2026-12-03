const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const source = readFileSync(join(__dirname,'..','app.js'),'utf8');
function harness() {
  const puts=new Map(), ui=new Map();
  const run={id:'r',client_run_id:'c',mode:'gps',raw:[],length:0,points:[],near:false,left:false,hiddenAt:null,started:0,timer:null};
  const c = vm.createContext({
    state:{run,mode:'gps'}, history:{runs:[],gps:[],demo:[]}, deferredOwner:undefined,
    owner:'runner-a', DRAFT_KEY:'autosave_active_run', gpsConsent:true,
    RULES:{maxPoints:2400,maxLength:30000,maxDuration:14400000,leave:55,closure:30,length:250,newArea:1000},
    START_ACCURACY:20, performance:{now:()=>120000}, window:{history:{replaceState(){}},setTimeout(){}},
    live:{status:'ready',stop(){},fix:null},
    $:id=>{if(!ui.has(id))ui.set(id,{open:false,checked:false,showModal(){this.open=true;}});return ui.get(id);},
    formatClock:()=>'',formatDistance:n=>String(n),
    saveHistory(next){if(c.fail)return false; c.saved=next;return true;},
    localStorage:{getItem:key=>puts.get(key),setItem:(key,value)=>puts.set(key,value),removeItem:key=>puts.delete(key)},
    elapsedTime:r=>r.elapsed??120000, validPoint:p=>Number.isFinite(p.lat),
    distance:(a,b)=>Math.abs(a.lat-b.lat),
    polygonForTrack:()=>[{lat:1,lon:0},{lat:2,lon:1},{lat:3,lon:0}],
    Territory:class{claim(){return {area:1700,newArea:1700};}},territory:{},uuidV4:()=> 'zone-1',
    showControls(){},showMetrics(){},showTerritory(){},renderHistory(){},renderStats(){},renderRank(){},
    setFeedback(message){c.feedback=message;},renderLocation(){},renderRunAction(){},drawMap(){},
    scheduleSync(){c.syncCalls=(c.syncCalls||0)+1;},syncWakeLock(){},showSummary(r){c.summary=r;},
    trackFixStatus:(last,fix)=>last&&fix.gap?'gap':'accept',
    smoothFix:(raw,p)=>{raw.push(p);return p;},
  });
  const slice=(a,b)=>source.slice(source.indexOf('function '+a),source.indexOf('function '+b));
  vm.runInContext(slice('endRun','toggleRun')+slice('draftKey','showSummary'),c);
  return {c,puts,ui,run,eval:s=>vm.runInContext(s,c)};
}
test('detection does not finish; opt-in saves a zone alongside an activity',()=>{
  const h=harness();
  h.eval("accept({lat:0,timestamp:1,accuracy:5});accept({lat:130,timestamp:2,accuracy:5});accept({lat:170,timestamp:3,accuracy:5});accept({lat:0,timestamp:4,accuracy:5});");
  assert.equal(h.c.state.run,h.run);assert.equal(h.run.circuit,4);assert.equal(h.c.history.runs.length,0);
  h.eval("$('run-claim').checked=true");
  h.eval("endRun('done')");
  assert.equal(h.c.history.gps.length,1);assert.equal(h.c.history.runs[0].zoneId,'zone-1');
});
test('GPS gap does not end or add an invented segment',()=>{
  const h=harness();
  h.eval("onLocation({lat:0,timestamp:1}); onLocation({lat:100,timestamp:2,gap:true}); onLocation({lat:112,timestamp:3});");
  assert.equal(h.c.state.run,h.run);
  assert.equal(h.run.length,12);assert.equal(h.run.points[1].breakBefore,true);assert.equal(h.run.hasGap,true);
});
test('unconfirmed save remains retryable, then commits exactly once',()=>{
  const h=harness();
  h.c.fail=true;
  h.eval("accept({lat:0,timestamp:1}); endRun('done')");
  assert.equal(h.c.state.run,h.run);assert.equal(h.c.history.runs.length,0);assert.equal(h.c.syncCalls,undefined);
  const draft=JSON.parse(h.puts.get('autosave_active_run:runner-a'));
  assert.equal(draft.finalized,true);
  h.c.state.run=null;h.eval('restoreDraft()');assert.equal(h.c.state.run.finalized,true);
  h.c.fail=false;h.eval("endRun('done'); endRun('done')");
  assert.equal(h.c.history.runs.length,1);assert.equal(h.c.syncCalls,1);assert.equal(h.puts.size,0);
});
test('draft of one account does not restore into another or a guest',()=>{
  const h=harness();
  h.eval("accept({lat:0,timestamp:1});state.run=null;owner='runner-b';restoreDraft();");
  assert.equal(h.c.state.run,null);
  h.eval("owner=null;restoreDraft();");assert.equal(h.c.state.run,null);
  h.eval("owner='runner-a';restoreDraft();");assert.equal(h.c.state.run.id,'r');
});
