/* ==========================================================================
   実践的・看護配置＆増床シミュレーター（What-If 試算エンジン）
   ========================================================================== */

import { clamp, formatMan, formatManYen, pickNearestOccPreset } from '../utils.js';
import { MAX_BEDS, GOVERNANCE_INVESTMENTS, STAFF_DEFS, WARD_UNIT_ORDER, WARD_UNITS, getTierById } from '../data/master.js';
import { state, uiState, createDefaultDecisionMods } from '../state/store.js';
import {
  getStarDoctorTotals,
  getTempBuffTotals,
  getWardUnits,
  getHireCost,
  getExecutiveMods,
  isPublicMode,
  hasPendingLag,
  getApprovalMonths,
  getSalaryMultiplier,
  getPublicPolicyCost,
  getLoanBalance,
  getLoanLimit,
  requiredNursesForUnits
} from './projection.js';

export function syncSimParamsWithState(proj, resetToCurrent = false) {
  if (resetToCurrent || !uiState.simParams.initialized) {
    uiState.simParams.targetBeds = clamp(state.beds, 50, MAX_BEDS);
    uiState.simParams.targetOccRate = pickNearestOccPreset(proj ? proj.actualRate : 0.80);
    const curTierId = proj && proj.tier ? proj.tier.id : '10';
    if (resetToCurrent) {
      uiState.simParams.targetTierId = ['7', '10', '13'].includes(curTierId) ? curTierId : '10';
    } else {
      // 初回は上位目標が見やすいよう現在7対1なら7、それ以外は7対1をデフォルト提案
      uiState.simParams.targetTierId = '7';
    }
    uiState.simParams.initialized = true;
  } else {
    uiState.simParams.targetBeds = clamp(Math.round(uiState.simParams.targetBeds / 10) * 10, state.beds, MAX_BEDS);
    if (![0.70, 0.80, 0.90, 0.95].includes(uiState.simParams.targetOccRate)) uiState.simParams.targetOccRate = 0.80;
    if (!['7', '10', '13'].includes(uiState.simParams.targetTierId)) uiState.simParams.targetTierId = '7';
  }
}

export function calculateWhatIfSimulation(s, proj, params) {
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
