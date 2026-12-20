/* ==========================================================================
   月次決算・ターン進行エンジン（SPEC.md 3.6 準拠）
   ========================================================================== */

import { clamp, round1, formatMan, formatManYen, formatDateLabel } from '../utils.js';
import {
  MAX_BEDS,
  STAFF_DEFS,
  FEE_REVISIONS,
  getFeeRevisionDef,
  getStarDoctorDef,
  getTierById
} from '../data/master.js';
import {
  state,
  uiState,
  uiHooks,
  createDefaultDecisionMods,
  pickInitialScoutPool,
  saveState,
  addLog,
  addChronicle
} from '../state/store.js';
import {
  checkStarDoctorRequirement,
  getStarDoctorTotals,
  getExecutiveMods,
  getWardUnits,
  isPublicMode,
  hasPendingLag,
  getSalaryMultiplier,
  getAnnualSubsidyEstimate,
  calculateMonthProjection
} from './projection.js';
import { applyPendingItem } from './pending.js';
import { processMonthlyExecutives } from './executives.js';

export function executeMonthSettlement(decisionResult) {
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
    uiHooks.renderAll();
    uiHooks.showGameOverModal(state.gameOverInfo, monthEvents);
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
  uiState.advisorViewMode = 'auto';

  saveState();
  uiHooks.renderAll();
  uiHooks.showMonthlyReportModal(record, proj, monthEvents, newlyAchieved, decisionResult, triggerMidtermSummary, execAlerts);
}
