"""
build_vectors.py — ベクタデータの作成
  admin.geojson        国土数値情報 行政区域(N03, CC BY 4.0) から 横瀬町＋周辺市町村
  rivers_local.geojson 地理院ベクトルタイル(experimental_bvmap) river/waterarea, 調査範囲
  river_route.geojson  地理院ベクトルタイル river から作った河川ネットワーク上の最短経路
                       (横瀬川 芦ヶ久保付近 → 荒川 → 東京湾) — 注記位置で経路を検証
  places.geojson       地理院ベクトルタイル label (山・駅・河川・市町村名)
RAW: data/raw/n03/*.zip, data/raw/gsi/experimental_bvmap/{z}/{x}/{y}.pbf
使い方: python scripts/build_vectors.py
"""
import json, math, os, urllib.error, urllib.request, zipfile
import mapbox_vector_tile as mvt
import networkx as nx
import shapely
from shapely.geometry import LineString, MultiLineString, Point, shape, mapping, box
from shapely.ops import unary_union, linemerge
from pyproj import Geod

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
CFG = json.load(open(os.path.join(ROOT, 'config', 'region.json'), encoding='utf-8'))
RAW_BV = os.path.join(ROOT, 'data', 'raw', 'gsi', 'experimental_bvmap')
OUT = os.path.join(ROOT, 'data', 'processed', 'vector')
URL = 'https://cyberjapandata.gsi.go.jp/xyz/experimental_bvmap/{z}/{x}/{y}.pbf'
GEOD = Geod(ellps='GRS80')


def lonlat2tile(lon, lat, z):
    n = 2 ** z
    return (lon + 180) / 360 * n, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n


def tiles(bbox, z):
    w, s, e, n = bbox
    x0, y0 = lonlat2tile(w, n, z); x1, y1 = lonlat2tile(e, s, z)
    return [(z, x, y) for x in range(int(x0), int(x1) + 1) for y in range(int(y0), int(y1) + 1)]


def fetch(z, x, y):
    p = os.path.join(RAW_BV, str(z), str(x), f'{y}.pbf')
    if not os.path.exists(p):
        os.makedirs(os.path.dirname(p), exist_ok=True)
        try:
            b = urllib.request.urlopen(URL.format(z=z, x=x, y=y), timeout=30).read()
        except urllib.error.HTTPError as e:
            if e.code != 404: raise
            b = b''
        open(p, 'wb').write(b)
    b = open(p, 'rb').read()
    return mvt.decode(b, default_options={'y_coord_down': True}) if b else {}


def to_ll(z, x, y, ext):
    n = 2 ** z
    def f(px, py):
        gx, gy = x + px / ext, y + py / ext
        return (gx / n * 360 - 180, math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * gy / n)))))
    return f


def tile_geoms(z, x, y, layer, clip=True):
    d = fetch(z, x, y)
    if layer not in d: return []
    ext = d[layer]['extent']; f = to_ll(z, x, y, ext)
    out = []
    for ft in d[layer]['features']:
        g = shape(ft['geometry'])
        if clip and g.geom_type != 'Point':
            g = shapely.clip_by_rect(g, 0, 0, ext, ext)
            if g.is_empty: continue
        g = shapely.transform(g, lambda a: __import__('numpy').array([f(*p) for p in a]))
        out.append((g, ft['properties']))
    return out


def admin():
    a = CFG['admin']
    z = os.path.join(ROOT, 'data', 'raw', 'n03', f"N03-{a['n03_version']}_{a['prefecture_code']}_GML.zip")
    with zipfile.ZipFile(z) as zf:
        name = [n for n in zf.namelist() if n.endswith('.geojson')][0]
        d = json.load(zf.open(name))
    want = [a['focus_municipality_code']] + a['neighbour_municipality_codes']
    groups = {}
    for ft in d['features']:
        c = ft['properties']['N03_007']
        if c in want:
            groups.setdefault(c, {'p': ft['properties'], 'g': []})['g'].append(shape(ft['geometry']))
    feats = []
    for c, v in groups.items():
        g = unary_union(v['g']).simplify(0.00005)
        area = abs(GEOD.geometry_area_perimeter(g)[0]) / 1e6
        feats.append({'type': 'Feature', 'properties': {
            'code': c, 'name': v['p']['N03_004'], 'focus': c == a['focus_municipality_code'], 'area_km2': round(area, 2)},
            'geometry': mapping(g)})
    json.dump({'type': 'FeatureCollection', 'features': feats}, open(os.path.join(OUT, 'admin.geojson'), 'w'), ensure_ascii=False)
    print('admin', [(f['properties']['name'], f['properties']['area_km2']) for f in feats])


