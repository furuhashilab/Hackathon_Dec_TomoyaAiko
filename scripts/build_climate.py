"""
build_climate.py — 気象庁「メッシュ平年値図」(メッシュ平年値2020) PNG を
3次メッシュ(約1km)単位の「階級」データに変換する。

手順
 1. 海岸線キャリブレーション: 国土数値情報 行政区域(N03, CC BY 4.0) の関東周辺都県から
    3次メッシュ中心の陸/海マスクを作り、PNG の陸/海マスクと照合して
    経緯度→画素 のアフィン変換を推定する (関東ローカル近似)。
 2. メッシュ位相補正: 横瀬周辺で色境界(階級境界)が 3次メッシュ境界に乗るよう
    サブピクセルの平行移動を全画像で同時推定する。
 3. 凡例抽出: 各 PNG のカラーバーから階級色を読み取り、全画像で一致を検証する。
 4. 各 3次メッシュの中心付近 3x3 画素の最頻色を凡例色と照合して階級を判定する。

出力 (data/processed/climate/)
  jma_mesh2020_yokoze.geojson  … 3次メッシュポリゴン + 月別/年の階級インデックス
  legend.json                  … 階級の範囲(下限・上限)と色
  georef.json                  … 変換パラメータと検証値

注意: 元画像は階級(色)でしか値を表していないため、出力も「階級(範囲)」であり、
      正確な平年値を復元したものではない。

使い方:  python scripts/build_climate.py [--refit]
"""
import argparse, glob, io, json, os, sys, urllib.request, zipfile
from collections import Counter
import numpy as np
from PIL import Image
Image.MAX_IMAGE_PIXELS = None

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
CFG = json.load(open(os.path.join(ROOT, 'config', 'region.json'), encoding='utf-8'))
RAW = os.path.join(ROOT, 'data', 'raw', 'jma_mesh_normals_2020')
OUT = os.path.join(ROOT, 'data', 'processed', 'climate')
CACHE = os.path.join(ROOT, '.cache')
JMA_BASE = 'https://www.data.jma.go.jp/stats/etrn/view/atlas/docs2020/png_large'
SEA = np.array([59, 69, 128])
COAST_SCORE = None

ELEMENTS = {
    # key: (subdir, filename prefix, legend lower bound, step, number of interior classes)
    'prec': ('prec', 'precipitation', None, None, None),
    'tmean': ('tmean', 'mean_temperature', -16, 2, 22),
}
PREC_MONTH = (0, 50, 12)     # 0..600 by 50
PREC_YEAR = (600, 200, 17)   # 600..4000 by 200
MONTHS = ['%02d' % m for m in range(1, 14)]  # 13 = 年


def png_path(el, m):
    sub, pre = ELEMENTS[el][:2]
    return os.path.join(RAW, sub, f'{pre}_{m}.png')


def download_raw():
    for el in ELEMENTS:
        for m in MONTHS:
            p = png_path(el, m)
            if not os.path.exists(p):
                os.makedirs(os.path.dirname(p), exist_ok=True)
                sub, pre = ELEMENTS[el][:2]
                url = f'{JMA_BASE}/{sub}/{pre}_{m}.png'
                print('download', url)
                urllib.request.urlretrieve(url, p)


