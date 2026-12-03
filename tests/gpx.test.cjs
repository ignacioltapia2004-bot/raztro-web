const assert = require('node:assert/strict');
const { test } = require('node:test');
const { buildGpx } = require('../gpx.js');

test('GPX writes recorded points and their exact UTC times', () => {
  const timestamp = Date.parse('2026-12-03T15:12:13.051Z');
  const gpx = buildGpx({points:[
    {lat:-38.729,lon:-72.594,timestamp},
    {lat:-38.73,lon:-72.595,timestamp:timestamp+3000},
  ]});
  assert.match(gpx, /<gpx version="1\.1" creator="RAZTRO" xmlns="http:\/\/www\.topografix\.com\/GPX\/1\/1">/);
  assert.match(gpx, /lat="-38\.7290000" lon="-72\.5940000"><time>2026-12-03T15:12:13\.051Z<\/time>/);
  assert.match(gpx, /<time>2026-12-03T15:12:16\.051Z<\/time>/);
});

test('GPX breaks the track at gaps and invalid positions, with no invented times', () => {
  const gpx = buildGpx({date:123, elapsed:2000, points:[
    {lat:1,lon:2}, {lat:3,lon:4,breakBefore:true}, {lat:null,lon:5},
    {lat:6,lon:180,timestamp:1e20},
  ]});
  const segments = [...gpx.matchAll(/<trkseg>([\s\S]*?)<\/trkseg>/g)].map(match => match[1]);
  assert.equal(segments.length,3);
  assert(segments.every(segment => [...segment.matchAll(/<trkpt /g)].length === 1));
  assert.match(segments[2], /lon="-180\.0000000"/);
  assert.doesNotMatch(gpx, /<time>/);
});

test('GPX escapes XML text, keeps Unicode, and rejects empty tracks', () => {
  const gpx = buildGpx({name:'Cautín & <3 > "r" \' \u0000 🏃',points:[{lat:1,lon:2}]});
  assert.match(gpx, /<name>Cautín &amp; &lt;3 &gt; &quot;r&quot; &apos;  🏃<\/name>/);
  assert.doesNotMatch(gpx, /\u0000/);
  assert.equal(buildGpx(null),null);
  assert.equal(buildGpx({points:[]}),null);
  assert.equal(buildGpx({points:[{lat:91,lon:2},{lat:1,lon:181}]}),null);
});
