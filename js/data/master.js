/* ==========================================================================
   マスタデータ・定数定義（モード・ステージ・職種・病棟・医療圏・設備・スター医師・役員）
   ========================================================================== */

import { clamp } from '../utils.js';

export const STORAGE_KEY = 'hospital_sim_mvp_v1';

export const SCHEMA_VERSION = 5;

export const MAX_BEDS = 500;

export const EXECUTIVES_DEF = {
  admin: {
    id: 'admin',
    role: '事務長',
    focus: '利益・キャッシュ重視',
    icon: 'ic-briefcase',
    normalBuffText: '通常運営・外注経費 -5%',
    warningBuffText: '通常運営・外注経費 -2%（効果低下）',
    rampageBuffText: 'バフ停止（独断経費カット警戒）',
    downTriggers: '赤字継続・過剰投資・借入への過度な依存',
    upTriggers: '営業黒字の継続・借入の繰上返済・堅実な資金繰り',
    quotes: {
      normalHigh: '資金繰りは健全です。経費圧縮を継続します。',
      normal: '外注費の精査で固定費を5%抑えています。',
      warning: '赤字や借入過多が限界です。支出を見直してください。',
      rampage: 'このままでは破綻します。私が独断で経費を切ります。'
    },
    warningSpeech: '「院長、このままの収支と資金繰りでは病院が立ち行きません。投資と借入を絞らなければ、事務長権限で強硬な経費削減に踏み切らざるを得ません。」',
    rampageSpeech: '「申し訳ありませんが院長のご決裁は待てません。資金防衛のため、今月から外注費・残業代・福利予算を独断で一斉カットしました。」'
  },
  nursing: {
    id: 'nursing',
    role: '看護部長',
    focus: '現場・看護配置重視',
    icon: 'ic-medical-cross',
    normalBuffText: '月末の突発離職率 -20%',
    warningBuffText: '離職抑制効果 停止（現場動揺）',
    rampageBuffText: '現場不信（突発離職率 +15%）',
    downTriggers: '看護配置ギリギリ運用・退職勧奨・人員不足での増床・高疲労',
    upTriggers: '福利厚生の実施・看護余裕+3名以上＆低疲労維持・現場改善決裁',
    quotes: {
      normalHigh: '病棟の連携は万全です。定着支援を続けます。',
      normal: 'シフト調整で突発離職リスクを20%抑えています。',
      warning: '病棟が限界です。配置余裕と休息をください。',
      rampage: 'これ以上は現場を守れません。看護部判断で動きます。'
    },
    warningSpeech: '「院長、病棟はすでに限界を超えています。人員不足のまま稼働や増床を押し進められるなら、看護部として安全確保の独自措置を取らざるを得ません。」',
    rampageSpeechCap: '「医療事故を防ぐため、看護部の独断で今後2ヶ月間の新規入院受入を72%上限に制限しました。売上より患者と職員の命が先です。」',
    rampageSpeechAgency: '「人員不足で基準割れ寸前だったため、看護部判断で高額人材紹介会社へ緊急発注し即戦力看護師2名を手配しました。費用は経理へ回しています。」'
  }
};

export const HOSPITAL_MODES = {
  private: {
    id: 'private',
    name: '民間医療法人',
    shortLabel: '民間法人',
    roleTitle: '理事長（オーナー経営）',
    difficulty: '標準',
    diffClass: 'normal',
    desc: 'スピード経営と独立採算のサバイバル。採用・投資・M&Aはすべて即時反映され、二次救急返上や退職勧奨も可能。投資額の35%が特別償却控除され、9月（中間14%）と3月（確定28%残額）の年2回で法人税等を納付します。',
    tags: [
      { type: 'pro', text: '採用・投資すべて即時反映' },
      { type: 'pro', text: '投資額35%の特別償却控除' },
      { type: 'con', text: '9月中間・3月確定の年2回納税' },
      { type: 'warn', text: '銀行格付Dで新規融資停止' }
    ]
  },
  public: {
    id: 'public',
    name: '公立病院（自治体立）',
    shortLabel: '公立・自治体立',
    roleTitle: '病院事業管理者',
    difficulty: '高難度',
    diffClass: 'hard',
    desc: '「公立病院の8割が赤字」という構造制約の中で地域医療と実質黒字に挑む高難度モード。不採算義務コスト（月6万/床＋救急待機費）・割高人件費（+12%＆定期昇給）・公募1M/議会承認2Mの壁を乗り越え、独法化と実質黒字を目指します。',
    tags: [
      { type: 'pro', text: '法人税非課税・3月赤字補填繰入金' },
      { type: 'pro', text: '中盤「独法化」で維持費半減＆ラグ解消' },
      { type: 'con', text: '不採算義務コスト・人件費+12%・解雇不可' },
      { type: 'con', text: '初期信頼50・20以下で議会解任' }
    ]
  }
};