# ---------------------------------------------------------------- 1. coastline fit
def coastline_fit(png):
    import shapely
    from shapely.geometry import shape
    from scipy import ndimage, optimize, signal
    prefs = CFG['climate']['calibration_prefectures']
    year = CFG['admin']['n03_version']
    polys = []
    L0, L1, B0, B1 = CFG['climate']['calibration_bbox']
    box = shapely.box(L0, B0, L1, B1)
    for p in prefs:
        z = os.path.join(CACHE, f'N03-{year}_{p}_GML.zip')
        if not os.path.exists(z):
            os.makedirs(CACHE, exist_ok=True)
            url = f'https://nlftp.mlit.go.jp/ksj/gml/data/N03/N03-{year[:4]}/N03-{year}_{p}_GML.zip'
            print('download', url)
            urllib.request.urlretrieve(url, z)
        with zipfile.ZipFile(z) as zf:
            name = [n for n in zf.namelist() if n.endswith('.geojson')][0]
            for ft in json.load(zf.open(name))['features']:
                g = shape(ft['geometry'])
                if g.intersects(box):
                    polys.append(g)
    land = shapely.union_all(polys); shapely.prepare(land)
    i0, i1 = int((L0 - 100) * 80), int((L1 - 100) * 80)
    j0, j1 = int(B0 * 120), int(B1 * 120)
    I, J = np.meshgrid(np.arange(i0, i1), np.arange(j0, j1))
    lon = 100 + (I + 0.5) / 80; lat = (J + 0.5) / 120
    ref = shapely.contains_xy(land, lon.ravel(), lat.ravel()).reshape(lon.shape).astype(float)

    X0, Y0, X1, Y1 = CFG['climate']['calibration_pixel_window']
    im = np.asarray(Image.open(png).convert('RGB').crop((X0, Y0, X1, Y1))).astype(int)
    mask = (np.abs(im - SEA).sum(2) > 30).astype(float)
    lc, pc = CFG['climate']['local_origin']
    kx, ky = 111.32 * np.cos(np.radians(pc)), 110.95
    xk, yk = (lon - lc) * kx, (lat - pc) * ky

    def sample(m, px, py, sig):
        b = ndimage.gaussian_filter(m, sig) if sig > 0 else m
        return ndimage.map_coordinates(b, [py - Y0, px - X0], order=1, cval=0)

    def proj(p):
        a, b, c, d, tx, ty = p
        return a * xk + b * yk + tx, c * xk + d * yk + ty

    # coarse: scale/rotation grid + FFT cross-correlation
    ds, best = 4, None
    ms = mask[::ds, ::ds] - 0.5
    s0 = CFG['climate']['initial_px_per_km']; th0 = CFG['climate']['initial_rotation_deg']
    # scale/rotation are seeded from config (measured once by inspection) and only
    # perturbed slightly; translation comes from FFT cross-correlation.
    for s in np.arange(s0 - 0.1, s0 + 0.101, 0.05):
        for th in np.radians(np.arange(th0 - 1, th0 + 1.01, 0.5)):
            a, b = s * np.cos(th), s * np.sin(th)
            px = (a * xk + b * yk); py = (b * xk - a * yk)
            ox, oy = px.min(), py.min()
            cx, cy = ((px - ox) / ds).astype(int), ((py - oy) / ds).astype(int)
            canvas = np.zeros((cy.max() + 2, cx.max() + 2))
            np.add.at(canvas, (cy.ravel(), cx.ravel()), ref.ravel())
            canvas = (canvas > 0) - 0.5
            cc = signal.fftconvolve(ms, canvas[::-1, ::-1], mode='full')
            k = np.unravel_index(np.argmax(cc), cc.shape)
            if best is None or cc[k] > best[0]:
                best = (cc[k], a, b, ox, oy, k, canvas.shape)
    _, a, b, ox, oy, k, cs = best
    tx = X0 + (k[1] - cs[1] + 1) * ds - ox
    ty = Y0 + (k[0] - cs[0] + 1) * ds - oy
    p = np.array([a, b, b, -a, tx, ty])
    for sig in [6, 3, 1.5, 0.7]:
        f = lambda q: np.mean((sample(mask, *proj(q), sig) - ref) ** 2)
        p = optimize.minimize(f, p, method='Nelder-Mead',
                              options={'maxiter': 6000, 'xatol': 1e-4, 'fatol': 1e-8}).x
    agree = float(np.mean((sample(mask, *proj(p), 0) > 0.5) == (ref > 0.5)))
    global COAST_SCORE
    def COAST_SCORE(dx, dy):
        px, py = proj(p)
        return float(np.mean((sample(mask, px + dx, py + dy, 0) > 0.5) == (ref > 0.5)))
    a, b, c, d, tx, ty = p
    M = [[a * kx, b * ky], [c * kx, d * ky]]
    T = [tx - a * kx * lc - b * ky * pc, ty - c * kx * lc - d * ky * pc]
    return {'M': M, 'T': T, 'coast_cells': int(ref.size), 'coast_agreement': agree,
            'm_per_px_x': 1000 / np.hypot(a, c), 'm_per_px_y': 1000 / np.hypot(b, d)}


# ---------------------------------------------------------------- helpers
def ll2px(g, lon, lat):
    M, T = np.array(g['M']), np.array(g['T'])
    return M[0, 0] * lon + M[0, 1] * lat + T[0], M[1, 0] * lon + M[1, 1] * lat + T[1]


