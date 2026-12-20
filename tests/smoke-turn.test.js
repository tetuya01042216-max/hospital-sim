import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createInitialState, setState, getState, registerUiHooks } from '../js/state/store.js';
import { calculateMonthProjection } from '../js/engine/projection.js';
import { executeMonthSettlement } from '../js/engine/settlement.js';
import { renderHeader, renderHomeTab, renderBottomBar } from '../js/ui/render-home.js';
import { renderStaffTab } from '../js/ui/render-staff.js';
import { renderInvestTab } from '../js/ui/render-invest.js';
import { renderFinanceTab } from '../js/ui/render-finance.js';
import { openExecutiveSheet } from '../js/ui/modal-core.js';
import { showMonthlyReportModal } from '../js/ui/modals-flow.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

function setupFakeDom() {
  const elements = new Map();
  const makeEl = (id = '') => {
    const listeners = {};
    const el = {
      id,
      innerHTML: '',
      textContent: '',
      className: '',
      value: '',
      disabled: false,
      scrollTop: 0,
      style: {},
      dataset: {},
      classList: {
        _set: new Set(),
        add(...cs) { cs.forEach((c) => this._set.add(c)); },
        remove(...cs) { cs.forEach((c) => this._set.delete(c)); },
        toggle(c, force) {
          if (force === undefined) {
            if (this._set.has(c)) this._set.delete(c);
            else this._set.add(c);
          } else if (force) this._set.add(c);
          else this._set.delete(c);
        },
        contains(c) { return this._set.has(c); }
      },
      addEventListener(type, fn) {
        if (!listeners[type]) listeners[type] = [];
        listeners[type].push(fn);
      },
      dispatchClick() {
        (listeners.click || []).forEach((fn) => fn({ target: el, currentTarget: el, stopPropagation() {}, preventDefault() {} }));
      },
      querySelectorAll() { return []; },
      querySelector() { return null; },
      closest() { return null; },
      appendChild() {},
      removeChild() {},
      remove() {}
    };
    return el;
  };

  for (const m of html.matchAll(/\sid="([^"]+)"/g)) {
    elements.set(m[1], makeEl(m[1]));
  }
  const getEl = (id) => {
    if (!elements.has(id)) elements.set(id, makeEl(id));
    return elements.get(id);
  };

  globalThis.document = {
    getElementById: getEl,
    querySelectorAll: () => [],
    querySelector: () => null,
    createElement: (tag) => makeEl(tag),
    body: { appendChild() {}, removeChild() {} },
    addEventListener() {}
  };
  return elements;
}

test('民間・公立両モードで36ヶ月連続ターン進行してもNaN・例外が発生しないこと', () => {
  registerUiHooks({
    renderAll: () => {},
    showToast: () => {},
    showStagePromotionModal: () => {},
    showChronicleSummaryModal: () => {},
    showMonthlyReportModal: () => {},
    showGameOverModal: () => {},
    showModeSelectModal: () => {},
    switchTab: () => {}
  });

  for (const mode of ['private', 'public']) {
    const s = createInitialState('suburb_aging', true, mode, true);
    s.cash = 8000; // 長期スモーク用に資金余裕を確保
    if (mode === 'public') s.publicTrust = 80;
    setState(s);

    for (let i = 0; i < 36; i++) {
      if (getState().isGameOver) break;
      executeMonthSettlement(null);
    }
    const end = getState();
    assert.ok(Number.isFinite(end.cash), `${mode}: cash が NaN`);
    assert.ok(Number.isFinite(end.cumulativeOperatingProfit), `${mode}: cumulativeOperatingProfit が NaN`);
    assert.ok(Number.isFinite(end.executives.admin.loyalty), `${mode}: 事務長忠誠が NaN`);
    assert.ok(Number.isFinite(end.executives.nursing.loyalty), `${mode}: 看護部長忠誠が NaN`);
    assert.ok(end.history.length > 0, `${mode}: 履歴が記録されていません`);
  }
});

test('全タブUI描画・役員詳細シート・月次レポート→役員警告モーダル連結のスモークテスト', () => {
  const elements = setupFakeDom();
  const s = createInitialState('suburb_aging', true, 'private', true);
  setState(s);
  const proj = calculateMonthProjection(s);

  renderHeader(proj);
  renderHomeTab(proj);
  renderStaffTab(proj);
  renderInvestTab();
  renderFinanceTab(proj);
  renderBottomBar(proj);

  assert.ok(elements.get('exec-strip').innerHTML.includes('data-exec-id="admin"'));
  assert.ok(elements.get('exec-strip').innerHTML.includes('data-exec-id="nursing"'));

  openExecutiveSheet('admin');
  assert.ok(elements.get('term-sheet-title').textContent.includes('事務長'));
  openExecutiveSheet('nursing');
  assert.ok(elements.get('term-sheet-title').textContent.includes('看護部長'));

  const dummyRecord = {
    label: '1年目 5月',
    tierLabel: proj.tier.label,
    occupancy: 80,
    alos: proj.alos,
    revenue: proj.totalRevenue,
    operatingProfit: proj.operatingProfit,
    inflow: proj.inflow,
    outflow: proj.regularOutflow,
    netCashChange: 0,
    endCash: s.cash,
    fatigue: s.fatigue,
    quality: s.quality
  };
  const alerts = [
    { execId: 'admin', kind: 'warning', title: '事務長警告', speech: 'テスト1', effects: ['影響1'] },
    { execId: 'nursing', kind: 'rampage', title: '看護部長暴走', speech: 'テスト2', effects: ['影響2'] }
  ];

  showMonthlyReportModal(dummyRecord, proj, [], null, null, false, alerts);
  assert.ok(elements.get('modal-footer').innerHTML.includes('役員からの重要報告を確認（2件）'));

  const okBtn = elements.get('modal-ok-btn');
  elements.delete('modal-ok-btn');
  okBtn.dispatchClick();
  assert.ok(elements.get('modal-title').textContent.includes('事務長'));

  const nextBtn1 = elements.get('modal-exec-alert-ok');
  elements.delete('modal-exec-alert-ok');
  nextBtn1.dispatchClick();
  assert.ok(elements.get('modal-title').textContent.includes('看護部長'));

  const nextBtn2 = elements.get('modal-exec-alert-ok');
  elements.delete('modal-exec-alert-ok');
  nextBtn2.dispatchClick();
  assert.ok(elements.get('modal-backdrop').classList.contains('hidden'));
});