export const HOSPITAL_STAGES = {
  1: { id: 1, label: 'STAGE 1', name: '地域急性期病院',     minBeds: 50,  demandScale: 1.00 },
  2: { id: 2, label: 'STAGE 2', name: '地域医療支援病院',   minBeds: 100, demandScale: 1.65 },
  3: { id: 3, label: 'STAGE 3', name: '高度急性期 基幹病院', minBeds: 300, demandScale: 2.80 }
};

export const GOVERNANCE_INVESTMENTS = [
  {
    id: 'vp_nursing_director',
    name: '副院長・統括看護部長の登用',
    cost: 1200,
    monthlyCost: 120,
    frictionDelta: -4,
    turnoverMult: 0.90,
    desc: '経営と現場の橋渡し役を配置。毎月の組織摩擦 -4pt、離職確率 -10%。'
  },
  {
    id: 'multi_conference',
    name: '多職種カンファレンス推進体制',
    cost: 800,
    monthlyCost: 45,
    frictionDelta: -3,
    alosDelta: -0.6,
    desc: '医師・看護・リハ・MSWの縦割りを解消。毎月の組織摩擦 -3pt、平均在院日数 -0.6日。'
  },
  {
    id: 'dpc_analytics',
    name: '統合DPC経営分析室の設置',
    cost: 1800,
    monthlyCost: 90,
    frictionDelta: -4,
    revenueBoost: 0.025,
    materialDelta: -0.015,
    desc: '診療データと原価を全院可視化。組織摩擦 -4pt、医業収益 +2.5%、材料費率 -1.5%。'
  },
  {
    id: 'hospital_accreditation',
    name: '病院機能評価（第三者認定）取得',
    cost: 2500,
    monthlyCost: 60,
    frictionDelta: -5,
    instantQuality: 6,
    instantSupport: 5,
    desc: '全院標準プロトコルを整備。組織摩擦 -5pt、導入時に医療の質 +6・地域支持率 +5%。'
  }
];

export const FEE_REVISIONS = [
  {
    id: 'strict_acute',
    name: '急性期看護基準の厳格化',
    shortName: '急性期厳格化',
    summary: '7対1の平均在院日数要件を14.5日以内へ厳格化する一方、7対1単価を+6%評価（10対1以下は-3%）。',
    advice: '施行までにPT/OT/ST増員や地域包括ケア転換で平均在院日数を14.5日以下へ短縮しておくと大幅増収になります。'
  },
  {
    id: 'rehab_outcome',
    name: 'リハビリ実績評価の強化',
    shortName: 'リハ実績強化',
    summary: 'リハビリテーション加算単価 +25%、整形外科ユニット単価 +10%へ引き上げ（一般急性期は-3%）。',
    advice: '整形外科ユニットの増設とコメディカル（PT/OT/ST）の増員で大きな恩恵を受けられます。'
  },
  {
    id: 'emergency_critical',
    name: '救急・重症・脳卒中加算の引き上げ',
    shortName: '救急・重症重点',
    summary: '脳卒中（SCU）単価 +14%、二次救急・救命救急センター加算 +20%へ大幅増額（地域包括ケアは-5%）。',
    advice: 'CT/MRI＋脳卒中ユニットや救急体制を持つ病院に追い風となる改定です。'
  },
  {
    id: 'community_shift',
    name: '地域包括ケア・機能分化推進',
    shortName: '地域包括推進',
    summary: '地域包括ケア固定単価 +12%（3.14万/日）・退院支援加算 +30%へ優遇（7対1以外の一般急性期は-4%）。',
    advice: '地域包括ケアユニットへの転換と地域連携室の整備が収益安定の鍵になります。'
  },
  {
    id: 'dx_efficiency',
    name: '医療DX・タスクシフト推進改定',
    shortName: '医療DX推進',
    summary: '電子カルテDX・レセプトAI・看護補助者のうち2種以上導入で全体収益 +5%（未整備は -3%）。',
    advice: '施行前にDX・レセプト点検AI・クラークのうち最低2つを導入してプラス改定を確保しましょう。'
  }
];

