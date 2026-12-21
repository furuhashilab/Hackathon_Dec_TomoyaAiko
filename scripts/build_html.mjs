// templates/shell.html から各ページを生成する（同じ機能・同じデータで見た目だけを変える）
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const shell = readFileSync('templates/shell.html', 'utf8');
const pages = [
  { out: 'index.html', base: './', css: 'final', variant: 'final', mode: 'explore', title: 'YOKOZE — 雨のゆくえ', footer: '' },
  { out: 'variants/a.html', base: '../', css: 'variant-a', variant: 'a', mode: 'explore', title: 'Variant A: Scientific Atlas — YOKOZE', footer: '<a href="../compare.html">A/B比較へ</a>' },
  { out: 'variants/b.html', base: '../', css: 'variant-b', variant: 'b', mode: 'journey', title: 'Variant B: Immersive Journey — YOKOZE', footer: '<a href="../compare.html">A/B比較へ</a>' },
];
mkdirSync('variants', { recursive: true });
for (const p of pages) {
  const html = shell.replaceAll('{{BASE}}', p.base).replaceAll('{{CSS}}', p.css).replaceAll('{{VARIANT}}', p.variant)
    .replaceAll('{{DEFAULT_MODE}}', p.mode).replaceAll('{{TITLE}}', p.title).replaceAll('{{EXTRA_FOOTER}}', p.footer);
  writeFileSync(p.out, html);
  console.log('wrote', p.out);
}
