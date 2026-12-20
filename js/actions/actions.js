/* ==========================================================================
   プレイヤー操作アクション（人事・増床・ユニット転換・投資・融資・スター医師）
   ========================================================================== */

import { clamp, formatMan, formatManYen } from '../utils.js';
import {
  MAX_BEDS,
  POLICIES,
  STAFF_DEFS,
  WARD_UNIT_ORDER,
  WARD_UNITS,
  SOFT_INVESTMENTS,
  FACILITIES,
  GOVERNANCE_INVESTMENTS,
  STAR_DOCTORS,
  getStarDoctorDef
} from '../data/master.js';
import {
  state,
  uiState,
  uiHooks,
  pickInitialScoutPool,
  saveState,
  addLog,
  addChronicle
} from '../state/store.js';
import {
  getStarDoctorSlots,
  getTotalStaff,
  getHireCost,
  getWardUnits,
  isPublicMode,
  hasPendingLag,
  getApprovalMonths,
  getSalaryMultiplier,
  getLoanInterestRate,
  getLoanBalance,
  getLoanLimit,
  requiredNursesForUnits,
  calculateMonthProjection
} from '../engine/projection.js';
import {
  applyPrivateDepreciationBonus,
  isQueued,
  getQueuedBedAdditions,
  enqueuePendingItem,
  checkStageProgression
} from '../engine/pending.js';
import {
  adjustExecutiveLoyalty,
  checkUnderstaffedExpansionTrigger
} from '../engine/executives.js';

export function setPolicy(policyId) {
  if (!POLICIES[policyId] || state.isGameOver) return;
  state.policy = policyId;
  saveState();
  uiHooks.renderAll();
}

export function hireStaff(roleKey, count = 1) {
  if (state.isGameOver) return;
  const n = Math.max(1, Math.floor(count));
  const def = STAFF_DEFS[roleKey];
  const unitCost = getHireCost(state, roleKey);
  const totalCost = unitCost * n;
  const salaryMult = getSalaryMultiplier(state);
  const baseSalary = roleKey === 'nurse' ? def.salary + (state.decisionMods ? state.decisionMods.nurseSalaryDelta : 0) : def.salary;
  const unitSalary = Math.round(baseSalary * salaryMult);
  if (state.cash < totalCost) {
    uiHooks.showToast(`手元現金が不足しています（${n}名採用に必要：${formatManYen(totalCost)}）`, true);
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
    uiHooks.renderAll();
    uiHooks.showToast(`${def.name} ${n}名を公募手配（翌月着任・-${formatMan(totalCost)}）`);
    return;
  }
  state.staff[roleKey] += n;
  addLog('info', `${def.name}を${n}名採用しました（採用費 ${formatManYen(totalCost)} / 月給 ${formatManYen(unitSalary)}/人）。`);
  saveState();
  uiHooks.renderAll();
  uiHooks.showToast(`${def.name}を${n}名採用（-${formatMan(totalCost)}）`);
}

export function fillNursesForTier7() {
  if (state.isGameOver) return;
  const proj = calculateMonthProjection(state);
  const req7 = requiredNursesForUnits(proj.unitPatients, 7, Boolean(state.tertiaryErActive));
  const target = req7 + 2; // 安全余裕+2名
  const queuedNurses = (state.pendingQueue || [])
    .filter((x) => x.kind === 'hire' && x.roleKey === 'nurse')
    .reduce((s, x) => s + (x.count || 0), 0);
  const need = target - (state.staff.nurse + queuedNurses);
  if (need <= 0) {
    uiHooks.showToast('すでに7対1安全枠（余裕+2名以上）を満たしています');
    return;
  }
  hireStaff('nurse', need);
}

