import test from 'node:test';
import assert from 'node:assert/strict';

import { createInitialState, setState } from '../js/state/store.js';
import { calculateMonthProjection, getExecutiveMods } from '../js/engine/projection.js';
import { adjustExecutiveLoyalty, processMonthlyExecutives } from '../js/engine/executives.js';
import { DECISION_EVENTS } from '../js/data/decisions.js';
import { dismissStaff, executeWelfare, expandBeds, borrowLoan, repayLoanExtra } from '../js/actions/actions.js';

test('役員常時バフ：事務長（経費-5%/-2%/0%）＆看護部長（離職率-20%/0%/+15%）', () => {
  const s = createInitialState('suburb_aging', true, 'private', true);
  let mods = getExecutiveMods(s);
  assert.equal(mods.adminExpenseDiscountRate, 0.05);
  assert.equal(mods.nursingTurnoverMult, 0.80);
  const pNorm = calculateMonthProjection(s);
  assert.ok(pNorm.adminExpenseSaving > 0);

  s.executives.admin.loyalty = 25;
  s.executives.nursing.loyalty = 25;
  mods = getExecutiveMods(s);
  assert.equal(mods.adminExpenseDiscountRate, 0.02);
  assert.equal(mods.nursingTurnoverMult, 1.00);
  const pWarn = calculateMonthProjection(s);
  assert.ok(pWarn.bedAndFixedCost > pNorm.bedAndFixedCost);

  s.executives.admin.loyalty = 5;
  s.executives.nursing.loyalty = 5;
  mods = getExecutiveMods(s);
  assert.equal(mods.adminExpenseDiscountRate, 0);
  assert.equal(mods.nursingTurnoverMult, 1.15);
  const pRamp = calculateMonthProjection(s);
  assert.equal(pRamp.adminExpenseSaving, 0);
  assert.ok(pRamp.bedAndFixedCost > pWarn.bedAndFixedCost);
});

test('即時トリガー：退職勧奨(-6)・福利厚生(+5)・人員不足増床(-8)・繰上返済(+4)', () => {
  const s = createInitialState('suburb_aging', true, 'private', true);
  s.cash = 5000;
  setState(s);

  dismissStaff('admin');
  assert.equal(s.executives.nursing.loyalty, 64);

  executeWelfare();
  assert.equal(s.executives.nursing.loyalty, 69);

  s.staff.nurse = 18;
  expandBeds();
  assert.equal(s.executives.nursing.loyalty, 61);

  borrowLoan(1000);
  const before = s.executives.admin.loyalty;
  repayLoanExtra(1000);
  assert.equal(s.executives.admin.loyalty, before + 4);
});

test('予兆ポップアップ（<=30で1回のみ発火・>=35回復でリセット）', () => {
  const s = createInitialState('suburb_aging', true, 'private', true);
  s.executives.admin.loyalty = 32;
  s.deficitStreak = 1;
  s.staff.doctor = 12;
  setState(s);

  const proj = calculateMonthProjection(s);
  assert.ok(proj.operatingProfit < 0);

  const out1 = processMonthlyExecutives(proj, [], '1年目 4月');
  assert.equal(out1.alerts.filter((a) => a.execId === 'admin' && a.kind === 'warning').length, 1);
  assert.equal(s.executives.admin.warned, true);

  const out2 = processMonthlyExecutives(proj, [], '1年目 5月');
  assert.equal(out2.alerts.filter((a) => a.execId === 'admin' && a.kind === 'warning').length, 0);

  adjustExecutiveLoyalty('admin', 20, '収支改善');
  assert.equal(s.executives.admin.warned, false);
});

test('事務長暴走（<=10で現金増・疲労+12・質-4・抗議退職・忠誠25＆CD3）', () => {
  const s = createInitialState('suburb_aging', true, 'private', true);
  s.executives.admin.loyalty = 12;
  s.deficitStreak = 2;
  s.staff.doctor = 12;
  const cashBefore = s.cash;
  const staffBefore = s.staff.nurse + s.staff.therapist + s.staff.admin;
  setState(s);

  const proj = calculateMonthProjection(s);
  const out = processMonthlyExecutives(proj, [], '1年目 6月');
  assert.ok(out.alerts.some((a) => a.execId === 'admin' && a.kind === 'rampage'));
  assert.ok(out.extraInflow >= 250);
  assert.equal(s.cash, cashBefore + out.extraInflow);
  assert.ok(s.staff.nurse + s.staff.therapist + s.staff.admin < staffBefore);
  assert.equal(s.executives.admin.loyalty, 25);
  assert.equal(s.executives.admin.rampageCooldown, 3);
});

test('看護部長暴走ルートA（独断受入制限 72%）とルートB（紹介会社緊急発注 -450万＆看護師+2）', () => {
  // ルートA：余裕あり＋高疲労
  const sA = createInitialState('suburb_aging', true, 'private', true);
  sA.policy = 'aggressive';
  sA.staff.nurse = 35;
  sA.fatigue = 82;
  sA.executives.nursing.loyalty = 12;
  setState(sA);

  const outA = processMonthlyExecutives(calculateMonthProjection(sA), [], '1年目 7月');
  assert.ok(outA.alerts.some((a) => a.execId === 'nursing' && a.kind === 'rampage'));
  const projAfterA = calculateMonthProjection(sA);
  assert.equal(projAfterA.execOccCap, 0.72);
  assert.ok(projAfterA.actualRate <= 0.7201);

  // ルートB：基準ギリギリ＋現金500万以上
  const sB = createInitialState('suburb_aging', true, 'private', true);
  sB.cash = 1500;
  sB.staff.nurse = 17;
  sB.fatigue = 82;
  sB.executives.nursing.loyalty = 12;
  setState(sB);

  const projB = calculateMonthProjection(sB);
  assert.ok(projB.nurseMargin <= 1);
  const outB = processMonthlyExecutives(projB, [], '1年目 8月');
  assert.ok(outB.alerts.some((a) => a.execId === 'nursing' && a.kind === 'rampage'));
  assert.equal(outB.extraOutflow, 450);
  assert.equal(sB.cash, 1050);
  assert.equal(sB.staff.nurse, 19);
});

test('役員意見対立イベント4種の二択適用（+10 / -10）', () => {
  const conflicts = DECISION_EVENTS.filter((e) => e.isExecutiveConflict);
  assert.equal(conflicts.length, 4);

  for (const ev of conflicts) {
    assert.equal(ev.options.length, 2);

    const sA = createInitialState('suburb_aging', true, 'private', true);
    sA.cash = 3000;
    setState(sA);
    ev.options[0].apply(sA);
    assert.equal(sA.executives.admin.loyalty, 80, `${ev.id} 案A 事務長`);
    assert.equal(sA.executives.nursing.loyalty, 60, `${ev.id} 案A 看護部長`);

    const sB = createInitialState('suburb_aging', true, 'private', true);
    sB.cash = 3000;
    setState(sB);
    ev.options[1].apply(sB);
    assert.equal(sB.executives.nursing.loyalty, 80, `${ev.id} 案B 看護部長`);
    assert.equal(sB.executives.admin.loyalty, 60, `${ev.id} 案B 事務長`);
  }
});
