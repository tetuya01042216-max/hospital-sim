import test from 'node:test';
import assert from 'node:assert/strict';

import { STORAGE_KEY, SCHEMA_VERSION } from '../js/data/master.js';
import {
  createInitialState,
  sanitizeState,
  setState,
  getState,
  getActiveSlotId,
  initStore,
  saveState,
  listSaveSlots,
  switchSaveSlot,
  deleteSaveSlot,
  exportSaveCode,
  exportSaveJson,
  parseSaveData,
  importSaveData
} from '../js/state/store.js';
import { calculateMonthProjection } from '../js/engine/projection.js';
import { executeMonthSettlement } from '../js/engine/settlement.js';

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

test('セーブ引き継ぎコード（HSIM1:）とJSONファイルの書き出し・復元が完全往復できること', () => {
  const original = createInitialState('metro_battle', true, 'public', true);
  original.turn = 14;
  original.year = 2;
  original.month = 5;
  original.beds = 100;
  original.wardUnits = { general: 6, ortho: 2, stroke: 0, community: 2 };
  original.cash = 4321;
  original.executives.admin.loyalty = 42;
  original.executives.nursing.loyalty = 88;
  original.logs.unshift({ monthLabel: '2年目 5月', type: 'good', text: '日本語ログの保持確認テスト' });

  // 1) HSIM1: コード往復
  const code = exportSaveCode(original);
  assert.ok(code.startsWith('HSIM1:'));
  const parsedFromCode = parseSaveData(`  ${code}\n`);
  assert.equal(parsedFromCode.ok, true);
  assert.equal(parsedFromCode.state.hospitalMode, 'public');
  assert.equal(parsedFromCode.state.beds, 100);
  assert.equal(parsedFromCode.state.cash, 4321);
  assert.equal(parsedFromCode.state.executives.admin.loyalty, 42);
  assert.equal(parsedFromCode.state.executives.nursing.loyalty, 88);
  assert.equal(parsedFromCode.state.logs[0].text, '日本語ログの保持確認テスト');

  // 2) 生JSON往復＋実stateへのインポート反映
  const jsonStr = exportSaveJson(original);
  setState(createInitialState('suburb_aging', true, 'private', true));
  const imported = importSaveData(jsonStr);
  assert.equal(imported.ok, true);
  assert.equal(getState().beds, 100);
  assert.equal(getState().cash, 4321);
  assert.equal(getState().hospitalMode, 'public');
});

test('不正なセーブコード・破損JSONは拒否され、現在のstateを破壊しないこと', () => {
  const safe = createInitialState('suburb_aging', true, 'private', true);
  safe.cash = 9876;
  setState(safe);

  for (const bad of ['', '   ', 'INVALID_PREFIX', 'HSIM1:!!!not-base64!!!', '{"hello":"world"}', '{broken json']) {
    const res = importSaveData(bad);
    assert.equal(res.ok, false, `不正入力が通ってしまいました: ${bad}`);
    assert.ok(typeof res.error === 'string' && res.error.length > 0);
  }
  assert.equal(getState().cash, 9876, '不正インポート試行後に既存stateが書き換わっています');
});

function withMockStorage(fn) {
  const map = new Map();
  const prevWindow = globalThis.window;
  globalThis.window = {
    localStorage: {
      getItem: (k) => (map.has(k) ? map.get(k) : null),
      setItem: (k, v) => { map.set(k, String(v)); },
      removeItem: (k) => { map.delete(k); },
      clear: () => { map.clear(); }
    }
  };
  try {
    fn(map);
  } finally {
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
  }
}

