// node_modules から配信用ライブラリを vendor/ にコピーする (CDN に依存しないため)
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
mkdirSync('vendor', { recursive: true });
const files = [
  ['node_modules/maplibre-gl/dist/maplibre-gl.js', 'vendor/maplibre-gl.js'],
  ['node_modules/maplibre-gl/dist/maplibre-gl.css', 'vendor/maplibre-gl.css'],
  ['node_modules/maplibre-gl/LICENSE.txt', 'vendor/LICENSE-maplibre-gl.txt'],
  ['node_modules/pmtiles/dist/pmtiles.js', 'vendor/pmtiles.js'],

];
for (const [a, b] of files) cpSync(a, b);
writeFileSync('vendor/VERSIONS.json', JSON.stringify({
  'maplibre-gl': pkg.dependencies['maplibre-gl'], pmtiles: pkg.dependencies.pmtiles,
}, null, 2) + '\n');
console.log('vendored', files.length, 'files');
