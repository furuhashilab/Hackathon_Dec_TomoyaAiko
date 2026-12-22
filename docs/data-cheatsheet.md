# カンペ — データの名前・意味・拡張子

ファイルの場所は [DATA_FILES.md](../DATA_FILES.md)、処理の流れは [DATA_FLOW.md](../DATA_FLOW.md)。

## 1. 拡張子の意味

| 拡張子 | 読み方・正式名 | 中身 | このリポジトリでの例 |
|---|---|---|---|
| `.png` | ピング（Portable Network Graphics） | 画像。劣化しない圧縮 | 気象庁の平年値図、国土地理院の標高タイル |
| `.pbf` | Protocol Buffers（バイナリ形式） | ベクトルタイル。地図の線・面・文字を小さな四角ごとに詰めたもの | 国土地理院ベクトルタイル |
| `.zip` | ジップ | 複数ファイルをまとめて圧縮したもの | N03 行政区域（中に GeoJSON・Shapefile・GML が入っている。使ったのは GeoJSON） |
| `.json` | ジェイソン（JavaScript Object Notation） | 文字で書いた構造化データ。人も読める | OSM の取得結果、凡例、設定、クイズの文章 |
| `.geojson` | ジオジェイソン | 位置情報つきの JSON。点・線・面と属性を経緯度で持つ。Web 地図の標準的な形式 | 気候メッシュ、町境、川、経路、地名、流域 |
| `.pmtiles` | ピーエムタイルズ | たくさんの地図タイルを **1 ファイル** にまとめた形式。サーバ不要で、必要な部分だけ読み込める | 3D 地形 |
| `.bin` | バイナリ | 数値をそのまま並べたデータ。文字ではないので人は読めないが、小さく速い | 流向・標高の格子 |
| `.py` | パイソン | Python のプログラム | データ変換スクリプト |
| `.sh` | シェルスクリプト | コマンドを順に実行する手順書 | `build_all.sh`（全変換を一括実行） |
| `.mjs` / `.js` | JavaScript（ES モジュール） | ブラウザや Node.js で動くプログラム | アプリ本体、テスト、ローカルサーバ |
| `.html` / `.css` | HTML / CSS | Web ページの構造 / 見た目 | `index.html`、`css/` |
| `.md` | マークダウン | 見出しや表を書ける文章ファイル。GitHub で整形表示される | README、このカンペ |
| `.yml` | ヤムル（YAML） | 設定ファイル | GitHub Actions の毎年点検 |

## 2. 元データ（`data/raw/`）

| ファイル / フォルダ | 名前の意味 | 中身 |
|---|---|---|
| `jma_mesh_normals_2020/` | **JMA** = 気象庁（Japan Meteorological Agency）、**mesh normals** = メッシュ平年値、**2020** = 2020 年平年値（1991〜2020 年の 30 年平均） | 全国の平年値図の画像 |
| └ `prec/precipitation_01.png`〜`_13.png` | **prec / precipitation** = 降水量、`01`〜`12` = 月、`13` = 年 | 月・年の降水量を色分けした全国図 |
| └ `tmean/mean_temperature_01.png`〜`_13.png` | **tmean / mean temperature** = 平均気温 | 月・年の平均気温を色分けした全国図 |
| `gsi/` | **GSI** = 国土地理院（Geospatial Information Authority of Japan） | |
| └ `dem_png/{z}/{x}/{y}.png` | **DEM** = 数値標高モデル（Digital Elevation Model）。`z` = ズームレベル、`x`/`y` = タイル番号 | 標高を画素の色（RGB）に埋め込んだタイル画像 |
| └ `experimental_bvmap/{z}/{x}/{y}.pbf` | 地理院の**ベクトルタイル（試験公開）**のタイル名 | 河川・水域・地名（注記）など |
| `n03/N03-20250101_11_GML.zip` | **N03** = 国土数値情報「行政区域」のデータ番号、**20250101** = 2025 年 1 月 1 日時点、**11** = 埼玉県の都道府県コード、**GML** = 配布形式名 | 市町村の境界 |
| `osm/arakawa_waterway_overpass.json` | **OSM** = OpenStreetMap、**arakawa** = 荒川、**waterway** = OSM の「水路」タグ、**overpass** = OSM のデータを取り出す API | 荒川の河道の線 |

