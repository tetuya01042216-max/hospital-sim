/* ==========================================================================
   経営企画室 参謀所見・動的アドバイス生成（6段階優先度 × 3観点）
   ========================================================================== */

import { clamp, formatMan, formatManYen } from '../utils.js';
import { WARD_UNIT_ORDER, WARD_UNITS, SOFT_INVESTMENTS, getFeeRevisionDef } from '../data/master.js';
import { ensureExecutivesState } from '../state/store.js';
import {
  checkStarDoctorRequirement,
  isPublicMode,
  getLoanBalance,
  getLoanLimit,
  requiredNursesForUnits
} from './projection.js';
import { getStarDoctorDef } from '../data/master.js';

export function evaluateAdvisorBriefing(s, proj) {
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

export function buildDecisionDynamicNote(ev, s, proj) {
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