export const POLICIES = {
  relaxed:    { id: 'relaxed',    name: 'ゆとり',   targetRate: 0.70 },
  standard:   { id: 'standard',   name: '標準',     targetRate: 0.80 },
  aggressive: { id: 'aggressive', name: '積極',     targetRate: 0.90 },
  limit:      { id: 'limit',      name: '限界救急', targetRate: 0.98 }
};

export const STAFF_DEFS = {
  doctor: {
    key: 'doctor',
    name: '医師',
    salary: 150,
    hireCost: 150,
    minCount: 1,
    desc: '受入可能病床上限（目安12床/人・限界14床/人）と医療の質を規定'
  },
  nurse: {
    key: 'nurse',
    name: '看護師',
    salary: 45,
    hireCost: 60,
    minCount: 5,
    desc: '看護配置基準（7対1〜15対1）の達成条件・病棟負荷の緩和'
  },
  therapist: {
    key: 'therapist',
    name: 'コメディカル（PT/OT/ST）',
    salary: 38,
    hireCost: 40,
    minCount: 0,
    desc: 'リハビリ加算の算定と平均在院日数の大幅短縮に寄与'
  },
  admin: {
    key: 'admin',
    name: '事務（医事・MSW等）',
    salary: 32,
    hireCost: 20,
    minCount: 1,
    desc: 'レセプト請求漏れ防止と退院支援による平均在院日数の短縮'
  }
};

export const NURSE_TIERS = [
  { id: '7',  label: '7対1',  order: 0, ratio: 7,  maxAlos: 16.0, baseUnit: 3.75, qualityDelta: 2.0,  alosBonus: 2.0 },
  { id: '10', label: '10対1', order: 1, ratio: 10, maxAlos: 21.0, baseUnit: 3.20, qualityDelta: 0.5,  alosBonus: 1.0 },
  { id: '13', label: '13対1', order: 2, ratio: 13, maxAlos: 24.0, baseUnit: 2.70, qualityDelta: -0.5, alosBonus: 0.3 },
  { id: '15', label: '15対1', order: 3, ratio: 15, maxAlos: 99.0, baseUnit: 2.30, qualityDelta: -1.5, alosBonus: 0.0 }
];

export const SPECIAL_TIER = {
  id: 'special',
  label: '特別入院',
  order: 4,
  ratio: 99,
  maxAlos: 99.0,
  baseUnit: 1.20,
  qualityDelta: -4.0,
  alosBonus: 0.0
};

export const WARD_UNIT_ORDER = ['general', 'ortho', 'stroke', 'community'];

export const WARD_UNITS = {
  general: {
    id: 'general',
    name: '一般急性期（救急・総合）',
    shortName: '一般急性期',
    domainLabel: '救急・一般急性期',
    bedsPerUnit: 10,
    convertCost: 200,
    monthlyMaint: 0,
    unitRateMult: 1.00,
    fixedDailyRate: null,
    materialRateDelta: 0.00,
    nurseWorkloadMult: 1.00,
    fixedNurseRatio: null,
    fatigueDeltaPerUnit: 0.0,
    desc: '急性期病院の基盤となる病棟。二次救急体制の受け皿として機能します。'
  },
  ortho: {
    id: 'ortho',
    name: '整形外科ユニット',
    shortName: '整形外科',
    domainLabel: '整形外科',
    bedsPerUnit: 10,
    convertCost: 500,
    monthlyMaint: 20,
    unitRateMult: 1.18,
    fixedDailyRate: null,
    materialRateDelta: 0.03,
    nurseWorkloadMult: 1.00,
    fixedNurseRatio: null,
    fatigueDeltaPerUnit: 0.5,
    desc: '単価1.18倍（材料費+3%）。PT/OT/STのリハ需要・収益・在院短縮を大幅強化します。'
  },
  stroke: {
    id: 'stroke',
    name: '脳卒中ケア（SCU）',
    shortName: '脳卒中',
    domainLabel: '脳卒中',
    bedsPerUnit: 10,
    convertCost: 900,
    monthlyMaint: 45,
    unitRateMult: 1.42,
    fixedDailyRate: null,
    materialRateDelta: 0.02,
    nurseWorkloadMult: 1.15,
    fixedNurseRatio: null,
    fatigueDeltaPerUnit: 2.0,
    desc: '最高単価1.42倍（看護負荷+15%・疲労+2）。CT/MRI導入済みでさらに単価+10%・集患+20%（未導入は減額）。'
  },
  community: {
    id: 'community',
    name: '地域包括ケア（総合内科）',
    shortName: '地域包括',
    domainLabel: '総合内科・地域包括',
    bedsPerUnit: 10,
    convertCost: 400,
    monthlyMaint: 10,
    unitRateMult: 0.82,
    fixedDailyRate: 2.80,
    materialRateDelta: -0.04,
    nurseWorkloadMult: 1.00,
    fixedNurseRatio: 13,
    fatigueDeltaPerUnit: -2.0,
    desc: '固定2.8万/日・材料費-4%・13対1固定で看護負担減。院内転棟で他急性期の在院日数を-0.6日/ユニット短縮。'
  }
};

