#!/bin/sh
# すべてのデータを RAW から再生成し、ページを作り直す。
# 前提: Python 3.9+ (scripts/requirements.txt), Node.js 20+
set -e
cd "$(dirname "$0")/.."
PY=${PYTHON:-python3}
$PY scripts/build_terrain.py      # 標高タイル → terrain.pmtiles, 流向グリッド, 流域
$PY scripts/build_climate.py "$@" # 気象庁メッシュ平年値図 → 3次メッシュ階級 (--refit で位置合わせからやり直し)
$PY scripts/build_vectors.py      # 行政界・河川・経路・地名
npm run vendor
node scripts/build_html.mjs
echo "done. npm run serve → http://localhost:8080/"
