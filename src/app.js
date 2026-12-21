/* global maplibregl */
import { loadAll, notify, meshIndex, classColor, fmtRange, scaleFor, MONTHS } from './data.js';
import { createMap, setTerrain, setBase, setClimate, setOpacity, setVisible, highlightRoute, addPlaces, findPlace, INK } from './map.js';
import { FlowModel } from './flow.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const state = {
  mode: 'explore',
  element: 'prec', month: 13, opacity: 0.72,
  layers: { catchment: false, route: true, admin: true, rivers: true },
  base: 'none', terrain: true,
  inspectAt: null, dropAnim: null, rings: [], dropFeatures: [],
};

let D, map, flow, cellIndex = new Map();

export async function start() {
  document.body.classList.add('loading');
  D = await loadAll();
  for (const f of D.climate?.features || []) cellIndex.set(f.properties.mesh, f.properties);
  if (D.flowMeta && D.flowdir) flow = new FlowModel(D.flowMeta, D.flowdir, D.elev, D.route);
  const variant = document.body.dataset.variant;
  map = createMap('map', D, { pitch: variant === 'a' ? 45 : 58, navPosition: variant === 'b' ? 'top-right' : 'top-right' });
  window.__yokoze = { map, state, D }; // テスト・デバッグ用
  let inited = false;
  const init = () => {
    if (inited) return; inited = true;
    document.body.classList.remove('loading');
    window.__yokoze.styleAt = Math.round(performance.now());
    map.once('idle', () => { window.__yokoze.idleAt = Math.round(performance.now()); });
    addPlaces(map, D.places, (f) => inspect(f.geometry.coordinates, f.properties.name));
    bindExplore();
    bindModes();
    applyExplore();
    renderSources();
    map.on('click', (e) => {
      if (state.mode === 'journey') return;
      inspect([e.lngLat.lng, e.lngLat.lat]);
    });
    const m = new URLSearchParams(location.search).get('mode');
    const def = document.body.dataset.defaultMode || 'explore';
    setMode(['explore', 'journey', 'quiz'].includes(m) ? m : def);
    document.body.classList.add('ready');
    window.__yokoze.readyAt = Math.round(performance.now());
  };
  map.once('style.load', init);
  map.once('load', init);
  if (map.style?._loaded) init();
}

// ------------------------------------------------------------------ modes
function bindModes() {
  for (const b of $$('[data-mode-btn]')) b.addEventListener('click', () => setMode(b.dataset.modeBtn));
  $('#about-btn')?.addEventListener('click', () => $('#about').showModal());
  $('#about-close')?.addEventListener('click', () => $('#about').close());
  $('#panel-toggle')?.addEventListener('click', () => document.body.classList.toggle('panel-collapsed'));
}

function setMode(mode) {
  state.mode = mode;
  document.body.dataset.mode = mode;
  for (const b of $$('[data-mode-btn]')) b.setAttribute('aria-current', b.dataset.modeBtn === mode ? 'page' : 'false');
  for (const s of $$('[data-mode]')) s.hidden = s.dataset.mode !== mode;
  clearRings();
  stopDrop();
  if (mode === 'explore') applyExplore();
  if (mode === 'journey') Journey.enter();
  if (mode === 'quiz') Quiz.enter();
}

// ------------------------------------------------------------------ explore
function bindExplore() {
  for (const r of $$('input[name=element]')) r.addEventListener('change', () => { state.element = r.value; applyExplore(); });
  const month = $('#month');
  month?.addEventListener('input', () => { state.month = +month.value; applyExplore(); });
  $('#opacity')?.addEventListener('input', (e) => { state.opacity = +e.target.value; setOpacity(map, 'climate', state.opacity); });
  for (const k of Object.keys(state.layers)) {
    const el = $(`#lyr-${k}`);
    if (el) { el.checked = state.layers[k]; el.addEventListener('change', () => { state.layers[k] = el.checked; applyExplore(); }); }
  }
  $('#base')?.addEventListener('change', (e) => { state.base = e.target.value; setBase(map, state.base); });
  $('#terrain')?.addEventListener('click', () => {
    state.terrain = !state.terrain;
    setTerrain(map, state.terrain);
    map.easeTo({ pitch: state.terrain ? 55 : 0, duration: reduceMotion ? 0 : 700 });
    $('#terrain').setAttribute('aria-pressed', String(state.terrain));
    $('#terrain').textContent = state.terrain ? '3D 表示中' : '2D 表示中';
  });
  $('#drop-here')?.addEventListener('click', () => state.inspectAt && dropAt(state.inspectAt));
}

