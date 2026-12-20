/* ==========================================================================
   急性期病院マネジメント — MVP ゲームエンジン & UIコントローラ
   ========================================================================== */

(function () {
  'use strict';

  const STORAGE_KEY = 'hospital_sim_mvp_v1';
  const SCHEMA_VERSION = 5;
  const MAX_BEDS = 500;

  // Ver 2.0：院内役員（事務長・看護部長）定義
  const EXECUTIVES_DEF = {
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

  // 開設主体モード定義（STEP 3 Part B：民間医療法人 vs 公立病院）
  const HOSPITAL_MODES = {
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

  // 3段階ステージ定義（STEP 3 Part A）
  const HOSPITAL_STAGES = {
    1: { id: 1, label: 'STAGE 1', name: '地域急性期病院',     minBeds: 50,  demandScale: 1.00 },
    2: { id: 2, label: 'STAGE 2', name: '地域医療支援病院',   minBeds: 100, demandScale: 1.65 },
    3: { id: 3, label: 'STAGE 3', name: '高度急性期 基幹病院', minBeds: 300, demandScale: 2.80 }
  };

  // 組織マネジメント・ガバナンス施策（100床以上で解放）
  const GOVERNANCE_INVESTMENTS = [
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

  // 2年に1度（4月）施行される診療報酬改定パターン（全5種・3ヶ月前骨子予告あり）
  const FEE_REVISIONS = [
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

  // 受入方針プリセット
  const POLICIES = {
    relaxed:    { id: 'relaxed',    name: 'ゆとり',   targetRate: 0.70 },
    standard:   { id: 'standard',   name: '標準',     targetRate: 0.80 },
    aggressive: { id: 'aggressive', name: '積極',     targetRate: 0.90 },
    limit:      { id: 'limit',      name: '限界救急', targetRate: 0.98 }
  };

  // 職種マスタ（金額単位：万円）
  const STAFF_DEFS = {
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

  // 看護配置基準定義（上位から判定・STEP 2バランス調整済）
  const NURSE_TIERS = [
    { id: '7',  label: '7対1',  order: 0, ratio: 7,  maxAlos: 16.0, baseUnit: 3.75, qualityDelta: 2.0,  alosBonus: 2.0 },
    { id: '10', label: '10対1', order: 1, ratio: 10, maxAlos: 21.0, baseUnit: 3.20, qualityDelta: 0.5,  alosBonus: 1.0 },
    { id: '13', label: '13対1', order: 2, ratio: 13, maxAlos: 24.0, baseUnit: 2.70, qualityDelta: -0.5, alosBonus: 0.3 },
    { id: '15', label: '15対1', order: 3, ratio: 15, maxAlos: 99.0, baseUnit: 2.30, qualityDelta: -1.5, alosBonus: 0.0 }
  ];

  // 15対1未満または行政指導発動時の特別入院基本料
  const SPECIAL_TIER = {
    id: 'special',
    label: '特別入院',
    order: 4,
    ratio: 99,
    maxAlos: 99.0,
    baseUnit: 1.20,
    qualityDelta: -4.0,
    alosBonus: 0.0
  };

  // 4診療領域・10床単位の病棟ユニット定義（STEP 2 Part A）
  const WARD_UNIT_ORDER = ['general', 'ortho', 'stroke', 'community'];
  const WARD_UNITS = {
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

  // 4種類の医療圏プリセット（需要パイ[床相当]・競合度[0.2〜0.85]）
  const REGIONS = {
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

  // 少額の経営改善施策（業務改善・ソフト投資：200万〜450万円クラス）
  const SOFT_INVESTMENTS = [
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

  // 設備・機能体制マスタ（金額単位：万円）
  const FACILITIES = [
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

  // スター医師（専門医）ヘッドハンティングマスタ（全9名・STEP 2 Part B）
  const STAR_DOCTORS = [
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

  function createDefaultDecisionMods() {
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

  // 初期状態生成
  function createInitialState(regionId = 'suburb_aging', regionSelected = false, hospitalMode = 'private', modeSelected = false) {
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

  let state = loadState();
  let activeTab = 'home';
  let activeStaffSubTab = 'general'; // 'general' | 'stars'
  let modalOnClose = null;
  let advisorViewMode = 'auto'; // 'auto' | 'finance' | 'staff' | 'efficiency'
  let convertSourceUnit = 'general';
  let needsMigrationNotice = false;
  // 実践的・看護配置＆増床シミュレーター用のWhat-If試算条件（実データ非破壊）
  let simParams = {
    initialized: false,
    targetBeds: 50,
    targetOccRate: 0.80,
    targetTierId: '7'
  };

  // ==========================================================================
  // 用語辞書（ワンタップ解説ボトムシート用）
  // ==========================================================================
  const TERM_GLOSSARY = {
    receivables: {
      title: '売掛金（2ヶ月遅れ入金）',
      meaning: '当月に患者様へ提供した医療の対価（診療報酬）のうち、まだ現金として振り込まれていない未回収分です。日本の医療制度では審査を経て2ヶ月後に入金されます。',
      tip: '人件費や材料費、採用費は当月から現金が減るため、黒字でも手元現金が尽きると「黒字倒産」になります。拡大投資の前には月末予測キャッシュを確認し、必要に応じて銀行融資を活用してください。'
    },
    nursing_tier: {
      title: '看護配置基準（10対1・7対1など）',
      meaning: '入院患者様何人に対して看護師が常時1名配置されているかを示す国の基準です。「7対1」のように数字が小さいほど手厚い体制と認められ、1日あたりの入院単価が大きく上がります。',
      tip: '上位の「7対1」取得には、平均入院患者数に応じた看護師数と「平均在院日数16.0日以内」の両方が必要です。稼働率を無理に上げすぎると必要人数が増えて基準割れを起こすため、人事タブのシミュレーターで余裕人数を確認しましょう。'
    },
    alos: {
      title: '平均在院日数（ALOS）',
      meaning: '入院した患者様が退院するまでにかかる平均の日数です。急性期病院では入院初期の診療単価が高いため、早く回復させて退院に導くほど1日あたりの収益単価が上がります。',
      tip: 'コメディカル（PT/OT/ST）の増員、クリニカルパス導入、地域連携室・介護施設連携によって短縮できます。16.0日以下を維持することが「7対1」取得の必須条件です。'
    },
    quality: {
      title: '医療の質（病院の評判・信頼）',
      meaning: '地域住民や近隣クリニックから見た当院の医療水準・安全性の評価スコア（0〜100）です。高いほど紹介患者が集まりやすくなり、借入上限の維持や診療報酬改定でも有利に働きます。',
      tip: '上位の看護基準維持、CT/MRI導入、低い疲労度の維持によって毎月向上します。逆に疲労放置による医療事故や無理な人員削減は大きく評価を落とします。'
    },
    operating_profit: {
      title: '営業利益（発生ベース）とキャッシュの違い',
      meaning: '営業利益は「今月稼いだ売上（2ヶ月後入金）」から「今月の経費」を引いた帳簿上の儲けです。一方、キャッシュは「2ヶ月前の売上の入金」と「今月の全支出」による実際の現金増減を指します。',
      tip: '利益が黒字でも、先行投資や急な増員が重なると現金だけが先に減ります。財務タブで「損益」と「キャッシュ」の両方を並べて確認する習慣が安定経営の鍵です。'
    },
    occupancy: {
      title: '病床稼働率と受入上限',
      meaning: '病院の全ベッドのうち、実際に患者様が入院している割合です。受入方針で目標を上げても、地域の需要（集患力）や医師1人あたり14床の限界を超えることはできません。',
      tip: '稼働率85%を超えると現場の疲労度が急上昇し、必要看護師数も増えます。通常は「標準（80%）」を軸に、疲労が溜まったら「ゆとり（70%）」へ落として調整するのが堅実です。'
    },
    fatigue: {
      title: 'スタッフ疲労度',
      meaning: '医師・看護師・職員の業務負荷の蓄積度合い（0〜100%）です。70%以上の危険水準に達すると、月末決算の後に突発離職や医療事故が高確率で発生します。',
      tip: '受入方針の緩和、月1回の「福利厚生（-18pt）」、看護補助者（クラーク）配置、電子カルテDX導入で抑えられます。看護師が抜けて基準割れする前に早めのケアが重要です。'
    },
    labor_ratio: {
      title: '人件費率',
      meaning: '医業収益（売上）に対してスタッフの給与合計が占める割合です。日本の急性期病院では45〜55%前後が標準的で、58%を超えると利益を圧迫しやすくなります。',
      tip: '単に人員を減らすのではなく、看護基準の昇格・平均在院日数の短縮・レセプト点検AIなどで1床あたりの単価を引き上げると、手厚い人員のまま人件費率を健全化できます。'
    },
    regional_support: {
      title: '地域支持率（シェア）',
      meaning: 'この医療圏の住民や医療機関から当院がどれほど信頼され選ばれているかを示す指標（0〜100%）です。高いほど全診療領域の集患力が高まります。',
      tip: '医療の質を高く保ち、上位看護基準や地域包括ケア・地域連携室を整備すると毎月着実に上昇します。医療事故や行政指導を受けると大きく下落するため注意が必要です。'
    },
    ward_units: {
      title: '病棟ユニット（10床単位・ケアミックス）',
      meaning: '病床を10床＝1ユニットとして「一般急性期」「整形外科」「脳卒中」「地域包括ケア」に割り振る経営手法です。同じ病床だけを増やすと地域需要の上限で空きベッドが出ます。',
      tip: '競合が弱い空白領域へユニットを転換するのが勝ち筋です。特に「地域包括ケア」は13対1固定で看護師負担を軽くしつつ、院内転棟で他急性期の在院日数も短縮できます。'
    },
    tier_lag: {
      title: '看護基準の届出タイムラグ・特別入院基本料',
      meaning: '上位の看護基準（例：10対1→7対1）への昇格は届出審査のため翌月からの適用になります。一方、基準割れによる降格は当月から即時適用されます。',
      tip: '15対1すら下回る人員不足や、医療の質15以下が2ヶ月連続すると「行政指導（特別入院基本料：1.2万/日・集患激減）」へ転落するため、人員余裕と質の維持が不可欠です。'
    },
    star_doctors: {
      title: 'スター医師（専門医ヘッドハンティング）',
      meaning: '通常の医師枠に加えて招聘できる、突出した専門スキルを持つ名医です。診療領域の単価や集患力、医療安全、在院日数短縮を大きく強化できます。',
      tip: '高額な月給に加え、各自に「在籍維持条件（設備・ユニット・疲労上限等）」があります。条件未達が3ヶ月続くと不満が限界に達して電撃退局するため、受け入れ環境を整えてから招聘するのが鉄則です。'
    },
    org_governance: {
      title: '組織ガバナンス（部門間セクショナリズム）',
      meaning: '病床数が100床を超えると、診療科・看護部・事務部の縦割り意識が強まり「組織摩擦度（0〜100%）」が蓄積します。35%を超えると在院日数悪化・医療の質低下・材料費ロスを招きます。',
      tip: '「投資・融資」タブの組織マネジメント施策（副院長登用・多職種カンファレンス・統合DPC分析室・病院機能評価）の導入や、単発の部門間調整会議（-20pt）で摩擦を抑えられます。'
    },
    fee_revision: {
      title: '診療報酬改定（2年ごとの4月施行）',
      meaning: '国の医療政策に基づき2年に1度、診療単価や施設基準の算定要件が見直されます。施行の3ヶ月前（1月）に「改定骨子案」が事前予告されます。',
      tip: '予告を確認したら施行までの3ヶ月間に、優遇される病棟ユニットへの転換や要件を満たす人員・DX投資を先回りして準備するのが名院長の腕の見せ所です。'
    },
    hospital_mode: {
      title: '開設主体モード（民間医療法人 vs 公立病院）',
      meaning: '民間モードは即時意思決定・独立採算・3月法人税28%・銀行格付けが特徴。公立モードは二次救急義務・割高人件費・リストラ不可・公募/議会承認タイムラグ・3月自治体繰入金・地域信頼度が特徴です。',
      tip: '公立モードでは中盤の決裁イベントで「地方独立行政法人化（独法化）」を実現すると、タイムラグ解消や給与柔軟化によって一気に経営改革を加速できます。'
    },
    bank_rating: {
      title: '銀行格付け（S〜D：民間モード）',
      meaning: '営業利益率と自己資本比率（資産に対する借入バランス）から金融機関が評価する信用格付けです。Sランクは金利優遇・融資枠拡大、Dランクは新規融資停止となります。',
      tip: '過剰な借入や赤字継続を避け、高い営業利益率と手元キャッシュを維持することでS〜A格付けを保てます。'
    },
    corporate_tax: {
      title: '法人税等（9月中間・3月確定納付・特別償却）',
      meaning: '民間医療法人では9月決算で上半期課税所得の14%を中間納付し、3月決算で年間課税所得の28%から中間納付分を差し引いた残額を現金納付します。増床や大型設備投資の35%は特別償却として当年度の課税所得から控除されます。',
      tip: '成長投資を実行した年度ほど特別償却で税負担が軽くなります。8月・2月には翌月の予定納税額と手元現金を確認し、納税後にキャッシュが500万円未満にならないよう資金を確保してください。'
    },
    public_trust: {
      title: '地域信頼度・不採算コスト・繰入金（公立モード）',
      meaning: '議会および地域住民からの信任度（初期50・20以下で議会解任）です。公立直営は不採算義務コスト（月6万/床＋救急待機費）により構造赤字となり、赤字月は信頼度が低下します。',
      tip: '3月の自治体繰入金は赤字時に「基礎1,000万＋赤字額の70%（上限3,000万）」を補填、実質黒字時は基礎1,000万のみ支給されます。実質黒字達成で信頼度+10＆議会承認1ヶ月短縮、独法化で不採算コスト半減＆ラグ解消が可能です。'
    },
    executives: {
      title: '院内役員（事務長・看護部長）と忠誠度',
      meaning: '利益と資金繰りを守る「事務長」と、現場と看護配置を守る「看護部長」の2名の固定役員です。通常時（忠誠度31以上）は事務長が通常経費-5%、看護部長が突発離職率-20%の常時バフをもたらします。',
      tip: '忠誠度30以下で「予兆（警告）」、10以下で独断の「暴走イベント」が発生します。財務重視と現場重視のバランスを取り、二択の対立決裁でも片方の不満が溜まりすぎないよう配分してください。'
    }
  };

  // ==========================================================================
  // 決裁イベントごとの専門用語補足（経営参謀メモ用）
  // ==========================================================================
  const DECISION_GLOSSARY = {
    generic_drugs: '【後発医薬品（ジェネリック）】特許切れの安価な医薬品です。材料費率（売上に占める薬品・資材費の割合）を永続的に下げ、毎月の利益と現金流出を同時に改善します。',
    medical_assoc_hotline: '【紹介専用ホットライン（前方連携）】近隣の診療所から重症患者を優先紹介してもらう窓口です。集患力が高まることで、在院日数を短縮しても高い稼働率を維持しやすくなります。',
    university_doctor: '【大学医局からの医師派遣】人材紹介会社を通さず採用費0円・割安な給与で医師を増員できます。医師1名あたり12〜14床が目安のため、将来の増床を見据えた戦力補強になります。',
    care_facility_pact: '【後方連携・MSW（医療ソーシャルワーカー）】治療後の転院先を介護施設と協定で確保する取り組みです。退院が早まって平均在院日数が縮み、1日あたり診療単価が上がります。',
    demo_equipment_lease: '【デモ機リース】最新機器を初期投資なしで3ヶ月試用する契約です。毎月のリース料は発生しますが、一時的に医療の質と集患力を底上げできます。',
    nurse_night_shift: '【夜勤手当・離職対策】看護師の定着は施設基準（10対1・7対1）維持の生命線です。1人あたりの月給固定費は上がりますが、月末の突発離職による単価急落リスクを抑えられます。',
    health_checkup_shift: '【健診・人間ドック枠】保険診療に頼らない高採算の付帯収益です。毎月の売上が底上げされますが、一般外来縮小による地域からの評判低下とのトレードオフになります。',
    infection_control: '【院内感染対策・医療安全】感染防止プロトコルの徹底により、医療の質を高めつつ、高額賠償や信用失墜を招く医療事故の発生確率を永続的に下げます。',
    local_media_coverage: '【メディア密着取材】地域の認知度と集患力を一気に高める好機ですが、取材対応で現場が疲弊し、20%の確率で現場の不備が報じられ評判を落とすリスクがあります。',
    qc_circle_support: '【QCサークル（業務改善活動）】現場スタッフ主導で退院調整や業務手順を見直す活動です。少額の予算支援で平均在院日数の短縮と現場の疲労軽減を両立できます。',
    direct_recruiting: '【リファラル採用・自社採用】高額な人材紹介会社の手数料を抑える仕組みです。これから7対1昇格や増床に向けて看護師等を大量採用する予定があるほど回収効果が高まります。',
    night_emergency_triage: '【救急トリアージ】緊急度に応じて受入を振り分ける運用です。重症集中にすれば在院日数短縮と疲労軽減に効き、全面受入にすれば集患力と評判が伸びます。',
    priv_main_bank: '【メインバンク協調融資】銀行格付けと財務健全性を背景に、長期的な借入金利を引き下げる交渉です。規模拡大で融資を活用するほど利息軽減効果が大きくなります。',
    priv_group_senior: '【サ高住・関連施設連携】医療法人グループでサービス付き高齢者向け住宅を連携させる戦略です。退院先の確保による在院短縮と地域包括ケア稼働を同時に高めます。',
    priv_exec_bonus: '【決算賞与・役員報酬配分】民間法人ならではの利益配分決裁です。職員へ還元して離職と疲労を抑えるか、内部留保を厚くして納税・投資に備えるかの判断です。',
    priv_tax_planning: '【期末節税・前倒し投資】3月決算で営業利益の28%が法人税として流出する前に、院内環境改善へ投資して課税所得を圧縮するオーナー経営の財務戦略です。',
    pub_assembly_grill: '【市議会・決算特別委員会】公立病院は税金（繰入金）が投入されるため、赤字や運営体制について議会で厳しい説明責任を問われます。地域信頼度に直結する局面です。',
    pub_mayor_pediatric: '【政策医療（小児・周産期）】民間病院では不採算で維持しにくい地域必須の診療科です。引き受ければ議会・住民の信頼と繰入金が増えますが現場負荷が高まります。',
    pub_indep_corp: '【地方独立行政法人化（独法化）】自治体直営から独立行政法人へ移行する抜本改革です。移行負荷はありますが、採用・投資のタイムラグ解消と人件費柔軟化が一挙に実現します。',
    pub_special_bond: '【地方企業債（特別起債枠）】自治体の信用力で発行する超低利の長期資金です。民間融資より大幅に低い金利で運転・投資資金を確保できます。',
    exec_conflict_night_budget: '【役員対立：夜勤応援 vs 予算凍結】事務長は人件・外注費の膨張を警戒し、看護部長は夜勤疲弊による離職ドミノを懸念しています。選んだ側の忠誠度が上がり、反対側は低下します。',
    exec_conflict_bed_policy: '【役員対立：繁忙期フル稼働 vs 病棟休息】稼働を上げれば短期収益は伸びますが現場の疲労が跳ね上がります。両役員の現在の忠誠度と疲労水準を見比べて判断してください。',
    exec_conflict_equip_spend: '【役員対立：看護支援機器更新 vs 延命修理】省力化機器の一括更新は現金流出が大きい反面、看護現場の業務負荷と医療安全を大きく改善します。',
    exec_conflict_nurse_agency: '【役員対立：紹介会社緊急補充 vs 内部やりくり】割高な紹介手数料を払って即戦力を入れるか、現金を守って現場に踏ん張ってもらうかの経営判断です。'
  };

  // ==========================================================================
  // ユーティリティ
  // ==========================================================================
  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function round1(val) {
    return Math.round(val * 10) / 10;
  }

  function formatMan(val, withSign = false) {
    const rounded = Math.round(val);
    const abs = Math.abs(rounded);
    const sign = rounded < 0 ? '-' : withSign && rounded > 0 ? '+' : '';
    if (abs >= 10000) {
      const oku = Math.floor(abs / 10000);
      const rem = abs % 10000;
      if (rem === 0) return `${sign}${oku}億`;
      return `${sign}${oku}億${rem.toLocaleString('ja-JP')}万`;
    }
    return `${sign}${abs.toLocaleString('ja-JP')}万`;
  }

  function formatManYen(val, withSign = false) {
    return `${formatMan(val, withSign)}円`;
  }

  function getHospitalStageInfo(beds) {
    if (beds >= 300) return HOSPITAL_STAGES[3];
    if (beds >= 100) return HOSPITAL_STAGES[2];
    return HOSPITAL_STAGES[1];
  }

  function getFeeRevisionDef(id) {
    return FEE_REVISIONS.find((r) => r.id === id) || null;
  }

  function addChronicle(tag, title, detail, major = false, customDateLabel) {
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

  function evaluateHospitalRank(s, proj) {
    // 100点満点（病床25 + 財務25 + 質＆支持率25 + 体制＆ガバナンス25）
    const targetBeds = s.beds >= 300 ? 500 : 100;
    const bedScore = Math.min(25, Math.round((s.beds / targetBeds) * 25));

    const cashScore = Math.min(13, Math.max(0, Math.round((s.cash / (s.beds * 80)) * 13)));
    const profitScore = Math.min(12, Math.max(0, Math.round((s.cumulativeOperatingProfit / Math.max(3000, s.turn * 350)) * 12)));
    const financeScore = cashScore + profitScore;

    const qualityScore = Math.round((proj.effectiveQuality / 100) * 15);
    const supportScore = Math.round((proj.regionalSupport / 100) * 10);
    const brandScore = qualityScore + supportScore;

    const tierScore = proj.tier.id === '7' ? 10 : proj.tier.id === '10' ? 6 : 2;
    const fatScore = s.fatigue < 45 ? 6 : s.fatigue < 65 ? 3 : 0;
    const govScore = (s.orgFriction || 0) < 35 ? 5 : (s.orgFriction || 0) < 60 ? 2 : 0;
    const starScore = Math.min(4, (s.starDoctors || []).length * 2);
    const orgScore = tierScore + fatScore + govScore + starScore;

    const totalScore = clamp(bedScore + financeScore + brandScore + orgScore, 0, 100);
    const pubMode = isPublicMode(s);
    const realWins = Number(s.realProfitYears) || 0;
    let rank = 'C';
    let label = pubMode ? '再建途上の公立病院' : '再建途上の民間病院';
    if (totalScore >= 85) {
      rank = 'S';
      if (pubMode) {
        label = realWins >= 1 ? '公立病院再建の伝説的名管理者' : '地域医療を支える名門公立病院長';
      } else {
        label = s.beds >= 500 ? '伝説の巨大基幹病院・名理事長' : '独立採算を極めた伝説的名理事長';
      }
    } else if (totalScore >= 70) {
      rank = 'A';
      if (pubMode) {
        label = realWins >= 1 ? '実質黒字達成・公立病院改革の名管理者' : '地域から絶大な信頼を得る公立病院';
      } else {
        label = '地域屈指の優良民間急性期病院';
      }
    } else if (totalScore >= 55) {
      rank = 'B';
      label = pubMode ? '地域に根差した安定公立病院' : '安定した地域中核民間病院';
    }
    return {
      rank,
      label,
      totalScore,
      breakdown: { bedScore, financeScore, brandScore, orgScore }
    };
  }

  function formatDateLabel(year, month) {
    return `${year}年目 ${month}月`;
  }

  function getSeasonInfo(month) {
    if (month === 4) {
      return { tag: '4月 採用30%OFF', hireDiscount: 0.7, demandMod: 0.0, fatigueMod: 0 };
    }
    if (month === 12 || month === 1 || month === 2) {
      return { tag: '冬季感染症期', hireDiscount: 1.0, demandMod: 0.08, fatigueMod: 4 };
    }
    if (month === 7 || month === 8) {
      return { tag: '夏季救急増', hireDiscount: 1.0, demandMod: 0.03, fatigueMod: 1 };
    }
    return { tag: '', hireDiscount: 1.0, demandMod: 0.0, fatigueMod: 0 };
  }

  function getStarDoctorDef(id) {
    return STAR_DOCTORS.find((d) => d.id === id) || null;
  }

  function getStarDoctorSlots(s) {
    if (s.beds >= 400) return 7;
    if (s.beds >= 300) return 6;
    if (s.beds >= 200) return 5;
    if (s.beds >= 100) return 4;
    if (s.beds >= 80) return 3;
    return 2;
  }

  function pickInitialScoutPool(activeList) {
    const activeIds = new Set((activeList || []).map((x) => x.id));
    const available = STAR_DOCTORS.filter((d) => !activeIds.has(d.id));
    const shuffled = available.slice().sort(() => Math.random() - 0.5);
    return shuffled.slice(0, 3).map((d) => d.id);
  }

  function getStarDoctorTotals(s) {
    const res = {
      count: 0,
      totalSalary: 0,
      totalCapacity: 0,
      domainUnitMult: { general: 0, ortho: 0, stroke: 0, community: 0 },
      domainDemandBonus: { general: 0, ortho: 0, stroke: 0, community: 0 },
      alosDelta: 0,
      rehabRevenueMult: 0,
      extraMonthlyRevenue: 0,
      revenueBoostRate: 0,
      materialRateDelta: 0,
      hireCostMult: 1.0,
      fatigueMonthly: 0,
      qualityMonthly: 0,
      turnoverRiskMult: 1.0,
      accidentRiskMult: 1.0
    };
    const list = Array.isArray(s.starDoctors) ? s.starDoctors : [];
    for (const entry of list) {
      const def = getStarDoctorDef(entry.id);
      if (!def) continue;
      res.count += 1;
      res.totalSalary += def.salary;
      res.totalCapacity += def.doctorCapacity;
      const ef = def.effects || {};
      if (ef.domainUnitMult) {
        for (const k of Object.keys(ef.domainUnitMult)) {
          res.domainUnitMult[k] = (res.domainUnitMult[k] || 0) + ef.domainUnitMult[k];
        }
      }
      if (ef.domainDemandBonus) {
        for (const k of Object.keys(ef.domainDemandBonus)) {
          res.domainDemandBonus[k] = (res.domainDemandBonus[k] || 0) + ef.domainDemandBonus[k];
        }
      }
      if (ef.allDomainDemandBonus) {
        for (const k of WARD_UNIT_ORDER) {
          res.domainDemandBonus[k] += ef.allDomainDemandBonus;
        }
      }
      if (ef.alosDelta) res.alosDelta += ef.alosDelta;
      if (ef.rehabRevenueMult) res.rehabRevenueMult += ef.rehabRevenueMult;
      if (ef.extraMonthlyRevenue) res.extraMonthlyRevenue += ef.extraMonthlyRevenue;
      if (ef.revenueBoostRate) res.revenueBoostRate += ef.revenueBoostRate;
      if (ef.materialRateDelta) res.materialRateDelta += ef.materialRateDelta;
      if (ef.hireCostMult) res.hireCostMult *= ef.hireCostMult;
      if (ef.fatigueMonthly) res.fatigueMonthly += ef.fatigueMonthly;
      if (ef.qualityMonthly) res.qualityMonthly += ef.qualityMonthly;
      if (ef.turnoverRiskMult) res.turnoverRiskMult *= ef.turnoverRiskMult;
      if (ef.accidentRiskMult) res.accidentRiskMult *= ef.accidentRiskMult;
    }
    return res;
  }

  function checkStarDoctorRequirement(def, s, proj) {
    const req = def.requirements || {};
    const units = getWardUnits(s);
    const soft = s.softInvestments || {};
    const missing = [];

    if (req.facilities) {
      for (const fid of req.facilities) {
        if (!s.facilities[fid]) {
          const fObj = FACILITIES.find((x) => x.id === fid);
          missing.push(`${fObj ? fObj.name : fid}未導入`);
        }
      }
    }
    if (req.minWardUnits) {
      for (const uid of Object.keys(req.minWardUnits)) {
        if ((units[uid] || 0) < req.minWardUnits[uid]) {
          missing.push(`${WARD_UNITS[uid].shortName}ユニット不足`);
        }
      }
    }
    if (req.facilityOrTherapists) {
      const { facility, minTherapists } = req.facilityOrTherapists;
      if (!s.facilities[facility] && s.staff.therapist < minTherapists) {
        missing.push(`リハ室拡張またはPT${minTherapists}名以上`);
      }
    }
    if (req.softInvestments) {
      for (const sid of req.softInvestments) {
        if (!soft[sid]) {
          const sObj = SOFT_INVESTMENTS.find((x) => x.id === sid);
          missing.push(`${sObj ? sObj.name : sid}未導入`);
        }
      }
    }
    if (typeof req.maxFatigue === 'number' && s.fatigue >= req.maxFatigue) {
      missing.push(`疲労度${req.maxFatigue}%以上`);
    }
    if (req.minNurseTier === '7') {
      const ok7 = proj && (proj.tier.id === '7' || (proj.qualifiedTier && proj.qualifiedTier.id === '7'));
      if (!ok7) missing.push('7対1基準未達');
    }

    return {
      met: missing.length === 0,
      missingText: missing.join(' / ')
    };
  }

  function getTotalStaff(s) {
    const starCount = Array.isArray(s.starDoctors) ? s.starDoctors.length : 0;
    return s.staff.doctor + s.staff.nurse + s.staff.therapist + s.staff.admin + starCount;
  }

  function getHireCost(s, roleKey) {
    const base = STAFF_DEFS[roleKey].hireCost;
    const season = getSeasonInfo(s.month);
    const modMult = s.decisionMods ? s.decisionMods.hireCostMult : 1.0;
    const starMult = getStarDoctorTotals(s).hireCostMult;
    return Math.max(5, Math.round(base * season.hireDiscount * modMult * starMult));
  }

  function getTempBuffTotals(s) {
    const totals = {
      qualityBonus: 0,
      demandBonus: 0,
      alosBonus: 0,
      fatigueBonus: 0,
      monthlyCost: 0,
      revenueBonus: 0,
      maxOccCap: 1.0
    };
    const buffs = Array.isArray(s.tempBuffs) ? s.tempBuffs : [];
    for (const b of buffs) {
      totals.qualityBonus += b.qualityBonus || 0;
      totals.demandBonus += b.demandBonus || 0;
      totals.alosBonus += b.alosBonus || 0;
      totals.fatigueBonus += b.fatigueBonus || 0;
      totals.monthlyCost += b.monthlyCost || 0;
      totals.revenueBonus += b.revenueBonus || 0;
      if (typeof b.maxOccCap === 'number' && b.maxOccCap > 0) {
        totals.maxOccCap = Math.min(totals.maxOccCap, b.maxOccCap);
      }
    }
    return totals;
  }

  function getExecutiveStatus(loyalty) {
    const val = clamp(Math.round(Number(loyalty) || 0), 0, 100);
    if (val <= 10) return 'rampage';
    if (val <= 30) return 'warning';
    return 'normal';
  }

  function ensureExecutivesState(s) {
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

  function getExecutiveMods(s) {
    const execs = ensureExecutivesState(s);
    const aSt = execs.admin.status;
    const nSt = execs.nursing.status;
    return {
      adminLoyalty: execs.admin.loyalty,
      adminStatus: aSt,
      nursingLoyalty: execs.nursing.loyalty,
      nursingStatus: nSt,
      // 事務長バフ：通常時 通常経費 -5% / 予兆 -2% / 暴走 0%
      adminExpenseDiscountRate: aSt === 'normal' ? 0.05 : aSt === 'warning' ? 0.02 : 0,
      // 看護部長バフ：通常時 突発離職率 -20% / 予兆 0% / 暴走 +15%
      nursingTurnoverMult: nSt === 'normal' ? 0.80 : nSt === 'warning' ? 1.00 : 1.15
    };
  }

  function getRegion(s) {
    return REGIONS[s.regionId] || REGIONS.suburb_aging;
  }

  function getWardUnits(s) {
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

  function getTierById(id) {
    if (id === 'special') return SPECIAL_TIER;
    return NURSE_TIERS.find((t) => t.id === id) || NURSE_TIERS[1];
  }

  function isPublicMode(s) {
    return s && s.hospitalMode === 'public';
  }

  function hasPendingLag(s) {
    return isPublicMode(s) && !s.publicIndepCorp;
  }

  function getApprovalMonths(s) {
    return s.publicMeritBonus ? 1 : 2;
  }

  function getSalaryMultiplier(s) {
    if (!isPublicMode(s)) return 1.0;
    const drift = clamp(Number(s.publicWageDrift) || 0, 0, 0.20);
    if (s.publicIndepCorp) {
      // 独法化後は給与体系柔軟化（割増+4%＋累積昇給の半分）
      return round1((1.04 + drift * 0.5) * 1000) / 1000;
    }
    return round1((1.12 + drift) * 1000) / 1000;
  }

  function getPublicPolicyCost(s, totalBeds) {
    if (!isPublicMode(s)) return 0;
    const perBed = s.publicIndepCorp ? 3 : 6; // 直営：月6万/床、独法化後：半減（月3万/床）
    const erDutyCost = s.facilities && s.facilities.er ? (s.publicIndepCorp ? 55 : 110) : 0; // 公的二次救急24時間待機コスト
    return totalBeds * perBed + erDutyCost;
  }

  function getAnnualSubsidyEstimate(s, fyRealProfit = null) {
    const baseGrant = 1000 + (Number(s.publicExtraSubsidy) || 0);
    const realProfit = typeof fyRealProfit === 'number' ? fyRealProfit : (Number(s.fiscalYearOperatingProfit) || 0);
    if (realProfit < 0) {
      const deficitCover = Math.min(3000, Math.round(Math.abs(realProfit) * 0.70));
      return baseGrant + deficitCover;
    }
    return baseGrant;
  }

  function applyPrivateDepreciationBonus(cost) {
    if (isPublicMode(state) || !cost || cost <= 0) return 0;
    const ded = Math.round(cost * 0.35);
    state.taxDeductionBonus = (Number(state.taxDeductionBonus) || 0) + ded;
    return ded;
  }

  function evaluateBankRating(s, opProfit = null, totalRevenue = null) {
    const debt = getLoanBalance(s);
    const rec = Array.isArray(s.receivables) ? (s.receivables[0] || 0) + (s.receivables[1] || 0) : 0;
    const estAssets = Math.max(1000, Math.max(0, s.cash) + rec + s.beds * 55);
    const equityRatio = clamp((estAssets - debt) / estAssets, 0, 1);

    let margin = 0.05;
    if (typeof opProfit === 'number' && typeof totalRevenue === 'number' && totalRevenue > 0) {
      margin = opProfit / totalRevenue;
    } else if (Array.isArray(s.history) && s.history.length > 0) {
      const last = s.history[s.history.length - 1];
      if (last && last.revenue > 0) margin = last.operatingProfit / last.revenue;
    }

    if (s.adminPenaltyActive || s.cash <= 0 || (equityRatio < 0.22 && margin < -0.02)) {
      return { grade: 'D', rateMod: 0.002, limitMult: 0, label: '融資停止', equityRatio };
    }
    if (margin >= 0.12 && equityRatio >= 0.70 && s.quality >= 65) {
      return { grade: 'S', rateMod: -0.0005, limitMult: 1.15, label: '最優良先', equityRatio };
    }
    if (margin >= 0.06 && equityRatio >= 0.55 && s.quality >= 55) {
      return { grade: 'A', rateMod: -0.0002, limitMult: 1.05, label: '優良先', equityRatio };
    }
    if (margin >= 0 && equityRatio >= 0.38) {
      return { grade: 'B', rateMod: 0, limitMult: 1.0, label: '標準先', equityRatio };
    }
    return { grade: 'C', rateMod: 0.0008, limitMult: 0.70, label: '要注意先', equityRatio };
  }

  function getLoanInterestRate(s, bankRating = null) {
    if (isPublicMode(s)) {
      // 公立病院：自治体信用による地方企業債（年利約2.0%・独法化後は2.4%）
      return s.publicIndepCorp ? 0.002 : 0.00167;
    }
    const rating = bankRating || evaluateBankRating(s);
    // 民間：基本年利4.5%（質50未満6.0%）＋銀行格付け補正－メインバンク優遇
    const base = s.quality < 50 ? 0.005 : 0.00375;
    const discount = Number(s.bankRateDiscount) || 0;
    return clamp(base + rating.rateMod - discount, 0.0015, 0.0075);
  }

  function getLoanBalance(s) {
    return s.loans.reduce((sum, l) => sum + l.remaining, 0);
  }

  function getLoanLimit(s, bankRating = null) {
    if (s.adminPenaltyActive) return 0; // 行政指導中は新規借入不可
    const qualityFactor = s.quality < 40 ? 0.6 : 1.0;
    // 段階的な融資審査枠（初手3,000万無双を防止）
    let baseLimit;
    if (s.turn <= 3) {
      baseLimit = Math.min(1500, s.beds * 30);
    } else if (s.turn <= 6) {
      baseLimit = s.beds * 60;
    } else {
      baseLimit = s.beds * 100;
    }
    if (isPublicMode(s)) {
      // 公立病院は自治体起債枠（やや厚め）
      return Math.round(baseLimit * 1.15);
    }
    const rating = bankRating || evaluateBankRating(s);
    if (rating.grade === 'D') return 0; // 格付けDは新規融資停止
    return Math.round(baseLimit * qualityFactor * rating.limitMult);
  }

  function getMonthlyLoanPayment(s, bankRating = null) {
    const rate = getLoanInterestRate(s, bankRating);
    let principal = 0;
    let interest = 0;
    for (const loan of s.loans) {
      if (loan.remaining <= 0) continue;
      const p = Math.min(loan.remaining, loan.monthlyPrincipal);
      const i = Math.round(loan.remaining * rate);
      principal += p;
      interest += i;
    }
    return { principal, interest, total: principal + interest, monthlyRate: rate };
  }

  function requiredNursesFor(patients, ratio) {
    return Math.ceil((patients / ratio) * 5.0);
  }

  function requiredNursesForUnits(unitPatients, acuteRatio, tertiaryErActive = false) {
    const weightedAcute =
      (unitPatients.general || 0) * WARD_UNITS.general.nurseWorkloadMult +
      (unitPatients.ortho || 0) * WARD_UNITS.ortho.nurseWorkloadMult +
      (unitPatients.stroke || 0) * WARD_UNITS.stroke.nurseWorkloadMult;
    const reqAcute = weightedAcute > 0 ? Math.ceil((weightedAcute / acuteRatio) * 5.0) : 0;
    const commP = unitPatients.community || 0;
    const reqComm = commP > 0 ? Math.ceil((commP / 13) * 5.0) : 0;
    const reqTertiary = tertiaryErActive ? 15 : 0; // 救命救急センター専任高度看護枠
    return reqAcute + reqComm + reqTertiary;
  }

  // ==========================================================================
  // 純粋関数：当月の稼働・収益・支出・負荷シミュレーション（STEP 3 Part A）
  // （ホーム予報・人事シミュレーター・競合マップ・月末確定処理で完全に共通化）
  // ==========================================================================
  function calculateMonthProjection(s) {
    const policy = POLICIES[s.policy] || POLICIES.standard;
    const season = getSeasonInfo(s.month);
    const region = getRegion(s);
    const units = getWardUnits(s);
    const soft = s.softInvestments || {};
    const gov = s.govInvestments || {};
    const mods = s.decisionMods || createDefaultDecisionMods();
    const temp = getTempBuffTotals(s);
    const star = getStarDoctorTotals(s);
    const effectiveQuality = clamp(s.quality + temp.qualityBonus, 0, 100);
    const regionalSupport = clamp(typeof s.regionalSupport === 'number' ? s.regionalSupport : 30, 0, 100);

    const totalUnits = Math.max(1, units.general + units.ortho + units.stroke + units.community);
    const totalBeds = totalUnits * 10;
    const stageInfo = getHospitalStageInfo(totalBeds);
    const acuteUnitsCount = units.general + units.ortho + units.stroke;
    const orthoShare = totalUnits > 0 ? units.ortho / totalUnits : 0;
    const communityAlosBonus = Math.min(1.8, units.community * 0.6);

    // 適用中の診療報酬改定（2年ごと4月施行）
    const activeRevId = s.activeRevision && s.activeRevision.id ? s.activeRevision.id : null;
    const activeRevDef = activeRevId ? getFeeRevisionDef(activeRevId) : null;
    const tier7MaxAlos = activeRevId === 'strict_acute' ? 14.5 : 16.0;

    // 組織ガバナンス（100床以上で縦割り摩擦が稼働）
    const orgFriction = totalBeds >= 100 ? clamp(Number(s.orgFriction) || 0, 0, 100) : 0;
    let govFrictionRelief = 0;
    let govMaint = 0;
    let govAlosDelta = 0;
    let govRevenueBoost = 0;
    let govMaterialDelta = 0;
    let govTurnoverMult = 1.0;
    for (const g of GOVERNANCE_INVESTMENTS) {
      if (!gov[g.id]) continue;
      govFrictionRelief += g.frictionDelta || 0;
      govMaint += g.monthlyCost || 0;
      govAlosDelta += g.alosDelta || 0;
      govRevenueBoost += g.revenueBoost || 0;
      govMaterialDelta += g.materialDelta || 0;
      if (g.turnoverMult) govTurnoverMult *= g.turnoverMult;
    }

    const hasYuki = Array.isArray(s.starDoctors) && s.starDoctors.some((x) => x.id === 'yuki');
    const hasPmi = Array.isArray(s.tempBuffs) && s.tempBuffs.some((b) => b.id === 'ma_pmi');
    let orgFrictionDelta = 0;
    if (totalBeds >= 100) {
      const scaleFriction = 2 + Math.floor((totalBeds - 100) / 50) * 2;
      const starFactionFriction = star.count >= 3 ? Math.round((star.count - 2) * 1.5) : 0;
      const pmiFriction = hasPmi ? 4 : 0;
      const yukiRelief = hasYuki ? -3 : 0;
      orgFrictionDelta = Math.round(scaleFriction + starFactionFriction + pmiFriction + yukiRelief + govFrictionRelief);
    }

    const govExcess = Math.max(0, orgFriction - 35);
    const govAlosPenalty = govExcess > 0 ? round1((govExcess / 65) * 2.2) : 0;
    const govMaterialPenalty = govExcess > 0 ? (govExcess / 65) * 0.03 : 0;
    const govFatiguePenalty = govExcess > 0 ? Math.floor(govExcess / 20) : 0;
    const govQualityPenalty = govExcess > 0 ? Math.floor(govExcess / 15) : 0;

    // 1. 平均在院日数（ALOS）・ユニット別獲得患者数・看護基準を安定収束させる
    const baseAlos = 20.5;
    const orthoRehabBoost = 1.0 + orthoShare * 0.35;
    const rehabFactor = (s.facilities.rehab ? 1.25 : 1.0) * (soft.early_rehab_protocol ? 1.15 : 1.0) * orthoRehabBoost;
    const rehabReduction = Math.min(5.2, (s.staff.therapist / (totalBeds / 10)) * 3.0) * rehabFactor;
    const adminReduction = Math.min(1.5, (s.staff.admin / (totalBeds / 10)) * 1.0) + (s.facilities.liaison ? 1.2 : 0);
    const softAlosReduction = soft.clinical_path ? 0.8 : 0;
    const decisionAlosDelta = mods.alosDelta + temp.alosBonus + star.alosDelta + govAlosDelta;
    const fatigueAlosPenalty = s.fatigue > 60 ? (s.fatigue - 60) * 0.05 : 0;

    const activeTier = getTierById(s.activeNurseTierId || '10');
    let alos = clamp(
      baseAlos - (rehabReduction + activeTier.alosBonus + adminReduction + softAlosReduction + communityAlosBonus) + decisionAlosDelta + fatigueAlosPenalty + govAlosPenalty,
      10.0,
      28.0
    );

    const effectiveDoctorCount = s.staff.doctor + star.totalCapacity;
    const doctorLimit = clamp((effectiveDoctorCount * 14) / totalBeds, 0.25, 1.0);
    const penaltyDemandHit = s.adminPenaltyActive ? 0.45 : 0;

    // ステージ進化による広域医療圏スケール＋M&A獲得需要パイ
    const stageDemandScale = stageInfo.demandScale;
    const maPerDomainBonus = (Number(s.maCount) || 0) * 15;
    const tertiaryDemandBonus = s.tertiaryErActive ? 0.15 : 0;

    let domainStats = {};
    let unitPatients = { general: 0, ortho: 0, stroke: 0, community: 0 };
    let avgPatients = totalBeds * policy.targetRate;
    let actualRate = policy.targetRate;
    let demandLimit = 0.80;
    let qualifiedTier = NURSE_TIERS[1];
    let appliedTier = activeTier;
    let pendingUpgradeTier = null;

    for (let iter = 0; iter < 3; iter++) {
      const turnoverDrag = alos < 14.0 ? (14.0 - alos) * 0.015 : 0;
      const globalDemandBonus =
        (soft.front_sales ? 0.05 : 0) +
        (s.facilities.liaison ? 0.05 : 0) +
        tertiaryDemandBonus +
        season.demandMod +
        s.clinicLinkBonus +
        mods.demandDelta +
        temp.demandBonus -
        s.incidentDemandPenalty -
        turnoverDrag;

      // まず急性期3領域の獲得患者数を算出（地域包括ケアの院内転棟需要に使うため）
      let acutePatientsSum = 0;
      let totalDemandCapPatients = 0;
      domainStats = {};
      unitPatients = { general: 0, ortho: 0, stroke: 0, community: 0 };

      for (const domId of ['general', 'ortho', 'stroke']) {
        const regDom = region.domains[domId];
        const scaledPotential = Math.round(regDom.potentialPatients * stageDemandScale + maPerDomainBonus);
        const beds = units[domId] * 10;
        let domFacilityBonus = 0;
        if (domId === 'general') {
          if (s.facilities.er) domFacilityBonus += 0.15;
          if (s.facilities.ctmri) domFacilityBonus += 0.05;
        } else if (domId === 'ortho') {
          if (s.facilities.rehab) domFacilityBonus += 0.10;
          if (s.facilities.ctmri) domFacilityBonus += 0.05;
        } else if (domId === 'stroke') {
          domFacilityBonus += s.facilities.ctmri ? 0.20 : -0.25;
        }

        const competitiveness = clamp(
          0.68 +
            (effectiveQuality / 100) * 0.48 +
            (regionalSupport / 100) * 0.30 +
            globalDemandBonus +
            domFacilityBonus +
            (star.domainDemandBonus[domId] || 0) -
            penaltyDemandHit,
          0.18,
          1.35
        );
        const compFactor = 1.0 - regDom.competition * 0.42;
        const maxPatients = Math.max(0, scaledPotential * competitiveness * compFactor);

        const domDemandRate = beds > 0 ? clamp(maxPatients / beds, 0.15, 0.98) : 0;
        const domActualRate = beds > 0 ? clamp(Math.min(policy.targetRate, domDemandRate, doctorLimit, temp.maxOccCap), 0.15, 0.98) : 0;
        const domAvgPatients = beds * domActualRate;

        unitPatients[domId] = domAvgPatients;
        acutePatientsSum += domAvgPatients;
        if (beds > 0) totalDemandCapPatients += Math.min(beds, maxPatients);

        domainStats[domId] = {
          id: domId,
          beds,
          units: units[domId],
          potentialPatients: scaledPotential,
          competition: regDom.competition,
          maxPatients: round1(maxPatients),
          demandRate: domDemandRate,
          actualRate: domActualRate,
          avgPatients: round1(domAvgPatients)
        };
      }

      // 地域包括ケア（community）：地域需要＋院内急性期からの転棟受け皿シナジー
      {
        const domId = 'community';
        const regDom = region.domains[domId];
        const scaledPotential = Math.round(regDom.potentialPatients * stageDemandScale + maPerDomainBonus);
        const beds = units.community * 10;
        const domFacilityBonus = (s.facilities.liaison ? 0.12 : 0) + (s.facilities.rehab ? 0.05 : 0);
        const competitiveness = clamp(
          0.68 +
            (effectiveQuality / 100) * 0.44 +
            (regionalSupport / 100) * 0.32 +
            globalDemandBonus +
            domFacilityBonus +
            (star.domainDemandBonus.community || 0) -
            penaltyDemandHit,
          0.20,
          1.35
        );
        const compFactor = 1.0 - regDom.competition * 0.42;
        const internalTransferDemand = units.community > 0 ? acutePatientsSum * 0.22 : 0;
        const maxPatients = Math.max(0, scaledPotential * competitiveness * compFactor + internalTransferDemand);

        const domDemandRate = beds > 0 ? clamp(maxPatients / beds, 0.15, 0.98) : 0;
        const domActualRate = beds > 0 ? clamp(Math.min(policy.targetRate, domDemandRate, doctorLimit, temp.maxOccCap), 0.15, 0.98) : 0;
        const domAvgPatients = beds * domActualRate;

        unitPatients.community = domAvgPatients;
        if (beds > 0) totalDemandCapPatients += Math.min(beds, maxPatients);

        domainStats.community = {
          id: 'community',
          beds,
          units: units.community,
          potentialPatients: scaledPotential,
          competition: regDom.competition,
          maxPatients: round1(maxPatients),
          demandRate: domDemandRate,
          actualRate: domActualRate,
          avgPatients: round1(domAvgPatients),
          internalTransfer: round1(internalTransferDemand)
        };
      }

      avgPatients = unitPatients.general + unitPatients.ortho + unitPatients.stroke + unitPatients.community;
      actualRate = totalBeds > 0 ? clamp(avgPatients / totalBeds, 0.15, 0.98) : 0.5;
      demandLimit = totalBeds > 0 ? clamp(totalDemandCapPatients / totalBeds, 0.15, 0.98) : 0.8;

      // 実績で満たしている看護基準（qualifiedTier）の判定（15対1未満は SPECIAL_TIER）
      qualifiedTier = SPECIAL_TIER;
      for (const candidate of NURSE_TIERS) {
        if (acuteUnitsCount === 0 && candidate.ratio < 13) continue;
        const reqN = requiredNursesForUnits(unitPatients, candidate.ratio, Boolean(s.tertiaryErActive));
        const maxAlosReq = candidate.id === '7' ? tier7MaxAlos : candidate.maxAlos;
        if (s.staff.nurse >= reqN && alos <= maxAlosReq) {
          qualifiedTier = candidate;
          break;
        }
      }

      // 届出タイムラグ適用：降格・行政指導は即時適用、昇格は翌月適用（当月は申請中）
      pendingUpgradeTier = null;
      if (s.adminPenaltyActive || qualifiedTier.id === 'special') {
        appliedTier = SPECIAL_TIER;
      } else if (qualifiedTier.order > activeTier.order) {
        appliedTier = qualifiedTier; // 降格は即時
      } else if (qualifiedTier.order < activeTier.order) {
        appliedTier = activeTier; // 昇格は1ヶ月タイムラグ
        pendingUpgradeTier = qualifiedTier;
      } else {
        appliedTier = activeTier;
      }

      // ALOS再計算（適用中基準の短縮＋地域包括ケア院内転棟短縮＋ガバナンス摩擦）
      const totalReduction = Math.min(
        11.5,
        rehabReduction + appliedTier.alosBonus + adminReduction + softAlosReduction + communityAlosBonus
      );
      alos = clamp(baseAlos - totalReduction + decisionAlosDelta + fatigueAlosPenalty + govAlosPenalty, 10.0, 28.0);
    }

    const reqCurrentTierNurses =
      appliedTier.id === 'special'
        ? requiredNursesForUnits(unitPatients, 15, Boolean(s.tertiaryErActive))
        : requiredNursesForUnits(unitPatients, appliedTier.ratio, Boolean(s.tertiaryErActive));
    const nurseMargin = s.staff.nurse - reqCurrentTierNurses;

    // 2. ユニット別 収入計算（発生ベース：2ヶ月後入金＋診療報酬改定テーマ反映）
    const patientDays = avgPatients * 30;
    const alosUnitMod = clamp(1.0 + (18.0 - alos) * 0.025, 0.80, 1.22);
    const isPenaltyRate = appliedTier.id === 'special';

    // 診療報酬改定の領域別・全体補正
    let revStrictMult = 1.0;
    if (activeRevId === 'strict_acute') {
      revStrictMult = appliedTier.id === '7' ? 1.06 : 0.97;
    }
    const dxInstalledCount = (s.facilities.dx ? 1 : 0) + (soft.receipt_ai ? 1 : 0) + (soft.nursing_clerk ? 1 : 0);
    const revDxGlobalMult = activeRevId === 'dx_efficiency' ? (dxInstalledCount >= 2 ? 1.05 : 0.97) : 1.0;

    const unitRevenues = { general: 0, ortho: 0, stroke: 0, community: 0 };
    for (const domId of WARD_UNIT_ORDER) {
      const uDef = WARD_UNITS[domId];
      const pDays = unitPatients[domId] * 30;
      if (pDays <= 0) continue;

      let revDomMult = 1.0;
      if (activeRevId === 'rehab_outcome') {
        if (domId === 'ortho') revDomMult = 1.10;
        else if (domId === 'general') revDomMult = 0.97;
      } else if (activeRevId === 'emergency_critical') {
        if (domId === 'stroke') revDomMult = 1.14;
        else if (domId === 'community') revDomMult = 0.95;
      } else if (activeRevId === 'community_shift') {
        if (domId === 'community') revDomMult = 1.12;
        else if (domId === 'general' && appliedTier.id !== '7') revDomMult = 0.96;
      }

      if (domId === 'community') {
        const commDaily = isPenaltyRate ? 1.20 : uDef.fixedDailyRate;
        const starUnitMult = 1.0 + (star.domainUnitMult.community || 0);
        unitRevenues.community = pDays * commDaily * starUnitMult * revDomMult * revDxGlobalMult * s.feeRevisionMod;
      } else {
        let synergyMult = 1.0;
        if (domId === 'stroke') {
          synergyMult = s.facilities.ctmri ? 1.10 : 0.85;
        }
        const starUnitMult = 1.0 + (star.domainUnitMult[domId] || 0);
        unitRevenues[domId] =
          pDays * appliedTier.baseUnit * uDef.unitRateMult * alosUnitMod * synergyMult * starUnitMult * revStrictMult * revDomMult * revDxGlobalMult * s.feeRevisionMod;
      }
    }

    const inpatientRevenue =
      unitRevenues.general + unitRevenues.ortho + unitRevenues.stroke + unitRevenues.community;

    // リハビリテーション加算（整形シナジー＋白石玲奈＋改定）
    const baseRehabCapCoeff = s.facilities.rehab ? 0.24 : 0.16;
    const rehabDemandCap =
      (unitPatients.general + unitPatients.stroke + unitPatients.community) * baseRehabCapCoeff +
      unitPatients.ortho * baseRehabCapCoeff * 1.35;
    const effectiveTherapists = Math.min(s.staff.therapist, rehabDemandCap);
    const revRehabMult = activeRevId === 'rehab_outcome' ? 1.25 : 1.0;
    const rehabUnit = (s.facilities.rehab ? 80 : 65) * (1.0 + orthoShare * 0.25 + star.rehabRevenueMult) * revRehabMult;
    const rehabRevenue = effectiveTherapists * rehabUnit * revDxGlobalMult * s.feeRevisionMod;

    // 設備・施設基準加算＋地域医療支援病院加算＋救命救急センター加算＋付帯収益
    const revErMult = activeRevId === 'emergency_critical' ? 1.20 : 1.0;
    const revLiaisonMult = activeRevId === 'community_shift' ? 1.30 : 1.0;
    const erRevenue = s.facilities.er && units.general > 0 ? (220 + (unitPatients.general + unitPatients.stroke) * 3.0) * revErMult : 0;
    const tertiaryErRevenue = s.tertiaryErActive ? (1400 + avgPatients * 6.0) * revErMult : 0;
    const ctmriRevenue = s.facilities.ctmri ? avgPatients * 4.5 : 0;
    const liaisonRevenue = s.facilities.liaison ? avgPatients * 2.5 * revLiaisonMult : 0;
    const supportHospitalQualified = totalBeds >= 100 && regionalSupport >= 50 && Boolean(s.facilities.liaison);
    const supportHospitalRevenue = supportHospitalQualified ? patientDays * 0.15 : 0;
    const extraRevenue = mods.extraMonthlyRevenue + temp.revenueBonus + star.extraMonthlyRevenue;
    const facilityAddonRevenue =
      (erRevenue + tertiaryErRevenue + ctmriRevenue + liaisonRevenue + supportHospitalRevenue) * revDxGlobalMult * s.feeRevisionMod + extraRevenue;

    const grossRevenue = inpatientRevenue + rehabRevenue + facilityAddonRevenue;

    // 事務スタッフ適正数によるレセプト査定ロス ＋ レセプトAI/DPC分析室/スター医師査定対策
    const reqAdmin = Math.max(1, Math.ceil(totalBeds / 10) - (s.facilities.dx ? 1 : 0));
    const adminShortage = Math.max(0, reqAdmin - s.staff.admin);
    const billingLossRate = Math.min(0.12, adminShortage * 0.03);
    const billingLoss = grossRevenue * billingLossRate;
    const boostRate = (soft.receipt_ai ? 0.03 : 0) + star.revenueBoostRate + govRevenueBoost;
    const receiptAiBonus = boostRate > 0 ? (grossRevenue - billingLoss) * boostRate : 0;

    const totalRevenue = Math.round(grossRevenue - billingLoss + receiptAiBonus);

    // 3. 定常支出計算（当月キャッシュアウト：公立給与係数・規模の不経済・ガバナンス保守・救命センター保守含む）
    const salaryMult = getSalaryMultiplier(s);
    const discountedDoctors = Math.min(s.staff.doctor, mods.doctorSalaryDiscountCount);
    const doctorBasePayroll = s.staff.doctor * STAFF_DEFS.doctor.salary - discountedDoctors * 30;
    const doctorPayroll = Math.round(doctorBasePayroll * salaryMult);
    const nurseUnitSalary = Math.round((STAFF_DEFS.nurse.salary + mods.nurseSalaryDelta) * salaryMult);
    const therapistUnitSalary = Math.round(STAFF_DEFS.therapist.salary * salaryMult);
    const adminUnitSalary = Math.round(STAFF_DEFS.admin.salary * salaryMult);
    const doctorUnitSalary = Math.round(STAFF_DEFS.doctor.salary * salaryMult);
    const nursePayroll = s.staff.nurse * nurseUnitSalary;
    const payroll =
      doctorPayroll +
      star.totalSalary +
      nursePayroll +
      s.staff.therapist * therapistUnitSalary +
      s.staff.admin * adminUnitSalary;

    // ユニット別加重材料費率（決裁＋スター医師＋DPC分析室＋組織摩擦ロス）
    const baseMaterialRate = clamp(0.25 + mods.materialRateDelta + star.materialRateDelta + govMaterialDelta + govMaterialPenalty, 0.16, 0.35);
    let weightedMaterialDelta = 0;
    if (inpatientRevenue > 0) {
      for (const domId of WARD_UNIT_ORDER) {
        weightedMaterialDelta += (unitRevenues[domId] / inpatientRevenue) * WARD_UNITS[domId].materialRateDelta;
      }
    }
    const materialRate = clamp(baseMaterialRate + weightedMaterialDelta, 0.14, 0.38);
    const materialCost = Math.round(totalRevenue * materialRate);

    let facilityMaint = 0;
    for (const f of FACILITIES) {
      if (s.facilities[f.id]) facilityMaint += f.monthlyCost;
    }
    let softMaint = 0;
    for (const sf of SOFT_INVESTMENTS) {
      if (soft[sf.id]) softMaint += sf.monthlyCost;
    }
    let unitMaint = 0;
    for (const domId of WARD_UNIT_ORDER) {
      unitMaint += units[domId] * WARD_UNITS[domId].monthlyMaint;
    }
    const tertiaryMaint = s.tertiaryErActive ? 350 : 0;
    // 規模の不経済（100床超で管理間接費が段階発生）
    const overheadCost =
      totalBeds <= 90 ? 0 :
      totalBeds < 300 ? Math.round((totalBeds - 90) * 3.0) :
      Math.round(630 + (totalBeds - 290) * 4.5);

    // 公立病院モード：政策医療・不採算義務コスト（独法化前は病床×6万＋救急待機110万、独法化後は半減）
    const publicPolicyCost = getPublicPolicyCost(s, totalBeds);

    // Ver 2.0：事務長バフ（通常時：通常運営・外注経費を -5% 圧縮、予兆時 -2%、暴走時 0%）
    const execMods = getExecutiveMods(s);
    const regularOperatingFixed =
      totalBeds * 12 + 250 + 100 + facilityMaint + softMaint + unitMaint + govMaint + tertiaryMaint + overheadCost;
    const adminExpenseSaving = Math.round(regularOperatingFixed * execMods.adminExpenseDiscountRate);

    const bedAndFixedCost =
      regularOperatingFixed - adminExpenseSaving + publicPolicyCost + temp.monthlyCost;

    const operatingExpense = payroll + materialCost + bedAndFixedCost;
    const operatingProfit = totalRevenue - operatingExpense;
    const bankRating = evaluateBankRating(s, operatingProfit, totalRevenue);
    const loanPayment = getMonthlyLoanPayment(s, bankRating);
    const regularOutflow = operatingExpense + loanPayment.total;

    // モード固有指標（民間：9月中間14%・3月確定残額28%＆投資35%特別償却／公立：実質収支連動繰入金）
    const projectedFyRealProfit = (Number(s.fiscalYearOperatingProfit) || 0) + operatingProfit;
    const taxableFy = Math.max(0, projectedFyRealProfit - (Number(s.taxDeductionBonus) || 0));
    const interimPaid = Number(s.fiscalYearInterimTaxPaid) || 0;
    const isFirstHalf = s.month >= 4 && s.month <= 9;
    const nextTaxMonth = isFirstHalf ? 9 : 3;
    const estimatedNextTax = !isPublicMode(s)
      ? (isFirstHalf ? Math.round(taxableFy * 0.14) : Math.max(0, Math.round(taxableFy * 0.28) - interimPaid))
      : 0;
    const estimatedMarchTax = !isPublicMode(s)
      ? Math.max(0, Math.round(taxableFy * 0.28) - interimPaid)
      : 0;
    const estimatedAnnualSubsidy = isPublicMode(s) ? getAnnualSubsidyEstimate(s, projectedFyRealProfit) : 0;

    // 4. 疲労度変動予測
    let fatigueDelta = 0;
    if (actualRate <= 0.72) fatigueDelta -= 8;
    else if (actualRate <= 0.82) fatigueDelta -= 1;
    else if (actualRate <= 0.85) fatigueDelta += 4;
    else if (actualRate <= 0.90) fatigueDelta += 10;
    else fatigueDelta += 18;

    const doctorSafePatients = effectiveDoctorCount * 12;
    if (avgPatients > doctorSafePatients) {
      fatigueDelta += (avgPatients - doctorSafePatients) * 1.2;
    }

    if (appliedTier.id === 'special') {
      fatigueDelta += 12;
    } else if (appliedTier.id === '15') {
      fatigueDelta += 8;
    } else if (nurseMargin < 2) {
      fatigueDelta += 4;
    }

    if (adminShortage > 0) {
      fatigueDelta += 3;
    }

    const routineReliefRaw = (s.facilities.dx ? -4 : 0) + (soft.nursing_clerk ? -3 : 0);
    const routineRelief = actualRate > 0.85 ? Math.round(routineReliefRaw * 0.5) : routineReliefRaw;
    fatigueDelta += routineRelief;

    if (s.facilities.er) fatigueDelta += 4;
    if (s.tertiaryErActive) fatigueDelta += 5;

    let unitFatigue = 0;
    for (const domId of WARD_UNIT_ORDER) {
      unitFatigue += units[domId] * WARD_UNITS[domId].fatigueDeltaPerUnit;
    }
    fatigueDelta += unitFatigue;
    fatigueDelta += season.fatigueMod + mods.fatigueMonthlyDelta + temp.fatigueBonus + star.fatigueMonthly + govFatiguePenalty;
    fatigueDelta = Math.round(fatigueDelta);

    // 5. 月末予測キャッシュ・医療圏シェア（民間：9月中間/3月確定納税、公立：3月自治体繰入金を予測に反映）
    const inflow = s.receivables[0];
    const scheduledTaxCashOut = (!isPublicMode(s) && (s.month === 9 || s.month === 3)) ? estimatedNextTax : 0;
    const marchTaxCashOut = scheduledTaxCashOut;
    const marchSubsidyCashIn = (isPublicMode(s) && s.month === 3) ? estimatedAnnualSubsidy : 0;
    const projectedEndCash = s.cash + inflow + marchSubsidyCashIn - regularOutflow - scheduledTaxCashOut;
    const laborRatio = totalRevenue > 0 ? Math.round((payroll / totalRevenue) * 100) : 0;
    const regionTotalPotential = WARD_UNIT_ORDER.reduce((sum, id) => sum + domainStats[id].potentialPatients, 0);
    const regionSharePct = regionTotalPotential > 0 ? Math.min(100, Math.round((avgPatients / regionTotalPotential) * 100)) : 0;

    return {
      policy,
      season,
      region,
      stageInfo,
      units,
      domainStats,
      unitPatients,
      effectiveQuality,
      regionalSupport,
      regionSharePct,
      orgFriction,
      orgFrictionDelta,
      govAlosPenalty,
      govQualityPenalty,
      govTurnoverMult,
      activeRevDef,
      tier7MaxAlos,
      supportHospitalQualified,
      overheadCost,
      publicPolicyCost,
      execMods,
      adminExpenseSaving,
      execOccCap: temp.maxOccCap,
      salaryMult,
      doctorUnitSalary,
      nurseUnitSalary,
      therapistUnitSalary,
      adminUnitSalary,
      bankRating,
      projectedFyRealProfit,
      nextTaxMonth,
      estimatedNextTax,
      estimatedMarchTax,
      estimatedAnnualSubsidy,
      scheduledTaxCashOut,
      marchTaxCashOut,
      marchSubsidyCashIn,
      demandLimit,
      doctorLimit,
      effectiveDoctorCount: round1(effectiveDoctorCount),
      starTotals: star,
      actualRate,
      avgPatients,
      patientDays,
      alos: round1(alos),
      alosUnitMod: round1(alosUnitMod * 100) / 100,
      alosUnitModRaw: alosUnitMod,
      tier: appliedTier,
      qualifiedTier,
      pendingUpgradeTier,
      isAdminPenalty: s.adminPenaltyActive || appliedTier.id === 'special',
      reqCurrentTierNurses,
      nurseMargin,
      rehabDemandCap: round1(rehabDemandCap),
      effectiveTherapists: round1(effectiveTherapists),
      reqAdmin,
      adminShortage,
      billingLossRate,
      inpatientRevenue: Math.round(inpatientRevenue),
      rehabRevenue: Math.round(rehabRevenue),
      facilityAddonRevenue: Math.round(facilityAddonRevenue),
      receiptAiBonus: Math.round(receiptAiBonus),
      billingLoss: Math.round(billingLoss),
      totalRevenue,
      payroll,
      discountedDoctors,
      materialRate,
      materialCost,
      bedAndFixedCost,
      facilityMaint,
      softMaint,
      unitMaint,
      tempMonthlyCost: temp.monthlyCost,
      loanPayment,
      operatingExpense,
      operatingProfit,
      regularOutflow,
      inflow,
      projectedEndCash,
      fatigueDelta,
      laborRatio
    };
  }

  // ==========================================================================
  // プレイヤーアクション（公立モード：公募・議会承認キュー含む）
  // ==========================================================================
  function isQueued(kind, targetId = null) {
    const q = Array.isArray(state.pendingQueue) ? state.pendingQueue : [];
    return q.some((item) => item.kind === kind && (targetId === null || item.targetId === targetId));
  }

  function getQueuedBedAdditions() {
    const q = Array.isArray(state.pendingQueue) ? state.pendingQueue : [];
    return q.reduce((sum, item) => sum + (Number(item.addBeds) || 0), 0);
  }

  function enqueuePendingItem(item) {
    if (!Array.isArray(state.pendingQueue)) state.pendingQueue = [];
    state.pendingQueue.push(item);
  }

  function applyPendingItem(item, events = null, dateLabel = null) {
    const logLabel = dateLabel || formatDateLabel(state.year, state.month);
    let bedsAdded = false;

    if (item.kind === 'hire') {
      const def = STAFF_DEFS[item.roleKey];
      if (!def) return false;
      const n = Math.max(1, Math.floor(item.count || 1));
      state.staff[item.roleKey] += n;
      const msg = `【公募着任】${def.name} ${n}名が正式に着任しました。`;
      addLog('good', msg, logLabel);
      if (events) events.push({ type: 'good', text: msg });
    } else if (item.kind === 'expand10') {
      const addBeds = Math.min(10, MAX_BEDS - state.beds);
      if (addBeds > 0) {
        state.beds += addBeds;
        state.wardUnits = getWardUnits(state);
        state.wardUnits.general += Math.floor(addBeds / 10);
        bedsAdded = true;
        const msg = `【議会承認完了】病棟増床（+${addBeds}床・総病床 ${state.beds}床）が稼働開始しました。`;
        addLog('good', msg, logLabel);
        if (events) events.push({ type: 'good', text: msg });
      }
    } else if (item.kind === 'wing50') {
      const addBeds = Math.min(item.addBeds || 50, MAX_BEDS - state.beds);
      if (addBeds > 0) {
        state.beds += addBeds;
        state.wardUnits = getWardUnits(state);
        state.wardUnits.general += Math.floor(addBeds / 10);
        bedsAdded = true;
        const msg = `【議会承認完了】新病棟（+${addBeds}床・総病床 ${state.beds}床）が落成・稼働開始しました。`;
        addLog('good', msg, logLabel);
        addChronicle('新棟', `新病棟落成（+${addBeds}床・総病床 ${state.beds}床）`, '議会承認を経て大規模増床が稼働しました。', false, logLabel);
        if (events) events.push({ type: 'good', text: msg });
      }
    } else if (item.kind === 'tertiary_er') {
      if (!state.tertiaryErActive) {
        state.tertiaryErActive = true;
        state.quality = clamp(state.quality + 8, 0, 100);
        state.regionalSupport = clamp(state.regionalSupport + 6, 0, 100);
        const msg = '【議会承認完了】救命救急センター（三次救急・ICU併設）が稼働開始しました（医療の質 +8）。';
        addLog('good', msg, logLabel);
        addChronicle('開設', '三次救命救急センター（ICU併設）開設', '議会承認を経て地域最後の砦となる高度救命体制を確立しました。', true, logLabel);
        if (events) events.push({ type: 'good', text: msg });
      }
    } else if (item.kind === 'ma100') {
      if (state.beds + 100 <= MAX_BEDS) {
        state.beds += 100;
        state.maCount = (state.maCount || 0) + 1;
        state.wardUnits = getWardUnits(state);
        state.wardUnits.general += 4;
        state.wardUnits.ortho += 2;
        state.wardUnits.stroke += 1;
        state.wardUnits.community += 3;
        state.staff.doctor += 5;
        state.staff.nurse += 32;
        state.staff.therapist += 5;
        state.staff.admin += 6;
        state.tempBuffs.push({
          id: 'ma_pmi',
          name: `M&A統合（PMI第${state.maCount}次）`,
          monthsLeft: 6,
          fatigueBonus: 5,
          monthlyCost: 250
        });
        bedsAdded = true;
        const msg = `【議会承認完了】周辺病院の統合（+100床・職員48名引継・総病床 ${state.beds}床）が完了しました。`;
        addLog('good', msg, logLabel);
        addChronicle('M&A', `周辺中小病院を統合（+100床・総病床 ${state.beds}床）`, '議会承認を経て既存職員48名と周辺医療圏の需要パイを獲得しました。', true, logLabel);
        if (events) events.push({ type: 'good', text: msg });
      }
    } else if (item.kind === 'facility') {
      const f = FACILITIES.find((x) => x.id === item.targetId);
      if (f && !state.facilities[f.id]) {
        state.facilities[f.id] = true;
        if (f.id === 'ctmri') state.quality = clamp(state.quality + 8, 0, 100);
        const msg = `【議会承認完了】大型設備「${f.name}」が稼働開始しました。`;
        addLog('good', msg, logLabel);
        if (events) events.push({ type: 'good', text: msg });
      }
    } else if (item.kind === 'gov') {
      const g = GOVERNANCE_INVESTMENTS.find((x) => x.id === item.targetId);
      if (g && (!state.govInvestments || !state.govInvestments[g.id])) {
        if (!state.govInvestments) state.govInvestments = {};
        state.govInvestments[g.id] = true;
        if (g.instantQuality) state.quality = clamp(state.quality + g.instantQuality, 0, 100);
        if (g.instantSupport) state.regionalSupport = clamp(state.regionalSupport + g.instantSupport, 0, 100);
        const msg = `【議会承認完了】組織ガバナンス施策「${g.name}」が稼働開始しました。`;
        addLog('good', msg, logLabel);
        if (events) events.push({ type: 'good', text: msg });
      }
    }
    return bedsAdded;
  }

  function flushPendingQueueOnIndepCorp() {
    const q = Array.isArray(state.pendingQueue) ? state.pendingQueue.slice() : [];
    state.pendingQueue = [];
    let bedsChanged = false;
    for (const item of q) {
      if (applyPendingItem(item, null)) bedsChanged = true;
    }
    if (bedsChanged) checkStageProgression();
  }

  function setPolicy(policyId) {
    if (!POLICIES[policyId] || state.isGameOver) return;
    state.policy = policyId;
    saveState();
    renderAll();
  }

  function hireStaff(roleKey, count = 1) {
    if (state.isGameOver) return;
    const n = Math.max(1, Math.floor(count));
    const def = STAFF_DEFS[roleKey];
    const unitCost = getHireCost(state, roleKey);
    const totalCost = unitCost * n;
    const salaryMult = getSalaryMultiplier(state);
    const baseSalary = roleKey === 'nurse' ? def.salary + (state.decisionMods ? state.decisionMods.nurseSalaryDelta : 0) : def.salary;
    const unitSalary = Math.round(baseSalary * salaryMult);
    if (state.cash < totalCost) {
      showToast(`手元現金が不足しています（${n}名採用に必要：${formatManYen(totalCost)}）`, true);
      return;
    }
    state.cash -= totalCost;
    state.monthlySpotSpend += totalCost;
    if (hasPendingLag(state)) {
      enqueuePendingItem({
        kind: 'hire',
        roleKey,
        count: n,
        label: `${def.name} ${n}名 公募採用`,
        monthsLeft: 1
      });
      addLog('info', `${def.name}${n}名の公募手続きを開始しました（採用費 ${formatManYen(totalCost)}／翌月着任）。`);
      saveState();
      renderAll();
      showToast(`${def.name} ${n}名を公募手配（翌月着任・-${formatMan(totalCost)}）`);
      return;
    }
    state.staff[roleKey] += n;
    addLog('info', `${def.name}を${n}名採用しました（採用費 ${formatManYen(totalCost)} / 月給 ${formatManYen(unitSalary)}/人）。`);
    saveState();
    renderAll();
    showToast(`${def.name}を${n}名採用（-${formatMan(totalCost)}）`);
  }

  function fillNursesForTier7() {
    if (state.isGameOver) return;
    const proj = calculateMonthProjection(state);
    const req7 = requiredNursesForUnits(proj.unitPatients, 7, Boolean(state.tertiaryErActive));
    const target = req7 + 2; // 安全余裕+2名
    const queuedNurses = (state.pendingQueue || [])
      .filter((x) => x.kind === 'hire' && x.roleKey === 'nurse')
      .reduce((s, x) => s + (x.count || 0), 0);
    const need = target - (state.staff.nurse + queuedNurses);
    if (need <= 0) {
      showToast('すでに7対1安全枠（余裕+2名以上）を満たしています');
      return;
    }
    hireStaff('nurse', need);
  }

  function adjustExecutiveLoyalty(execId, delta, reason) {
    const execs = ensureExecutivesState(state);
    const ex = execs[execId];
    if (!ex) return;
    ex.loyalty = clamp(Math.round(ex.loyalty + delta), 0, 100);
    ex.status = getExecutiveStatus(ex.loyalty);
    if (ex.loyalty >= 35) ex.warned = false;
    if (reason) ex.lastReason = reason;
  }

  function checkUnderstaffedExpansionTrigger(addBeds) {
    const proj = calculateMonthProjection(state);
    const units = Object.assign({}, proj.units);
    units.general += Math.round(addBeds / 10);
    const rate = Math.max(0.75, proj.actualRate);
    const nextPatients = {
      general: units.general * 10 * rate,
      ortho: units.ortho * 10 * rate,
      stroke: units.stroke * 10 * rate,
      community: units.community * 10 * rate
    };
    const ratio = proj.tier && proj.tier.ratio ? proj.tier.ratio : 10;
    const reqAfter = requiredNursesForUnits(nextPatients, ratio, Boolean(state.tertiaryErActive));
    if (state.staff.nurse < reqAfter) {
      if (!state.monthlyExecFlags) state.monthlyExecFlags = { understaffedExpand: false, harshCutCount: 0, welfareBoosted: false, repayBoosted: false };
      state.monthlyExecFlags.understaffedExpand = true;
      adjustExecutiveLoyalty('nursing', -8, '人員不足のまま増床');
      addLog('warn', `【看護部長不満】看護師不足のまま増床（必要約${reqAfter}名に対し現在${state.staff.nurse}名）したため、看護部長の忠誠度が低下しました（-8）。`);
    }
  }

  function dismissStaff(roleKey) {
    if (state.isGameOver) return;
    if (isPublicMode(state) && !state.publicIndepCorp) {
      showToast('公立病院（直営）では公務員身分保障により退職勧奨できません（独法化で解禁）', true);
      return;
    }
    const def = STAFF_DEFS[roleKey];
    if (state.staff[roleKey] <= def.minCount) {
      showToast(`${def.name}は最低${def.minCount}名必要なためこれ以上削減できません`, true);
      return;
    }
    const baseSalary = roleKey === 'nurse' ? def.salary + (state.decisionMods ? state.decisionMods.nurseSalaryDelta : 0) : def.salary;
    const unitSalary = Math.round(baseSalary * getSalaryMultiplier(state));
    const severance = unitSalary * 2;
    if (state.cash < severance) {
      showToast(`退職金（${formatManYen(severance)}）の支払資金が不足しています`, true);
      return;
    }
    state.cash -= severance;
    state.monthlySpotSpend += severance;
    state.staff[roleKey] -= 1;
    if (roleKey === 'doctor' && state.decisionMods && state.decisionMods.doctorSalaryDiscountCount > state.staff.doctor) {
      state.decisionMods.doctorSalaryDiscountCount = state.staff.doctor;
    }
    state.fatigue = clamp(state.fatigue + 5, 0, 100);
    state.quality = clamp(state.quality - 2, 0, 100);
    if (!state.monthlyExecFlags) state.monthlyExecFlags = { understaffedExpand: false, harshCutCount: 0, welfareBoosted: false, repayBoosted: false };
    state.monthlyExecFlags.harshCutCount += 1;
    adjustExecutiveLoyalty('nursing', -6, '退職勧奨の強行');
    addLog('warn', `${def.name}を1名退職勧奨しました（退職金 ${formatManYen(severance)}・疲労+5・医療の質-2・看護部長忠誠-6）。`);
    saveState();
    renderAll();
    showToast(`${def.name}を1名削減（退職金 -${formatMan(severance)}）`);
  }

  function executeWelfare() {
    if (state.isGameOver) return;
    if (state.welfareUsedThisMonth) {
      showToast('福利厚生施策は月1回まで実施可能です', true);
      return;
    }
    const cost = getTotalStaff(state) * 5;
    if (state.cash < cost) {
      showToast(`手元現金が不足しています（必要：${formatManYen(cost)}）`, true);
      return;
    }
    state.cash -= cost;
    state.monthlySpotSpend += cost;
    state.welfareUsedThisMonth = true;
    state.fatigue = clamp(state.fatigue - 18, 0, 100);
    state.quality = clamp(state.quality + 1, 0, 100);
    if (!state.monthlyExecFlags) state.monthlyExecFlags = { understaffedExpand: false, harshCutCount: 0, welfareBoosted: false, repayBoosted: false };
    state.monthlyExecFlags.welfareBoosted = true;
    adjustExecutiveLoyalty('nursing', 5, '福利厚生による現場ケア');
    addLog('good', `スタッフ慰労・福利厚生を実施（費用 ${formatManYen(cost)}・疲労度-18pt・医療の質+1・看護部長忠誠+5）。`);
    saveState();
    renderAll();
    showToast(`福利厚生を実施（疲労度 -18pt）`);
  }

  function checkStageProgression() {
    // 100床到達：STAGE 2 昇格
    if (state.beds >= 100 && state.highestStage < 2) {
      state.highestStage = 2;
      state.milestones.stage2 = true;
      addChronicle(
        '昇格',
        'STAGE 2「地域医療支援病院」へ昇格（100床到達）',
        '新棟建設（+50床）・一括採用UI・組織ガバナンス施策・広域集患が解放されました。',
        true
      );
      addLog('good', '【STAGE 2昇格】100床に到達し「地域医療支援病院」へ進化しました！新棟建設(+50床)・一括採用・組織ガバナンスが解放されます。');
      saveState();
      renderAll();
      showStagePromotionModal(2);
      return true;
    }

    // 300床到達：STAGE 3 昇格
    if (state.beds >= 300 && state.highestStage < 3) {
      state.highestStage = 3;
      state.milestones.stage3 = true;
      addChronicle(
        '昇格',
        'STAGE 3「高度急性期 基幹病院」へ昇格（300床到達）',
        '救命救急センター開設および周辺病院M&A（+100床一括統合）が解放されました。',
        true
      );
      addLog('good', '【STAGE 3昇格】300床に到達し「高度急性期 基幹病院」へ進化しました！救命救急センター・病院M&Aが解放されます。');
      saveState();
      renderAll();
      showStagePromotionModal(3);
      return true;
    }

    // 500床到達：完全制覇・豪華経営総括＆ランク評価モーダル
    if (state.beds >= MAX_BEDS && !state.milestones.conquest500) {
      state.milestones.conquest500 = true;
      addChronicle(
        '制覇',
        '500床の巨大基幹病院を完全制覇',
        `就任から${state.turn}ヶ月で病床数500床へ到達し、地域医療の頂点に立ちました。`,
        true
      );
      addLog('good', '【完全制覇】病床数500床の巨大基幹病院を完成させました！');
      saveState();
      renderAll();
      showChronicleSummaryModal('500床 完全制覇 経営総括レポート');
      return true;
    }
    return false;
  }

  function expandBeds() {
    if (state.isGameOver) return;
    const queuedBeds = getQueuedBedAdditions();
    if (state.beds + queuedBeds >= MAX_BEDS) {
      showToast(`最大病床数（${MAX_BEDS}床）に達しています（承認待ち含む）`, true);
      return;
    }
    const cost = 2000;
    if (state.cash < cost) {
      showToast(`増床資金が不足しています（必要：${formatManYen(cost)}）`, true);
      return;
    }
    state.cash -= cost;
    state.monthlySpotSpend += cost;
    checkUnderstaffedExpansionTrigger(10);
    if (hasPendingLag(state)) {
      const m = getApprovalMonths(state);
      enqueuePendingItem({ kind: 'expand10', addBeds: 10, label: '病棟増床（+10床）議会承認', monthsLeft: m });
      addLog('info', `病棟増床（+10床・整備費 ${formatManYen(cost)}）を議会へ上程しました（${m}ヶ月後稼働）。`);
      saveState();
      renderAll();
      showToast(`+10床増床を議会上程（${m}ヶ月後稼働）`);
      return;
    }
    const depDed = applyPrivateDepreciationBonus(cost);
    state.beds += 10;
    state.wardUnits = getWardUnits(state);
    state.wardUnits.general += 1;
    addLog('good', `病棟を拡張し、一般急性期ユニット+10床を増床しました（総病床 ${state.beds}床 / 整備費 ${formatManYen(cost)}${depDed > 0 ? ` / 特別償却控除 +${formatMan(depDed)}` : ''}）。`);
    saveState();
    renderAll();
    showToast(`病床数を ${state.beds}床 に増床しました`);
    checkStageProgression();
  }

  function buildNewWing50() {
    if (state.isGameOver) return;
    if (state.beds < 100) {
      showToast('新棟建設（+50床）は100床到達（STAGE 2）で解放されます', true);
      return;
    }
    const queuedBeds = getQueuedBedAdditions();
    const addBeds = Math.min(50, MAX_BEDS - state.beds - queuedBeds);
    if (addBeds <= 0) {
      showToast(`最大病床数（${MAX_BEDS}床）に達しています（承認待ち含む）`, true);
      return;
    }
    const cost = Math.round((addBeds / 50) * 8500);
    if (state.cash < cost) {
      showToast(`新棟建設資金が不足しています（必要：${formatManYen(cost)}）`, true);
      return;
    }
    state.cash -= cost;
    state.monthlySpotSpend += cost;
    checkUnderstaffedExpansionTrigger(addBeds);
    if (hasPendingLag(state)) {
      const m = getApprovalMonths(state);
      enqueuePendingItem({ kind: 'wing50', addBeds, label: `新病棟建設（+${addBeds}床）議会承認`, monthsLeft: m });
      addLog('info', `新病棟建設（+${addBeds}床・建設費 ${formatManYen(cost)}）を議会へ上程しました（${m}ヶ月後稼働）。`);
      saveState();
      renderAll();
      showToast(`新棟建設を議会上程（${m}ヶ月後稼働）`);
      return;
    }
    const depDed = applyPrivateDepreciationBonus(cost);
    state.beds += addBeds;
    state.wardUnits = getWardUnits(state);
    state.wardUnits.general += Math.floor(addBeds / 10);
    addLog('good', `新病棟を建設し +${addBeds}床を一括増床しました（総病床 ${state.beds}床 / 建設費 ${formatManYen(cost)}${depDed > 0 ? ` / 特別償却控除 +${formatMan(depDed)}` : ''}）。`);
    addChronicle('新棟', `新病棟落成（+${addBeds}床・総病床 ${state.beds}床）`, `建設費 ${formatManYen(cost)} を投じ大規模拡張を実施しました。`, false);
    saveState();
    renderAll();
    showToast(`新棟落成！+${addBeds}床（総 ${state.beds}床）`);
    checkStageProgression();
  }

  function openTertiaryErCenter() {
    if (state.isGameOver) return;
    if (state.beds < 300) {
      showToast('救命救急センター開設は300床到達（STAGE 3）で解放されます', true);
      return;
    }
    if (state.tertiaryErActive || isQueued('tertiary_er')) return;
    const cost = 15000;
    if (state.cash < cost) {
      showToast(`開設資金が不足しています（必要：${formatManYen(cost)}）`, true);
      return;
    }
    state.cash -= cost;
    state.monthlySpotSpend += cost;
    if (hasPendingLag(state)) {
      const m = getApprovalMonths(state);
      enqueuePendingItem({ kind: 'tertiary_er', label: '救命救急センター開設 議会承認', monthsLeft: m });
      addLog('info', `救命救急センター開設（${formatManYen(cost)}）を議会へ上程しました（${m}ヶ月後稼働）。`);
      saveState();
      renderAll();
      showToast(`救命救急センターを議会上程（${m}ヶ月後稼働）`);
      return;
    }
    const depDed = applyPrivateDepreciationBonus(cost);
    state.tertiaryErActive = true;
    state.quality = clamp(state.quality + 8, 0, 100);
    state.regionalSupport = clamp(state.regionalSupport + 6, 0, 100);
    addLog('good', `「救命救急センター（三次救急・ICU併設）」を開設しました（費用 ${formatManYen(cost)} / 保守 350万/月 / 医療の質 +8${depDed > 0 ? ` / 特別償却控除 +${formatMan(depDed)}` : ''}）。`);
    addChronicle('開設', '三次救命救急センター（ICU併設）開設', '地域最後の砦となる高度救命体制を確立しました。', true);
    saveState();
    renderAll();
    showToast('救命救急センターを開設しました');
  }

  function executeHospitalMA() {
    if (state.isGameOver) return;
    if (state.beds < 300) {
      showToast('病院M&Aは300床到達（STAGE 3）で解放されます', true);
      return;
    }
    const queuedBeds = getQueuedBedAdditions();
    if (state.beds + queuedBeds + 100 > MAX_BEDS) {
      showToast(`M&A（+100床）は残り病床枠が100床以上必要です（現在 ${state.beds + queuedBeds}/${MAX_BEDS}床）`, true);
      return;
    }
    const cost = 18000;
    if (state.cash < cost) {
      showToast(`買収資金が不足しています（必要：${formatManYen(cost)}）`, true);
      return;
    }
    state.cash -= cost;
    state.monthlySpotSpend += cost;
    if (hasPendingLag(state)) {
      const m = getApprovalMonths(state);
      enqueuePendingItem({ kind: 'ma100', addBeds: 100, label: '周辺病院統合（+100床）議会承認', monthsLeft: m });
      addLog('info', `周辺病院統合（+100床・買収費 ${formatManYen(cost)}）を議会へ上程しました（${m}ヶ月後稼働）。`);
      saveState();
      renderAll();
      showToast(`病院統合案件を議会上程（${m}ヶ月後稼働）`);
      return;
    }
    const depDed = applyPrivateDepreciationBonus(cost);
    state.beds += 100;
    state.maCount = (state.maCount || 0) + 1;
    state.wardUnits = getWardUnits(state);
    state.wardUnits.general += 4;
    state.wardUnits.ortho += 2;
    state.wardUnits.stroke += 1;
    state.wardUnits.community += 3;
    // 既存スタッフ引き継ぎ
    state.staff.doctor += 5;
    state.staff.nurse += 32;
    state.staff.therapist += 5;
    state.staff.admin += 6;
    // 6ヶ月PMI（文化・システム統合）負荷
    state.tempBuffs.push({
      id: 'ma_pmi',
      name: `M&A統合（PMI第${state.maCount}次）`,
      monthsLeft: 6,
      fatigueBonus: 5,
      monthlyCost: 250
    });
    addLog('good', `近隣病院をM&A統合しました（+100床・職員48名引継・需要パイ拡大 / 買収費 ${formatManYen(cost)}${depDed > 0 ? ` / 特別償却控除 +${formatMan(depDed)}` : ''} / 6ヶ月PMI負荷あり）。`);
    addChronicle('M&A', `周辺中小病院をM&A統合（+100床・総病床 ${state.beds}床）`, `買収費 ${formatManYen(cost)}。既存職員48名と周辺医療圏の需要パイを獲得しました。`, true);
    saveState();
    renderAll();
    showToast(`M&A完了！+100床（総 ${state.beds}床）`);
    checkStageProgression();
  }

  function buyGovernanceInvestment(govId) {
    if (state.isGameOver) return;
    if (state.beds < 100) {
      showToast('組織マネジメント施策は100床以上で解放されます', true);
      return;
    }
    const item = GOVERNANCE_INVESTMENTS.find((g) => g.id === govId);
    if (!item || (state.govInvestments && state.govInvestments[govId]) || isQueued('gov', govId)) return;
    if (state.cash < item.cost) {
      showToast(`導入資金が不足しています（必要：${formatManYen(item.cost)}）`, true);
      return;
    }
    state.cash -= item.cost;
    state.monthlySpotSpend += item.cost;
    if (hasPendingLag(state) && item.cost >= 1000) {
      const m = getApprovalMonths(state);
      enqueuePendingItem({ kind: 'gov', targetId: govId, label: `${item.name} 議会承認`, monthsLeft: m });
      addLog('info', `組織施策「${item.name}」（${formatManYen(item.cost)}）を議会へ上程しました（${m}ヶ月後稼働）。`);
      saveState();
      renderAll();
      showToast(`「${item.name}」を議会上程（${m}ヶ月後稼働）`);
      return;
    }
    const depDed = applyPrivateDepreciationBonus(item.cost);
    if (!state.govInvestments) state.govInvestments = {};
    state.govInvestments[govId] = true;
    if (item.instantQuality) state.quality = clamp(state.quality + item.instantQuality, 0, 100);
    if (item.instantSupport) state.regionalSupport = clamp(state.regionalSupport + item.instantSupport, 0, 100);
    addLog('good', `組織ガバナンス施策「${item.name}」を導入しました（初期 ${formatManYen(item.cost)} / 保守 ${formatManYen(item.monthlyCost)}/月${depDed > 0 ? ` / 特別償却控除 +${formatMan(depDed)}` : ''}）。`);
    saveState();
    renderAll();
    showToast(`「${item.name}」を導入しました`);
  }

  function executeGovernanceMeeting() {
    if (state.isGameOver) return;
    if (state.beds < 100) return;
    if (state.govMeetingUsedThisMonth) {
      showToast('部門間調整会議は月1回まで実施可能です', true);
      return;
    }
    const cost = 300;
    if (state.cash < cost) {
      showToast(`実施費用（${formatManYen(cost)}）が不足しています`, true);
      return;
    }
    state.cash -= cost;
    state.monthlySpotSpend += cost;
    state.govMeetingUsedThisMonth = true;
    state.orgFriction = clamp((state.orgFriction || 0) - 20, 0, 100);
    addLog('good', `全院ガバナンス刷新・部門間調整会議を実施（費用 ${formatManYen(cost)}・組織摩擦 -20pt）。`);
    saveState();
    renderAll();
    showToast('部門間調整会議を実施（組織摩擦 -20pt）');
  }

  function convertWardUnit(fromId, toId) {
    if (state.isGameOver) return;
    if (!WARD_UNITS[fromId] || !WARD_UNITS[toId] || fromId === toId) return;
    const units = getWardUnits(state);
    if (units[fromId] <= 0) {
      showToast(`転換元の「${WARD_UNITS[fromId].shortName}」ユニットがありません`, true);
      return;
    }
    const targetDef = WARD_UNITS[toId];
    if (state.cash < targetDef.convertCost) {
      showToast(`ユニット転換資金が不足しています（必要：${formatManYen(targetDef.convertCost)}）`, true);
      return;
    }
    state.cash -= targetDef.convertCost;
    state.monthlySpotSpend += targetDef.convertCost;
    const depDed = applyPrivateDepreciationBonus(targetDef.convertCost);
    units[fromId] -= 1;
    units[toId] += 1;
    state.wardUnits = units;
    if (units[convertSourceUnit] <= 0) {
      const nextSrc = WARD_UNIT_ORDER.find((id) => units[id] > 0) || 'general';
      convertSourceUnit = nextSrc;
    }
    addLog('good', `病棟10床を「${WARD_UNITS[fromId].shortName}」から「${targetDef.shortName}」へ機能転換しました（改装費 ${formatManYen(targetDef.convertCost)}${depDed > 0 ? ` / 特別償却控除 +${formatMan(depDed)}` : ''}）。`);
    saveState();
    renderAll();
    showToast(`${targetDef.shortName}ユニットへ転換（-${formatMan(targetDef.convertCost)}）`);
  }

  // スター医師（ヘッドハンティング）アクション
  function hireStarDoctor(docId) {
    if (state.isGameOver) return;
    const def = getStarDoctorDef(docId);
    if (!def) return;
    const active = Array.isArray(state.starDoctors) ? state.starDoctors : [];
    const maxSlots = getStarDoctorSlots(state);
    if (active.length >= maxSlots) {
      showToast(`スター医師の在籍枠（最大${maxSlots}名）が満員です`, true);
      return;
    }
    if (active.some((x) => x.id === docId)) return;
    if (state.cash < def.signCost) {
      showToast(`契約金が不足しています（必要：${formatManYen(def.signCost)}）`, true);
      return;
    }
    state.cash -= def.signCost;
    state.monthlySpotSpend += def.signCost;
    state.starDoctors = active.concat([
      {
        id: def.id,
        dissatisfaction: 0,
        monthsRemaining: def.contractMonths
      }
    ]);
    state.scoutPool = (state.scoutPool || []).filter((id) => id !== docId);
    addLog('good', `スター医師「${def.name}（${def.title}）」を招聘しました（契約金 ${formatManYen(def.signCost)} / 月給 ${formatManYen(def.salary)}）。`);
    addChronicle('招聘', `スター医師「${def.name}」招聘`, `${def.title}（${def.domainTag}）が着任しました。`, false);
    saveState();
    renderAll();
    showToast(`${def.name}医師を招聘しました（-${formatMan(def.signCost)}）`);
  }

  function dismissStarDoctor(docId) {
    if (state.isGameOver) return;
    const def = getStarDoctorDef(docId);
    if (!def) return;
    const active = Array.isArray(state.starDoctors) ? state.starDoctors : [];
    if (!active.some((x) => x.id === docId)) return;
    const penalty = def.salary; // 契約解除違約金：月給1ヶ月分
    if (state.cash < penalty) {
      showToast(`契約解除の違約金（${formatManYen(penalty)}）が不足しています`, true);
      return;
    }
    state.cash -= penalty;
    state.monthlySpotSpend += penalty;
    state.starDoctors = active.filter((x) => x.id !== docId);
    state.quality = clamp(state.quality - 1, 0, 100);
    addLog('warn', `スター医師「${def.name}」との契約を解除しました（違約金 ${formatManYen(penalty)}・医療の質 -1）。`);
    saveState();
    renderAll();
    showToast(`${def.name}医師との契約を解除しました`);
  }

  function extendStarContract(docId) {
    if (state.isGameOver) return;
    const def = getStarDoctorDef(docId);
    if (!def || !def.contractMonths) return;
    const entry = (state.starDoctors || []).find((x) => x.id === docId);
    if (!entry) return;
    if (state.cash < def.signCost) {
      showToast(`契約更新料が不足しています（必要：${formatManYen(def.signCost)}）`, true);
      return;
    }
    state.cash -= def.signCost;
    state.monthlySpotSpend += def.signCost;
    entry.monthsRemaining = (entry.monthsRemaining || 0) + def.contractMonths;
    addLog('info', `${def.name}医師の契約を +${def.contractMonths}ヶ月延長しました（更新料 ${formatManYen(def.signCost)}）。`);
    saveState();
    renderAll();
    showToast(`${def.name}医師の契約を延長しました`);
  }

  function refreshScoutPoolPaid() {
    if (state.isGameOver) return;
    const cost = 50;
    if (state.cash < cost) {
      showToast('スカウト再検索の調査費（50万円）が不足しています', true);
      return;
    }
    const activeIds = new Set((state.starDoctors || []).map((x) => x.id));
    if (STAR_DOCTORS.filter((d) => !activeIds.has(d.id)).length === 0) {
      showToast('未在籍のスター医師候補はいません', true);
      return;
    }
    state.cash -= cost;
    state.monthlySpotSpend += cost;
    state.scoutPool = pickInitialScoutPool(state.starDoctors);
    addLog('info', `ヘッドハンティング候補を再検索しました（調査費 ${formatManYen(cost)}）。`);
    saveState();
    renderAll();
    showToast('スカウト候補を更新しました（-50万）');
  }

  function buySoftInvestment(softId) {
    if (state.isGameOver) return;
    const item = SOFT_INVESTMENTS.find((sf) => sf.id === softId);
    if (!item || state.softInvestments[softId]) return;
    if (state.cash < item.cost) {
      showToast(`導入資金が不足しています（必要：${formatManYen(item.cost)}）`, true);
      return;
    }
    state.cash -= item.cost;
    state.monthlySpotSpend += item.cost;
    state.softInvestments[softId] = true;
    addLog('good', `業務改善施策「${item.name}」を導入しました（初期 ${formatManYen(item.cost)} / 保守 ${formatManYen(item.monthlyCost)}/月）。`);
    saveState();
    renderAll();
    showToast(`「${item.name}」を導入しました`);
  }

  function buyFacility(facilityId) {
    if (state.isGameOver) return;
    const f = FACILITIES.find((item) => item.id === facilityId);
    if (!f || state.facilities[facilityId] || isQueued('facility', facilityId)) return;
    if (state.cash < f.cost) {
      showToast(`導入資金が不足しています（必要：${formatManYen(f.cost)}）`, true);
      return;
    }
    state.cash -= f.cost;
    state.monthlySpotSpend += f.cost;
    if (hasPendingLag(state) && f.cost >= 1000) {
      const m = getApprovalMonths(state);
      enqueuePendingItem({ kind: 'facility', targetId: facilityId, label: `${f.name} 議会承認`, monthsLeft: m });
      addLog('info', `大型設備「${f.name}」（投資 ${formatManYen(f.cost)}）を議会へ上程しました（${m}ヶ月後稼働）。`);
      saveState();
      renderAll();
      showToast(`「${f.name}」を議会上程（${m}ヶ月後稼働）`);
      return;
    }
    const depDed = applyPrivateDepreciationBonus(f.cost);
    state.facilities[facilityId] = true;
    if (facilityId === 'ctmri') {
      state.quality = clamp(state.quality + 8, 0, 100);
    }
    addLog('good', `「${f.name}」を導入しました（投資 ${formatManYen(f.cost)} / 保守 ${formatManYen(f.monthlyCost)}/月${depDed > 0 ? ` / 特別償却控除 +${formatMan(depDed)}` : ''}）。`);
    saveState();
    renderAll();
    showToast(`「${f.name}」を導入しました`);
  }

  function revokeFacilityEr() {
    if (state.isGameOver) return;
    if (isPublicMode(state)) {
      showToast('公立病院では公的使命により二次救急体制を返上できません', true);
      return;
    }
    if (!state.facilities.er) return;
    state.facilities.er = false;
    state.regionalSupport = clamp(state.regionalSupport - 3, 0, 100);
    addLog('warn', '民間法人の経営判断により「二次救急指定体制」を返上しました（保守費・疲労負担を解消 / 地域支持率 -3%）。');
    saveState();
    renderAll();
    showToast('二次救急体制を返上しました');
  }

  function borrowLoan(amount) {
    if (state.isGameOver) return;
    const proj = calculateMonthProjection(state);
    const balance = getLoanBalance(state);
    const limit = getLoanLimit(state, proj.bankRating);
    const available = Math.max(0, limit - balance);
    if (!isPublicMode(state) && proj.bankRating.grade === 'D') {
      showToast('銀行格付けD（融資停止）のため新規融資を実行できません', true);
      return;
    }
    if (amount > available) {
      showToast(`借入上限を超過します（借入可能余力：${formatManYen(available)}）`, true);
      return;
    }
    const monthlyPrincipal = Math.ceil(amount / 36);
    state.loans.push({ remaining: amount, monthlyPrincipal });
    state.cash += amount;
    state.monthlyLoanInflow += amount;
    const annualRateStr = (getLoanInterestRate(state, proj.bankRating) * 12 * 100).toFixed(1);
    const label = isPublicMode(state) ? '地方企業債（自治体起債）' : '銀行融資';
    addLog('info', `${label} ${formatManYen(amount)} を実行しました（36ヶ月元金均等・年利${annualRateStr}%）。`);
    saveState();
    renderAll();
    showToast(`${label} +${formatMan(amount)} を実行`);
  }

  function repayLoanExtra(amount) {
    if (state.isGameOver) return;
    const balance = getLoanBalance(state);
    if (balance <= 0) {
      showToast('返済対象の借入金はありません', true);
      return;
    }
    const repayAmt = Math.min(amount, balance);
    if (state.cash < repayAmt) {
      showToast(`繰上返済に必要な現金が不足しています（必要：${formatManYen(repayAmt)}）`, true);
      return;
    }
    let left = repayAmt;
    for (const loan of state.loans) {
      if (left <= 0) break;
      const cut = Math.min(loan.remaining, left);
      loan.remaining -= cut;
      left -= cut;
    }
    state.loans = state.loans.filter((l) => l.remaining > 0);
    state.cash -= repayAmt;
    state.monthlyLoanRepayExtra += repayAmt;
    if (!state.monthlyExecFlags) state.monthlyExecFlags = { understaffedExpand: false, harshCutCount: 0, welfareBoosted: false, repayBoosted: false };
    state.monthlyExecFlags.repayBoosted = true;
    adjustExecutiveLoyalty('admin', 4, '借入金の繰上返済');
    addLog('info', `借入金 ${formatManYen(repayAmt)} を繰上返済しました（事務長忠誠+4）。`);
    saveState();
    renderAll();
    showToast(`借入金を ${formatMan(repayAmt)} 繰上返済`);
  }

  function addLog(type, text, customMonthLabel) {
    state.logs.unshift({
      monthLabel: customMonthLabel || formatDateLabel(state.year, state.month),
      type,
      text
    });
    if (state.logs.length > 40) {
      state.logs.length = 40;
    }
  }

  // ==========================================================================
  // 経営決裁イベント（全12種類・2〜3択のトレードオフ判断）
  // ==========================================================================
  const DECISION_EVENTS = [
    {
      id: 'generic_drugs',
      code: 'RINGI-01',
      dept: '薬局長起案',
      title: '後発医薬品（ジェネリック）への全面切替と共同購入交渉',
      desc: '医薬品卸との共同購入枠を活用し、採用薬品を後発品へ切り替える提案です。薬剤費率を大きく圧縮できますが、処方変更に伴う医師側の反発と説明負荷が見込まれます。',
      isAvailable: (s) => !s.completedDecisions.generic_drugs,
      options: [
        {
          code: '案A',
          label: '全面切替と共同購入を承認する',
          cost: 0,
          tags: [
            { type: 'pro', text: '永続：材料費率 -3%' },
            { type: 'con', text: '即時：疲労度 +7' },
            { type: 'con', text: '即時：医療の質 -2' }
          ],
          apply: (s) => {
            s.decisionMods.materialRateDelta -= 0.03;
            s.fatigue = clamp(s.fatigue + 7, 0, 100);
            s.quality = clamp(s.quality - 2, 0, 100);
            s.completedDecisions.generic_drugs = true;
            return '後発医薬品への全面切替を承認（材料費率 -3% / 疲労 +7 / 医療の質 -2）。';
          }
        },
        {
          code: '案B',
          label: '主要薬品のみ段階的に切り替える',
          cost: 0,
          tags: [
            { type: 'pro', text: '永続：材料費率 -1.5%' },
            { type: 'warn', text: '即時：疲労度 +2' }
          ],
          apply: (s) => {
            s.decisionMods.materialRateDelta -= 0.015;
            s.fatigue = clamp(s.fatigue + 2, 0, 100);
            s.completedDecisions.generic_drugs = true;
            return '主要薬品の段階的ジェネリック切替を承認（材料費率 -1.5% / 疲労 +2）。';
          }
        },
        {
          code: '案C',
          label: '先発品を維持して見送る',
          cost: 0,
          tags: [
            { type: 'pro', text: '即時：医療の質 +1' },
            { type: 'neutral', text: 'コスト変動なし' }
          ],
          apply: (s) => {
            s.quality = clamp(s.quality + 1, 0, 100);
            return '現行の処方方針を維持し、後発品切替を見送りました（医療の質 +1）。';
          }
        }
      ]
    },
    {
      id: 'medical_assoc_hotline',
      code: 'RINGI-02',
      dept: '地域連携室起案',
      title: '地域医師会への挨拶回りと紹介専用ホットライン開設',
      desc: '地域の開業医から急性期患者の紹介を増やすため、院長同行の挨拶回りと紹介専用直通回線の開設を提案します。安定した集患力向上が見込めます。',
      isAvailable: (s) => !s.completedDecisions.medical_assoc_hotline,
      options: [
        {
          code: '案A',
          label: 'ホットライン開設と訪問強化を承認',
          cost: 200,
          tags: [
            { type: 'pro', text: '永続：集患力 +8%' },
            { type: 'con', text: '即時：費用 200万円' },
            { type: 'warn', text: '即時：疲労度 +4' }
          ],
          apply: (s) => {
            s.decisionMods.demandDelta += 0.08;
            s.fatigue = clamp(s.fatigue + 4, 0, 100);
            s.completedDecisions.medical_assoc_hotline = true;
            return '紹介専用ホットラインを開設（集患力 +8% / 費用 200万 / 疲労 +4）。';
          }
        },
        {
          code: '案B',
          label: '紹介状優先受付のみ整備する',
          cost: 60,
          tags: [
            { type: 'pro', text: '永続：集患力 +3%' },
            { type: 'con', text: '即時：費用 60万円' },
            { type: 'warn', text: '即時：疲労度 +1' }
          ],
          apply: (s) => {
            s.decisionMods.demandDelta += 0.03;
            s.fatigue = clamp(s.fatigue + 1, 0, 100);
            s.completedDecisions.medical_assoc_hotline = true;
            return '紹介状優先受付窓口を整備（集患力 +3% / 費用 60万 / 疲労 +1）。';
          }
        },
        {
          code: '案C',
          label: '予算を温存し今回は見送る',
          cost: 0,
          tags: [{ type: 'neutral', text: '費用・パラメータ変動なし' }],
          apply: () => '紹介ホットライン開設を見送り、現状の連携体制を維持しました。'
        }
      ]
    },
    {
      id: 'university_doctor',
      code: 'RINGI-03',
      dept: '医局長起案',
      title: '大学医局からの若手医師派遣の打診',
      desc: '連携先の大学医局より、後期研修を終えた若手医師1名の派遣打診がありました。紹介手数料0円かつ月給120万円（通常150万円）で受け入れられますが、指導体制の負担が生じます。',
      isAvailable: (s) => s.staff.doctor < Math.ceil(s.beds / 8) + 2,
      options: [
        {
          code: '案A',
          label: '若手医師を即座に受け入れる',
          cost: 0,
          tags: [
            { type: 'pro', text: '採用費0円で医師 +1名' },
            { type: 'pro', text: '月給 120万（通常比-30万）' },
            { type: 'con', text: '即時：指導負荷 疲労 +6' },
            { type: 'warn', text: '即時：医療の質 -1' }
          ],
          apply: (s) => {
            s.staff.doctor += 1;
            s.decisionMods.doctorSalaryDiscountCount += 1;
            s.fatigue = clamp(s.fatigue + 6, 0, 100);
            s.quality = clamp(s.quality - 1, 0, 100);
            return '大学医局から若手医師1名を受入（採用費0円・月給120万 / 疲労 +6 / 質 -1）。';
          }
        },
        {
          code: '案B',
          label: '指導環境整備費を投じて受け入れる',
          cost: 150,
          tags: [
            { type: 'pro', text: '採用費0円で医師 +1名' },
            { type: 'pro', text: '月給 120万（通常比-30万）' },
            { type: 'con', text: '即時：整備費 150万円' },
            { type: 'warn', text: '即時：疲労度 +2' }
          ],
          apply: (s) => {
            s.staff.doctor += 1;
            s.decisionMods.doctorSalaryDiscountCount += 1;
            s.fatigue = clamp(s.fatigue + 2, 0, 100);
            return '指導環境を整備し若手医師1名を受入（整備費 150万・月給120万 / 疲労 +2）。';
          }
        },
        {
          code: '案C',
          label: '指導余裕がなく今回は辞退する',
          cost: 0,
          tags: [{ type: 'neutral', text: '人員・費用変動なし' }],
          apply: () => '大学医局からの若手医師派遣の打診を丁重に辞退しました。'
        }
      ]
    },
    {
      id: 'care_facility_pact',
      code: 'RINGI-04',
      dept: '地域連携室・MSW起案',
      title: '近隣介護施設との後方連携協定の締結',
      desc: '急性期治療後の転院・退院先を円滑に確保するため、近隣の老健・特養グループと優先受入協定を結ぶ提案です。平均在院日数を短縮し、病床回転率を高められます。',
      isAvailable: (s) => !s.completedDecisions.care_facility_pact,
      options: [
        {
          code: '案A',
          label: '複数施設と包括連携協定を締結',
          cost: 80,
          tags: [
            { type: 'pro', text: '永続：平均在院日数 -0.7日' },
            { type: 'con', text: '即時：調整費 80万円' },
            { type: 'warn', text: '即時：MSW負荷 疲労 +4' }
          ],
          apply: (s) => {
            s.decisionMods.alosDelta -= 0.7;
            s.fatigue = clamp(s.fatigue + 4, 0, 100);
            s.completedDecisions.care_facility_pact = true;
            return '近隣介護施設と包括連携協定を締結（平均在院日数 -0.7日 / 費用 80万 / 疲労 +4）。';
          }
        },
        {
          code: '案B',
          label: '1施設のみ試行連携を開始',
          cost: 0,
          tags: [
            { type: 'pro', text: '永続：平均在院日数 -0.3日' },
            { type: 'warn', text: '即時：疲労度 +1' }
          ],
          apply: (s) => {
            s.decisionMods.alosDelta -= 0.3;
            s.fatigue = clamp(s.fatigue + 1, 0, 100);
            s.completedDecisions.care_facility_pact = true;
            return '1施設との試行後方連携を開始（平均在院日数 -0.3日 / 疲労 +1）。';
          }
        },
        {
          code: '案C',
          label: '現行の個別調整を続ける',
          cost: 0,
          tags: [{ type: 'neutral', text: '変更なし' }],
          apply: () => '介護施設との協定締結を見送り、現行の退院調整を継続しました。'
        }
      ]
    },
    {
      id: 'demo_equipment_lease',
      code: 'RINGI-05',
      dept: '事務長起案',
      title: '医療機器メーカーからの最新デモ機リース提案',
      desc: '最新世代の診断支援ユニットを3ヶ月限定で特別リースする提案が届いています。期間中の医療の質と集患力を押し上げられますが、毎月のリース料が発生します。',
      isAvailable: (s) => !s.tempBuffs.some((b) => b.id === 'demo_lease'),
      options: [
        {
          code: '案A',
          label: '3ヶ月間のデモリースを契約する',
          cost: 0,
          tags: [
            { type: 'pro', text: '3ヶ月間：医療の質 +5' },
            { type: 'pro', text: '3ヶ月間：集患力 +4%' },
            { type: 'con', text: '3ヶ月間：リース料 100万/月' }
          ],
          apply: (s) => {
            s.tempBuffs.push({
              id: 'demo_lease',
              name: '最新デモ機リース',
              monthsLeft: 3,
              qualityBonus: 5,
              demandBonus: 0.04,
              monthlyCost: 100
            });
            return '最新デモ機の3ヶ月リースを契約（質 +5・集患 +4% / 月額100万）。';
          }
        },
        {
          code: '案B',
          label: '1ヶ月のみ短期トライアル契約',
          cost: 80,
          tags: [
            { type: 'pro', text: '1ヶ月間：医療の質 +3・集患 +3%' },
            { type: 'con', text: '即時：試用料 80万円' }
          ],
          apply: (s) => {
            s.tempBuffs.push({
              id: 'demo_lease',
              name: 'デモ機短期試用',
              monthsLeft: 1,
              qualityBonus: 3,
              demandBonus: 0.03,
              monthlyCost: 0
            });
            return '最新デモ機の1ヶ月試用を承認（質 +3・集患 +3% / 費用 80万）。';
          }
        },
        {
          code: '案C',
          label: '固定費増を避けて辞退する',
          cost: 0,
          tags: [{ type: 'neutral', text: 'コスト変動なし' }],
          apply: () => '医療機器デモリースの提案を辞退しました。'
        }
      ]
    },
    {
      id: 'nurse_night_shift',
      code: 'RINGI-06',
      dept: '看護部長起案',
      title: '看護部からの夜勤シフト見直し・手当増額要求',
      desc: '病棟看護師から夜勤負担の軽減と夜勤手当の引き上げ要望が上がっています。承認すれば離職リスクを大幅に抑えられますが、看護師人件費（固定費）が恒久的に増加します。',
      isAvailable: (s) => !s.completedDecisions.nurse_night_shift,
      options: [
        {
          code: '案A',
          label: '手当増額とシフト改善を満額承認',
          cost: 0,
          tags: [
            { type: 'pro', text: '永続：離職確率 35%軽減' },
            { type: 'pro', text: '即時：疲労 -10・月次 -2' },
            { type: 'con', text: '永続：看護師月給 +3万/人' }
          ],
          apply: (s) => {
            s.decisionMods.nurseSalaryDelta += 3;
            s.decisionMods.turnoverRiskMult = round1(s.decisionMods.turnoverRiskMult * 0.65 * 100) / 100;
            s.decisionMods.fatigueMonthlyDelta -= 2;
            s.fatigue = clamp(s.fatigue - 10, 0, 100);
            s.completedDecisions.nurse_night_shift = true;
            return '夜勤手当増額・シフト改善を承認（離職率35%減・疲労 -10 / 看護師月給 +3万）。';
          }
        },
        {
          code: '案B',
          label: '手当の一部増額で折衷案を提示',
          cost: 0,
          tags: [
            { type: 'pro', text: '永続：離職確率 15%軽減' },
            { type: 'pro', text: '即時：疲労度 -4' },
            { type: 'warn', text: '永続：看護師月給 +2万/人' }
          ],
          apply: (s) => {
            s.decisionMods.nurseSalaryDelta += 2;
            s.decisionMods.turnoverRiskMult = round1(s.decisionMods.turnoverRiskMult * 0.85 * 100) / 100;
            s.fatigue = clamp(s.fatigue - 4, 0, 100);
            s.completedDecisions.nurse_night_shift = true;
            return '夜勤手当の一部増額で合意（離職率15%減・疲労 -4 / 看護師月給 +2万）。';
          }
        },
        {
          code: '案C',
          label: '財務事情を説明し据え置きとする',
          cost: 0,
          tags: [
            { type: 'pro', text: '人件費の増加なし' },
            { type: 'con', text: '即時：士気低下 疲労 +6' }
          ],
          apply: (s) => {
            s.fatigue = clamp(s.fatigue + 6, 0, 100);
            return '夜勤手当を据え置いた結果、看護部の不満が高まりました（疲労 +6）。';
          }
        }
      ]
    },
    {
      id: 'health_checkup_shift',
      code: 'RINGI-07',
      dept: '事務長起案',
      title: '不採算外来の縮小と健診・人間ドック枠の拡大',
      desc: '赤字が続いている一部一般外来枠を縮小し、収益性の高い企業健診・人間ドック枠へ転換する再編案です。毎月安定した収益増が見込めますが、地元住民の評判には影響します。',
      isAvailable: (s) => !s.completedDecisions.health_checkup_shift,
      options: [
        {
          code: '案A',
          label: '健診・人間ドック枠を大幅拡大する',
          cost: 0,
          tags: [
            { type: 'pro', text: '永続：医業収益 +150万/月' },
            { type: 'con', text: '即時：地域評判（質）-4' }
          ],
          apply: (s) => {
            s.decisionMods.extraMonthlyRevenue += 150;
            s.quality = clamp(s.quality - 4, 0, 100);
            s.completedDecisions.health_checkup_shift = true;
            return '不採算外来を縮小し健診・ドック枠を拡大（収益 +150万/月 / 医療の質 -4）。';
          }
        },
        {
          code: '案B',
          label: '午後枠のみ小規模に転換する',
          cost: 0,
          tags: [
            { type: 'pro', text: '永続：医業収益 +70万/月' },
            { type: 'warn', text: '即時：医療の質 -1' }
          ],
          apply: (s) => {
            s.decisionMods.extraMonthlyRevenue += 70;
            s.quality = clamp(s.quality - 1, 0, 100);
            s.completedDecisions.health_checkup_shift = true;
            return '午後枠のみ健診・ドックへ転換（収益 +70万/月 / 医療の質 -1）。';
          }
        },
        {
          code: '案C',
          label: '地域医療を優先し外来を維持する',
          cost: 0,
          tags: [
            { type: 'pro', text: '即時：医療の質 +2' },
            { type: 'neutral', text: '増収なし' }
          ],
          apply: (s) => {
            s.quality = clamp(s.quality + 2, 0, 100);
            return '地域住民向け外来を維持し、信頼を高めました（医療の質 +2）。';
          }
        }
      ]
    },
    {
      id: 'infection_control',
      code: 'RINGI-08',
      dept: '感染対策委員会起案',
      title: '院内感染対策の強化キャンペーン',
      desc: '手指衛生・防護資材・環境消毒プロトコルを一斉強化する提案です。消耗品コストはかさみますが、医療の質向上と医療事故・院内感染リスクの持続的な低減につながります。',
      isAvailable: (s) => !s.completedDecisions.infection_control,
      options: [
        {
          code: '案A',
          label: '全病棟で徹底強化キャンペーンを実施',
          cost: 120,
          tags: [
            { type: 'pro', text: '即時：医療の質 +4' },
            { type: 'pro', text: '永続：事故確率 25%軽減' },
            { type: 'con', text: '即時：消耗品費 120万円' }
          ],
          apply: (s) => {
            s.quality = clamp(s.quality + 4, 0, 100);
            s.decisionMods.accidentRiskMult = round1(s.decisionMods.accidentRiskMult * 0.75 * 100) / 100;
            s.completedDecisions.infection_control = true;
            return '院内感染対策キャンペーンを実施（医療の質 +4・事故確率25%軽減 / 費用 120万）。';
          }
        },
        {
          code: '案B',
          label: 'マニュアル周知と簡易点検に留める',
          cost: 20,
          tags: [
            { type: 'pro', text: '即時：医療の質 +1' },
            { type: 'con', text: '即時：費用 20万・疲労 +2' }
          ],
          apply: (s) => {
            s.quality = clamp(s.quality + 1, 0, 100);
            s.fatigue = clamp(s.fatigue + 2, 0, 100);
            return '感染対策マニュアルの再周知を実施（医療の質 +1 / 費用 20万 / 疲労 +2）。';
          }
        },
        {
          code: '案C',
          label: '現行の標準対策を継続する',
          cost: 0,
          tags: [{ type: 'neutral', text: '変動なし' }],
          apply: () => '院内感染対策は現行の標準運用を継続しました。'
        }
      ]
    },
    {
      id: 'local_media_coverage',
      code: 'RINGI-09',
      dept: '広報・事務長起案',
      title: '地元メディアからの救急・病棟密着取材依頼',
      desc: '地元テレビ局から急性期医療の現場を紹介する特集番組の取材依頼がありました。放送されればブランド力と集患力が大きく伸びますが、現場負荷と不備露呈のリスクも伴います。',
      isAvailable: (s) => !s.tempBuffs.some((b) => b.id === 'media_boost'),
      options: [
        {
          code: '案A',
          label: '病棟・救急の全面密着取材を受ける',
          cost: 0,
          tags: [
            { type: 'pro', text: '80%：質 +6＆3ヶ月集患 +6%' },
            { type: 'con', text: '20%：粗が露呈し質 -4' },
            { type: 'warn', text: '即時：対応負荷 疲労 +6' }
          ],
          apply: (s) => {
            s.fatigue = clamp(s.fatigue + 6, 0, 100);
            if (Math.random() < 0.80) {
              s.quality = clamp(s.quality + 6, 0, 100);
              s.tempBuffs.push({
                id: 'media_boost',
                name: '地元メディア放送効果',
                monthsLeft: 3,
                demandBonus: 0.06
              });
              return '密着取材が好評を博し、病院の評判が大きく向上（医療の質 +6・3ヶ月集患 +6% / 疲労 +6）。';
            } else {
              s.quality = clamp(s.quality - 4, 0, 100);
              return '取材中に現場の混乱が報じられ、評判を落としました（医療の質 -4 / 疲労 +6）。';
            }
          }
        },
        {
          code: '案B',
          label: '院長インタビューのみ安全に受ける',
          cost: 0,
          tags: [
            { type: 'pro', text: '確定：質 +2＆3ヶ月集患 +2%' },
            { type: 'warn', text: '即時：疲労度 +2' }
          ],
          apply: (s) => {
            s.fatigue = clamp(s.fatigue + 2, 0, 100);
            s.quality = clamp(s.quality + 2, 0, 100);
            s.tempBuffs.push({
              id: 'media_boost',
              name: '広報インタビュー効果',
              monthsLeft: 3,
              demandBonus: 0.02
            });
            return '院長インタビューが放映され、安定した広報効果を得ました（質 +2・3ヶ月集患 +2% / 疲労 +2）。';
          }
        },
        {
          code: '案C',
          label: '診療業務を優先し取材を辞退する',
          cost: 0,
          tags: [{ type: 'neutral', text: '現場負荷・変動なし' }],
          apply: () => '診療業務への影響を配慮し、メディア取材を辞退しました。'
        }
      ]
    },
    {
      id: 'qc_circle_support',
      code: 'RINGI-10',
      dept: '医療安全・事務長起案',
      title: 'スタッフ有志の業務改善（QCサークル）活動への予算支援',
      desc: '看護師・セラピスト・事務の有志チームが、退院調整と申し送り短縮に向けた業務改善（QC）活動を立ち上げました。予算を支援することで院内定着を後押しできます。',
      isAvailable: (s) => !s.completedDecisions.qc_circle_support,
      options: [
        {
          code: '案A',
          label: '改善予算 150万円を満額支援する',
          cost: 150,
          tags: [
            { type: 'pro', text: '永続：平均在院日数 -0.5日' },
            { type: 'pro', text: '即時：疲労 -3・医療の質 +2' },
            { type: 'con', text: '即時：支援予算 150万円' }
          ],
          apply: (s) => {
            s.decisionMods.alosDelta -= 0.5;
            s.fatigue = clamp(s.fatigue - 3, 0, 100);
            s.quality = clamp(s.quality + 2, 0, 100);
            s.completedDecisions.qc_circle_support = true;
            return 'QCサークル活動を全面支援（平均在院日数 -0.5日・疲労 -3・質 +2 / 費用 150万）。';
          }
        },
        {
          code: '案B',
          label: '小規模な活動費 50万円のみ支給',
          cost: 50,
          tags: [
            { type: 'pro', text: '即時：疲労 -2・医療の質 +1' },
            { type: 'con', text: '即時：費用 50万円' }
          ],
          apply: (s) => {
            s.fatigue = clamp(s.fatigue - 2, 0, 100);
            s.quality = clamp(s.quality + 1, 0, 100);
            return 'QCサークル活動へ小規模支援を実施（疲労 -2・医療の質 +1 / 費用 50万）。';
          }
        },
        {
          code: '案C',
          label: '予算配分を見送り自主活動に委ねる',
          cost: 0,
          tags: [{ type: 'neutral', text: '費用・パラメータ変動なし' }],
          apply: () => 'QCサークルへの予算支援を見送りました。'
        }
      ]
    },
    {
      id: 'direct_recruiting',
      code: 'RINGI-11',
      dept: '人事・事務長起案',
      title: '自社採用サイト刷新とリファラル採用制度の導入',
      desc: '高額な人材紹介会社への依存から脱却するため、自社採用サイトの刷新と職員紹介制度（リファラル）の立ち上げを提案します。今後の増員・増床時のキャッシュ負担を抑えられます。',
      isAvailable: (s) => !s.completedDecisions.direct_recruiting,
      options: [
        {
          code: '案A',
          label: '採用サイト刷新と紹介制度を導入',
          cost: 180,
          tags: [
            { type: 'pro', text: '永続：全職種の採用費 20%OFF' },
            { type: 'con', text: '即時：構築費 180万円' },
            { type: 'warn', text: '即時：準備負荷 疲労 +3' }
          ],
          apply: (s) => {
            s.decisionMods.hireCostMult = round1(s.decisionMods.hireCostMult * 0.80 * 100) / 100;
            s.fatigue = clamp(s.fatigue + 3, 0, 100);
            s.completedDecisions.direct_recruiting = true;
            return '自社採用サイトとリファラル制度を導入（全職種の採用費 20%OFF / 費用 180万 / 疲労 +3）。';
          }
        },
        {
          code: '案B',
          label: '低予算でSNS採用広報のみ開始',
          cost: 50,
          tags: [
            { type: 'pro', text: '永続：全職種の採用費 8%OFF' },
            { type: 'con', text: '即時：費用 50万・疲労 +2' }
          ],
          apply: (s) => {
            s.decisionMods.hireCostMult = round1(s.decisionMods.hireCostMult * 0.92 * 100) / 100;
            s.fatigue = clamp(s.fatigue + 2, 0, 100);
            s.completedDecisions.direct_recruiting = true;
            return 'SNS採用広報を開始（全職種の採用費 8%OFF / 費用 50万 / 疲労 +2）。';
          }
        },
        {
          code: '案C',
          label: '従来の紹介会社経由を維持する',
          cost: 0,
          tags: [{ type: 'neutral', text: '変更なし' }],
          apply: () => '自社採用サイトの刷新を見送りました。'
        }
      ]
    },
    {
      id: 'night_emergency_triage',
      code: 'RINGI-12',
      dept: '救急部長起案',
      title: '夜間・休日救急のトリアージ受入基準の見直し',
      desc: '夜間・休日の救急搬送増加を受け、今後3ヶ月間の救急受入ポリシーをどう定めるか判断を求められています。重症患者集中か、地域貢献としての全面受入かの選択です。',
      isAvailable: (s) => !s.tempBuffs.some((b) => b.id === 'triage_policy'),
      options: [
        {
          code: '案A',
          label: '重症急性期へ集中（トリアージ厳格化）',
          cost: 0,
          tags: [
            { type: 'pro', text: '3ヶ月間：在院日数 -0.6日' },
            { type: 'pro', text: '3ヶ月間：月次疲労 -4pt' },
            { type: 'warn', text: '3ヶ月間：集患力 -4%' }
          ],
          apply: (s) => {
            s.tempBuffs.push({
              id: 'triage_policy',
              name: '重症集中トリアージ',
              monthsLeft: 3,
              alosBonus: -0.6,
              fatigueBonus: -4,
              demandBonus: -0.04
            });
            return '夜間救急の重症集中トリアージを3ヶ月導入（在院 -0.6日・疲労 -4/月 / 集患 -4%）。';
          }
        },
        {
          code: '案B',
          label: '断らない救急を徹底し受入を拡大',
          cost: 0,
          tags: [
            { type: 'pro', text: '3ヶ月間：集患力 +6%' },
            { type: 'pro', text: '即時：医療の質 +2' },
            { type: 'con', text: '3ヶ月間：月次疲労 +5pt' }
          ],
          apply: (s) => {
            s.quality = clamp(s.quality + 2, 0, 100);
            s.tempBuffs.push({
              id: 'triage_policy',
              name: '夜間救急受入強化',
              monthsLeft: 3,
              demandBonus: 0.06,
              fatigueBonus: 5
            });
            return '断らない救急方針を3ヶ月徹底（集患 +6%・質 +2 / 月次疲労 +5pt）。';
          }
        },
        {
          code: '案C',
          label: '現行の受入基準を維持する',
          cost: 0,
          tags: [{ type: 'neutral', text: '現行体制を維持' }],
          apply: () => '夜間・休日救急の受入基準は現行通り維持しました。'
        }
      ]
    },
    // --- 民間医療法人モード専用決裁（4種） ---
    {
      id: 'priv_main_bank',
      code: 'RINGI-P1',
      mode: 'private',
      dept: '財務・メインバンク担当起案',
      title: 'メインバンクからの協調融資・長期優遇金利パッケージ提案',
      desc: '取引銀行より、当医療法人の財務開示とコミットメントライン契約を条件に、長期借入金利を引き下げる優遇提案がありました。今後の拡大投資に備えた金融戦略の判断です。',
      isAvailable: (s) => !s.completedDecisions.priv_main_bank && s.turn >= 4,
      options: [
        {
          code: '案A',
          label: '包括コミットメント契約を締結する',
          cost: 120,
          tags: [
            { type: 'pro', text: '永続：融資金利 年-0.9%' },
            { type: 'con', text: '即時：契約手数料 120万円' },
            { type: 'warn', text: '即時：監査対応 疲労 +2' }
          ],
          apply: (s) => {
            s.bankRateDiscount = (Number(s.bankRateDiscount) || 0) + 0.00075;
            s.fatigue = clamp(s.fatigue + 2, 0, 100);
            s.completedDecisions.priv_main_bank = true;
            return 'メインバンクと優遇契約を締結（永続金利 年-0.9% / 手数料 120万 / 疲労 +2）。';
          }
        },
        {
          code: '案B',
          label: '簡易財務開示のみで小幅優遇を得る',
          cost: 30,
          tags: [
            { type: 'pro', text: '永続：融資金利 年-0.4%' },
            { type: 'con', text: '即時：手数料 30万円' }
          ],
          apply: (s) => {
            s.bankRateDiscount = (Number(s.bankRateDiscount) || 0) + 0.00033;
            s.completedDecisions.priv_main_bank = true;
            return '簡易財務開示により金利優遇を獲得（永続金利 年-0.4% / 費用 30万）。';
          }
        },
        {
          code: '案C',
          label: '無借金経営を志向し見送る',
          cost: 0,
          tags: [{ type: 'neutral', text: '費用・変動なし' }],
          apply: () => 'メインバンクの優遇契約を見送り、現行条件を維持しました。'
        }
      ]
    },
    {
      id: 'priv_group_senior',
      code: 'RINGI-P2',
      mode: 'private',
      dept: '法人企画室起案',
      title: '医療法人グループ再編・関連サ高住（高齢者住宅）との連携強化',
      desc: '関連法人が運営するサービス付き高齢者向け住宅（サ高住）との医療連携を強化する案です。退院後の受け皿確保と付帯収益の拡大を同時に狙えます。',
      isAvailable: (s) => !s.completedDecisions.priv_group_senior && s.turn >= 5,
      options: [
        {
          code: '案A',
          label: '法人グループ連携網を本格構築する',
          cost: 300,
          tags: [
            { type: 'pro', text: '永続：平均在院日数 -0.6日' },
            { type: 'pro', text: '永続：付帯収益 +100万/月' },
            { type: 'con', text: '即時：整備費 300万円' },
            { type: 'warn', text: '即時：疲労度 +3' }
          ],
          apply: (s) => {
            s.decisionMods.alosDelta -= 0.6;
            s.decisionMods.extraMonthlyRevenue += 100;
            s.fatigue = clamp(s.fatigue + 3, 0, 100);
            s.completedDecisions.priv_group_senior = true;
            return '関連サ高住とのグループ医療連携を構築（在院 -0.6日・収益 +100万/月 / 費用 300万）。';
          }
        },
        {
          code: '案B',
          label: '訪問診療・退院紹介のみ部分提携する',
          cost: 100,
          tags: [
            { type: 'pro', text: '永続：平均在院日数 -0.3日' },
            { type: 'pro', text: '永続：地域支持率 +3%' },
            { type: 'con', text: '即時：費用 100万円' }
          ],
          apply: (s) => {
            s.decisionMods.alosDelta -= 0.3;
            s.regionalSupport = clamp(s.regionalSupport + 3, 0, 100);
            s.completedDecisions.priv_group_senior = true;
            return '関連サ高住との部分提携を開始（在院 -0.3日・地域支持率 +3% / 費用 100万）。';
          }
        },
        {
          code: '案C',
          label: '本院の急性期運営に専念し見送る',
          cost: 0,
          tags: [{ type: 'neutral', text: '変更なし' }],
          apply: () => '関連サ高住とのグループ連携案を見送りました。'
        }
      ]
    },
    {
      id: 'priv_exec_bonus',
      code: 'RINGI-P3',
      mode: 'private',
      dept: '理事会事務局起案',
      title: '職員への決算賞与支給・内部留保配分の決裁',
      desc: '民間医療法人として当期の利益配分を決定します。現場スタッフへ特別決算賞与を還元して士気と定着率を高めるか、内部留保を優先して納税・投資資金を残すかの判断です。',
      isAvailable: (s) => s.turn >= 6 && s.cash >= 600,
      options: [
        {
          code: '案A',
          label: '全職員へ特別決算賞与を支給する',
          cost: 350,
          tags: [
            { type: 'pro', text: '即時：疲労度 -14・質 +3' },
            { type: 'pro', text: '課税所得控除 +350万' },
            { type: 'con', text: '即時：支給総額 350万円' }
          ],
          apply: (s) => {
            s.fatigue = clamp(s.fatigue - 14, 0, 100);
            s.quality = clamp(s.quality + 3, 0, 100);
            s.taxDeductionBonus = (Number(s.taxDeductionBonus) || 0) + 350;
            return '全職員へ特別決算賞与を支給（疲労 -14・質 +3・節税控除 350万 / 支出 350万）。';
          }
        },
        {
          code: '案B',
          label: '中堅・看護部門中心に小規模賞与を支給',
          cost: 150,
          tags: [
            { type: 'pro', text: '即時：疲労度 -6・質 +1' },
            { type: 'pro', text: '課税所得控除 +150万' },
            { type: 'con', text: '即時：支給総額 150万円' }
          ],
          apply: (s) => {
            s.fatigue = clamp(s.fatigue - 6, 0, 100);
            s.quality = clamp(s.quality + 1, 0, 100);
            s.taxDeductionBonus = (Number(s.taxDeductionBonus) || 0) + 150;
            return '小規模な決算賞与を支給（疲労 -6・質 +1・節税控除 150万 / 支出 150万）。';
          }
        },
        {
          code: '案C',
          label: '全額を内部留保としてキャッシュ温存',
          cost: 0,
          tags: [
            { type: 'pro', text: '手元キャッシュ温存' },
            { type: 'warn', text: '即時：士気低下 疲労 +4' }
          ],
          apply: (s) => {
            s.fatigue = clamp(s.fatigue + 4, 0, 100);
            return '決算賞与を見送り内部留保を優先しました（疲労 +4）。';
          }
        }
      ]
    },
    {
      id: 'priv_tax_planning',
      code: 'RINGI-P4',
      mode: 'private',
      dept: '顧問税理士・財務部起案',
      title: '3月決算に向けた前倒し環境修繕・節税対策の提案',
      desc: '顧問税理士より、3月決算で法人税（約28%）として現金流出する前に、病棟備品更新や医療安全研修へ前倒し経費計上を行う節税パッケージの提案がありました。',
      isAvailable: (s) => (s.month === 1 || s.month === 2 || s.month === 3) && (s.fiscalYearOperatingProfit || 0) > 500,
      options: [
        {
          code: '案A',
          label: '病棟環境・医療安全設備へ前倒し投資',
          cost: 400,
          tags: [
            { type: 'pro', text: '課税所得控除 +450万（節税約126万）' },
            { type: 'pro', text: '即時：医療の質 +4・疲労 -5' },
            { type: 'con', text: '即時：支出 400万円' }
          ],
          apply: (s) => {
            s.taxDeductionBonus = (Number(s.taxDeductionBonus) || 0) + 450;
            s.quality = clamp(s.quality + 4, 0, 100);
            s.fatigue = clamp(s.fatigue - 5, 0, 100);
            return '決算前の前倒し環境投資を実施（課税控除 450万・質 +4・疲労 -5 / 支出 400万）。';
          }
        },
        {
          code: '案B',
          label: '消耗品・研修費の軽微な前倒しに留める',
          cost: 150,
          tags: [
            { type: 'pro', text: '課税所得控除 +180万' },
            { type: 'pro', text: '即時：医療の質 +2' },
            { type: 'con', text: '即時：支出 150万円' }
          ],
          apply: (s) => {
            s.taxDeductionBonus = (Number(s.taxDeductionBonus) || 0) + 180;
            s.quality = clamp(s.quality + 2, 0, 100);
            return '研修費・備品の前倒し計上を実施（課税控除 180万・質 +2 / 支出 150万）。';
          }
        },
        {
          code: '案C',
          label: '納税資金を現金のまま確保する',
          cost: 0,
          tags: [{ type: 'neutral', text: '手元現金を維持' }],
          apply: () => '前倒し節税投資を見送り、3月納税に向けて手元現金を温存しました。'
        }
      ]
    },
    // --- 公立病院モード専用決裁（4種） ---
    {
      id: 'pub_assembly_grill',
      code: 'RINGI-M1',
      mode: 'public',
      dept: '市議会・病院事務局起案',
      title: '市議会 決算特別委員会での病院経営・赤字追及答弁',
      desc: '市議会から「多額の繰入金（税金）を投じているにもかかわらず病院経営の効率が不十分ではないか」との厳しい質問通告が届きました。事業管理者としての答弁方針を決定してください。',
      isAvailable: (s) => s.turn >= 4,
      options: [
        {
          code: '案A',
          label: '具体的なコスト削減・収支改善計画を約束する',
          cost: 0,
          tags: [
            { type: 'pro', text: '即時：地域信頼度 +8' },
            { type: 'pro', text: '3ヶ月間：在院日数 -0.5日' },
            { type: 'con', text: '即時：現場締め付け 疲労 +7' }
          ],
          apply: (s) => {
            s.publicTrust = clamp((s.publicTrust || 60) + 8, 0, 100);
            s.fatigue = clamp(s.fatigue + 7, 0, 100);
            s.tempBuffs.push({
              id: 'assembly_reform',
              name: '議会公約・経営効率化推進',
              monthsLeft: 3,
              alosBonus: -0.5
            });
            return '議会へ抜本的な経営改善計画を約束（地域信頼度 +8・3ヶ月在院 -0.5日 / 疲労 +7）。';
          }
        },
        {
          code: '案B',
          label: '救急・不採算医療の公益性を丁寧に説明する',
          cost: 50,
          tags: [
            { type: 'pro', text: '即時：地域信頼度 +3・質 +1' },
            { type: 'con', text: '即時：資料作成費 50万・疲労 +2' }
          ],
          apply: (s) => {
            s.publicTrust = clamp((s.publicTrust || 60) + 3, 0, 100);
            s.quality = clamp(s.quality + 1, 0, 100);
            s.fatigue = clamp(s.fatigue + 2, 0, 100);
            return '市議会にて公益性と地域貢献を丁寧に説明（地域信頼度 +3・質 +1 / 費用 50万）。';
          }
        },
        {
          code: '案C',
          label: '現場優先を主張し議会要求を突っぱねる',
          cost: 0,
          tags: [
            { type: 'pro', text: '即時：職員の結束 疲労 -4' },
            { type: 'con', text: '即時：議会反発 地域信頼度 -9' }
          ],
          apply: (s) => {
            s.fatigue = clamp(s.fatigue - 4, 0, 100);
            s.publicTrust = clamp((s.publicTrust || 60) - 9, 0, 100);
            return '議会の追及を退け現場を守りましたが、議会との関係が悪化（疲労 -4 / 地域信頼度 -9）。';
          }
        }
      ]
    },
    {
      id: 'pub_mayor_pediatric',
      code: 'RINGI-M2',
      mode: 'public',
      dept: '市長室・地域医療課起案',
      title: '市長からの不採算「小児科・周産期外来」の維持・拡充要請',
      desc: '周辺民間病院の撤退を受け、市長より公立病院として不採算の小児救急・周産期外来を引き受けてほしいと強い要請がありました。地域信頼と繰入金増の引き換えに現場負荷が増します。',
      isAvailable: (s) => !s.completedDecisions.pub_mayor_pediatric && s.turn >= 5,
      options: [
        {
          code: '案A',
          label: '公的使命として全面受入・拡充を承諾する',
          cost: 0,
          tags: [
            { type: 'pro', text: '即時：地域信頼度 +10・支持率 +5%' },
            { type: 'pro', text: '永続：3月繰入金 +600万/年' },
            { type: 'con', text: '永続：月次疲労 +3pt' }
          ],
          apply: (s) => {
            s.publicTrust = clamp((s.publicTrust || 60) + 10, 0, 100);
            s.regionalSupport = clamp(s.regionalSupport + 5, 0, 100);
            s.publicExtraSubsidy = (Number(s.publicExtraSubsidy) || 0) + 600;
            s.decisionMods.fatigueMonthlyDelta += 3;
            s.completedDecisions.pub_mayor_pediatric = true;
            return '小児科・周産期外来の拡充を承諾（地域信頼度 +10・繰入金 +600万/年 / 月次疲労 +3）。';
          }
        },
        {
          code: '案B',
          label: '平日日中のみ限定開設で折衷する',
          cost: 0,
          tags: [
            { type: 'pro', text: '即時：地域信頼度 +4・支持率 +2%' },
            { type: 'pro', text: '永続：3月繰入金 +250万/年' },
            { type: 'warn', text: '永続：月次疲労 +1pt' }
          ],
          apply: (s) => {
            s.publicTrust = clamp((s.publicTrust || 60) + 4, 0, 100);
            s.regionalSupport = clamp(s.regionalSupport + 2, 0, 100);
            s.publicExtraSubsidy = (Number(s.publicExtraSubsidy) || 0) + 250;
            s.decisionMods.fatigueMonthlyDelta += 1;
            s.completedDecisions.pub_mayor_pediatric = true;
            return '平日日中の小児外来開設で合意（地域信頼度 +4・繰入金 +250万/年 / 月次疲労 +1）。';
          }
        },
        {
          code: '案C',
          label: '人員不足を理由に丁重に辞退する',
          cost: 0,
          tags: [
            { type: 'pro', text: '現場負荷の増加なし' },
            { type: 'con', text: '即時：地域信頼度 -7' }
          ],
          apply: (s) => {
            s.publicTrust = clamp((s.publicTrust || 60) - 7, 0, 100);
            return '市長からの小児・周産期拡充要請を辞退しました（地域信頼度 -7）。';
          }
        }
      ]
    },
    {
      id: 'pub_indep_corp',
      code: 'RINGI-M3',
      mode: 'public',
      dept: '自治体改革推進室起案',
      title: '【重要改革】地方独立行政法人化（独法化）への経営形態移行',
      desc: '自治体直営の硬直した予算・人事制度から脱却し、「地方独立行政法人」へ移行する抜本改革案が議会へ上程できる段階に達しました。移行コストと一時的混乱は大きいものの、不採算維持費の半減・承認ラグ解消・給与柔軟化が実現します。',
      isAvailable: (s) => !s.publicIndepCorp && s.turn >= 8 && (s.publicTrust || 50) >= 35,
      options: [
        {
          code: '案A',
          label: '地方独立行政法人化（独法化）を断行する',
          cost: 800,
          tags: [
            { type: 'pro', text: '永続：不採算義務コスト半減・承認ラグ解消' },
            { type: 'pro', text: '永続：人件費割増縮小＆定期昇給停止・退職解禁' },
            { type: 'con', text: '即時：移行費 800万・疲労 +12' }
          ],
          apply: (s) => {
            s.publicIndepCorp = true;
            s.fatigue = clamp(s.fatigue + 12, 0, 100);
            s.publicTrust = clamp((s.publicTrust || 60) + 6, 0, 100);
            s.completedDecisions.pub_indep_corp = true;
            flushPendingQueueOnIndepCorp();
            addChronicle(
              '改革',
              '地方独立行政法人（独法化）へ移行完了',
              '自治体直営から独法化を実現。議会承認タイムラグ解消と柔軟な人事・給与体制を確立しました。',
              true
            );
            return '地方独立行政法人化を断行！採用・投資の承認待ちが即時解消され、給与体系が柔軟化しました（費用 800万 / 疲労 +12）。';
          }
        },
        {
          code: '案B',
          label: '移行準備委員会のみ設置し時期を待つ',
          cost: 150,
          tags: [
            { type: 'pro', text: '即時：地域信頼度 +4' },
            { type: 'con', text: '即時：調査費 150万円' }
          ],
          apply: (s) => {
            s.publicTrust = clamp((s.publicTrust || 60) + 4, 0, 100);
            return '独法化に向けた準備委員会を設置しました（地域信頼度 +4 / 費用 150万）。次回再検討が可能です。';
          }
        },
        {
          code: '案C',
          label: '自治体直営の安定性を重視し見送る',
          cost: 0,
          tags: [
            { type: 'pro', text: '職員組合の反発回避（疲労 -3）' },
            { type: 'neutral', text: '直営体制を維持' }
          ],
          apply: (s) => {
            s.fatigue = clamp(s.fatigue - 3, 0, 100);
            return '独法化を見送り、自治体直営体制を維持しました（疲労 -3）。';
          }
        }
      ]
    },
    {
      id: 'pub_special_bond',
      code: 'RINGI-M4',
      mode: 'public',
      dept: '自治体財政課起案',
      title: '自治体からの地域医療再生・特別起債枠（低利債）の案内',
      desc: '国の地域医療構想支援枠により、自治体経由で超低利（年利2.0%・48ヶ月返済）の特別起債枠が割り当てられました。設備更新や運転資金の厚み確保に活用できます。',
      isAvailable: (s) => s.turn >= 5,
      options: [
        {
          code: '案A',
          label: '特別起債 2,000万円を満額調達する',
          cost: 0,
          tags: [
            { type: 'pro', text: '即時：手元現金 +2,000万円' },
            { type: 'pro', text: '48ヶ月長期返済・超低利' },
            { type: 'warn', text: '借入残高 +2,000万（月返済 約42万+利）' }
          ],
          apply: (s) => {
            s.loans.push({ remaining: 2000, monthlyPrincipal: Math.ceil(2000 / 48) });
            s.cash += 2000;
            s.monthlyLoanInflow += 2000;
            return '地域医療再生・特別起債 2,000万円を調達しました（48ヶ月返済・超低利）。';
          }
        },
        {
          code: '案B',
          label: '特別起債 1,000万円のみ堅実に調達',
          cost: 0,
          tags: [
            { type: 'pro', text: '即時：手元現金 +1,000万円' },
            { type: 'warn', text: '借入残高 +1,000万（月返済 約21万+利）' }
          ],
          apply: (s) => {
            s.loans.push({ remaining: 1000, monthlyPrincipal: Math.ceil(1000 / 48) });
            s.cash += 1000;
            s.monthlyLoanInflow += 1000;
            return '地域医療再生・特別起債 1,000万円を調達しました（48ヶ月返済・超低利）。';
          }
        },
        {
          code: '案C',
          label: '起債残高を増やさず辞退する',
          cost: 0,
          tags: [
            { type: 'pro', text: '即時：財政規律評価 地域信頼度 +2' }
          ],
          apply: (s) => {
            s.publicTrust = clamp((s.publicTrust || 60) + 2, 0, 100);
            return '特別起債枠を辞退し、健全財政姿勢が評価されました（地域信頼度 +2）。';
          }
        }
      ]
    },
    // ========================================================================
    // Ver 2.0：事務長 vs 看護部長 意見対立（二者択一）イベント 4種
    // ========================================================================
    {
      id: 'exec_conflict_night_budget',
      code: 'RINGI-E1',
      isExecutiveConflict: true,
      dept: '事務長 vs 看護部長',
      title: '夜勤応援手当・残業予算の執行方針',
      desc: '病棟の夜勤負荷が高まる中、事務長は「残業・夜勤外注費の凍結によるキャッシュ防衛」を、看護部長は「夜勤応援手当の臨時支給による離職防止」を強く主張し、両者の意見が真っ向から対立しています。',
      isAvailable: (s) => s.turn >= 4,
      options: [
        {
          code: '案A（事務長案）',
          label: '残業・夜勤応援予算を凍結し現金を守る',
          cost: 0,
          tags: [
            { type: 'pro', text: '即時：経費節減 +120万円' },
            { type: 'pro', text: '事務長 忠誠 +10' },
            { type: 'con', text: '看護部長 忠誠 -10' },
            { type: 'con', text: '即時：疲労度 +6' }
          ],
          apply: (s) => {
            s.cash += 120;
            s.fatigue = clamp(s.fatigue + 6, 0, 100);
            adjustExecutiveLoyalty('admin', 10, '夜勤予算凍結の事務長案を採用');
            adjustExecutiveLoyalty('nursing', -10, '夜勤応援予算の凍結に反発');
            return '事務長案を採用し夜勤・残業予算を凍結（現金 +120万 / 疲労 +6 / 事務長 +10・看護部長 -10）。';
          }
        },
        {
          code: '案B（看護部長案）',
          label: '臨時夜勤応援手当を支給し現場を労う',
          cost: 150,
          tags: [
            { type: 'pro', text: '即時：疲労度 -10・医療の質 +1' },
            { type: 'pro', text: '看護部長 忠誠 +10' },
            { type: 'con', text: '即時：手当支給 150万円' },
            { type: 'con', text: '事務長 忠誠 -10' }
          ],
          apply: (s) => {
            s.fatigue = clamp(s.fatigue - 10, 0, 100);
            s.quality = clamp(s.quality + 1, 0, 100);
            adjustExecutiveLoyalty('nursing', 10, '夜勤応援手当の看護部長案を採用');
            adjustExecutiveLoyalty('admin', -10, '臨時手当の予算超過に懸念');
            return '看護部長案を採用し臨時夜勤応援手当を支給（費用 150万 / 疲労 -10・質 +1 / 看護部長 +10・事務長 -10）。';
          }
        }
      ]
    },
    {
      id: 'exec_conflict_bed_policy',
      code: 'RINGI-E2',
      isExecutiveConflict: true,
      dept: '事務長 vs 看護部長',
      title: '繁忙期の新規入院受入と病棟リフレッシュ方針',
      desc: '地域の入院需要が高まる繁忙期を迎えました。事務長は「救急・紹介の積極受入で増収を狙うべき」と主張し、看護部長は「計画的な病棟休息を入れなければ現場が崩壊する」と真っ向から反対しています。',
      isAvailable: (s) => s.turn >= 4,
      options: [
        {
          code: '案A（事務長案）',
          label: '繁忙期の積極受入で売上最大化を優先する',
          cost: 0,
          tags: [
            { type: 'pro', text: '2ヶ月間：収益 +150万/月・集患 +5%' },
            { type: 'pro', text: '事務長 忠誠 +10' },
            { type: 'con', text: '看護部長 忠誠 -10' },
            { type: 'con', text: '即時：疲労度 +7' }
          ],
          apply: (s) => {
            s.tempBuffs.push({
              id: 'exec_busy_push',
              name: '繁忙期・積極受入強化',
              monthsLeft: 2,
              demandBonus: 0.05,
              revenueBonus: 150
            });
            s.fatigue = clamp(s.fatigue + 7, 0, 100);
            adjustExecutiveLoyalty('admin', 10, '繁忙期増収の事務長案を採用');
            adjustExecutiveLoyalty('nursing', -10, '繁忙期の無理な受入強化に反発');
            return '事務長案を採用し繁忙期の積極受入を実施（2ヶ月間 収益+150万・集患+5% / 疲労 +7 / 事務長 +10・看護部長 -10）。';
          }
        },
        {
          code: '案B（看護部長案）',
          label: '病棟リフレッシュ休暇と安全点検を優先する',
          cost: 100,
          tags: [
            { type: 'pro', text: '即時：疲労度 -12・医療の質 +2' },
            { type: 'pro', text: '看護部長 忠誠 +10' },
            { type: 'con', text: '即時：代替調整費 100万円' },
            { type: 'con', text: '事務長 忠誠 -10' }
          ],
          apply: (s) => {
            s.fatigue = clamp(s.fatigue - 12, 0, 100);
            s.quality = clamp(s.quality + 2, 0, 100);
            adjustExecutiveLoyalty('nursing', 10, '病棟休息優先の看護部長案を採用');
            adjustExecutiveLoyalty('admin', -10, '繁忙期の機会損失と出費に不満');
            return '看護部長案を採用し病棟リフレッシュ休暇を実施（費用 100万 / 疲労 -12・質 +2 / 看護部長 +10・事務長 -10）。';
          }
        }
      ]
    },
    {
      id: 'exec_conflict_equip_spend',
      code: 'RINGI-E3',
      isExecutiveConflict: true,
      dept: '事務長 vs 看護部長',
      title: '老朽化した病棟看護支援機器の更新判断',
      desc: 'ナースコール連動端末や移乗支援機器の老朽化が進んでいます。看護部長は「省力化機器の一括更新で現場負担と事故リスクを減らすべき」と訴え、事務長は「既存機器の延命運用でキャッシュを温存すべき」と主張しています。',
      isAvailable: (s) => s.turn >= 5 && !s.completedDecisions.exec_conflict_equip_spend,
      options: [
        {
          code: '案A（事務長案）',
          label: '応急保守で延命しキャッシュを温存する',
          cost: 0,
          tags: [
            { type: 'pro', text: '即時支出 0円（資金温存）' },
            { type: 'pro', text: '事務長 忠誠 +10' },
            { type: 'con', text: '看護部長 忠誠 -10' },
            { type: 'con', text: '即時：疲労 +5・医療の質 -2' }
          ],
          apply: (s) => {
            s.fatigue = clamp(s.fatigue + 5, 0, 100);
            s.quality = clamp(s.quality - 2, 0, 100);
            adjustExecutiveLoyalty('admin', 10, '機器延命の事務長案を採用');
            adjustExecutiveLoyalty('nursing', -10, '老朽機器の更新見送りに失望');
            return '事務長案を採用し既存機器を延命運用（支出0円 / 疲労 +5・質 -2 / 事務長 +10・看護部長 -10）。';
          }
        },
        {
          code: '案B（看護部長案）',
          label: '省力化看護支援機器を一括更新する',
          cost: 350,
          tags: [
            { type: 'pro', text: '永続：月次疲労 -1・即時 質 +3' },
            { type: 'pro', text: '看護部長 忠誠 +10' },
            { type: 'con', text: '即時：更新費 350万円' },
            { type: 'con', text: '事務長 忠誠 -10' }
          ],
          apply: (s) => {
            s.decisionMods.fatigueMonthlyDelta -= 1;
            s.quality = clamp(s.quality + 3, 0, 100);
            s.completedDecisions.exec_conflict_equip_spend = true;
            adjustExecutiveLoyalty('nursing', 10, '省力化機器更新の看護部長案を採用');
            adjustExecutiveLoyalty('admin', -10, '予定外の設備投資に難色');
            return '看護部長案を採用し省力化看護支援機器を一括更新（費用 350万 / 永続月次疲労 -1・質 +3 / 看護部長 +10・事務長 -10）。';
          }
        }
      ]
    },
    {
      id: 'exec_conflict_nurse_agency',
      code: 'RINGI-E4',
      isExecutiveConflict: true,
      dept: '事務長 vs 看護部長',
      title: '急な欠員リスクに対する看護師緊急補充',
      desc: '病棟シフトの余裕が薄くなる中、看護部長は「高額な紹介会社を使ってでも即戦力看護師2名を緊急補充すべき」と要請。事務長は「割高な紹介手数料は利益を食うため内部シフトで乗り切るべき」と対立しています。',
      isAvailable: (s) => s.turn >= 5,
      options: [
        {
          code: '案A（事務長案）',
          label: '紹介会社を使わず内部シフトで乗り切る',
          cost: 0,
          tags: [
            { type: 'pro', text: '紹介手数料 0円（固定費増なし）' },
            { type: 'pro', text: '事務長 忠誠 +10' },
            { type: 'con', text: '看護部長 忠誠 -10' },
            { type: 'con', text: '即時：現場負荷 疲労 +8' }
          ],
          apply: (s) => {
            s.fatigue = clamp(s.fatigue + 8, 0, 100);
            adjustExecutiveLoyalty('admin', 10, '高額紹介回避の事務長案を採用');
            adjustExecutiveLoyalty('nursing', -10, '欠員補充見送りに強い不満');
            return '事務長案を採用し紹介会社発注を見送り（支出0円 / 疲労 +8 / 事務長 +10・看護部長 -10）。';
          }
        },
        {
          code: '案B（看護部長案）',
          label: '高額紹介会社で即戦力看護師2名を即時補充',
          cost: 240,
          tags: [
            { type: 'pro', text: '即時：看護師 +2名（公募待ちなし）' },
            { type: 'pro', text: '即時：疲労度 -5・看護部長 忠誠 +10' },
            { type: 'con', text: '即時：紹介料 240万円' },
            { type: 'con', text: '事務長 忠誠 -10' }
          ],
          apply: (s) => {
            s.staff.nurse += 2;
            s.fatigue = clamp(s.fatigue - 5, 0, 100);
            adjustExecutiveLoyalty('nursing', 10, '即戦力補充の看護部長案を採用');
            adjustExecutiveLoyalty('admin', -10, '高額紹介手数料の支出に反発');
            return '看護部長案を採用し即戦力看護師2名を即時補充（費用 240万 / 看護師 +2・疲労 -5 / 看護部長 +10・事務長 -10）。';
          }
        }
      ]
    }
  ];

  function pickDecisionEvent(s) {
    const candidates = DECISION_EVENTS.filter(
      (ev) =>
        ev.id !== s.lastDecisionId &&
        (!ev.mode || ev.mode === s.hospitalMode) &&
        (!ev.isAvailable || ev.isAvailable(s))
    );
    if (candidates.length === 0) return null;
    // 公立モードで独法化が未完了かつ条件達成時は出現確率を少し優遇（28%優先）
    if (isPublicMode(s) && !s.publicIndepCorp) {
      const indepEv = candidates.find((c) => c.id === 'pub_indep_corp');
      if (indepEv && Math.random() < 0.28) return indepEv;
    }
    // Ver 2.0：事務長 vs 看護部長の意見対立（二択）を適度に差し込む（連続は回避）
    const wasConflict = typeof s.lastDecisionId === 'string' && s.lastDecisionId.startsWith('exec_conflict_');
    if (s.turn >= 4 && !wasConflict) {
      const conflicts = candidates.filter((c) => c.isExecutiveConflict);
      if (conflicts.length > 0) {
        const execs = ensureExecutivesState(s);
        const tense = execs.admin.status !== 'normal' || execs.nursing.status !== 'normal';
        const chance = tense ? 0.32 : 0.22;
        if (Math.random() < chance) {
          return conflicts[Math.floor(Math.random() * conflicts.length)];
        }
      }
    }
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  function handleNextTurnClick() {
    if (state.isGameOver) return;

    // 1〜3ターン目は100%確定発生、4ターン目以降は70%確率で経営決裁イベント発生
    const shouldTrigger = state.turn <= 3 || Math.random() < 0.70;
    if (shouldTrigger) {
      const ev = pickDecisionEvent(state);
      if (ev) {
        showDecisionModal(ev);
        return;
      }
    }
    executeMonthSettlement(null);
  }

  function buildDecisionDynamicNote(ev, s, proj) {
    const hasPaidOption = ev.options.some((o) => (o.cost || 0) > 0);
    const hasFatigueIncrease = ev.options.some((o) => o.tags.some((t) => t.text.includes('疲労 +') || t.text.includes('疲労度 +')));

    // 最優先：資金危機または疲労危機の警告
    if (proj.projectedEndCash <= 300 && hasPaidOption) {
      return {
        cls: 'is-danger',
        text: `現在、月末予測キャッシュが ${formatManYen(proj.projectedEndCash)} と逼迫しています。即時支出を伴う案は資金ショートを招く恐れがあるため慎重にご判断ください。`
      };
    }
    if (s.fatigue >= 60 && hasFatigueIncrease) {
      return {
        cls: 'is-danger',
        text: `現在の疲労度は ${s.fatigue}% と高水準です。現場負荷が増える案を選ぶと月末の突発離職・医療事故リスクが高まる点にご注意ください。`
      };
    }

    // 案件別の状況連動コメント
    if ((ev.id === 'care_facility_pact' || ev.id === 'qc_circle_support' || ev.id === 'night_emergency_triage') && proj.alos > 16.0) {
      return {
        cls: '',
        text: `現在の平均在院日数は ${proj.alos.toFixed(1)}日 です。7対1要件（16.0日以内）の達成に向けて、在院日数を短縮できる案は有力な選択肢となります。`
      };
    }
    if ((ev.id === 'medical_assoc_hotline' || ev.id === 'demo_equipment_lease' || ev.id === 'local_media_coverage') && proj.demandLimit < proj.policy.targetRate) {
      return {
        cls: '',
        text: `現在の需要上限（${Math.round(proj.demandLimit * 100)}%）が目標稼働率を下回っています。集患力を伸ばす案は収益拡大に直結しやすい状況です。`
      };
    }
    if (ev.id === 'nurse_night_shift') {
      const addCost = s.staff.nurse * 3;
      return {
        cls: proj.operatingProfit < addCost ? 'is-warn' : '',
        text: `現在の看護師 ${s.staff.nurse}名 で満額承認すると月間人件費が +${formatMan(addCost)} 増加します（当月予測営業利益 ${formatMan(proj.operatingProfit, true)}）。長期の定着効果と採算のバランスをご確認ください。`
      };
    }
    if (ev.id === 'generic_drugs') {
      const saveEst = Math.round(proj.totalRevenue * 0.03);
      return {
        cls: '',
        text: `全面切替なら現在の売上規模で毎月約 ${formatMan(saveEst)} のコスト削減が見込めます。疲労（現在${s.fatigue}%）に余裕があれば大きな収益改善になります。`
      };
    }
    if (ev.id === 'direct_recruiting' && proj.tier.id !== '7') {
      return {
        cls: '',
        text: `今後「7対1」昇格や増床に向けて看護師・スタッフを増員されるご予定であれば、採用費20%OFFは早い段階で投資回収できる見込みです。`
      };
    }
    if (ev.id === 'priv_tax_planning' || ev.id === 'priv_exec_bonus') {
      return {
        cls: proj.estimatedMarchTax >= 600 ? 'is-warn' : '',
        text: `当年度の3月予測法人税は約 ${formatManYen(proj.estimatedMarchTax)} です。現金に余裕があれば前倒し投資や決算賞与で節税と現場強化を両立できます。`
      };
    }
    if (ev.id === 'pub_indep_corp') {
      return {
        cls: '',
        text: `現在の手元現金は ${formatManYen(s.cash)}・疲労度 ${s.fatigue}% です。移行費800万と疲労+12を耐えられるなら、独法化は公立病院の経営を劇的に変える最優先改革です。`
      };
    }
    if (ev.id === 'pub_assembly_grill' || ev.id === 'pub_mayor_pediatric') {
      const trust = Math.round(s.publicTrust || 60);
      return {
        cls: trust <= 35 ? 'is-danger' : '',
        text: `現在の地域信頼度は ${trust}pt です（20以下で議会解任）。年度実質収支（${formatMan(proj.projectedFyRealProfit, true)}）と信頼度のバランスを意識してご判断ください。`
      };
    }
    if (ev.isExecutiveConflict) {
      const execs = ensureExecutivesState(s);
      const lowExec = execs.admin.loyalty <= 35 || execs.nursing.loyalty <= 35;
      return {
        cls: lowExec ? 'is-danger' : 'is-warn',
        text: `現在の忠誠度は「事務長 ${execs.admin.loyalty} / 看護部長 ${execs.nursing.loyalty}」です。採用しなかった側の忠誠度が-10されるため、30以下（予兆）や10以下（暴走）に近い役員への配慮をご検討ください。`
      };
    }
    if (proj.projectedEndCash < 1200 && hasPaidOption) {
      return {
        cls: 'is-warn',
        text: `月末予測キャッシュは ${formatManYen(proj.projectedEndCash)} と余裕がやや少なめです。現金支出を伴う案を選ぶ場合は来月以降の資金繰りをご留意ください。`
      };
    }
    return {
      cls: '',
      text: `現在、現金 ${formatManYen(s.cash)}・疲労度 ${s.fatigue}%・看護基準 ${proj.tier.label} です。中長期の病院方針に照らしてご決裁ください。`
    };
  }

  function showDecisionModal(ev) {
    const currentLabel = formatDateLabel(state.year, state.month);
    const proj = calculateMonthProjection(state);
    const glossaryText = DECISION_GLOSSARY[ev.id] || '病院経営の中長期的な収益・安全性に関わる重要案件です。';
    const dynamicNote = buildDecisionDynamicNote(ev, state, proj);

    const optButtonsHtml = ev.options
      .map((opt, idx) => {
        const cost = opt.cost || 0;
        const canAfford = state.cash >= cost;
        const tagsHtml = opt.tags
          .map((t) => `<span class="effect-pill ${t.type} num">${t.text}</span>`)
          .join('');
        return `
          <button type="button" class="decision-card-btn" data-opt-idx="${idx}" ${canAfford ? '' : 'disabled'}>
            <div class="decision-card-head">
              <div class="decision-card-title-wrap">
                <span class="decision-opt-badge">${opt.code}</span>
                <span class="decision-card-title">${opt.label}</span>
              </div>
              ${!canAfford ? `<span class="decision-shortage-badge num">現金不足（必要${formatMan(cost)}）</span>` : ''}
            </div>
            <div class="decision-tags">${tagsHtml}</div>
          </button>
        `;
      })
      .join('');

    const conflictBannerHtml = ev.isExecutiveConflict
      ? `
      <div class="exec-conflict-banner">
        <span class="exec-conflict-vs">
          <svg class="ic ic-xs"><use href="#ic-zap"></use></svg>
          <span>役員意見対立（二者択一）</span>
        </span>
        <span class="num">事務長 ${ensureExecutivesState(state).admin.loyalty} vs 看護部長 ${ensureExecutivesState(state).nursing.loyalty}</span>
      </div>`
      : '';

    const bodyHtml = `
      ${conflictBannerHtml}
      <div class="decision-meta">
        <span class="decision-code num">${ev.code} // ${currentLabel} ${ev.isExecutiveConflict ? '役員対立決裁' : '経営決裁'}</span>
        <span class="decision-dept">${ev.dept}</span>
      </div>
      <div class="decision-header-box">
        <div class="decision-header-top">
          <svg class="ic ic-xs"><use href="#ic-clipboard"></use></svg>
          <span>院長承認依頼（選択後、当月決算へ反映）</span>
        </div>
        <h4 class="decision-title">${ev.title}</h4>
        <p class="decision-desc">${ev.desc}</p>
      </div>
      <div class="decision-advisor-box">
        <div class="decision-advisor-head">
          <svg class="ic ic-xs"><use href="#ic-briefcase"></use></svg>
          <span>経営企画室 参謀からの補足</span>
        </div>
        <p class="decision-advisor-term">${glossaryText}</p>
        <p class="decision-advisor-note ${dynamicNote.cls} num">${dynamicNote.text}</p>
      </div>
      <div class="decision-cash-line">
        <span>現在の手元現金 / 月末予測残高</span>
        <strong class="num">${formatManYen(state.cash)} / ${formatManYen(proj.projectedEndCash)}</strong>
      </div>
      <div class="decision-options" id="decision-options-wrap">
        ${optButtonsHtml}
      </div>
    `;

    openModal({
      title: ev.isExecutiveConflict ? '役員意見対立（二者択一決裁）' : '経営決裁（稟議承認）',
      bodyHtml,
      footerHtml: `<span style="font-size:11px;color:#64748b;width:100%;text-align:center;">いずれかの対応案をタップして決裁し、当月決算を実行します</span>`,
      lockClose: true
    });

    document.getElementById('decision-options-wrap').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-opt-idx]');
      if (!btn || btn.disabled) return;
      const opt = ev.options[Number(btn.dataset.optIdx)];
      if (!opt) return;

      // 決裁コストの即時引き落としと効果適用（当月の経営計算へ即反映）
      if (opt.cost && opt.cost > 0) {
        state.cash -= opt.cost;
        state.monthlySpotSpend += opt.cost;
      }
      state.lastDecisionId = ev.id;
      const summaryText = opt.apply(state);
      addLog('info', `【決裁】${summaryText}`, currentLabel);

      // そのまま当月の月次決算を実行
      executeMonthSettlement({
        title: ev.title,
        dept: ev.dept,
        choiceLabel: `${opt.code}：${opt.label}`,
        summaryText
      });
    });
  }

  // ==========================================================================
  // Ver 2.0：院内役員（事務長・看護部長）月次忠誠度更新・予兆・暴走処理
  // ==========================================================================
  function processMonthlyExecutives(proj, monthEvents, currentLabel) {
    const execs = ensureExecutivesState(state);
    const alerts = [];
    let extraInflow = 0;
    let extraOutflow = 0;

    // 連続赤字カウント更新
    if (proj.operatingProfit < 0) {
      state.deficitStreak = (Number(state.deficitStreak) || 0) + 1;
    } else {
      state.deficitStreak = 0;
    }

    // 暴走クールダウン減算
    for (const key of ['admin', 'nursing']) {
      if (execs[key].rampageCooldown > 0) {
        execs[key].rampageCooldown = Math.max(0, execs[key].rampageCooldown - 1);
      }
    }

    const hasVpBridge = Boolean(state.govInvestments && state.govInvestments.vp_nursing_director);
    const softenPenalty = (delta) => {
      if (delta >= 0 || !hasVpBridge) return delta;
      return Math.min(-1, Math.round(delta * 0.8));
    };

    // 1) 事務長の月次忠誠度評価（利益・キャッシュ・借入規律）
    let adminDelta = 0;
    const adminReasons = [];
    if (state.deficitStreak >= 2) {
      adminDelta -= 7;
      adminReasons.push(`${state.deficitStreak}ヶ月連続の営業赤字`);
    } else if (proj.operatingProfit < 0) {
      adminDelta -= 2;
      adminReasons.push('単月営業赤字');
    }

    if (state.monthlySpotSpend >= 1500 && state.cash < 1000) {
      adminDelta -= 6;
      adminReasons.push('現金薄での大型投資');
    } else if (state.cash < 500) {
      adminDelta -= 3;
      adminReasons.push('手元現金の急減');
    }

    const loanBal = getLoanBalance(state);
    const loanLim = getLoanLimit(state);
    const heavyDebt = (loanLim > 0 && loanBal >= loanLim * 0.70) || (!isPublicMode(state) && (proj.bankRating.grade === 'C' || proj.bankRating.grade === 'D'));
    if (heavyDebt && loanBal > 0) {
      adminDelta -= 5;
      adminReasons.push('借入依存度の上昇');
    }

    if (adminDelta === 0 && proj.operatingProfit >= 0) {
      const margin = proj.totalRevenue > 0 ? proj.operatingProfit / proj.totalRevenue : 0;
      if (margin >= 0.10 && state.cash >= 1500) {
        adminDelta += 3;
        adminReasons.push('高収益・潤沢キャッシュ');
      } else if (state.cash >= 1000) {
        adminDelta += 2;
        adminReasons.push('黒字・健全資金繰り');
      }
    }
    adminDelta = softenPenalty(adminDelta);
    if (adminDelta !== 0) {
      adjustExecutiveLoyalty('admin', adminDelta, adminReasons[0] || (adminDelta > 0 ? '収支改善' : '財務悪化'));
    }

    // 2) 看護部長の月次忠誠度評価（看護配置余裕・疲労度・現場負荷）
    let nursingDelta = 0;
    const nursingReasons = [];
    if (proj.tier.id === '13' || proj.tier.id === '15' || proj.tier.id === 'special') {
      nursingDelta -= 6;
      nursingReasons.push(`看護基準低下（${proj.tier.label}）`);
    } else if (proj.nurseMargin <= 1) {
      nursingDelta -= 5;
      nursingReasons.push(`看護配置ギリギリ（余裕+${proj.nurseMargin}名）`);
    }

    if (state.fatigue >= 80) {
      nursingDelta -= 6;
      nursingReasons.push(`危険疲労（${state.fatigue}%）`);
    } else if (state.fatigue >= 65) {
      nursingDelta -= 3;
      nursingReasons.push(`高疲労の継続（${state.fatigue}%）`);
    }

    if (nursingDelta === 0 && proj.nurseMargin >= 3 && state.fatigue < 45) {
      nursingDelta += 3;
      nursingReasons.push('看護余裕・低疲労の安定現場');
    } else if (nursingDelta === 0 && proj.nurseMargin >= 2 && state.fatigue < 55) {
      nursingDelta += 1;
      nursingReasons.push('安定した病棟運用');
    }
    nursingDelta = softenPenalty(nursingDelta);
    if (nursingDelta !== 0) {
      adjustExecutiveLoyalty('nursing', nursingDelta, nursingReasons[0] || (nursingDelta > 0 ? '現場安定' : '現場負担増'));
    }

    // 3) 暴走（<=10）および予兆（<=30）判定
    // --- 事務長 ---
    const adminEx = execs.admin;
    if (adminEx.loyalty <= 10 && adminEx.rampageCooldown <= 0) {
      const saved = Math.max(250, Math.round(proj.bedAndFixedCost * 0.18));
      state.cash += saved;
      extraInflow += saved;
      state.fatigue = clamp(state.fatigue + 12, 0, 100);
      state.quality = clamp(state.quality - 4, 0, 100);

      // 抗議離職 1〜2名（最低人数は保護）
      const protestCount = state.fatigue >= 60 ? 2 : 1;
      const departed = {};
      for (let i = 0; i < protestCount; i++) {
        const pool = [];
        if (state.staff.nurse > STAFF_DEFS.nurse.minCount) pool.push('nurse', 'nurse', 'nurse');
        if (state.staff.therapist > STAFF_DEFS.therapist.minCount) pool.push('therapist', 'therapist');
        if (state.staff.admin > STAFF_DEFS.admin.minCount) pool.push('admin', 'admin');
        if (pool.length === 0) break;
        const picked = pool[Math.floor(Math.random() * pool.length)];
        state.staff[picked] -= 1;
        departed[picked] = (departed[picked] || 0) + 1;
      }
      const depText = Object.keys(departed).map((k) => `${STAFF_DEFS[k].name} ${departed[k]}名`).join('・');

      adminEx.loyalty = 25;
      adminEx.status = getExecutiveStatus(adminEx.loyalty);
      adminEx.warned = true;
      adminEx.rampageCooldown = 3;
      adminEx.lastReason = '独断経費カットを実行';

      const effectLines = [
        `手元現金 +${formatManYen(saved)}（独断経費・残業費カット）`,
        `スタッフ疲労度 +12pt / 医療の質 -4`,
        depText ? `抗議退職が発生：${depText}` : '現場士気が大きく低下しました',
        '事務長忠誠度は一時鎮静化（25）しましたが、根本的な収支改善が必要です。'
      ];
      const logMsg = `【事務長・暴走】独断で経費・残業予算を一斉カットしました（現金 +${formatMan(saved)} / 疲労 +12 / 質 -4${depText ? ` / 抗議退職：${depText}` : ''}）。`;
      monthEvents.push({ type: 'danger', text: logMsg });
      addLog('danger', logMsg, currentLabel);
      alerts.push({
        execId: 'admin',
        kind: 'rampage',
        title: '事務長の独断暴走：強硬経費カット',
        speech: EXECUTIVES_DEF.admin.rampageSpeech,
        effects: effectLines
      });
    } else if (adminEx.loyalty <= 30 && !adminEx.warned) {
      adminEx.warned = true;
      const logMsg = `【事務長・予兆】忠誠度が ${adminEx.loyalty} へ低下。経費圧縮バフが弱体化し、暴走の兆候が出ています。`;
      monthEvents.push({ type: 'warn', text: logMsg });
      addLog('warn', logMsg, currentLabel);
      alerts.push({
        execId: 'admin',
        kind: 'warning',
        title: `事務長の不満が限界域（忠誠度 ${adminEx.loyalty}）`,
        speech: EXECUTIVES_DEF.admin.warningSpeech,
        effects: [
          `主因：${adminEx.lastReason}`,
          '常時バフ低下：通常経費圧縮 -5% → -2%',
          '忠誠度10以下で「独断経費カット（現金増・疲労急増・離職）」が発動します。',
          '対策：営業黒字の回復・大型支出の抑制・借入の繰上返済で信頼を回復してください。'
        ]
      });
    }

    // --- 看護部長 ---
    const nursingEx = execs.nursing;
    if (nursingEx.loyalty <= 10 && nursingEx.rampageCooldown <= 0) {
      const useAgencyRoute = proj.nurseMargin <= 1 && state.cash >= 500;
      let speech = EXECUTIVES_DEF.nursing.rampageSpeechCap;
      let title = '看護部長の独断暴走：病棟受入制限（72%上限）';
      let effectLines = [];
      let logMsg = '';

      if (useAgencyRoute) {
        const agencyCost = 450;
        state.cash -= agencyCost;
        extraOutflow += agencyCost;
        state.staff.nurse += 2;
        state.fatigue = clamp(state.fatigue - 6, 0, 100);
        speech = EXECUTIVES_DEF.nursing.rampageSpeechAgency;
        title = '看護部長の独断暴走：高額紹介会社への緊急発注';
        effectLines = [
          `手元現金 -${formatManYen(agencyCost)}（高額人材紹介手数料の緊急支出）`,
          '即戦力看護師 +2名を即時配置（翌月の基準維持を確保）',
          '現場疲労度 -6pt（人手補充による安心感）',
          '看護部長忠誠度は一時鎮静化（25）しました。人員余裕の確保を急いでください。'
        ];
        logMsg = `【看護部長・暴走】基準割れを防ぐため高額人材紹介会社へ独断発注（現金 -${formatMan(agencyCost)} / 看護師 +2名 / 疲労 -6）。`;
      } else {
        // 既存の受入制限バフがあれば期間上書き、なければ追加
        state.tempBuffs = (state.tempBuffs || []).filter((b) => b.id !== 'exec_nursing_cap');
        state.tempBuffs.push({
          id: 'exec_nursing_cap',
          name: '看護部長・独断受入制限',
          monthsLeft: 2,
          maxOccCap: 0.72
        });
        state.fatigue = clamp(state.fatigue - 10, 0, 100);
        effectLines = [
          '今後2ヶ月間、新規入院の稼働率上限を 72% へ強制制限（売上減少）',
          'スタッフ疲労度 -10pt（病棟の安全確保を最優先）',
          '看護部長忠誠度は一時鎮静化（25）しました。配置余裕と福利厚生で信頼を回復してください。'
        ];
        logMsg = '【看護部長・暴走】現場保護のため今後2ヶ月間の病床稼働率上限を72%へ独断制限しました（売上減 / 疲労 -10）。';
      }

      nursingEx.loyalty = 25;
      nursingEx.status = getExecutiveStatus(nursingEx.loyalty);
      nursingEx.warned = true;
      nursingEx.rampageCooldown = 3;
      nursingEx.lastReason = useAgencyRoute ? '高額紹介会社へ緊急発注' : '病床稼働72%へ独断制限';

      monthEvents.push({ type: 'danger', text: logMsg });
      addLog('danger', logMsg, currentLabel);
      alerts.push({
        execId: 'nursing',
        kind: 'rampage',
        title,
        speech,
        effects: effectLines
      });
    } else if (nursingEx.loyalty <= 30 && !nursingEx.warned) {
      nursingEx.warned = true;
      const logMsg = `【看護部長・予兆】忠誠度が ${nursingEx.loyalty} へ低下。離職抑制バフが停止し、暴走の兆候が出ています。`;
      monthEvents.push({ type: 'warn', text: logMsg });
      addLog('warn', logMsg, currentLabel);
      alerts.push({
        execId: 'nursing',
        kind: 'warning',
        title: `看護部長の不満が限界域（忠誠度 ${nursingEx.loyalty}）`,
        speech: EXECUTIVES_DEF.nursing.warningSpeech,
        effects: [
          `主因：${nursingEx.lastReason}`,
          '常時バフ停止：突発離職率 -20% 効果が喪失',
          '忠誠度10以下で「独断の受入制限（72%上限）」または「高額紹介会社発注（-450万）」が発動します。',
          '対策：福利厚生の実施・看護師の余裕確保（+3名以上）・疲労度45%未満維持で信頼を回復してください。'
        ]
      });
    }

    return { extraInflow, extraOutflow, alerts };
  }

  // ==========================================================================
  // 月次決算・ターン進行（SPEC.md 3.6 修正後の厳密な順序で実行）
  // ==========================================================================
  function executeMonthSettlement(decisionResult) {
    if (state.isGameOver) return;

    const currentLabel = formatDateLabel(state.year, state.month);
    const prevTierId = state.history.length > 0 ? state.history[state.history.length - 1].tierId : '10';

    // [1] 当月の稼働・施設基準・発生収益の確定（決裁反映後・突発離職前の当月実働人員で確定）
    const proj = calculateMonthProjection(state);

    // [2] 今月の診療報酬入金（2ヶ月前分）と売掛金キューのシフト
    const inflow = state.receivables[0];
    state.cash += inflow;
    state.receivables = [state.receivables[1], proj.totalRevenue];

    // [3] 今月の定常支出キャッシュアウト（人件費・材料費・固定費・借入元利返済）
    //     ※借入元本の減算も実施
    for (const loan of state.loans) {
      if (loan.remaining <= 0) continue;
      loan.remaining = Math.max(0, loan.remaining - Math.min(loan.remaining, loan.monthlyPrincipal));
    }
    state.loans = state.loans.filter((l) => l.remaining > 0);
    state.cash -= proj.regularOutflow;

    // [4] 損益（P/L）とキャッシュ（C/F）の分離記録
    state.cumulativeOperatingProfit += proj.operatingProfit;
    state.fiscalYearOperatingProfit = (Number(state.fiscalYearOperatingProfit) || 0) + proj.operatingProfit;
    const totalOutflowThisMonth = proj.regularOutflow + state.monthlySpotSpend + state.monthlyLoanRepayExtra;
    let extraSpecialInflow = 0;
    let extraSpecialOutflow = 0;

    // [5] 決算後の疲労度・医療の質更新 および 月末リスク判定（離職・事故・イベント）
    //     ※当月働いた分の報酬・看護基準はすでに確定済み。離職は翌月の運営・基準に響く。
    const monthEvents = [];

    // 看護基準の届出タイムラグ更新＆通知
    const prevAppliedTier = getTierById(prevTierId);
    if (proj.tier.order > prevAppliedTier.order) {
      const msg = proj.tier.id === 'special'
        ? '人員基準未達または行政指導により「特別入院基本料（1.2万/日）」へ降格しました。'
        : `看護配置基準が「${proj.tier.label}」へ降格しました。人員配置または受入方針を見直してください。`;
      monthEvents.push({ type: 'danger', text: msg });
      addLog('danger', msg, currentLabel);
    }

    // 翌月適用する届出基準（activeNurseTierId）を更新：昇格は1ヶ月タイムラグで翌月適用
    if (proj.pendingUpgradeTier) {
      state.activeNurseTierId = proj.pendingUpgradeTier.id;
      const msg = `看護配置基準「${proj.pendingUpgradeTier.label}」の届出が受理されました。翌月から新単価（${proj.pendingUpgradeTier.baseUnit.toFixed(2)}万円/日）が適用されます。`;
      monthEvents.push({ type: 'good', text: msg });
      addLog('good', msg, currentLabel);
      if (proj.pendingUpgradeTier.id === '7' && !state.milestones.firstTier7) {
        state.milestones.firstTier7 = true;
        addChronicle('昇格', '最上位看護配置基準「7対1」取得', '手厚い看護配置と在院日数短縮により7対1届出が受理されました。', true, currentLabel);
      }
    } else if (proj.tier.id !== 'special') {
      state.activeNurseTierId = proj.tier.id;
    } else {
      state.activeNurseTierId = '15';
    }

    // 累計治療患者数の積算
    const monthlyTreated = Math.max(1, Math.round((proj.avgPatients * 30) / Math.max(10, proj.alos)));
    state.totalPatientsTreated = (state.totalPatientsTreated || 0) + monthlyTreated;

    // 組織ガバナンス（100床以上で組織摩擦度を更新）
    if (state.beds >= 100) {
      state.orgFriction = clamp((state.orgFriction || 0) + proj.orgFrictionDelta, 0, 100);
    } else {
      state.orgFriction = 0;
    }

    // 疲労度更新
    state.fatigue = clamp(state.fatigue + proj.fatigueDelta, 0, 100);

    // 医療の質更新（施設基準＋疲労帯＋スター医師月次効果－組織摩擦ペナルティ）
    let qualityDelta = proj.tier.qualityDelta + (proj.starTotals ? proj.starTotals.qualityMonthly : 0) - (proj.govQualityPenalty || 0);
    if (state.fatigue < 50) qualityDelta += 0.5;
    else if (state.fatigue >= 85) qualityDelta -= 5.0;
    else if (state.fatigue >= 70) qualityDelta -= 2.0;
    state.quality = clamp(Math.round(state.quality + qualityDelta), 0, 100);

    // 地域支持率（0〜100%）の月次更新
    const units = getWardUnits(state);
    let supportDelta =
      (proj.effectiveQuality - 50) * 0.08 +
      (proj.tier.id === '7' ? 1.5 : proj.tier.id === '10' ? 0.4 : proj.tier.id === 'special' ? -4.0 : -0.8) +
      units.community * 0.4 +
      (state.facilities.liaison ? 0.5 : 0) +
      (state.softInvestments && state.softInvestments.front_sales ? 0.4 : 0);
    if (state.adminPenaltyActive) supportDelta -= 5.0;
    state.regionalSupport = clamp(Math.round(state.regionalSupport + supportDelta), 0, 100);

    // 行政指導ペナルティ（ブラック経営対策：15対1未満 または 医療の質<=15が2ヶ月連続）
    const isBelow15 = proj.qualifiedTier.id === 'special';
    if (state.quality <= 15) {
      state.lowQualityStreak = (state.lowQualityStreak || 0) + 1;
    } else {
      state.lowQualityStreak = 0;
    }

    const shouldTriggerAdminPenalty = isBelow15 || state.lowQualityStreak >= 2;
    if (shouldTriggerAdminPenalty && !state.adminPenaltyActive) {
      state.adminPenaltyActive = true;
      const reason = isBelow15 ? '看護師数が15対1基準を下回ったため' : '医療の質15以下が2ヶ月連続したため';
      const msg = `【行政指導発動】${reason}、特別入院基本料（1.2万/日）・集患力-45%・新規融資停止の行政処分を受けました。`;
      monthEvents.push({ type: 'danger', text: msg });
      addLog('danger', msg, currentLabel);
    } else if (!shouldTriggerAdminPenalty && state.adminPenaltyActive && state.quality > 20) {
      state.adminPenaltyActive = false;
      const msg = '人員配置および医療の質の改善が確認され、行政指導ペナルティが解除されました。';
      monthEvents.push({ type: 'good', text: msg });
      addLog('good', msg, currentLabel);
    }

    // 医療事故等の一時集患ペナルティを自然減衰
    state.incidentDemandPenalty = Math.max(0, round1((state.incidentDemandPenalty - 0.04) * 100) / 100);

    // 突発離職・医療事故判定（決算後・更新後の疲労度ベース＋決裁リスク軽減倍率適用）
    let extraIncidentCost = 0;
    let turnoverProb = 0;
    let turnoverRange = [0, 0];
    let accidentProb = 0;
    let accidentSeverity = 'none';

    if (state.fatigue >= 85) {
      turnoverProb = 0.40;
      turnoverRange = [2, 4];
      accidentProb = 0.25;
      accidentSeverity = 'major';
    } else if (state.fatigue >= 70) {
      turnoverProb = 0.18;
      turnoverRange = [1, 2];
      accidentProb = 0.10;
      accidentSeverity = 'moderate';
    } else if (state.fatigue >= 50) {
      turnoverProb = 0.05;
      turnoverRange = [1, 1];
      accidentProb = 0.02;
      accidentSeverity = 'near';
    }

    const mods = state.decisionMods || createDefaultDecisionMods();
    const starTot = proj.starTotals || getStarDoctorTotals(state);
    const execMods = proj.execMods || getExecutiveMods(state);
    turnoverProb *= mods.turnoverRiskMult * starTot.turnoverRiskMult * (proj.govTurnoverMult || 1.0) * execMods.nursingTurnoverMult;
    accidentProb *= mods.accidentRiskMult * starTot.accidentRiskMult;

    // 突発離職抽選
    if (turnoverProb > 0 && Math.random() < turnoverProb) {
      const count =
        turnoverRange[0] + Math.floor(Math.random() * (turnoverRange[1] - turnoverRange[0] + 1));
      const departedSummary = {};

      for (let i = 0; i < count; i++) {
        // 看護師・コメディカル・事務・医師の重み付け抽選（最低人数を下回らない範囲）
        const pool = [];
        if (state.staff.nurse > STAFF_DEFS.nurse.minCount) pool.push('nurse', 'nurse', 'nurse', 'nurse');
        if (state.staff.therapist > STAFF_DEFS.therapist.minCount) pool.push('therapist', 'therapist');
        if (state.staff.admin > STAFF_DEFS.admin.minCount) pool.push('admin', 'admin');
        if (state.staff.doctor > STAFF_DEFS.doctor.minCount) pool.push('doctor');
        if (pool.length === 0) break;
        const picked = pool[Math.floor(Math.random() * pool.length)];
        state.staff[picked] -= 1;
        departedSummary[picked] = (departedSummary[picked] || 0) + 1;
      }

      const parts = Object.keys(departedSummary).map((k) => `${STAFF_DEFS[k].name} ${departedSummary[k]}名`);
      if (parts.length > 0) {
        const msg = `疲労蓄積により月末退職が発生しました：${parts.join('、')}（翌月の施設基準・運営に影響）。`;
        monthEvents.push({ type: 'danger', text: msg });
        addLog('danger', msg, currentLabel);
      }
    }

    // 医療事故・ヒヤリハット抽選
    if (accidentProb > 0 && Math.random() < accidentProb) {
      if (accidentSeverity === 'near') {
        state.quality = clamp(state.quality - 3, 0, 100);
        const msg = '過労によるヒヤリハットが複数報告されました（医療の質 -3）。早めの負荷軽減が必要です。';
        monthEvents.push({ type: 'warn', text: msg });
        addLog('warn', msg, currentLabel);
      } else if (accidentSeverity === 'moderate') {
        const penalty = 300 + Math.floor(Math.random() * 4) * 100; // 300〜600万
        extraIncidentCost += penalty;
        state.cash -= penalty;
        state.quality = clamp(state.quality - 8, 0, 100);
        state.regionalSupport = clamp(state.regionalSupport - 5, 0, 100);
        if (isPublicMode(state)) state.publicTrust = clamp((state.publicTrust || 60) - 4, 0, 100);
        state.incidentDemandPenalty = Math.min(0.15, state.incidentDemandPenalty + 0.06);
        const msg = `医療事故が発生しました。賠償・対応費 ${formatManYen(penalty)} を支出（医療の質 -8・地域支持率 -5%${isPublicMode(state) ? '・地域信頼度 -4' : ''}）。`;
        monthEvents.push({ type: 'danger', text: msg });
        addLog('danger', msg, currentLabel);
      } else if (accidentSeverity === 'major') {
        const penalty = 800 + Math.floor(Math.random() * 5) * 100; // 800〜1200万
        extraIncidentCost += penalty;
        state.cash -= penalty;
        state.quality = clamp(state.quality - 15, 0, 100);
        state.regionalSupport = clamp(state.regionalSupport - 10, 0, 100);
        if (isPublicMode(state)) state.publicTrust = clamp((state.publicTrust || 60) - 10, 0, 100);
        state.fatigue = clamp(state.fatigue + 10, 0, 100);
        state.incidentDemandPenalty = Math.min(0.20, state.incidentDemandPenalty + 0.10);
        const msg = `重大な医療事故が発生しました。賠償・対応費 ${formatManYen(penalty)} を支出（医療の質 -15・地域支持率 -10%・疲労 +10${isPublicMode(state) ? '・地域信頼度 -10' : ''}）。`;
        monthEvents.push({ type: 'danger', text: msg });
        addLog('danger', msg, currentLabel);
      }
    }

    // 月末のスター医師 要求条件・不満度・契約期間判定（決算後）
    if (Array.isArray(state.starDoctors) && state.starDoctors.length > 0) {
      const remainingStars = [];
      for (const entry of state.starDoctors) {
        const def = getStarDoctorDef(entry.id);
        if (!def) continue;
        const req = checkStarDoctorRequirement(def, state, proj);
        let departed = false;

        if (!req.met) {
          entry.dissatisfaction = (entry.dissatisfaction || 0) + 1;
          if (entry.dissatisfaction >= 3) {
            departed = true;
            state.regionalSupport = clamp(state.regionalSupport - 3, 0, 100);
            const msg = `【電撃退局】スター医師「${def.name}」の要求条件未達（${req.missingText}）が続き、他院へ引き抜かれました（地域支持率 -3%）。`;
            monthEvents.push({ type: 'danger', text: msg });
            addLog('danger', msg, currentLabel);
          } else {
            const msg = `スター医師「${def.name}」が不満を募らせています（不満 ${entry.dissatisfaction}/3：${req.missingText}）。`;
            monthEvents.push({ type: 'warn', text: msg });
            addLog('warn', msg, currentLabel);
          }
        } else {
          entry.dissatisfaction = Math.max(0, (entry.dissatisfaction || 0) - 1);
        }

        if (!departed && typeof entry.monthsRemaining === 'number') {
          entry.monthsRemaining -= 1;
          if (entry.monthsRemaining <= 0) {
            departed = true;
            const msg = `フリーランス専門医「${def.name}」が契約期間満了により退任しました。`;
            monthEvents.push({ type: 'warn', text: msg });
            addLog('warn', msg, currentLabel);
          }
        }

        if (!departed) remainingStars.push(entry);
      }
      state.starDoctors = remainingStars;
    }

    // その他ランダムイベント（医療機器修繕・地域連携・診療報酬改定）
    const installedCount = Object.keys(state.facilities).filter((k) => state.facilities[k]).length;
    if (installedCount > 0 && Math.random() < 0.08 + installedCount * 0.015) {
      const repair = 150 + Math.floor(Math.random() * 4) * 50; // 150〜300万
      extraIncidentCost += repair;
      state.cash -= repair;
      const msg = `医療機器の突発故障が発生し、緊急修繕費 ${formatManYen(repair)} を支出しました。`;
      monthEvents.push({ type: 'warn', text: msg });
      addLog('warn', msg, currentLabel);
    } else if (state.quality >= 65 && state.clinicLinkBonus < 0.06 && Math.random() < 0.14) {
      state.clinicLinkBonus = round1((state.clinicLinkBonus + 0.02) * 100) / 100;
      const msg = '高い医療の質が評価され、近隣クリニックとの紹介連携が拡大しました（集患力 +2%）。';
      monthEvents.push({ type: 'good', text: msg });
      addLog('good', msg, currentLabel);
    }

    // 公立モード：月次の地域信頼度（0〜100・初期50）更新
    if (isPublicMode(state)) {
      let trustDelta = 0;
      const isDeficit = proj.operatingProfit < 0;
      if (proj.operatingProfit < -250) trustDelta -= 2;
      else if (isDeficit) trustDelta -= 1;
      else trustDelta += 1;

      if (!isDeficit) {
        if (proj.effectiveQuality >= 75) trustDelta += 1;
        if (proj.tier.id === '7') trustDelta += 1;
      }
      if (proj.effectiveQuality < 40) trustDelta -= 2;
      if (proj.tier.id === 'special') trustDelta -= 5;
      if (state.adminPenaltyActive) trustDelta -= 4;
      state.publicTrust = clamp(Math.round((state.publicTrust ?? 50) + trustDelta), 0, 100);
    }

    // 民間モード：9月中間決算（上半期課税所得の14%を中間納付）
    if (state.month === 9 && !isPublicMode(state)) {
      const taxableHalf = Math.max(0, (Number(state.fiscalYearOperatingProfit) || 0) - (Number(state.taxDeductionBonus) || 0));
      const interimTax = Math.round(taxableHalf * 0.14);
      if (interimTax > 0) {
        state.cash -= interimTax;
        extraSpecialOutflow += interimTax;
        state.fiscalYearInterimTaxPaid = (Number(state.fiscalYearInterimTaxPaid) || 0) + interimTax;
        const taxMsg = `【9月中間決算・法人税中間納付】上半期営業利益 ${formatManYen(state.fiscalYearOperatingProfit, true)}（控除 ${formatMan(state.taxDeductionBonus || 0)}）に対し、中間法人税 ${formatManYen(interimTax)}（14%）を現金納付しました。`;
        monthEvents.push({ type: 'warn', text: taxMsg });
        addLog('warn', taxMsg, currentLabel);
      } else {
        const noTaxMsg = '【9月中間決算】特別償却控除または上半期損益により、中間法人税の納付はありませんでした。';
        monthEvents.push({ type: 'info', text: noTaxMsg });
        addLog('info', noTaxMsg, currentLabel);
      }
    }

    // 年度末（3月）決算処理：民間は年間確定28%の残額納付、公立は赤字補填型繰入金＆実質収支評価
    if (state.month === 3) {
      if (!isPublicMode(state)) {
        const taxableProfit = Math.max(0, (Number(state.fiscalYearOperatingProfit) || 0) - (Number(state.taxDeductionBonus) || 0));
        const annualTax = Math.round(taxableProfit * 0.28);
        const alreadyPaid = Number(state.fiscalYearInterimTaxPaid) || 0;
        const finalTax = Math.max(0, annualTax - alreadyPaid);
        if (finalTax > 0) {
          state.cash -= finalTax;
          extraSpecialOutflow += finalTax;
          const taxMsg = `【3月本決算・法人税確定納付】年間営業利益 ${formatManYen(state.fiscalYearOperatingProfit, true)}（控除 ${formatMan(state.taxDeductionBonus || 0)} / 中間納付済 ${formatMan(alreadyPaid)}）に対し、確定残額 ${formatManYen(finalTax)} を現金納付しました。`;
          monthEvents.push({ type: 'warn', text: taxMsg });
          addLog('warn', taxMsg, currentLabel);
        } else {
          const noTaxMsg = `【3月本決算】特別償却控除・中間納付済（${formatMan(alreadyPaid)}）により、3月の追加納税はありませんでした。`;
          monthEvents.push({ type: 'info', text: noTaxMsg });
          addLog('info', noTaxMsg, currentLabel);
        }
        state.fiscalYearOperatingProfit = 0;
        state.taxDeductionBonus = 0;
        state.fiscalYearInterimTaxPaid = 0;
      } else {
        const realAnnual = Math.round(Number(state.fiscalYearOperatingProfit) || 0);
        const subsidy = getAnnualSubsidyEstimate(state, realAnnual);
        state.cash += subsidy;
        extraSpecialInflow += subsidy;
        const subBreakdown = realAnnual < 0
          ? `基礎交付＋赤字70%補填（上限3,000万）`
          : `実質黒字のため基礎交付額のみ`;
        const subMsg = `【3月本決算・自治体繰入金】${formatManYen(subsidy)} が交付されました（${subBreakdown}・非課税）。`;
        monthEvents.push({ type: 'good', text: subMsg });
        addLog('good', subMsg, currentLabel);

        if (realAnnual >= 0) {
          state.realProfitYears = (state.realProfitYears || 0) + 1;
          state.publicTrust = clamp((state.publicTrust ?? 50) + 10, 0, 100);
          state.publicMeritBonus = true;
          const realMsg = `【快挙・単年度実質黒字達成】繰入金抜きで営業黒字（${formatManYen(realAnnual, true)}）を達成！地域信頼度 +10・議会承認期間が永続で 2ヶ月→1ヶ月 へ短縮されました。`;
          monthEvents.push({ type: 'good', text: realMsg });
          addLog('good', realMsg, currentLabel);
          addChronicle(
            '黒字',
            `公立病院 単年度実質黒字を達成（通算${state.realProfitYears}回目）`,
            `自治体繰入金なしで営業利益 ${formatManYen(realAnnual, true)} を記録し、議会・市民から絶大な信頼を獲得しました。`,
            true,
            currentLabel
          );
        } else if (realAnnual >= -1500) {
          state.publicTrust = clamp((state.publicTrust ?? 50) - 3, 0, 100);
          const realMsg = `【年度実質収支】繰入金抜き営業損益は ${formatManYen(realAnnual, true)} の赤字でした（地域信頼度 -3）。`;
          monthEvents.push({ type: 'warn', text: realMsg });
          addLog('warn', realMsg, currentLabel);
        } else {
          state.publicTrust = clamp((state.publicTrust ?? 50) - 10, 0, 100);
          const realMsg = `【議会厳重注意】繰入金抜きの大幅赤字（${formatManYen(realAnnual, true)}）に対し、市議会から厳しい経営責任が問われました（地域信頼度 -10）。`;
          monthEvents.push({ type: 'danger', text: realMsg });
          addLog('danger', realMsg, currentLabel);
        }
        state.fiscalYearOperatingProfit = 0;
      }
    }

    // 公立モード：公募・議会承認待ち案件の月次進行（当月決算後に稼働反映）
    let queuedBedsApplied = false;
    if (Array.isArray(state.pendingQueue) && state.pendingQueue.length > 0) {
      const nextQueue = [];
      for (const item of state.pendingQueue) {
        const left = (Number(item.monthsLeft) || 1) - 1;
        if (left <= 0) {
          if (applyPendingItem(item, monthEvents, currentLabel)) {
            queuedBedsApplied = true;
          }
        } else {
          nextQueue.push(Object.assign({}, item, { monthsLeft: left }));
        }
      }
      state.pendingQueue = nextQueue;
    }

    // Ver 2.0：院内役員（事務長・看護部長）の月次忠誠度評価・予兆・暴走判定
    const execOutcome = processMonthlyExecutives(proj, monthEvents, currentLabel);
    extraSpecialInflow += execOutcome.extraInflow;
    extraSpecialOutflow += execOutcome.extraOutflow;
    const execAlerts = execOutcome.alerts;

    // 履歴へ記録
    const netCashChange =
      inflow + state.monthlyLoanInflow + extraSpecialInflow - (totalOutflowThisMonth + extraIncidentCost + extraSpecialOutflow);
    const record = {
      turn: state.turn,
      label: currentLabel,
      shortLabel: `${state.year}Y${state.month}M`,
      beds: state.beds,
      tierId: proj.tier.id,
      tierLabel: proj.tier.label,
      occupancy: Math.round(proj.actualRate * 100),
      alos: proj.alos,
      revenue: proj.totalRevenue,
      operatingExpense: proj.operatingExpense,
      operatingProfit: proj.operatingProfit,
      inflow: inflow + extraSpecialInflow,
      outflow: totalOutflowThisMonth + extraIncidentCost + extraSpecialOutflow,
      netCashChange,
      endCash: state.cash,
      fatigue: state.fatigue,
      quality: state.quality
    };
    state.history.push(record);
    if (state.history.length > 36) {
      state.history.shift();
    }

    // [6] 資金ショート / 公立モード議会解任 判定
    if (state.cash <= 0 || (isPublicMode(state) && (state.publicTrust || 0) <= 20)) {
      const isAssemblyDismissal = isPublicMode(state) && (state.publicTrust || 0) <= 20 && state.cash > 0;
      const isKurojiTosan = !isAssemblyDismissal && (state.cumulativeOperatingProfit > 0 || proj.operatingProfit > 0);
      state.isGameOver = true;
      state.gameOverInfo = {
        label: currentLabel,
        isAssemblyDismissal,
        isKurojiTosan,
        publicTrust: Math.round(state.publicTrust || 0),
        endCash: state.cash,
        receivablesTotal: state.receivables[0] + state.receivables[1],
        cumulativeProfit: state.cumulativeOperatingProfit,
        lastOperatingProfit: proj.operatingProfit,
        turn: state.turn,
        beds: state.beds,
        tierLabel: proj.tier.label
      };
      saveState();
      renderAll();
      showGameOverModal(state.gameOverInfo, monthEvents);
      return;
    }

    // 議会承認で病床増床が完了した場合のステージ進化判定（モーダル競合を避け沿革・状態・通知を更新）
    if (queuedBedsApplied) {
      if (state.beds >= 100 && state.highestStage < 2) {
        state.highestStage = 2;
        state.milestones.stage2 = true;
        addChronicle('昇格', 'STAGE 2「地域医療支援病院」へ昇格（100床到達）', '新棟建設（+50床）・一括採用UI・組織ガバナンス施策・広域集患が解放されました。', true, currentLabel);
        monthEvents.push({ type: 'good', text: '【STAGE 2昇格】100床に到達し「地域医療支援病院」へ進化しました！' });
      }
      if (state.beds >= 300 && state.highestStage < 3) {
        state.highestStage = 3;
        state.milestones.stage3 = true;
        addChronicle('昇格', 'STAGE 3「高度急性期 基幹病院」へ昇格（300床到達）', '救命救急センター開設および周辺病院統合（+100床）が解放されました。', true, currentLabel);
        monthEvents.push({ type: 'good', text: '【STAGE 3昇格】300床に到達し「高度急性期 基幹病院」へ進化しました！' });
      }
      if (state.beds >= MAX_BEDS && !state.milestones.conquest500) {
        state.milestones.conquest500 = true;
        addChronicle('制覇', '500床の巨大基幹病院を完全制覇', `就任から${state.turn}ヶ月で病床数500床へ到達しました。`, true, currentLabel);
        monthEvents.push({ type: 'good', text: '【完全制覇】病床数500床の巨大基幹病院を達成しました！' });
      }
    }

    // [7] 目標達成チェック（36ヶ月中期決算では豪華総括モーダルを後日開けるようフラグ保持）
    let newlyAchieved = null;
    let triggerMidtermSummary = false;
    if (!state.milestones.survival36 && state.turn >= 36) {
      state.milestones.survival36 = true;
      triggerMidtermSummary = true;
      newlyAchieved = {
        title: '中期決算到達：36ヶ月安定経営',
        desc: '3年間（36ヶ月）にわたり破綻せず急性期病院の経営を維持しました。'
      };
      addLog('good', '経営目標A（36ヶ月中期決算）を達成しました。', currentLabel);
      addChronicle('決算', '36ヶ月中期決算達成（3年間安定経営）', `${state.beds}床・${proj.tier.label}・地域支持率${state.regionalSupport}%で3年間を突破しました。`, true, currentLabel);
    }
    if (!state.milestones.prestige100 && state.beds >= 100 && proj.tier.id === '7' && proj.effectiveQuality >= 80 && (proj.units.general + proj.units.ortho + proj.units.stroke) > 0) {
      state.milestones.prestige100 = true;
      newlyAchieved = {
        title: '目標B達成：地域中核・名門急性期病院',
        desc: '病床数100床以上・看護基準「7対1」・医療の質80以上のすべてを達成しました。'
      };
      addLog('good', '経営目標B（100床・7対1・医療の質80）を達成しました。', currentLabel);
      addChronicle('栄誉', '地域中核・名門急性期病院認定（100床・7対1・質80）', '病院規模と医療の質の両立を達成しました。', true, currentLabel);
    }

    // 次の月へ進行
    state.turn += 1;
    state.month += 1;
    if (state.month > 12) {
      state.month = 1;
      state.year += 1;
    }

    // 公立モード（独法化前）：毎年4月に年功定期昇給（+1.5%、上限+20%）
    if (state.month === 4 && state.year >= 2 && hasPendingLag(state)) {
      const prevDrift = Number(state.publicWageDrift) || 0;
      const nextDrift = clamp(Math.round((prevDrift + 0.015) * 1000) / 1000, 0, 0.20);
      if (nextDrift > prevDrift) {
        state.publicWageDrift = nextDrift;
        const pct = Math.round((getSalaryMultiplier(state) - 1) * 100);
        const wageMsg = `【4月定期昇給・公立直営】公務員給与規定により人件費ベースが +1.5% 上昇しました（現在民間比 +${pct}%）。独法化により定期昇給を抑制できます。`;
        monthEvents.push({ type: 'warn', text: wageMsg });
        addLog('warn', wageMsg, formatDateLabel(state.year, state.month));
      }
    }

    // 四半期（4・7・10・1月）ごとにヘッドハンティング候補3名を自動更新
    if ([4, 7, 10, 1].includes(state.month)) {
      state.scoutPool = pickInitialScoutPool(state.starDoctors);
    }

    // 2年ごと診療報酬改定の「3ヶ月前（1月）骨子案予告」（3年目1月、5年目1月...）
    if (state.month === 1 && state.year >= 3 && (state.year - 1) % 2 === 0) {
      const prevRevId = state.activeRevision ? state.activeRevision.id : null;
      const revPool = FEE_REVISIONS.filter((r) => r.id !== prevRevId);
      const picked = revPool[Math.floor(Math.random() * revPool.length)] || FEE_REVISIONS[0];
      state.upcomingRevision = { id: picked.id, targetYear: state.year };
      const noticeMsg = `【3ヶ月後施行・改定骨子案】${state.year}年目4月の診療報酬改定は「${picked.name}」となる見通しです。${picked.summary}`;
      monthEvents.push({ type: 'warn', text: noticeMsg });
      addLog('warn', noticeMsg, formatDateLabel(state.year, state.month));
    }

    // 2年ごとの4月に診療報酬改定を正式施行（3年目4月、5年目4月...）
    if (state.month === 4 && state.year >= 3 && (state.year - 1) % 2 === 0) {
      let picked = state.upcomingRevision ? getFeeRevisionDef(state.upcomingRevision.id) : null;
      if (!picked) {
        const prevRevId = state.activeRevision ? state.activeRevision.id : null;
        const revPool = FEE_REVISIONS.filter((r) => r.id !== prevRevId);
        picked = revPool[Math.floor(Math.random() * revPool.length)] || FEE_REVISIONS[0];
      }
      state.activeRevision = { id: picked.id, appliedYear: state.year };
      state.upcomingRevision = null;
      const revMsg = `【診療報酬改定施行】「${picked.name}」が施行されました（2年間適用）。${picked.summary}`;
      monthEvents.push({ type: 'warn', text: revMsg });
      addLog('warn', revMsg, formatDateLabel(state.year, state.month));
      addChronicle('改定', `${state.year}年目4月 診療報酬改定「${picked.shortName}」施行`, picked.summary, false, formatDateLabel(state.year, state.month));
    }

    // 時限バフの残り月数を更新（当月分を消費）
    if (Array.isArray(state.tempBuffs) && state.tempBuffs.length > 0) {
      const nextBuffs = [];
      for (const buff of state.tempBuffs) {
        const left = (buff.monthsLeft || 1) - 1;
        if (left > 0) {
          nextBuffs.push(Object.assign({}, buff, { monthsLeft: left }));
        } else {
          const endMsg = `時限施策「${buff.name}」の適用期間が終了しました。`;
          monthEvents.push({ type: 'info', text: endMsg });
          addLog('info', endMsg, currentLabel);
        }
      }
      state.tempBuffs = nextBuffs;
    }

    // 翌月用の一時フラグをリセット（参謀カードは翌月の最優先課題へ自動復帰）
    state.welfareUsedThisMonth = false;
    state.govMeetingUsedThisMonth = false;
    state.monthlySpotSpend = 0;
    state.monthlyLoanInflow = 0;
    state.monthlyLoanRepayExtra = 0;
    state.monthlyExecFlags = {
      understaffedExpand: false,
      harshCutCount: 0,
      welfareBoosted: false,
      repayBoosted: false
    };
    advisorViewMode = 'auto';

    saveState();
    renderAll();
    showMonthlyReportModal(record, proj, monthEvents, newlyAchieved, decisionResult, triggerMidtermSummary, execAlerts);
  }

  // ==========================================================================
  // UIレンダリング
  // ==========================================================================
  function renderAll() {
    const proj = calculateMonthProjection(state);
    renderHeader(proj);
    renderHomeTab(proj);
    renderStaffTab(proj);
    renderInvestTab(proj);
    renderFinanceTab(proj);
    renderBottomBar(proj);
  }

  function renderHeader(proj) {
    const elDate = document.getElementById('hdr-date');
    const elTier = document.getElementById('hdr-tier');
    const elSeason = document.getElementById('hdr-season');
    const elQuality = document.getElementById('hdr-quality');

    elDate.textContent = formatDateLabel(state.year, state.month);
    elTier.textContent = proj.tier.label;
    elTier.className = `tier-badge tier-${proj.tier.id}`;
    elSeason.textContent = proj.season.tag;
    elQuality.textContent = String(proj.effectiveQuality);

    // 現金セル
    const cashCell = document.getElementById('kpi-cash-cell');
    document.getElementById('hdr-cash').textContent = formatMan(state.cash);
    const totalRec = state.receivables[0] + state.receivables[1];
    document.getElementById('hdr-receivables').textContent = `売掛 ${formatMan(totalRec)}`;

    cashCell.classList.remove('is-warn', 'is-danger');
    if (proj.projectedEndCash <= 0 || state.cash <= 500) {
      cashCell.classList.add('is-danger');
    } else if (proj.projectedEndCash < 1000 || state.cash < 1000) {
      cashCell.classList.add('is-warn');
    }

    // 稼働率セル
    document.getElementById('hdr-occupancy').textContent = `${Math.round(proj.actualRate * 100)}%`;
    document.getElementById('hdr-beds').textContent = `${Math.round(proj.avgPatients)} / ${state.beds}床`;

    // 総人員セル
    document.getElementById('hdr-staff').textContent = `${getTotalStaff(state)}名`;
    document.getElementById('hdr-labor-ratio').textContent = `人件費率 ${proj.laborRatio}%`;

    // モードステータスバー（民間：銀行格付け＆3月税見込 / 公立：地域信頼度＆実質収支）
    const modeDot = document.getElementById('hdr-mode-dot');
    const modeLabel = document.getElementById('hdr-mode-label');
    const modeMetrics = document.getElementById('hdr-mode-metrics');
    if (isPublicMode(state)) {
      modeDot.className = state.publicIndepCorp ? 'mode-dot is-indep' : 'mode-dot is-public';
      modeLabel.textContent = state.publicIndepCorp ? '公立・独法化済' : '自治体立・公立';
      const trust = Math.round(state.publicTrust ?? 50);
      const trustCls = trust <= 30 ? 'is-danger' : trust <= 45 ? 'is-warn' : trust >= 75 ? 'is-good' : '';
      const fyReal = proj.projectedFyRealProfit;
      const fyCls = fyReal >= 0 ? 'is-good' : fyReal < -1500 ? 'is-danger' : 'is-warn';
      modeMetrics.innerHTML = `
        <button type="button" class="mode-metric-pill ${trustCls} num" data-term="public_trust">信頼 ${trust}</button>
        <button type="button" class="mode-metric-pill ${fyCls} num" data-term="public_trust">実質 ${formatMan(fyReal, true)}</button>
      `;
    } else {
      modeDot.className = 'mode-dot';
      modeLabel.textContent = '民間法人';
      const gr = proj.bankRating.grade;
      const grCls = gr === 'S' || gr === 'A' ? 'is-good' : gr === 'D' ? 'is-danger' : gr === 'C' ? 'is-warn' : '';
      const taxEst = proj.estimatedNextTax;
      const postTaxCash = (state.month === 9 || state.month === 3) ? proj.projectedEndCash : proj.projectedEndCash - taxEst;
      const taxCls = [8, 9, 2, 3].includes(state.month) && taxEst > 0 && postTaxCash < 500 ? 'is-danger' : [8, 9, 2, 3].includes(state.month) && taxEst > 0 && postTaxCash < 1000 ? 'is-warn' : '';
      modeMetrics.innerHTML = `
        <button type="button" class="mode-metric-pill ${grCls} num" data-term="bank_rating">格付 ${gr}</button>
        <button type="button" class="mode-metric-pill ${taxCls} num" data-term="corporate_tax">${proj.nextTaxMonth}月税見込 ${formatMan(taxEst)}</button>
      `;
    }

    // 疲労度セル
    const fatCell = document.getElementById('kpi-fatigue-cell');
    document.getElementById('hdr-fatigue').textContent = `${state.fatigue}%`;
    const fatBar = document.getElementById('hdr-fatigue-bar');
    fatBar.style.width = `${state.fatigue}%`;

    fatCell.classList.remove('is-warn', 'is-danger');
    if (state.fatigue >= 70) {
      fatCell.classList.add('is-danger');
      fatBar.style.background = '#ef4444';
    } else if (state.fatigue >= 50) {
      fatCell.classList.add('is-warn');
      fatBar.style.background = '#f59e0b';
    } else {
      fatBar.style.background = '#10b981';
    }
  }

  // ==========================================================================
  // 経営参謀（事務長）動的アドバイス生成（6段階優先度 × 3観点 ＋ STEP 2医療圏連動）
  // ==========================================================================
  function getCompetitionLabel(comp) {
    if (comp <= 0.35) return { text: '競合弱（空白）', cls: 'low' };
    if (comp <= 0.60) return { text: '競合中', cls: 'mid' };
    return { text: '激戦区', cls: 'high' };
  }

  function evaluateAdvisorBriefing(s, proj) {
    const nextFatigue = clamp(s.fatigue + proj.fatigueDelta, 0, 100);
    const req7 = requiredNursesForUnits(proj.unitPatients, 7);
    const need7 = Math.max(0, req7 - s.staff.nurse);
    const softMap = s.softInvestments || {};
    const unownedSoft = SOFT_INVESTMENTS.filter((sf) => !softMap[sf.id]);
    const loanAvailable = Math.max(0, getLoanLimit(s) - getLoanBalance(s));

    // 医療圏の「空白領域（競合が弱く未開拓・余力大）」と「需要頭打ちユニット」を自動検出
    const untappedBlank = WARD_UNIT_ORDER
      .filter((id) => id !== 'general')
      .map((id) => proj.domainStats[id])
      .filter((d) => d.competition <= 0.38 && d.units === 0)
      .sort((a, b) => a.competition - b.competition)[0] || null;

    const saturatedUnit = WARD_UNIT_ORDER
      .map((id) => proj.domainStats[id])
      .filter((d) => d.units > 0 && d.demandRate < proj.policy.targetRate - 0.08)
      .sort((a, b) => a.demandRate - b.demandRate)[0] || null;

    // 1. 資金繰り観点（民間：8月・2月事前納税警告＆年2回納付・銀行格付け / 公立：地域信頼度・3月繰入金・実質黒字を連動）
    const pubMode = isPublicMode(s);
    const pubTrust = Math.round(s.publicTrust ?? 50);
    const pendingCount = Array.isArray(s.pendingQueue) ? s.pendingQueue.length : 0;
    const isPreTaxMonth = !pubMode && (s.month === 8 || s.month === 2);
    const isTaxPayMonth = !pubMode && (s.month === 9 || s.month === 3);
    const postTaxCashEst = isTaxPayMonth ? proj.projectedEndCash : proj.projectedEndCash - proj.estimatedNextTax;
    const taxCrunch = !pubMode && (isPreTaxMonth || isTaxPayMonth) && proj.estimatedNextTax > 0 && postTaxCashEst < 500;

    let finance;
    if (proj.projectedEndCash <= 0 || s.cash <= 400) {
      const kurojiText = proj.operatingProfit > 0
        ? `帳簿上の営業利益は ${formatMan(proj.operatingProfit, true)} の黒字ですが、売掛金の入金は2ヶ月後となるため月末現金が ${formatManYen(proj.projectedEndCash)} となる黒字倒産の危機です。`
        : `支出が2ヶ月前分の入金を上回り、月末現金が ${formatManYen(proj.projectedEndCash)} へ落ち込む資金ショートの危機にあります。`;
      finance = {
        level: 'danger',
        badge: '資金危機',
        summary: kurojiText,
        action: loanAvailable >= 1000
          ? `直ちに「投資・融資」タブから${pubMode ? '地方企業債' : '銀行融資'}（審査余力 ${formatMan(loanAvailable)}）を実行し、今月の採用・設備投資はお控えください。`
          : 'これ以上の支出を凍結し、受入方針や人員コストの見直しで現金流出を最小限に抑えてください。'
      };
    } else if (pubMode && pubTrust <= 35) {
      finance = {
        level: 'danger',
        badge: '解任危機',
        summary: `市議会・住民からの地域信頼度が ${pubTrust}pt と危険域です（20pt以下で議会による院長解任）。当年度の繰入金抜き実質収支は ${formatMan(proj.projectedFyRealProfit, true)} です。`,
        action: '医療事故や行政指導を絶対に避けつつ、赤字幅縮小・医療の質向上・議会対応決裁で早急に信頼度45以上へ立て直してください。'
      };
    } else if (!pubMode && proj.bankRating.grade === 'D') {
      finance = {
        level: 'danger',
        badge: '格付D・融資停止',
        summary: '銀行格付けが「D（融資停止）」へ低下しており、新規借入ができない極めて危険な財務状態です。',
        action: '採算の悪い部門や二次救急の返上・人件費適正化で営業黒字を回復させ、自己資本比率と医療の質を立て直してください。'
      };
    } else if (proj.isAdminPenalty) {
      finance = {
        level: 'danger',
        badge: '行政指導中',
        summary: '行政指導（特別入院基本料 1.2万/日・集患-45%・融資停止）が発動しており、収益と資金繰りが危機的な状態です。',
        action: '最優先で看護師数を15対1以上へ回復させ、医療の質を20超へ戻すことで行政指導を解除してください。'
      };
    } else if (taxCrunch) {
      const taxLabel = proj.nextTaxMonth === 9 ? '9月中間法人税（14%）' : '3月確定法人税（28%残額）';
      finance = {
        level: 'danger',
        badge: `${proj.nextTaxMonth}月納税警戒`,
        summary: `${isPreTaxMonth ? '来月' : '今月末'}に予定される${taxLabel}は ${formatManYen(proj.estimatedNextTax)} です。納税後の予測キャッシュが ${formatManYen(postTaxCashEst)}（500万円未満の危険水域）へ低下する恐れがあります。`,
        action: `新規採用や大型支出を控え納税資金を確保するか、銀行融資（格付 ${proj.bankRating.grade}）でのつなぎ調達をご検討ください。設備・増床投資額の35%は特別償却で課税所得から控除されます。`
      };
    } else if (proj.projectedEndCash < 900) {
      finance = {
        level: 'warn',
        badge: '資金注意',
        summary: `月末予測キャッシュは ${formatManYen(proj.projectedEndCash)} と運転資金の余裕が薄くなっています（未回収売掛金 ${formatMan(s.receivables[1] + proj.totalRevenue)}）。`,
        action: pubMode
          ? `3月に自治体繰入金（見込 ${formatMan(proj.estimatedAnnualSubsidy)}）が入りますが、それまでのつなぎには低利の地方企業債をご活用ください。`
          : `突発的な修繕や事故に備え、手元現金1,200万円以上を確保するか、融資枠（銀行格付 ${proj.bankRating.grade}）をご活用ください。`
      };
    } else if (pubMode && !s.publicIndepCorp && pendingCount > 0) {
      finance = {
        level: 'ok',
        badge: `承認待ち ${pendingCount}件`,
        summary: `現在、公募・議会承認待ちの案件が ${pendingCount}件 進行中です（3月繰入金見込 ${formatMan(proj.estimatedAnnualSubsidy)}／年度実質収支 ${formatMan(proj.projectedFyRealProfit, true)}）。`,
        action: s.turn >= 8
          ? '中盤以降の決裁で「地方独立行政法人化（独法化）」を実現すると、承認タイムラグと定期昇給を一挙に解消できます。'
          : '繰入金抜きでの「単年度実質黒字」を達成すると地域信頼度+12に加え、議会承認期間が2ヶ月→1ヶ月へ短縮されます。'
      };
    } else if (proj.projectedEndCash >= 2300 && proj.operatingProfit >= 0) {
      finance = {
        level: 'opportunity',
        badge: '投資好機',
        summary: pubMode
          ? `月末予測キャッシュ ${formatManYen(proj.projectedEndCash)}・年度実質収支 ${formatMan(proj.projectedFyRealProfit, true)}（繰入金抜き）と公立病院として極めて優良な業績です。`
          : `月末予測キャッシュは ${formatManYen(proj.projectedEndCash)}、営業利益 ${formatMan(proj.operatingProfit, true)}、銀行格付 ${proj.bankRating.grade} と手元資金に余裕があります。`,
        action: untappedBlank
          ? `当医療圏では「${WARD_UNITS[untappedBlank.id].shortName}」が競合の弱い空白領域です。「投資・融資」で10床ユニット転換（${formatMan(WARD_UNITS[untappedBlank.id].convertCost)}）をご検討ください。`
          : unownedSoft.length > 0
            ? `まずは「投資・融資」の少額施策（${unownedSoft[0].name}：${formatMan(unownedSoft[0].cost)}）から着手し、収益体質を強化する好機です。`
            : '病床増床と専門ユニット転換、あるいは「7対1」昇格に向けた看護師増員へ資金を投下する好機です。'
      };
    } else {
      finance = {
        level: 'ok',
        badge: pubMode ? `信頼 ${pubTrust}pt` : `格付 ${proj.bankRating.grade}`,
        summary: pubMode
          ? `資金繰りは安定しています（月末残高 ${formatManYen(proj.projectedEndCash)}／年度実質収支 ${formatMan(proj.projectedFyRealProfit, true)}／3月繰入見込 ${formatMan(proj.estimatedAnnualSubsidy)}）。`
          : `資金繰りは安定しています（月末予測残高 ${formatManYen(proj.projectedEndCash)}／当月予測利益 ${formatMan(proj.operatingProfit, true)}／3月税見込 ${formatMan(proj.estimatedMarchTax)}）。`,
        action: pubMode
          ? (s.publicIndepCorp ? '独法化済みの機動力を活かし、繰入金に頼らない単年度実質黒字と規模拡大を目指してください。' : '公立直営では採用1ヶ月・大型投資2ヶ月の遅れがあるため、早めの申請と「実質黒字」による功労ボーナス獲得が鍵です。')
          : '診療報酬の入金は2ヶ月遅れかつ3月決算で利益の28%が法人税となるため、常に納税分と運転資金を残してご判断ください。'
      };
    }

    // 在籍スター医師の条件未達・不満チェック
    const unhappyStar = (s.starDoctors || [])
      .map((entry) => {
        const def = getStarDoctorDef(entry.id);
        if (!def) return null;
        const req = checkStarDoctorRequirement(def, s, proj);
        return (!req.met || entry.dissatisfaction > 0) ? { def, entry, req } : null;
      })
      .filter(Boolean)[0] || null;

    // 2. 人員・負荷観点
    let staff;
    if (proj.isAdminPenalty) {
      staff = {
        level: 'danger',
        badge: '基準未達',
        summary: '15対1未満または医療の質低迷により行政指導（特別入院基本料）を受けています。放置すると信用失墜で破綻します。',
        action: '「人事」タブで看護師を15対1以上へ即座に補充し、受入方針を「ゆとり」にして医療の質と現場負荷を立て直してください。'
      };
    } else if (unhappyStar) {
      staff = {
        level: unhappyStar.entry.dissatisfaction >= 2 ? 'danger' : 'warn',
        badge: '専門医不満',
        summary: `スター医師「${unhappyStar.def.name}」の要求条件が未達（${unhappyStar.req.missingText || '条件要確認'}・不満 ${unhappyStar.entry.dissatisfaction}/3）です。不満3で電撃退局となります。`,
        action: `「人事」タブのスター医師画面で条件（${unhappyStar.def.requirements.label}）を確認し、早急に環境を整えてください。`
      };
    } else if (s.fatigue >= 65 || nextFatigue >= 70) {
      staff = {
        level: 'danger',
        badge: '現場危機',
        summary: `スタッフ疲労度が ${s.fatigue}%（月末予測 ${nextFatigue}%）と危険水準です。稼働85%超ではDX・クラークの軽減効果も半減し過密疲労が蓄積します。`,
        action: !s.welfareUsedThisMonth
          ? '受入方針を「ゆとり（70%）」へ下げつつ、「投資・融資」タブの福利厚生（疲労-18pt）または地域包括ケアへの転換をご検討ください。'
          : '今月の福利厚生は実施済みです。受入方針を「ゆとり（70%）」へ下げて現場の回復を最優先にしてください。'
      };
    } else if (proj.tier.id === '13' || proj.tier.id === '15' || proj.nurseMargin <= 1) {
      staff = {
        level: 'warn',
        badge: '基準警戒',
        summary: proj.tier.id === '13' || proj.tier.id === '15'
          ? `看護配置基準が「${proj.tier.label}」へ低下しており、入院1日あたりの診療単価が大きく目減りしています。`
          : `看護基準「${proj.tier.label}」の余裕が +${proj.nurseMargin}名 とギリギリです。離職や稼働増で基準を割ると即月から単価が急落します。`,
        action: '看護師を1〜2名増員するか、10床を「地域包括ケア（13対1固定）」へ転換すると必要看護師数を大きく抑えられます。'
      };
    } else if (proj.pendingUpgradeTier) {
      staff = {
        level: 'opportunity',
        badge: '昇格申請中',
        summary: `「${proj.pendingUpgradeTier.label}」の条件を満たし届出申請中です。今月の基準維持を完了すれば、翌月から新単価（${proj.pendingUpgradeTier.baseUnit.toFixed(2)}万/日）が適用されます。`,
        action: '月末の突発離職で人員割れしないよう、疲労度を50%未満に保ったまま今月を乗り切ってください。'
      };
    } else if (proj.adminShortage > 0) {
      staff = {
        level: 'warn',
        badge: '事務不足',
        summary: `事務スタッフが適正数より ${proj.adminShortage}名 不足しており、レセプト請求漏れで売上が月約 ${formatMan(proj.billingLoss)} 失われています。`,
        action: '「人事」タブで事務スタッフを増員するか、「電子カルテ・業務DX」の導入で必要人員を緩和してください。'
      };
    } else if (proj.tier.id !== '7') {
      staff = {
        level: 'ok',
        badge: '人員安定',
        summary: `現場負荷は安定しています（疲労度 ${s.fatigue}%・看護基準 ${proj.tier.label} 余裕+${proj.nurseMargin}名）。`,
        action: need7 > 0
          ? `最上位「7対1」には看護師があと ${need7}名 必要です（10床を地域包括ケアへ転換すると必要人数を減らせます）。昇格は届出の翌月適用です。`
          : '看護師数は「7対1」基準を満たしています。平均在院日数を16.0日以下に短縮すれば翌月から昇格できます。'
      };
    } else {
      staff = {
        level: 'ok',
        badge: '7対1維持',
        summary: `最上位の「7対1」体制（余裕+${proj.nurseMargin}名）と良好な現場コンディション（疲労度 ${s.fatigue}%）を維持しています。`,
        action: '増床や脳卒中（SCU）転換時は必要看護師数が増えるため、先に「人事」タブのシミュレーターで必要人数をご確認ください。'
      };
    }

    // 3. 収益・効率観点（医療圏の空白領域・ユニット転換・診療報酬改定予告を連動）
    const upcomingRevDef = s.upcomingRevision ? getFeeRevisionDef(s.upcomingRevision.id) : null;
    let efficiency;
    if (upcomingRevDef) {
      efficiency = {
        level: 'warn',
        badge: '改定3ヶ月前',
        summary: `3ヶ月後（4月）の診療報酬改定は「${upcomingRevDef.name}」の骨子案が出ています。${upcomingRevDef.summary}`,
        action: upcomingRevDef.advice
      };
    } else if (proj.orgFriction >= 45) {
      efficiency = {
        level: 'warn',
        badge: '組織摩擦注意',
        summary: `100床超の規模拡大により組織摩擦度が ${proj.orgFriction}% へ悪化しています（在院日数 +${proj.govAlosPenalty}日・質 -${proj.govQualityPenalty}/月）。`,
        action: '「投資・融資」タブの組織マネジメント施策（副院長登用・多職種カンファレンス等）または部門間調整会議（300万）で縦割りを解消してください。'
      };
    } else if (proj.operatingProfit < 0 || proj.laborRatio >= 58) {
      efficiency = {
        level: 'warn',
        badge: '採算注意',
        summary: proj.operatingProfit < 0
          ? `当月の予測営業利益が ${formatManYen(proj.operatingProfit, true)} の赤字見込みです（人件費率 ${proj.laborRatio}%）。収益構造のテコ入れが必要です。`
          : `売上に占める人件費率が ${proj.laborRatio}% と高水準になっており、利益が出にくい状態です。`,
        action: !softMap.receipt_ai
          ? '少額施策「レセプト点検AI（300万・収益+3%）」の導入、または競合の弱い高単価ユニットへの転換をご検討ください。'
          : 'コメディカル増員や病棟ユニットの専門特化で1床あたりの単価を引き上げる施策が有効です。'
      };
    } else if (saturatedUnit) {
      const uName = WARD_UNITS[saturatedUnit.id].shortName;
      const altName = untappedBlank ? WARD_UNITS[untappedBlank.id].shortName : '地域包括ケアや整形外科';
      efficiency = {
        level: 'warn',
        badge: '競合頭打ち',
        summary: `「${uName}」は地域の競合・需要上限により稼働予測が ${Math.round(saturatedUnit.demandRate * 100)}% に留まり、空きベッドが発生しています。`,
        action: `同じ病床を増やさず、「投資・融資」タブから10床を「${altName}」へ転換して需要を分散させるのが効果的です。`
      };
    } else if (untappedBlank && proj.projectedEndCash >= 1100) {
      const bDef = WARD_UNITS[untappedBlank.id];
      const extraHint = untappedBlank.id === 'stroke' && !s.facilities.ctmri
        ? '（CT/MRIとセット導入すると最高単価を発揮します）'
        : untappedBlank.id === 'ortho'
          ? '（PT/OT/STのリハ収益と相性抜群です）'
          : '（看護師負担を下げつつ他病棟の在院日数も短縮できます）';
      efficiency = {
        level: 'opportunity',
        badge: '空白領域あり',
        summary: `${proj.region.name}では「${bDef.shortName}」の競合が極めて弱く（潜在需要 ${untappedBlank.potentialPatients}床相当）、差別化の絶好機です。`,
        action: `「投資・融資」タブで10床を「${bDef.shortName}（転換費 ${formatMan(bDef.convertCost)}）」へ転換をご検討ください${extraHint}。`
      };
    } else if (proj.alos > 16.0) {
      efficiency = {
        level: proj.projectedEndCash >= 2300 ? 'opportunity' : 'ok',
        badge: proj.projectedEndCash >= 2300 ? '投資好機' : '効率改善',
        summary: `平均在院日数は ${proj.alos.toFixed(1)}日（単価係数 ${proj.alosUnitMod.toFixed(2)}x）です。16.0日以下に短縮すると単価上昇に加え「7対1」要件も満たせます。`,
        action: !softMap.clinical_path
          ? '「クリニカルパス標準化（250万・-0.8日）」や、10床を「地域包括ケア（400万・他病棟-0.6日）」へ転換するのが有効です。'
          : 'コメディカル（PT/OT/ST）の増員や「地域包括ケアユニット」の併設でさらなる在院短縮が見込めます。'
      };
    } else if (proj.projectedEndCash >= 2300) {
      efficiency = {
        level: 'opportunity',
        badge: '拡大好機',
        summary: `営業利益 ${formatMan(proj.operatingProfit, true)}・地域支持率 ${proj.regionalSupport}% と良好な成長軌道に乗っています。`,
        action: s.beds < 100
          ? '医療圏の「競合マップ」で空き需要のある領域を確認しつつ、増床（+10床）とユニット転換で100床体制を目指しましょう。'
          : '100床規模のケアミックス体制が機能しています。医療の質80以上と36ヶ月安定経営の完全達成へ邁進してください。'
      };
    } else {
      efficiency = {
        level: 'ok',
        badge: '効率良好',
        summary: `平均在院日数 ${proj.alos.toFixed(1)}日、地域支持率 ${proj.regionalSupport}% と安定した運営です。`,
        action: unownedSoft.length > 0
          ? `資金が貯まり次第、「${unownedSoft[0].name}（${formatMan(unownedSoft[0].cost)}）」など少額施策を積み上げるとさらに盤石になります。`
          : '競合マップを随時確認し、地域需要に合った病棟ポートフォリオを維持してください。'
      };
    }

    // 6段階の優先度順に「自動表示すべき最重要観点」を決定
    let autoView = 'finance';
    if (proj.projectedEndCash <= 0 || s.cash <= 400 || (pubMode && pubTrust <= 35) || (!pubMode && proj.bankRating.grade === 'D') || taxCrunch) {
      autoView = 'finance'; // ① 資金ショート・議会解任危機・格付D・3月納税警戒
    } else if (proj.isAdminPenalty || unhappyStar || s.fatigue >= 65 || nextFatigue >= 70) {
      autoView = 'staff'; // ② 行政指導・スター医師不満・疲労度危険水準
    } else if (proj.tier.id === '13' || proj.tier.id === '15' || proj.nurseMargin <= 1) {
      autoView = 'staff'; // ③ 看護基準割れギリギリ
    } else if (proj.operatingProfit < 0 || proj.laborRatio >= 58 || saturatedUnit || upcomingRevDef || proj.orgFriction >= 45) {
      autoView = 'efficiency'; // ④ 人件費過多・赤字・競合頭打ち・改定予告・組織摩擦
    } else if (proj.projectedEndCash >= 2300 && proj.operatingProfit >= 0) {
      autoView = 'efficiency'; // ⑤ 資金余裕あり・投資/空白領域チャンス
    } else {
      autoView = 'finance'; // ⑥ 順調な安定経営
    }

    return {
      autoView,
      views: { finance, staff, efficiency }
    };
  }

  function renderAdvisorCard(proj) {
    const briefing = evaluateAdvisorBriefing(state, proj);
    const activeView = advisorViewMode === 'auto' ? briefing.autoView : advisorViewMode;
    const item = briefing.views[activeView] || briefing.views.finance;

    const card = document.getElementById('advisor-card');
    card.className = `advisor-card level-${item.level}`;

    const chip = document.getElementById('advisor-priority-chip');
    chip.textContent = item.badge;
    chip.className = `advisor-badge level-${item.level}`;

    document.querySelectorAll('#advisor-view-tabs .advisor-tab').forEach((tab) => {
      tab.classList.toggle('active', tab.dataset.view === activeView);
    });

    document.getElementById('advisor-summary').textContent = item.summary;
    document.getElementById('advisor-action').textContent = item.action;
  }

  function cycleAdvisorView() {
    const proj = calculateMonthProjection(state);
    const briefing = evaluateAdvisorBriefing(state, proj);
    const current = advisorViewMode === 'auto' ? briefing.autoView : advisorViewMode;
    const order = ['finance', 'staff', 'efficiency'];
    const nextIdx = (order.indexOf(current) + 1) % order.length;
    advisorViewMode = order[nextIdx];
    renderAdvisorCard(proj);
  }

  function openTermSheet(termKey) {
    const entry = TERM_GLOSSARY[termKey];
    if (!entry) return;
    document.getElementById('term-sheet-title').textContent = entry.title;
    document.getElementById('term-sheet-body').innerHTML = `
      <div>
        <div class="term-block-label">用語の意味</div>
        <p class="term-meaning">${entry.meaning}</p>
      </div>
      <div class="term-tip-box">
        <div class="term-block-label">経営での活かし方</div>
        <p>${entry.tip}</p>
      </div>
    `;
    document.getElementById('term-sheet-backdrop').classList.remove('hidden');
  }

  function closeTermSheet() {
    document.getElementById('term-sheet-backdrop').classList.add('hidden');
  }

  function getExecutiveQuote(execId, ex, proj) {
    const def = EXECUTIVES_DEF[execId];
    if (!def) return '';
    if (ex.status === 'rampage') return def.quotes.rampage;
    if (ex.status === 'warning') return def.quotes.warning;
    if (execId === 'admin') {
      if (proj && proj.operatingProfit < 0) return '営業赤字が出ています。経費と収支を確認してください。';
      if (ex.loyalty >= 80) return def.quotes.normalHigh;
      return def.quotes.normal;
    }
    if (proj && proj.execOccCap < 1) return '安全確保のため病床稼働を72%上限で制限中です。';
    if (proj && proj.nurseMargin <= 1) return '看護配置の余裕が薄くなっています。補充をご検討ください。';
    if (ex.loyalty >= 80) return def.quotes.normalHigh;
    return def.quotes.normal;
  }

  function renderExecutivesStrip(proj) {
    const strip = document.getElementById('exec-strip');
    if (!strip) return;
    const execs = ensureExecutivesState(state);
    const statusLabels = { normal: '通常', warning: '予兆', rampage: '暴走' };

    strip.innerHTML = ['admin', 'nursing']
      .map((key) => {
        const def = EXECUTIVES_DEF[key];
        const ex = execs[key];
        const st = ex.status;
        const quote = getExecutiveQuote(key, ex, proj);
        const roleCls = key === 'nursing' ? 'is-nursing' : '';
        return `
          <button type="button" class="exec-card ${roleCls} status-${st}" data-exec-id="${key}" aria-label="${def.role} 忠誠度 ${ex.loyalty}">
            <div class="exec-card-head">
              <span class="exec-id">
                <span class="exec-icon-box"><svg class="ic ic-xs"><use href="#${def.icon}"></use></svg></span>
                <span class="exec-role">${def.role}</span>
              </span>
              <span class="exec-state-pill status-${st}">${statusLabels[st] || '通常'}</span>
            </div>
            <div class="exec-gauge-row">
              <div class="exec-bar-track">
                <div class="exec-bar-fill status-${st}" style="width: ${ex.loyalty}%;"></div>
              </div>
              <span class="exec-loyalty-num num">${ex.loyalty}</span>
            </div>
            <p class="exec-quote">${quote}</p>
          </button>
        `;
      })
      .join('');
  }

  function openExecutiveSheet(execId) {
    const def = EXECUTIVES_DEF[execId];
    const execs = ensureExecutivesState(state);
    const ex = execs[execId];
    if (!def || !ex) return;

    const statusLabels = { normal: '通常（協調）', warning: '予兆（不満蓄積）', rampage: '暴走警戒（限界）' };
    const buffText =
      ex.status === 'normal'
        ? def.normalBuffText
        : ex.status === 'warning'
          ? def.warningBuffText
          : def.rampageBuffText;

    document.getElementById('term-sheet-title').textContent = `${def.role}（${def.focus}）`;
    document.getElementById('term-sheet-body').innerHTML = `
      <div>
        <div class="term-block-label">現在の状態・忠誠度</div>
        <p class="term-meaning num"><strong>${statusLabels[ex.status]}</strong> ／ 忠誠度 <strong>${ex.loyalty} / 100</strong>（直近要因：${ex.lastReason}）</p>
      </div>
      <div>
        <div class="term-block-label">現在の常時効果</div>
        <p class="term-meaning">${buffText}</p>
      </div>
      <div class="term-tip-box">
        <div class="term-block-label">忠誠度の増減条件と暴走ライン</div>
        <p><strong>低下要因：</strong>${def.downTriggers}<br><strong>回復要因：</strong>${def.upTriggers}<br><strong>警戒ライン：</strong>30以下で予兆警告、10以下で独断の暴走イベントが発動します。</p>
      </div>
    `;
    document.getElementById('term-sheet-backdrop').classList.remove('hidden');
  }

  function renderHomeTab(proj) {
    // 経営企画室 参謀所見カード ＋ 院内役員ストリップ（事務長・看護部長）
    renderAdvisorCard(proj);
    renderExecutivesStrip(proj);

    // アラートバナー
    const alertStack = document.getElementById('alert-stack');
    const alerts = [];

    if (proj.isAdminPenalty) {
      alerts.push({
        level: 'danger',
        title: '行政指導ペナルティ発動中（特別入院基本料 1.2万/日）',
        body: '看護師15対1未満または医療の質15以下が2ヶ月連続したため、入院単価大幅減額・集患-45%・新規融資停止となっています。早急に人員と質を回復してください。'
      });
    }

    if (isPublicMode(state) && (state.publicTrust || 60) <= 35) {
      alerts.push({
        level: 'danger',
        title: `地域信頼度が危機水準（${Math.round(state.publicTrust || 0)}pt / 20pt以下で解任）`,
        body: '議会・住民からの信任が低下しています。赤字圧縮・医療安全維持・議会対応決裁で信頼度を早急に回復させてください。'
      });
    }
    if (!isPublicMode(state) && proj.bankRating.grade === 'D') {
      alerts.push({
        level: 'danger',
        title: '銀行格付け「D」転落（新規融資停止）',
        body: '財務悪化または行政指導により金融機関の新規融資が停止されています。収支改善と自己資本回復を最優先にしてください。'
      });
    }
    if (!isPublicMode(state) && (state.month === 8 || state.month === 2) && proj.estimatedNextTax > 0 && proj.projectedEndCash - proj.estimatedNextTax < 500) {
      const taxTitle = proj.nextTaxMonth === 9 ? '来月（9月）中間法人税の納税キャッシュ危険' : '来月（3月）確定法人税の納税キャッシュ危険';
      alerts.push({
        level: 'danger',
        title: `${taxTitle}（予定税額 ${formatManYen(proj.estimatedNextTax)}）`,
        body: `月末予測現金 ${formatManYen(proj.projectedEndCash)} から来月の予定納税額を差し引くと ${formatManYen(proj.projectedEndCash - proj.estimatedNextTax)}（500万円未満）となります。支出抑制または融資枠確保を推奨します。`
      });
    } else if (!isPublicMode(state) && (state.month === 9 || state.month === 3) && proj.estimatedNextTax > 0) {
      alerts.push({
        level: proj.projectedEndCash < 500 ? 'danger' : 'warn',
        title: `今月末 ${state.month === 9 ? '中間法人税（14%）' : '確定法人税（28%残額）'} 納付予定（${formatManYen(proj.estimatedNextTax)}）`,
        body: `今月末の決算時に現金から自動引き落としされます（当年度 特別償却等控除済 ${formatMan(state.taxDeductionBonus || 0)}）。`
      });
    }

    // スター医師の条件未達・電撃退局危機アラート
    for (const entry of state.starDoctors || []) {
      const def = getStarDoctorDef(entry.id);
      if (!def) continue;
      const req = checkStarDoctorRequirement(def, state, proj);
      if (!req.met || entry.dissatisfaction >= 2) {
        alerts.push({
          level: entry.dissatisfaction >= 2 ? 'danger' : 'warn',
          title: `スター医師「${def.name}」不満蓄積（${entry.dissatisfaction}/3）`,
          body: !req.met
            ? `要求条件未達（${req.missingText}）。不満3に達すると月末に電撃退局します。`
            : '前回の不満が残っています。要求条件の維持を継続してください。'
        });
      }
    }

    if (state.upcomingRevision) {
      const upDef = getFeeRevisionDef(state.upcomingRevision.id);
      if (upDef) {
        alerts.push({
          level: 'warn',
          title: `【3ヶ月前予告】次期診療報酬改定 骨子案「${upDef.name}」`,
          body: `${upDef.summary} ${upDef.advice}`
        });
      }
    }

    if (proj.orgFriction >= 50) {
      alerts.push({
        level: proj.orgFriction >= 70 ? 'danger' : 'warn',
        title: `大病院の縦割り組織摩擦が上昇中（${proj.orgFriction}%）`,
        body: `平均在院日数 +${proj.govAlosPenalty}日・医療の質 -${proj.govQualityPenalty}/月のペナルティが発生しています。「投資・融資」タブの組織マネジメント施策で対策してください。`
      });
    }

    if (proj.pendingUpgradeTier) {
      alerts.push({
        level: 'info',
        title: `看護基準「${proj.pendingUpgradeTier.label}」届出申請中（翌月適用）`,
        body: `条件を満たしています。今月末まで基準を維持すれば、翌月から新単価（${proj.pendingUpgradeTier.baseUnit.toFixed(2)}万円/日）が適用されます。`
      });
    }

    if (proj.projectedEndCash <= 0) {
      const kurojiHint = proj.operatingProfit > 0 ? '営業損益は黒字見込みですが、' : '';
      alerts.push({
        level: 'danger',
        title: proj.operatingProfit > 0 ? '黒字倒産の危険（月末キャッシュ不足）' : '資金ショートの危険',
        body: `${kurojiHint}2ヶ月遅れ入金により月末現金が ${formatManYen(proj.projectedEndCash)} となる見込みです。「投資・融資」タブから銀行融資を検討してください。`
      });
    } else if (proj.projectedEndCash < 800) {
      alerts.push({
        level: 'warn',
        title: '手元資金の余裕が低下しています',
        body: `月末予測キャッシュは ${formatManYen(proj.projectedEndCash)} です。突発的な修繕や事故に備え、運転資金の確保を推奨します。`
      });
    }

    if (state.fatigue >= 70) {
      alerts.push({
        level: 'danger',
        title: `スタッフ疲労度が危険水準（${state.fatigue}%）`,
        body: '月末に突発離職や医療事故が高確率で発生します。受入方針の緩和または福利厚生を実施してください。'
      });
    }

    if (proj.nurseMargin <= 1 && proj.tier.id !== '15') {
      alerts.push({
        level: 'warn',
        title: `看護配置基準「${proj.tier.label}」がギリギリ（余裕 +${proj.nurseMargin}名）`,
        body: '看護師の離職や稼働率上昇で基準を割り込むと、入院単価が大幅に下落します。'
      });
    }

    if (proj.adminShortage > 0) {
      alerts.push({
        level: 'warn',
        title: `事務スタッフ不足（不足 ${proj.adminShortage}名）`,
        body: `レセプト査定・請求漏れにより医業収益が -${Math.round(proj.billingLossRate * 100)}%（月約 ${formatMan(proj.billingLoss)}）目減りしています。`
      });
    }

    alertStack.innerHTML = alerts
      .map(
        (a) => `
        <div class="alert-banner ${a.level}">
          <svg class="ic ic-sm"><use href="#ic-alert"></use></svg>
          <div>
            <strong>${a.title}</strong>
            <span>${a.body}</span>
          </div>
        </div>`
      )
      .join('');

    // キャッシュフロー予報カード（3月の特別キャッシュフローも反映）
    document.getElementById('cf-inflow').textContent = formatMan(proj.inflow + proj.marchSubsidyCashIn, true);
    document.getElementById('cf-outflow').textContent = formatMan(-(proj.regularOutflow + proj.marchTaxCashOut));
    const elProjCash = document.getElementById('cf-projected-cash');
    elProjCash.textContent = formatManYen(proj.projectedEndCash);
    elProjCash.className = `cf-val num strong ${proj.projectedEndCash <= 0 ? 'negative' : proj.projectedEndCash < 800 ? 'warning-text' : ''}`;

    // 公立モード：公募・議会承認待ち案件カード
    const pqCard = document.getElementById('pending-queue-card');
    const pqList = Array.isArray(state.pendingQueue) ? state.pendingQueue : [];
    if (pqCard) {
      if (pqList.length > 0) {
        pqCard.classList.remove('hidden');
        document.getElementById('pending-queue-count').textContent = `${pqList.length}件 審査中`;
        document.getElementById('pending-queue-list').innerHTML = pqList
          .map(
            (item) => `
            <div class="pending-item">
              <span class="pending-item-title">${item.label}</span>
              <span class="pending-item-eta num">残 ${item.monthsLeft}ヶ月</span>
            </div>`
          )
          .join('');
      } else {
        pqCard.classList.add('hidden');
      }
    }

    const riskChip = document.getElementById('cf-risk-chip');
    if (proj.projectedEndCash <= 0) {
      riskChip.textContent = '資金ショート危険';
      riskChip.className = 'status-chip danger';
    } else if (proj.projectedEndCash < 800) {
      riskChip.textContent = '資金注意';
      riskChip.className = 'status-chip warn';
    } else {
      riskChip.textContent = '安全圏';
      riskChip.className = 'status-chip';
    }

    const elEstProfit = document.getElementById('cf-est-profit');
    elEstProfit.textContent = formatMan(proj.operatingProfit, true);
    elEstProfit.className = `num ${proj.operatingProfit >= 0 ? 'positive' : 'negative'}`;

    document.getElementById('cf-next-inflow').textContent = formatMan(state.receivables[1], true);
    document.getElementById('cf-two-month-inflow').textContent = formatMan(proj.totalRevenue, true);

    // 病棟稼働＆受入方針カード
    document.getElementById('home-bed-cap').textContent = `${proj.stageInfo.label} / ${state.beds}床`;
    document.getElementById('home-region-name').textContent = proj.region.name;
    document.getElementById('home-regional-support').textContent = `${proj.regionalSupport}%`;

    document.querySelectorAll('#policy-selector .policy-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.policy === state.policy);
    });

    const occPct = round1(proj.actualRate * 100);
    document.getElementById('home-occ-detail').textContent = `${occPct.toFixed(1)}% / 平均${proj.avgPatients.toFixed(1)}人`;
    const occBar = document.getElementById('home-occ-bar');
    occBar.style.width = `${occPct}%`;
    occBar.style.background = proj.actualRate > 0.9 ? '#dc2626' : proj.actualRate > 0.82 ? '#d97706' : '#0284c7';

    const occCapNote = proj.execOccCap < 1 ? ` / 看護部長制限 ${Math.round(proj.execOccCap * 100)}%` : '';
    document.getElementById('home-occ-limits').textContent =
      `需要上限 ${Math.round(proj.demandLimit * 100)}% / 医師受入上限 ${Math.round(proj.doctorLimit * 100)}% / 地域シェア ${proj.regionSharePct}%${occCapNote}`;

    // 保有ユニット別 稼働ミニサマリー
    const unitStrip = document.getElementById('home-unit-strip');
    unitStrip.innerHTML = WARD_UNIT_ORDER
      .filter((id) => proj.units[id] > 0)
      .map((id) => {
        const ds = proj.domainStats[id];
        const isShort = ds.demandRate < proj.policy.targetRate - 0.08;
        return `
          <span class="home-unit-pill ${isShort ? 'is-short' : ''} num">
            <strong>${WARD_UNITS[id].shortName}</strong>
            <span>${ds.beds}床</span>
            <small>稼働${Math.round(ds.actualRate * 100)}%</small>
          </span>
        `;
      })
      .join('');

    document.getElementById('home-nurse-tier').textContent = proj.tier.label;
    const marginEl = document.getElementById('home-nurse-margin');
    if (proj.pendingUpgradeTier) {
      marginEl.textContent = `翌月${proj.pendingUpgradeTier.label}申請中`;
      marginEl.className = 'mini-kpi-note positive num';
    } else if (proj.tier.id === 'special') {
      marginEl.textContent = `15対1まで不足${Math.abs(proj.nurseMargin)}名`;
      marginEl.className = 'mini-kpi-note negative num';
    } else {
      marginEl.textContent = `余裕 ${proj.nurseMargin >= 0 ? '+' : ''}${proj.nurseMargin}名`;
      marginEl.className = `mini-kpi-note num ${proj.nurseMargin <= 1 ? 'negative' : ''}`;
    }

    document.getElementById('home-alos').textContent = `${proj.alos.toFixed(1)}日`;
    document.getElementById('home-unit-mod').textContent = `単価係数 ${proj.alosUnitMod.toFixed(2)}x`;

    const fatDeltaEl = document.getElementById('home-fatigue-delta');
    fatDeltaEl.textContent = `${proj.fatigueDelta > 0 ? '+' : ''}${proj.fatigueDelta}pt`;
    fatDeltaEl.className = `num ${proj.fatigueDelta > 4 ? 'negative' : proj.fatigueDelta < 0 ? 'positive' : ''}`;

    const fatState =
      state.fatigue >= 85 ? '限界（崩壊寸前）' :
      state.fatigue >= 70 ? '危険水準' :
      state.fatigue >= 50 ? '疲労蓄積' : '良好';
    document.getElementById('home-fatigue-state').textContent = fatState;

    // ステージ固有：組織ガバナンス＆適用中/予告中の診療報酬改定ステータス
    const stageStrip = document.getElementById('home-stage-strip');
    const stageRows = [];
    if (state.beds >= 100) {
      const govCls = proj.orgFriction >= 65 ? 'is-danger' : proj.orgFriction >= 35 ? 'is-warn' : '';
      const deltaStr = proj.orgFrictionDelta >= 0 ? `+${proj.orgFrictionDelta}` : `${proj.orgFrictionDelta}`;
      stageRows.push(`
        <div class="stage-status-bar ${govCls}">
          <span class="label-with-info">
            <span>組織摩擦（縦割り）</span>
            <button type="button" class="term-info-btn" data-term="org_governance" aria-label="組織ガバナンスの解説"><svg class="ic ic-xxs"><use href="#ic-info"></use></svg></button>
          </span>
          <strong class="num">${proj.orgFriction}%（月${deltaStr}pt）</strong>
        </div>
      `);
    }
    if (proj.activeRevDef) {
      stageRows.push(`
        <div class="stage-status-bar is-info">
          <span class="label-with-info">
            <span>適用中の診療報酬改定</span>
            <button type="button" class="term-info-btn" data-term="fee_revision" aria-label="診療報酬改定の解説"><svg class="ic ic-xxs"><use href="#ic-info"></use></svg></button>
          </span>
          <strong>${proj.activeRevDef.shortName}</strong>
        </div>
      `);
    }
    stageStrip.innerHTML = stageRows.join('');

    // 適用中の決裁・時限効果・在籍スター医師チップ
    const activeBar = document.getElementById('active-effects-bar');
    const chips = [];
    for (const entry of state.starDoctors || []) {
      const def = getStarDoctorDef(entry.id);
      if (!def) continue;
      const req = checkStarDoctorRequirement(def, state, proj);
      const warnCls = !req.met || entry.dissatisfaction > 0 ? ' is-warn' : '';
      const subText = !req.met ? '条件未達' : entry.monthsRemaining ? `残${entry.monthsRemaining}M` : def.domainTag;
      chips.push(`<span class="effect-chip is-star${warnCls} num">${def.name} <small>${subText}</small></span>`);
    }
    for (const buff of state.tempBuffs || []) {
      chips.push(`<span class="effect-chip is-temp num">${buff.name} <small>残${buff.monthsLeft}ヶ月</small></span>`);
    }
    const mods = state.decisionMods || createDefaultDecisionMods();
    if (mods.materialRateDelta < 0) {
      chips.push(`<span class="effect-chip num">材料費率 ${Math.round(proj.materialRate * 100)}%</span>`);
    }
    if (mods.extraMonthlyRevenue > 0) {
      chips.push(`<span class="effect-chip num">健診・ドック +${formatMan(mods.extraMonthlyRevenue)}/月</span>`);
    }
    if (mods.turnoverRiskMult < 1.0) {
      chips.push(`<span class="effect-chip num">離職リスク -${Math.round((1 - mods.turnoverRiskMult) * 100)}%</span>`);
    }
    if (mods.accidentRiskMult < 1.0) {
      chips.push(`<span class="effect-chip num">事故リスク -${Math.round((1 - mods.accidentRiskMult) * 100)}%</span>`);
    }
    if (mods.hireCostMult < 1.0) {
      chips.push(`<span class="effect-chip num">採用費 -${Math.round((1 - mods.hireCostMult) * 100)}%</span>`);
    }
    activeBar.innerHTML = chips.join('');

    // マイルストーン
    document.getElementById('goal-turn-label').textContent = `${Math.min(state.turn, 36)} / 36ヶ月`;
    const mList = document.getElementById('milestone-list');
    const survivalPct = Math.min(100, Math.round(((state.turn - 1) / 36) * 100));
    const prestigeScore =
      (Math.min(1, state.beds / 100) * 34) +
      (proj.tier.id === '7' ? 33 : proj.tier.id === '10' ? 18 : 5) +
      (Math.min(1, proj.effectiveQuality / 80) * 33);
    const prestigePct = state.milestones.prestige100 ? 100 : Math.min(99, Math.round(prestigeScore));

    mList.innerHTML = `
      <div class="milestone-item">
        <div class="milestone-head">
          <span>目標A：36ヶ月間の安定経営</span>
          ${state.milestones.survival36 ? '<span class="badge-done">達成</span>' : `<span class="num">${survivalPct}%</span>`}
        </div>
        <div class="milestone-bar ${state.milestones.survival36 ? 'done' : ''}">
          <div style="width: ${state.milestones.survival36 ? 100 : survivalPct}%;"></div>
        </div>
      </div>
      <div class="milestone-item">
        <div class="milestone-head">
          <span>目標B：100床 / 7対1 / 医療の質80</span>
          ${state.milestones.prestige100 ? '<span class="badge-done">達成</span>' : `<span class="num">${state.beds}床・${proj.tier.label}・質${proj.effectiveQuality}</span>`}
        </div>
        <div class="milestone-bar ${state.milestones.prestige100 ? 'done' : ''}">
          <div style="width: ${prestigePct}%;"></div>
        </div>
      </div>
      <div class="milestone-item">
        <div class="milestone-head">
          <span>完全制覇：500床 高度急性期 基幹病院</span>
          ${state.milestones.conquest500 ? '<span class="badge-done">達成</span>' : `<span class="num">${state.beds} / ${MAX_BEDS}床（${proj.stageInfo.label}）</span>`}
        </div>
        <div class="milestone-bar ${state.milestones.conquest500 ? 'done' : ''}">
          <div style="width: ${Math.min(100, Math.round((state.beds / MAX_BEDS) * 100))}%;"></div>
        </div>
      </div>
    `;

    // ログリスト（最新6件）
    const logList = document.getElementById('home-log-list');
    const tagMap = { good: '良好', warn: '注意', danger: '警告', info: '記録' };
    logList.innerHTML = state.logs
      .slice(0, 6)
      .map(
        (log) => `
        <li class="log-item">
          <span class="log-tag ${log.type}">${tagMap[log.type] || '記録'}</span>
          <div class="log-text">
            <span class="log-month num">[${log.monthLabel}]</span>${log.text}
          </div>
        </li>`
      )
      .join('');
  }

  // ==========================================================================
  // 実践的・看護配置＆増床シミュレーター（What-If 試算エンジン＆UI描画）
  // ==========================================================================
  function pickNearestOccPreset(rate) {
    const presets = [0.70, 0.80, 0.90, 0.95];
    let best = 0.80;
    let minDiff = Infinity;
    for (const p of presets) {
      const d = Math.abs(rate - p);
      if (d < minDiff) {
        minDiff = d;
        best = p;
      }
    }
    return best;
  }

  function syncSimParamsWithState(proj, resetToCurrent = false) {
    if (resetToCurrent || !simParams.initialized) {
      simParams.targetBeds = clamp(state.beds, 50, MAX_BEDS);
      simParams.targetOccRate = pickNearestOccPreset(proj ? proj.actualRate : 0.80);
      const curTierId = proj && proj.tier ? proj.tier.id : '10';
      if (resetToCurrent) {
        simParams.targetTierId = ['7', '10', '13'].includes(curTierId) ? curTierId : '10';
      } else {
        // 初回は上位目標が見やすいよう現在7対1なら7、それ以外は7対1をデフォルト提案
        simParams.targetTierId = '7';
      }
      simParams.initialized = true;
    } else {
      simParams.targetBeds = clamp(Math.round(simParams.targetBeds / 10) * 10, state.beds, MAX_BEDS);
      if (![0.70, 0.80, 0.90, 0.95].includes(simParams.targetOccRate)) simParams.targetOccRate = 0.80;
      if (!['7', '10', '13'].includes(simParams.targetTierId)) simParams.targetTierId = '7';
    }
  }

  function calculateWhatIfSimulation(s, proj, params) {
    const targetBeds = clamp(Math.round(params.targetBeds / 10) * 10, s.beds, MAX_BEDS);
    const targetOccRate = clamp(Number(params.targetOccRate) || 0.80, 0.50, 0.98);
    const targetTier = getTierById(params.targetTierId || '7');
    const addBeds = Math.max(0, targetBeds - s.beds);
    const addUnits = Math.round(addBeds / 10);

    // 現在の病棟ユニット構成（地域包括ケア13対1固定・SCU負荷1.15倍）を引き継ぎ、増床分は一般急性期へ計上
    const curUnits = getWardUnits(s);
    const simUnits = {
      general: curUnits.general + addUnits,
      ortho: curUnits.ortho,
      stroke: curUnits.stroke,
      community: curUnits.community
    };
    const simUnitPatients = {
      general: simUnits.general * 10 * targetOccRate,
      ortho: simUnits.ortho * 10 * targetOccRate,
      stroke: simUnits.stroke * 10 * targetOccRate,
      community: simUnits.community * 10 * targetOccRate
    };
    const simAvgPatients = targetBeds * targetOccRate;
    const simPatientDays = simAvgPatients * 30;
    const acuteUnitsCount = simUnits.general + simUnits.ortho + simUnits.stroke;

    // ① 必要看護師数と不足分（地域包括ケア13対1固定・救命センター専任+15名を正確に反映）
    const minRequired = requiredNursesForUnits(simUnitPatients, targetTier.ratio, Boolean(s.tertiaryErActive));
    const safeRequired = minRequired + 2; // 突発離職耐性（+2名安全推奨）
    const currentNurses = s.staff.nurse;
    const queuedNurses = (s.pendingQueue || [])
      .filter((x) => x.kind === 'hire' && x.roleKey === 'nurse')
      .reduce((acc, x) => acc + (x.count || 0), 0);
    const diffMin = currentNurses - minRequired;
    const shortageMin = Math.max(0, minRequired - currentNurses);
    const shortageSafe = Math.max(0, safeRequired - currentNurses);

    // ② 初期必要キャッシュ（採用費＋増床費：民間/公立の採用費係数・4月割引・人脈割引すべて反映）
    const nurseHireUnit = getHireCost(s, 'nurse');
    const hireCostMin = shortageMin * nurseHireUnit;
    const hireCostSafe = shortageSafe * nurseHireUnit;

    // 増床建設費（100床までは10床2,000万、100床超は50床新棟8,500万＋端数10床2,000万）
    const pre100Beds = Math.max(0, Math.min(targetBeds, 100) - Math.min(s.beds, 100));
    const post100Beds = Math.max(0, addBeds - pre100Beds);
    const bedBuildCost =
      Math.round(pre100Beds / 10) * 2000 +
      Math.floor(post100Beds / 50) * 8500 +
      Math.round((post100Beds % 50) / 10) * 2000;

    const initialCashNeeded = hireCostMin + bedBuildCost;
    const initialCashSafe = hireCostSafe + bedBuildCost;
    const cashGap = s.cash - initialCashNeeded;

    // ③ 月次収支インパクト（増収見込み vs 人件費増・材料費増・増床固定費増）
    const addedNursePayroll = shortageMin * proj.nurseUnitSalary;
    const addedNursePayrollSafe = shortageSafe * proj.nurseUnitSalary;

    // 仮定条件での月間診療報酬を本計算エンジンと同式で試算
    const soft = s.softInvestments || {};
    const gov = s.govInvestments || {};
    const mods = s.decisionMods || createDefaultDecisionMods();
    const temp = getTempBuffTotals(s);
    const star = proj.starTotals || getStarDoctorTotals(s);
    const activeRevId = s.activeRevision && s.activeRevision.id ? s.activeRevision.id : null;
    const alosUnitMod = typeof proj.alosUnitModRaw === 'number' ? proj.alosUnitModRaw : proj.alosUnitMod;
    const revStrictMult = activeRevId === 'strict_acute' ? (targetTier.id === '7' ? 1.06 : 0.97) : 1.0;
    const dxInstalledCount = (s.facilities.dx ? 1 : 0) + (soft.receipt_ai ? 1 : 0) + (soft.nursing_clerk ? 1 : 0);
    const revDxGlobalMult = activeRevId === 'dx_efficiency' ? (dxInstalledCount >= 2 ? 1.05 : 0.97) : 1.0;

    let simInpatientRev = 0;
    for (const domId of WARD_UNIT_ORDER) {
      const uDef = WARD_UNITS[domId];
      const pDays = simUnitPatients[domId] * 30;
      if (pDays <= 0) continue;

      let revDomMult = 1.0;
      if (activeRevId === 'rehab_outcome') {
        if (domId === 'ortho') revDomMult = 1.10;
        else if (domId === 'general') revDomMult = 0.97;
      } else if (activeRevId === 'emergency_critical') {
        if (domId === 'stroke') revDomMult = 1.14;
        else if (domId === 'community') revDomMult = 0.95;
      } else if (activeRevId === 'community_shift') {
        if (domId === 'community') revDomMult = 1.12;
        else if (domId === 'general' && targetTier.id !== '7') revDomMult = 0.96;
      }

      if (domId === 'community') {
        const starUnitMult = 1.0 + (star.domainUnitMult.community || 0);
        simInpatientRev += pDays * uDef.fixedDailyRate * starUnitMult * revDomMult * revDxGlobalMult * s.feeRevisionMod;
      } else {
        const synergyMult = domId === 'stroke' ? (s.facilities.ctmri ? 1.10 : 0.85) : 1.0;
        const starUnitMult = 1.0 + (star.domainUnitMult[domId] || 0);
        simInpatientRev +=
          pDays * targetTier.baseUnit * uDef.unitRateMult * alosUnitMod * synergyMult * starUnitMult * revStrictMult * revDomMult * revDxGlobalMult * s.feeRevisionMod;
      }
    }

    const totalSimUnits = Math.max(1, targetBeds / 10);
    const orthoShare = simUnits.ortho / totalSimUnits;
    const baseRehabCapCoeff = s.facilities.rehab ? 0.24 : 0.16;
    const simRehabCap =
      (simUnitPatients.general + simUnitPatients.stroke + simUnitPatients.community) * baseRehabCapCoeff +
      simUnitPatients.ortho * baseRehabCapCoeff * 1.35;
    const simEffTherapists = Math.min(s.staff.therapist, simRehabCap);
    const revRehabMult = activeRevId === 'rehab_outcome' ? 1.25 : 1.0;
    const rehabUnit = (s.facilities.rehab ? 80 : 65) * (1.0 + orthoShare * 0.25 + star.rehabRevenueMult) * revRehabMult;
    const simRehabRev = simEffTherapists * rehabUnit * revDxGlobalMult * s.feeRevisionMod;

    const revErMult = activeRevId === 'emergency_critical' ? 1.20 : 1.0;
    const revLiaisonMult = activeRevId === 'community_shift' ? 1.30 : 1.0;
    const simErRev = s.facilities.er && simUnits.general > 0 ? (220 + (simUnitPatients.general + simUnitPatients.stroke) * 3.0) * revErMult : 0;
    const simTertiaryRev = s.tertiaryErActive ? (1400 + simAvgPatients * 6.0) * revErMult : 0;
    const simCtRev = s.facilities.ctmri ? simAvgPatients * 4.5 : 0;
    const simLiaisonRev = s.facilities.liaison ? simAvgPatients * 2.5 * revLiaisonMult : 0;
    const simSupportQual = targetBeds >= 100 && proj.regionalSupport >= 50 && Boolean(s.facilities.liaison);
    const simSupportRev = simSupportQual ? simPatientDays * 0.15 : 0;
    const extraRevenue = mods.extraMonthlyRevenue + temp.revenueBonus + star.extraMonthlyRevenue;
    const simAddonRev = (simErRev + simTertiaryRev + simCtRev + simLiaisonRev + simSupportRev) * revDxGlobalMult * s.feeRevisionMod + extraRevenue;

    const simGrossRev = simInpatientRev + simRehabRev + simAddonRev;
    let govRevBoost = 0;
    for (const g of GOVERNANCE_INVESTMENTS) {
      if (gov[g.id] && g.revenueBoost) govRevBoost += g.revenueBoost;
    }
    const simReqAdmin = Math.max(1, Math.ceil(targetBeds / 10) - (s.facilities.dx ? 1 : 0));
    const simAdminShort = Math.max(0, simReqAdmin - s.staff.admin);
    const simBillingLoss = simGrossRev * Math.min(0.12, simAdminShort * 0.03);
    const boostRate = (soft.receipt_ai ? 0.03 : 0) + star.revenueBoostRate + govRevBoost;
    const simAiBonus = boostRate > 0 ? (simGrossRev - simBillingLoss) * boostRate : 0;
    const simTotalRevenue = Math.round(simGrossRev - simBillingLoss + simAiBonus);

    const revenueDelta = simTotalRevenue - proj.totalRevenue;
    const addedMaterialCost = Math.round(revenueDelta * proj.materialRate);
    const simOverhead =
      targetBeds <= 90 ? 0 :
      targetBeds < 300 ? Math.round((targetBeds - 90) * 3.0) :
      Math.round(630 + (targetBeds - 290) * 4.5);
    const execDisc = (proj.execMods ? proj.execMods.adminExpenseDiscountRate : getExecutiveMods(s).adminExpenseDiscountRate);
    const addedRegularFixed = Math.round((addBeds * 12 + Math.max(0, simOverhead - proj.overheadCost)) * (1 - execDisc));
    const addedPublicPolicy = isPublicMode(s) ? addBeds * (s.publicIndepCorp ? 3 : 6) : 0;
    const addedBedFixed = addedRegularFixed + addedPublicPolicy;
    const addedOtherCost = addedMaterialCost + addedBedFixed;
    const monthlyProfitImpact = revenueDelta - addedNursePayroll - addedOtherCost;

    let paybackMonths = null;
    if (initialCashNeeded === 0) {
      paybackMonths = 0;
    } else if (monthlyProfitImpact > 0) {
      paybackMonths = Math.ceil(initialCashNeeded / monthlyProfitImpact);
    }

    // 2ヶ月遅れ入金（＋公立ラグ／昇格届出ラグ）を踏まえたキャッシュボトム判定
    const isUpgrade = targetTier.order < proj.tier.order;
    const isPublicLag = hasPendingLag(s);
    const approvalMonths = getApprovalMonths(s);
    const bridgeMonths = 2 + (isUpgrade ? 1 : 0);
    const monthlyBurnDelta = Math.max(0, addedNursePayroll + addedBedFixed + Math.max(0, addedMaterialCost));
    const preInflowCashOut = initialCashNeeded + monthlyBurnDelta * 2;
    const cashAfterBridge = s.cash - preInflowCashOut;
    const loanAvailable = Math.max(0, getLoanLimit(s, proj.bankRating) - getLoanBalance(s));

    // 要件チェック
    const alosBlocked = targetTier.id === '7' && proj.alos > proj.tier7MaxAlos;
    const acuteBlocked = acuteUnitsCount === 0 && targetTier.ratio < 13;
    const docNeeded = Math.ceil(simAvgPatients / 14);
    const docShortage = Math.max(0, docNeeded - Math.floor(proj.effectiveDoctorCount));
    const isLimitOcc = targetOccRate >= 0.95;

    // ④ 参謀のワンポイント Go / No-Go 判定
    const adminPenaltyNote = proj.isAdminPenalty ? '（※試算は行政指導解除後の通常単価ベース）' : '';
    let verdict;
    if (acuteBlocked) {
      verdict = {
        level: 'nogo',
        badge: 'NO-GO（構成不可）',
        text: '全病床が地域包括ケア（13対1固定）のため、一般急性期ユニットを増床または転換しない限り上位基準は算定できません。'
      };
    } else if (alosBlocked) {
      verdict = {
        level: 'warn',
        badge: '要件未達（在院日数）',
        text: `7対1取得には平均在院日数 ${proj.tier7MaxAlos.toFixed(1)}日以内が必要です（現在 ${proj.alos.toFixed(1)}日）。まずセラピスト増員やクリニカルパスで在院短縮を先行してください。`
      };
    } else if (isLimitOcc) {
      verdict = {
        level: 'nogo',
        badge: '限界テスト（危険）',
        text: '稼働率95%は過密疲労が急増し突発離職・医療事故を招く限界水準です。実運用は80%想定＋安全推奨人数（+2名）での計画を推奨します。'
      };
    } else if (monthlyProfitImpact < 0 && (addBeds > 0 || shortageMin > 0 || targetTier.id !== proj.tier.id)) {
      verdict = {
        level: 'nogo',
        badge: 'NO-GO（採算悪化）',
        text: `増収見込（${formatMan(revenueDelta, true)}）をコスト増が上回り、月次利益が ${formatMan(monthlyProfitImpact, true)} 悪化します。目標基準やユニット構成を見直してください。`
      };
    } else if (cashGap < 0 || cashAfterBridge <= 0) {
      const needMore = Math.max(0, -cashAfterBridge);
      if (loanAvailable >= needMore && monthlyProfitImpact > 0) {
        verdict = {
          level: 'warn',
          badge: '要融資（先行資金）',
          text: `採算は良好（月${formatMan(monthlyProfitImpact, true)}）ですが、2ヶ月後の入金まで現金が持ちません。先に${isPublicMode(s) ? '地方企業債' : '銀行融資'}（余力 ${formatMan(loanAvailable)}）を確保して実行してください。`
        };
      } else {
        verdict = {
          level: 'nogo',
          badge: 'NO-GO（資金危険）',
          text: `この規模拡大は資金繰りが危険です（2ヶ月後の入金まで手元現金が約 ${formatMan(Math.max(100, needMore))} 不足）。+10床ずつの段階拡大へ見直してください。`
        };
      }
    } else if (docShortage > 0 && addBeds > 0) {
      verdict = {
        level: 'warn',
        badge: '医師枠注意',
        text: `資金と採算は健全ですが、${targetBeds}床稼働には医師があと約 ${docShortage}名 不足する見込みです。増床と同時に医師採用も計画してください。`
      };
    } else if (isPublicLag && (shortageMin > 0 || addBeds > 0)) {
      verdict = {
        level: 'go',
        badge: 'GO（先行上程推奨）',
        text: `採算・資金ともに健全（回収約${paybackMonths || 1}ヶ月）です。公立直営は採用1ヶ月・増床${approvalMonths}ヶ月の遅れがあるため、早めの先行上程を推奨します。`
      };
    } else if (monthlyProfitImpact > 0 && (paybackMonths === 0 || paybackMonths <= 18)) {
      verdict = {
        level: 'go',
        badge: 'GO（優良投資）',
        text: paybackMonths === 0
          ? `初期投資なしで月間利益 ${formatMan(monthlyProfitImpact, true)} の改善が見込めます。${isUpgrade ? '届出翌月から新単価が適用されます。' : '非常に健全な運営水準です。'}`
          : `非常に健全な投資計画です（回収目安 約${paybackMonths}ヶ月）。2ヶ月後の入金ギャップ（${bridgeMonths}ヶ月目入金）にも耐えられる手元資金があります。`
      };
    } else if (monthlyProfitImpact > 0) {
      verdict = {
        level: 'warn',
        badge: '慎重検討（長期回収）',
        text: `月間利益は ${formatMan(monthlyProfitImpact, true)} 改善しますが回収に約 ${paybackMonths}ヶ月を要します。専門ユニット転換や少額施策と併用すると回収が早まります。`
      };
    } else {
      verdict = {
        level: 'go',
        badge: '現状維持・適正',
        text: `現在の体制で安定稼働できる水準です。上位基準や増床を試す場合は「+10床」「7対1」ボタンを押して事前試算してみてください。`
      };
    }
    if (adminPenaltyNote && verdict) {
      verdict.text += adminPenaltyNote;
    }

    return {
      targetBeds,
      targetOccRate,
      targetTier,
      addBeds,
      simUnits,
      simUnitPatients,
      simAvgPatients,
      minRequired,
      safeRequired,
      currentNurses,
      queuedNurses,
      diffMin,
      shortageMin,
      shortageSafe,
      nurseHireUnit,
      hireCostMin,
      hireCostSafe,
      bedBuildCost,
      initialCashNeeded,
      initialCashSafe,
      cashGap,
      addedNursePayroll,
      addedNursePayrollSafe,
      simTotalRevenue,
      revenueDelta,
      addedMaterialCost,
      addedBedFixed,
      addedOtherCost,
      monthlyProfitImpact,
      paybackMonths,
      cashAfterBridge,
      loanAvailable,
      alosBlocked,
      docShortage,
      isLimitOcc,
      isPublicLag,
      approvalMonths,
      verdict
    };
  }

  function renderNursingSimulator(proj) {
    syncSimParamsWithState(proj, false);
    const sim = calculateWhatIfSimulation(state, proj, simParams);

    const simBadge = document.getElementById('sim-current-tier');
    simBadge.textContent = proj.tier.label;
    simBadge.className = `tier-badge inline tier-${proj.tier.id}`;

    const modeNote = isPublicMode(state)
      ? (state.publicIndepCorp ? '公立・独法化' : `公立直営・承認${sim.approvalMonths}M`)
      : '民間法人';
    document.getElementById('sim-patient-base').textContent =
      `現在実績：${state.beds}床 / 平均${proj.avgPatients.toFixed(1)}人 / 看護師${state.staff.nurse}名 / 在院${proj.alos.toFixed(1)}日（${modeNote}）`;

    // コントロールUI同期
    const addLabel = sim.addBeds > 0 ? `（+${sim.addBeds}床増床）` : '（現在値）';
    document.getElementById('sim-beds-readout').textContent =
      `${sim.targetBeds}床${addLabel} ／ 想定患者 ${sim.simAvgPatients.toFixed(1)}人`;

    const slider = document.getElementById('sim-beds-slider');
    slider.min = String(state.beds);
    slider.max = String(MAX_BEDS);
    slider.value = String(sim.targetBeds);

    document.querySelectorAll('#sim-bed-quick-btns .sim-chip-btn').forEach((btn) => {
      const act = btn.dataset.simBeds;
      if (act === 'reset') {
        btn.disabled = false;
      } else {
        btn.disabled = sim.targetBeds >= MAX_BEDS;
      }
    });

    document.querySelectorAll('#sim-occ-btns .sim-seg-btn').forEach((btn) => {
      btn.classList.toggle('active', Math.abs(Number(btn.dataset.simOcc) - sim.targetOccRate) < 0.005);
    });

    document.querySelectorAll('#sim-tier-btns .sim-seg-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.simTier === sim.targetTier.id);
    });

    // ①〜③ 試算結果カードの描画
    const nurseCardCls = sim.shortageMin > 0 ? 'is-warn' : sim.diffMin < 2 ? 'is-warn' : 'is-ok';
    const nurseStatusHtml = sim.shortageMin > 0
      ? `<div class="sim-res-alert is-warn num">あと ${sim.shortageMin}名 必要（安全推奨 +${sim.shortageSafe}名）</div>`
      : `<div class="sim-res-alert is-ok num">基準達成済み・余裕 +${sim.diffMin}名${sim.diffMin < 2 ? '（推奨+2名）' : ''}</div>`;
    const queuedNurseSub = sim.queuedNurses > 0 ? ` / 公募待+${sim.queuedNurses}名` : '';

    const cashCardCls = sim.cashGap < 0 ? 'is-danger' : sim.cashAfterBridge <= 0 ? 'is-warn' : 'is-ok';
    const cashAlertHtml = sim.cashGap < 0
      ? `<div class="sim-res-alert is-danger num">手元資金が ${formatManYen(Math.abs(sim.cashGap))} 不足（融資検討）</div>`
      : sim.cashAfterBridge <= 0
        ? `<div class="sim-res-alert is-warn num">2ヶ月入金待ちの先行資金が不足（融資推奨）</div>`
        : `<div class="sim-res-alert is-ok num">手元現金で着工可（残余 ${formatMan(sim.cashGap)}）</div>`;

    const cashBreakdown = sim.bedBuildCost > 0
      ? `採用費 ${formatMan(sim.hireCostMin)}（${sim.shortageMin}名）＋ 増床費 ${formatMan(sim.bedBuildCost)}`
      : sim.hireCostMin > 0
        ? `看護師採用費 ${formatMan(sim.hireCostMin)}（${sim.nurseHireUnit}万 × ${sim.shortageMin}名）`
        : `追加採用・増床の初期支出なし（安全+2名時は${formatMan(sim.initialCashSafe)}）`;

    const impactCardCls = sim.monthlyProfitImpact > 0 ? 'is-ok' : sim.monthlyProfitImpact < 0 ? 'is-danger' : '';
    const paybackText =
      sim.paybackMonths === 0
        ? '初期投資なし（即時効果）'
        : sim.paybackMonths !== null
          ? `約 ${sim.paybackMonths} ヶ月`
          : '回収困難（月次マイナス）';

    const commNote = sim.simUnits.community > 0 ? `・地域包括${sim.simUnits.community * 10}床(13対1固定)反映` : '';
    const lagSubNote = sim.isPublicLag ? `※公立直営：採用1M / 増床${sim.approvalMonths}M遅れ` : '';

    document.getElementById('sim-results-grid').innerHTML = `
      <div class="sim-res-pair">
        <div class="sim-res-card ${nurseCardCls}">
          <div class="sim-res-label">
            <span>① 必要看護師数（${sim.targetTier.label}）</span>
          </div>
          <div class="sim-res-main num">最低 ${sim.minRequired}名 <span style="font-size:11.5px;font-weight:600;color:var(--text-sub);">/ 安全 ${sim.safeRequired}名</span></div>
          <div class="sim-res-sub num">現在 ${sim.currentNurses}名在籍${queuedNurseSub}${commNote}</div>
          ${nurseStatusHtml}
        </div>

        <div class="sim-res-card ${cashCardCls}">
          <div class="sim-res-label">
            <span>② 初期必要キャッシュ</span>
          </div>
          <div class="sim-res-main num">${formatManYen(sim.initialCashNeeded)}</div>
          <div class="sim-res-sub num">${cashBreakdown}</div>
          ${cashAlertHtml}
        </div>
      </div>

      <div class="sim-res-card ${impactCardCls}">
        <div class="sim-res-label">
          <span>③ 月次収支インパクト（現在比）</span>
          <span class="num">${lagSubNote || `給与単価 ${proj.nurseUnitSalary}万/人`}</span>
        </div>
        <div class="sim-impact-rows">
          <div class="sim-impact-row">
            <span>診療報酬の増加見込み（目標基準・稼働反映）</span>
            <span class="num ${sim.revenueDelta >= 0 ? 'positive' : 'negative'}">${formatMan(sim.revenueDelta, true)}/月</span>
          </div>
          <div class="sim-impact-row">
            <span>看護師増員による人件費増（+${sim.shortageMin}名分）</span>
            <span class="num ${sim.addedNursePayroll > 0 ? 'negative' : ''}">${sim.addedNursePayroll > 0 ? '-' : ''}${formatMan(sim.addedNursePayroll)}/月</span>
          </div>
          <div class="sim-impact-row">
            <span>連動コスト増（材料費${Math.round(proj.materialRate * 100)}%・増床固定・管理費）</span>
            <span class="num ${sim.addedOtherCost > 0 ? 'negative' : sim.addedOtherCost < 0 ? 'positive' : ''}">${sim.addedOtherCost > 0 ? '-' + formatMan(sim.addedOtherCost) : formatMan(-sim.addedOtherCost, true)}/月</span>
          </div>
          <div class="sim-impact-row is-total">
            <span>差し引き 月間利益インパクト</span>
            <span class="num ${sim.monthlyProfitImpact >= 0 ? 'positive' : 'negative'}">${formatMan(sim.monthlyProfitImpact, true)}/月</span>
          </div>
        </div>
        <div class="sim-payback-bar">
          <span>初期投資の回収目安</span>
          <strong class="num ${sim.paybackMonths !== null && sim.paybackMonths <= 18 ? 'positive' : sim.paybackMonths === null ? 'negative' : ''}">${paybackText}</strong>
        </div>
      </div>
    `;

    // ④ 参謀ワンポイント判定
    const verdictBox = document.getElementById('sim-verdict-box');
    verdictBox.className = `sim-verdict-box level-${sim.verdict.level}`;
    verdictBox.innerHTML = `
      <div class="sim-verdict-head">
        <span class="sim-verdict-role">
          <svg class="ic ic-xs"><use href="#ic-briefcase"></use></svg>
          <span>経営参謀 ワンポイント判定</span>
        </span>
        <span class="sim-verdict-badge level-${sim.verdict.level}">${sim.verdict.badge}</span>
      </div>
      <p class="sim-verdict-text num">${sim.verdict.text}</p>
    `;

    // 仮定条件ベースの各基準早見表
    const tierTable = document.getElementById('tier-sim-table');
    tierTable.innerHTML = NURSE_TIERS.map((t) => {
      const req = requiredNursesForUnits(sim.simUnitPatients, t.ratio, Boolean(state.tertiaryErActive));
      const diff = state.staff.nurse - req;
      const maxAlosReq = t.id === '7' ? proj.tier7MaxAlos : t.maxAlos;
      const alosOk = proj.alos <= maxAlosReq;
      const isSelected = sim.targetTier.id === t.id;
      let statusHtml = '';
      if (diff >= 0 && alosOk) {
        statusHtml = `<span class="positive">達成 (+${diff})</span>`;
      } else if (diff < 0) {
        statusHtml = `<span class="negative">不足 ${Math.abs(diff)}名</span>`;
      } else {
        statusHtml = '<span class="warning-text">在院超過</span>';
      }

      const alosReqText = maxAlosReq < 90 ? ` / ${maxAlosReq.toFixed(1).replace(/\.0$/, '')}日以内` : '';
      return `
        <div class="tier-row ${isSelected ? 'is-current' : ''}">
          <span class="tier-row-name num">${t.label}</span>
          <span class="tier-row-req num">必要 ${req}名${alosReqText}</span>
          <span class="tier-row-rate num">${t.baseUnit.toFixed(2)}万/日</span>
          <span class="tier-row-status num">${statusHtml}</span>
        </div>
      `;
    }).join('');
  }

  function renderStaffTab(proj) {
    // 実践的・看護配置＆増床シミュレーター描画
    renderNursingSimulator(proj);

    // 職種別カード（7対1自動補充用の現在必要人数も算出）
    const req7 = requiredNursesForUnits(proj.unitPatients, 7, Boolean(state.tertiaryErActive));
    document.getElementById('staff-total-payroll').textContent = `月間人件費計: ${formatManYen(proj.payroll)}`;

    const starDocCapNote = proj.starTotals && proj.starTotals.count > 0
      ? `（スター医師 ${proj.starTotals.count}名込み実効 ${proj.effectiveDoctorCount}名分）`
      : '';
    const metricsByRole = {
      doctor: `担当負荷: ${(proj.avgPatients / Math.max(0.5, proj.effectiveDoctorCount)).toFixed(1)}人/医師${starDocCapNote}`,
      nurse: `現在基準: ${proj.tier.label}（必要${proj.reqCurrentTierNurses}名に対し${proj.nurseMargin >= 0 ? `余裕+${proj.nurseMargin}名` : `不足${Math.abs(proj.nurseMargin)}名`}）`,
      therapist: `有効稼働: ${proj.effectiveTherapists.toFixed(1)} / 需要上限 ${proj.rehabDemandCap.toFixed(1)}人分（リハ加算 +${formatMan(proj.rehabRevenue)}）`,
      admin: `適正人員: ${proj.reqAdmin}名（${proj.adminShortage === 0 ? '請求漏れなし' : `不足${proj.adminShortage}名・収益-${Math.round(proj.billingLossRate * 100)}%`}）`
    };

    const listEl = document.getElementById('staff-card-list');
    const unitSalaryByRole = {
      doctor: proj.doctorUnitSalary,
      nurse: proj.nurseUnitSalary,
      therapist: proj.therapistUnitSalary,
      admin: proj.adminUnitSalary
    };
    const isPublicLocked = isPublicMode(state) && !state.publicIndepCorp;
    const isLag = hasPendingLag(state);
    const pubPayrollPct = Math.round((proj.salaryMult - 1) * 100);
    const pubPayrollTag = isPublicMode(state) && pubPayrollPct > 0 ? `（公立+${pubPayrollPct}%）` : '';

    listEl.innerHTML = Object.values(STAFF_DEFS)
      .map((def) => {
        const count = state.staff[def.key];
        const hireCost = getHireCost(state, def.key);
        const unitSalary = unitSalaryByRole[def.key] || def.salary;
        const rolePayroll =
          def.key === 'doctor'
            ? Math.round((count * def.salary - proj.discountedDoctors * 30) * proj.salaryMult)
            : count * unitSalary;
        const severance = unitSalary * 2;
        const queuedCount = (state.pendingQueue || [])
          .filter((x) => x.kind === 'hire' && x.roleKey === def.key)
          .reduce((s, x) => s + (x.count || 0), 0);
        const canHire = state.cash >= hireCost && !state.isGameOver;
        const canDismiss = !isPublicLocked && count > def.minCount && state.cash >= severance && !state.isGameOver;
        const discountNotes = [];
        if (state.month === 4) discountNotes.push('4月30%OFF');
        if (state.decisionMods && state.decisionMods.hireCostMult < 1.0) {
          discountNotes.push(`自社採用-${Math.round((1 - state.decisionMods.hireCostMult) * 100)}%`);
        }
        if (proj.starTotals && proj.starTotals.hireCostMult < 1.0) {
          discountNotes.push(`人脈-${Math.round((1 - proj.starTotals.hireCostMult) * 100)}%`);
        }
        const discountLabel = discountNotes.length > 0 ? `（${discountNotes.join('・')}）` : '';
        const extraDocNote =
          def.key === 'doctor' && proj.discountedDoctors > 0
            ? ` / 医局派遣${proj.discountedDoctors}名`
            : '';
        const queuedNote = queuedCount > 0 ? ` / 公募着任待+${queuedCount}名` : '';
        const dismissLabel = isPublicLocked ? '身分保障（不可）' : `-1 退職（${formatMan(severance)}）`;
        const hireVerb = isLag ? '公募' : '採用';

        return `
          <article class="staff-card">
            <div class="staff-card-top">
              <div>
                <div class="staff-role-name">${def.name}</div>
                <div class="staff-role-cost num">月給 ${unitSalary}万${pubPayrollTag}${extraDocNote} / 採用費 ${hireCost}万${discountLabel}</div>
              </div>
              <div class="staff-count-badge">
                <div class="staff-count-big num">${count}名</div>
                <div class="staff-payroll-sub num">計 ${formatMan(rolePayroll)}/月</div>
              </div>
            </div>
            <div class="staff-metric-line num">${metricsByRole[def.key]}${queuedNote}</div>
            <div class="staff-actions">
              <button type="button" class="btn btn-subtle" data-action="dismiss" data-role="${def.key}" ${canDismiss ? '' : 'disabled'}>
                ${dismissLabel}
              </button>
              <button type="button" class="btn btn-primary-sm" data-action="hire" data-count="1" data-role="${def.key}" ${canHire ? '' : 'disabled'}>
                +1 ${hireVerb}（${formatMan(hireCost)}）
              </button>
            </div>
            ${
              state.beds >= 100
                ? `<div class="bulk-hire-row">
                    <button type="button" class="btn btn-outline" data-action="hire" data-count="5" data-role="${def.key}" ${state.cash >= hireCost * 5 && !state.isGameOver ? '' : 'disabled'}>
                      +5名${isLag ? '公募' : ''}（${formatMan(hireCost * 5)}）
                    </button>
                    <button type="button" class="btn btn-outline" data-action="hire" data-count="10" data-role="${def.key}" ${state.cash >= hireCost * 10 && !state.isGameOver ? '' : 'disabled'}>
                      +10名${isLag ? '公募' : ''}（${formatMan(hireCost * 10)}）
                    </button>
                    ${
                      def.key === 'nurse' && req7 + 2 - (state.staff.nurse + queuedCount) > 0
                        ? `<button type="button" class="btn btn-primary-sm" data-action="fill-tier7" ${state.cash >= hireCost * Math.max(1, req7 + 2 - (state.staff.nurse + queuedCount)) && !state.isGameOver ? '' : 'disabled'}>
                            7対1補充(+${Math.max(1, req7 + 2 - (state.staff.nurse + queuedCount))})
                          </button>`
                        : ''
                    }
                  </div>`
                : ''
            }
          </article>
        `;
      })
      .join('');

    // スター医師（ヘッドハンティング）サブ画面の描画
    renderStarDoctorsSubTab(proj);
  }

  function renderStarDoctorsSubTab(proj) {
    const active = Array.isArray(state.starDoctors) ? state.starDoctors : [];
    const maxSlots = getStarDoctorSlots(state);
    document.getElementById('subtab-star-count').textContent = `${active.length}/${maxSlots}`;
    document.getElementById('star-slot-badge').textContent = `${active.length} / ${maxSlots}枠`;

    // サブタブ表示同期
    document.querySelectorAll('#staff-sub-tabs .sub-tab-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.subtab === activeStaffSubTab);
    });
    document.getElementById('staff-sub-general').classList.toggle('active', activeStaffSubTab === 'general');
    document.getElementById('staff-sub-stars').classList.toggle('active', activeStaffSubTab === 'stars');

    // 在籍中スター医師一覧
    const activeEl = document.getElementById('active-star-list');
    if (active.length === 0) {
      activeEl.innerHTML = `<div class="star-empty">現在在籍中のスター医師はいません。下のヘッドハンティング候補から、医療圏の戦略に合う専門医を招聘できます（最大${maxSlots}名／80床で3名・110床で4名へ拡大）。</div>`;
    } else {
      activeEl.innerHTML = active
        .map((entry) => {
          const def = getStarDoctorDef(entry.id);
          if (!def) return '';
          const req = checkStarDoctorRequirement(def, state, proj);
          const dissat = entry.dissatisfaction || 0;
          const pipsHtml = [0, 1, 2]
            .map((i) => `<span class="dissat-pip ${i < dissat ? 'filled' : ''}"></span>`)
            .join('');
          const tagsHtml = def.tags.map((t) => `<span class="effect-pill ${t.type} num">${t.text}</span>`).join('');
          const contractText = typeof entry.monthsRemaining === 'number' ? ` / 契約残 ${entry.monthsRemaining}ヶ月` : '';
          const extendBtn = typeof entry.monthsRemaining === 'number'
            ? `<button type="button" class="btn btn-outline" data-star-extend="${def.id}" ${state.cash >= def.signCost && !state.isGameOver ? '' : 'disabled'}>延長+${def.contractMonths}M (${def.signCost}万)</button>`
            : '';

          return `
            <article class="star-card ${!req.met || dissat > 0 ? 'is-dissatisfied' : ''}">
              <div class="star-card-head">
                <div>
                  <div class="star-name-row">
                    <span class="star-name">${def.name}</span>
                    <span class="star-domain-tag">${def.domainTag}</span>
                  </div>
                  <div class="star-title">${def.title}</div>
                </div>
                <div class="star-cost-box num">
                  <div class="star-salary">月給 ${def.salary}万</div>
                  <div class="star-cap">キャパ ${def.doctorCapacity}名${contractText}</div>
                </div>
              </div>
              <div class="decision-tags">${tagsHtml}</div>
              <div class="star-req-box ${req.met ? 'met' : 'unmet'}">
                <span>要求：${def.requirements.label}</span>
                <span class="star-req-status">${req.met ? '条件達成' : '未達'}</span>
              </div>
              <div class="star-dissat-row num">
                <span>不満度（3で電撃退局）: ${dissat} / 3</span>
                <span class="dissat-pips" aria-hidden="true">${pipsHtml}</span>
              </div>
              <div class="star-actions">
                ${extendBtn}
                <button type="button" class="btn btn-subtle" data-star-dismiss="${def.id}" ${state.cash >= def.salary && !state.isGameOver ? '' : 'disabled'}>
                  契約解除（違約金 ${def.salary}万）
                </button>
              </div>
            </article>
          `;
        })
        .join('');
    }

    // ヘッドハンティング候補一覧
    const scoutIds = Array.isArray(state.scoutPool) ? state.scoutPool : [];
    const activeSet = new Set(active.map((x) => x.id));
    const candidates = scoutIds
      .filter((id) => !activeSet.has(id))
      .map((id) => getStarDoctorDef(id))
      .filter(Boolean);

    const btnRefresh = document.getElementById('btn-refresh-scout');
    const remainPoolCount = STAR_DOCTORS.filter((d) => !activeSet.has(d.id)).length;
    btnRefresh.disabled = state.cash < 50 || remainPoolCount === 0 || state.isGameOver;

    const scoutEl = document.getElementById('scout-star-list');
    if (candidates.length === 0) {
      scoutEl.innerHTML = `<div class="star-empty">${remainPoolCount > 0 ? '今期の候補はすべて招聘済みです。「再検索 50万」または次の四半期更新をお待ちください。' : 'すべてのスター医師が当院に在籍しています。'}</div>`;
    } else {
      const slotFull = active.length >= maxSlots;
      scoutEl.innerHTML = candidates
        .map((def) => {
          const req = checkStarDoctorRequirement(def, state, proj);
          const tagsHtml = def.tags.map((t) => `<span class="effect-pill ${t.type} num">${t.text}</span>`).join('');
          const canHire = !slotFull && state.cash >= def.signCost && !state.isGameOver;
          const btnLabel = slotFull ? '在籍枠満員' : `招聘する（契約金 ${def.signCost}万）`;

          return `
            <article class="star-card is-scout">
              <div class="star-card-head">
                <div>
                  <div class="star-name-row">
                    <span class="star-name">${def.name}</span>
                    <span class="star-domain-tag">${def.domainTag}</span>
                  </div>
                  <div class="star-title">${def.title}</div>
                </div>
                <div class="star-cost-box num">
                  <div class="star-salary">月給 ${def.salary}万</div>
                  <div class="star-cap">契約金 ${def.signCost}万 / キャパ ${def.doctorCapacity}</div>
                </div>
              </div>
              <p class="star-bio">${def.bio}</p>
              <div class="decision-tags">${tagsHtml}</div>
              <div class="star-req-box ${req.met ? 'met' : 'unmet'}">
                <span>維持条件：${def.requirements.label}</span>
                <span class="star-req-status">${req.met ? '現在達成' : '現在未達'}</span>
              </div>
              <div class="star-actions">
                <button type="button" class="btn btn-primary-sm" data-star-hire="${def.id}" ${canHire ? '' : 'disabled'}>
                  ${btnLabel}
                </button>
              </div>
            </article>
          `;
        })
        .join('');
    }
  }

  function renderInvestTab() {
    // 福利厚生
    const totalStaff = getTotalStaff(state);
    const welfareCost = totalStaff * 5;
    document.getElementById('welfare-cost-label').textContent =
      `費用: ${formatManYen(welfareCost)}（5万 × ${totalStaff}名）`;
    const btnWelfare = document.getElementById('btn-welfare');
    btnWelfare.disabled = state.welfareUsedThisMonth || state.cash < welfareCost || state.isGameOver;
    btnWelfare.textContent = state.welfareUsedThisMonth ? '実施済' : '実施';

    // 少額の業務改善・ソフト投資リスト
    const softList = document.getElementById('soft-invest-list');
    const softMap = state.softInvestments || {};
    softList.innerHTML = SOFT_INVESTMENTS.map((sf) => {
      const owned = Boolean(softMap[sf.id]);
      const canBuy = !owned && state.cash >= sf.cost && !state.isGameOver;
      return `
        <div class="facility-item">
          <div class="action-row-info">
            <div class="action-row-title">${sf.name}</div>
            <p class="action-row-desc">${sf.desc}</p>
            <div class="action-cost num">初期 ${formatManYen(sf.cost)} / 保守 ${formatMan(sf.monthlyCost)}/月</div>
          </div>
          ${
            owned
              ? `<span class="facility-installed"><svg class="ic ic-xs"><use href="#ic-check"></use></svg>導入済</span>`
              : `<button type="button" class="btn btn-primary-sm" data-buy-soft="${sf.id}" ${canBuy ? '' : 'disabled'}>導入</button>`
          }
        </div>
      `;
    }).join('');

    // 病床増床＆10床単位ユニット編成
    const proj = calculateMonthProjection(state);
    const units = proj.units;
    if (units[convertSourceUnit] <= 0) {
      convertSourceUnit = WARD_UNIT_ORDER.find((id) => units[id] > 0) || 'general';
    }

    const queuedBeds = getQueuedBedAdditions();
    const isLag = hasPendingLag(state);
    const approvalM = getApprovalMonths(state);
    const approvalTag = isLag ? `（議会承認${approvalM}M）` : '';

    document.getElementById('expand-bed-status').textContent =
      `${state.beds} / ${MAX_BEDS}床（${proj.stageInfo.label}${queuedBeds > 0 ? ` / 承認待+${queuedBeds}床` : ''}）`;
    const btnExpand = document.getElementById('btn-expand-beds');
    btnExpand.disabled = state.beds + queuedBeds >= MAX_BEDS || state.cash < 2000 || state.isGameOver;
    btnExpand.textContent = state.beds + queuedBeds >= MAX_BEDS ? '上限' : isLag ? `上程(${approvalM}M)` : '増床';

    // ステージ2・3解放の大型拡張事業（+50床新棟 / 救命救急センター / 病院M&A+100床）
    const stageExpEl = document.getElementById('stage-expansion-actions');
    const expCards = [];
    if (state.beds >= 100) {
      const add50 = Math.min(50, MAX_BEDS - state.beds - queuedBeds);
      const wingCost = add50 > 0 ? Math.round((add50 / 50) * 8500) : 8500;
      const canWing = add50 > 0 && state.cash >= wingCost && !state.isGameOver;
      expCards.push(`
        <div class="stage-project-card">
          <div class="stage-project-head">
            <span class="action-row-title">新病棟建設（+${add50 || 50}床 一括増床）</span>
            <span class="stage-tag">STAGE 2解放</span>
          </div>
          <div class="action-row-card">
            <div class="action-row-info">
              <p class="action-row-desc">一般急性期ユニットを一括新設。10床ずつの増床より割安で、大規模拡大を加速します${approvalTag}。</p>
              <div class="action-cost num">建設費: ${formatManYen(wingCost)} / 病床固定費 +${formatMan((add50 || 50) * 12)}/月</div>
            </div>
            <button type="button" class="btn btn-primary-sm" id="btn-build-wing50" ${canWing ? '' : 'disabled'}>${add50 > 0 ? (isLag ? `上程(${approvalM}M)` : '建設') : '上限'}</button>
          </div>
        </div>
      `);
    }
    if (state.beds >= 300) {
      const tertiaryQueued = isQueued('tertiary_er');
      const canTertiary = !state.tertiaryErActive && !tertiaryQueued && state.cash >= 15000 && !state.isGameOver;
      expCards.push(`
        <div class="stage-project-card is-stage3">
          <div class="stage-project-head">
            <span class="action-row-title">救命救急センター開設（三次救急・ICU）</span>
            <span class="stage-tag s3">STAGE 3解放</span>
          </div>
          <div class="action-row-card">
            <div class="action-row-info">
              <p class="action-row-desc">固定救命加算+1,400万＆重症加算、全領域集患+15%、医療の質+8。※専任看護師+15名・疲労+5pt/月${approvalTag}</p>
              <div class="action-cost num">開設費: 1億5,000万円 / 保守 350万/月</div>
            </div>
            ${
              state.tertiaryErActive
                ? `<span class="facility-installed"><svg class="ic ic-xs"><use href="#ic-check"></use></svg>稼働中</span>`
                : tertiaryQueued
                  ? `<span class="facility-installed">議会承認待</span>`
                  : `<button type="button" class="btn btn-primary-sm" id="btn-open-tertiary" ${canTertiary ? '' : 'disabled'}>${isLag ? `上程(${approvalM}M)` : '開設'}</button>`
            }
          </div>
        </div>
      `);

      const canMa = state.beds + queuedBeds + 100 <= MAX_BEDS && state.cash >= 18000 && !state.isGameOver;
      expCards.push(`
        <div class="stage-project-card is-stage3">
          <div class="stage-project-head">
            <span class="action-row-title">周辺病院 M&A 統合（+100床 一括拡大）</span>
            <span class="stage-tag s3">STAGE 3解放</span>
          </div>
          <div class="action-row-card">
            <div class="action-row-info">
              <p class="action-row-desc">経営難の近隣病院を統合。+100床（ケアミックス編成済）・職員48名引継・地域需要パイ恒久拡大。※6ヶ月PMI負荷${approvalTag}</p>
              <div class="action-cost num">買収費: 1億8,000万円 / 実績 ${state.maCount || 0}回</div>
            </div>
            <button type="button" class="btn btn-primary-sm" id="btn-exec-ma" ${canMa ? '' : 'disabled'}>${state.beds + queuedBeds + 100 <= MAX_BEDS ? (isLag ? `上程(${approvalM}M)` : '買収統合') : '枠不足'}</button>
          </div>
        </div>
      `);
    }
    stageExpEl.innerHTML = expCards.join('');

    // 組織マネジメント・ガバナンス施策カード（100床以上で解放）
    const govBadge = document.getElementById('gov-friction-badge');
    const govBody = document.getElementById('governance-body');
    if (state.beds < 100) {
      govBadge.textContent = '100床で解放';
      govBody.innerHTML = '<p class="gov-locked-note">病床数100床（STAGE 2：地域医療支援病院）に到達すると、大病院特有の「縦割り組織摩擦」と組織マネジメント施策が解放されます。</p>';
    } else {
      const fr = proj.orgFriction;
      const frDeltaStr = proj.orgFrictionDelta >= 0 ? `+${proj.orgFrictionDelta}` : `${proj.orgFrictionDelta}`;
      govBadge.textContent = `組織摩擦 ${fr}%`;
      const govMap = state.govInvestments || {};
      const penaltyNote = fr >= 35
        ? `ペナルティ発生中：平均在院日数 +${proj.govAlosPenalty}日 / 医療の質 -${proj.govQualityPenalty}/月 / 材料費ロス増加`
        : '現在、組織摩擦は健全水準（35%未満）に抑えられています。';
      const canMeet = !state.govMeetingUsedThisMonth && state.cash >= 300 && !state.isGameOver;
      const govListHtml = GOVERNANCE_INVESTMENTS.map((g) => {
        const owned = Boolean(govMap[g.id]);
        const queued = isQueued('gov', g.id);
        const needsApproval = isLag && g.cost >= 1000;
        const canBuy = !owned && !queued && state.cash >= g.cost && !state.isGameOver;
        return `
          <div class="facility-item">
            <div class="action-row-info">
              <div class="action-row-title">${g.name}</div>
              <p class="action-row-desc">${g.desc}</p>
              <div class="action-cost num">初期 ${formatManYen(g.cost)} / 保守 ${formatMan(g.monthlyCost)}/月${needsApproval ? ` / 承認${approvalM}M` : ''}</div>
            </div>
            ${
              owned
                ? `<span class="facility-installed"><svg class="ic ic-xs"><use href="#ic-check"></use></svg>導入済</span>`
                : queued
                  ? `<span class="facility-installed">承認待</span>`
                  : `<button type="button" class="btn btn-primary-sm" data-buy-gov="${g.id}" ${canBuy ? '' : 'disabled'}>${needsApproval ? `上程` : '導入'}</button>`
            }
          </div>
        `;
      }).join('');

      govBody.innerHTML = `
        <div class="gov-meter-box">
          <div class="gov-meter-head">
            <span>部門間セクショナリズム（組織摩擦度）</span>
            <strong class="num ${fr >= 60 ? 'negative' : fr >= 35 ? 'warning-text' : 'positive'}">${fr}%（月${frDeltaStr}pt）</strong>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${fr}%;background:${fr >= 60 ? '#dc2626' : fr >= 35 ? '#d97706' : '#059669'};"></div>
          </div>
          <div class="gov-penalty-note num">${penaltyNote}</div>
        </div>
        <div class="action-row-card" style="padding-bottom:10px;margin-bottom:10px;border-bottom:1px solid var(--border-light);">
          <div class="action-row-info">
            <div class="action-row-title">全院ガバナンス刷新・部門間調整会議（月1回）</div>
            <p class="action-row-desc">各部門長を集めて連携課題を解消し、組織摩擦を即時 <strong>-20pt</strong> 改善します。</p>
            <div class="action-cost num">実施費: 300万円</div>
          </div>
          <button type="button" class="btn btn-outline" id="btn-gov-meeting" ${canMeet ? '' : 'disabled'}>${state.govMeetingUsedThisMonth ? '実施済' : '実施'}</button>
        </div>
        <div class="facility-list" id="gov-invest-list">${govListHtml}</div>
      `;
    }

    // 転換元セレクタ
    const srcBar = document.getElementById('convert-source-bar');
    srcBar.innerHTML = WARD_UNIT_ORDER.map((id) => {
      const cnt = units[id];
      const active = convertSourceUnit === id;
      return `
        <button type="button" class="source-pill ${active ? 'active' : ''} num" data-convert-src="${id}" ${cnt <= 0 ? 'disabled' : ''}>
          ${WARD_UNITS[id].shortName} (${cnt * 10}床)
        </button>
      `;
    }).join('');

    // 4種ユニット一覧カード
    const unitList = document.getElementById('ward-unit-list');
    unitList.innerHTML = WARD_UNIT_ORDER.map((id) => {
      const uDef = WARD_UNITS[id];
      const ds = proj.domainStats[id];
      const comp = getCompetitionLabel(ds.competition);
      const isSource = convertSourceUnit === id;
      const canConvert = !isSource && units[convertSourceUnit] > 0 && state.cash >= uDef.convertCost && !state.isGameOver;
      const strokeWarn = id === 'stroke' && !state.facilities.ctmri ? ' ※CT/MRI未導入のため減額中' : '';
      const occText = ds.units > 0
        ? `稼働 ${Math.round(ds.actualRate * 100)}%（獲得上限 ${ds.maxPatients}人）`
        : `未配置（獲得見込上限 ${ds.maxPatients}人）`;

      return `
        <div class="unit-card">
          <div class="unit-card-top">
            <div class="unit-card-title">
              <span>${uDef.name}</span>
              <span class="unit-comp-badge ${comp.cls}">${comp.text}</span>
            </div>
            <span class="unit-card-count num">${ds.beds}床（${ds.units}枠）</span>
          </div>
          <div class="unit-card-meta">${uDef.desc}${strokeWarn}</div>
          <div class="unit-card-bottom">
            <div class="unit-card-stats num">
              <div>${occText}</div>
              <div>転換費 ${formatManYen(uDef.convertCost)} / 保守 +${formatMan(uDef.monthlyMaint)}/月</div>
            </div>
            ${
              isSource
                ? '<span class="meta-code">転換元</span>'
                : `<button type="button" class="btn btn-outline" data-convert-to="${id}" ${canConvert ? '' : 'disabled'}>転換</button>`
            }
          </div>
        </div>
      `;
    }).join('');

    // 設備投資リスト（公立：1,000万以上は議会承認待ち＋二次救急返上不可／民間：二次救急返上可）
    const facList = document.getElementById('facility-list');
    facList.innerHTML = FACILITIES.map((f) => {
      const owned = Boolean(state.facilities[f.id]);
      const queued = isQueued('facility', f.id);
      const needsApproval = isLag && f.cost >= 1000;
      const canBuy = !owned && !queued && state.cash >= f.cost && !state.isGameOver;
      const erPublicNote = f.id === 'er' && isPublicMode(state) ? ' ※公的使命により返上不可' : '';

      let actionHtml = '';
      if (owned) {
        if (f.id === 'er' && !isPublicMode(state)) {
          actionHtml = `
            <div class="facility-action-group">
              <span class="facility-installed"><svg class="ic ic-xs"><use href="#ic-check"></use></svg>稼働中</span>
              <button type="button" class="btn-micro-danger" data-revoke-er="true" ${state.isGameOver ? 'disabled' : ''}>返上</button>
            </div>`;
        } else {
          actionHtml = `<span class="facility-installed"><svg class="ic ic-xs"><use href="#ic-check"></use></svg>${f.id === 'er' && isPublicMode(state) ? '公的義務' : '稼働中'}</span>`;
        }
      } else if (queued) {
        actionHtml = `<span class="facility-installed">承認待</span>`;
      } else {
        actionHtml = `<button type="button" class="btn btn-primary-sm" data-buy-facility="${f.id}" ${canBuy ? '' : 'disabled'}>${needsApproval ? `上程(${approvalM}M)` : '導入'}</button>`;
      }

      return `
        <div class="facility-item">
          <div class="action-row-info">
            <div class="action-row-title">${f.name}</div>
            <p class="action-row-desc">${f.desc}${erPublicNote}</p>
            <div class="action-cost num">初期 ${formatManYen(f.cost)} / 保守 ${formatMan(f.monthlyCost)}/月</div>
          </div>
          ${actionHtml}
        </div>
      `;
    }).join('');

    // 銀行融資 / 地方企業債（民間：銀行格付け連動 / 公立：低利自治体起債）
    const balance = getLoanBalance(state);
    const limit = getLoanLimit(state, proj.bankRating);
    const available = Math.max(0, limit - balance);
    const payment = getMonthlyLoanPayment(state, proj.bankRating);

    document.getElementById('loan-limit-label').textContent = isPublicMode(state)
      ? `起債上限 ${formatMan(limit)}`
      : `格付${proj.bankRating.grade} / 上限 ${formatMan(limit)}`;
    document.getElementById('loan-balance').textContent = formatManYen(balance);
    document.getElementById('loan-monthly').textContent = formatManYen(payment.total);
    document.getElementById('loan-available').textContent = formatManYen(available);

    const annualPct = (payment.monthlyRate * 12 * 100).toFixed(1);
    let stageNote;
    if (state.adminPenaltyActive) {
      stageNote = '行政指導ペナルティ発動中のため、新規借入は停止されています。';
    } else if (isPublicMode(state)) {
      stageNote = `公立病院・地方企業債枠：超低利 年利 ${annualPct}%（36ヶ月元金均等）。自治体信用により民間より低い金利で資金調達できます。`;
    } else if (proj.bankRating.grade === 'D') {
      stageNote = '銀行格付け「D（融資停止）」のため新規借入できません。収支改善と自己資本回復が必要です。';
    } else if (state.turn <= 3) {
      stageNote = `銀行格付け ${proj.bankRating.grade}（${proj.bankRating.label}）／開業初期（1〜3ヶ月目）の審査上限は1,500万円・現在年利 ${annualPct}%。`;
    } else {
      stageNote = `銀行格付け ${proj.bankRating.grade}（${proj.bankRating.label}）／現在年利 ${annualPct}%（36ヶ月元金均等）。利益率と自己資本比率で格付けと上限が変動します。`;
    }
    document.getElementById('loan-terms-caption').textContent = stageNote;

    document.querySelectorAll('[data-loan]').forEach((btn) => {
      const amt = Number(btn.dataset.loan);
      btn.disabled = amt > available || state.isGameOver;
    });
    const btnRepay = document.getElementById('btn-repay-loan');
    btnRepay.disabled = balance <= 0 || state.cash < Math.min(1000, balance) || state.isGameOver;
  }

  function renderFinanceTab(proj) {
    document.getElementById('fin-period-label').textContent = `${formatDateLabel(state.year, state.month)} 見込`;
    const rankInfo = evaluateHospitalRank(state, proj);
    document.getElementById('fin-rank-badge').textContent = `ランク ${rankInfo.rank}（${rankInfo.totalScore}点）`;

    const finEl = document.getElementById('fin-statement');
    const netCfEst = proj.inflow + state.monthlyLoanInflow - (proj.regularOutflow + state.monthlySpotSpend + state.monthlyLoanRepayExtra);

    finEl.innerHTML = `
      <div class="fin-block">
        <div class="fin-block-title">
          <span>損益計算書（P/L・発生ベース）</span>
          <span class="num">2ヶ月後入金分</span>
        </div>
        <table class="fin-table">
          <tbody>
            <tr><td>入院基本診療報酬（${proj.tier.label}）</td><td class="val num">${formatMan(proj.inpatientRevenue)}</td></tr>
            <tr><td>リハビリテーション加算</td><td class="val num">${formatMan(proj.rehabRevenue)}</td></tr>
            <tr><td>設備・施設基準・付帯加算</td><td class="val num">${formatMan(proj.facilityAddonRevenue)}</td></tr>
            ${proj.receiptAiBonus > 0 ? `<tr><td>レセプト点検AI 査定減防止（+3%）</td><td class="val num positive">+${formatMan(proj.receiptAiBonus)}</td></tr>` : ''}
            ${proj.billingLoss > 0 ? `<tr><td>査定・請求漏れロス</td><td class="val num negative">-${formatMan(proj.billingLoss)}</td></tr>` : ''}
            <tr class="total-row"><td>医業収益 計（発生）</td><td class="val num">${formatMan(proj.totalRevenue)}</td></tr>
            <tr><td>人件費（${getTotalStaff(state)}名）</td><td class="val num">-${formatMan(proj.payroll)}</td></tr>
            <tr><td>薬剤・診療材料費（${Math.round(proj.materialRate * 100)}%）</td><td class="val num">-${formatMan(proj.materialCost)}</td></tr>
            <tr><td>病床維持・設備保守・固定費${proj.overheadCost > 0 ? `（管理費${formatMan(proj.overheadCost)}込）` : ''}${proj.publicPolicyCost > 0 ? `（政策義務${formatMan(proj.publicPolicyCost)}込）` : ''}${proj.adminExpenseSaving > 0 ? `（事務長圧縮-${formatMan(proj.adminExpenseSaving)}）` : ''}</td><td class="val num">-${formatMan(proj.bedAndFixedCost)}</td></tr>
            <tr class="total-row">
              <td>営業利益（発生ベース）</td>
              <td class="val num ${proj.operatingProfit >= 0 ? 'positive' : 'negative'}">${formatMan(proj.operatingProfit, true)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="fin-block">
        <div class="fin-block-title">
          <span>キャッシュフロー計算書（C/F・現金ベース）</span>
          <span class="num">当月現金移動</span>
        </div>
        <table class="fin-table">
          <tbody>
            <tr><td>診療報酬入金（2ヶ月前発生分）</td><td class="val num positive">${formatMan(proj.inflow, true)}</td></tr>
            ${state.monthlyLoanInflow > 0 ? `<tr><td>銀行融資による資金調達</td><td class="val num positive">${formatMan(state.monthlyLoanInflow, true)}</td></tr>` : ''}
            <tr><td>定常営業支出（人件・材料・固定）</td><td class="val num">-${formatMan(proj.operatingExpense)}</td></tr>
            <tr><td>借入金 定時返済（元金+利息）</td><td class="val num">-${formatMan(proj.loanPayment.total)}</td></tr>
            <tr><td>当月スポット支出（採用・投資等）</td><td class="val num">-${formatMan(state.monthlySpotSpend + state.monthlyLoanRepayExtra)}</td></tr>
            <tr class="total-row">
              <td>当月 純キャッシュ増減（予測）</td>
              <td class="val num ${netCfEst >= 0 ? 'positive' : 'negative'}">${formatMan(netCfEst, true)}</td>
            </tr>
            <tr><td>売掛金残高（来月＋2ヶ月後入金）</td><td class="val num">${formatMan(state.receivables[1] + proj.totalRevenue)}</td></tr>
            <tr><td>累積営業利益（就任来）</td><td class="val num ${state.cumulativeOperatingProfit >= 0 ? 'positive' : 'negative'}">${formatMan(state.cumulativeOperatingProfit, true)}</td></tr>
            ${
              isPublicMode(state)
                ? `<tr><td>当年度 実質収支（繰入金抜き見込）</td><td class="val num ${proj.projectedFyRealProfit >= 0 ? 'positive' : 'negative'}">${formatMan(proj.projectedFyRealProfit, true)}</td></tr>
                   <tr><td>3月予測 自治体繰入金（基礎＋赤字70%補填）</td><td class="val num positive">+${formatMan(proj.estimatedAnnualSubsidy)}</td></tr>
                   <tr><td>地域信頼度 / 実質黒字達成回数</td><td class="val num">${Math.round(state.publicTrust ?? 50)}pt / ${state.realProfitYears || 0}回</td></tr>`
                : `<tr><td>当年度 累積営業利益 / 特別償却控除</td><td class="val num">${formatMan(proj.projectedFyRealProfit, true)} / 控除${formatMan(state.taxDeductionBonus || 0)}</td></tr>
                   <tr><td>次回予定納税（${proj.nextTaxMonth}月${proj.nextTaxMonth === 9 ? '中間14%' : '確定残額'}）</td><td class="val num warning-text">-${formatMan(proj.estimatedNextTax)}</td></tr>
                   <tr><td>銀行格付け（自己資本比率 ${Math.round(proj.bankRating.equityRatio * 100)}%）</td><td class="val num">${proj.bankRating.grade}（${proj.bankRating.label}）</td></tr>`
            }
          </tbody>
        </table>
      </div>
    `;

    renderCharts();
  }

  function renderCharts() {
    const recent = state.history.slice(-12);
    const wrapCP = document.getElementById('chart-cash-profit');
    const wrapOF = document.getElementById('chart-occ-fatigue');

    if (recent.length < 2) {
      const emptyHtml = '<div class="chart-empty">2ヶ月以上の月次決算データが集まると推移グラフが表示されます。</div>';
      wrapCP.innerHTML = emptyHtml;
      wrapOF.innerHTML = emptyHtml;
      return;
    }

    wrapCP.innerHTML = buildDualSeriesSvg(recent, {
      seriesA: { values: recent.map((r) => r.endCash), color: '#0284c7', unit: '万' },
      seriesB: { values: recent.map((r) => r.operatingProfit), color: '#059669', unit: '万' },
      fixedBounds: null
    });

    wrapOF.innerHTML = buildDualSeriesSvg(recent, {
      seriesA: { values: recent.map((r) => r.occupancy), color: '#0369a1', unit: '%' },
      seriesB: { values: recent.map((r) => r.fatigue), color: '#dc2626', unit: '%' },
      fixedBounds: { min: 0, max: 100 }
    });
  }

  function buildDualSeriesSvg(records, cfg) {
    const w = 380;
    const h = 152;
    const padL = 48;
    const padR = 14;
    const padT = 14;
    const padB = 24;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    const allVals = [...cfg.seriesA.values, ...cfg.seriesB.values, 0];
    let minVal = cfg.fixedBounds ? cfg.fixedBounds.min : Math.min(...allVals);
    let maxVal = cfg.fixedBounds ? cfg.fixedBounds.max : Math.max(...allVals);
    if (maxVal === minVal) {
      maxVal += 100;
      minVal -= 100;
    } else if (!cfg.fixedBounds) {
      const margin = (maxVal - minVal) * 0.12;
      maxVal = Math.ceil((maxVal + margin) / 100) * 100;
      minVal = Math.floor((minVal - margin) / 100) * 100;
    }

    const xOf = (idx) => padL + (idx / (records.length - 1)) * plotW;
    const yOf = (val) => padT + ((maxVal - val) / (maxVal - minVal)) * plotH;
    const fmtY = (val) => {
      const r = Math.round(val);
      const abs = Math.abs(r);
      if (abs >= 10000) {
        const oku = (r / 10000).toFixed(abs >= 100000 ? 0 : 1).replace(/\.0$/, '');
        return `${oku}億`;
      }
      return r.toLocaleString('ja-JP');
    };

    const gridSteps = 4;
    let gridSvg = '';
    for (let i = 0; i <= gridSteps; i++) {
      const v = minVal + ((maxVal - minVal) * i) / gridSteps;
      const y = yOf(v);
      gridSvg += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${w - padR}" y2="${y.toFixed(1)}" stroke="#e2e8f0" stroke-width="1" />`;
      gridSvg += `<text x="${padL - 5}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" font-size="9" fill="#64748b">${fmtY(v)}</text>`;
    }

    // ゼロ基準線
    let zeroLine = '';
    if (minVal < 0 && maxVal > 0) {
      const zy = yOf(0);
      zeroLine = `<line x1="${padL}" y1="${zy.toFixed(1)}" x2="${w - padR}" y2="${zy.toFixed(1)}" stroke="#94a3b8" stroke-width="1.2" stroke-dasharray="3 2" />`;
    }

    const makePath = (vals) =>
      vals.map((v, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(v).toFixed(1)}`).join(' ');

    const pathA = makePath(cfg.seriesA.values);
    const pathB = makePath(cfg.seriesB.values);

    const dotsA = cfg.seriesA.values
      .map((v, i) => `<circle cx="${xOf(i).toFixed(1)}" cy="${yOf(v).toFixed(1)}" r="2.6" fill="${cfg.seriesA.color}" />`)
      .join('');
    const dotsB = cfg.seriesB.values
      .map((v, i) => `<circle cx="${xOf(i).toFixed(1)}" cy="${yOf(v).toFixed(1)}" r="2.6" fill="${cfg.seriesB.color}" />`)
      .join('');

    // X軸ラベル（間引き表示）
    const step = records.length > 7 ? 2 : 1;
    const xLabels = records
      .map((r, i) => {
        if (i % step !== 0 && i !== records.length - 1) return '';
        return `<text x="${xOf(i).toFixed(1)}" y="${h - 6}" text-anchor="middle" font-size="9" fill="#64748b">${r.shortLabel}</text>`;
      })
      .join('');

    return `
      <svg viewBox="0 0 ${w} ${h}" role="img" aria-label="経営推移チャート">
        ${gridSvg}
        ${zeroLine}
        <path d="${pathA}" fill="none" stroke="${cfg.seriesA.color}" stroke-width="2" stroke-linejoin="round" />
        <path d="${pathB}" fill="none" stroke="${cfg.seriesB.color}" stroke-width="2" stroke-linejoin="round" />
        ${dotsA}
        ${dotsB}
        ${xLabels}
      </svg>
    `;
  }

  function renderBottomBar(proj) {
    const btnNext = document.getElementById('btn-next-turn');
    const preview = document.getElementById('btn-next-preview');
    btnNext.disabled = state.isGameOver;
    btnNext.classList.toggle('is-danger', proj.projectedEndCash <= 0);
    preview.textContent = `予測残高 ${formatMan(proj.projectedEndCash)}`;
  }

  // ==========================================================================
  // モーダル表示
  // ==========================================================================
  function openModal({ title, bodyHtml, footerHtml, lockClose = false, footerClass = '', onClose = null }) {
    document.getElementById('modal-title').textContent = title;
    const bodyEl = document.getElementById('modal-body');
    bodyEl.innerHTML = bodyHtml;
    bodyEl.scrollTop = 0;

    const footerEl = document.getElementById('modal-footer');
    footerEl.className = footerClass ? `modal-footer ${footerClass}` : 'modal-footer';
    footerEl.innerHTML = footerHtml;

    const closeX = document.getElementById('modal-close-x');
    closeX.style.display = lockClose ? 'none' : 'inline-flex';
    modalOnClose = onClose;
    document.getElementById('modal-backdrop').classList.remove('hidden');
  }

  function closeModal() {
    document.getElementById('modal-backdrop').classList.add('hidden');
    if (typeof modalOnClose === 'function') {
      const cb = modalOnClose;
      modalOnClose = null;
      cb();
    }
  }

  function showExecutiveAlertQueue(alerts, onDone) {
    if (!Array.isArray(alerts) || alerts.length === 0) {
      if (typeof onDone === 'function') onDone();
      return;
    }
    const [head, ...rest] = alerts;
    const def = EXECUTIVES_DEF[head.execId] || EXECUTIVES_DEF.admin;
    const isRampage = head.kind === 'rampage';
    const ex = ensureExecutivesState(state)[head.execId];
    const effectsHtml = (head.effects || [])
      .map((line) => `<div class="event-item ${isRampage ? 'danger' : 'warn'}">${line}</div>`)
      .join('');

    const bodyHtml = `
      <div class="exec-alert-hero ${isRampage ? 'is-rampage' : ''}">
        <div class="exec-alert-top">
          <div class="exec-alert-title-wrap">
            <span class="exec-icon-box"><svg class="ic ic-xs"><use href="#${def.icon}"></use></svg></span>
            <strong>${head.title}</strong>
          </div>
          <span class="exec-alert-badge">${isRampage ? '暴走発動' : '予兆警告'}</span>
        </div>
        <p class="exec-alert-speech">${head.speech}</p>
        <div class="exec-alert-effects">
          <span class="num" style="font-size:11px;color:#475569;">${def.role}（${def.focus}） // 現在忠誠度：<strong>${ex ? ex.loyalty : 0}</strong> / 100</span>
        </div>
      </div>
      <div>
        <div class="section-heading" style="padding: 0 0 6px;">${isRampage ? '独断実行された影響' : '現在の警告・今後のリスク'}</div>
        <div class="event-card-list">${effectsHtml}</div>
      </div>
    `;

    const nextLabel = rest.length > 0 ? `次の役員報告を確認（残${rest.length}件）` : '確認して経営へ戻る';
    openModal({
      title: isRampage ? `緊急報告：${def.role}の独断暴走` : `役員警告：${def.role}からの異議申立て`,
      bodyHtml,
      footerHtml: `<button type="button" class="btn ${isRampage ? 'btn-danger-sm' : 'btn-primary-sm'}" id="modal-exec-alert-ok">${nextLabel}</button>`,
      lockClose: true
    });

    document.getElementById('modal-exec-alert-ok').addEventListener('click', () => {
      if (rest.length > 0) {
        showExecutiveAlertQueue(rest, onDone);
      } else if (typeof onDone === 'function') {
        onDone();
      } else {
        closeModal();
      }
    });
  }

  function showMonthlyReportModal(record, proj, events, newlyAchieved, decisionResult, triggerMidtermSummary = false, execAlerts = []) {
    const achievedBanner = newlyAchieved
      ? `<div class="victory-banner"><h4>${newlyAchieved.title}</h4><p>${newlyAchieved.desc} 引き続きエンドレスで病院経営を継続できます。</p></div>`
      : '';

    const decisionBanner = decisionResult
      ? `<div class="decision-result-box"><strong>今月の経営決裁（${decisionResult.dept}）：${decisionResult.choiceLabel}</strong><span>${decisionResult.summaryText}</span></div>`
      : '';

    const eventsHtml =
      events.length > 0
        ? `<div class="event-card-list">${events
            .map((ev) => `<div class="event-item ${ev.type}">${ev.text}</div>`)
            .join('')}</div>`
        : '<div class="event-item">今月の重大なインシデント・突発離職は発生しませんでした。</div>';

    const bodyHtml = `
      ${achievedBanner}
      ${decisionBanner}
      <div class="report-hero">
        <div class="report-hero-box">
          <span>当月営業利益（発生）</span>
          <strong class="num ${record.operatingProfit >= 0 ? 'positive' : 'negative'}">${formatManYen(record.operatingProfit, true)}</strong>
        </div>
        <div class="report-hero-box">
          <span>月末手元現金</span>
          <strong class="num ${record.endCash < 800 ? 'warning-text' : ''}">${formatManYen(record.endCash)}</strong>
        </div>
      </div>

      <div class="fin-block">
        <div class="fin-block-title">
          <span>${record.label} 決算サマリー</span>
          <span class="num">${record.tierLabel} / 稼働 ${record.occupancy}%</span>
        </div>
        <table class="fin-table">
          <tbody>
            <tr><td>今月入金（2ヶ月前診療報酬）</td><td class="val num positive">${formatMan(record.inflow, true)}</td></tr>
            <tr><td>当月総キャッシュアウト</td><td class="val num negative">-${formatMan(record.outflow)}</td></tr>
            <tr class="total-row">
              <td>純キャッシュ増減</td>
              <td class="val num ${record.netCashChange >= 0 ? 'positive' : 'negative'}">${formatMan(record.netCashChange, true)}</td>
            </tr>
            <tr><td>当月確定収益（2ヶ月後入金予定）</td><td class="val num">${formatMan(record.revenue)}</td></tr>
            <tr><td>平均在院日数 / 単価係数</td><td class="val num">${record.alos.toFixed(1)}日 / ${proj.alosUnitMod.toFixed(2)}x</td></tr>
            <tr><td>月末疲労度 / 医療の質</td><td class="val num">${record.fatigue}% / ${record.quality}</td></tr>
          </tbody>
        </table>
      </div>

      <div>
        <div class="section-heading" style="padding: 0 0 6px;">決算後イベント・リスク判定</div>
        ${eventsHtml}
      </div>
    `;

    const hasExecAlerts = Array.isArray(execAlerts) && execAlerts.length > 0;
    const footerBtnText = hasExecAlerts
      ? `役員からの重要報告を確認（${execAlerts.length}件）`
      : triggerMidtermSummary
        ? '36ヶ月 中期決算・総合評価を見る'
        : '翌月の経営へ進む';
    openModal({
      title: `${record.label} 月次決算レポート`,
      bodyHtml,
      footerHtml: `<button type="button" class="btn btn-primary-sm" id="modal-ok-btn">${footerBtnText}</button>`,
      lockClose: hasExecAlerts
    });

    document.getElementById('modal-ok-btn').addEventListener('click', () => {
      const proceedAfterAlerts = () => {
        if (triggerMidtermSummary) {
          showChronicleSummaryModal('36ヶ月 中期決算・総合経営総括');
        } else {
          closeModal();
        }
      };
      if (hasExecAlerts) {
        showExecutiveAlertQueue(execAlerts, proceedAfterAlerts);
      } else {
        proceedAfterAlerts();
      }
    });
  }

  function showStagePromotionModal(stageNum) {
    const info = HOSPITAL_STAGES[stageNum];
    const isS2 = stageNum === 2;
    const unlocksHtml = isS2
      ? `
        <div class="briefing-point-box">
          <div class="briefing-point-title"><span>新病棟建設（+50床 一括増床）</span><span class="num">8,500万円</span></div>
          <p class="briefing-point-desc">10床単位に加え、50床ブロックの大型増床が可能になりました。</p>
        </div>
        <div class="briefing-point-box">
          <div class="briefing-point-title"><span>一括採用UI ＆ 地域医療支援病院加算</span><span>+5 / +10 / 自動補充</span></div>
          <p class="briefing-point-desc">人事タブで複数名の同時採用と7対1安全枠補充が解放され、広域医療圏からの集患（需要パイ×1.65）が始まります。</p>
        </div>
        <div class="briefing-point-box is-warn">
          <div class="briefing-point-title"><span>新たな課題：組織ガバナンス（縦割り摩擦）</span><span>投資タブ解放</span></div>
          <p class="briefing-point-desc">100床超の組織肥大化により部門間摩擦が発生します。組織マネジメント施策で統治してください。</p>
        </div>
      `
      : `
        <div class="briefing-point-box">
          <div class="briefing-point-title"><span>救命救急センター開設（三次救急・ICU）</span><span class="num">1億5,000万円</span></div>
          <p class="briefing-point-desc">地域最後の砦となる高度救命体制。固定救命加算+1,400万＆重症加算で圧倒的収益を生みます。</p>
        </div>
        <div class="briefing-point-box">
          <div class="briefing-point-title"><span>周辺病院 M&A 統合（+100床）</span><span class="num">1億8,000万円</span></div>
          <p class="briefing-point-desc">近隣中小病院を統合し、病床+100床・職員48名・地域需要パイを一挙に獲得します（6ヶ月PMI負荷あり）。</p>
        </div>
        <div class="briefing-point-box">
          <div class="briefing-point-title"><span>広域基幹病院スケール ＆ 500床制覇へ</span><span>需要パイ ×2.80</span></div>
          <p class="briefing-point-desc">スター医師在籍枠も最大6〜7名へ拡大。500床の巨大基幹病院完成を目指してください。</p>
        </div>
      `;

    const bodyHtml = `
      <div class="briefing-header-card">
        <div class="briefing-emblem"><svg class="ic"><use href="#ic-flag"></use></svg></div>
        <div>
          <div class="briefing-heading-kicker">HOSPITAL STAGE PROMOTION</div>
          <h4 class="briefing-heading-title">${info.label}「${info.name}」へ昇格</h4>
        </div>
      </div>
      <p class="briefing-lead">病床数が ${state.beds}床 に到達し、当院の格付けが進化しました。大病院フェーズの新たな権限と経営課題が解放されます。</p>
      <div class="briefing-points">${unlocksHtml}</div>
    `;

    openModal({
      title: `${info.label} 昇格記念通知`,
      bodyHtml,
      footerHtml: `<button type="button" class="btn btn-primary-sm" id="modal-stage-ok">経営へ戻る</button>`
    });
    document.getElementById('modal-stage-ok').addEventListener('click', closeModal);
  }

  function showChronicleSummaryModal(customTitle = '病院沿革・総合経営総括') {
    const proj = calculateMonthProjection(state);
    const rankInfo = evaluateHospitalRank(state, proj);
    const chronicle = Array.isArray(state.chronicle) ? state.chronicle : [];
    const timelineHtml = chronicle
      .slice()
      .reverse()
      .map(
        (ev) => `
        <div class="chronicle-node ${ev.major ? 'is-major' : ''}">
          <div class="chronicle-node-head">
            <span class="chronicle-date num">${ev.dateLabel}（${ev.turn}ヶ月目）</span>
            <span class="chronicle-tag">${ev.tag}</span>
          </div>
          <div class="chronicle-title">${ev.title}</div>
          <div class="chronicle-detail">${ev.detail}</div>
        </div>`
      )
      .join('');

    const modeTagLabel = isPublicMode(state)
      ? (state.publicIndepCorp ? '自治体立・公立（独法化済）' : '自治体立・公立病院')
      : '民間医療法人';
    const modeSubMetric = isPublicMode(state)
      ? `実質黒字 ${state.realProfitYears || 0}年達成 / 信頼度 ${Math.round(state.publicTrust || 60)}pt`
      : `銀行格付 ${proj.bankRating.grade} / スター医師 ${(state.starDoctors || []).length}名`;

    const bodyHtml = `
      <div class="rank-hero-card">
        <div class="rank-emblem rank-${rankInfo.rank}">
          <span class="rank-emblem-letter num">${rankInfo.rank}</span>
          <span class="rank-emblem-sub">RANK</span>
        </div>
        <div class="rank-hero-info">
          <div class="rank-kicker">${modeTagLabel} / ${proj.region.name} / ${proj.stageInfo.name}</div>
          <h4 class="rank-title">${rankInfo.label}</h4>
          <div class="rank-score-line num">総合評価スコア：<strong>${rankInfo.totalScore} / 100点</strong>（規模${rankInfo.breakdown.bedScore}・財務${rankInfo.breakdown.financeScore}・信頼${rankInfo.breakdown.brandScore}・体制${rankInfo.breakdown.orgScore}）</div>
        </div>
      </div>

      <div class="summary-stat-grid">
        <div class="summary-stat-box">
          <span>病床数 / 看護基準</span>
          <strong class="num">${state.beds}床 / ${proj.tier.label}</strong>
          <small>${proj.stageInfo.label}（${state.turn}ヶ月目）</small>
        </div>
        <div class="summary-stat-box">
          <span>累計治療・救命患者数</span>
          <strong class="num">${(state.totalPatientsTreated || 0).toLocaleString('ja-JP')}名</strong>
          <small class="num">地域支持率 ${proj.regionalSupport}% / 質 ${proj.effectiveQuality}</small>
        </div>
        <div class="summary-stat-box">
          <span>手元現金（キャッシュ）</span>
          <strong class="num">${formatManYen(state.cash)}</strong>
          <small class="num">売掛金 ${formatMan(state.receivables[0] + state.receivables[1])}</small>
        </div>
        <div class="summary-stat-box">
          <span>累積営業利益（就任来）</span>
          <strong class="num ${state.cumulativeOperatingProfit >= 0 ? 'positive' : 'negative'}">${formatManYen(state.cumulativeOperatingProfit, true)}</strong>
          <small class="num">${modeSubMetric}</small>
        </div>
      </div>

      <div>
        <div class="section-heading" style="padding: 0 0 6px;">病院沿革（ヒストリー年表・最新順）</div>
        <div class="chronicle-timeline">${timelineHtml || '<div class="star-empty">沿革記録はまだありません。</div>'}</div>
      </div>
    `;

    openModal({
      title: customTitle,
      bodyHtml,
      footerHtml: `<button type="button" class="btn btn-primary-sm" id="modal-chronicle-close">経営を続ける</button>`
    });
    document.getElementById('modal-chronicle-close').addEventListener('click', closeModal);
  }

  function showGameOverModal(info, events) {
    const title = info.isAssemblyDismissal
      ? '院長解任：議会不信任決議'
      : info.isKurojiTosan
        ? '経営破綻：黒字倒産'
        : '経営破綻：資金ショート';
    const bannerBody = info.isAssemblyDismissal
      ? `${info.label}の時点で議会・市民からの地域信頼度が <strong>${info.publicTrust}pt（20pt以下）</strong> へ低下し、市議会の不信任決議により病院事業管理者を解任されました。`
      : info.isKurojiTosan
        ? `累積営業利益は <strong>${formatManYen(info.cumulativeProfit, true)}</strong>（当月営業利益 ${formatManYen(info.lastOperatingProfit, true)}）の黒字であり、未回収の診療報酬（売掛金）が <strong>${formatManYen(info.receivablesTotal)}</strong> 残っていましたが、2ヶ月遅れ入金を待てずに手元現金が尽きました。`
        : `${info.label}の決算において手元現金が ${formatManYen(info.endCash)} となり、給与・仕入の支払いが不能になりました。`;

    const eventsHtml =
      events.length > 0
        ? `<div class="event-card-list">${events
            .map((ev) => `<div class="event-item ${ev.type}">${ev.text}</div>`)
            .join('')}</div>`
        : '';

    const bodyHtml = `
      <div class="gameover-banner">
        <h4>${title}</h4>
        <p>${bannerBody}</p>
      </div>
      ${eventsHtml}
      <div class="fin-block">
        <div class="fin-block-title"><span>最終経営リザルト</span></div>
        <table class="fin-table">
          <tbody>
            <tr><td>存続期間</td><td class="val num">${info.turn}ヶ月（${info.label}まで）</td></tr>
            <tr><td>最終病床数 / 看護基準</td><td class="val num">${info.beds}床 / ${info.tierLabel}</td></tr>
            <tr><td>最終現金残高</td><td class="val num negative">${formatManYen(info.endCash)}</td></tr>
            <tr><td>未回収売掛金（2ヶ月分）</td><td class="val num">${formatManYen(info.receivablesTotal)}</td></tr>
            <tr><td>累積営業利益</td><td class="val num ${info.cumulativeProfit >= 0 ? 'positive' : 'negative'}">${formatManYen(info.cumulativeProfit, true)}</td></tr>
          </tbody>
        </table>
      </div>
    `;

    openModal({
      title,
      bodyHtml,
      footerHtml: `<button type="button" class="btn btn-primary-sm" id="modal-restart-btn">新しい病院で再挑戦する</button>`,
      lockClose: true
    });

    document.getElementById('modal-restart-btn').addEventListener('click', () => {
      resetGame({ showBriefing: true });
    });
  }

  // ==========================================================================
  // 前任院長からの経営引き継ぎブリーフィング（全4ステップ）
  // ==========================================================================
  const BRIEFING_SLIDES = [
    {
      docCode: 'DOC-HOSP-01 // 院長引き継ぎ資料',
      kicker: 'SECTION 01 / 現状と経営目標',
      title: '1/4【就任と使命】',
      icon: 'ic-building',
      emblemClass: '',
      lead: '新任院長へのご就任、感謝申し上げます。当院は病床数50床・看護基準「10対1」の地域急性期病院です。手元現金2,000万円と前2ヶ月分の売掛金を引き継ぎ、今月から新体制を始動します。',
      contentHtml: `
        <div class="briefing-kpi-pair">
          <div class="briefing-kpi-card">
            <span>初期病床 / 施設基準</span>
            <strong class="num">50床 / 10対1</strong>
            <small class="num">スタッフ計 34名体制</small>
          </div>
          <div class="briefing-kpi-card">
            <span>初期手元現金</span>
            <strong class="num">2,000万円</strong>
            <small class="num">引継売掛 7,800万円</small>
          </div>
        </div>
        <div class="briefing-points">
          <div class="briefing-point-box">
            <div class="briefing-point-title">
              <span>経営目標A：36ヶ月間の安定経営</span>
              <span class="num">3年間生存</span>
            </div>
            <p class="briefing-point-desc">1ターン＝1ヶ月で進行します。月末現金が0円以下（資金ショート）にならずに36ヶ月を乗り切ることが第一の使命です。</p>
          </div>
          <div class="briefing-point-box">
            <div class="briefing-point-title">
              <span>経営目標B：地域中核・名門急性期病院</span>
              <span class="num">100床・7対1・質80</span>
            </div>
            <p class="briefing-point-desc">病床数100床以上、最上位基準「7対1」、医療の質80以上のすべてを達成し、地域を代表する病院へ成長させてください。</p>
          </div>
        </div>
      `
    },
    {
      docCode: 'DOC-HOSP-02 // 資金繰り重要事項',
      kicker: 'SECTION 02 / 診療報酬と売掛金',
      title: '2/4【キャッシュフローの罠】',
      icon: 'ic-wallet',
      emblemClass: 'is-danger',
      lead: '病院経営で最も警戒すべきは「黒字倒産」です。当月稼いだ診療報酬が現金として入金されるのは2ヶ月後（売掛金）になります。',
      contentHtml: `
        <div class="briefing-flow">
          <div class="briefing-flow-node">
            <span>今月の診療報酬</span>
            <strong class="num">2ヶ月後に入金</strong>
          </div>
          <div class="briefing-flow-arrow">
            <svg class="ic ic-sm"><use href="#ic-arrow-right"></use></svg>
          </div>
          <div class="briefing-flow-node">
            <span>人件・材料・採用費</span>
            <strong class="num negative">当月に即時支出</strong>
          </div>
        </div>
        <div class="briefing-points">
          <div class="briefing-point-box is-danger">
            <div class="briefing-point-title">
              <span>黒字倒産に要注意</span>
              <span class="num">現金 ≦ 0円で破綻</span>
            </div>
            <p class="briefing-point-desc">看護師の大量採用や増床・設備投資を急ぐと、利益は大幅黒字見込みでも2ヶ月後の入金を待てずに手元現金が尽きます。</p>
          </div>
          <div class="briefing-point-box">
            <div class="briefing-point-title">
              <span>対策：キャッシュ予報と銀行融資</span>
              <span>ホーム / 投資・融資</span>
            </div>
            <p class="briefing-point-desc">毎ターン「当月キャッシュフロー予報」で月末予測残高を確認し、拡大時のつなぎ資金には「銀行融資（年利4.5%〜）」を計画的に活用してください。</p>
          </div>
        </div>
      `
    },
    {
      docCode: 'DOC-HOSP-03 // 収益構造と施設基準',
      kicker: 'SECTION 03 / 診療単価の引き上げ',
      title: '3/4【収益のメカニズム】',
      icon: 'ic-shield',
      emblemClass: '',
      lead: '急性期病院の収益力を大きく伸ばす鍵は、上位の看護配置基準（10対1→7対1）の取得と、平均在院日数の短縮にあります。',
      contentHtml: `
        <div class="briefing-kpi-pair">
          <div class="briefing-kpi-card">
            <span>看護基準 10対1 → 7対1</span>
            <strong class="num positive">3.2万 → 3.75万/日</strong>
            <small class="num">在院16日以内・翌月適用</small>
          </div>
          <div class="briefing-kpi-card">
            <span>在院日数の短縮効果</span>
            <strong class="num">単価係数 最大1.22x</strong>
            <small>PT/OT/ST・退院支援が鍵</small>
          </div>
        </div>
        <div class="briefing-points">
          <div class="briefing-point-box">
            <div class="briefing-point-title">
              <span>コメディカル（PT/OT/ST）と退院支援</span>
              <span>回転率＋加算</span>
            </div>
            <p class="briefing-point-desc">セラピスト増員や地域連携室で平均在院日数が短縮すると、1日単価の上昇とリハビリ加算の双方で収益が伸びます。</p>
          </div>
          <div class="briefing-point-box is-warn">
            <div class="briefing-point-title">
              <span>注意：稼働率の上げすぎによる基準割れ</span>
              <span>人事シミュレーター確認</span>
            </div>
            <p class="briefing-point-desc">平均入院患者数が増えるほど必要常勤看護師数も増加します。無理に満床近くまで受け入れると看護基準を割り込み、単価が急落します。</p>
          </div>
        </div>
      `
    },
    {
      docCode: 'DOC-HOSP-04 // 医療安全と現場負荷',
      kicker: 'SECTION 04 / 疲労度とリスク管理',
      title: '4/4【現場のマネジメント】',
      icon: 'ic-activity',
      emblemClass: 'is-warn',
      lead: '収益を追うあまり現場へ過度な負担をかけると、スタッフの疲労度が蓄積し、病院経営を揺るがす連鎖リスクを引き起こします。',
      contentHtml: `
        <div class="briefing-points">
          <div class="briefing-point-box is-danger">
            <div class="briefing-point-title">
              <span>疲労度 70%以上は危険水準</span>
              <span class="num">決算後にリスク判定</span>
            </div>
            <p class="briefing-point-desc">月末決算の後に突発離職や医療事故が発生します。特に看護師の離職は翌月の施設基準割れに直結し、医療事故は高額賠償と信用低下を招きます。</p>
          </div>
          <div class="briefing-point-box">
            <div class="briefing-point-title">
              <span>現場を守る3つの手段</span>
              <span>ホーム / 投資・融資</span>
            </div>
            <p class="briefing-point-desc">「患者受入方針」をゆとり・標準へ切り替えて負荷を逃がすほか、月1回の「スタッフ慰労・福利厚生（疲労-18pt）」や「電子カルテ・業務DX」の導入が有効です。</p>
          </div>
        </div>
        <div class="briefing-signoff">引き継ぎ事項は以上です。健闘を祈ります。 ── 前任院長</div>
      `
    }
  ];

  function markBriefingSeen() {
    if (!state.briefingSeen) {
      state.briefingSeen = true;
      saveState();
    }
  }

  function showBriefingModal(stepIdx = 0) {
    const total = BRIEFING_SLIDES.length;
    const idx = clamp(stepIdx, 0, total - 1);
    const slide = BRIEFING_SLIDES[idx];
    const isFirst = idx === 0;
    const isLast = idx === total - 1;

    const segsHtml = BRIEFING_SLIDES.map((_, i) => {
      const cls = i < idx ? 'is-done' : i === idx ? 'is-current' : '';
      return `<div class="briefing-seg ${cls}"></div>`;
    }).join('');

    const bodyHtml = `
      <div class="briefing-meta-row">
        <span class="briefing-doc-code">${slide.docCode}</span>
        <span class="briefing-step-count num">STEP ${idx + 1} / ${total}</span>
      </div>
      <div class="briefing-progress" aria-hidden="true">${segsHtml}</div>
      <div class="briefing-header-card">
        <div class="briefing-emblem ${slide.emblemClass}">
          <svg class="ic"><use href="#${slide.icon}"></use></svg>
        </div>
        <div>
          <div class="briefing-heading-kicker">${slide.kicker}</div>
          <h4 class="briefing-heading-title">${slide.title}</h4>
        </div>
      </div>
      <p class="briefing-lead">${slide.lead}</p>
      ${slide.contentHtml}
    `;

    const startLabel = state.turn === 1 && state.history.length === 0 ? '経営を開始する' : '経営へ戻る';
    const leftBtnHtml = isFirst
      ? `<button type="button" class="btn btn-subtle" id="briefing-skip-btn">スキップ</button>`
      : `<button type="button" class="btn btn-outline" id="briefing-prev-btn"><svg class="ic ic-xs"><use href="#ic-arrow-left"></use></svg><span>戻る</span></button>`;

    const rightBtnHtml = isLast
      ? `<button type="button" class="btn btn-primary-sm" id="briefing-start-btn"><svg class="ic ic-xs"><use href="#ic-check"></use></svg><span>${startLabel}</span></button>`
      : `<button type="button" class="btn btn-primary-sm" id="briefing-next-btn"><span>次へ（${idx + 2}/${total}）</span><svg class="ic ic-xs"><use href="#ic-arrow-right"></use></svg></button>`;

    const skipRowHtml = !isFirst && !isLast
      ? `<div class="briefing-skip-row"><button type="button" class="btn-skip-text" id="briefing-skip-btn">引き継ぎをスキップ</button></div>`
      : '';

    const footerHtml = `
      <div class="briefing-footer-main">
        ${leftBtnHtml}
        ${rightBtnHtml}
      </div>
      ${skipRowHtml}
    `;

    openModal({
      title: '前任院長からの経営引き継ぎ',
      bodyHtml,
      footerHtml,
      footerClass: 'is-briefing',
      onClose: markBriefingSeen
    });

    const btnPrev = document.getElementById('briefing-prev-btn');
    const btnNext = document.getElementById('briefing-next-btn');
    const btnSkip = document.getElementById('briefing-skip-btn');
    const btnStart = document.getElementById('briefing-start-btn');

    if (btnPrev) btnPrev.addEventListener('click', () => showBriefingModal(idx - 1));
    if (btnNext) btnNext.addEventListener('click', () => showBriefingModal(idx + 1));
    if (btnSkip) btnSkip.addEventListener('click', closeModal);
    if (btnStart) btnStart.addEventListener('click', closeModal);
  }

  function showResetConfirmModal() {
    openModal({
      title: 'データの初期化',
      bodyHtml: '<p style="margin:0;">現在の経営データをすべて削除し、1年目 4月（50床）からやり直します。よろしいですか？</p>',
      footerHtml: `
        <button type="button" class="btn btn-outline" id="modal-reset-cancel">キャンセル</button>
        <button type="button" class="btn btn-danger-outline" id="modal-reset-confirm">初期化する</button>
      `
    });
    document.getElementById('modal-reset-cancel').addEventListener('click', closeModal);
    document.getElementById('modal-reset-confirm').addEventListener('click', () => {
      resetGame({ showBriefing: true });
      showToast('経営データを初期化しました');
    });
  }

  function showToast(message, isDanger = false) {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast ${isDanger ? 'danger' : ''}`;
    toast.textContent = message;
    container.appendChild(toast);
    setTimeout(() => {
      toast.remove();
    }, 2400);
  }

  // ==========================================================================
  // 保存・読込・リセット
  // ==========================================================================
  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) {
      // プライベートブラウジング等の容量制限時は無視
    }
  }

  // ==========================================================================
  // 開設主体モード選択モーダル・医療圏選択モーダル・競合マップモーダル
  // ==========================================================================
  function showModeSelectModal({ nextShowBriefing = false } = {}) {
    const cardsHtml = Object.values(HOSPITAL_MODES)
      .map((m) => {
        const bulletsHtml = (m.tags || [])
          .map((b) => `<span class="effect-pill ${b.type}">${b.text}</span>`)
          .join('');
        return `
          <button type="button" class="mode-select-card ${m.id === 'public' ? 'is-public' : ''}" data-select-mode="${m.id}">
            <div class="region-select-head">
              <div>
                <div class="region-select-name">${m.name}</div>
                <div style="font-size:11px;font-weight:600;color:#64748b;margin-top:2px;">${m.roleTitle}</div>
              </div>
              <span class="region-diff-badge ${m.diffClass}">${m.difficulty}</span>
            </div>
            <p class="region-select-desc">${m.desc}</p>
            <div class="decision-tags">${bulletsHtml}</div>
          </button>
        `;
      })
      .join('');

    const bodyHtml = `
      <p class="help-caption" style="margin-bottom:4px;">病院の開設主体（経営モード）を選択してください。モードにより税務・補助金・採用や投資の意思決定スピードが大きく異なります。</p>
      <div class="mode-select-list" id="mode-select-list">${cardsHtml}</div>
    `;

    openModal({
      title: '開設主体（経営モード）の選択',
      bodyHtml,
      footerHtml: `<span style="font-size:11px;color:#64748b;width:100%;text-align:center;">モード選択後、立地する医療圏を選択します</span>`,
      lockClose: true
    });

    document.getElementById('mode-select-list').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-select-mode]');
      if (!btn) return;
      const modeId = btn.dataset.selectMode === 'public' ? 'public' : 'private';
      state = createInitialState('suburb_aging', false, modeId, true);
      convertSourceUnit = 'general';
      activeStaffSubTab = 'general';
      advisorViewMode = 'auto';
      simParams.initialized = false;
      saveState();
      renderAll();
      showRegionSelectModal({ nextShowBriefing });
    });
  }

  function showRegionSelectModal({ nextShowBriefing = false } = {}) {
    const cardsHtml = Object.values(REGIONS)
      .map((reg) => {
        const domHtml = WARD_UNIT_ORDER.map((id) => {
          const d = reg.domains[id];
          const comp = getCompetitionLabel(d.competition);
          return `<div class="region-mini-dom num"><span>${WARD_UNITS[id].shortName}</span><span class="unit-comp-badge ${comp.cls}">${d.potentialPatients}床 / ${comp.text.replace('（空白）', '')}</span></div>`;
        }).join('');

        return `
          <button type="button" class="region-select-card" data-select-region="${reg.id}">
            <div class="region-select-head">
              <span class="region-select-name">${reg.name}</span>
              <span class="region-diff-badge ${reg.diffClass}">${reg.difficulty}</span>
            </div>
            <p class="region-select-desc">${reg.summary}</p>
            <div class="region-mini-domains">${domHtml}</div>
          </button>
        `;
      })
      .join('');

    const bodyHtml = `
      <p class="help-caption" style="margin-bottom:4px;">就任する病院の立地（二次医療圏）を選択してください。医療圏ごとに4診療領域の需要規模と競合の強さが異なります。</p>
      <div class="region-select-list" id="region-select-list">${cardsHtml}</div>
    `;

    openModal({
      title: '医療圏（立地エリア）の選択',
      bodyHtml,
      footerHtml: `<button type="button" class="btn btn-outline" id="btn-random-region">ランダムに医療圏を決定</button>`,
      lockClose: true
    });

    const finalizeRegion = (regId) => {
      const reg = REGIONS[regId] || REGIONS.suburb_aging;
      const pubMode = isPublicMode(state);
      state.regionId = reg.id;
      state.regionSelected = true;
      state.modeSelected = true;
      state.logs = [
        {
          monthLabel: '1年目 4月',
          type: 'info',
          text: pubMode
            ? `「${reg.name}」の自治体立・公立病院（50床・二次救急保有）の事業管理者に就任しました。公募・議会承認ラグと割高な人件費を乗り越え、繰入金に頼らない実質黒字を目指してください。`
            : `「${reg.name}」の民間医療法人（50床・10対1）の理事長に就任しました。スピード経営と3月法人税・銀行格付けを見据え、地域を代表する病院へ成長させてください。`
        }
      ];
      state.chronicle = [
        {
          turn: 1,
          dateLabel: '1年目 4月',
          tag: '就任',
          title: pubMode
            ? `${reg.name}・公立病院 事業管理者就任（50床）`
            : `${reg.name}・民間医療法人 理事長就任（50床）`,
          detail: pubMode
            ? '二次救急体制保有・手元現金2,500万円で自治体立病院の経営を引き継ぎました。'
            : '看護基準10対1・手元現金2,000万円で地域急性期病院の経営を引き継ぎました。',
          major: true
        }
      ];
      saveState();
      renderAll();
      if (nextShowBriefing && !state.briefingSeen) {
        showBriefingModal(0);
      } else {
        closeModal();
      }
      showToast(`${HOSPITAL_MODES[state.hospitalMode].shortLabel}・${reg.name}で経営開始`);
    };

    document.getElementById('region-select-list').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-select-region]');
      if (!btn) return;
      finalizeRegion(btn.dataset.selectRegion);
    });

    document.getElementById('btn-random-region').addEventListener('click', () => {
      const keys = Object.keys(REGIONS);
      const picked = keys[Math.floor(Math.random() * keys.length)];
      finalizeRegion(picked);
    });
  }

  function showRegionMapModal() {
    const proj = calculateMonthProjection(state);
    const reg = proj.region;
    const rowsHtml = WARD_UNIT_ORDER.map((id) => {
      const ds = proj.domainStats[id];
      const uDef = WARD_UNITS[id];
      const comp = getCompetitionLabel(ds.competition);
      const transferNote = id === 'community' && ds.internalTransfer > 0 ? `（うち院内転棟 +${ds.internalTransfer}人）` : '';
      return `
        <div class="region-map-row">
          <div class="region-map-row-head">
            <span>${uDef.name}</span>
            <span class="unit-comp-badge ${comp.cls}">${comp.text}</span>
          </div>
          <div class="region-map-metrics num">
            <div><span>地域潜在需要</span><strong>${ds.potentialPatients}床相当</strong></div>
            <div><span>当院の獲得上限</span><strong>${ds.maxPatients}人</strong></div>
            <div><span>当院配置 / 稼働</span><strong>${ds.beds}床 / ${ds.units > 0 ? Math.round(ds.actualRate * 100) + '%' : '未配置'}</strong></div>
          </div>
          ${transferNote ? `<div style="font-size:10.5px;color:#0369a1;margin-top:4px;" class="num">${transferNote}</div>` : ''}
        </div>
      `;
    }).join('');

    const bodyHtml = `
      <div class="decision-header-box">
        <div class="decision-header-top">
          <svg class="ic ic-xs"><use href="#ic-map"></use></svg>
          <span>二次医療圏 競合分析（${reg.difficulty}）</span>
        </div>
        <h4 class="decision-title">${reg.name}</h4>
        <p class="decision-desc">${reg.summary}</p>
      </div>
      <div class="decision-cash-line">
        <span>当院の地域支持率 / 医療圏シェア</span>
        <strong class="num">${proj.regionalSupport}% / ${proj.regionSharePct}%</strong>
      </div>
      <div class="region-map-table">${rowsHtml}</div>
      <p class="help-caption" style="margin:0;">同じ領域の病床だけを増やすと「当院の獲得上限」に達して空きベッドが増えます。「投資・融資」タブから競合の弱い領域へ10床単位で転換するのが有効です。</p>
    `;

    openModal({
      title: '医療圏 競合マップ',
      bodyHtml,
      footerHtml: `<button type="button" class="btn btn-primary-sm" id="modal-region-close">閉じる</button>`
    });
    document.getElementById('modal-region-close').addEventListener('click', closeModal);
  }

  function showMigrationNoticeModal() {
    const bodyHtml = `
      <div class="decision-result-box">
        <strong>STEP 2（医療圏・病棟ユニット・バランス改定）を適用しました</strong>
        <span>既存のセーブデータは安全に引き継がれています（初期医療圏：郊外ベッドタウン／既存病床は一般急性期ユニットとして編成済み）。</span>
      </div>
      <p style="margin:0;font-size:12.5px;color:#475569;line-height:1.55;">
        このまま既存の経営データで続行することも、新しい4種類の医療圏を選んで1年目4月から新規スタートすることも可能です。
      </p>
    `;
    openModal({
      title: 'アップデート移行のお知らせ',
      bodyHtml,
      footerHtml: `
        <button type="button" class="btn btn-outline" id="modal-mig-reset">医療圏を選び直す</button>
        <button type="button" class="btn btn-primary-sm" id="modal-mig-continue">既存データで続行</button>
      `
    });
    document.getElementById('modal-mig-continue').addEventListener('click', () => {
      state.schemaVersion = SCHEMA_VERSION;
      saveState();
      closeModal();
    });
    document.getElementById('modal-mig-reset').addEventListener('click', () => {
      resetGame({ showBriefing: true });
    });
  }

  function toFiniteNum(val, fallback) {
    const n = Number(val);
    return Number.isFinite(n) ? n : fallback;
  }

  function sanitizeState(rawParsed) {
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

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createInitialState();
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || typeof parsed.beds !== 'number' || !parsed.staff) {
        return createInitialState();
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
      if (isLegacy && (merged.turn > 1 || merged.history.length > 0)) {
        needsMigrationNotice = true;
      }
      return merged;
    } catch (e) {
      return createInitialState();
    }
  }

  function resetGame({ showBriefing = false } = {}) {
    state = createInitialState('suburb_aging', false, 'private', false);
    convertSourceUnit = 'general';
    activeStaffSubTab = 'general';
    advisorViewMode = 'auto';
    simParams.initialized = false;
    saveState();
    switchTab('home');
    renderAll();
    showModeSelectModal({ nextShowBriefing: showBriefing });
  }

  // ==========================================================================
  // タブ切替＆イベントリスナー初期化
  // ==========================================================================
  function switchTab(tabName) {
    activeTab = tabName;
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.dataset.tab === tabName);
    });
    document.querySelectorAll('.nav-item').forEach((item) => {
      item.classList.toggle('active', item.dataset.tab === tabName);
    });
    document.getElementById('main-content').scrollTop = 0;
  }

  function bindEvents() {
    // ボトムナビゲーション
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // 受入方針切替
    document.getElementById('policy-selector').addEventListener('click', (e) => {
      const btn = e.target.closest('.policy-btn');
      if (!btn) return;
      setPolicy(btn.dataset.policy);
    });

    // 実践的・看護配置＆増床シミュレーター操作（実データ非破壊・即時再計算）
    document.getElementById('sim-beds-slider').addEventListener('input', (e) => {
      simParams.targetBeds = clamp(Math.round(Number(e.target.value) / 10) * 10, state.beds, MAX_BEDS);
      simParams.initialized = true;
      renderNursingSimulator(calculateMonthProjection(state));
    });
    document.getElementById('sim-bed-quick-btns').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-sim-beds]');
      if (!btn || btn.disabled) return;
      const proj = calculateMonthProjection(state);
      const act = btn.dataset.simBeds;
      if (act === 'reset') {
        syncSimParamsWithState(proj, true);
      } else {
        const delta = Number(act) || 0;
        simParams.targetBeds = clamp(simParams.targetBeds + delta, state.beds, MAX_BEDS);
        simParams.initialized = true;
      }
      renderNursingSimulator(proj);
    });
    document.getElementById('sim-occ-btns').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-sim-occ]');
      if (!btn) return;
      simParams.targetOccRate = Number(btn.dataset.simOcc) || 0.80;
      simParams.initialized = true;
      renderNursingSimulator(calculateMonthProjection(state));
    });
    document.getElementById('sim-tier-btns').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-sim-tier]');
      if (!btn) return;
      simParams.targetTierId = btn.dataset.simTier || '7';
      simParams.initialized = true;
      renderNursingSimulator(calculateMonthProjection(state));
    });

    // 人事サブタブ切替＆採用・退職・スター医師アクション（イベント委譲）
    document.getElementById('staff-sub-tabs').addEventListener('click', (e) => {
      const btn = e.target.closest('.sub-tab-btn');
      if (!btn) return;
      activeStaffSubTab = btn.dataset.subtab;
      renderStarDoctorsSubTab(calculateMonthProjection(state));
    });
    document.getElementById('staff-card-list').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (!btn || btn.disabled) return;
      const { action, role, count } = btn.dataset;
      if (action === 'hire') hireStaff(role, Number(count) || 1);
      if (action === 'dismiss') dismissStaff(role);
      if (action === 'fill-tier7') fillNursesForTier7();
    });
    document.getElementById('active-star-list').addEventListener('click', (e) => {
      const dismissBtn = e.target.closest('button[data-star-dismiss]');
      if (dismissBtn && !dismissBtn.disabled) {
        dismissStarDoctor(dismissBtn.dataset.starDismiss);
        return;
      }
      const extBtn = e.target.closest('button[data-star-extend]');
      if (extBtn && !extBtn.disabled) {
        extendStarContract(extBtn.dataset.starExtend);
      }
    });
    document.getElementById('scout-star-list').addEventListener('click', (e) => {
      const hireBtn = e.target.closest('button[data-star-hire]');
      if (!hireBtn || hireBtn.disabled) return;
      hireStarDoctor(hireBtn.dataset.starHire);
    });
    document.getElementById('btn-refresh-scout').addEventListener('click', refreshScoutPoolPaid);

    // 投資・融資・病棟ユニット転換・大型事業・組織ガバナンスアクション
    document.getElementById('btn-welfare').addEventListener('click', executeWelfare);
    document.getElementById('btn-expand-beds').addEventListener('click', expandBeds);
    document.getElementById('stage-expansion-actions').addEventListener('click', (e) => {
      if (e.target.closest('#btn-build-wing50')) buildNewWing50();
      else if (e.target.closest('#btn-open-tertiary')) openTertiaryErCenter();
      else if (e.target.closest('#btn-exec-ma')) executeHospitalMA();
    });
    document.getElementById('governance-body').addEventListener('click', (e) => {
      if (e.target.closest('#btn-gov-meeting')) {
        executeGovernanceMeeting();
        return;
      }
      const btn = e.target.closest('button[data-buy-gov]');
      if (!btn || btn.disabled) return;
      buyGovernanceInvestment(btn.dataset.buyGov);
    });
    document.getElementById('btn-open-chronicle').addEventListener('click', () => showChronicleSummaryModal('病院沿革・総合経営評価'));
    document.getElementById('btn-fin-chronicle').addEventListener('click', () => showChronicleSummaryModal('病院沿革・総合経営評価'));
    document.getElementById('convert-source-bar').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-convert-src]');
      if (!btn || btn.disabled) return;
      convertSourceUnit = btn.dataset.convertSrc;
      renderInvestTab();
    });
    document.getElementById('ward-unit-list').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-convert-to]');
      if (!btn || btn.disabled) return;
      convertWardUnit(convertSourceUnit, btn.dataset.convertTo);
    });
    document.getElementById('btn-open-region-map').addEventListener('click', showRegionMapModal);
    document.getElementById('btn-invest-region-map').addEventListener('click', showRegionMapModal);
    document.getElementById('soft-invest-list').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-buy-soft]');
      if (!btn || btn.disabled) return;
      buySoftInvestment(btn.dataset.buySoft);
    });
    document.getElementById('facility-list').addEventListener('click', (e) => {
      const revokeBtn = e.target.closest('button[data-revoke-er]');
      if (revokeBtn && !revokeBtn.disabled) {
        revokeFacilityEr();
        return;
      }
      const btn = e.target.closest('button[data-buy-facility]');
      if (!btn || btn.disabled) return;
      buyFacility(btn.dataset.buyFacility);
    });
    document.querySelectorAll('[data-loan]').forEach((btn) => {
      btn.addEventListener('click', () => borrowLoan(Number(btn.dataset.loan)));
    });
    document.getElementById('btn-repay-loan').addEventListener('click', () => repayLoanExtra(1000));

    // 次の月へ進む（決裁イベント判定 → 月次決算）
    document.getElementById('btn-next-turn').addEventListener('click', handleNextTurnClick);

    // 経営参謀アドバイス切替（タブ＆カードタップ）
    document.getElementById('advisor-view-tabs').addEventListener('click', (e) => {
      const btn = e.target.closest('.advisor-tab');
      if (!btn) return;
      advisorViewMode = btn.dataset.view;
      renderAdvisorCard(calculateMonthProjection(state));
    });
    const advisorBody = document.getElementById('advisor-body-tap');
    advisorBody.addEventListener('click', cycleAdvisorView);
    advisorBody.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        cycleAdvisorView();
      }
    });

    // 院内役員ストリップ（タップで詳細シートを表示）
    const execStrip = document.getElementById('exec-strip');
    if (execStrip) {
      execStrip.addEventListener('click', (e) => {
        const card = e.target.closest('button[data-exec-id]');
        if (!card) return;
        openExecutiveSheet(card.dataset.execId);
      });
    }

    // 主要用語のワンタップ解説（グローバル委譲）
    document.addEventListener('click', (e) => {
      const trigger = e.target.closest('[data-term]');
      if (!trigger) return;
      e.stopPropagation();
      openTermSheet(trigger.dataset.term);
    });
    document.getElementById('term-sheet-close').addEventListener('click', closeTermSheet);
    document.getElementById('term-sheet-backdrop').addEventListener('click', (e) => {
      if (e.target === e.currentTarget) {
        closeTermSheet();
      }
    });

    // 引き継ぎ書・リセット・モーダル閉じる
    document.getElementById('btn-help').addEventListener('click', () => showBriefingModal(0));
    document.getElementById('btn-home-briefing').addEventListener('click', () => showBriefingModal(0));
    document.getElementById('btn-reset-game').addEventListener('click', showResetConfirmModal);
    document.getElementById('modal-close-x').addEventListener('click', closeModal);
    document.getElementById('modal-backdrop').addEventListener('click', (e) => {
      if (e.target === e.currentTarget && !state.isGameOver) {
        closeModal();
      }
    });
  }

  // 起動
  document.addEventListener('DOMContentLoaded', () => {
    bindEvents();
    renderAll();
    if (state.isGameOver && state.gameOverInfo) {
      showGameOverModal(state.gameOverInfo, []);
    } else if (needsMigrationNotice) {
      needsMigrationNotice = false;
      showMigrationNoticeModal();
    } else if (!state.modeSelected) {
      showModeSelectModal({ nextShowBriefing: true });
    } else if (!state.regionSelected) {
      showRegionSelectModal({ nextShowBriefing: true });
    } else if (!state.briefingSeen) {
      showBriefingModal(0);
    }
  });
})();
