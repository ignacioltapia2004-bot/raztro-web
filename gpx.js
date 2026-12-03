const XML_ENTITIES = { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&apos;' };

function xmlText(value) {
  return [...value].filter(char => {
    const code = char.codePointAt(0);
    return code === 0x09 || code === 0x0a || code === 0x0d
      || (code >= 0x20 && code <= 0xd7ff) || (code >= 0xe000 && code <= 0xfffd)
      || (code >= 0x10000 && code <= 0x10ffff);
  }).join('').replace(/[&<>"']/g, char => XML_ENTITIES[char]);
}

function pointTime(timestamp) {
  if (!Number.isFinite(timestamp)) return '';
  const date = new Date(timestamp);
  if (!Number.isFinite(date.valueOf())) return '';
  const iso = date.toISOString();
  return /^(?!0000)\d{4}-/.test(iso) ? `<time>${iso}</time>` : '';
}

// Serialize only the recorded positions. Missing coordinates or explicit GPS
// breaks end a segment; missing timestamps stay absent. No network is used.
export function buildGpx(run) {
  if (!Array.isArray(run?.points)) return null;
  const segments = [];
  let segment = [];
  for (const point of run.points) {
    const valid = point && Number.isFinite(point.lat) && Math.abs(point.lat) <= 90
      && Number.isFinite(point.lon) && Math.abs(point.lon) <= 180;
    if ((!valid || point.breakBefore) && segment.length) {
      segments.push(segment);
      segment = [];
    }
    if (!valid) continue;
    // GPX 1.1 represents +180 and -180 at the same meridian as -180.
    const roundedLon = point.lon.toFixed(7);
    const lon = roundedLon === '180.0000000' ? '-180.0000000' : roundedLon;
    segment.push(`    <trkpt lat="${point.lat.toFixed(7)}" lon="${lon}">${pointTime(point.timestamp)}</trkpt>`);
  }
  if (segment.length) segments.push(segment);
  if (!segments.length) return null;
  const name = typeof run.name === 'string' ? xmlText(run.name).trim() : '';
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="RAZTRO" xmlns="http://www.topografix.com/GPX/1/1">',
    ' <trk>',
    `  <name>${name || 'Carrera RAZTRO'}</name>`,
    ...segments.flatMap(points => ['   <trkseg>', ...points, '   </trkseg>']),
    ' </trk>',
    '</gpx>',
    '',
  ].join('\n');
}