function climateKey() {
  if (state.element === 'none') return null;
  return `${state.element}_${String(state.month).padStart(2, '0')}`;
}

function applyExplore() {
  if (!map || !document.body.classList.contains('ready') && !map.getLayer('climate')) return;
  const key = climateKey();
  setClimate(map, D, key);
  setOpacity(map, 'climate', state.opacity);
  setVisible(map, ['catchment', 'catchment-line'], state.layers.catchment);
  highlightRoute(map, state.layers.route ? 'all' : null);
  setVisible(map, ['admin-line', 'admin-focus'], state.layers.admin);
  setVisible(map, ['rivers', 'water-area'], state.layers.rivers);
  const ml = $('#month-label'); if (ml) ml.textContent = MONTHS[state.month - 1];
  $('#month')?.setAttribute('aria-valuetext', MONTHS[state.month - 1]);
  for (const t of $$('.month-ticks span')) t.classList.toggle('on', +t.dataset.m === state.month);
  renderLegend(key);
  if (state.inspectAt) renderInspect(state.inspectAt);
}

function renderLegend(key) {
  const el = $('#legend');
  if (!el) return;
  if (!key || !D.legend) { el.innerHTML = '<p class="legend-empty">気候レイヤーは非表示です</p>'; return; }
  const s = scaleFor(key);
  const classes = D.legend.legends[key];
  // この範囲に現れる階級だけを示す（全月・全メッシュで確認）
  const prop = (key.startsWith('prec') ? 'p' : 't') + key.slice(-2);
  const present = new Set(D.climate.features.map((f) => f.properties[prop]));
  const rows = classes.map((c, i) => ({ c, i })).filter(({ i }) => present.has(i)).reverse();
  const what = key.startsWith('prec') ? (key.endsWith('_13') ? '年降水量' : '月降水量') : (key.endsWith('_13') ? '年平均気温' : '月平均気温');
  el.innerHTML = `<h3 class="legend-title">${what}<span>${MONTHS[+key.slice(-2) - 1]}・平年値の階級</span></h3>
    <ol class="legend-list">${rows.map(({ c }) => `<li><i style="background:${classColor(key, c)}"></i>${fmtRange(c, s.unit)}</li>`).join('')}</ol>
    <p class="legend-note">気象庁メッシュ平年値図の色区分を約1 kmメッシュごとに読み取った<em>範囲</em>です。正確な値ではありません。</p>`;
}

// ------------------------------------------------------------------ inspect
function inspect(lngLat, name) {
  state.inspectAt = lngLat;
  renderInspect(lngLat, name);
  document.body.classList.add('has-inspect');
}

function renderInspect(lngLat, name) {
  const el = $('#inspect-body');
  if (!el) return;
  const props = cellIndex.get(meshIndex(...lngLat));
  const elev = flow?.elevation(lngLat);
  const m2 = String(state.month).padStart(2, '0');
  const line = (k, label, unit) => {
    if (!props) return '';
    const c = D.legend.legends[`${k}_${m2}`][props[(k === 'prec' ? 'p' : 't') + m2]];
    return `<div><dt>${label}（${MONTHS[state.month - 1]}）</dt><dd>${fmtRange(c, unit)}</dd></div>`;
  };
  el.innerHTML = `
    <p class="inspect-place">${name ? esc(name) : '選んだ地点'}<span>${lngLat[1].toFixed(4)}°N ${lngLat[0].toFixed(4)}°E</span></p>
    <dl class="facts">
      <div><dt>標高</dt><dd>${elev != null ? `約 ${Math.round(elev).toLocaleString()} m` : '範囲外'}</dd></div>
      ${line('prec', '降水量', 'mm')}${line('tmean', '平均気温', '℃')}
      ${props ? `<div><dt>3次メッシュ</dt><dd class="mono">${props.mesh}</dd></div>` : '<div><dt>気候</dt><dd>メッシュデータの範囲外</dd></div>'}
    </dl>
    ${props ? monthlyChart(props) : ''}`;
  $('#drop-here').disabled = !flow?.inside(lngLat);
  // 地図上の選択地点
  placeRing(lngLat, 'ring-inspect', true);
}

