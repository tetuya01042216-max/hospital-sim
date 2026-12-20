import test from 'node:test';
import assert from 'node:assert/strict';

import { createInitialState, setState } from '../js/state/store.js';
import {
  calculateMonthProjection,
  getAnnualSubsidyEstimate,
  getPublicPolicyCost,
  getSalaryMultiplier
} from '../js/engine/projection.js';
import { calculateWhatIfSimulation } from '../js/engine/simulator.js';
import { applyPrivateDepreciationBonus } from '../js/engine/pending.js';
import { executeMonthSettlement } from '../js/engine/settlement.js';

test('公立モード：不採算義務コストと独法化による半減・給与割増緩和', () => {
  const s = createInitialState('suburb_aging', true, 'public', true);
  assert.equal(s.publicTrust, 50);
  assert.equal(s.facilities.er, true);

  const policyBefore = getPublicPolicyCost(s, s.beds);
  const salaryMultBefore = getSalaryMultiplier(s);
  assert.equal(policyBefore, 50 * 6 + 110); // 410万（50床×6万 + 救急待機110万）
  assert.equal(salaryMultBefore, 1.12);

  // 独法化後は不採算コスト半減（410万 → 205万）＆給与割増緩和
  s.publicIndepCorp = true;
  const policyAfter = getPublicPolicyCost(s, s.beds);
  const salaryMultAfter = getSalaryMultiplier(s);
  assert.equal(policyAfter, Math.round(policyBefore / 2));
  assert.ok(salaryMultAfter < salaryMultBefore);
});

test('公立モード：3月繰入金の赤字70%補填（上限3,000万）と黒字時インフレ抑制', () => {
  const s = createInitialState('suburb_aging', true, 'public', true);
  // 実質黒字時は基礎交付1,000万のみ
  assert.equal(getAnnualSubsidyEstimate(s, 500), 1000);
  // 赤字-2,000万時は基礎1,000万 + 1,400万 = 2,400万
  assert.equal(getAnnualSubsidyEstimate(s, -2000), 2400);
  // 大幅赤字-10,000万時は補填上限3,000万でキャップ → 4,000万
  assert.equal(getAnnualSubsidyEstimate(s, -10000), 4000);
});

test('民間モード：設備投資35%特別償却と9月14%中間／3月28%確定の年2回納税', () => {
  const s = createInitialState('suburb_aging', true, 'private', true);
  s.cash = 5000;
  s.month = 9;
  s.fiscalYearOperatingProfit = 2000;
  setState(s);

  // 1,000万の投資で350万の特別償却控除
  applyPrivateDepreciationBonus(1000);
  assert.equal(s.taxDeductionBonus, 350);

  const projSep = calculateMonthProjection(s);
  assert.equal(projSep.nextTaxMonth, 9);
  const expectedSepTax = Math.round(Math.max(0, 2000 + projSep.operatingProfit - 350) * 0.14);
  assert.equal(projSep.estimatedNextTax, expectedSepTax);

  // 9月決算実行で中間納付額が記録される
  executeMonthSettlement(null);
  assert.equal(s.fiscalYearInterimTaxPaid, expectedSepTax);
});

test('看護基準の昇格1ヶ月タイムラグと行政指導ペナルティ', () => {
  const s = createInitialState('suburb_aging', true, 'private', true);
  s.activeNurseTierId = '10';
  s.staff.nurse = 30;
  s.staff.therapist = 10; // 在院日数を16日以下へ短縮
  setState(s);

  const proj = calculateMonthProjection(s);
  assert.equal(proj.qualifiedTier.id, '7');
  assert.equal(proj.tier.id, '10', '昇格は当月には即時適用されない');
  assert.equal(proj.pendingUpgradeTier?.id, '7', '翌月昇格予定として検知される');

  // 決算後に翌月適用へ更新される
  executeMonthSettlement(null);
  assert.equal(s.activeNurseTierId, '7');
});

test('What-If シミュレーター整合性（現在値条件で収益・人件費・固定費が有限かつ一貫）', () => {
  for (const mode of ['private', 'public']) {
    const s = createInitialState('suburb_aging', true, mode, true);
    setState(s);
    const proj = calculateMonthProjection(s);
    const simSame = calculateWhatIfSimulation(s, proj, {
      targetBeds: s.beds,
      targetOccRate: proj.actualRate,
      targetTierId: proj.tier.id
    });
    assert.equal(simSame.addBeds, 0);
    assert.equal(simSame.revenueDelta, 0);
    assert.equal(simSame.monthlyProfitImpact, 0);
    assert.ok(Number.isFinite(simSame.initialCashNeeded));

    const simPlus50 = calculateWhatIfSimulation(s, proj, {
      targetBeds: s.beds + 50,
      targetOccRate: 0.80,
      targetTierId: '7'
    });
    assert.equal(simPlus50.addBeds, 50);
    assert.ok(simPlus50.minRequired > simSame.minRequired);
    assert.ok(simPlus50.initialCashNeeded > 0);
  }
});