def px2ll(g, px, py):
    M, T = np.array(g['M']), np.array(g['T'])
    Mi = np.linalg.inv(M)
    dx, dy = px - T[0], py - T[1]
    return Mi[0, 0] * dx + Mi[0, 1] * dy, Mi[1, 0] * dx + Mi[1, 1] * dy


def window(g, pad=8):
    L0, L1, B0, B1 = CFG['climate']['bbox']
    xs, ys = ll2px(g, np.array([L0, L1, L0, L1]), np.array([B0, B0, B1, B1]))
    return int(xs.min()) - pad, int(ys.min()) - pad, int(xs.max()) + pad, int(ys.max()) + pad


def load_window(png, win):
    im = np.asarray(Image.open(png).convert('RGB').crop(win)).astype(np.int64)
    return im[..., 0] * 65536 + im[..., 1] * 256 + im[..., 2]


# ---------------------------------------------------------------- 2. phase refinement
def edge_offsets(g, keys, win, dx, dy):
    ei_all, ej_all = [], []
    X0, Y0 = win[:2]
    for key in keys:
        hy, hx = np.nonzero(key[:, 1:] != key[:, :-1])
        vy, vx = np.nonzero(key[1:, :] != key[:-1, :])
        lon, _ = px2ll(g, X0 + hx + 1.0 - dx, Y0 + hy + 0.5 - dy)
        fi = ((lon - 100) * 80) % 1
        _, lat = px2ll(g, X0 + vx + 0.5 - dx, Y0 + vy + 1.0 - dy)
        fj = (lat * 120) % 1
        ei_all.append(np.minimum(fi, 1 - fi)); ej_all.append(np.minimum(fj, 1 - fj))
    return np.concatenate(ei_all), np.concatenate(ej_all)


def phase_refine(g, keys, win):
    # 1セル(経度45秒/緯度30秒)の画素数。位相は1セル周期で曖昧なので、
    # 探索は ±0.5セルに限定し、隣のセルにずらした候補と海岸線一致率で比較する。
    M = np.array(g['M'])
    cw, ch = abs(M[0, 0]) / 80, abs(M[1, 1]) / 120
    best = None
    for dx in np.arange(-cw / 2, cw / 2 + 1e-9, 0.25):
        for dy in np.arange(-ch / 2, ch / 2 + 1e-9, 0.25):
            ei, ej = edge_offsets(g, keys, win, dx, dy)
            c = ei.mean() + ej.mean()
            if best is None or c < best[0]:
                best = (c, dx, dy)
    _, dx, dy = best
    # 位相は1セル周期で曖昧。隣接セルへずらした9候補から、
    # 「年平均気温の階級」と「国土地理院DEMのメッシュ平均標高」の相関が最も強い候補を採用する
    # (メッシュ平年値は標高を説明変数とする重回帰で推定されているため、正しい位置で相関が最大になる)。
    cands = [(dx + i * cw, dy + j * ch) for i in (-1, 0, 1) for j in (-1, 0, 1)]
    T0 = list(g['T'])
    scored = []
    for a, b in cands:
        g['T'] = [T0[0] + a, T0[1] + b]
        r = elevation_corr(g)
        coast = COAST_SCORE(a, b) if COAST_SCORE else None
        scored.append((r, a, b, coast))
    g['T'] = T0
    g['alignment_candidates'] = [{'shift_px': [round(a, 2), round(b, 2)], 'r_tmean13_vs_elev': round(r, 4),
                                  'coast_agreement': None if c is None else round(c, 4)} for r, a, b, c in scored]
    _, dx, dy, _ = min(scored)  # 最も強い負の相関
    ei0, ej0 = edge_offsets(g, keys, win, 0, 0)
    ei, ej = edge_offsets(g, keys, win, dx, dy)
    g['T'] = [g['T'][0] + dx, g['T'][1] + dy]
    g['phase_shift_px'] = [float(dx), float(dy)]
    g['edge_offset_cells_before'] = [float(ei0.mean()), float(ej0.mean())]
    g['edge_offset_cells_after'] = [float(ei.mean()), float(ej.mean())]
    g['edge_within_0.15_cell'] = [float((ei < .15).mean()), float((ej < .15).mean())]
    g['edges_tested'] = int(len(ei) + len(ej))
    return g