export const REGIONS = {
  suburb_aging: {
    id: 'suburb_aging',
    name: '郊外ベッドタウン医療圏',
    difficulty: '標準',
    diffClass: 'normal',
    summary: '高齢化が進む住宅エリア。転倒骨折（整形外科）と退院後の受け皿（地域包括ケア）の需要が旺盛なバランス型。',
    domains: {
      general:   { potentialPatients: 55, competition: 0.55 },
      ortho:     { potentialPatients: 45, competition: 0.35 },
      stroke:    { potentialPatients: 25, competition: 0.50 },
      community: { potentialPatients: 45, competition: 0.30 }
    }
  },
  metro_fierce: {
    id: 'metro_fierce',
    name: '都心・大学病院激戦区',
    difficulty: '高難度',
    diffClass: 'hard',
    summary: '大学病院・大病院が林立。一般急性期と脳卒中は厳しい競争だが、後方支援（地域包括ケア）に大きな空白がある。',
    domains: {
      general:   { potentialPatients: 65, competition: 0.85 },
      ortho:     { potentialPatients: 40, competition: 0.55 },
      stroke:    { potentialPatients: 35, competition: 0.85 },
      community: { potentialPatients: 50, competition: 0.25 }
    }
  },
  regional_stroke: {
    id: 'regional_stroke',
    name: '地方中核都市（脳卒中空白域）',
    difficulty: '中難度',
    diffClass: 'normal',
    summary: '一般救急は公立中核病院と競合する一方、脳卒中専門センターが不在のブルーオーシャン。CT/MRI＋SCUが強力。',
    domains: {
      general:   { potentialPatients: 50, competition: 0.65 },
      ortho:     { potentialPatients: 30, competition: 0.45 },
      stroke:    { potentialPatients: 42, competition: 0.20 },
      community: { potentialPatients: 35, competition: 0.45 }
    }
  },
  rural_super_aging: {
    id: 'rural_super_aging',
    name: '過疎・超高齢医療圏',
    difficulty: '高難度',
    diffClass: 'hard',
    summary: '競合は弱いが総人口が限られる難関エリア。一般急性期だけでは早々に頭打ちとなるため全領域への分散展開が必須。',
    domains: {
      general:   { potentialPatients: 44, competition: 0.30 },
      ortho:     { potentialPatients: 38, competition: 0.25 },
      stroke:    { potentialPatients: 22, competition: 0.30 },
      community: { potentialPatients: 45, competition: 0.20 }
    }
  }
};

