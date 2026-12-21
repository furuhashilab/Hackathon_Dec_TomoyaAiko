# TEST_REPORT — テスト結果

実施: 2026-12-22 01:20 JST（`node tests/e2e.mjs`、結果 JSON: [docs/test-results.json](docs/test-results.json)）
環境: macOS 上の Playwright 1.66.1（Chromium、ヘッドレス、ソフトウェア WebGL）、ローカルサーバ `scripts/serve.mjs`（HTTP Range 対応）。地理院の背景タイルを除き、すべてリポジトリ内のファイルを読み込む。

## 自動テスト（E2E）— 68 / 68 合格

対象: `index.html`（PC 1440×900、スマホ 390×844）、`variants/a.html`（PC）、`variants/b.html`（PC）。各 17 項目。

| 項目 | 結果（index PC / SP） |
|---|---|
| UI 操作可能になるまで | 638 ms / 135 ms |
| 地図タイル読み込み完了 | 2.6 s / 1.3 s（A 1.7 s、B 1.8 s） |
| 気候メッシュ | 1,521 セル読み込み、地図上に描画 |
| 凡例 | 表示中の階級のみ 3 行 |
| 3D 地形 | 有効。武甲山の地形高さ 1,654（標高×1.3 の誇張） |
| 河川経路 | 横瀬川 13.1 km + 荒川 123.4 km |
| 月スライダー・要素切替 | 9月へ変更、気温に切替で凡例見出しが変化 |
| 地点情報（横瀬駅） | 標高約 251 m、9月 降水量 250〜300 mm、平均気温 20〜22 ℃ |
| 雨粒 | 斜面 約0.8 km → 横瀬川 → 荒川 → 東京湾（約132 km） |
| 雨の旅 | 7 章すべて表示、章2で雨粒を描画 |
| クイズ | 全問正解で 7/7、誤答で「不正解」と正答を表示 |
| 出典ダイアログ | 8 件 |
| コンソールエラー | 0 |

## 公開サイト（GitHub Pages）での再テスト — 68 / 68 合格

2026-12-22 に https://furuhashilab.github.io/Hackathon_Dec_TomoyaAiko/ に対して同じテストを実行（`node tests/e2e.mjs <URL>`、結果: [docs/test-results-pages.json](docs/test-results-pages.json)）。UI 操作可能まで 0.9〜3.9 s、地図タイル読み込み完了 2.7〜7.3 s（最大値は公開直後の最初のアクセス）（開発用 Mac からヘッドレス Chromium で計測）。PMTiles の HTTP Range 要求が 206 を返すことも確認。

その他: `npm run check-links`（出典・ドキュメント内 13 URL）すべて HTTP 200。

## 目視確認

- スクリーンショット 18 枚（`docs/screenshots/`、3 案 × PC/スマホ × 3 モード）を確認。比較中に見つけた表示崩れ（グラフのラベル重なり、出典表示と帰属表示の重なり、スマホで帰属表示が地図を覆う、駅名ラベルの衝突、B 案の上端の空白、章2のカメラ向き）は修正し、再撮影した。
- Claude デスクトップアプリ内蔵ブラウザ（Chromium 系）で、探索・雨粒・雨の旅・クイズを手動操作。

## データ処理の検証

[DATA_SOURCES.md](DATA_SOURCES.md) に記載（位置合わせの一致率・境界のずれ・相関、経路のチェックポイント、流域面積など）。

## 実施していないこと・限界

- **実ユーザーによる評価は行っていない。** デザイン比較は制作者による評価（[DESIGN_DECISIONS.md](DESIGN_DECISIONS.md)）。
- 実機の iPhone / Android、Safari、Firefox では未確認。スマホはビューポートのエミュレーションのみ。
- モバイル回線での読み込み速度は未計測。
- スクリーンリーダーでの読み上げ、キーボードのみでの全操作は未検証（ボタン・スライダーはネイティブ要素を使用し、フォーカス表示あり）。
- 色覚多様性への配慮は配色設計（明度単調・赤緑を使わない）による。シミュレータでの検証は未実施。

## 再実行

```bash
npm ci && npx playwright install chromium
node scripts/serve.mjs &
npm test
```
