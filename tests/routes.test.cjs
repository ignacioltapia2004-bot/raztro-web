const test=require('node:test');
const assert=require('node:assert/strict');
const mod=import('../routes.js');
const trace=(east=0, reverse=false, samples=9)=>{
  const points=Array.from({length:samples},(_,i)=>({
    lat:-38.73+i*.003/(samples-1), lon:-72.60+east,
  }));
  return (reverse ? points.reverse() : points).map((point,i)=>({...point,timestamp:i*3000}));
};
const run=(id,date,extra={})=>({
  id, date, name:'Carrera', mode:'gps', length:335, elapsed:680000, points:trace(), ...extra,
});

test('only continuous completed GPS runs yield routes',async()=>{
  const {recordedRoutes}=await mod;
  const out=recordedRoutes([
    run('demo',1,{mode:'demo'}),run('gap',2,{hasGap:true}),
    run('break',3,{points:[{lat:1,lon:2},{lat:1,lon:3,breakBefore:true}]}),
    run('invalid',4,{points:[{lat:99,lon:2},{lat:1,lon:3}]}),
    run('stale',5,{points:[{lat:1,lon:2,timestamp:0},{lat:1,lon:3,timestamp:45000}]}),
    run('empty',6,{points:[]}),run('unfinished',7,{elapsed:0}),run('done',8),
  ]);
  assert.equal(out.length,1);
  assert.equal(out[0].id,'personal:done');
  assert.equal(out[0].source,'personal');
  assert.equal(out[0].minutes,12);
  assert(out[0].points.every(p=>!('timestamp' in p)));
});

test('repeat grouping includes reverse and different sampling, excludes a nearby parallel route',async()=>{
  const {recordedRoutes}=await mod;
  const old=run('old',1);
  const reverse=run('reverse',20,{points:trace(.00002,true,25)});
  const same=run('same',15,{points:trace(-.00002,false,13)});
  // About 12 metres east at this latitude: parallel, separate, not a repeat.
  const parallel=run('parallel',21,{points:trace(.00014)});
  const out=recordedRoutes([parallel,same,reverse,old,old]);
  assert.deepEqual(out.map(r=>[r.id,r.repeats,r.recentAt]),[
    ['personal:old',3,20],['personal:parallel',1,21],
  ]);
  assert.equal(recordedRoutes([old,same])[0].id,out[0].id);
});

test('suggestions use a time ceiling and prefer repeats then recency, at most three',async()=>{
  const {suggestions}=await mod;
  const catalog=[
    {id:'old', repeats:1, recentAt:1, minutes:8},
    {id:'new', repeats:1, recentAt:10, minutes:10},
    {id:'repeat', repeats:2, recentAt:1, minutes:13},
    {id:'hard', repeats:3, recentAt:11, minutes:30},
  ];
  assert.deepEqual(suggestions(15,catalog).map(r=>r.id),['repeat','new','old']);
  assert.deepEqual(suggestions(40,catalog).map(r=>r.id),['hard','repeat','new']);
  assert.deepEqual(suggestions(1,catalog),[]);
  assert.equal(catalog[0].id,'old');
});