export function dismissStaff(roleKey) {
  if (state.isGameOver) return;
  if (isPublicMode(state) && !state.publicIndepCorp) {
    uiHooks.showToast('公立病院（直営）では公務員身分保障により退職勧奨できません（独法化で解禁）', true);
    return;
  }
  const def = STAFF_DEFS[roleKey];
  if (state.staff[roleKey] <= def.minCount) {
    uiHooks.showToast(`${def.name}は最低${def.minCount}名必要なためこれ以上削減できません`, true);
    return;
  }
  const baseSalary = roleKey === 'nurse' ? def.salary + (state.decisionMods ? state.decisionMods.nurseSalaryDelta : 0) : def.salary;
  const unitSalary = Math.round(baseSalary * getSalaryMultiplier(state));
  const severance = unitSalary * 2;
  if (state.cash < severance) {
    uiHooks.showToast(`退職金（${formatManYen(severance)}）の支払資金が不足しています`, true);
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
  uiHooks.renderAll();
  uiHooks.showToast(`${def.name}を1名削減（退職金 -${formatMan(severance)}）`);
}

export function executeWelfare() {
  if (state.isGameOver) return;
  if (state.welfareUsedThisMonth) {
    uiHooks.showToast('福利厚生施策は月1回まで実施可能です', true);
    return;
  }
  const cost = getTotalStaff(state) * 5;
  if (state.cash < cost) {
    uiHooks.showToast(`手元現金が不足しています（必要：${formatManYen(cost)}）`, true);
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
  uiHooks.renderAll();
  uiHooks.showToast(`福利厚生を実施（疲労度 -18pt）`);
}

export function expandBeds() {
  if (state.isGameOver) return;
  const queuedBeds = getQueuedBedAdditions();
  if (state.beds + queuedBeds >= MAX_BEDS) {
    uiHooks.showToast(`最大病床数（${MAX_BEDS}床）に達しています（承認待ち含む）`, true);
    return;
  }
  const cost = 2000;
  if (state.cash < cost) {
    uiHooks.showToast(`増床資金が不足しています（必要：${formatManYen(cost)}）`, true);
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
    uiHooks.renderAll();
    uiHooks.showToast(`+10床増床を議会上程（${m}ヶ月後稼働）`);
    return;
  }
  const depDed = applyPrivateDepreciationBonus(cost);
  state.beds += 10;
  state.wardUnits = getWardUnits(state);
  state.wardUnits.general += 1;
  addLog('good', `病棟を拡張し、一般急性期ユニット+10床を増床しました（総病床 ${state.beds}床 / 整備費 ${formatManYen(cost)}${depDed > 0 ? ` / 特別償却控除 +${formatMan(depDed)}` : ''}）。`);
  saveState();
  uiHooks.renderAll();
  uiHooks.showToast(`病床数を ${state.beds}床 に増床しました`);
  checkStageProgression();
}

export function buildNewWing50() {
  if (state.isGameOver) return;
  if (state.beds < 100) {
    uiHooks.showToast('新棟建設（+50床）は100床到達（STAGE 2）で解放されます', true);
    return;
  }
  const queuedBeds = getQueuedBedAdditions();
  const addBeds = Math.min(50, MAX_BEDS - state.beds - queuedBeds);
  if (addBeds <= 0) {
    uiHooks.showToast(`最大病床数（${MAX_BEDS}床）に達しています（承認待ち含む）`, true);
    return;
  }
  const cost = Math.round((addBeds / 50) * 8500);
  if (state.cash < cost) {
    uiHooks.showToast(`新棟建設資金が不足しています（必要：${formatManYen(cost)}）`, true);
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
    uiHooks.renderAll();
    uiHooks.showToast(`新棟建設を議会上程（${m}ヶ月後稼働）`);
    return;
  }
  const depDed = applyPrivateDepreciationBonus(cost);
  state.beds += addBeds;
  state.wardUnits = getWardUnits(state);
  state.wardUnits.general += Math.floor(addBeds / 10);
  addLog('good', `新病棟を建設し +${addBeds}床を一括増床しました（総病床 ${state.beds}床 / 建設費 ${formatManYen(cost)}${depDed > 0 ? ` / 特別償却控除 +${formatMan(depDed)}` : ''}）。`);
  addChronicle('新棟', `新病棟落成（+${addBeds}床・総病床 ${state.beds}床）`, `建設費 ${formatManYen(cost)} を投じ大規模拡張を実施しました。`, false);
  saveState();
  uiHooks.renderAll();
  uiHooks.showToast(`新棟落成！+${addBeds}床（総 ${state.beds}床）`);
  checkStageProgression();
}

export function openTertiaryErCenter() {
  if (state.isGameOver) return;
  if (state.beds < 300) {
    uiHooks.showToast('救命救急センター開設は300床到達（STAGE 3）で解放されます', true);
    return;
  }
  if (state.tertiaryErActive || isQueued('tertiary_er')) return;
  const cost = 15000;
  if (state.cash < cost) {
    uiHooks.showToast(`開設資金が不足しています（必要：${formatManYen(cost)}）`, true);
    return;
  }
  state.cash -= cost;
  state.monthlySpotSpend += cost;
  if (hasPendingLag(state)) {
    const m = getApprovalMonths(state);
    enqueuePendingItem({ kind: 'tertiary_er', label: '救命救急センター開設 議会承認', monthsLeft: m });
    addLog('info', `救命救急センター開設（${formatManYen(cost)}）を議会へ上程しました（${m}ヶ月後稼働）。`);
    saveState();
    uiHooks.renderAll();
    uiHooks.showToast(`救命救急センターを議会上程（${m}ヶ月後稼働）`);
    return;
  }
  const depDed = applyPrivateDepreciationBonus(cost);
  state.tertiaryErActive = true;
  state.quality = clamp(state.quality + 8, 0, 100);
  state.regionalSupport = clamp(state.regionalSupport + 6, 0, 100);
  addLog('good', `「救命救急センター（三次救急・ICU併設）」を開設しました（費用 ${formatManYen(cost)} / 保守 350万/月 / 医療の質 +8${depDed > 0 ? ` / 特別償却控除 +${formatMan(depDed)}` : ''}）。`);
  addChronicle('開設', '三次救命救急センター（ICU併設）開設', '地域最後の砦となる高度救命体制を確立しました。', true);
  saveState();
  uiHooks.renderAll();
  uiHooks.showToast('救命救急センターを開設しました');
}

export function executeHospitalMA() {
  if (state.isGameOver) return;
  if (state.beds < 300) {
    uiHooks.showToast('病院M&Aは300床到達（STAGE 3）で解放されます', true);
    return;
  }
  const queuedBeds = getQueuedBedAdditions();
  if (state.beds + queuedBeds + 100 > MAX_BEDS) {
    uiHooks.showToast(`M&A（+100床）は残り病床枠が100床以上必要です（現在 ${state.beds + queuedBeds}/${MAX_BEDS}床）`, true);
    return;
  }
  const cost = 18000;
  if (state.cash < cost) {
    uiHooks.showToast(`買収資金が不足しています（必要：${formatManYen(cost)}）`, true);
    return;
  }
  state.cash -= cost;
  state.monthlySpotSpend += cost;
  if (hasPendingLag(state)) {
    const m = getApprovalMonths(state);
    enqueuePendingItem({ kind: 'ma100', addBeds: 100, label: '周辺病院統合（+100床）議会承認', monthsLeft: m });
    addLog('info', `周辺病院統合（+100床・買収費 ${formatManYen(cost)}）を議会へ上程しました（${m}ヶ月後稼働）。`);
    saveState();
    uiHooks.renderAll();
    uiHooks.showToast(`病院統合案件を議会上程（${m}ヶ月後稼働）`);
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
  uiHooks.renderAll();
  uiHooks.showToast(`M&A完了！+100床（総 ${state.beds}床）`);
  checkStageProgression();
}

export function buyGovernanceInvestment(govId) {
  if (state.isGameOver) return;
  if (state.beds < 100) {
    uiHooks.showToast('組織マネジメント施策は100床以上で解放されます', true);
    return;
  }
  const item = GOVERNANCE_INVESTMENTS.find((g) => g.id === govId);
  if (!item || (state.govInvestments && state.govInvestments[govId]) || isQueued('gov', govId)) return;
  if (state.cash < item.cost) {
    uiHooks.showToast(`導入資金が不足しています（必要：${formatManYen(item.cost)}）`, true);
    return;
  }
  state.cash -= item.cost;
  state.monthlySpotSpend += item.cost;
  if (hasPendingLag(state) && item.cost >= 1000) {
    const m = getApprovalMonths(state);
    enqueuePendingItem({ kind: 'gov', targetId: govId, label: `${item.name} 議会承認`, monthsLeft: m });
    addLog('info', `組織施策「${item.name}」（${formatManYen(item.cost)}）を議会へ上程しました（${m}ヶ月後稼働）。`);
    saveState();
    uiHooks.renderAll();
    uiHooks.showToast(`「${item.name}」を議会上程（${m}ヶ月後稼働）`);
    return;
  }
  const depDed = applyPrivateDepreciationBonus(item.cost);
  if (!state.govInvestments) state.govInvestments = {};
  state.govInvestments[govId] = true;
  if (item.instantQuality) state.quality = clamp(state.quality + item.instantQuality, 0, 100);
  if (item.instantSupport) state.regionalSupport = clamp(state.regionalSupport + item.instantSupport, 0, 100);
  addLog('good', `組織ガバナンス施策「${item.name}」を導入しました（初期 ${formatManYen(item.cost)} / 保守 ${formatManYen(item.monthlyCost)}/月${depDed > 0 ? ` / 特別償却控除 +${formatMan(depDed)}` : ''}）。`);
  saveState();
  uiHooks.renderAll();
  uiHooks.showToast(`「${item.name}」を導入しました`);
}

export function executeGovernanceMeeting() {
  if (state.isGameOver) return;
  if (state.beds < 100) return;
  if (state.govMeetingUsedThisMonth) {
    uiHooks.showToast('部門間調整会議は月1回まで実施可能です', true);
    return;
  }
  const cost = 300;
  if (state.cash < cost) {
    uiHooks.showToast(`実施費用（${formatManYen(cost)}）が不足しています`, true);
    return;
  }
  state.cash -= cost;
  state.monthlySpotSpend += cost;
  state.govMeetingUsedThisMonth = true;
  state.orgFriction = clamp((state.orgFriction || 0) - 20, 0, 100);
  addLog('good', `全院ガバナンス刷新・部門間調整会議を実施（費用 ${formatManYen(cost)}・組織摩擦 -20pt）。`);
  saveState();
  uiHooks.renderAll();
  uiHooks.showToast('部門間調整会議を実施（組織摩擦 -20pt）');
}

export function convertWardUnit(fromId, toId) {
  if (state.isGameOver) return;
  if (!WARD_UNITS[fromId] || !WARD_UNITS[toId] || fromId === toId) return;
  const units = getWardUnits(state);
  if (units[fromId] <= 0) {
    uiHooks.showToast(`転換元の「${WARD_UNITS[fromId].shortName}」ユニットがありません`, true);
    return;
  }
  const targetDef = WARD_UNITS[toId];
  if (state.cash < targetDef.convertCost) {
    uiHooks.showToast(`ユニット転換資金が不足しています（必要：${formatManYen(targetDef.convertCost)}）`, true);
    return;
  }
  state.cash -= targetDef.convertCost;
  state.monthlySpotSpend += targetDef.convertCost;
  const depDed = applyPrivateDepreciationBonus(targetDef.convertCost);
  units[fromId] -= 1;
  units[toId] += 1;
  state.wardUnits = units;
  if (units[uiState.convertSourceUnit] <= 0) {
    const nextSrc = WARD_UNIT_ORDER.find((id) => units[id] > 0) || 'general';
    uiState.convertSourceUnit = nextSrc;
  }
  addLog('good', `病棟10床を「${WARD_UNITS[fromId].shortName}」から「${targetDef.shortName}」へ機能転換しました（改装費 ${formatManYen(targetDef.convertCost)}${depDed > 0 ? ` / 特別償却控除 +${formatMan(depDed)}` : ''}）。`);
  saveState();
  uiHooks.renderAll();
  uiHooks.showToast(`${targetDef.shortName}ユニットへ転換（-${formatMan(targetDef.convertCost)}）`);
}

export function hireStarDoctor(docId) {
  if (state.isGameOver) return;
  const def = getStarDoctorDef(docId);
  if (!def) return;
  const active = Array.isArray(state.starDoctors) ? state.starDoctors : [];
  const maxSlots = getStarDoctorSlots(state);
  if (active.length >= maxSlots) {
    uiHooks.showToast(`スター医師の在籍枠（最大${maxSlots}名）が満員です`, true);
    return;
  }
  if (active.some((x) => x.id === docId)) return;
  if (state.cash < def.signCost) {
    uiHooks.showToast(`契約金が不足しています（必要：${formatManYen(def.signCost)}）`, true);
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
  uiHooks.renderAll();
  uiHooks.showToast(`${def.name}医師を招聘しました（-${formatMan(def.signCost)}）`);
}

export function dismissStarDoctor(docId) {
  if (state.isGameOver) return;
  const def = getStarDoctorDef(docId);
  if (!def) return;
  const active = Array.isArray(state.starDoctors) ? state.starDoctors : [];
  if (!active.some((x) => x.id === docId)) return;
  const penalty = def.salary; // 契約解除違約金：月給1ヶ月分
  if (state.cash < penalty) {
    uiHooks.showToast(`契約解除の違約金（${formatManYen(penalty)}）が不足しています`, true);
    return;
  }
  state.cash -= penalty;
  state.monthlySpotSpend += penalty;
  state.starDoctors = active.filter((x) => x.id !== docId);
  state.quality = clamp(state.quality - 1, 0, 100);
  addLog('warn', `スター医師「${def.name}」との契約を解除しました（違約金 ${formatManYen(penalty)}・医療の質 -1）。`);
  saveState();
  uiHooks.renderAll();
  uiHooks.showToast(`${def.name}医師との契約を解除しました`);
}

export function extendStarContract(docId) {
  if (state.isGameOver) return;
  const def = getStarDoctorDef(docId);
  if (!def || !def.contractMonths) return;
  const entry = (state.starDoctors || []).find((x) => x.id === docId);
  if (!entry) return;
  if (state.cash < def.signCost) {
    uiHooks.showToast(`契約更新料が不足しています（必要：${formatManYen(def.signCost)}）`, true);
    return;
  }
  state.cash -= def.signCost;
  state.monthlySpotSpend += def.signCost;
  entry.monthsRemaining = (entry.monthsRemaining || 0) + def.contractMonths;
  addLog('info', `${def.name}医師の契約を +${def.contractMonths}ヶ月延長しました（更新料 ${formatManYen(def.signCost)}）。`);
  saveState();
  uiHooks.renderAll();
  uiHooks.showToast(`${def.name}医師の契約を延長しました`);
}

export function refreshScoutPoolPaid() {
  if (state.isGameOver) return;
  const cost = 50;
  if (state.cash < cost) {
    uiHooks.showToast('スカウト再検索の調査費（50万円）が不足しています', true);
    return;
  }
  const activeIds = new Set((state.starDoctors || []).map((x) => x.id));
  if (STAR_DOCTORS.filter((d) => !activeIds.has(d.id)).length === 0) {
    uiHooks.showToast('未在籍のスター医師候補はいません', true);
    return;
  }
  state.cash -= cost;
  state.monthlySpotSpend += cost;
  state.scoutPool = pickInitialScoutPool(state.starDoctors);
  addLog('info', `ヘッドハンティング候補を再検索しました（調査費 ${formatManYen(cost)}）。`);
  saveState();
  uiHooks.renderAll();
  uiHooks.showToast('スカウト候補を更新しました（-50万）');
}

export function buySoftInvestment(softId) {
  if (state.isGameOver) return;
  const item = SOFT_INVESTMENTS.find((sf) => sf.id === softId);
  if (!item || state.softInvestments[softId]) return;
  if (state.cash < item.cost) {
    uiHooks.showToast(`導入資金が不足しています（必要：${formatManYen(item.cost)}）`, true);
    return;
  }
  state.cash -= item.cost;
  state.monthlySpotSpend += item.cost;
  state.softInvestments[softId] = true;
  addLog('good', `業務改善施策「${item.name}」を導入しました（初期 ${formatManYen(item.cost)} / 保守 ${formatManYen(item.monthlyCost)}/月）。`);
  saveState();
  uiHooks.renderAll();
  uiHooks.showToast(`「${item.name}」を導入しました`);
}

export function buyFacility(facilityId) {
  if (state.isGameOver) return;
  const f = FACILITIES.find((item) => item.id === facilityId);
  if (!f || state.facilities[facilityId] || isQueued('facility', facilityId)) return;
  if (state.cash < f.cost) {
    uiHooks.showToast(`導入資金が不足しています（必要：${formatManYen(f.cost)}）`, true);
    return;
  }
  state.cash -= f.cost;
  state.monthlySpotSpend += f.cost;
  if (hasPendingLag(state) && f.cost >= 1000) {
    const m = getApprovalMonths(state);
    enqueuePendingItem({ kind: 'facility', targetId: facilityId, label: `${f.name} 議会承認`, monthsLeft: m });
    addLog('info', `大型設備「${f.name}」（投資 ${formatManYen(f.cost)}）を議会へ上程しました（${m}ヶ月後稼働）。`);
    saveState();
    uiHooks.renderAll();
    uiHooks.showToast(`「${f.name}」を議会上程（${m}ヶ月後稼働）`);
    return;
  }
  const depDed = applyPrivateDepreciationBonus(f.cost);
  state.facilities[facilityId] = true;
  if (facilityId === 'ctmri') {
    state.quality = clamp(state.quality + 8, 0, 100);
  }
  addLog('good', `「${f.name}」を導入しました（投資 ${formatManYen(f.cost)} / 保守 ${formatManYen(f.monthlyCost)}/月${depDed > 0 ? ` / 特別償却控除 +${formatMan(depDed)}` : ''}）。`);
  saveState();
  uiHooks.renderAll();
  uiHooks.showToast(`「${f.name}」を導入しました`);
}

export function revokeFacilityEr() {
  if (state.isGameOver) return;
  if (isPublicMode(state)) {
    uiHooks.showToast('公立病院では公的使命により二次救急体制を返上できません', true);
    return;
  }
  if (!state.facilities.er) return;
  state.facilities.er = false;
  state.regionalSupport = clamp(state.regionalSupport - 3, 0, 100);
  addLog('warn', '民間法人の経営判断により「二次救急指定体制」を返上しました（保守費・疲労負担を解消 / 地域支持率 -3%）。');
  saveState();
  uiHooks.renderAll();
  uiHooks.showToast('二次救急体制を返上しました');
}

export function borrowLoan(amount) {
  if (state.isGameOver) return;
  const proj = calculateMonthProjection(state);
  const balance = getLoanBalance(state);
  const limit = getLoanLimit(state, proj.bankRating);
  const available = Math.max(0, limit - balance);
  if (!isPublicMode(state) && proj.bankRating.grade === 'D') {
    uiHooks.showToast('銀行格付けD（融資停止）のため新規融資を実行できません', true);
    return;
  }
  if (amount > available) {
    uiHooks.showToast(`借入上限を超過します（借入可能余力：${formatManYen(available)}）`, true);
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
  uiHooks.renderAll();
  uiHooks.showToast(`${label} +${formatMan(amount)} を実行`);
}

export function repayLoanExtra(amount) {
  if (state.isGameOver) return;
  const balance = getLoanBalance(state);
  if (balance <= 0) {
    uiHooks.showToast('返済対象の借入金はありません', true);
    return;
  }
  const repayAmt = Math.min(amount, balance);
  if (state.cash < repayAmt) {
    uiHooks.showToast(`繰上返済に必要な現金が不足しています（必要：${formatManYen(repayAmt)}）`, true);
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
  uiHooks.renderAll();
  uiHooks.showToast(`借入金を ${formatMan(repayAmt)} 繰上返済`);
}

export function markBriefingSeen() {
  if (!state.briefingSeen) {
    state.briefingSeen = true;
    saveState();
  }
}
