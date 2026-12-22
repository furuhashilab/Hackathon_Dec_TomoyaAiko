# DATA_FILES — どのファイルに何が入っているか（早見表）

リンクは GitHub 上のファイルに飛びます。流れの説明は [DATA_FLOW.md](DATA_FLOW.md)、出典と検証は [DATA_SOURCES.md](DATA_SOURCES.md)、名前・拡張子の意味は [docs/data-cheatsheet.md](docs/data-cheatsheet.md)。

## すぐ探す用

| 知りたいこと | ファイル |
|---|---|
| 雨（降水量）の元画像 | [data/raw/jma_mesh_normals_2020/prec/](data/raw/jma_mesh_normals_2020/prec) |
| 気温の元画像 | [data/raw/jma_mesh_normals_2020/tmean/](data/raw/jma_mesh_normals_2020/tmean) |
| 雨・気温をメッシュにしたデータ | [data/processed/climate/jma_mesh2020_yokoze.geojson](data/processed/climate/jma_mesh2020_yokoze.geojson) |
| 階級番号 → 「250〜300 mm」の対応表 | [data/processed/climate/legend.json](data/processed/climate/legend.json) |
| 位置合わせの精度（一致率など） | [data/processed/climate/georef.json](data/processed/climate/georef.json) |
| 標高の元データ | [data/raw/gsi/dem_png/](data/raw/gsi/dem_png) |
| 3D 地形 | [data/processed/terrain/terrain.pmtiles](data/processed/terrain/terrain.pmtiles) |
| 横瀬川の流域（77.4 km²） | [data/processed/flow/yokoze_catchment_dem.geojson](data/processed/flow/yokoze_catchment_dem.geojson) |
| 横瀬川→荒川→東京湾の経路（約 136 km） | [data/processed/vector/river_route.geojson](data/processed/vector/river_route.geojson) |
| 町境（横瀬町 49.3 km²） | [data/processed/vector/admin.geojson](data/processed/vector/admin.geojson) |
| 川・水面 | [data/processed/vector/rivers_local.geojson](data/processed/vector/rivers_local.geojson) |
| 山・駅などの地名 | [data/processed/vector/places.geojson](data/processed/vector/places.geojson) |
| クイズの問題と解説 | [content/quiz.json](content/quiz.json) |
| 雨の旅の文章 | [content/journey.json](content/journey.json) |
| 出典一覧（アプリの「データと出典」） | [content/sources.json](content/sources.json) |
| 対象範囲・市町村コードなどの設定 | [config/region.json](config/region.json) |

## 元データ — `data/raw/`（取得したまま）

| 場所 | 中身 | 提供元 | 形式・量 |
|---|---|---|---|
| [jma_mesh_normals_2020/prec/](data/raw/jma_mesh_normals_2020/prec) | メッシュ平年値図・降水量。`precipitation_01.png`〜`_12.png` が 1〜12 月、`_13.png` が年 | 気象庁（1991〜2020 年の平年値） | PNG 13 枚 |
| [jma_mesh_normals_2020/tmean/](data/raw/jma_mesh_normals_2020/tmean) | メッシュ平年値図・平均気温。`mean_temperature_01.png`〜`_13.png`（同上） | 気象庁 | PNG 13 枚 |
| [gsi/dem_png/](data/raw/gsi/dem_png) | 標高タイル。`{ズーム}/{x}/{y}.png`（ズーム 6〜13） | 国土地理院 | PNG 275 枚、28 MB |
| [gsi/experimental_bvmap/](data/raw/gsi/experimental_bvmap) | ベクトルタイル（河川・水域・地名）。`{ズーム}/{x}/{y}.pbf`（ズーム 12〜15） | 国土地理院 | PBF 497 枚、17 MB |
| [n03/N03-20250101_11_GML.zip](data/raw/n03/N03-20250101_11_GML.zip) | 行政区域（埼玉県、2025 年 1 月 1 日） | 国土数値情報 | ZIP 3 MB |
| [osm/arakawa_waterway_overpass.json](data/raw/osm/arakawa_waterway_overpass.json) | 荒川の河道 | OpenStreetMap（ODbL） | JSON 219 KB |

## 加工データ — `data/processed/`（アプリが読むもの）

### 気候 `climate/`

| ファイル | 中身 |
|---|---|
| [jma_mesh2020_yokoze.geojson](data/processed/climate/jma_mesh2020_yokoze.geojson) | 横瀬周辺 1,521 メッシュ（約 1 km 四方）。属性: `mesh` = 3 次メッシュコード、`p01`〜`p12` = 1〜12 月の降水量の階級、`p13` = 年降水量の階級、`t01`〜`t13` = 平均気温の階級（同じ並び）。**値は階級番号**なので、範囲は `legend.json` で引く（例: 9 月の降水量 `p09` が 6 → `legends.prec_09[6]` = 250〜300 mm。番号は 0 始まり） |
| [legend.json](data/processed/climate/legend.json) | 階級番号 → 範囲と元画像の色。`legends.prec_01`〜`prec_13`（降水量）、`tmean_01`〜`tmean_13`（気温）。`min`/`max` が null は「〜未満」「〜以上」 |
| [georef.json](data/processed/climate/georef.json) | 画像の位置合わせ結果。海岸線の一致率 `coast_agreement`、境界のずれ `edge_offset_cells_after` など |

### 地形・水の流れ `terrain/`, `flow/`

| ファイル | 中身 |
|---|---|
| [terrain/terrain.pmtiles](data/processed/terrain/terrain.pmtiles) | 3D 地形用の標高タイル（Terrarium 形式、30 MB） |
| [flow/flowdir.bin](data/processed/flow/flowdir.bin) | 約 31 m 格子ごとの「水が流れる方向」（1〜8 = 北・北東・東…北西） |
| [flow/elev_dm.bin](data/processed/flow/elev_dm.bin) | 同じ格子の標高（0.1 m 単位） |
| [flow/flowdir.json](data/processed/flow/flowdir.json) | 上の 2 つの格子の範囲・大きさ、流域面積 77.4 km²、流域の出口の座標 |
| [flow/yokoze_catchment_dem.geojson](data/processed/flow/yokoze_catchment_dem.geojson) | 横瀬川流域のポリゴン（77.4 km²）と出口（荒川合流点付近）の点 |

### 境界・河川・地名 `vector/`

| ファイル | 中身 |
|---|---|
| [admin.geojson](data/processed/vector/admin.geojson) | 横瀬町と周辺 8 市町村（9 件）。属性: `code`, `name`, `area_km2`, `focus`（横瀬町なら true） |
| [rivers_local.geojson](data/processed/vector/rivers_local.geojson) | 横瀬周辺の川（線）と水面（面） |
| [river_route.geojson](data/processed/vector/river_route.geojson) | 雨の旅の経路 2 本: 横瀬川 13.1 km、荒川 123.4 km。**ODbL**（OpenStreetMap を含むため） |
| [places.geojson](data/processed/vector/places.geojson) | 山・駅・川などの地名 41 件。属性: `name`, `kana`, `kind` |

## 変換スクリプト — `scripts/`

| ファイル | 作るもの |
|---|---|
| [build_terrain.py](scripts/build_terrain.py) | `terrain/`, `flow/` |
| [build_climate.py](scripts/build_climate.py) | `climate/` |
| [build_vectors.py](scripts/build_vectors.py) | `vector/` |
| [build_all.sh](scripts/build_all.sh) | 上の 3 つを順に実行し、ページを作り直す |
