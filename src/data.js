// データ読み込み。失敗しても他の機能が動くよう、各データを個別に扱う。
const base = new URL('../', import.meta.url);
export const url = (p) => new URL(p, base).href;

const notices = new Set();
export function notify(msg) {
  if (notices.has(msg)) return;
  notices.add(msg);
  const el = document.getElementById('notice');
  if (!el) return console.warn(msg);
  const p = document.createElement('p');
  p.textContent = msg;
  el.append(p);
  el.hidden = false;
}

async function get(path, type = 'json') {
  const r = await fetch(url(path));
  if (!r.ok) throw new Error(`${path}: HTTP ${r.status}`);
  return type === 'json' ? r.json() : r.arrayBuffer();
}

export async function loadAll() {
  const want = {
    region: 'config/region.json',
    sources: 'content/sources.json',
    journey: 'content/journey.json',
    quiz: 'content/quiz.json',
    climate: 'data/processed/climate/jma_mesh2020_yokoze.geojson',
    legend: 'data/processed/climate/legend.json',
    admin: 'data/processed/vector/admin.geojson',
    rivers: 'data/processed/vector/rivers_local.geojson',
    route: 'data/processed/vector/river_route.geojson',
    places: 'data/processed/vector/places.geojson',
    catchment: 'data/processed/flow/yokoze_catchment_dem.geojson',
    flowMeta: 'data/processed/flow/flowdir.json',
  };
  const out = {};
  await Promise.all(Object.entries(want).map(async ([k, p]) => {
    try { out[k] = await get(p); } catch (e) { out[k] = null; notify(`データを読み込めませんでした: ${p}`); console.error(e); }
  }));
  if (out.flowMeta) {
    try {
      const [fd, el] = await Promise.all([get('data/processed/flow/flowdir.bin', 'bin'), get('data/processed/flow/elev_dm.bin', 'bin')]);
      out.flowdir = new Uint8Array(fd);
      out.elev = new Uint16Array(el);
    } catch (e) { notify('流下計算用のデータを読み込めませんでした。雨粒機能は使えません。'); console.error(e); }
  }
  return out;
}

// ---- 3次メッシュ
export function meshIndex(lon, lat) {
  const I = Math.floor((lon - 100) * 80), J = Math.floor(lat * 120);
  const p = Math.floor(J / 80), q = Math.floor((J % 80) / 10), r = J % 10;
  const u = Math.floor(I / 80), v = Math.floor((I % 80) / 10), w = I % 10;
  return `${String(p).padStart(2, '0')}${String(u).padStart(2, '0')}${q}${v}${r}${w}`;
}

// ---- 配色（色覚の多様性に配慮: 明度が単調に変化する系列）
function lerp(a, b, t) { return a + (b - a) * t; }
function hex2rgb(h) { return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); }
function rgb2hex(c) { return '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''); }
function ramp(stops, t) {
  t = Math.max(0, Math.min(1, t));
  const n = stops.length - 1, i = Math.min(n - 1, Math.floor(t * n)), f = t * n - i;
  const a = hex2rgb(stops[i]), b = hex2rgb(stops[i + 1]);
  return rgb2hex(a.map((v, k) => lerp(v, b[k], f)));
}
// 降水量: 紙色 → 深い水色（単色相・明度単調）
const PREC = ['#f1ede2', '#d3e3df', '#a5cbd0', '#6faabd', '#3f86a4', '#22648a', '#16456a', '#0f2c48'];
// 気温: 寒色 → 暖色（青–橙の発散系、赤緑を使わない）
const TEMP = ['#1f3d63', '#3f6c98', '#80a7c6', '#c9dbe3', '#f2ead6', '#eec58b', '#d98f4e', '#b45a2a', '#7c3416'];

export const SCALES = {
  prec: { min: 0, max: 300, stops: PREC, unit: 'mm', label: '月降水量' },
  precYear: { min: 1000, max: 2000, stops: PREC, unit: 'mm', label: '年降水量' },
  tmean: { min: -8, max: 28, stops: TEMP, unit: '℃', label: '平均気温' },
};

export function scaleFor(key) {
  if (key.startsWith('prec')) return key.endsWith('_13') ? SCALES.precYear : SCALES.prec;
  return SCALES.tmean;
}

export function classColor(key, cls) {
  const s = scaleFor(key);
  const lo = cls.min ?? cls.max - (s === SCALES.precYear ? 200 : s === SCALES.prec ? 50 : 2);
  const hi = cls.max ?? cls.min + (s === SCALES.precYear ? 200 : s === SCALES.prec ? 50 : 2);
  const mid = (lo + hi) / 2;
  return ramp(s.stops, (mid - s.min) / (s.max - s.min));
}

export function fmtRange(cls, unit) {
  const f = (v) => (v < 0 ? '−' + Math.abs(v) : String(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  if (cls.min == null) return `${f(cls.max)} ${unit}未満`;
  if (cls.max == null) return `${f(cls.min)} ${unit}以上`;
  return `${f(cls.min)}〜${f(cls.max)} ${unit}`;
}

export const MONTHS = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月', '年'];
