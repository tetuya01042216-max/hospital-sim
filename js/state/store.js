/* ==========================================================================
   状態管理・永続化・セーブ互換マイグレーション（SCHEMA_VERSION = 5）
   ========================================================================== */

import { clamp, toFiniteNum, formatDateLabel } from '../utils.js';
import {
  STORAGE_KEY,
  SCHEMA_VERSION,
  MAX_BEDS,
  POLICIES,
  STAFF_DEFS,
  REGIONS,
  STAR_DOCTORS,
  getHospitalStageInfo,
  getFeeRevisionDef,
  getStarDoctorDef,
  getWardUnits
} from '../data/master.js';

// UI画面状態（画面切替・シミュレーター試算条件等）
export const uiState = {
  activeTab: 'home',
  activeStaffSubTab: 'general',
  modalOnClose: null,
  advisorViewMode: 'auto',
  convertSourceUnit: 'general',
  needsMigrationNotice: false,
  simParams: {
    initialized: false,
    targetBeds: 50,
    targetOccRate: 0.80,
    targetTierId: '7'
  }
};

// 下位レイヤー（actions / settlement / store）からUIを循環参照せず呼ぶためのフック
export const uiHooks = {
  renderAll: () => {},
  showToast: () => {},
  showStagePromotionModal: () => {},
  showChronicleSummaryModal: () => {},
  showMonthlyReportModal: () => {},
  showGameOverModal: () => {},
  showModeSelectModal: () => {},
  switchTab: () => {}
};

export function registerUiHooks(hooks) {
  Object.assign(uiHooks, hooks);
}

// 3スロットセーブ管理定数
export const SAVE_SLOT_IDS = [1, 2, 3];
const SLOT_STORAGE_PREFIX = 'hospital_sim_slot_';
const ACTIVE_SLOT_KEY = 'hospital_sim_active_slot';
const SLOTS_MIGRATED_KEY = 'hospital_sim_slots_migrated';

export let activeSlotId = 1;

export function normalizeSlotId(slotId) {
  const n = Number(slotId);
  return SAVE_SLOT_IDS.includes(n) ? n : 1;
}

export function getActiveSlotId() {
  return activeSlotId;
}

export function setActiveSlotId(slotId) {
  activeSlotId = normalizeSlotId(slotId);
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(ACTIVE_SLOT_KEY, String(activeSlotId));
    } catch (e) {
      // 容量制限時は無視
    }
  }
  return activeSlotId;
}

function getStorage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch (e) {
    // ストレージアクセス不可環境
  }
  return null;
}

function getSlotKey(slotId) {
  return `${SLOT_STORAGE_PREFIX}${normalizeSlotId(slotId)}`;
}

// ゲーム進行状態（ES Modules live binding で全モジュールから参照可能）
export let state = createInitialState();

export function getState() {
  return state;
}

export function setState(nextState) {
  state = nextState;
  return state;
}

export function initStore() {
  state = loadState();
  return state;
}

export function createDefaultDecisionMods() {
  return {
    materialRateDelta: 0,
    demandDelta: 0,
    alosDelta: 0,
    fatigueMonthlyDelta: 0,
    nurseSalaryDelta: 0,
    doctorSalaryDiscountCount: 0,
    extraMonthlyRevenue: 0,
    turnoverRiskMult: 1.0,
    accidentRiskMult: 1.0,
    hireCostMult: 1.0
  };
}

export function pickInitialScoutPool(activeList) {
  const activeIds = new Set((activeList || []).map((x) => x.id));
  const available = STAR_DOCTORS.filter((d) => !activeIds.has(d.id));
  const shuffled = available.slice().sort(() => Math.random() - 0.5);
  return shuffled.slice(0, 3).map((d) => d.id);
}