def elevation_corr(g):
    meta_p = os.path.join(ROOT, 'data', 'processed', 'flow', 'flowdir.json')
    if not os.path.exists(meta_p):
        raise SystemExit('先に scripts/build_terrain.py を実行してください (標高グリッドを検証に使います)')
    meta = json.load(open(meta_p))
    E = np.fromfile(os.path.join(ROOT, 'data', 'processed', 'flow', 'elev_dm.bin'), '<u2').reshape(meta['height'], meta['width']) / 10
    gx0, gy0 = meta['origin_global_px']; N = 256 * 2 ** meta['zoom']
    gx = lambda lon: (lon + 180) / 360 * N - gx0
    gy = lambda lat: (1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) / 2 * N - gy0
    L0, L1, B0, B1 = CFG['climate']['bbox']
    win = window(g, pad=30)
    key = load_window(png_path('tmean', '13'), win)
    res, _, _ = classify(g, key, win, legend_for('tmean', '13'))
    xs, ys = [], []
    for (I, J), (k, _) in res.items():
        w, s_ = 100 + I / 80, J / 120
        x0, x1 = int(gx(w)), int(gx(w + 1 / 80)); y0, y1 = int(gy(s_ + 1 / 120)), int(gy(s_))
        if x0 < 0 or y0 < 0 or x1 > E.shape[1] or y1 > E.shape[0]: continue
        xs.append(E[y0:y1, x0:x1].mean()); ys.append(k)
    return float(np.corrcoef(xs, ys)[0, 1])


# ---------------------------------------------------------------- 3. legend
LEGEND_X = 13875
LEGEND_TOP, LEGEND_BOTTOM = 7435, 12940   # top/bottom tick (pixel y) measured on the PNGs


def legend_colors(png, n):
    im = Image.open(png).convert('RGB')
    step = (LEGEND_BOTTOM - LEGEND_TOP) / n
    cols = []
    for k in range(n):  # from bottom (lowest class) upwards
        y = LEGEND_BOTTOM - step * (k + 0.5)
        cols.append(im.getpixel((LEGEND_X, int(y))))
    below = im.getpixel((LEGEND_X, LEGEND_BOTTOM + 120))
    above = im.getpixel((LEGEND_X, LEGEND_TOP - 120))
    return below, cols, above


def legend_for(el, m):
    if el == 'prec':
        lo, st, n = PREC_YEAR if m == '13' else PREC_MONTH
    else:
        lo, st, n = ELEMENTS[el][2:]
    below, cols, above = legend_colors(png_path(el, m), n)
    classes = [{'min': None, 'max': lo, 'rgb': below}]
    classes += [{'min': lo + st * k, 'max': lo + st * (k + 1), 'rgb': c} for k, c in enumerate(cols)]
    classes += [{'min': lo + st * n, 'max': None, 'rgb': above}]
    return classes


# ---------------------------------------------------------------- 4. classify
def mesh_code(I, J):
    p, q, r = J // 80, (J % 80) // 10, J % 10
    u, v, w = I // 80, (I % 80) // 10, I % 10
    return f'{p:02d}{u:02d}{q}{v}{r}{w}'


