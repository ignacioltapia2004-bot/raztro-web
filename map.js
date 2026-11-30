import { DEMO_SCALE, TEMUCO, demoLatLon, demoXY, distance, street } from './geo.js';

const TILE = 256;
const LIME = '#dbff51';
const RAD = Math.PI / 180;

function mercator({ lat, lon }) {
  const latitude = Math.max(-85.05112878, Math.min(85.05112878, lat)) * RAD;
  return [(lon + 180) / 360, (1 - Math.asinh(Math.tan(latitude)) / Math.PI) / 2];
}

function geoFromMercator(x, y) {
  return { lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / RAD, lon: ((x % 1 + 1) % 1) * 360 - 180 };
}

function rng(seed) {
  let state = seed;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function line(ctx, points, close = false) {
  if (points.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (const point of points.slice(1)) ctx.lineTo(...point);
  if (close) ctx.closePath();
}

function outlinedText(ctx, text, x, y, color, size = 9, rotation = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.font = `700 ${size}px ui-monospace, monospace`;
  ctx.textAlign = 'center';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#222d22';
  ctx.strokeText(text, 0, 0);
  ctx.fillStyle = color;
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

function drawPark(ctx, vertices, center, seed) {
  line(ctx, vertices, true);
  ctx.fillStyle = '#354531';
  ctx.fill();
  ctx.save();
  ctx.clip();
  const random = rng(seed);
  for (let i = 0; i < 160; i += 1) {
    const x = center[0] - 150 + random() * 300;
    const y = center[1] - 107 + random() * 214;
    ctx.beginPath();
    ctx.arc(x, y, 1 + random() * 4, 0, 2 * Math.PI);
    ctx.fillStyle = i % 4 === 0 ? '#57654783' : '#41523bdd';
    ctx.fill();
  }
  ctx.restore();
}

function riverEdge(ctx, offset) {
  ctx.moveTo(-180, 665 + offset);
  ctx.bezierCurveTo(34, 655 + offset, 115, 531 + offset, 260, 548 + offset);
  ctx.bezierCurveTo(435, 570 + offset, 539, 645 + offset, 724, 604 + offset);
  ctx.bezierCurveTo(927, 559 + offset, 918, 481 + offset, 1058, 444 + offset);
  ctx.bezierCurveTo(1151, 421 + offset, 1248, 449 + offset, 1388, 423 + offset);
}

function river(ctx) {
  ctx.beginPath();
  riverEdge(ctx, 0);
  ctx.lineTo(1388, 870);
  ctx.lineTo(-180, 870);
  ctx.closePath();
  ctx.fillStyle = '#304330';
  ctx.fill();
  for (const [offset, width, color] of [
    [-7, 2, '#69765d'], [1, 2.15, '#9aab85'], [25, 43, '#273c3b'],
    [5, 1, '#637d6f'], [46, 1.3, '#698477'], [20, 0.8, '#55706a'], [32, 0.6, '#496062'],
    [59, 1, '#5c7559'], [70, .8, '#4c644e'],
  ]) {
    ctx.beginPath();
    riverEdge(ctx, offset);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

function drawGridArchitecture(ctx) {
  const random = rng(803);
  for (let col = -9; col < 23; col += 1) {
    for (let row = -9; row < 16; row += 1) {
      const x = 180 + col * 55;
      const y = 124 + row * 48;
      const light = random();
      line(ctx, [street(x + 3, y + 3), street(x + 52, y + 3), street(x + 52, y + 45), street(x + 3, y + 45)], true);
      ctx.fillStyle = light > .84 ? '#3e4c38' : light > .49 ? '#303d2e' : '#2c382c';
      ctx.fill();
      ctx.strokeStyle = '#4c5c4380';
      ctx.lineWidth = .65;
      ctx.stroke();
      for (let i = 0; i < 5; i += 1) {
        const dx = 8 + random() * 31;
        const dy = 7 + random() * 25;
        const w = 4 + random() * 8;
        const h = 3 + random() * 7;
        line(ctx, [street(x+dx,y+dy), street(x+dx+w,y+dy), street(x+dx+w,y+dy+h), street(x+dx,y+dy+h)], true);
        ctx.fillStyle = i % 2 ? '#626e4c45' : '#87936b2d';
        ctx.fill();
      }
    }
  }
}

function drawStreets(ctx) {
  for (let col = -9; col < 23; col += 1) {
    line(ctx, Array.from({ length: 26 }, (_, i) => street(180 + col * 55, -300 + i * 48)));
    ctx.strokeStyle = col === 4 || col === 12 ? '#918e6c' : '#657457';
    ctx.lineWidth = col === 4 || col === 12 ? 2.5 : .75;
    ctx.stroke();
  }
  for (let row = -9; row < 16; row += 1) {
    line(ctx, Array.from({ length: 32 }, (_, i) => street(-315 + i * 55, 124 + row * 48)));
    ctx.strokeStyle = row === 3 || row === 6 ? '#918b67' : '#617051';
    ctx.lineWidth = row === 3 || row === 6 ? 2.4 : .8;
    ctx.stroke();
  }
  line(ctx, [[-30,482],[120,457],[237,450],[368,487],[504,497],[673,468],[848,390],[1002,359],[1240,359]]);
  ctx.strokeStyle = '#a59d75';
  ctx.lineWidth = 2.6;
  ctx.stroke();
  line(ctx, [[-30,485],[120,461],[236,454],[366,490],[504,501],[674,472],[849,394],[1002,363],[1240,363]]);
  ctx.strokeStyle = '#4d6046';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function demoBackdrop(ctx) {
  ctx.fillStyle = '#273229';
  ctx.fillRect(-500,-350,2200,1500);
  drawGridArchitecture(ctx);
  drawStreets(ctx);
  drawPark(ctx, [[19,53],[145,16],[223,42],[206,143],[118,173],[32,134]], [115,93], 54);
  drawPark(ctx, [[886,6],[1153,-20],[1195,222],[1031,240],[895,211],[940,119]], [1030,118], 36);
  drawPark(ctx, [[686,466],[785,427],[859,458],[904,517],[816,572],[701,569]], [790,502], 89);
  river(ctx);
  ctx.fillStyle = '#1620184e';
  ctx.fillRect(-500,-350,2200,1500);
  outlinedText(ctx,'Centro',533,207,'#c4ccc0',18);
  outlinedText(ctx,'Río Cautín',557,611,'#aebfb7',18);
}

function paintPolygon(ctx, points, color, fill, dashed = false) {
  ctx.save();
  line(ctx, points, true);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = dashed ? 2.2 : 1.5;
  if (dashed) ctx.setLineDash([6, 4]);
  ctx.stroke();
  ctx.restore();
}

function marker(ctx, p, current = false) {
  if (!p) return;
  ctx.save();
  ctx.translate(...p);
  ctx.beginPath();
  ctx.arc(0,0,current ? 8 : 5.5,0,2*Math.PI);
  ctx.fillStyle = current ? LIME : '#202a19';
  ctx.strokeStyle = current ? '#253111' : '#f1ffd5';
  ctx.lineWidth = 2;
  ctx.fill();
  ctx.stroke();
  if (current) {
    ctx.beginPath();
    ctx.arc(0,0,12,0,2*Math.PI);
    ctx.strokeStyle = '#dcff5b80';
    ctx.lineWidth = 1.25;
    ctx.stroke();
  }
  ctx.restore();
}

function liveMarker(ctx, position, radius, coarse) {
  const color = coarse ? '#f0bd80' : LIME;
  ctx.save();
  ctx.translate(...position);
  if (radius > 8) {
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, 2 * Math.PI);
    ctx.fillStyle = color + '17';
    ctx.fill();
    ctx.strokeStyle = color + '99';
    ctx.lineWidth = 1;
    if (coarse) ctx.setLineDash([5,4]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  ctx.beginPath();
  ctx.arc(0, 0, 7, 0, 2 * Math.PI);
  ctx.fillStyle = coarse ? '#25241a' : color;
  ctx.strokeStyle = coarse ? color : '#192414';
  ctx.lineWidth = 2;
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function polygonCenter(points) {
  return points.reduce(([x,y], p) => [x+p[0]/points.length,y+p[1]/points.length], [0,0]);
}

function label(ctx, text, x, y, color = LIME) {
  ctx.save();
  ctx.font = '700 10px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const width = ctx.measureText(text).width + 21;
  ctx.beginPath();
  ctx.roundRect(x-width/2,y-10,width,20,4.5);
  ctx.fillStyle = '#202a18ee';
  ctx.fill();
  ctx.strokeStyle = color + '9a';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.fillText(text, x, y+.5);
  ctx.restore();
}

export class GameMap {
  constructor(canvas, tileLayer, scaleBar, attribution) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.tileLayer = tileLayer;
    this.scaleBar = scaleBar;
    this.attribution = attribution;
    this.tiles = new Map();
    this.mode = 'demo';
    this.width = 0;
    this.height = 0;
    this.zoom = 1;
    this.gpsZoom = 16;
    this.center = TEMUCO;
    this.follow = true;
    this.streets = false;
    this.data = { zones: [], active: [], preview: [], selected: null, runStatus: 'idle' };
    this.backdrop = document.createElement('canvas');
    this.backdrop.width = 1550;
    this.backdrop.height = 1040;
    const base = this.backdrop.getContext('2d');
    base.translate(190, 170);
    demoBackdrop(base);

    new ResizeObserver(() => this.resize()).observe(canvas);

    let drag = null;
    canvas.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
      canvas.setPointerCapture(event.pointerId);
    });
    canvas.addEventListener('pointermove', (event) => {
      if (drag?.id !== event.pointerId) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      drag.x = event.clientX;
      drag.y = event.clientY;
      if (dx || dy) this.pan(dx, dy);
    });
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      canvas.addEventListener(name, () => { drag = null; });
    }
    canvas.addEventListener('wheel', (event) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      this.changeZoom(event.deltaY < 0 ? 1 : -1);
    }, { passive: false });
  }

  get demoZoom() {
    const fit = Math.max(this.width/1120,this.height/655);
    return Math.max(.40, fit) * this.zoom;
  }

  get isSketch() {
    return this.mode === 'demo' || (!this.streets && !this.data.fix
      && !this.data.selected && !this.data.active.length && !this.data.zones.length);
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const scale = Math.min(window.devicePixelRatio || 1, 2);
    this.width = rect.width;
    this.height = rect.height;
    this.canvas.width = Math.round(rect.width * scale);
    this.canvas.height = Math.round(rect.height * scale);
    this.ctx.setTransform(scale,0,0,scale,0,0);
    this.draw();
  }

  setMode(mode, follow = true) {
    this.mode = mode;
    this.follow = follow;
    this.zoom = 1;
    this.gpsZoom = 16;
    this.center = TEMUCO;
  }

  changeZoom(direction) {
    if (this.isSketch) this.zoom = Math.min(3.2, Math.max(.58, this.zoom * (direction > 0 ? 1.25 : .8)));
    else this.gpsZoom = Math.min(19, Math.max(12,this.gpsZoom+direction));
    this.draw();
  }

  pan(dx, dy) {
    this.follow = false;
    if (this.isSketch) {
      const [x,y] = demoXY(this.center);
      this.center = demoLatLon(Math.max(-20,Math.min(1150,x-dx/this.demoZoom)),Math.max(10,Math.min(720,y-dy/this.demoZoom)));
    } else {
      const [x,y] = mercator(this.center);
      const size = TILE * 2 ** this.gpsZoom;
      this.center = geoFromMercator(x-dx/size, Math.max(0, Math.min(1,y-dy/size)));
    }
    this.draw();
  }

  setStreets(enabled) {
    this.streets = enabled;
    this.draw();
  }

  recenter() {
    this.follow = true;
    const points = this.data.active.length ? this.data.active : this.data.selected?.points ?? this.data.preview;
    if (this.isSketch) {
      this.center = TEMUCO;
      this.zoom = 1;
    } else {
      this.gpsZoom = this.data.fix ? this.zoomForFix(this.data.fix) : 16;
      this.center = this.data.fix ?? points?.at(-1) ?? this.data.zones[0]?.points[0] ?? TEMUCO;
    }
    this.draw();
  }

  zoomForFix(fix) {
    const target = Math.max(.45, fix.accuracy / 76);
    const maximumResolution = 40_075_016.7 * Math.cos(fix.lat * RAD) / TILE;
    return Math.max(12,Math.min(18,Math.floor(Math.log2(maximumResolution / target))));
  }

  showZone(zone) {
    const coordinate = zone.points[0];
    const cos = Math.cos(coordinate.lat * RAD);
    const xs = zone.points.map(point => ((point.lon-coordinate.lon+540)%360-180) * cos);
    const ys = zone.points.map(point => point.lat);
    const minLat = Math.min(...ys);
    const maxLat = Math.max(...ys);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const lon = coordinate.lon + (maxX + minX) / (2 * cos);
    this.center = { lat: (minLat+maxLat)/2, lon: ((lon+540)%360)-180 };
    this.follow = false;
    const diagonal = distance({lat:minLat,lon:coordinate.lon+minX/cos},{lat:maxLat,lon:coordinate.lon+maxX/cos});
    if (this.mode === 'demo') this.zoom = Math.max(.6,Math.min(1.5,0.73*Math.min(this.width,this.height)*DEMO_SCALE/(this.demoZoom/this.zoom*diagonal)));
    else {
      this.gpsZoom = 19;
      const targetMetersPerPixel = diagonal / (Math.min(this.width,this.height)*.7);
      while (this.gpsZoom > 12 && this.metersPerPixel() < targetMetersPerPixel) this.gpsZoom -= 1;
    }
    this.draw();
  }

  metersPerPixel() {
    if (this.isSketch) return DEMO_SCALE / this.demoZoom;
    return (40_075_016.7 * Math.cos(this.center.lat*RAD)) / (TILE * 2 ** this.gpsZoom);
  }

  position(point) {
    if (this.isSketch) {
      const [x,y] = demoXY(point);
      const [cx,cy] = demoXY(this.center);
      return [(x-cx)*this.demoZoom+this.width/2,(y-cy)*this.demoZoom+this.height/2];
    }
    const [x,y] = mercator(point);
    const [cx,cy] = mercator(this.center);
    const size = TILE * 2 ** this.gpsZoom;
    return [(((x-cx+.5)%1+1)%1-.5)*size+this.width/2,(y-cy)*size+this.height/2];
  }

  update(data) {
    const firstFix = !this.data.fix && data.fix;
    const wasSketch = this.isSketch;
    this.data = data;
    if (this.mode === 'gps' && (this.follow || (firstFix && wasSketch))) {
      const best = data.fix ?? data.active.at(-1) ?? data.zones[0]?.points[0];
      if (best) this.center = best;
      if (firstFix) this.gpsZoom = this.zoomForFix(data.fix);
    }
    this.draw();
  }

  drawTiles() {
    const enabled = this.mode === 'gps' && this.streets;
    this.attribution.hidden = !enabled;
    if (!enabled) {
      for (const image of this.tiles.values()) image.remove();
      this.tiles.clear();
      return;
    }
    const z = this.gpsZoom;
    const n = 2 ** z;
    const [x,y] = mercator(this.center);
    const left = x*n*TILE-this.width/2;
    const top = y*n*TILE-this.height/2;
    const current = new Set();
    for (let tx=Math.floor(left/TILE); tx<=Math.floor((left+this.width)/TILE); tx+=1) {
      for (let ty=Math.max(0,Math.floor(top/TILE)); ty<=Math.min(n-1,Math.floor((top+this.height)/TILE)); ty+=1) {
        const srcX = (tx % n + n) % n;
        const key = `${z}/${tx}/${ty}`;
        current.add(key);
        let tile = this.tiles.get(key);
        if (!tile) {
          tile = document.createElement('img');
          tile.alt = '';
          tile.width = TILE;
          tile.height = TILE;
          tile.src = `https://tile.openstreetmap.org/${z}/${srcX}/${ty}.png`;
          this.tileLayer.append(tile);
          this.tiles.set(key, tile);
        }
        tile.style.left = `${Math.round(tx*TILE-left)}px`;
        tile.style.top = `${Math.round(ty*TILE-top)}px`;
      }
    }
    for (const [key,tile] of this.tiles) {
      if (current.has(key)) continue;
      tile.remove();
      this.tiles.delete(key);
    }
  }

  grid() {
    const { ctx, width, height } = this;
    const size = 48;
    const x = (width/2)%size;
    const y = (height/2)%size;
    ctx.strokeStyle = '#74867436';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i=x; i<width; i+=size) { ctx.moveTo(i,0); ctx.lineTo(i,height); }
    for (let i=y; i<height; i+=size) { ctx.moveTo(0,i); ctx.lineTo(width,i); }
    ctx.stroke();
  }

  draw() {
    const { ctx, width, height, mode, data } = this;
    if (!width || !height) return;
    this.drawTiles();
    ctx.clearRect(0,0,width,height);
    if (this.isSketch) {
      const [x,y] = demoXY(this.center);
      const z = this.demoZoom;
      ctx.fillStyle = '#263125';
      ctx.fillRect(0,0,width,height);
      ctx.drawImage(this.backdrop, width/2-(x+190)*z, height/2-(y+170)*z, this.backdrop.width*z, this.backdrop.height*z);
    } else if (!this.streets) this.grid();

    const vignette = ctx.createRadialGradient(width/2,height/2,Math.min(width,height)*.15,width/2,height/2,Math.hypot(width,height)*.54);
    vignette.addColorStop(0,'#10161000');
    vignette.addColorStop(1,'#1016106d');
    ctx.fillStyle = vignette;
    ctx.fillRect(0,0,width,height);

    for (const zone of data.zones) {
      const isSelected = data.selected?.id === zone.id;
      paintPolygon(ctx, zone.points.map(p => this.position(p)), isSelected ? '#eeffac' : '#c7df6785', isSelected ? '#d4fa555e' : '#c1e64524');
    }

    const preview = data.preview.map(p => this.position(p));
    if (data.runStatus === 'idle' && !data.selected && preview.length) {
      paintPolygon(ctx,preview,LIME,'#d6ff4e20',true);
      label(ctx,'Circuito de prueba',...polygonCenter(preview.slice(0,-1)));
    }
    const active = data.active.map(p => this.position(p));
    if (active.length && !data.selected) {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      line(ctx,active);
      ctx.strokeStyle = '#151d11';
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.strokeStyle = LIME;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      marker(ctx,active[0]);
      if (data.runStatus === 'running') marker(ctx,active.at(-1),true);
    } else if (data.runStatus === 'idle' && !data.selected && preview.length) marker(ctx,preview[0]);

    if (mode === 'gps' && data.fix && !data.selected) {
      const scaleAtFix = 40_075_016.7 * Math.cos(data.fix.lat * RAD) / (TILE * 2 ** this.gpsZoom);
      const radius = data.showAccuracy ? Math.min(Math.hypot(width,height) * 8, data.fix.accuracy / scaleAtFix) : 0;
      liveMarker(ctx,this.position(data.fix),radius,data.stale || data.fix.accuracy > 40);
    }

    const metersPerPixel = this.metersPerPixel();
    const units = [10,20,50,100,150,200,300,500,1000,2000,5000];
    const length = units.findLast(value => value / metersPerPixel <= 98) ?? 10;
    this.scaleBar.style.width = `${Math.min(115,length/metersPerPixel)}px`;
    this.scaleBar.firstElementChild.textContent = length < 1000 ? `${length} m` : `${length/1000} km`;
  }
}
