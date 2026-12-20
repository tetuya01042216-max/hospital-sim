import test from 'node:test';
import assert from 'node:assert/strict';

import { SCHEMA_VERSION } from '../js/data/master.js';
import { createInitialState, sanitizeState } from '../js/state/store.js';
import { calculateMonthProjection } from '../js/engine/projection.js';

test('SCHEMA_VERSION は 5 を維持していること', () => {
  assert.equal(SCHEMA_VERSION, 5);
  const init = createInitialState();
  assert.equal(init.schemaVersion, 5);
  assert.equal(init.executives.admin.loyalty, 70);
  assert.equal(init.executives.nursing.loyalty, 70);
});

test('旧v1セーブデータ（初期MVP）の無損失マイグレーションとNaNゼロ保証', () => {
  const legacyV1 = {
    turn: 10,
    year: 2,
    month: 1,
    beds: 60,
    cash: 1800,
    receivables: [4100, 4200],
    loans: [{ remaining: 1000, monthlyPrincipal: 28 }],
    staff: { doctor: 5, nurse: 26, therapist: 4, admin: 5 },
    policy: 'standard',
    quality: 62,
    fatigue: 34,
    history: [{ turn: 9, tierId: '10' }]
  };
  const migrated = sanitizeState(legacyV1);
  assert.equal(migrated.schemaVersion, 5);
  assert.equal(migrated.hospitalMode, 'private');
  assert.equal(migrated.beds, 60);
  assert.equal(migrated.wardUnits.general, 6);
  assert.equal(migrated.executives.admin.loyalty, 70);
  assert.equal(migrated.executives.nursing.loyalty, 70);

  const proj = calculateMonthProjection(migrated);
  assert.ok(Number.isFinite(proj.totalRevenue), 'totalRevenue が NaN');
  assert.ok(Number.isFinite(proj.operatingProfit), 'operatingProfit が NaN');
  assert.ok(Number.isFinite(proj.projectedEndCash), 'projectedEndCash が NaN');
});

test('旧v4セーブデータ（STEP 3 Part B 民間・公立）のv5互換補完', () => {
  for (const mode of ['private', 'public']) {
    const legacyV4 = {
      schemaVersion: 4,
      hospitalMode: mode,
      modeSelected: true,
      regionId: 'metro_battle',
      regionSelected: true,
      briefingSeen: true,
      turn: 18,
      year: 2,
      month: 9,
      beds: 120,
      wardUnits: { general: 6, ortho: 3, stroke: 1, community: 2 },
      cash: 4500,
      receivables: [8200, 8400],
      loans: [],
      staff: { doctor: 10, nurse: 58, therapist: 10, admin: 11 },
      policy: 'standard',
      quality: 74,
      fatigue: 38,
      publicTrust: 58,
      fiscalYearOperatingProfit: 1200,
      history: [{ turn: 17, tierId: '7' }]
    };
    const migrated = sanitizeState(legacyV4);
    assert.equal(migrated.schemaVersion, 5);
    assert.equal(migrated.hospitalMode, mode);
    assert.equal(migrated.executives.admin.loyalty, 70);
    assert.equal(migrated.executives.nursing.loyalty, 70);
    assert.equal(migrated.deficitStreak, 0);

    const proj = calculateMonthProjection(migrated);
    assert.ok(Number.isFinite(proj.operatingProfit), `${mode}: operatingProfit が NaN`);
    assert.ok(Number.isFinite(proj.bedAndFixedCost), `${mode}: bedAndFixedCost が NaN`);
  }
});

test('破損・極端値を含むセーブデータでも sanitizeState が安全に修復すること', () => {
  const broken = {
    schemaVersion: 5,
    hospitalMode: 'invalid_mode',
    beds: NaN,
    cash: Infinity,
    receivables: [null, -500],
    loans: [{ remaining: -100 }, { remaining: 500 }],
    staff: { doctor: -5, nurse: 0, therapist: -1, admin: NaN },
    policy: 'unknown',
    regionId: 'unknown_region',
    quality: 999,
    fatigue: -50,
    executives: {
      admin: { loyalty: 999, rampageCooldown: -3 },
      nursing: { loyalty: -10, rampageCooldown: NaN }
    }
  };
  const fixed = sanitizeState(broken);
  assert.equal(fixed.hospitalMode, 'private');
  assert.equal(fixed.beds, 50);
  assert.ok(Number.isFinite(fixed.cash));
  assert.equal(fixed.staff.doctor, 1);
  assert.equal(fixed.staff.nurse, 5);
  assert.equal(fixed.quality, 100);
  assert.equal(fixed.fatigue, 0);
  assert.equal(fixed.executives.admin.loyalty, 100);
  assert.equal(fixed.executives.nursing.loyalty, 0);
  assert.equal(fixed.executives.nursing.status, 'rampage');

  const proj = calculateMonthProjection(fixed);
  assert.ok(Number.isFinite(proj.operatingProfit));
  assert.ok(Number.isFinite(proj.projectedEndCash));
});