export function createInitialState(regionId = 'suburb_aging', regionSelected = false, hospitalMode = 'private', modeSelected = false) {
  const isPublic = hospitalMode === 'public';
  return {
    schemaVersion: SCHEMA_VERSION,
    hospitalMode: isPublic ? 'public' : 'private',
    modeSelected,
    turn: 1, // 経過ターン（1開始）
    year: 1,
    month: 4, // 4月スタート
    regionId,
    regionSelected,
    regionalSupport: 30, // 地域支持率 0〜100%
    beds: 50,
    wardUnits: {
      general: 5,
      ortho: 0,
      stroke: 0,
      community: 0
    },
    activeNurseTierId: '10', // 届出適用中の看護基準（昇格は翌月適用）
    lowQualityStreak: 0,     // 医療の質<=15 連続月数
    adminPenaltyActive: false, // 行政指導ペナルティ状態
    cash: isPublic ? 2500 : 2000, // 万円（公立は初期運転資金やや厚め）
    receivables: isPublic ? [4400, 4400] : [3900, 3900], // [2ヶ月前分(今月入金), 1ヶ月前分(来月入金)]
    loans: [], // [{ remaining, monthlyPrincipal }]
    staff: {
      doctor: 4,
      nurse: 22,
      therapist: 3,
      admin: 5
    },
    policy: 'standard',
    quality: 55, // 0〜100
    fatigue: 25, // 0〜100
    softInvestments: {}, // 少額ソフト投資 { id: true }
    facilities: isPublic ? { er: true } : {}, // 公立モードは初期から二次救急保有（返上不可）
    decisionMods: createDefaultDecisionMods(),
    tempBuffs: [], // 時限バフ [{ id, name, monthsLeft, ... }]
    starDoctors: [], // 在籍スター医師 [{ id, dissatisfaction, monthsRemaining }]
    scoutPool: pickInitialScoutPool([]), // 今四半期のスカウト候補3名
    // STEP 3 Part A フィールド
    highestStage: 1, // 到達した最高ステージ（1〜3）
    orgFriction: 0,  // 組織ガバナンス摩擦度（100床以上で稼働、0〜100）
    govInvestments: {}, // 導入済み組織マネジメント施策
    govMeetingUsedThisMonth: false,
    tertiaryErActive: false, // 救命救急センター開設済フラグ
    maCount: 0, // 病院M&A実施回数
    activeRevision: null,   // { id, appliedYear }
    upcomingRevision: null, // { id, targetYear }（3ヶ月前予告）
    totalPatientsTreated: 0, // 累計治療・退院患者数
    // STEP 3 Part B フィールド（民間・公立モード固有）
    fiscalYearOperatingProfit: 0, // 単年度（4〜3月）累積営業利益（繰入金抜き）
    fiscalYearInterimTaxPaid: 0,  // 民間：9月中間納付済みの法人税額
    taxDeductionBonus: 0,         // 民間：当年度特別償却・節税控除額
    bankRateDiscount: 0,          // 民間：メインバンク優遇金利割引
    publicTrust: 50,              // 公立：地域信頼度（初期50・20以下で議会解任）
    publicWageDrift: 0,           // 公立：年功定期昇給の累積（+1.5%/年、上限+20%）
    publicIndepCorp: false,       // 公立：地方独立行政法人化フラグ
    publicMeritBonus: false,      // 公立：単年度実質黒字の特別功労ボーナス
    publicExtraSubsidy: 0,        // 公立：政策医療による年間追加繰入金
    realProfitYears: 0,           // 公立：繰入金なし実質黒字の達成年数
    pendingQueue: [],             // 公立：公募・議会承認待ち案件キュー
    // Ver 2.0 フィールド（院内役員システム）
    executives: {
      admin: { loyalty: 70, status: 'normal', warned: false, rampageCooldown: 0, lastReason: '就任直後・協調体制' },
      nursing: { loyalty: 70, status: 'normal', warned: false, rampageCooldown: 0, lastReason: '就任直後・協調体制' }
    },
    deficitStreak: 0,
    monthlyExecFlags: {
      understaffedExpand: false,
      harshCutCount: 0,
      welfareBoosted: false,
      repayBoosted: false
    },
    chronicle: [
      {
        turn: 1,
        dateLabel: '1年目 4月',
        tag: '就任',
        title: isPublic ? '公立病院 事業管理者就任（50床）' : '民間医療法人 理事長就任（50床）',
        detail: isPublic
          ? '二次救急を担う自治体立病院（50床・10対1）の経営を引き継ぎました。'
          : '看護基準10対1・手元現金2,000万円で地域急性期病院の経営を引き継ぎました。',
        major: true
      }
    ],
    completedDecisions: {}, // 1回限り決裁の完了フラグ
    lastDecisionId: null,
    welfareUsedThisMonth: false,
    monthlySpotSpend: 0, // 当月中の採用費・増床・設備・福利厚生・退職金
    monthlyLoanInflow: 0,
    monthlyLoanRepayExtra: 0,
    cumulativeOperatingProfit: 0,
    incidentDemandPenalty: 0, // 医療事故等による一時的集患低下（翌月適用後に減衰）
    clinicLinkBonus: 0,       // 地域クリニック連携による永続集患ボーナス
    feeRevisionMod: 1.0,      // 診療報酬改定補正係数
    milestones: {
      survival36: false,
      prestige100: false,
      stage2: false,
      stage3: false,
      conquest500: false,
      firstTier7: false
    },
    isGameOver: false,
    gameOverInfo: null,
    briefingSeen: false,
    history: [], // 確定月次レポート履歴
    logs: [
      {
        monthLabel: '1年目 4月',
        type: 'info',
        text: '地域急性期病院（50床・10対1）の院長に就任しました。診療報酬の入金は2ヶ月遅れとなるため、キャッシュフローに注意して経営を進めてください。'
      }
    ]
  };
}

