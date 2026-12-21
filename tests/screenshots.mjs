// A/B と最終版を PC・スマートフォンの画面サイズで撮影する（docs/screenshots/）。
// 使い方: npm run serve (別ターミナル) → node tests/screenshots.mjs [baseURL]
import { chromium } from 'playwright';
const base = process.argv[2] || 'http://localhost:8080/';
const pages = process.env.PAGES ? process.env.PAGES.split(',') : ['variants/a.html', 'variants/b.html', 'index.html'];
const sizes = { pc: { width: 1440, height: 900 }, sp: { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } };
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
for (const p of pages) {
  for (const [sz, vp] of Object.entries(sizes)) {
    const { isMobile, hasTouch, deviceScaleFactor, ...viewport } = vp;
    const ctx = await browser.newContext({ viewport, isMobile, hasTouch, deviceScaleFactor: deviceScaleFactor || 1 });
    const page = await ctx.newPage();
    const name = p.replace(/\W+/g, '_').replace('_html', '');
    for (const mode of ['explore', 'journey', 'quiz']) {
      await page.goto(`${base}${p}?mode=${mode}`);
      await page.waitForFunction(() => document.body.classList.contains('ready'), null, { timeout: 30000 });
      if (mode === 'journey') await page.click('[data-step="1"]');
      if (mode === 'explore') {
        const box = await page.locator('#map').boundingBox();
        await page.mouse.click(box.x + box.width * 0.6, box.y + box.height * 0.45);
      }
      await page.waitForFunction(() => window.__yokoze?.map?.loaded(), null, { timeout: 30000 }).catch(() => {});
      await page.waitForTimeout(4500);
      await page.screenshot({ path: `docs/screenshots/${name}_${sz}_${mode}.png` });
      console.log('shot', name, sz, mode);
    }
    await ctx.close();
  }
}
await browser.close();
