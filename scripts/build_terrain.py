"""
build_terrain.py — 国土地理院 標高タイル(dem_png) から
  1. 3D地形用 Terrarium エンコード PMTiles   data/processed/terrain/terrain.pmtiles
  2. 雨粒の流下計算用 D8 流向グリッド          data/processed/flow/flowdir.bin (+ flowdir.json)
  3. DEMから推定した横瀬川流域(合流点上流)     data/processed/flow/yokoze_catchment_dem.geojson
を作る。RAW タイルは data/raw/gsi/dem_png/{z}/{x}/{y}.png に保存(取得済みなら再利用)。

標高タイル: https://maps.gsi.go.jp/development/demtile.html
  x = R*2^16 + G*2^8 + B ; x < 2^23 -> h = 0.01x ; x > 2^23 -> h = 0.01(x-2^24) ; x = 2^23 -> 無効値
使い方: python scripts/build_terrain.py
"""
import heapq, io, json, math, os, urllib.error, urllib.request
import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
CFG = json.load(open(os.path.join(ROOT, 'config', 'region.json'), encoding='utf-8'))
RAW = os.path.join(ROOT, 'data', 'raw', 'gsi', 'dem_png')
OUT_T = os.path.join(ROOT, 'data', 'processed', 'terrain')
OUT_F = os.path.join(ROOT, 'data', 'processed', 'flow')
URL = 'https://cyberjapandata.gsi.go.jp/xyz/dem_png/{z}/{x}/{y}.png'


