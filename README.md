# YOKOZE — 雨のゆくえ / Journey of a Raindrop

公開サイト: https://furuhashilab.github.io/Hackathon_Dec_TomoyaAiko/ （デザイン比較: [compare.html](https://furuhashilab.github.io/Hackathon_Dec_TomoyaAiko/compare.html)）

埼玉県秩父郡横瀬町に降った一滴の雨を起点に、気候・地形・流域のつながりを3D地図で探るデジタル地図帳です。
古橋研究室 2026年12月 YOKOZE Atlas ハッカソン（MORIGAWA 流域）の成果物です。

- **探索 Explore** — 気象庁メッシュ平年値2020（降水量・平均気温、月別/年）を約1 kmメッシュの「階級」で表示。地点をクリックすると標高・気候・12か月グラフ。どこからでも「雨を落とす」と、標高データから推定した流下経路と標高断面図を表示。
- **雨の旅 Journey** — 武甲山 → 横瀬川 → 荒川 → 東京湾（約136 km）を7章でたどるストーリー。
- **地図クイズ Quiz** — 地図を見て・クリックして答える7問。正誤判定・解説・出典・関連地点へのカメラ移動つき。

公開ページ: GitHub Pages に配置後 `https://<user>.github.io/<repo>/`（A/B比較: `compare.html`）

## 動かす（開発環境）

必要なもの: Node.js 20 以上（データを作り直す場合のみ Python 3.9 以上）

```bash
npm install
```

```bash
npm run vendor
```

```bash
npm run serve
```

ブラウザで http://localhost:8080/ を開く。PMTiles は HTTP Range を使うため、`file://` で直接開くと地形が表示されません（`npm run serve` は Range に対応した簡易サーバ）。

## テスト

```bash
npx playwright install chromium
```

```bash
npm test
```

`npm run serve` を起動した状態で実行します。結果は `docs/test-results.json`。スクリーンショットは `node tests/screenshots.mjs`（`docs/screenshots/`）。外部リンクの点検は `npm run check-links`。

## データを作り直す

RAW データ（`data/raw/`）から加工済みデータ（`data/processed/`）を再生成します。

```bash
python3 -m venv .venv && . .venv/bin/activate && pip install -r scripts/requirements.txt
```

```bash
PYTHON=.venv/bin/python sh scripts/build_all.sh
```

順序は `build_terrain.py` → `build_climate.py` → `build_vectors.py`（気候の位置合わせ検証に標高グリッドを使うため）。RAW が無い場合は各スクリプトが公式配布元から取得します。詳細は [DATA_SOURCES.md](DATA_SOURCES.md)。

## GitHub Pages で公開する

ビルド工程はありません。リポジトリの Settings → Pages で「Deploy from a branch」→ `main` / `(root)` を選ぶだけです（`index.html` がルートにあります）。

## ディレクトリ構成

| パス | 内容 |
|---|---|
| `index.html` | 最終版（`templates/shell.html` から `scripts/build_html.mjs` で生成） |
| `variants/a.html`, `variants/b.html`, `compare.html` | A/B デザイン案と比較ページ |
| `src/` | アプリ本体（ES Modules、ビルド不要） |
| `css/` | 共通 `base.css` と各レイアウト |
| `config/region.json` | 対象地域の設定（範囲・中心・市町村コード・経路の始点/河口など） |
| `content/` | クイズ・雨の旅・出典（JSON。コードを触らずに編集可能） |
| `data/raw/` | RAW データ（取得したままのファイル） |
| `data/processed/` | Web 用に変換したデータ（GeoJSON / PMTiles / バイナリグリッド） |
| `scripts/` | データ変換・ページ生成・点検スクリプト |
| `tests/` | Playwright による動作テスト・撮影 |
| `vendor/` | MapLibre GL JS 5.24.2 / PMTiles 4.5.0（CDN に依存しないよう同梱） |
| `docs/` | 発表資料・ブログ・スクリーンショット・テスト結果 |

## 他の地域へ展開するには

`config/region.json`（範囲、N03 の市町村コード、経路の始点と河口）と `content/*.json` を書き換えて `scripts/build_all.sh` を実行します。手順と注意点は [HANDOVER.md](HANDOVER.md)。

## ドキュメント

- [DATA_FILES.md](DATA_FILES.md) — どのファイルに何が入っているか（早見表）
- [docs/data-cheatsheet.md](docs/data-cheatsheet.md) — データの名前・拡張子・項目の意味（カンペ）
- [DATA_FLOW.md](DATA_FLOW.md) — どのデータをどう加工してどこで使っているか（図つき）
- [DATA_SOURCES.md](DATA_SOURCES.md) — 出典・ライセンス・加工方法・精度検証
- [DESIGN_DECISIONS.md](DESIGN_DECISIONS.md) — A/B 比較と最終デザインの理由
- [TEST_REPORT.md](TEST_REPORT.md) — テスト結果
- [HANDOVER.md](HANDOVER.md) — 毎年の点検・更新手順
- `docs/` — ブログ、グラレコ構成案、1分発表原稿、想定質問

## ライセンス

[![License: CC BY 4.0](https://img.shields.io/badge/License-CC_BY_4.0-lightgrey.svg)](LICENSE)

このリポジトリは **CC BY 4.0（Creative Commons 表示 4.0 国際）** で公開しています（[LICENSE](LICENSE)）。
例外: `data/processed/vector/river_route.geojson` と `data/raw/osm/` は OpenStreetMap 由来のため ODbL 1.0、`vendor/` の同梱ライブラリは BSD-3-Clause、`data/raw/` の原データは各提供者の利用規約に従います。詳細とクレジット表記の例は [NOTICE.md](NOTICE.md)。
