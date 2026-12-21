// ブラウザでの動作テスト（Playwright）。使い方: npm run serve → npm test [baseURL]
// 結果を docs/test-results.json に保存する。
import { chromium } from 'playwright';
import { readFileSync, writeFileSync } from 'node:fs';
const base = process.argv[2] || 'http://localhost:8080/';
const quiz = JSON.parse(readFileSync('content/quiz.json', 'utf8')).questions;
const journey = JSON.parse(readFileSync('content/journey.json', 'utf8')).chapters;
const results = [];
let failed = 0;
const check = (ctx, name, ok, detail = '') => { results.push({ ctx, name, ok: !!ok, detail: String(detail) }); if (!ok) failed++; console.log(ok ? 'PASS' : 'FAIL', ctx, name, detail); };

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const sizes = { pc: { viewport: { width: 1440, height: 900 } }, sp: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } };
for (const page_ of ['index.html', 'variants/a.html', 'variants/b.html']) {
  for (const [sz, opt] of Object.entries(sizes)) {
    if (page_ !== 'index.html' && sz === 'sp') continue;
    const ctxName = `${page_}@${sz}`;
    const ctx = await browser.newContext(opt);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
    page.on('requestfailed', (r) => { if (r.url().startsWith(base)) errors.push('requestfailed: ' + r.url()); });
    const t0 = Date.now();
    await page.goto(base + page_ + '?mode=explore');
    await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 });
    check(ctxName, 'UI ready (ms)', true, Date.now() - t0);
    await page.waitForFunction(() => window.__yokoze.map.loaded(), null, { timeout: 45000 }).catch(() => {});
    check(ctxName, 'map tiles loaded (ms)', await page.evaluate(() => window.__yokoze.map.loaded()), Date.now() - t0);

    // 実データ
    const info = await page.evaluate(() => {
      const { map, D } = window.__yokoze;
      return {
        climateCells: D.climate.features.length,
        climateVisible: map.getLayoutProperty('climate', 'visibility'),
        rendered: map.queryRenderedFeatures({ layers: ['climate'] }).length,
        terrain: !!map.getTerrain(),
        buko: map.queryTerrainElevation ? map.queryTerrainElevation([139.09778, 35.95162]) : null,
        route: D.route.features.map((f) => f.properties.name + ':' + f.properties.length_km),
        legendRows: document.querySelectorAll('#legend li').length,
      };
    });
    check(ctxName, 'climate mesh loaded (cells)', info.climateCells > 1000, info.climateCells);
    check(ctxName, 'climate layer rendered', info.climateVisible === 'visible' && info.rendered > 0, info.rendered);
    check(ctxName, 'legend rows', info.legendRows >= 2, info.legendRows);
    check(ctxName, '3D terrain on', info.terrain);
    check(ctxName, 'terrain elevation at 武甲山 > 1000 m (×1.3 exaggeration)', info.buko > 1000, Math.round(info.buko));
    check(ctxName, 'river route present', info.route.length === 2, info.route.join(' '));

    // 月スライダー → 凡例と塗りが変わる
    const before = await page.evaluate(() => JSON.stringify(window.__yokoze.map.getPaintProperty('climate', 'fill-color')));
    await page.evaluate(() => { const m = document.querySelector('#month'); m.value = 9; m.dispatchEvent(new Event('input')); });
    const after = await page.evaluate(() => JSON.stringify(window.__yokoze.map.getPaintProperty('climate', 'fill-color')));
    const label = await page.textContent('#month-label');
    check(ctxName, 'month slider updates layer', before !== after && label === '9月', label);
    await page.check('input[name=element][value=tmean]', { force: true });
    const tl = await page.textContent('.legend-title');
    check(ctxName, 'element switch to temperature', tl.includes('気温'), tl);

    // 地点情報と雨粒
    await page.evaluate(() => window.__yokoze.map.jumpTo({ center: [139.09813, 35.98475], zoom: 13, pitch: 0 }));
    await page.waitForTimeout(800);
    const box = await page.locator('#map').boundingBox();
    const pt = await page.evaluate(() => { const p = window.__yokoze.map.project([139.09813, 35.98475]); return [p.x, p.y]; });
    await page.mouse.click(box.x + pt[0], box.y + pt[1]);
    await page.waitForTimeout(300);
    const insp = await page.textContent('#inspect-body');
    check(ctxName, 'inspect shows elevation + climate', /標高約?/.test(insp.replace(/\s/g, '')) && insp.includes('℃'), insp.replace(/\s+/g, ' ').slice(0, 120));
    await page.click('#drop-here');
    await page.waitForTimeout(3200);
    const sum = await page.textContent('#drop-summary');
    check(ctxName, 'raindrop reaches 横瀬川 and Tokyo Bay', sum.includes('横瀬川') && sum.includes('東京湾'), sum.replace(/\s+/g, ' ').slice(0, 110));

    // 雨の旅
    await page.click('[data-mode-btn=journey]');
    for (let i = 0; i < journey.length; i++) {
      await page.click(`[data-step="${i}"]`);
      await page.waitForTimeout(400);
      const t = await page.textContent('#journey-title');
      if (t !== journey[i].title) check(ctxName, `journey chapter ${i + 1}`, false, t);
    }
    await page.click('[data-step="1"]');
    await page.waitForTimeout(4800);
    const jd = await page.evaluate(() => window.__yokoze.state.dropFeatures.length);
    check(ctxName, `journey: all ${journey.length} chapters render; chapter 2 draws raindrop`, jd === 1, jd);

    // クイズ: 1回目は全問正解、2回目は1問目を誤答
    await page.click('[data-mode-btn=quiz]');
    for (const q of quiz) {
      await page.click(`.quiz-choices button[data-k="${q.answer}"]`);
      const v = await page.textContent('.verdict');
      if (v !== '正解') check(ctxName, `quiz ${q.id}`, false, v);
      await page.click('#quiz-next');
    }
    const res = await page.textContent('.quiz-prompt');
    check(ctxName, 'quiz all correct → full score', res.includes(`${quiz.length}問中 ${quiz.length}問`), res);
    await page.click('#quiz-retry');
    await page.click(`.quiz-choices button[data-k="${(quiz[0].answer + 1) % quiz[0].choices.length}"]`);
    const v2 = await page.textContent('.verdict');
    check(ctxName, 'quiz wrong answer → 不正解 + correct answer shown', v2.startsWith('不正解') && v2.includes(quiz[0].choices[quiz[0].answer]), v2);

    // 出典ダイアログ
    await page.click('#about-btn');
    const n = await page.locator('#about-sources li').count();
    check(ctxName, 'sources dialog lists sources', n >= 6, n);
    await page.click('#about-close');

    const serious = errors.filter((e) => !/cyberjapandata/.test(e));
    check(ctxName, 'no console/page errors', serious.length === 0, serious.slice(0, 3).join(' | '));
    await ctx.close();
  }
}
await browser.close();
writeFileSync('docs/test-results.json', JSON.stringify({ date: new Date().toISOString(), base, failed, results }, null, 1));
console.log(failed ? `${failed} FAILED` : 'ALL PASSED');
process.exit(failed ? 1 : 0);