export const SOFT_INVESTMENTS = [
  {
    id: 'clinical_path',
    name: 'クリニカルパスの標準化導入',
    cost: 250,
    monthlyCost: 5,
    desc: '診療手順の標準化により、平均在院日数を -0.8日 短縮。'
  },
  {
    id: 'front_sales',
    name: '地域連携・前方営業強化',
    cost: 200,
    monthlyCost: 10,
    desc: '近隣診療所への訪問・連携を強化し、集患力を +5% 向上。'
  },
  {
    id: 'receipt_ai',
    name: 'レセプト点検AI・査定対策ソフト',
    cost: 300,
    monthlyCost: 10,
    desc: '返戻・査定減を未然に防ぎ、医業収益を +3% 引き上げ。'
  },
  {
    id: 'nursing_clerk',
    name: '看護補助者（クラーク）の配置拡大',
    cost: 350,
    monthlyCost: 45,
    desc: '看護師の事務・周辺雑務を軽減し、毎月の疲労度上昇を -3pt 緩和。'
  },
  {
    id: 'early_rehab_protocol',
    name: '早期離床・リハ連携プロトコル整備',
    cost: 400,
    monthlyCost: 10,
    desc: '病棟とリハ部門の連携を強化し、コメディカルの在院日数短縮効果を +15% 強化。'
  }
];

export const FACILITIES = [
  {
    id: 'dx',
    name: '電子カルテ・業務DX',
    cost: 1500,
    monthlyCost: 40,
    desc: '毎月の疲労度上昇 -4pt、事務スタッフの適正必要数を1名緩和。'
  },
  {
    id: 'rehab',
    name: 'リハビリテーション室拡張',
    cost: 1200,
    monthlyCost: 35,
    desc: 'リハ加算単価 65万→80万/人、リハ需要上限拡大、在院日数短縮を強化。'
  },
  {
    id: 'liaison',
    name: '地域連携・退院支援室',
    cost: 800,
    monthlyCost: 25,
    desc: '平均在院日数 -1.2日、集患力 +5%、退院支援加算（患者数×2.5万/月）。'
  },
  {
    id: 'ctmri',
    name: '高度診断機器（CT/MRI）',
    cost: 2500,
    monthlyCost: 80,
    desc: '集患力 +6%、医療の質 +8（導入時）、高度診断加算（患者数×4.5万/月）。'
  },
  {
    id: 'er',
    name: '二次救急受入体制',
    cost: 1000,
    monthlyCost: 30,
    desc: '集患力 +8%、救急加算（固定220万＋患者数×3万/月）。※疲労度 +4pt/月'
  }
];

