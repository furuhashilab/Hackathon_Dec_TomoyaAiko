# HANDOVER — 運用・更新手順

> **担当者: 未定。** 現時点で引き継ぎは完了していません。担当者が決まったら、この欄に名前と引き継ぎ日を書いてください。

## 構成の要点

- 静的サイト（ビルド不要の ES Modules）。GitHub Pages にリポジトリをそのまま置けば動く。
- **データと UI は分離**: 地図データは `data/processed/`、文章は `content/*.json`、地域設定は `config/region.json`、配色は `src/data.js`。
- ライブラリはバージョン固定（`package.json`）し `vendor/` に同梱。CDN に依存しない。
- 実行時に外部へ取りに行くのは地理院タイル（任意表示の淡色地図・写真）のみ。

## 毎年の点検（4月推奨）

GitHub Actions `annual-check`（毎年4月1日 + 手動実行）がリンク確認と E2E テストを実行する。加えて人が確認すること:

- [ ] Actions の結果が緑か。失敗していればログを確認
- [ ] `content/sources.json` の出典 URL・利用規約に変更がないか（気象庁、国土地理院、国土数値情報、OSM）
- [ ] 気象庁が新しい平年値（平年値は 10 年ごとに更新。現行は 2020 年平年値）を公開していないか → 下記「気候データの更新」
- [ ] 行政区域 N03 の新しい版（合併等）→ `config/region.json` の `n03_version` を更新し `build_vectors.py`
- [ ] MapLibre GL JS / pmtiles の更新とセキュリティ情報 → 下記「ライブラリの更新」
- [ ] PC とスマホで実際に開き、地図・3D・クイズが動くか

## 更新手順

### クイズ・雨の旅の文章

`content/quiz.json`、`content/journey.json` を編集。コード変更は不要。数値を書く場合は `data/processed/` から再計算して根拠を確認する（気候は「階級」で書く）。追加後 `npm test`（クイズの問題数はテストが JSON から読む）。

### 気候データの更新

1. `scripts/build_climate.py` の URL（平年値の年次）を新しい図に合わせる
2. `python3 scripts/build_climate.py --refit` — 位置合わせからやり直す
3. `data/processed/climate/georef.json` の一致率（`coast_agreement` 0.98 前後）と境界のずれ（0.15 セル以下）を確認。凡例の階級が変わっていれば `legend.json` が自動で追随する
4. クイズ・雨の旅の数値を再確認

### ライブラリの更新

`package.json` のバージョンを変更 → `npm install` → `npm run vendor` → `npm test` → スクリーンショット（`node tests/screenshots.mjs`）で表示を確認。

### HTML の変更

画面の構造は `templates/shell.html`。編集後 `node scripts/build_html.mjs` で `index.html` と `variants/*.html` を再生成（直接編集しない）。

### 別の地域に使う

`config/region.json` の市町村コード・範囲・視点・河川の確認点を変更し、`sh scripts/build_all.sh`。河川経路（`rivers.*`）は地域ごとに確認点の設定と結果の目視確認が必要。`content/` の文章は地域固有なので書き直す。

## 既知の制約

- 気候は色の階級であり値ではない。位置合わせの誤差は境界付近で最大 1 メッシュ程度ありうる
- 流下経路は D8 法による推定。人工水路・地下水は表現しない
- 荒川下流の経路は OSM（ODbL）に依存。再取得すると経路が変わる可能性がある（`river_route.geojson` の検証値を確認）
- 3D 地形の詳細（z12–13）は調査範囲のみ
- 実機スマホ・Safari は未検証（[TEST_REPORT.md](TEST_REPORT.md)）
