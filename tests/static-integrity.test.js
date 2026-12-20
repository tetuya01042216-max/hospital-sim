import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DECISION_EVENTS } from '../js/data/decisions.js';
import { TERM_GLOSSARY, DECISION_GLOSSARY } from '../js/data/glossary.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');

function walkJsFiles(dir) {
  let out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) out = out.concat(walkJsFiles(p));
    else if (ent.name.endsWith('.js')) out.push(p);
  }
  return out.sort();
}

const jsFiles = walkJsFiles(path.join(ROOT, 'js'));
const allJsCode = jsFiles.map((f) => fs.readFileSync(f, 'utf8')).join('\n');

test('絵文字ゼロチェック（index.html / style.css / js/**/*.js）', () => {
  const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/u;
  const targets = [
    ['index.html', html],
    ['style.css', css],
    ...jsFiles.map((f) => [path.relative(ROOT, f), fs.readFileSync(f, 'utf8')])
  ];
  for (const [name, content] of targets) {
    const m = content.match(emojiRe);
    assert.equal(m, null, `${name} に絵文字が混入しています: ${m && m[0]}`);
  }
});

test('SVGシンボル参照の整合性（全 use href / icon 参照が index.html に定義済み）', () => {
  const defined = new Set([...html.matchAll(/<symbol\s+id="([^"]+)"/g)].map((m) => m[1]));
  const usedHtml = [...html.matchAll(/href="#(ic-[^"]+)"/g)].map((m) => m[1]);
  const usedJs = [...allJsCode.matchAll(/href="#(ic-[^"]+)"/g)].map((m) => m[1]);
  const usedExecIcons = [...allJsCode.matchAll(/icon:\s*'(ic-[^']+)'/g)].map((m) => m[1]);
  const allUsed = new Set([...usedHtml, ...usedJs, ...usedExecIcons]);
  assert.ok(allUsed.size > 0);
  for (const id of allUsed) {
    assert.ok(defined.has(id), `SVGシンボル #${id} が index.html に未定義です`);
  }
});

test('主要DOM ID参照と用語辞書・決裁補足メモの網羅性', () => {
  assert.ok(html.includes('<script type="module" src="./js/main.js"></script>'), 'index.html が ES Modules を読み込んでいません');
  assert.ok(html.includes('id="exec-strip"'), 'index.html に #exec-strip がありません');
  assert.ok(html.includes('経営企画室 参謀所見'), '参謀カードのヘッダー表記が不足しています');

  assert.ok(DECISION_EVENTS.length >= 24, `DECISION_EVENTS が24件未満です: ${DECISION_EVENTS.length}`);
  for (const ev of DECISION_EVENTS) {
    assert.ok(DECISION_GLOSSARY[ev.id], `DECISION_GLOSSARY に ${ev.id} が欠落しています`);
  }

  const htmlTerms = [...html.matchAll(/data-term="([^"]+)"/g)].map((m) => m[1]);
  const jsTerms = [...allJsCode.matchAll(/data-term="([^"]+)"/g)].map((m) => m[1]);
  for (const term of new Set([...htmlTerms, ...jsTerms])) {
    assert.ok(TERM_GLOSSARY[term], `TERM_GLOSSARY に ${term} が欠落しています`);
  }
  assert.ok(TERM_GLOSSARY.executives, 'TERM_GLOSSARY.executives が欠落しています');
});

test('ES Modules 依存グラフに循環参照が存在しないこと', () => {
  const graph = new Map();
  for (const f of jsFiles) {
    const code = fs.readFileSync(f, 'utf8');
    const deps = [];
    for (const m of code.matchAll(/import\s+[\s\S]*?from\s*'([^']+)'/g)) {
      deps.push(path.relative(ROOT, path.resolve(path.dirname(f), m[1])));
    }
    graph.set(path.relative(ROOT, f), deps);
  }
  const visited = new Set();
  const stack = new Set();
  const cycles = [];
  function dfs(node, trail) {
    if (stack.has(node)) {
      cycles.push([...trail, node].join(' -> '));
      return;
    }
    if (visited.has(node)) return;
    visited.add(node);
    stack.add(node);
    for (const dep of graph.get(node) || []) dfs(dep, [...trail, node]);
    stack.delete(node);
  }
  for (const node of graph.keys()) dfs(node, []);
  assert.deepEqual(cycles, [], `循環依存を検出しました: ${cycles.join('; ')}`);
});

test('PWA資産の整合性（manifest.json / sw.js / PNG・SVGアイコン）', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, './index.html');
  assert.ok(Array.isArray(manifest.icons) && manifest.icons.length >= 3);
  for (const icon of manifest.icons) {
    const iconPath = path.join(ROOT, icon.src.replace(/^\.\//, ''));
    assert.ok(fs.existsSync(iconPath), `manifestアイコンが存在しません: ${icon.src}`);
  }
  assert.ok(fs.existsSync(path.join(ROOT, 'apple-touch-icon.png')), 'apple-touch-icon.png が存在しません');
  assert.ok(fs.existsSync(path.join(ROOT, 'sw.js')), 'sw.js が存在しません');
  assert.ok(html.includes('./apple-touch-icon.png'), 'index.html に apple-touch-icon.png 指定がありません');
});
