/* global maplibregl, pmtiles */
// 地形タイル用のプロトコル "yterrain://"。
// terrain.pmtiles は広域(z6–11)と横瀬周辺(z12–13)で収録ズームが異なる。
// 収録外のタイルを要求されたら、親タイルの該当部分を最近傍で拡大して返す
// (Terrarium 形式は RGB に値を分けて持つため、補間すると値が壊れる)。
// 親もなければ標高0の平らなタイルを返し、地図の読み込みが止まらないようにする。

let archive = null;
const cache = new Map();

async function pngFromCanvas(canvas) {
  const blob = canvas.convertToBlob ? await canvas.convertToBlob({ type: 'image/png' })
    : await new Promise((r) => canvas.toBlob(r, 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}

function makeCanvas(n) {
  return typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(n, n) : Object.assign(document.createElement('canvas'), { width: n, height: n });
}

let flat = null;
async function flatTile() {
  if (flat) return flat;
  const c = makeCanvas(256); const g = c.getContext('2d');
  g.fillStyle = 'rgb(128,0,0)'; // terrarium: (128*256 + 0 + 0/256) - 32768 = 0 m
  g.fillRect(0, 0, 256, 256);
  flat = await pngFromCanvas(c);
  return flat;
}

async function getTile(z, x, y) {
  const key = `${z}/${x}/${y}`;
  if (cache.has(key)) return cache.get(key);
  const p = (async () => {
    const r = await archive.getZxy(z, x, y);
    if (r?.data) return new Uint8Array(r.data);
    const h = await archive.getHeader();
    // 親タイルを探す
    for (let pz = Math.min(z - 1, h.maxZoom); pz >= h.minZoom; pz--) {
      const d = z - pz, px = x >> d, py = y >> d;
      const pr = await archive.getZxy(pz, px, py);
      if (!pr?.data) continue;
      const img = await createImageBitmap(new Blob([pr.data], { type: 'image/png' }));
      const n = 256 >> d; const sx = (x - (px << d)) * n, sy = (y - (py << d)) * n;
      const c = makeCanvas(256); const g = c.getContext('2d');
      g.imageSmoothingEnabled = false;
      g.drawImage(img, sx, sy, Math.max(1, n), Math.max(1, n), 0, 0, 256, 256);
      return pngFromCanvas(c);
    }
    return flatTile();
  })();
  cache.set(key, p);
  if (cache.size > 400) cache.delete(cache.keys().next().value);
  return p;
}

export function registerTerrainProtocol(fileUrl) {
  archive = new pmtiles.PMTiles(fileUrl);
  maplibregl.addProtocol('yterrain', async (params) => {
    const m = /yterrain:\/\/(\d+)\/(\d+)\/(\d+)/.exec(params.url);
    if (!m) throw new Error('bad terrain url ' + params.url);
    const data = await getTile(+m[1], +m[2], +m[3]);
    return { data };
  });
  return archive;
}