export const STAR_DOCTORS = [
  {
    id: 'kurosaki',
    name: '黒崎 剛志',
    title: '脳血管内治療の鬼才',
    domain: 'stroke',
    domainTag: '脳卒中',
    signCost: 350,
    salary: 300,
    doctorCapacity: 1.0,
    contractMonths: null,
    bio: '全国トップクラスのカテーテル治療実績を持つ脳神経外科医。最新機器と専門病棟さえあれば地域中の脳卒中患者を集めます。',
    tags: [
      { type: 'pro', text: '脳卒中単価 +18%' },
      { type: 'pro', text: '脳卒中集患 +25%' },
      { type: 'pro', text: '医療の質 +1.5/月' },
      { type: 'con', text: '月次疲労 +3pt' }
    ],
    effects: {
      domainUnitMult: { stroke: 0.18 },
      domainDemandBonus: { stroke: 0.25 },
      qualityMonthly: 1.5,
      fatigueMonthly: 3
    },
    requirements: {
      facilities: ['ctmri'],
      minWardUnits: { stroke: 1 },
      label: 'CT/MRI導入済・脳卒中ユニット1以上'
    }
  },
  {
    id: 'shiraishi',
    name: '白石 玲奈',
    title: '人工関節・スポーツ整形の名医',
    domain: 'ortho',
    domainTag: '整形外科',
    signCost: 280,
    salary: 260,
    doctorCapacity: 0.8,
    contractMonths: null,
    bio: '低侵襲人工関節置換術の第一人者。術後早期リハビリとの連携で驚異的な早期退院と高収益を実現します。',
    tags: [
      { type: 'pro', text: '整形単価 +15%' },
      { type: 'pro', text: '平均在院 -1.2日' },
      { type: 'pro', text: 'リハ収益 +20%' },
      { type: 'warn', text: '診療キャパ 0.8名分' }
    ],
    effects: {
      domainUnitMult: { ortho: 0.15 },
      alosDelta: -1.2,
      rehabRevenueMult: 0.20
    },
    requirements: {
      minWardUnits: { ortho: 1 },
      facilityOrTherapists: { facility: 'rehab', minTherapists: 4 },
      label: '整形ユニット1以上・リハ室拡張またはPT4名以上'
    }
  },
  {
    id: 'tachibana',
    name: '橘 誠一',
    title: '断らない二次救急のカリスマ',
    domain: 'general',
    domainTag: '救急・急性期',
    signCost: 220,
    salary: 250,
    doctorCapacity: 1.2,
    contractMonths: null,
    bio: '救急隊からの信頼が極めて厚い熱血救急医。受け入れ件数と救急加算は劇的に伸びますが、現場の消耗も激しくなります。',
    tags: [
      { type: 'pro', text: '一般急性期集患 +22%' },
      { type: 'pro', text: '救急加算 +180万/月' },
      { type: 'pro', text: '診療キャパ 1.2名分' },
      { type: 'con', text: '月次疲労 +5pt' }
    ],
    effects: {
      domainDemandBonus: { general: 0.22 },
      extraMonthlyRevenue: 180,
      fatigueMonthly: 5
    },
    requirements: {
      facilities: ['er'],
      label: '二次救急受入体制の稼働'
    }
  },
  {
    id: 'minazuki',
    name: '水無月 沙織',
    title: '脳卒中リハ・回復医療の権威',
    domain: 'stroke',
    domainTag: '脳卒中・回復',
    signCost: 240,
    salary: 230,
    doctorCapacity: 0.9,
    contractMonths: null,
    bio: '急性期から回復期まで一貫したチーム医療を指揮。在院短縮と医療安全・質の向上に多大な貢献をもたらします。',
    tags: [
      { type: 'pro', text: '平均在院 -1.5日' },
      { type: 'pro', text: '医療の質 +2.0/月' },
      { type: 'pro', text: '事故確率 -20%' },
      { type: 'warn', text: '疲労60%未満維持' }
    ],
    effects: {
      alosDelta: -1.5,
      qualityMonthly: 2.0,
      accidentRiskMult: 0.80
    },
    requirements: {
      minWardUnits: { stroke: 1 },
      maxFatigue: 60,
      label: '脳卒中ユニット1以上・疲労度60%未満維持'
    }
  },
  {
    id: 'shinonome',
    name: '東雲 健太郎',
    title: '地域包括・在宅復帰の立役者',
    domain: 'community',
    domainTag: '地域包括ケア',
    signCost: 180,
    salary: 220,
    doctorCapacity: 0.9,
    contractMonths: null,
    bio: '地域のケアマネ・訪問看護との強固なネットワークを持つ総合診療医。ケアミックス病院の回転率を劇的に改善します。',
    tags: [
      { type: 'pro', text: '地域包括集患 +25%' },
      { type: 'pro', text: '平均在院 -1.0日' },
      { type: 'pro', text: '退院支援 +80万/月' },
      { type: 'neutral', text: '診療キャパ 0.9名分' }
    ],
    effects: {
      domainDemandBonus: { community: 0.25 },
      alosDelta: -1.0,
      extraMonthlyRevenue: 80
    },
    requirements: {
      minWardUnits: { community: 1 },
      facilities: ['liaison'],
      label: '地域包括ケアユニット1以上・地域連携室導入'
    }
  },
  {
    id: 'kamiya',
    name: '神谷 亮介',
    title: '元大学病院准教授・人脈王',
    domain: 'general',
    domainTag: '総合・採用',
    signCost: 300,
    salary: 280,
    doctorCapacity: 1.0,
    contractMonths: null,
    bio: '大学医局や看護学校に太いパイプを持つ重鎮。彼の名前だけで紹介患者が増え、全職種の採用費を大幅に圧縮できます。',
    tags: [
      { type: 'pro', text: '全領域集患 +10%' },
      { type: 'pro', text: '全採用費 -25%' },
      { type: 'pro', text: '医療の質 +1.0/月' },
      { type: 'warn', text: '要7対1基準維持' }
    ],
    effects: {
      allDomainDemandBonus: 0.10,
      hireCostMult: 0.75,
      qualityMonthly: 1.0
    },
    requirements: {
      minNurseTier: '7',
      label: '看護配置基準「7対1」の維持'
    }
  },
  {
    id: 'himuro',
    name: '氷室 絵里',
    title: '低侵襲脊椎・高齢者骨折の女帝',
    domain: 'ortho',
    domainTag: '整形外科',
    signCost: 260,
    salary: 250,
    doctorCapacity: 1.1,
    contractMonths: null,
    bio: '無駄な医療材料を一切許さない合理主義の名執刀医。材料費率を下げつつ整形の稼働を高めますが、現場への指導は厳格です。',
    tags: [
      { type: 'pro', text: '整形集患 +20%' },
      { type: 'pro', text: '材料費率 -2%' },
      { type: 'pro', text: '診療キャパ 1.1名分' },
      { type: 'con', text: '離職リスク +10%' }
    ],
    effects: {
      domainDemandBonus: { ortho: 0.20 },
      materialRateDelta: -0.02,
      turnoverRiskMult: 1.10
    },
    requirements: {
      minWardUnits: { ortho: 1 },
      softInvestments: ['clinical_path'],
      label: '整形ユニット1以上・クリニカルパス導入'
    }
  },
  {
    id: 'yuki',
    name: '結城 宗一郎',
    title: '医療安全・DPC経営参謀医師',
    domain: 'management',
    domainTag: '経営・安全',
    signCost: 200,
    salary: 240,
    doctorCapacity: 0.5,
    contractMonths: null,
    bio: '診療データ分析と医療安全管理を専門とするマネジメント医師。病棟負担は軽めですが、査定対策と事故防止で収益を守ります。',
    tags: [
      { type: 'pro', text: '査定対策 収益 +4%' },
      { type: 'pro', text: '事故確率 -35%' },
      { type: 'pro', text: '月次疲労 -2pt' },
      { type: 'warn', text: '診療キャパ 0.5名分' }
    ],
    effects: {
      revenueBoostRate: 0.04,
      accidentRiskMult: 0.65,
      fatigueMonthly: -2
    },
    requirements: {
      facilities: ['dx'],
      label: '電子カルテ・業務DXの導入'
    }
  },
  {
    id: 'takamine',
    name: '鷹峰 蓮',
    title: '敏腕フリーランス総合診療医',
    domain: 'general',
    domainTag: '万能・短期',
    signCost: 80,
    salary: 320,
    doctorCapacity: 1.4,
    contractMonths: 6,
    bio: '契約金は格安ながら破格の報酬を要求する凄腕フリーランス。増床直後や医師離職時の即戦力として頼りになる6ヶ月契約医です。',
    tags: [
      { type: 'pro', text: '契約金 80万（格安）' },
      { type: 'pro', text: '診療キャパ 1.4名分' },
      { type: 'pro', text: '全領域集患 +8%' },
      { type: 'con', text: '月給320万・6ヶ月契約' }
    ],
    effects: {
      allDomainDemandBonus: 0.08
    },
    requirements: {
      maxFatigue: 75,
      label: '疲労度75%未満維持（6ヶ月契約）'
    }
  }
];