test('3スロット制：既存単一セーブデータ（hospital_sim_mvp_v1）が初回起動時にスロット1へ無損失移行されること', () => {
  withMockStorage((storage) => {
    const legacySingle = createInitialState('metro_battle', true, 'private', true);
    legacySingle.turn = 9;
    legacySingle.year = 1;
    legacySingle.month = 12;
    legacySingle.beds = 80;
    legacySingle.wardUnits = { general: 6, ortho: 2, stroke: 0, community: 0 };
    legacySingle.cash = 3456;
    storage.set(STORAGE_KEY, JSON.stringify(legacySingle));

    const loaded = initStore();
    assert.equal(getActiveSlotId(), 1);
    assert.equal(loaded.beds, 80);
    assert.equal(loaded.cash, 3456);

    const slots = listSaveSlots();
    assert.equal(slots[0].empty, false);
    assert.equal(slots[0].summary.beds, 80);
    assert.equal(slots[1].empty, true);
    assert.equal(slots[2].empty, true);

    // スロット1を削除した後、旧単一キーから意図せず復活しないこと
    deleteSaveSlot(1);
    const slotsAfterDel = listSaveSlots();
    assert.equal(slotsAfterDel[0].empty, true);
  });
});

test('3スロット制：独立保存・切替・現在スロットへの月次自動セーブが正しく機能すること', () => {
  withMockStorage(() => {
    initStore();

    // スロット1：民間病院（60床）を保存
    switchSaveSlot(1);
    const s1 = createInitialState('suburb_aging', true, 'private', true);
    s1.beds = 60;
    s1.wardUnits = { general: 6, ortho: 0, stroke: 0, community: 0 };
    s1.cash = 5000;
    setState(s1);
    saveState();

    // スロット2：公立病院（50床）へ切替＆保存
    const sw2 = switchSaveSlot(2);
    assert.equal(sw2.isNew, true);
    assert.equal(getActiveSlotId(), 2);
    const s2 = createInitialState('rural_aging', true, 'public', true);
    s2.cash = 4000;
    setState(s2);
    saveState();

    // スロット2で1ヶ月決算 → スロット2のみターンが2へ進み自動セーブされる（スロット1は1のまま無傷）
    executeMonthSettlement(null);
    assert.equal(getActiveSlotId(), 2);
    assert.equal(getState().turn, 2);

    const slots = listSaveSlots();
    assert.equal(slots[0].empty, false);
    assert.equal(slots[0].summary.hospitalMode, 'private');
    assert.equal(slots[0].summary.turn, 1);
    assert.equal(slots[0].summary.beds, 60);

    assert.equal(slots[1].empty, false);
    assert.equal(slots[1].summary.hospitalMode, 'public');
    assert.equal(slots[1].summary.turn, 2);

    assert.equal(slots[2].empty, true);

    // スロット1へ戻すと民間病院（60床・turn 1）が正確に復元される
    const back1 = switchSaveSlot(1);
    assert.equal(back1.isNew, false);
    assert.equal(getState().hospitalMode, 'private');
    assert.equal(getState().beds, 60);
    assert.equal(getState().turn, 1);
  });
});

test('3スロット制：引き継ぎコードを任意スロット（スロット3）へ指定インポートできること', () => {
  withMockStorage(() => {
    initStore();

    // スロット1に既存データを作成
    switchSaveSlot(1);
    const s1 = createInitialState('suburb_aging', true, 'private', true);
    s1.cash = 2222;
    setState(s1);
    saveState();

    // 別データ（公立・100床）の引き継ぎコードを生成してスロット3へ復元
    const ext = createInitialState('metro_battle', true, 'public', true);
    ext.beds = 100;
    ext.wardUnits = { general: 6, ortho: 2, stroke: 0, community: 2 };
    ext.cash = 7777;
    const code = exportSaveCode(ext);

    const imp = importSaveData(code, 3, { switchToTarget: true });
    assert.equal(imp.ok, true);
    assert.equal(imp.slotId, 3);
    assert.equal(getActiveSlotId(), 3);
    assert.equal(getState().beds, 100);
    assert.equal(getState().cash, 7777);

    // スロット1は無傷、スロット2は空き、スロット3に復元済み
    const slots = listSaveSlots();
    assert.equal(slots[0].empty, false);
    assert.equal(slots[0].summary.cash, 2222);
    assert.equal(slots[1].empty, true);
    assert.equal(slots[2].empty, false);
    assert.equal(slots[2].summary.beds, 100);
    assert.equal(slots[2].summary.cash, 7777);
  });
});