export function getExecutiveStatus(loyalty) {
  const val = clamp(Math.round(Number(loyalty) || 0), 0, 100);
  if (val <= 10) return 'rampage';
  if (val <= 30) return 'warning';
  return 'normal';
}

export function ensureExecutivesState(s) {
  if (!s.executives || typeof s.executives !== 'object') {
    s.executives = {
      admin: { loyalty: 70, status: 'normal', warned: false, rampageCooldown: 0, lastReason: '協調体制' },
      nursing: { loyalty: 70, status: 'normal', warned: false, rampageCooldown: 0, lastReason: '協調体制' }
    };
  }
  for (const key of ['admin', 'nursing']) {
    if (!s.executives[key] || typeof s.executives[key] !== 'object') {
      s.executives[key] = { loyalty: 70, status: 'normal', warned: false, rampageCooldown: 0, lastReason: '協調体制' };
    }
    const ex = s.executives[key];
    ex.loyalty = clamp(Math.round(toFiniteNum(ex.loyalty, 70)), 0, 100);
    ex.status = getExecutiveStatus(ex.loyalty);
    ex.warned = Boolean(ex.warned);
    ex.rampageCooldown = Math.max(0, Math.floor(toFiniteNum(ex.rampageCooldown, 0)));
    if (typeof ex.lastReason !== 'string') ex.lastReason = '協調体制';
  }
  return s.executives;
}

export function addLog(type, text, customMonthLabel) {
  state.logs.unshift({
    monthLabel: customMonthLabel || formatDateLabel(state.year, state.month),
    type,
    text
  });
  if (state.logs.length > 40) {
    state.logs.length = 40;
  }
}

export function addChronicle(tag, title, detail, major = false, customDateLabel) {
  if (!Array.isArray(state.chronicle)) state.chronicle = [];
  state.chronicle.push({
    turn: state.turn,
    dateLabel: customDateLabel || formatDateLabel(state.year, state.month),
    tag,
    title,
    detail,
    major
  });
  if (state.chronicle.length > 60) {
    state.chronicle.shift();
  }
}

export function saveState(slotId = activeSlotId) {
  try {
    const storage = getStorage();
    if (!storage) return;
    const target = normalizeSlotId(slotId);
    storage.setItem(getSlotKey(target), JSON.stringify(state));
    storage.setItem(ACTIVE_SLOT_KEY, String(activeSlotId));
    storage.setItem(SLOTS_MIGRATED_KEY, '1');
  } catch (e) {
    // プライベートブラウジング等の容量制限時は無視
  }
}

