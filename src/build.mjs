import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const work = path.dirname(fileURLToPath(import.meta.url));
const out = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(work, '../outputs');
const read = name => fs.readFileSync(path.join(work, name), 'utf8').replaceAll('\r\n', '\n');
const json = name => JSON.parse(read(name));
const project = ([lng, lat]) => [(lng + 122.53) * 6100, (37.822 - lat) * 7718];
const fmt = n => String(Math.round(n * 10) / 10);
const escapeStyle = text => text.replaceAll('*/', '* /').replace(/<\/style/gi, '<\\/style');
const escapeScript = text => {
  if (/<\/script/i.test(text)) throw new Error('Embedded script source contains closing </script tag.');
  return text;
};

function line(coords, closed = false) {
  let prev = null;
  const pts = [];
  for (const xy of coords) {
    if (!Array.isArray(xy) || xy.length < 2 || !Number.isFinite(xy[0]) || !Number.isFinite(xy[1])) continue;
    const p = project(xy);
    if (prev && Math.hypot(p[0] - prev[0], p[1] - prev[1]) < 0.6) continue;
    pts.push(fmt(p[0]) + ',' + fmt(p[1]));
    prev = p;
  }
  return pts.length > 1 ? 'M' + pts.join(' ') + (closed ? 'Z' : '') : '';
}
function polygon(geom) {
  if (!geom) return '';
  const polys = geom.type === 'MultiPolygon' ? geom.coordinates : [geom.coordinates];
  return polys.flatMap(poly => poly.map(ring => line(ring, true))).join('');
}
function layer(color, data, stroke = '', width = 1) {
  return '<path fill="' + color + '" d="' + data + '"' + (stroke ? ' stroke="' + stroke + '" stroke-width="' + width + '"' : '') + '/>';
}

const city = json('city.geojson').features;
const streets = new Map();
for (const row of json('streets.json')) {
  if (!row.line || !row.line.coordinates.length) continue;
  const lines = row.line.type === 'MultiLineString' ? row.line.coordinates : [row.line.coordinates];
  const level = Number(row.classcode);
  const key = level === 1 || level === 2 ? 'highway' : level === 3 ? 'arterial' : 'local';
  if (!streets.has(key)) streets.set(key, []);
  for (const coords of lines) streets.get(key).push(line(coords));
}
const parks = json('parks.json').features;
const parts = [layer('#e1e9df', city.map(f => polygon(f.geometry)).join(''), '#a7bcb1', 0.5)];
parts.push(
  layer(
    '#c2d8b7',
    city
      .filter(f => ['Presidio', 'Golden Gate Park', 'McLaren Park', 'Lincoln Park'].includes(f.properties.nhood))
      .map(f => polygon(f.geometry))
      .join('')
  )
);
parts.push(
  layer(
    '#c7dcbf',
    parks
      .filter(f => f.properties.city?.toLowerCase().includes('san francisco'))
      .map(f => polygon(f.geometry))
      .join('')
  )
);
parts.push('<g fill="none" stroke-linejoin="round" stroke-linecap="round">');
for (const [k, w, c] of [
  ['local', 1.1, '#fcfdf8'],
  ['arterial', 2, '#ffffff'],
  ['highway', 3.6, '#cad3bc'],
  ['highway', 2.1, '#fff8d6'],
]) {
  parts.push('<path stroke="' + c + '" stroke-width="' + w + '" d="' + (streets.get(k) || []).join('') + '"/>');
}
parts.push('</g>');
const labels = [
  ['Presidio', -122.47, 37.799, 'parkLabel'],
  ['Golden Gate Park', -122.484, 37.7695, 'parkLabel'],
  ['MARINA', -122.438, 37.802],
  ['RICHMOND', -122.48, 37.781],
  ['PACIFIC HEIGHTS', -122.445, 37.79],
  ['NORTH BEACH', -122.411, 37.804],
  ['NOB HILL', -122.416, 37.791],
  ['SOMA', -122.403, 37.778],
  ['HAYES VALLEY', -122.427, 37.777],
  ['SUNSET', -122.49, 37.752],
  ['HAIGHT', -122.446, 37.768],
  ['CASTRO', -122.437, 37.758],
  ['MISSION', -122.414, 37.755],
  ['POTRERO HILL', -122.399, 37.757],
  ['TWIN PEAKS', -122.451, 37.752],
  ['NOE VALLEY', -122.434, 37.746],
  ['BERNAL HEIGHTS', -122.411, 37.741],
  ['BAYVIEW', -122.383, 37.731],
  ['EXCELSIOR', -122.43, 37.724],
  ['LAKE MERCED', -122.486, 37.722],
  ['San Francisco Bay', -122.354, 37.768, 'waterLabel'],
  ['Pacific Ocean', -122.534, 37.762, 'waterLabel'],
];
for (const [name, x, y, type = ''] of labels) {
  const xy = project([x, y]);
  parts.push('<text class="mapLabel ' + type + '" x="' + fmt(xy[0]) + '" y="' + fmt(xy[1]) + '">' + name + '</text>');
}

const fonts = [
  ['DM Sans', 'sans', '100 900'],
  ['DM Serif Text', 'serif', '400'],
]
  .map(
    ([name, file, weight]) =>
      '@font-face{font-family:"' +
      name +
      '";font-style:normal;font-weight:' +
      weight +
      ';font-display:swap;src:url(data:font/woff2;base64,' +
      fs.readFileSync(path.join(work, file + '.woff2')).toString('base64') +
      ') format("woff2")}'
  )
  .join('\n');
const licenses = ['dmsans', 'dmseriftext'].map(x => '/* ' + escapeStyle(read(x + '-license.txt')) + ' */').join('\n');
const style = fonts + '\n' + read('app.css').replace(/<\/style/gi, '<\\/style') + '\n' + licenses;
const snapshot = JSON.stringify({ asOf: '2026-12-08', rows: json('permits.json') }).replaceAll('<', '\\u003c');

let html = read('index.template.html');
const replacements = {
  __DEMO_LICENSE__: fs.readFileSync(path.resolve(work, '../LICENSE'), 'utf8').trim().replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replace(/\r?\n\r?\n/g, '</p><p>'),
  '/*__STYLE__*/': style,
  __BASEMAP__: parts.join(''),
  __SNAPSHOT__: snapshot,
  '/*__DATA__*/': escapeScript(read('permits.js')),
  '/*__MAP__*/': escapeScript(read('map.js')),
  '/*__APP__*/': escapeScript(read('app.js')),
};
for (const [key, val] of Object.entries(replacements)) html = html.replace(key, () => val);
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'Before the Sign Goes Up.html'), html);
console.log('Built portable explorer:', Buffer.byteLength(html), 'bytes.');
