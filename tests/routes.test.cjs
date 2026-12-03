const test=require('node:test');
const assert=require('node:assert/strict');
const mod=import('../routes.js');
test('time suggestions are bounded, ordered, and use connected out-back geometry',async()=>{
 const {routes,suggestions,routeById}=await mod;
 assert.equal(routes.length,3);
 assert.equal(suggestions(1).length,0);
 assert.equal(suggestions(15).length,1);
 assert.equal(suggestions(25).length,2);
 assert.equal(suggestions(40).length,3);
 assert.ok(suggestions(25).every(r=>r.minutes<=25));
 assert.ok(suggestions(25)[0].minutes>suggestions(25)[1].minutes);
 for(const r of routes){assert.ok(r.points.length>20);assert.deepEqual(r.points[0],r.points.at(-1));assert.equal(routeById(r.id),r);}
});