def rivers_local():
    r = CFG['rivers']; sb = CFG['study_bbox']
    lines, areas = [], []
    for t in tiles(sb, r['local_zoom']):
        lines += [g for g, p in tile_geoms(*t, 'river')]
        areas += [g for g, p in tile_geoms(*t, 'waterarea')]
    B = box(*sb)
    L = shapely.set_precision(linemerge(unary_union(lines)).intersection(B), 1e-5)
    A = unary_union([a.buffer(0) for a in areas]).intersection(B)
    feats = [{'type': 'Feature', 'properties': {'kind': 'river'}, 'geometry': mapping(L)},
             {'type': 'Feature', 'properties': {'kind': 'waterarea'}, 'geometry': mapping(shapely.set_precision(A.simplify(0.00003), 1e-5))}]
    json.dump({'type': 'FeatureCollection', 'features': feats}, open(os.path.join(OUT, 'rivers_local.geojson'), 'w'),
              ensure_ascii=False, separators=(',', ':'))
    print('rivers_local ok')


def length_m(coords):
    return sum(GEOD.inv(*coords[i], *coords[i + 1])[2] for i in range(len(coords) - 1))


D8 = [(-1, 0), (-1, 1), (0, 1), (1, 1), (1, 0), (1, -1), (0, -1), (-1, -1)]


def d8_trace(lonlat):
    """flowdir.bin (build_terrain.py) を使い、指定点から格子外に出るまで最急勾配方向を辿る"""
    import numpy as np
    meta = json.load(open(os.path.join(ROOT, 'data', 'processed', 'flow', 'flowdir.json')))
    fd = np.fromfile(os.path.join(ROOT, 'data', 'processed', 'flow', 'flowdir.bin'), np.uint8).reshape(meta['height'], meta['width'])
    z = meta['zoom']; gx0, gy0 = meta['origin_global_px']; n = 256 * 2 ** z
    x, y = lonlat2tile(*lonlat, z)
    c, r = int(x * 256 - gx0), int(y * 256 - gy0)
    pts = []
    while 0 <= r < fd.shape[0] and 0 <= c < fd.shape[1]:
        gx, gy = gx0 + c + .5, gy0 + r + .5
        pts.append((gx / n * 360 - 180, math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * gy / n))))))
        k = fd[r, c]
        if k == 0: break
        dy, dx = D8[k - 1]; r += dy; c += dx
    return pts, meta


def chaikin(pts, it=2):
    for _ in range(it):
        out = [pts[0]]
        for a, b in zip(pts[:-1], pts[1:]):
            out += [(.75 * a[0] + .25 * b[0], .75 * a[1] + .25 * b[1]), (.25 * a[0] + .75 * b[0], .25 * a[1] + .75 * b[1])]
        pts = out + [pts[-1]]
    return pts