export function sanitizeState(rawParsed) {
  const defaults = createInitialState();
  const merged = Object.assign({}, defaults, rawParsed || {});
  merged.schemaVersion = SCHEMA_VERSION;

  // 基本数値の有限チェックと範囲クランプ（NaN/破損データ防止）
  const isPubRaw = rawParsed && rawParsed.hospitalMode === 'public';
  merged.turn = Math.max(1, Math.floor(toFiniteNum(merged.turn, 1)));
  merged.year = Math.max(1, Math.floor(toFiniteNum(merged.year, 1)));
  merged.month = clamp(Math.floor(toFiniteNum(merged.month, 4)), 1, 12);
  merged.cash = Math.round(toFiniteNum(merged.cash, isPubRaw ? 2500 : defaults.cash));
  merged.quality = clamp(Math.round(toFiniteNum(merged.quality, defaults.quality)), 0, 100);
  merged.fatigue = clamp(Math.round(toFiniteNum(merged.fatigue, defaults.fatigue)), 0, 100);
  merged.regionalSupport = clamp(
    Math.round(toFiniteNum(rawParsed && rawParsed.regionalSupport, clamp(Math.round(merged.quality * 0.6), 20, 80))),
    0,
    100
  );
  merged.lowQualityStreak = Math.max(0, Math.floor(toFiniteNum(merged.lowQualityStreak, 0)));
  merged.adminPenaltyActive = Boolean(merged.adminPenaltyActive);
  merged.monthlySpotSpend = Math.max(0, Math.round(toFiniteNum(merged.monthlySpotSpend, 0)));
  merged.monthlyLoanInflow = Math.max(0, Math.round(toFiniteNum(merged.monthlyLoanInflow, 0)));
  merged.monthlyLoanRepayExtra = Math.max(0, Math.round(toFiniteNum(merged.monthlyLoanRepayExtra, 0)));
  merged.cumulativeOperatingProfit = Math.round(toFiniteNum(merged.cumulativeOperatingProfit, 0));
  merged.incidentDemandPenalty = clamp(toFiniteNum(merged.incidentDemandPenalty, 0), 0, 0.30);
  merged.clinicLinkBonus = clamp(toFiniteNum(merged.clinicLinkBonus, 0), 0, 0.15);
  merged.feeRevisionMod = clamp(toFiniteNum(merged.feeRevisionMod, 1.0), 0.80, 1.25);

  // スタッフ人員の有限化＆下限保証
  const rawStaff = (rawParsed && typeof rawParsed.staff === 'object' && rawParsed.staff) ? rawParsed.staff : {};
  merged.staff = {
    doctor: Math.max(STAFF_DEFS.doctor.minCount, Math.floor(toFiniteNum(rawStaff.doctor, defaults.staff.doctor))),
    nurse: Math.max(STAFF_DEFS.nurse.minCount, Math.floor(toFiniteNum(rawStaff.nurse, defaults.staff.nurse))),
    therapist: Math.max(STAFF_DEFS.therapist.minCount, Math.floor(toFiniteNum(rawStaff.therapist, defaults.staff.therapist))),
    admin: Math.max(STAFF_DEFS.admin.minCount, Math.floor(toFiniteNum(rawStaff.admin, defaults.staff.admin)))
  };

  // 病床数と10床単位ユニット合計の厳密同期（500床上限対応）
  if (!rawParsed || !rawParsed.wardUnits) {
    const safeBeds = clamp(Math.round(toFiniteNum(merged.beds, 50) / 10) * 10, 10, MAX_BEDS);
    merged.wardUnits = { general: safeBeds / 10, ortho: 0, stroke: 0, community: 0 };
    merged.beds = safeBeds;
  } else {
    merged.wardUnits = getWardUnits(merged);
    const unitSum = merged.wardUnits.general + merged.wardUnits.ortho + merged.wardUnits.stroke + merged.wardUnits.community;
    merged.beds = Math.min(MAX_BEDS, unitSum * 10);
  }

  // STEP 3 Part B フィールドの安全な補完（既存セーブデータは民間モードとして安全引継）
  merged.hospitalMode = rawParsed && rawParsed.hospitalMode === 'public' ? 'public' : 'private';
  merged.modeSelected = Boolean(rawParsed && rawParsed.modeSelected);
  merged.fiscalYearOperatingProfit = Math.round(toFiniteNum(merged.fiscalYearOperatingProfit, 0));
  merged.fiscalYearInterimTaxPaid = Math.max(0, Math.round(toFiniteNum(merged.fiscalYearInterimTaxPaid, 0)));
  merged.taxDeductionBonus = Math.max(0, Math.round(toFiniteNum(merged.taxDeductionBonus, 0)));
  merged.bankRateDiscount = clamp(toFiniteNum(merged.bankRateDiscount, 0), 0, 0.0025);
  merged.publicTrust = clamp(Math.round(toFiniteNum(merged.publicTrust, 50)), 0, 100);
  merged.publicWageDrift = clamp(toFiniteNum(merged.publicWageDrift, 0), 0, 0.20);
  merged.publicIndepCorp = Boolean(merged.publicIndepCorp);
  merged.publicMeritBonus = Boolean(merged.publicMeritBonus);
  merged.publicExtraSubsidy = Math.max(0, Math.round(toFiniteNum(merged.publicExtraSubsidy, 0)));
  merged.realProfitYears = Math.max(0, Math.floor(toFiniteNum(merged.realProfitYears, 0)));
  merged.pendingQueue = Array.isArray(rawParsed && rawParsed.pendingQueue)
    ? rawParsed.pendingQueue
        .filter((x) => {
          if (!x || typeof x.kind !== 'string' || toFiniteNum(x.monthsLeft, 0) <= 0) return false;
          if (x.kind === 'hire' && (!STAFF_DEFS[x.roleKey] || toFiniteNum(x.count, 0) <= 0)) return false;
          return true;
        })
        .map((x) =>
          Object.assign({}, x, {
            monthsLeft: Math.max(1, Math.floor(toFiniteNum(x.monthsLeft, 1))),
            count: x.count !== undefined ? Math.max(1, Math.floor(toFiniteNum(x.count, 1))) : undefined,
            addBeds: x.addBeds !== undefined ? Math.max(0, Math.floor(toFiniteNum(x.addBeds, 0))) : undefined
          })
        )
    : [];

  // Ver 2.0 フィールド（院内役員システム）の安全な補完
  ensureExecutivesState(merged);
  merged.deficitStreak = Math.max(0, Math.floor(toFiniteNum(merged.deficitStreak, 0)));
  const rawExecFlags = (rawParsed && typeof rawParsed.monthlyExecFlags === 'object' && rawParsed.monthlyExecFlags) ? rawParsed.monthlyExecFlags : {};
  merged.monthlyExecFlags = {
    understaffedExpand: Boolean(rawExecFlags.understaffedExpand),
    harshCutCount: Math.max(0, Math.floor(toFiniteNum(rawExecFlags.harshCutCount, 0))),
    welfareBoosted: Boolean(rawExecFlags.welfareBoosted),
    repayBoosted: Boolean(rawExecFlags.repayBoosted)
  };

  // STEP 3 Part A フィールドの安全な補完（既存セーブデータ完全互換）
  const curStage = getHospitalStageInfo(merged.beds).id;
  merged.highestStage = Math.max(curStage, Math.floor(toFiniteNum(merged.highestStage, curStage)));
  merged.orgFriction = merged.beds >= 100 ? clamp(Math.round(toFiniteNum(merged.orgFriction, 0)), 0, 100) : 0;
  merged.govInvestments = (rawParsed && typeof rawParsed.govInvestments === 'object' && rawParsed.govInvestments)
    ? Object.assign({}, rawParsed.govInvestments)
    : {};
  merged.govMeetingUsedThisMonth = Boolean(merged.govMeetingUsedThisMonth);
  merged.tertiaryErActive = Boolean(merged.tertiaryErActive);
  merged.maCount = Math.max(0, Math.floor(toFiniteNum(merged.maCount, 0)));
  merged.totalPatientsTreated = Math.max(0, Math.floor(toFiniteNum(merged.totalPatientsTreated, Math.max(0, (merged.turn - 1) * 60))));
  merged.activeRevision = (rawParsed && rawParsed.activeRevision && getFeeRevisionDef(rawParsed.activeRevision.id))
    ? rawParsed.activeRevision
    : null;
  merged.upcomingRevision = (rawParsed && rawParsed.upcomingRevision && getFeeRevisionDef(rawParsed.upcomingRevision.id))
    ? rawParsed.upcomingRevision
    : null;
  merged.chronicle = Array.isArray(rawParsed && rawParsed.chronicle) && rawParsed.chronicle.length > 0
    ? rawParsed.chronicle
    : defaults.chronicle;

  // 売掛金キュー・ローン・配列群の厳格検証（null/非配列によるクラッシュ防止）
  if (Array.isArray(merged.receivables) && merged.receivables.length >= 2) {
    merged.receivables = [
      Math.max(0, Math.round(toFiniteNum(merged.receivables[0], 3900))),
      Math.max(0, Math.round(toFiniteNum(merged.receivables[1], 3900)))
    ];
  } else {
    merged.receivables = [3900, 3900];
  }

  merged.loans = Array.isArray(merged.loans)
    ? merged.loans
        .filter((l) => l && toFiniteNum(l.remaining, 0) > 0)
        .map((l) => ({
          remaining: Math.round(toFiniteNum(l.remaining, 0)),
          monthlyPrincipal: Math.max(1, Math.round(toFiniteNum(l.monthlyPrincipal, Math.ceil(toFiniteNum(l.remaining, 0) / 36))))
        }))
    : [];

  merged.logs = Array.isArray(merged.logs) ? merged.logs : defaults.logs;
  merged.history = Array.isArray(merged.history) ? merged.history : [];
  merged.tempBuffs = Array.isArray(merged.tempBuffs) ? merged.tempBuffs : [];
  merged.starDoctors = Array.isArray(merged.starDoctors)
    ? merged.starDoctors.filter((x) => x && getStarDoctorDef(x.id))
    : [];
  merged.scoutPool = Array.isArray(merged.scoutPool) && merged.scoutPool.length > 0
    ? merged.scoutPool.filter((id) => Boolean(getStarDoctorDef(id)))
    : pickInitialScoutPool(merged.starDoctors);

  merged.softInvestments = (rawParsed && typeof rawParsed.softInvestments === 'object' && rawParsed.softInvestments)
    ? Object.assign({}, rawParsed.softInvestments)
    : {};
  merged.facilities = (rawParsed && typeof rawParsed.facilities === 'object' && rawParsed.facilities)
    ? Object.assign({}, rawParsed.facilities)
    : {};
  merged.completedDecisions = (rawParsed && typeof rawParsed.completedDecisions === 'object' && rawParsed.completedDecisions)
    ? Object.assign({}, rawParsed.completedDecisions)
    : {};
  merged.milestones = Object.assign(
    { survival36: false, prestige100: false, stage2: merged.beds >= 100, stage3: merged.beds >= 300, conquest500: merged.beds >= MAX_BEDS, firstTier7: false },
    (rawParsed && rawParsed.milestones) || {}
  );

  const rawMods = (rawParsed && typeof rawParsed.decisionMods === 'object' && rawParsed.decisionMods) ? rawParsed.decisionMods : {};
  const defMods = createDefaultDecisionMods();
  merged.decisionMods = {
    materialRateDelta: toFiniteNum(rawMods.materialRateDelta, defMods.materialRateDelta),
    demandDelta: toFiniteNum(rawMods.demandDelta, defMods.demandDelta),
    alosDelta: toFiniteNum(rawMods.alosDelta, defMods.alosDelta),
    fatigueMonthlyDelta: toFiniteNum(rawMods.fatigueMonthlyDelta, defMods.fatigueMonthlyDelta),
    nurseSalaryDelta: toFiniteNum(rawMods.nurseSalaryDelta, defMods.nurseSalaryDelta),
    doctorSalaryDiscountCount: Math.max(0, Math.floor(toFiniteNum(rawMods.doctorSalaryDiscountCount, 0))),
    extraMonthlyRevenue: toFiniteNum(rawMods.extraMonthlyRevenue, defMods.extraMonthlyRevenue),
    turnoverRiskMult: clamp(toFiniteNum(rawMods.turnoverRiskMult, 1.0), 0.2, 3.0),
    accidentRiskMult: clamp(toFiniteNum(rawMods.accidentRiskMult, 1.0), 0.2, 3.0),
    hireCostMult: clamp(toFiniteNum(rawMods.hireCostMult, 1.0), 0.3, 2.0)
  };

  if (!POLICIES[merged.policy]) merged.policy = 'standard';
  if (!REGIONS[merged.regionId]) merged.regionId = 'suburb_aging';
  if (!['7', '10', '13', '15', 'special'].includes(merged.activeNurseTierId)) {
    const lastHistTier = merged.history.length > 0 ? merged.history[merged.history.length - 1].tierId : '10';
    merged.activeNurseTierId = ['7', '10', '13', '15'].includes(lastHistTier) ? lastHistTier : '10';
  }
  return merged;
}