def classify(g, key, win, classes):
    L0, L1, B0, B1 = CFG['climate']['bbox']
    lut = {c['rgb'][0] * 65536 + c['rgb'][1] * 256 + c['rgb'][2]: k for k, c in enumerate(classes)}
    res, unknown, maxdist = {}, 0, 0
    for J in range(int(np.floor(B0 * 120)), int(np.ceil(B1 * 120))):
        for I in range(int(np.floor((L0 - 100) * 80)), int(np.ceil((L1 - 100) * 80))):
            lon, lat = 100 + (I + 0.5) / 80, (J + 0.5) / 120
            px, py = ll2px(g, lon, lat)
            x, y = int(round(px)) - win[0], int(round(py)) - win[1]
            votes = Counter(key[y - 1:y + 2, x - 1:x + 2].ravel().tolist())
            col, cnt = votes.most_common(1)[0]
            k = lut.get(col)
            if k is None:  # unmatched colour (e.g. anti-aliased line); nearest legend colour
                unknown += 1
                rgb = np.array([col >> 16, (col >> 8) & 255, col & 255])
                d = [int(np.abs(rgb - np.array(c['rgb'])).sum()) for c in classes]
                k = int(np.argmin(d)); maxdist = max(maxdist, d[k])
            res[(I, J)] = (k, cnt)
    return res, unknown, maxdist


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--refit', action='store_true', help='海岸線キャリブレーションをやり直す')
    args = ap.parse_args()
    os.makedirs(OUT, exist_ok=True)
    download_raw()
    gpath = os.path.join(OUT, 'georef.json')
    if args.refit or not os.path.exists(gpath):
        print('coastline calibration (2-3 min)…')
        g = coastline_fit(png_path('prec', '01'))
        win = window(g)
        keys = [load_window(png_path(el, m), win) for el in ELEMENTS for m in MONTHS]
        g = phase_refine(g, keys, win)
        g['method'] = 'coastline (N03) affine fit + 1km-mesh edge phase refinement (±0.5 cell) + cell-offset choice by max |r|(tmean_13 class, GSI DEM cell-mean elevation)'
        json.dump(g, open(gpath, 'w'), indent=1)
    g = json.load(open(gpath))
    print('georef', json.dumps({k: g[k] for k in g if k not in ('M', 'T')}, ensure_ascii=False))
    win = window(g)

    legend, cells, report = {}, {}, {}
    for el in ELEMENTS:
        for m in MONTHS:
            classes = legend_for(el, m)
            legend[f'{el}_{m}'] = classes
            key = load_window(png_path(el, m), win)
            res, unknown, maxdist = classify(g, key, win, classes)
            assert maxdist <= 12, f'{el}_{m}: colour far from legend ({maxdist})'
            report[f'{el}_{m}'] = {'non_exact_colour_cells': unknown, 'max_rgb_distance': maxdist,
                                   'cells_with_mixed_3x3': sum(1 for v in res.values() if v[1] < 9)}
            for ij, (k, _) in res.items():
                cells.setdefault(ij, {})[f'{el[0]}{m}'] = k
    # legend consistency check (monthly legends must be identical across months)
    for el in ELEMENTS:
        ref = None
        for m in MONTHS[:12]:
            cols = [c['rgb'] for c in legend[f'{el}_{m}']]
            if ref is None: ref = cols
            assert cols == ref, f'legend colours differ: {el} {m}'
    feats = []
    for (I, J), props in sorted(cells.items(), key=lambda x: (x[0][1], x[0][0])):
        w, s = 100 + I / 80, J / 120
        e, n = w + 1 / 80, s + 1 / 120
        props = {'mesh': mesh_code(I, J), **props}
        feats.append({'type': 'Feature', 'properties': props, 'geometry': {
            'type': 'Polygon', 'coordinates': [[[round(w, 6), round(s, 6)], [round(e, 6), round(s, 6)],
                                                [round(e, 6), round(n, 6)], [round(w, 6), round(n, 6)],
                                                [round(w, 6), round(s, 6)]]]}})
    fc = {'type': 'FeatureCollection',
          'name': 'jma_mesh_normals_2020_classes_yokoze',
          'description': '気象庁メッシュ平年値図(メッシュ平年値2020)の色階級を3次メッシュ単位で読み取ったもの。値は階級インデックス(legend.json参照)であり正確な平年値ではない。',
          'source': '気象庁 メッシュ平年値図 https://www.data.jma.go.jp/stats/etrn/view/atlas.html を加工して作成',
          'features': feats}
    json.dump(fc, open(os.path.join(OUT, 'jma_mesh2020_yokoze.geojson'), 'w'), ensure_ascii=False, separators=(',', ':'))
    leg = {}
    for k, classes in legend.items():
        leg[k] = [{'min': c['min'], 'max': c['max'], 'color': '#%02x%02x%02x' % tuple(c['rgb'])} for c in classes]
    json.dump({'note': 'class index -> range. min/max null = open-ended. colours as in the JMA source images.',
               'units': {'prec': 'mm', 'tmean': '°C'}, 'legends': leg, 'report': report},
              open(os.path.join(OUT, 'legend.json'), 'w'), ensure_ascii=False, indent=1)
    print('cells', len(feats), 'report', json.dumps(report))


if __name__ == '__main__':
    main()
