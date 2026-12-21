// 年次点検: 出典URL・外部タイル・RAW取得元が生きているかを確認する。
import { readFileSync } from 'node:fs';
const sources = JSON.parse(readFileSync('content/sources.json', 'utf8'));
const extra = {
  'JMA PNG (prec 01)': 'https://www.data.jma.go.jp/stats/etrn/view/atlas/docs2020/png_large/prec/precipitation_01.png',
  'GSI dem_png tile': 'https://cyberjapandata.gsi.go.jp/xyz/dem_png/12/3631/1607.png',
  'GSI pale tile': 'https://cyberjapandata.gsi.go.jp/xyz/pale/12/3631/1607.png',
  'GSI photo tile': 'https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/12/3631/1607.jpg',
  'GSI vector tile': 'https://cyberjapandata.gsi.go.jp/xyz/experimental_bvmap/13/7261/3217.pbf',
};
const list = [...Object.entries(sources).map(([k, s]) => [k, s.url]), ...Object.entries(extra)];
let bad = 0;
for (const [k, u] of list) {
  try {
    const r = await fetch(u, { method: 'GET', headers: { 'User-Agent': 'yokoze-raindrop-linkcheck/1.0' } });
    console.log(r.ok ? 'OK  ' : 'NG  ', r.status, k, u);
    if (!r.ok) bad++;
  } catch (e) { console.log('ERR ', k, u, e.message); bad++; }
}
process.exit(bad ? 1 : 0);