function parseStoredRecord(raw) {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || typeof parsed.beds !== 'number' || !parsed.staff) {
      return null;
    }
    const isLegacy = !parsed.schemaVersion || parsed.schemaVersion < 2;
    const merged = sanitizeState(parsed);

    if (parsed.modeSelected === undefined && (merged.turn > 1 || merged.history.length > 0)) {
      merged.modeSelected = true;
    }
    if (parsed.regionSelected === undefined && (merged.turn > 1 || merged.history.length > 0)) {
      merged.regionSelected = true;
    }
    if (parsed.briefingSeen === undefined && (merged.turn > 1 || merged.history.length > 0)) {
      merged.briefingSeen = true;
    }
    return { state: merged, isLegacy };
  } catch (e) {
    return null;
  }
}

function isMeaningfulSave(st) {
  if (!st || typeof st !== 'object') return false;
  return Boolean(st.modeSelected || st.turn > 1 || (Array.isArray(st.history) && st.history.length > 0));
}

export function migrateLegacySaveIfNeeded() {
  const storage = getStorage();
  if (!storage) return false;
  try {
    if (storage.getItem(SLOTS_MIGRATED_KEY) === '1') return false;
    const hasAnySlot = SAVE_SLOT_IDS.some((id) => Boolean(storage.getItem(getSlotKey(id))));
    if (hasAnySlot) {
      storage.setItem(SLOTS_MIGRATED_KEY, '1');
      return false;
    }
    const legacyRaw = storage.getItem(STORAGE_KEY);
    if (!legacyRaw) {
      storage.setItem(SLOTS_MIGRATED_KEY, '1');
      return false;
    }
    const parsed = parseStoredRecord(legacyRaw);
    if (parsed && isMeaningfulSave(parsed.state)) {
      storage.setItem(getSlotKey(1), JSON.stringify(parsed.state));
      storage.setItem(ACTIVE_SLOT_KEY, '1');
      storage.setItem(SLOTS_MIGRATED_KEY, '1');
      if (parsed.isLegacy && (parsed.state.turn > 1 || parsed.state.history.length > 0)) {
        uiState.needsMigrationNotice = true;
      }
      return true;
    }
    storage.setItem(SLOTS_MIGRATED_KEY, '1');
    return false;
  } catch (e) {
    return false;
  }
}