## 3. 加工データ（`data/processed/`）

| ファイル | 名前の意味 | 中身 |
|---|---|---|
| `climate/jma_mesh2020_yokoze.geojson` | 気象庁メッシュ平年値 2020 の横瀬版 | 3 次メッシュ 1,521 個の降水量・気温の**階級** |
| `climate/legend.json` | **legend** = 凡例 | 階級番号 → 「250〜300 mm」などの範囲 |
| `climate/georef.json` | **georef** = ジオリファレンス（画像に座標を与えること） | 位置合わせの結果と精度 |
| `terrain/terrain.pmtiles` | **terrain** = 地形 | 3D 地形用の標高タイル（Terrarium 形式＝標高を色に埋め込む方式の一つ） |
| `flow/flowdir.bin` | **flow direction** = 流向 | 約 31 m 格子ごとの「水が流れる方向」（1〜8 = 北・北東・東・南東・南・南西・西・北西） |
| `flow/elev_dm.bin` | **elev** = 標高（elevation）、**dm** = デシメートル（0.1 m 単位） | 同じ格子の標高 |
| `flow/flowdir.json` | 上の 2 つの説明書 | 格子の位置・大きさ、流域面積、出口 |
| `flow/yokoze_catchment_dem.geojson` | **catchment** = 集水域（流域）、**dem** = 標高データから計算 | 横瀬川流域の推定範囲（77.4 km²） |
| `vector/admin.geojson` | **admin** = 行政（administrative） | 横瀬町と周辺 8 市町村の境界 |
| `vector/rivers_local.geojson` | **local** = 横瀬周辺 | 川（線）と水面（面） |
| `vector/river_route.geojson` | **route** = 経路 | 横瀬川 13.1 km ＋ 荒川 123.4 km の道筋 |
| `vector/places.geojson` | **places** = 地名 | 山・駅・川などの名前 41 件 |

## 4. データの中の項目（属性）

| 項目 | 意味 | どこにある |
|---|---|---|
| `mesh` | **3 次メッシュコード**（8 桁）。日本を約 1 km 四方に区切った番号。例 `53386725` = 1 次 `5338`＋2 次 `67`＋3 次 `25` | 気候メッシュ |
| `p01`〜`p12` / `p13` | **p** = precipitation（降水量）。1〜12 月 / 年 | 気候メッシュ |
| `t01`〜`t12` / `t13` | **t** = temperature（平均気温）。1〜12 月 / 年 | 気候メッシュ |
| （p・t の値） | **階級番号**（0 から数える）。`legend.json` で範囲に変える | |
| `code`, `name`, `area_km2`, `focus` | 市町村コード、名前、面積（km²）、横瀬町なら true | 町境 |
| `kind` | 種類。川データ: `river` = 川、`waterarea` = 水面。地名: `mountain` 山、`station` 駅、`river` 川、`municipality` 市町村、`valley` 谷、`lake` 湖 | 川、地名 |
| `kana` | 読みがな | 地名 |
| `length_km`, `start_km` | 区間の長さ、上流端からの距離 | 経路 |
| `method` | どの方法で作ったか | 経路、流域 |

## 5. 用語

| 用語 | 意味 |
|---|---|
| 平年値 | 30 年間の平均。今回は 1991〜2020 年 |
| 階級 | 「250〜300 mm」のような値の範囲。画像の色 1 色 = 1 階級 |
| 3 次メッシュ | 約 1 km 四方の区画。国の統計で使う共通の区切り |
| タイル / ズームレベル | 地図を 256×256 画素の四角に分けたもの。ズームが 1 上がると 4 倍に細かくなる |
| D8 法 | 周りの 8 マスのうち一番低い方向へ水が流れるとする計算方法 |
| 流域（集水域） | 降った雨がある川の同じ地点に集まる範囲 |
| ジオリファレンス | 座標のない画像に緯度経度を対応させる作業 |
| ODbL | OpenStreetMap のライセンス。使ったら出典表示、改変データも同じ条件で公開 |
| CC BY 4.0 | 出典を表示すれば、商用も含め自由に使えるライセンス |