def lonlat2tile(lon, lat, z):
    n = 2 ** z
    x = (lon + 180) / 360 * n
    y = (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
    return x, y


def tile_range(bbox, z):
    w, s, e, n = bbox
    x0, y0 = lonlat2tile(w, n, z); x1, y1 = lonlat2tile(e, s, z)
    return range(int(x0), int(x1) + 1), range(int(y0), int(y1) + 1)


def fetch(z, x, y):
    p = os.path.join(RAW, str(z), str(x), f'{y}.png')
    if os.path.exists(p):
        return open(p, 'rb').read() or None
    os.makedirs(os.path.dirname(p), exist_ok=True)
    try:
        b = urllib.request.urlopen(URL.format(z=z, x=x, y=y), timeout=30).read()
    except urllib.error.HTTPError as e:
        if e.code == 404:  # 海域など: 空ファイルで記録
            open(p, 'wb').close(); return None
        raise
    open(p, 'wb').write(b)
    return b


def decode_gsi(b):
    if b is None:
        return np.zeros((256, 256), np.float32)
    a = np.asarray(Image.open(io.BytesIO(b)).convert('RGB')).astype(np.int64)
    x = a[..., 0] * 65536 + a[..., 1] * 256 + a[..., 2]
    h = np.where(x < 2 ** 23, x, x - 2 ** 24) * 0.01
    h[x == 2 ** 23] = np.nan
    return h.astype(np.float32)


def to_terrarium(h):
    h = np.nan_to_num(h, nan=0.0)
    v = h + 32768.0
    r = np.floor(v / 256); g = np.floor(v) % 256; b = np.floor((v - np.floor(v)) * 256)
    img = Image.fromarray(np.stack([r, g, b], -1).astype(np.uint8), 'RGB')
    buf = io.BytesIO(); img.save(buf, 'PNG', optimize=True)
    return buf.getvalue()


def build_pmtiles():
    from pmtiles.tile import zxy_to_tileid, TileType, Compression
    from pmtiles.writer import Writer
    d = CFG['dem']
    jobs = []
    for z in range(d['wide_zooms'][0], d['wide_zooms'][1] + 1):
        xs, ys = tile_range(d['wide_bbox'], z); jobs += [(z, x, y) for x in xs for y in ys]
    sb = CFG['study_bbox']
    for z in range(d['study_zooms'][0], d['study_zooms'][1] + 1):
        xs, ys = tile_range(sb, z); jobs += [(z, x, y) for x in xs for y in ys]
    jobs.sort(key=lambda t: zxy_to_tileid(*t))
    os.makedirs(OUT_T, exist_ok=True)
    out = os.path.join(OUT_T, 'terrain.pmtiles')
    with open(out, 'wb') as f:
        w = Writer(f)
        for z, x, y in jobs:
            w.write_tile(zxy_to_tileid(z, x, y), to_terrarium(decode_gsi(fetch(z, x, y))))
        W, S, E, N = d['wide_bbox']; c = CFG['view']['center']
        w.finalize({'tile_type': TileType.PNG, 'tile_compression': Compression.NONE,
                    'min_zoom': d['wide_zooms'][0], 'max_zoom': d['study_zooms'][1],
                    'min_lon_e7': int(W * 1e7), 'min_lat_e7': int(S * 1e7),
                    'max_lon_e7': int(E * 1e7), 'max_lat_e7': int(N * 1e7),
                    'center_zoom': 11, 'center_lon_e7': int(c[0] * 1e7), 'center_lat_e7': int(c[1] * 1e7)},
                   {'name': 'GSI DEM (terrarium re-encoded)', 'encoding': 'terrarium',
                    'attribution': '国土地理院 標高タイル(DEM10B等)を加工して作成'})
    print('terrain tiles', len(jobs), os.path.getsize(out) // 1024, 'KB')


# ------------------------------------------------------------------ flow
D8 = [(-1, 0), (-1, 1), (0, 1), (1, 1), (1, 0), (1, -1), (0, -1), (-1, -1)]  # (dy,dx) N,NE,E,SE,S,SW,W,NW -> codes 1..8


def mosaic(z, bbox):
    xs, ys = tile_range(bbox, z)
    H = np.zeros((len(ys) * 256, len(xs) * 256), np.float32)
    for j, y in enumerate(ys):
        for i, x in enumerate(xs):
            H[j * 256:(j + 1) * 256, i * 256:(i + 1) * 256] = decode_gsi(fetch(z, x, y))
    # crop to bbox
    w, s, e, n = bbox
    fx0, fy0 = lonlat2tile(w, n, z); fx1, fy1 = lonlat2tile(e, s, z)
    px0 = int((fx0 - xs[0]) * 256); py0 = int((fy0 - ys[0]) * 256)
    px1 = int((fx1 - xs[0]) * 256); py1 = int((fy1 - ys[0]) * 256)
    return H[py0:py1, px0:px1], xs[0] * 256 + px0, ys[0] * 256 + py0


def priority_flood_d8(H):
    """Barnes et al. (2014) priority-flood + epsilon, then steepest-descent D8."""
    h = np.nan_to_num(H.copy(), nan=0.0).astype(np.float64)
    R, C = h.shape
    done = np.zeros((R, C), bool)
    pq = []
    for r in range(R):
        for c in (0, C - 1):
            heapq.heappush(pq, (h[r, c], r, c)); done[r, c] = True
    for c in range(1, C - 1):
        for r in (0, R - 1):
            heapq.heappush(pq, (h[r, c], r, c)); done[r, c] = True
    while pq:
        e, r, c = heapq.heappop(pq)
        for dy, dx in D8:
            rr, cc = r + dy, c + dx
            if 0 <= rr < R and 0 <= cc < C and not done[rr, cc]:
                done[rr, cc] = True
                if h[rr, cc] <= e:
                    h[rr, cc] = e + 1e-4
                heapq.heappush(pq, (h[rr, cc], rr, cc))
    fd = np.zeros((R, C), np.uint8)  # 0 = flows off grid
    best = np.zeros((R, C))
    pad = np.pad(h, 1, constant_values=-1e9)
    for k, (dy, dx) in enumerate(D8):
        nb = pad[1 + dy:1 + dy + R, 1 + dx:1 + dx + C]
        dist = math.hypot(dy, dx)
        slope = (h - nb) / dist
        upd = slope > best
        best[upd] = slope[upd]; fd[upd] = k + 1
    # edge cells: flow off grid
    fd[0, :] = fd[-1, :] = 0; fd[:, 0] = fd[:, -1] = 0
    return fd, h


def accumulation(fd):
    R, C = fd.shape
    idx = np.arange(R * C).reshape(R, C)
    tgt = np.full(R * C, -1)
    for k, (dy, dx) in enumerate(D8):
        m = fd == k + 1
        r, c = np.nonzero(m)
        tgt[idx[r, c]] = idx[r + dy, c + dx]
    indeg = np.bincount(tgt[tgt >= 0], minlength=R * C)
    acc = np.ones(R * C)
    stack = list(np.nonzero(indeg == 0)[0])
    while stack:
        i = stack.pop()
        t = tgt[i]
        if t >= 0:
            acc[t] += acc[i]; indeg[t] -= 1
            if indeg[t] == 0: stack.append(t)
    return acc.reshape(R, C), tgt


def px2lonlat(gx, gy, z):
    n = 256 * 2 ** z
    lon = gx / n * 360 - 180
    lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * gy / n))))
    return lon, lat


