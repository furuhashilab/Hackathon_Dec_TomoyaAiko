/* global maplibregl */
import { url, notify, classColor } from './data.js';
import { registerTerrainProtocol } from './terrain-protocol.js';

export const INK = '#1f2623';
export const WATER = '#1d5b86';
export const DROP = '#0a7cc1';
const PAPER = '#efebe1';

const empty = { type: 'FeatureCollection', features: [] };

export function createMap(container, D, opts = {}) {
  registerTerrainProtocol(url('data/processed/terrain/terrain.pmtiles'));
  const v = D.region?.view || { center: [139.105, 35.975], zoom: 11.5, pitch: 50, bearing: -20 };
  const dz = D.region?.dem || { wide_zooms: [6, 11], study_zooms: [12, 13], wide_bbox: [138.6, 35.45, 140.15, 36.35] };
  const dem = { type: 'raster-dem', tiles: ['yterrain://{z}/{x}/{y}'], encoding: 'terrarium', tileSize: 256,
    minzoom: dz.wide_zooms[0], maxzoom: dz.study_zooms[1], bounds: dz.wide_bbox };
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const style = {
    version: 8,
    sources: {
      dem: { ...dem },
      demShade: { ...dem },
      pale: { type: 'raster', tiles: ['https://cyberjapandata.gsi.go.jp/xyz/pale/{z}/{x}/{y}.png'], tileSize: 256, maxzoom: 18,
        attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">地理院タイル</a>' },
      photo: { type: 'raster', tiles: ['https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg'], tileSize: 256, maxzoom: 18,
        attribution: '<a href="https://maps.gsi.go.jp/development/ichiran.html" target="_blank" rel="noopener">地理院タイル（写真）</a>' },
      climate: { type: 'geojson', data: D.climate || empty, attribution: '気象庁メッシュ平年値図を加工' },
      admin: { type: 'geojson', data: D.admin || empty, attribution: '国土数値情報（行政区域）' },
      mask: { type: 'geojson', data: outsideMask(D.admin) },
      rivers: { type: 'geojson', data: D.rivers || empty, attribution: '地理院ベクトルタイル' },
      catchment: { type: 'geojson', data: D.catchment || empty },
      route: { type: 'geojson', data: D.route || empty, attribution: '© OpenStreetMap contributors（荒川下流）' },
      drops: { type: 'geojson', data: empty },
      dropHead: { type: 'geojson', data: empty },
      profileCursor: { type: 'geojson', data: empty },
    },
    layers: [
      { id: 'paper', type: 'background', paint: { 'background-color': PAPER } },
      { id: 'pale', type: 'raster', source: 'pale', layout: { visibility: 'none' }, paint: { 'raster-opacity': 0.85, 'raster-saturation': -0.6 } },
      { id: 'photo', type: 'raster', source: 'photo', layout: { visibility: 'none' }, paint: { 'raster-opacity': 0.95 } },
      { id: 'hillshade', type: 'hillshade', source: 'demShade', paint: {
        'hillshade-shadow-color': '#4a4436', 'hillshade-highlight-color': '#fbf8f0', 'hillshade-accent-color': '#6d6555',
        'hillshade-exaggeration': 0.55, 'hillshade-illumination-direction': 315 } },
      { id: 'climate', type: 'fill', source: 'climate', layout: { visibility: 'none' }, paint: { 'fill-opacity': 0.72, 'fill-antialias': false } },
      { id: 'climate-line', type: 'line', source: 'climate', minzoom: 12.5, layout: { visibility: 'none' }, paint: { 'line-color': '#ffffff', 'line-opacity': 0.25, 'line-width': 0.5 } },
      { id: 'mask', type: 'fill', source: 'mask', paint: { 'fill-color': PAPER, 'fill-opacity': 0.32 } },
      { id: 'catchment', type: 'fill', source: 'catchment', filter: ['==', ['geometry-type'], 'Polygon'], layout: { visibility: 'none' },
        paint: { 'fill-color': WATER, 'fill-opacity': 0.10 } },
      { id: 'catchment-line', type: 'line', source: 'catchment', filter: ['==', ['geometry-type'], 'Polygon'], layout: { visibility: 'none' },
        paint: { 'line-color': WATER, 'line-width': 1.6, 'line-dasharray': [3, 2] } },
      { id: 'water-area', type: 'fill', source: 'rivers', filter: ['==', ['get', 'kind'], 'waterarea'], paint: { 'fill-color': '#7fa9c4', 'fill-opacity': 0.85 } },
      { id: 'rivers', type: 'line', source: 'rivers', filter: ['==', ['get', 'kind'], 'river'],
        paint: { 'line-color': '#4f86ab', 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.4, 14, 1.4], 'line-opacity': 0.9 } },
      { id: 'admin-line', type: 'line', source: 'admin', paint: { 'line-color': '#6b6252', 'line-width': 0.8, 'line-dasharray': [4, 2], 'line-opacity': 0.8 } },
      { id: 'admin-focus', type: 'line', source: 'admin', filter: ['==', ['get', 'focus'], true], paint: { 'line-color': INK, 'line-width': 2.2 } },
      { id: 'route-casing', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
        paint: { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 3, 13, 7], 'line-opacity': 0.9 } },
      { id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round', visibility: 'none' },
        paint: { 'line-color': WATER, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1.6, 13, 4] } },
      { id: 'drops', type: 'line', source: 'drops', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': DROP, 'line-width': ['interpolate', ['linear'], ['zoom'], 9, 2, 14, 4.5], 'line-opacity': 0.95 } },
      { id: 'drop-head', type: 'circle', source: 'dropHead', paint: { 'circle-radius': 6, 'circle-color': DROP, 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 2 } },
      { id: 'profile-cursor', type: 'circle', source: 'profileCursor', paint: { 'circle-radius': 5, 'circle-color': '#ffffff', 'circle-stroke-color': INK, 'circle-stroke-width': 2 } },
    ],
  };

  const map = new maplibregl.Map({
    container, style,
    center: v.center, zoom: v.zoom, pitch: opts.pitch ?? v.pitch, bearing: v.bearing,
    maxBounds: v.maxBounds, maxPitch: 80, hash: false, attributionControl: false,
    fadeDuration: reduce ? 0 : 200,
  });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), opts.navPosition || 'top-right');
  map.addControl(new maplibregl.ScaleControl({ maxWidth: 120, unit: 'metric' }), 'bottom-left');
  map.addControl(new maplibregl.AttributionControl({ compact: true,
    customAttribution: '標高: <a href="https://maps.gsi.go.jp/development/demtile.html" target="_blank" rel="noopener">国土地理院</a>' }), 'bottom-right');

  // 小さい画面では出典表示を折りたたんだ状態で始める（ⓘで展開）
  map.once('load', () => { if (innerWidth < 900) container_attrib(map); });
  let tileErrors = 0;
  map.on('error', (e) => {
    const src = e.sourceId || e.source?.id;
    if (src === 'pale' || src === 'photo') { if (++tileErrors === 3) notify('背景地図（地理院タイル）の一部を取得できませんでした。地形と主題データは表示できます。'); return; }
    console.error(e.error || e);
  });
  let t = false;
  const terr = () => { if (!t && (opts.pitch ?? v.pitch) > 0) { t = true; setTerrain(map, true); } };
  map.once('style.load', terr); map.once('load', terr);
  return map;
}

