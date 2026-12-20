/* ==========================================================================
   経営計算エンジン（純粋関数群：月次収支・キャッシュ・施設基準・格付・ランク）
   ※将来の複数施設（sites[]）展開を見据え、対象状態 s を必ず引数で受け取る設計
   ========================================================================== */

import { clamp, round1, getSeasonInfo } from '../utils.js';
import {
  MAX_BEDS,
  GOVERNANCE_INVESTMENTS,
  POLICIES,
  STAFF_DEFS,
  NURSE_TIERS,
  SPECIAL_TIER,
  WARD_UNIT_ORDER,
  WARD_UNITS,
  SOFT_INVESTMENTS,
  FACILITIES,
  getHospitalStageInfo,
  getFeeRevisionDef,
  getStarDoctorDef,
  getTierById,
  getRegion,
  getWardUnits
} from '../data/master.js';
import { createDefaultDecisionMods, ensureExecutivesState } from '../state/store.js';

export { getWardUnits };

export function getStarDoctorSlots(s) {
  if (s.beds >= 400) return 7;
  if (s.beds >= 300) return 6;
  if (s.beds >= 200) return 5;
  if (s.beds >= 100) return 4;
  if (s.beds >= 80) return 3;
  return 2;
}

export function getStarDoctorTotals(s) {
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

export function checkStarDoctorRequirement(def, s, proj) {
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

export function getTotalStaff(s) {
  const starCount = Array.isArray(s.starDoctors) ? s.starDoctors.length : 0;
  return s.staff.doctor + s.staff.nurse + s.staff.therapist + s.staff.admin + starCount;
}

export function getHireCost(s, roleKey) {
  const base = STAFF_DEFS[roleKey].hireCost;
  const season = getSeasonInfo(s.month);
  const modMult = s.decisionMods ? s.decisionMods.hireCostMult : 1.0;
  const starMult = getStarDoctorTotals(s).hireCostMult;
  return Math.max(5, Math.round(base * season.hireDiscount * modMult * starMult));
}

export function getTempBuffTotals(s) {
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

export function getExecutiveMods(s) {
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

export function isPublicMode(s) {
  return s && s.hospitalMode === 'public';
}

export function hasPendingLag(s) {
  return isPublicMode(s) && !s.publicIndepCorp;
}

export function getApprovalMonths(s) {
  return s.publicMeritBonus ? 1 : 2;
}

export function getSalaryMultiplier(s) {
  if (!isPublicMode(s)) return 1.0;
  const drift = clamp(Number(s.publicWageDrift) || 0, 0, 0.20);
  if (s.publicIndepCorp) {
    // 独法化後は給与体系柔軟化（割増+4%＋累積昇給の半分）
    return round1((1.04 + drift * 0.5) * 1000) / 1000;
  }
  return round1((1.12 + drift) * 1000) / 1000;
}

export function getPublicPolicyCost(s, totalBeds) {
  if (!isPublicMode(s)) return 0;
  const perBed = s.publicIndepCorp ? 3 : 6; // 直営：月6万/床、独法化後：半減（月3万/床）
  const erDutyCost = s.facilities && s.facilities.er ? (s.publicIndepCorp ? 55 : 110) : 0; // 公的二次救急24時間待機コスト
  return totalBeds * perBed + erDutyCost;
}

export function getAnnualSubsidyEstimate(s, fyRealProfit = null) {
  const baseGrant = 1000 + (Number(s.publicExtraSubsidy) || 0);
  const realProfit = typeof fyRealProfit === 'number' ? fyRealProfit : (Number(s.fiscalYearOperatingProfit) || 0);
  if (realProfit < 0) {
    const deficitCover = Math.min(3000, Math.round(Math.abs(realProfit) * 0.70));
    return baseGrant + deficitCover;
  }
  return baseGrant;
}

export function evaluateBankRating(s, opProfit = null, totalRevenue = null) {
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

export function getLoanInterestRate(s, bankRating = null) {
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

export function getLoanBalance(s) {
  return s.loans.reduce((sum, l) => sum + l.remaining, 0);
}

export function getLoanLimit(s, bankRating = null) {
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

export function getMonthlyLoanPayment(s, bankRating = null) {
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

export function requiredNursesFor(patients, ratio) {
  return Math.ceil((patients / ratio) * 5.0);
}

export function requiredNursesForUnits(unitPatients, acuteRatio, tertiaryErActive = false) {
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

export function evaluateHospitalRank(s, proj) {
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

export function calculateMonthProjection(s) {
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