function resetUiTransientState() {
  uiState.convertSourceUnit = 'general';
  uiState.activeStaffSubTab = 'general';
  uiState.advisorViewMode = 'auto';
  uiState.simParams.initialized = false;
}

export function loadState(slotId = null) {
  try {
    const storage = getStorage();
    if (!storage) return createInitialState();

    migrateLegacySaveIfNeeded();

    const targetSlot = slotId !== null
      ? normalizeSlotId(slotId)
      : normalizeSlotId(storage.getItem(ACTIVE_SLOT_KEY) || 1);
    activeSlotId = targetSlot;

    const raw = storage.getItem(getSlotKey(targetSlot));
    const parsed = parseStoredRecord(raw);
    if (!parsed) return createInitialState();

    if (parsed.isLegacy && (parsed.state.turn > 1 || parsed.state.history.length > 0)) {
      uiState.needsMigrationNotice = true;
    }
    return parsed.state;
  } catch (e) {
    return createInitialState();
  }
}

export function listSaveSlots() {
  const storage = getStorage();
  if (storage) {
    migrateLegacySaveIfNeeded();
  }
  return SAVE_SLOT_IDS.map((slotId) => {
    const isActive = slotId === activeSlotId;
    let st = null;
    if (storage) {
      const parsed = parseStoredRecord(storage.getItem(getSlotKey(slotId)));
      if (parsed && isMeaningfulSave(parsed.state)) {
        st = parsed.state;
      }
    } else if (isActive && isMeaningfulSave(state)) {
      st = state;
    }

    if (!st) {
      return { slotId, isActive, empty: true, summary: null };
    }
    return {
      slotId,
      isActive,
      empty: false,
      summary: {
        year: st.year,
        month: st.month,
        dateLabel: formatDateLabel(st.year, st.month),
        hospitalMode: st.hospitalMode,
        publicIndepCorp: Boolean(st.publicIndepCorp),
        beds: st.beds,
        cash: st.cash,
        turn: st.turn,
        isGameOver: Boolean(st.isGameOver)
      }
    };
  });
}