function container_attrib(map) {
  const el = map.getContainer().querySelector('.maplibregl-ctrl-attrib');
  el?.classList.remove('maplibregl-compact-show');
  el?.removeAttribute('open');
}

export function setTerrain(map, on) {
  map.setTerrain(on ? { source: 'dem', exaggeration: 1.3 } : null);
}

export function setBase(map, which) {
  map.setLayoutProperty('pale', 'visibility', which === 'pale' ? 'visible' : 'none');
  map.setLayoutProperty('photo', 'visibility', which === 'photo' ? 'visible' : 'none');
  map.setPaintProperty('hillshade', 'hillshade-exaggeration', which === 'photo' ? 0.15 : 0.55);
}

export function setClimate(map, D, key) {
  const vis = key ? 'visible' : 'none';
  map.setLayoutProperty('climate', 'visibility', vis);
  map.setLayoutProperty('climate-line', 'visibility', vis);
  if (!key || !D.legend) return;
  const classes = D.legend.legends[key];
  const prop = key.startsWith('prec') ? 'p' + key.slice(-2) : 't' + key.slice(-2);
  const expr = ['match', ['get', prop]];
  classes.forEach((c, i) => expr.push(i, classColor(key, c)));
  expr.push('rgba(0,0,0,0)');
  map.setPaintProperty('climate', 'fill-color', expr);
}

export function setOpacity(map, layer, v) {
  if (layer === 'climate') map.setPaintProperty('climate', 'fill-opacity', v);
}

export function setVisible(map, ids, on) {
  for (const id of [].concat(ids)) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
}

export function highlightRoute(map, which) {
  setVisible(map, ['route', 'route-casing'], !!which);
  if (!which) return;
  const f = which === 'all' ? ['has', 'name'] : ['==', ['get', 'name'], which];
  map.setFilter('route', f);
  map.setFilter('route-casing', f);
}

/** 世界から横瀬町を除いた面（町の外側をわずかに淡くする） */
function outsideMask(admin) {
  const f = admin?.features?.find((x) => x.properties.focus);
  if (!f) return empty;
  const holes = f.geometry.type === 'Polygon' ? [f.geometry.coordinates[0]] : f.geometry.coordinates.map((p) => p[0]);
  return { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[100, 20], [180, 20], [180, 50], [100, 50], [100, 20]], ...holes] } };
}

/** 地名（HTMLマーカー: 外部グリフサーバに依存しない） */
export function addPlaces(map, places, onClick) {
  const markers = [];
  const kinds = { mountain: '山', station: '駅', river: '川', municipality: '市町村', lake: '湖沼', valley: '沢' };
  for (const f of places?.features || []) {
    const k = f.properties.kind;
    if (k === 'valley') continue;
    const el = document.createElement('button');
    el.type = 'button';
    el.className = `place place-${k}`;
    el.textContent = f.properties.name;
    el.setAttribute('aria-label', `${f.properties.name}（${kinds[k] || ''}）`);
    el.addEventListener('click', (e) => { e.stopPropagation(); onClick?.(f); });
    const m = new maplibregl.Marker({ element: el, anchor: k === 'mountain' ? 'bottom' : 'center' }).setLngLat(f.geometry.coordinates).addTo(map);
    markers.push({ m, f, el });
  }
  const update = () => {
    const z = map.getZoom();
    for (const { f, el } of markers) {
      const k = f.properties.kind;
      const min = k === 'municipality' ? 9.5 : k === 'mountain' ? 10.8 : k === 'station' ? 12.4 : 12.2;
      el.hidden = z < min || (k === 'municipality' && z > 13.5);
    }
  };
  map.on('zoomend', update); update();
  return markers;
}

export function findPlace(D, name) {
  return D.places?.features?.find((f) => f.properties.name === name);
}
