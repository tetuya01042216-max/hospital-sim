/* ==========================================================================
   Ver 2.0：院内役員（事務長・看護部長）忠誠度評価・予兆・暴走処理
   ========================================================================== */

import { clamp, formatMan, formatManYen } from '../utils.js';
import { EXECUTIVES_DEF, STAFF_DEFS } from '../data/master.js';
import { state, ensureExecutivesState, getExecutiveStatus, addLog } from '../state/store.js';
import {
  isPublicMode,
  getLoanBalance,
  getLoanLimit,
  requiredNursesForUnits,
  calculateMonthProjection
} from './projection.js';

export function adjustExecutiveLoyalty(execId, delta, reason) {
  const execs = ensureExecutivesState(state);
  const ex = execs[execId];
  if (!ex) return;
  ex.loyalty = clamp(Math.round(ex.loyalty + delta), 0, 100);
  ex.status = getExecutiveStatus(ex.loyalty);
  if (ex.loyalty >= 35) ex.warned = false;
  if (reason) ex.lastReason = reason;
}

export function checkUnderstaffedExpansionTrigger(addBeds) {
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

export function processMonthlyExecutives(proj, monthEvents, currentLabel) {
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