export function switchSaveSlot(slotId) {
  const target = normalizeSlotId(slotId);
  const storage = getStorage();
  if (storage) {
    migrateLegacySaveIfNeeded();
  }
  setActiveSlotId(target);
  resetUiTransientState();

  const parsed = storage ? parseStoredRecord(storage.getItem(getSlotKey(target))) : null;
  if (parsed && isMeaningfulSave(parsed.state)) {
    state = parsed.state;
    return { ok: true, isNew: false, slotId: target, state };
  }

  state = createInitialState('suburb_aging', false, 'private', false);
  return { ok: true, isNew: true, slotId: target, state };
}

export function deleteSaveSlot(slotId) {
  const target = normalizeSlotId(slotId);
  const storage = getStorage();
  if (storage) {
    try {
      storage.removeItem(getSlotKey(target));
      storage.setItem(SLOTS_MIGRATED_KEY, '1');
    } catch (e) {
      // 無視
    }
  }
  const deletedActive = target === activeSlotId;
  if (deletedActive) {
    state = createInitialState('suburb_aging', false, 'private', false);
    resetUiTransientState();
  }
  return { ok: true, deletedActive, slotId: target };
}

export function resetGame({ showBriefing = false } = {}) {
  state = createInitialState('suburb_aging', false, 'private', false);
  resetUiTransientState();
  const storage = getStorage();
  if (storage) {
    try {
      storage.removeItem(getSlotKey(activeSlotId));
      storage.setItem(SLOTS_MIGRATED_KEY, '1');
    } catch (e) {
      // 無視
    }
  }
  uiHooks.switchTab('home');
  uiHooks.renderAll();
  uiHooks.showModeSelectModal({ nextShowBriefing: showBriefing });
}