export function getHospitalStageInfo(beds) {
  if (beds >= 300) return HOSPITAL_STAGES[3];
  if (beds >= 100) return HOSPITAL_STAGES[2];
  return HOSPITAL_STAGES[1];
}

export function getFeeRevisionDef(id) {
  return FEE_REVISIONS.find((r) => r.id === id) || null;
}

export function getStarDoctorDef(id) {
  return STAR_DOCTORS.find((d) => d.id === id) || null;
}

export function getTierById(id) {
  if (id === 'special') return SPECIAL_TIER;
  return NURSE_TIERS.find((t) => t.id === id) || NURSE_TIERS[1];
}

export function getRegion(s) {
  return REGIONS[s.regionId] || REGIONS.suburb_aging;
}

export function getWardUnits(s) {
  const raw = s.wardUnits || {};
  const units = {
    general: Math.max(0, Math.floor(Number(raw.general) || 0)),
    ortho: Math.max(0, Math.floor(Number(raw.ortho) || 0)),
    stroke: Math.max(0, Math.floor(Number(raw.stroke) || 0)),
    community: Math.max(0, Math.floor(Number(raw.community) || 0))
  };
  const sum = units.general + units.ortho + units.stroke + units.community;
  if (sum === 0) {
    const fallbackBeds = Number.isFinite(Number(s.beds)) && Number(s.beds) >= 10 ? Number(s.beds) : 50;
    units.general = clamp(Math.floor(fallbackBeds / 10), 1, MAX_BEDS / 10);
  }
  return units;
}
