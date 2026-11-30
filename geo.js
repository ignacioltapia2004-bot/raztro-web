const EARTH_RADIUS = 6_371_008.8;
const RAD = Math.PI / 180;
const GRID = 10;
const REFERENCE_COSINE = Math.cos(38.73 * RAD);
const WORLD_COLUMNS = Math.round(2 * Math.PI * EARTH_RADIUS * REFERENCE_COSINE / GRID);

export const RULES = { length: 250, closure: 30, leave: 55, newArea: 1000, maxLength: 30_000, maxPoints: 2400, maxDuration: 14_400_000 };
export const TEMUCO = { lat: -38.7359, lon: -72.5989 };
export const DEMO_SCALE = 1.55;

export function distance(a, b) {
  const lat = (b.lat - a.lat) * RAD;
  const lon = (b.lon - a.lon) * RAD;
  const h = Math.sin(lat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(lon / 2) ** 2;
  return 2 * EARTH_RADIUS * Math.asin(Math.sqrt(Math.min(1, h)));
}

export function demoLatLon(x, y) {
  return {
    lat: TEMUCO.lat - (y - 350) * DEMO_SCALE / (EARTH_RADIUS * RAD),
    lon: TEMUCO.lon + (x - 560) * DEMO_SCALE / (EARTH_RADIUS * RAD * Math.cos(TEMUCO.lat * RAD)),
  };
}

export function demoXY({ lat, lon }) {
  return [
    560 + (lon - TEMUCO.lon) * EARTH_RADIUS * RAD * Math.cos(TEMUCO.lat * RAD) / DEMO_SCALE,
    350 - (lat - TEMUCO.lat) * EARTH_RADIUS * RAD / DEMO_SCALE,
  ];
}

export function street(x, y) {
  return [
    x + 0.17 * (y - 340) + 8 * Math.sin(y / 67),
    y - 0.115 * (x - 560) + 8 * Math.sin(x / 105),
  ];
}

function blocks(corners) {
  return corners.map(([col, row]) => demoLatLon(...street(180 + col * 55, 124 + row * 48)));
}

const DEMO_COURSES = [
  { name: 'Circuito Centro', corners: [[4,6],[4,3],[6,3],[8,3],[8,6],[6,6],[4,6]] },
  { name: 'Circuito Campus', corners: [[0,4],[0,1],[4,1],[4,4],[0,4]] },
  { name: 'Circuito Estación', corners: [[9,5],[9,1],[12,1],[12,5],[9,5]] },
  { name: 'Circuito Poniente', corners: [[0,8],[0,5],[3,5],[3,8],[0,8]] },
  { name: 'Circuito Mirador', corners: [[6,2],[6,-1],[10,-1],[10,2],[6,2]] },
  { name: 'Circuito Parque', corners: [[5,9],[5,7],[9,7],[9,9],[5,9]] },
];

export const COURSES = DEMO_COURSES.map(({ name, corners }) => ({ name, points: blocks(corners) }));
export const DEMO_RIVALS = [
  { name: 'Vale Sur', initials: 'VS', color: '#9dbcdc', total: 183400, zones: 8, best: 71400, outline: blocks([[9,8],[9,6],[12,6],[12,8]]) },
  { name: 'Nico Trail', initials: 'NT', color: '#dfa984', total: 125600, zones: 4, best: 80600, outline: blocks([[1,6],[1,4],[3,4],[3,6]]) },
  { name: 'Fran KM', initials: 'FK', color: '#adadce', total: 39100, zones: 2, best: 27500, outline: blocks([[7,0],[7,1],[8,1],[8,0]]) },
];

export function sampleCourse(points, spacing = 22) {
  const samples = [points[0]];
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    const steps = Math.ceil(distance(a, b) / spacing);
    for (let j = 1; j <= steps; j += 1) {
      const t = j / steps;
      samples.push({ lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t });
    }
  }
  return samples;
}

function projected(points) {
  let previous;
  return points.map(({ lat, lon }) => {
    let x = (lon + 180) / 360 * WORLD_COLUMNS * GRID;
    const world = WORLD_COLUMNS * GRID;
    if (previous !== undefined) x += world * Math.round((previous - x) / world);
    previous = x;
    return [x, EARTH_RADIUS * Math.sin(lat * RAD) / REFERENCE_COSINE];
  });
}