function monthlyChart(props) {
  const W = 300, padL = 30, rowH = 62, gap = 10, H = rowH * 2 + gap + 14;
  const iw = W - padL - 6, bw = iw / 12;
  const part = (k, lo, hi, color, label, unit, top) => {
    const y0 = top + 13, h = rowH - 13;
    const sy = (v) => y0 + h - ((Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * h;
    let s = `<text x="0" y="${top + 9}" class="ax lbl">${label}</text>`;
    s += `<line x1="${padL}" x2="${W - 6}" y1="${y0 + h}" y2="${y0 + h}" stroke="#cbc3b1"/>`;
    s += `<text x="${padL - 4}" y="${y0 + 8}" class="ax" text-anchor="end">${hi}</text><text x="${padL - 4}" y="${y0 + h}" class="ax" text-anchor="end">${lo}</text>`;
    for (let m = 1; m <= 12; m++) {
      const mm = String(m).padStart(2, '0');
      const c = D.legend.legends[`${k}_${mm}`][props[(k === 'prec' ? 'p' : 't') + mm]];
      const a = c.min ?? lo, b = c.max ?? hi;
      const x = padL + (m - 1) * bw + 2;
      const on = m === state.month;
      s += `<rect x="${x.toFixed(1)}" y="${sy(b).toFixed(1)}" width="${(bw - 4).toFixed(1)}" height="${Math.max(2, sy(a) - sy(b)).toFixed(1)}" fill="${color}" opacity="${on ? 1 : 0.5}"><title>${m}月: ${fmtRange(c, unit)}</title></rect>`;
    }
    return s;
  };
  let svg = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="この地点の12か月の降水量と平均気温の階級（範囲）">`;
  svg += part('prec', 0, 300, '#22648a', '月降水量（mm）', 'mm', 0);
  svg += part('tmean', -8, 28, '#a24f22', '月平均気温（℃）', '℃', rowH + gap);
  for (let m = 1; m <= 12; m++) svg += `<text x="${(padL + (m - 0.5) * bw).toFixed(1)}" y="${H - 1}" class="ax" text-anchor="middle">${m}</text>`;
  svg += '</svg>';
  return `<figure class="chart-wrap">${svg}<figcaption>棒の上端と下端が、その月の階級の範囲。濃い棒が選択中の月。</figcaption></figure>`;
}

// ------------------------------------------------------------------ rings (地点の強調)
function placeRing(lngLat, cls, replace) {
  if (replace) { state.rings.filter((r) => r.cls === cls).forEach((r) => r.m.remove()); state.rings = state.rings.filter((r) => r.cls !== cls); }
  const el = document.createElement('div');
  el.className = `ring ${cls}`;
  const m = new maplibregl.Marker({ element: el }).setLngLat(lngLat).addTo(map);
  state.rings.push({ m, cls });
}
function clearRings() { state.rings.forEach((r) => r.m.remove()); state.rings = []; }

// ------------------------------------------------------------------ raindrop
function stopDrop() {
  if (state.dropAnim) cancelAnimationFrame(state.dropAnim);
  state.dropAnim = null;
}

function dropAt(lngLat, { fit = true, keep = false } = {}) {
  if (!flow) return null;
  const t = flow.trace(lngLat);
  if (!t) { notify('この地点は流下計算の範囲外です。'); return null; }
  stopDrop();
  const slope = t.slope.map((p) => [p[0], p[1]]);
  const all = slope.concat(t.river.slice(1));
  const src = map.getSource('drops');
  const prev = keep ? state.dropFeatures : [];
  if (fit && !keep) {
    const b = slope.reduce((bb, p) => bb.extend(p), new maplibregl.LngLatBounds(slope[0], slope[0]));
    map.fitBounds(b, { padding: fitPadding(), maxZoom: 14.2, duration: reduceMotion ? 0 : 1200 });
  }
  const finish = () => {
    state.dropFeatures = [...prev, { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: all.length > 1 ? all : [all[0], all[0]] } }];
    src.setData({ type: 'FeatureCollection', features: state.dropFeatures });
    map.getSource('dropHead').setData({ type: 'Feature', geometry: { type: 'Point', coordinates: slope[slope.length - 1] } });
  };
  if (reduceMotion) finish();
  else {
    // 説明用アニメーション: 斜面部分を約2.5秒で描く（実際の流速ではない）
    const dur = 2500, t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / dur);
      const n = Math.max(2, Math.ceil(slope.length * k));
      const part = slope.slice(0, n);
      src.setData({ type: 'FeatureCollection', features: [...prev, { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: part } }] });
      map.getSource('dropHead').setData({ type: 'Feature', geometry: { type: 'Point', coordinates: part[part.length - 1] } });
      if (k < 1) state.dropAnim = requestAnimationFrame(step); else finish();
    };
    state.dropAnim = requestAnimationFrame(step);
  }
  renderDropSummary(t);
  return t;
}

function fitPadding() {
  const v = document.body.dataset.variant;
  const mobile = innerWidth < 760;
  if (mobile) return { top: 60, bottom: innerHeight * 0.45, left: 30, right: 30 };
  return v === 'a' ? { top: 60, bottom: 60, left: 60, right: 60 } : { top: 80, bottom: 80, left: 440, right: 80 };
}

function renderDropSummary(t) {
  const el = $('#drop-summary');
  if (!el) return;
  const s = t.slope;
  const drop = s[0][2] - s[s.length - 1][2];
  let txt;
  if (t.exit) txt = `地表を約${t.slopeKm.toFixed(1)} km 下ったところで、この地図の計算範囲の外へ出ます。横瀬川・荒川の経路線には合流しませんでした。`;
  else {
    const via = t.names.join(' → ');
    txt = `斜面を約${t.slopeKm.toFixed(1)} km 下って<b>${esc(t.joinName)}</b>へ。そこから ${esc(via)} を約${Math.round(t.riverKm)} km 流れて東京湾へ（計 約${Math.round(t.totalKm)} km）。`;
  }
  el.innerHTML = `<p>${txt}</p><p class="small">標高差 約${Math.round(drop)} m（${Math.round(s[0][2])} m → ${Math.round(s[s.length - 1][2])} m）</p>${profile(s)}
    <p class="caveat">地表の最も急な下り方向をたどる推定（D8法・約30 m格子）。地下への浸透、用水路、ダムは考慮していません。動きは説明用で、流速を表しません。</p>`;
  el.hidden = false;
  const svg = $('svg.profile', el);
  svg?.addEventListener('pointermove', (e) => {
    const r = svg.getBoundingClientRect();
    const km = ((e.clientX - r.left) / r.width) * s[s.length - 1][3];
    const p = s.reduce((a, b) => (Math.abs(b[3] - km) < Math.abs(a[3] - km) ? b : a));
    map.getSource('profileCursor').setData({ type: 'Feature', geometry: { type: 'Point', coordinates: [p[0], p[1]] } });
  });
  svg?.addEventListener('pointerleave', () => map.getSource('profileCursor').setData({ type: 'FeatureCollection', features: [] }));
}

function profile(s) {
  const W = 300, H = 96, pl = 34, pb = 16, pt = 6;
  const maxKm = Math.max(0.05, s[s.length - 1][3]);
  const es = s.map((p) => p[2]);
  const lo = Math.floor(Math.min(...es) / 50) * 50, hi = Math.ceil(Math.max(...es) / 50) * 50 || lo + 50;
  const x = (km) => pl + (km / maxKm) * (W - pl - 6);
  const y = (e) => pt + (1 - (e - lo) / (hi - lo || 1)) * (H - pt - pb);
  const d = s.map((p, i) => `${i ? 'L' : 'M'}${x(p[3]).toFixed(1)},${y(p[2]).toFixed(1)}`).join('');
  return `<figure class="chart-wrap"><svg class="profile" viewBox="0 0 ${W} ${H}" role="img" aria-label="雨粒の経路の標高断面図">
    <path d="${d}L${x(maxKm)},${H - pb}L${pl},${H - pb}Z" fill="#d9e4e4"/><path d="${d}" fill="none" stroke="${INK}" stroke-width="1.5"/>
    <text x="${pl - 4}" y="${pt + 8}" class="ax" text-anchor="end">${hi}</text><text x="${pl - 4}" y="${H - pb}" class="ax" text-anchor="end">${lo}</text>
    <text x="${pl}" y="${H - 2}" class="ax">0</text><text x="${W - 6}" y="${H - 2}" class="ax" text-anchor="end">${maxKm.toFixed(1)} km</text>
    </svg><figcaption>標高断面（m）— 線の上でポインタを動かすと地図上に位置を表示</figcaption></figure>`;
}

function clearDrops() {
  stopDrop();
  state.dropFeatures = [];
  map.getSource('drops').setData({ type: 'FeatureCollection', features: [] });
  map.getSource('dropHead').setData({ type: 'FeatureCollection', features: [] });
  const s = $('#drop-summary'); if (s) s.hidden = true;
}

// ------------------------------------------------------------------ camera
function fly(cam) {
  if (!cam) return;
  const mobile = innerWidth < 760;
  const c = { ...cam, zoom: cam.zoom - (mobile ? 0.6 : 0) };
  if (reduceMotion) map.jumpTo(c); else map.flyTo({ ...c, duration: 2200, essential: true, padding: flyPadding() });
}
function flyPadding() {
  const v = document.body.dataset.variant;
  if (innerWidth < 760) return { top: 0, bottom: innerHeight * 0.35, left: 0, right: 0 };
  return v === 'a' ? { top: 0, bottom: 0, left: 0, right: 0 } : { top: 0, bottom: 0, left: 380, right: 0 };
}

function fitRoute(cam) {
  const b = new maplibregl.LngLatBounds();
  D.route.features.forEach((f) => f.geometry.coordinates.forEach((p) => b.extend(p)));
  const pad = innerWidth < 760 ? { top: 70, bottom: innerHeight * 0.5, left: 20, right: 20 } : { ...fitPadding(), top: 90 };
  map.fitBounds(b, { padding: pad, pitch: cam?.pitch ?? 30, bearing: cam?.bearing ?? 0, duration: reduceMotion ? 0 : 2200 });
}

function applyScene(L = {}) {
  setClimate(map, D, L.climate ?? null);
  setOpacity(map, 'climate', 0.72);
  setVisible(map, ['catchment', 'catchment-line'], !!L.catchment);
  highlightRoute(map, L.route ?? null);
  setVisible(map, ['admin-line', 'admin-focus'], L.admin ?? true);
  setVisible(map, ['rivers', 'water-area'], true);
  if (!state.terrain) { state.terrain = true; setTerrain(map, true); }
  const lg = $('#legend'); if (lg) renderLegend(L.climate ?? null);
}

// ------------------------------------------------------------------ journey
const Journey = {
  i: 0,
  enter() {
    const J = D.journey; const root = $('#journey');
    if (!J || !root) return;
    $('#journey-disclaimer').textContent = J.disclaimer;
    const steps = $('#journey-steps');
    steps.innerHTML = J.chapters.map((c, i) => `<li><button type="button" data-step="${i}" aria-label="${i + 1}. ${esc(c.title)}">${String(i + 1).padStart(2, '0')}</button></li>`).join('');
    $$('button', steps).forEach((b) => b.addEventListener('click', () => this.go(+b.dataset.step)));
    $('#journey-prev').onclick = () => this.go(this.i - 1);
    $('#journey-next').onclick = () => this.go(this.i + 1);
    this.go(this.i);
  },
  go(i) {
    const J = D.journey; if (!J) return;
    this.i = Math.max(0, Math.min(J.chapters.length - 1, i));
    const c = J.chapters[this.i];
    $('#journey-kicker').textContent = c.kicker;
    $('#journey-title').textContent = c.title;
    $('#journey-body').textContent = c.body;
    $('#journey-sources').innerHTML = sourceLinks(c.sources);
    $('#journey-prev').disabled = this.i === 0;
    $('#journey-next').textContent = this.i === J.chapters.length - 1 ? '最初から' : '次へ';
    if (this.i === J.chapters.length - 1) $('#journey-next').onclick = () => this.go(0); else $('#journey-next').onclick = () => this.go(this.i + 1);
    $$('#journey-steps button').forEach((b, k) => b.setAttribute('aria-current', k === this.i ? 'step' : 'false'));
    clearRings(); clearDrops();
    applyScene(c.layers);
    if (c.fit === 'route' && D.route) fitRoute(c.camera); else fly(c.camera);
    if (c.focus) placeRing(c.focus, 'ring-focus');
    if (c.drop) setTimeout(() => state.mode === 'journey' && this.i === J.chapters.indexOf(c) && dropAt(c.drop, { fit: false }), reduceMotion ? 0 : 1800);
    $('#journey-text')?.focus({ preventScroll: true });
  },
};

// ------------------------------------------------------------------ quiz
const Quiz = {
  i: 0, score: 0, answered: [],
  enter() { this.render(); },
  render() {
    const Q = D.quiz?.questions; const root = $('#quiz');
    if (!Q || !root) return;
    clearRings(); clearDrops();
    if (this.i >= Q.length) return this.result();
    const q = Q[this.i];
    const s = q.setup || {};
    applyScene({ climate: s.climate, catchment: s.catchment, route: s.route ?? null, admin: s.admin ?? true });
    fly(s.camera);
    (s.markers || []).forEach((n) => { const f = findPlace(D, n); if (f) placeRing(f.geometry.coordinates, 'ring-quiz'); });
    if (s.inspect) inspect(s.inspect);
    if (s.climate) { state.element = s.climate.split('_')[0]; state.month = +s.climate.slice(-2); syncControls(); }
    root.innerHTML = `
      <p class="quiz-count">問 ${this.i + 1} / ${Q.length}<span>正解 ${this.score}</span></p>
      <h2 class="quiz-prompt" tabindex="-1">${esc(q.prompt)}</h2>
      <p class="quiz-task">${esc(q.task)}</p>
      <ol class="quiz-choices">${q.choices.map((c, k) => `<li><button type="button" data-k="${k}">${esc(c)}</button></li>`).join('')}</ol>
      <div class="quiz-feedback" aria-live="polite"></div>`;
    $$('.quiz-choices button', root).forEach((b) => b.addEventListener('click', () => this.answer(+b.dataset.k)));
    $('.quiz-prompt', root).focus({ preventScroll: true });
  },
  answer(k) {
    const q = D.quiz.questions[this.i]; const root = $('#quiz');
    const ok = k === q.answer;
    if (this.answered[this.i] === undefined) { this.answered[this.i] = ok; if (ok) this.score++; }
    $$('.quiz-choices button', root).forEach((b) => {
      b.disabled = true;
      const kk = +b.dataset.k;
      if (kk === q.answer) b.classList.add('correct');
      else if (kk === k) b.classList.add('wrong');
    });
    $('.quiz-feedback', root).innerHTML = `
      <p class="verdict ${ok ? 'ok' : 'ng'}">${ok ? '正解' : `不正解 — 正解は「${esc(q.choices[q.answer])}」`}</p>
      <p>${esc(q.explanation)}</p>
      <p class="src">${sourceLinks(q.sources)}</p>
      <button type="button" class="primary" id="quiz-next">${this.i + 1 < D.quiz.questions.length ? '次の問題' : '結果を見る'}</button>`;
    $('.quiz-count span', root).textContent = `正解 ${this.score}`;
    const r = q.reveal || {};
    if (r.camera) fly(r.camera);
    if (r.climate) { setClimate(map, D, r.climate); renderLegend(r.climate); }
    if (r.route) highlightRoute(map, r.route);
    if (r.drop) dropAt(r.drop);
    if (r.drops) { clearDrops(); r.drops.forEach((p, n) => dropAt(p, { fit: false, keep: n > 0 })); }
    $('#quiz-next').addEventListener('click', () => { this.i++; this.render(); });
    $('#quiz-next').focus({ preventScroll: true });
  },
  result() {
    const n = D.quiz.questions.length; const root = $('#quiz');
    root.innerHTML = `<p class="quiz-count">結果</p><h2 class="quiz-prompt" tabindex="-1">${n}問中 ${this.score}問 正解</h2>
      <p>地図で確かめた答えは、データの範囲と推定方法の前提つきの答えです。「探索」に戻って、ほかの地点や月でも確かめてみてください。</p>
      <button type="button" class="primary" id="quiz-retry">もう一度</button>`;
    $('#quiz-retry').addEventListener('click', () => { this.i = 0; this.score = 0; this.answered = []; this.render(); });
    $('.quiz-prompt', root).focus({ preventScroll: true });
  },
};

function syncControls() {
  const r = $(`input[name=element][value=${state.element}]`); if (r) r.checked = true;
  const m = $('#month'); if (m) m.value = state.month;
}

// ------------------------------------------------------------------ sources
function sourceLinks(keys = []) {
  return '出典: ' + keys.map((k) => D.sources?.[k]).filter(Boolean)
    .map((s) => `<a href="${s.url}" target="_blank" rel="noopener">${esc(s.label)}</a>`).join('、');
}

function renderSources() {
  const el = $('#about-sources');
  if (!el || !D.sources) return;
  el.innerHTML = Object.values(D.sources).map((s) => `<li><a href="${s.url}" target="_blank" rel="noopener">${esc(s.label)}</a><br><span>${esc(s.license)} — ${esc(s.use)}</span></li>`).join('');
}