// ==========================================================================
// セーブデータ書き出し・復元（引継ぎコード HSIM1: / JSONファイル両対応）
// ==========================================================================
const SAVE_CODE_PREFIX = 'HSIM1:';

function utf8ToBase64(str) {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(str, 'utf8').toString('base64');
  }
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToUtf8(b64) {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(b64, 'base64').toString('utf8');
  }
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function exportSaveJson(targetState = state) {
  return JSON.stringify(targetState, null, 2);
}

export function exportSaveCode(targetState = state) {
  const compactJson = JSON.stringify(targetState);
  return `${SAVE_CODE_PREFIX}${utf8ToBase64(compactJson)}`;
}

export function parseSaveData(rawText) {
  if (typeof rawText !== 'string') {
    return { ok: false, error: 'セーブデータが入力されていません。' };
  }
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { ok: false, error: 'セーブコードまたはJSONを入力してください。' };
  }

  let jsonText = trimmed;
  if (trimmed.startsWith(SAVE_CODE_PREFIX)) {
    const payload = trimmed.slice(SAVE_CODE_PREFIX.length).replace(/\s+/g, '');
    if (!payload) {
      return { ok: false, error: '引き継ぎコードの本文が空です。' };
    }
    try {
      jsonText = base64ToUtf8(payload);
    } catch (e) {
      return { ok: false, error: '引き継ぎコードの形式が破損しています（途中で切れていないかご確認ください）。' };
    }
  } else if (!trimmed.startsWith('{')) {
    return { ok: false, error: '対応していない形式です。「HSIM1:」から始まるコード、または保存したJSONファイルを使用してください。' };
  }

  let parsed;
  try {
    parsed = JSON.parse(jsonText);
  } catch (e) {
    return { ok: false, error: 'データの解析に失敗しました。全文が正しくコピーされているかご確認ください。' };
  }

  if (!parsed || typeof parsed !== 'object' || typeof parsed.beds !== 'number' || !parsed.staff || typeof parsed.staff !== 'object') {
    return { ok: false, error: 'このゲームの有効なセーブデータではありません。' };
  }

  const sanitized = sanitizeState(parsed);
  sanitized.modeSelected = true;
  sanitized.regionSelected = true;
  sanitized.briefingSeen = true;
  return { ok: true, state: sanitized };
}

export function importSaveData(rawText, targetSlotId = activeSlotId, { switchToTarget = true } = {}) {
  const res = parseSaveData(rawText);
  if (!res.ok) return res;

  const target = normalizeSlotId(targetSlotId);
  const storage = getStorage();
  if (storage) {
    try {
      storage.setItem(getSlotKey(target), JSON.stringify(res.state));
      storage.setItem(SLOTS_MIGRATED_KEY, '1');
    } catch (e) {
      // 無視
    }
  }

  if (switchToTarget || target === activeSlotId) {
    setActiveSlotId(target);
    state = res.state;
    resetUiTransientState();
  }
  return { ok: true, slotId: target, state: res.state };
}
