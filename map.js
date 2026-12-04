import { TEMUCO, distance } from './geo.js';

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

function line(ctx, points, close = false) {
  if (!points.length) return;
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (const point of points.slice(1)) ctx.lineTo(...point);
  if (close) ctx.closePath();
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
    this.mode = 'gps';
    this.width = 0;
    this.height = 0;
    this.gpsZoom = 16;
    this.center = TEMUCO;
    this.follow = true;
    this.streets = false;
    this.onViewportChange = null;
    this.data = { zones: [], active: [], selected: null, runStatus: 'idle' };

    new ResizeObserver(() => this.resize()).observe(canvas);

    const pointers = new Map();
    let drag = null;
    let pinch = null;
    canvas.addEventListener('pointerdown',(event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      canvas.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
      if (pointers.size === 1) drag={id:event.pointerId,x:event.clientX,y:event.clientY};
      if (pointers.size === 2) {
        drag=null;
        const [a,b]=[...pointers.values()];
        pinch={distance:Math.hypot(a.x-b.x,a.y-b.y)};
      }
    });
    canvas.addEventListener('pointermove',(event) => {
      if (!pointers.has(event.pointerId)) return;
      pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
      if (pointers.size===2) {
        const [a,b]=[...pointers.values()];
        const next=Math.hypot(a.x-b.x,a.y-b.y);
        if (pinch && Math.abs(next-pinch.distance)>36) {
          this.changeZoom(next>pinch.distance?1:-1);
          pinch={distance:next};
        }
        return;
      }
      if (drag?.id!==event.pointerId) return;
      const dx=event.clientX-drag.x, dy=event.clientY-drag.y;
      drag={id:event.pointerId,x:event.clientX,y:event.clientY};
      if (dx||dy) this.pan(dx,dy);
    });
    const endPointer=(event)=>{
      pointers.delete(event.pointerId);
      if (!pointers.size) { drag=null; pinch=null; }
      else if (pointers.size===1) {
        const [id,point]=[...pointers.entries()][0];
        drag={id,x:point.x,y:point.y};
        pinch=null;
      }
      this.onViewportChange?.(this.getBounds());
    };
    for (const name of ['pointerup','pointercancel','lostpointercapture']) canvas.addEventListener(name,endPointer);
    canvas.addEventListener('wheel', (event) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      this.changeZoom(event.deltaY < 0 ? 1 : -1);
    }, { passive: false });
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
    this.onViewportChange?.(this.getBounds());
  }

  setMode(mode, follow = true) {
    this.mode = mode;
    this.follow = follow;
    this.gpsZoom = 16;
    this.center = TEMUCO;
  }

  changeZoom(direction) {
    this.gpsZoom = Math.min(19, Math.max(12,this.gpsZoom+direction));
    this.draw();
    this.onViewportChange?.(this.getBounds());
  }

  pan(dx, dy) {
    this.follow = false;
    const [x,y] = mercator(this.center);
    const size = TILE * 2 ** this.gpsZoom;
    this.center = geoFromMercator(x-dx/size, Math.max(0, Math.min(1,y-dy/size)));
    this.draw();
    this.onViewportChange?.(this.getBounds());
  }

  setStreets(enabled) {
    this.streets = enabled;
    this.draw();
  }

  recenter() {
    this.follow = true;
    const points = this.data.active.length ? this.data.active : this.data.selected?.points ?? [];
    this.gpsZoom = this.data.fix ? this.zoomForFix(this.data.fix) : 16;
    this.center = this.data.fix ?? points?.at(-1) ?? this.data.zones[0]?.points[0] ?? TEMUCO;
    this.draw();
    this.onViewportChange?.(this.getBounds());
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
    this.gpsZoom = 19;
    const targetMetersPerPixel = diagonal / (Math.min(this.width,this.height)*.7);
    while (this.gpsZoom > 12 && this.metersPerPixel() < targetMetersPerPixel) this.gpsZoom -= 1;
    this.draw();
    this.onViewportChange?.(this.getBounds());
  }

  metersPerPixel() {
    return (40_075_016.7 * Math.cos(this.center.lat*RAD)) / (TILE * 2 ** this.gpsZoom);
  }

  getBounds() {
    const [x,y] = mercator(this.center);
    const world = TILE * 2 ** this.gpsZoom;
    const northWest = geoFromMercator(x-this.width/(2*world),y-this.height/(2*world));
    const southEast = geoFromMercator(x+this.width/(2*world),y+this.height/(2*world));
    return {
      south: Math.min(northWest.lat,southEast.lat),
      west: northWest.lon,
      north: Math.max(northWest.lat,southEast.lat),
      east: southEast.lon,
    };
  }

  position(point) {
    const [x,y] = mercator(point);
    const [cx,cy] = mercator(this.center);
    const size = TILE * 2 ** this.gpsZoom;
    return [(((x-cx+.5)%1+1)%1-.5)*size+this.width/2,(y-cy)*size+this.height/2];
  }

  update(data) {
    const previousCenter = this.center;
    const firstFix = !this.data.fix && data.fix;
    this.data = data;
    if (this.follow || firstFix) {
      const best = data.fix ?? data.active.at(-1) ?? data.zones[0]?.points[0];
      if (best) this.center = best;
      if (firstFix) this.gpsZoom = this.zoomForFix(data.fix);
    }
    this.draw();
    if (this.center !== previousCenter && (this.center.lat !== previousCenter.lat || this.center.lon !== previousCenter.lon))
      this.onViewportChange?.(this.getBounds());
  }

  drawTiles() {
    const enabled = this.streets;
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
    const { ctx, width, height, data } = this;
    if (!width || !height) return;
    this.drawTiles();
    ctx.clearRect(0,0,width,height);
    if (!this.streets) this.grid();

    const vignette = ctx.createRadialGradient(width/2,height/2,Math.min(width,height)*.15,width/2,height/2,Math.hypot(width,height)*.54);
    vignette.addColorStop(0,'#10161000');
    vignette.addColorStop(1,'#1016106d');
    ctx.fillStyle = vignette;
    ctx.fillRect(0,0,width,height);

    for (const zone of data.communityZones ?? []) {
      const ownZone = zone.owner_id === data.ownerId;
      paintPolygon(ctx, zone.points.map(p => this.position(p)), ownZone ? '#c7df6785' : '#ff5262', ownZone ? '#c1e64524' : '#ff52622b', !ownZone);
    }
    for (const zone of data.zones) {
      const isSelected = data.selected?.id === zone.id;
      paintPolygon(ctx, zone.points.map(p => this.position(p)), isSelected ? '#eeffac' : '#c7df6785', isSelected ? '#d4fa555e' : '#c1e64524');
    }

    const suggested = data.suggested ?? [];
    for (const route of suggested) {
      const points = route.points.map(p=>this.position(p));
      if (!points.length) continue;
      ctx.save();
      const color=route.community ? '#69d6ff' : '#c7adff';
      if (route.community) {
        ctx.lineCap='round';
        ctx.lineJoin='round';
        ctx.strokeStyle='#162b37';
        ctx.lineWidth=route.selected ? 9 : 6;
        line(ctx,points);
        ctx.stroke();
      }
      ctx.setLineDash(route.selected || route.community ? [] : [4,5]);
      ctx.strokeStyle=color;
      ctx.lineWidth=route.selected ? 5 : route.community ? 3 : 2;
      line(ctx,points);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle=color;
      ctx.beginPath();
      ctx.arc(...points[0],5,0,Math.PI*2);
      ctx.fill();
      ctx.restore();
    }

    const active = data.active.map(p => this.position(p));
    if (active.length && !data.selected) {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      active.forEach(([x,y],i)=>{
        if (!i || data.active[i].breakBefore) ctx.moveTo(x,y);
        else ctx.lineTo(x,y);
      });
      ctx.strokeStyle = '#151d11';
      ctx.lineWidth = 6;
      ctx.stroke();
      ctx.strokeStyle = LIME;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.fillStyle='#ffc983';
      data.active.forEach((point,i)=>{
        if (!i || !point.breakBefore) return;
        for (const [x,y] of [active[i-1],active[i]]) {
          ctx.beginPath();
          ctx.arc(x,y,3,0,Math.PI*2);
          ctx.fill();
        }
      });
      marker(ctx,active[0]);
      if (data.runStatus === 'running') marker(ctx,active.at(-1),true);
    }

    if (data.fix && !data.selected) {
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