def build_flow():
    z = CFG['dem']['flow_zoom']
    H, gx0, gy0 = mosaic(z, CFG['study_bbox'])
    # z13 -> 2x2 平均で約31m格子に (配信サイズ削減)
    R, C = (H.shape[0] // 2) * 2, (H.shape[1] // 2) * 2
    H = np.nanmean(H[:R, :C].reshape(R // 2, 2, C // 2, 2), axis=(1, 3))
    zz = z - 1
    gx0, gy0 = gx0 / 2, gy0 / 2
    fd, filled = priority_flood_d8(H)
    acc, tgt = accumulation(fd)
    os.makedirs(OUT_F, exist_ok=True)
    fd.tofile(os.path.join(OUT_F, 'flowdir.bin'))
    # 標高も配信 (地点情報・断面図用, 0.1m 単位 uint16)
    elev = np.clip(np.nan_to_num(H, nan=0) * 10, 0, 65535).astype('<u2')
    elev.tofile(os.path.join(OUT_F, 'elev_dm.bin'))
    # 横瀬川流域: 合流点近くの指定点から下流へ辿り、流量が急増する直前のセルを流域出口とする
    cfgc = CFG['flow']
    sx, sy = lonlat2tile(*cfgc['yokoze_river_probe'], zz)
    r, c = int(sy * 256 - gy0), int(sx * 256 - gx0)
    # 近傍で最大集水セルにスナップ
    win = acc[r - 5:r + 6, c - 5:c + 6]; dr, dc = np.unravel_index(np.argmax(win), win.shape)
    r, c = r - 5 + dr, c - 5 + dc
    i = r * acc.shape[1] + c
    path = [i]
    while True:
        t = tgt[path[-1]]
        if t < 0: break
        if acc.flat[t] > acc.flat[path[-1]] * 1.8 and acc.flat[t] - acc.flat[path[-1]] > 20000:
            break  # 本川(荒川)へ合流
        path.append(t)
    outlet = path[-1]
    # outlet 上流の全セル
    rev = {}
    src = np.nonzero(tgt >= 0)[0]
    order = np.argsort(tgt[src])
    up = np.zeros(acc.size, bool); up[outlet] = True
    # BFS upstream using inverse adjacency
    from collections import defaultdict
    inv = defaultdict(list)
    for a_, b_ in zip(src, tgt[src]): inv[b_].append(a_)
    q = [outlet]
    while q:
        k = q.pop()
        for u in inv.get(k, ()):
            if not up[u]: up[u] = True; q.append(u)
    mask = up.reshape(acc.shape)
    cell_area = None
    import shapely
    from shapely.geometry import box, mapping
    from shapely.ops import unary_union
    polys = []
    rr, cc = np.nonzero(mask)
    # 行ごとの連続区間で矩形を作り union (高速化)
    for row in np.unique(rr):
        cols = np.sort(cc[rr == row])
        start = prev = cols[0]
        for col in list(cols[1:]) + [None]:
            if col is not None and col == prev + 1:
                prev = col; continue
            w, n = px2lonlat(gx0 + start, gy0 + row, zz); e, s = px2lonlat(gx0 + prev + 1, gy0 + row + 1, zz)
            polys.append(box(w, s, e, n))
            if col is not None: start = prev = col
    catch = unary_union(polys).simplify(0.0002)
    from pyproj import Geod
    area_km2 = abs(Geod(ellps='GRS80').geometry_area_perimeter(catch)[0]) / 1e6
    olon, olat = px2lonlat(gx0 + outlet % acc.shape[1] + .5, gy0 + outlet // acc.shape[1] + .5, zz)
    fc = {'type': 'FeatureCollection', 'features': [
        {'type': 'Feature', 'properties': {'name': '横瀬川流域(DEMからの推定)', 'area_km2': round(area_km2, 1),
                                           'method': 'GSI DEM (z13→約31m) priority-flood + D8, 荒川合流直前のセルの上流域'},
         'geometry': mapping(catch)},
        {'type': 'Feature', 'properties': {'name': '推定流域出口(荒川合流点付近)'},
         'geometry': {'type': 'Point', 'coordinates': [round(olon, 6), round(olat, 6)]}}]}
    json.dump(fc, open(os.path.join(OUT_F, 'yokoze_catchment_dem.geojson'), 'w'), ensure_ascii=False)
    meta = {'zoom': zz, 'origin_global_px': [gx0, gy0], 'width': int(fd.shape[1]), 'height': int(fd.shape[0]),
            'tile_size': 256, 'codes': 'uint8 row-major; 0=off-grid,1..8 = N,NE,E,SE,S,SW,W,NW',
            'elev': 'elev_dm.bin uint16 little-endian, 0.1 m units',
            'catchment_area_km2': round(area_km2, 1), 'outlet': [olon, olat]}
    json.dump(meta, open(os.path.join(OUT_F, 'flowdir.json'), 'w'), indent=1)
    print('flow grid', fd.shape, 'catchment km2', round(area_km2, 1), 'outlet', olon, olat)


if __name__ == '__main__':
    build_pmtiles()
    build_flow()
