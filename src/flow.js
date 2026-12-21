// 雨粒の流下経路（D8法）。build_terrain.py が作った流向グリッドをたどり、
// 横瀬川・荒川の経路線（river_route.geojson）に達したら、その線に沿って河口まで続ける。
const D8 = [[-1, 0], [-1, 1], [0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1]];
const R_EARTH = 6371008.8;

export function haversine(a, b) {
  const toR = Math.PI / 180;
  const dLat = (b[1] - a[1]) * toR, dLon = (b[0] - a[0]) * toR;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * toR) * Math.cos(b[1] * toR) * Math.sin(dLon / 2) ** 2;
  return 2 * R_EARTH * Math.asin(Math.sqrt(s));
}

export class FlowModel {
  constructor(meta, flowdir, elev, route) {
    this.m = meta; this.fd = flowdir; this.elev = elev;
    this.N = meta.tile_size * 2 ** meta.zoom;
    [this.gx0, this.gy0] = meta.origin_global_px;
    this.W = meta.width; this.H = meta.height;
    // 経路線: 横瀬川 + 荒川 を1本に
    this.route = [];
    this.routeNames = [];
    for (const f of route?.features || []) {
      const c = f.geometry.coordinates;
      const start = this.route.length ? 1 : 0; // 接続点の重複を除く
      for (let i = start; i < c.length; i++) { this.route.push(c[i]); this.routeNames.push(f.properties.name); }
    }
    this.routeCum = [0];
    for (let i = 1; i < this.route.length; i++) this.routeCum.push(this.routeCum[i - 1] + haversine(this.route[i - 1], this.route[i]));
    // 経路線をグリッド上に描き、近傍(±1セル ≒ 30m)を経路インデックスで登録
    this.hash = new Map();
    for (let i = 0; i < this.route.length - 1; i++) {
      const a = this.route[i], b = this.route[i + 1];
      const steps = Math.max(1, Math.ceil(haversine(a, b) / 10));
      for (let s = 0; s <= steps; s++) {
        const p = [a[0] + (b[0] - a[0]) * s / steps, a[1] + (b[1] - a[1]) * s / steps];
        const cell = this.cell(p);
        if (!cell) continue;
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
          const k = (cell[0] + dr) * this.W + (cell[1] + dc);
          if (!this.hash.has(k)) this.hash.set(k, i + 1);
        }
      }
    }
  }
  cell([lon, lat]) {
    const gx = (lon + 180) / 360 * this.N;
    const gy = (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2 * this.N;
    const c = Math.floor(gx - this.gx0), r = Math.floor(gy - this.gy0);
    if (r < 0 || c < 0 || r >= this.H || c >= this.W) return null;
    return [r, c];
  }
  center(r, c) {
    const gx = this.gx0 + c + 0.5, gy = this.gy0 + r + 0.5;
    return [gx / this.N * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * gy / this.N))) * 180 / Math.PI];
  }
  elevation(lngLat) {
    const cell = this.cell(lngLat);
    if (!cell) return null;
    return this.elev[cell[0] * this.W + cell[1]] / 10;
  }
  inside(lngLat) { return !!this.cell(lngLat); }

  /** 雨粒の経路: {slope:[[lon,lat,elev,km]...], river:[[lon,lat]...], joinName, joinKm, exit} */
  trace(lngLat) {
    let cell = this.cell(lngLat);
    if (!cell) return null;
    let [r, c] = cell;
    const slope = [];
    let km = 0, prev = null, join = null;
    for (let guard = 0; guard < 20000; guard++) {
      const p = this.center(r, c);
      if (prev) km += haversine(prev, p) / 1000;
      slope.push([p[0], p[1], this.elev[r * this.W + c] / 10, km]);
      prev = p;
      const k = this.hash.get(r * this.W + c);
      if (k !== undefined && guard > 0) { join = k; break; }
      const d = this.fd[r * this.W + c];
      if (!d) break;
      r += D8[d - 1][0]; c += D8[d - 1][1];
      if (r < 0 || c < 0 || r >= this.H || c >= this.W) break;
    }
    if (join === null) {
      // 経路線に達しなかった: 調査範囲の外へ
      return { slope, river: [], joinName: null, slopeKm: km, totalKm: km, exit: true };
    }
    const river = [slope[slope.length - 1].slice(0, 2), ...this.route.slice(join)];
    const riverKm = (this.routeCum[this.routeCum.length - 1] - this.routeCum[join]) / 1000;
    // 合流後に通る川の名前（順番）
    const names = [];
    for (let i = join; i < this.routeNames.length; i++) if (names[names.length - 1] !== this.routeNames[i]) names.push(this.routeNames[i]);
    return { slope, river, joinName: this.routeNames[join], names, slopeKm: km, riverKm, totalKm: km + riverKm, exit: false };
  }

  /** 経路線上の位置(km) → 座標 */
  routeAt(km) {
    const m = km * 1000;
    let i = this.routeCum.findIndex((v) => v >= m);
    if (i <= 0) return this.route[Math.max(0, i)];
    const t = (m - this.routeCum[i - 1]) / (this.routeCum[i] - this.routeCum[i - 1]);
    const a = this.route[i - 1], b = this.route[i];
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }
}

/** 折れ線に沿った累積距離(km) */
export function cumulative(coords) {
  const out = [0];
  for (let i = 1; i < coords.length; i++) out.push(out[i - 1] + haversine(coords[i - 1], coords[i]) / 1000);
  return out;
}
