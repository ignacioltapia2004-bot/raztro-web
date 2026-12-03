const test = require('node:test');
const assert = require('node:assert/strict');
const location = import('../location.js');
const fix = (lon,timestamp) => ({lat:-38.73,lon,accuracy:5,timestamp});

test('GPS after a stale interval starts a new segment even when position moved less than 90 m', async () => {
  const { trackFixStatus, STALE_AFTER } = await location;
  const first = fix(-72.60,1000);
  assert.equal(trackFixStatus(first,fix(-72.5993,1000+STALE_AFTER+1)),'gap');
  assert.equal(trackFixStatus(first,fix(-72.5993,8000)),'accept');
  assert.equal(trackFixStatus(first,fix(-72.60,1001)),'ignore');
});

test('watch timeout is reported after an initial fix, and the next fix can recover', async () => {
  const { LiveLocation } = await location;
  let success, error;
  const states=[];
  const clock=Date.now();
  const live=new LiveLocation({
    watchPosition(onSuccess,onError){success=onSuccess;error=onError;return 1;},
    clearWatch(){},
  },value=>states.push([live.status,Boolean(value)]));
  const reading=(longitude,timestamp)=>({coords:{latitude:-38.73,longitude,accuracy:5},timestamp});
  live.start();
  success(reading(-72.60,clock-1000));
  error({code:3});
  assert.equal(live.fix.lon,-72.60);
  success(reading(-72.5993,clock));
  assert.deepEqual(states,[['locating',false],['ready',true],['unavailable',false],['ready',true]]);
});