def river_route():
    """上流: DEM の D8 流下経路(調査範囲内) / 下流: 地理院ベクトルタイル z12 の河川中心線ネットワーク"""
    r = CFG['rivers']
    up, meta = d8_trace(r['route_source'])
    o = meta['outlet']
    split_i = min(range(len(up)), key=lambda i: GEOD.inv(*up[i], *o)[2])
    up_s = list(LineString(up).simplify(0.0002).coords)
    # 下流: OpenStreetMap の waterway=river, name=荒川 (ODbL)。RAW: data/raw/osm/arakawa_waterway_overpass.json
    osm = json.load(open(os.path.join(ROOT, 'data', 'raw', 'osm', 'arakawa_waterway_overpass.json')))
    G = nx.Graph()
    for el in osm['elements']:
        c = [(round(g['lon'], 6), round(g['lat'], 6)) for g in el.get('geometry', [])]
        for p, q in zip(c[:-1], c[1:]):
            if p != q: G.add_edge(p, q, w=GEOD.inv(*p, *q)[2])
    nodes = list(G.nodes)
    mouth_node = min(nodes, key=lambda n: GEOD.inv(*n, *r['route_mouth'])[2])
    main_nodes = list(nx.node_connected_component(G, mouth_node))
    mtree = shapely.STRtree([Point(n) for n in main_nodes])
    join_i = None
    for i in range(split_i, len(up)):
        k = mtree.nearest(Point(up[i])); d = GEOD.inv(*up[i], *main_nodes[k])[2]
        if d < 80:
            join_i, src, join_gap = i, main_nodes[k], d; break
    assert join_i is not None, 'D8 path never meets the OSM Arakawa network'
    up = up[:join_i + 1]
    dst = mouth_node
    mouth_gap = GEOD.inv(*dst, *r['route_mouth'])[2]
    down = nx.shortest_path(G, src, dst, weight='w')
    added = 0
    yk = chaikin(list(LineString(up[:split_i + 1]).simplify(0.0002).coords))
    ar_up = chaikin(list(LineString(up[split_i:]).simplify(0.0002).coords)) if len(up) - split_i > 1 else [up[split_i]]
    ar = ar_up + list(down)
    tail = mouth_gap > 30
    if tail:
        ar = ar + [tuple(r['route_mouth'])]
    line = LineString(yk + ar)
    checks = []
    for c in r['route_checks'] + r['route_must_avoid']:
        p = line.interpolate(line.project(Point(c['lonlat'])))
        checks.append({'name': c['name'], 'lonlat': c['lonlat'], 'distance_m': round(GEOD.inv(*c['lonlat'], p.x, p.y)[2])})
    for c in checks[:len(r['route_checks'])]:
        assert c['distance_m'] < 600, f'route far from label {c}'
    for c in checks[len(r['route_checks']):]:
        assert c['distance_m'] > 1000, f'route passes avoid point {c}'
    # 検証: D8 区間の点が地理院の水域ポリゴン(z13)から 60m 以内にある割合
    water = []
    for t in tiles(CFG['study_bbox'], r['local_zoom']):
        water += [g.buffer(0) for g, p in tile_geoms(*t, 'waterarea')]
    W = unary_union(water).buffer(0.0006); shapely.prepare(W)
    def near_water(pts):
        return round(sum(W.contains(Point(p)) for p in pts) / len(pts), 3)
    water_check = {'横瀬川(D8)': near_water(up[:split_i + 1]), 'D8→OSM 接続点': list(up[-1])}
    feats, cum = [], 0
    for name, part, src_note in [('横瀬川', yk, 'DEM D8 流下経路'), ('荒川', ar, 'DEM D8 流下経路 + OpenStreetMap (ODbL)')]:
        L = length_m(part)
        feats.append({'type': 'Feature', 'properties': {'name': name, 'length_km': round(L / 1000, 1), 'start_km': round(cum / 1000, 1), 'method': src_note},
                      'geometry': {'type': 'LineString', 'coordinates': [[round(x, 5), round(y, 5)] for x, y in part]}})
        cum += L
    fc = {'type': 'FeatureCollection', 'features': feats,
          'method': '上流: 国土地理院DEM(約31m格子)の D8 流下経路 / 下流: OpenStreetMap waterway=river name=荒川 のネットワーク上の最短経路',
          'license_note': '荒川下流区間の座標は OpenStreetMap 由来 (© OpenStreetMap contributors, ODbL 1.0)。このファイルは ODbL で提供。',
          'osm_timestamp': osm['osm3s']['timestamp_osm_base'],
          'join_gap_m': round(join_gap), 'mouth_gap_m': round(mouth_gap),
          'mouth_note': 'OSM 流路線の最下流点から設定した河口点(config)まで %d m を直線で接続' % round(mouth_gap) if tail else None,
          'checks': checks, 'snapped_edges': added, 'share_of_d8_points_within_60m_of_gsi_water_polygons': water_check}
    json.dump(fc, open(os.path.join(OUT, 'river_route.geojson'), 'w'), ensure_ascii=False)
    print('route', [(f['properties']['name'], f['properties']['length_km']) for f in feats], 'join', round(join_gap), up[-1], 'mouth gap', round(mouth_gap), checks, water_check)


CATS = {312: 'mountain', 315: 'mountain', 322: 'river', 321: 'lake', 323: 'valley', 422: 'station', 110: 'municipality'}


def places():
    r = CFG['rivers']
    seen, feats = set(), []
    for t in tiles(r['label_bbox'], r['label_zoom']):
        for g, p in tile_geoms(*t, 'label', clip=False):
            c = p.get('annoCtg'); k = p.get('knj')
            if c not in CATS or not k or (k, c) in seen: continue
            if g.geom_type != 'Point': g = g.representative_point()
            if not box(*r['label_bbox']).contains(g): continue
            seen.add((k, c))
            feats.append({'type': 'Feature', 'properties': {'name': k, 'kana': p.get('kana'), 'kind': CATS[c]},
                          'geometry': {'type': 'Point', 'coordinates': [round(g.x, 5), round(g.y, 5)]}})
    # 標高点(山頂の標高): elevation layer から山名近傍の最大値を付与
    json.dump({'type': 'FeatureCollection', 'features': feats}, open(os.path.join(OUT, 'places.geojson'), 'w'),
              ensure_ascii=False, indent=0)
    print('places', len(feats))


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    admin(); rivers_local(); river_route(); places()