function orientation(a, b, c) {
  const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  return Math.abs(cross) < 1e-6 ? 0 : Math.sign(cross);
}

function onSegment(a, b, c) {
  return Math.min(a[0], b[0]) <= c[0] && c[0] <= Math.max(a[0], b[0])
    && Math.min(a[1], b[1]) <= c[1] && c[1] <= Math.max(a[1], b[1]);
}

function intersects(a, b, c, d) {
  const abc = orientation(a,b,c);
  const abd = orientation(a,b,d);
  const cda = orientation(c,d,a);
  const cdb = orientation(c,d,b);
  return (abc * abd < 0 && cda * cdb < 0) || (abc === 0 && onSegment(a,b,c))
    || (abd === 0 && onSegment(a,b,d)) || (cda === 0 && onSegment(c,d,a)) || (cdb === 0 && onSegment(c,d,b));
}

export function polygonForTrack(track) {
  const points = [...track];
  if (points.length > 1 && distance(points[0], points.at(-1)) < 0.8) points.pop();
  if (points.length < 3 || points.length > RULES.maxPoints) return null;
  const polygon = projected(points);
  for (let i = 0; i < polygon.length - 1; i += 1) {
    for (let j = i + 2; j < polygon.length; j += 1) {
      if (i === 0 && j === polygon.length - 1) continue;
      if (intersects(polygon[i], polygon[i + 1], polygon[j], polygon[(j + 1) % polygon.length])) return null;
    }
  }
  return points;
}

function addSpan(spans, first, last) {
  const width = last - first + 1;
  if (width <= 0) return;
  const start = ((first % WORLD_COLUMNS) + WORLD_COLUMNS) % WORLD_COLUMNS;
  const end = start + width - 1;
  spans.push([start, Math.min(end, WORLD_COLUMNS - 1)]);
  if (end >= WORLD_COLUMNS) spans.push([0, end - WORLD_COLUMNS]);
}

function mergeSpans(spans) {
  const merged = [];
  for (const [start, end] of spans.sort((a, b) => a[0] - b[0])) {
    const previous = merged.at(-1);
    if (previous && start <= previous[1] + 1) previous[1] = Math.max(previous[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

function polygonRows(points) {
  const polygon = projected(points);
  const crossingRows = new Map();
  for (let i = 0; i < polygon.length; i += 1) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    if (a[1] === b[1]) continue;
    const firstRow = Math.ceil(Math.min(a[1], b[1]) / GRID - 0.5);
    const limit = Math.ceil(Math.max(a[1], b[1]) / GRID - 0.5);
    for (let row = firstRow; row < limit; row += 1) {
      const t = ((row + 0.5) * GRID - a[1]) / (b[1] - a[1]);
      if (!crossingRows.has(row)) crossingRows.set(row, []);
      crossingRows.get(row).push(a[0] + t * (b[0] - a[0]));
    }
  }

  const rows = new Map();
  for (const [row, values] of crossingRows) {
    values.sort((a,b) => a-b);
    const spans = [];
    for (let i = 0; i < values.length - 1; i += 2) {
      addSpan(spans, Math.ceil(values[i] / GRID - 0.5), Math.ceil(values[i + 1] / GRID - 0.5) - 1);
    }
    if (spans.length) rows.set(row, mergeSpans(spans));
  }
  return rows;
}

function cellCount(spans) {
  return spans.reduce((sum, [start, end]) => sum + end - start + 1, 0);
}

export class Territory {
  #occupied = new Map();

  constructor(zones = []) {
    for (const zone of zones) this.claim(zone.points, true);
  }

  claim(points, force = false) {
    const rows = polygonRows(points);
    const mergedRows = new Map();
    let area = 0;
    let newArea = 0;
    for (const [row, spans] of rows) {
      const occupied = this.#occupied.get(row) ?? [];
      const merged = mergeSpans([...occupied, ...spans]);
      area += cellCount(spans) * GRID ** 2;
      newArea += (cellCount(merged) - cellCount(occupied)) * GRID ** 2;
      mergedRows.set(row, merged);
    }
    if (force || newArea >= RULES.newArea) {
      for (const [row, spans] of mergedRows) this.#occupied.set(row, spans);
    }
    return { area, newArea };
  }
}
