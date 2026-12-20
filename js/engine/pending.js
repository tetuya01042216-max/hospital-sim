/* ==========================================================================
   公募・議会承認待ちキュー処理、ステージ昇格判定、特別償却控除
   ========================================================================== */

import { clamp, formatDateLabel } from '../utils.js';
import { MAX_BEDS, STAFF_DEFS, FACILITIES, GOVERNANCE_INVESTMENTS } from '../data/master.js';
import { state, uiHooks, saveState, addLog, addChronicle } from '../state/store.js';
import { getWardUnits, isPublicMode } from './projection.js';

export function applyPrivateDepreciationBonus(cost) {
  if (isPublicMode(state) || !cost || cost <= 0) return 0;
  const ded = Math.round(cost * 0.35);
  state.taxDeductionBonus = (Number(state.taxDeductionBonus) || 0) + ded;
  return ded;
}

export function isQueued(kind, targetId = null) {
  const q = Array.isArray(state.pendingQueue) ? state.pendingQueue : [];
  return q.some((item) => item.kind === kind && (targetId === null || item.targetId === targetId));
}

export function getQueuedBedAdditions() {
  const q = Array.isArray(state.pendingQueue) ? state.pendingQueue : [];
  return q.reduce((sum, item) => sum + (Number(item.addBeds) || 0), 0);
}

export function enqueuePendingItem(item) {
  if (!Array.isArray(state.pendingQueue)) state.pendingQueue = [];
  state.pendingQueue.push(item);
}

export function applyPendingItem(item, events = null, dateLabel = null) {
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

export function flushPendingQueueOnIndepCorp() {
  const q = Array.isArray(state.pendingQueue) ? state.pendingQueue.slice() : [];
  state.pendingQueue = [];
  let bedsChanged = false;
  for (const item of q) {
    if (applyPendingItem(item, null)) bedsChanged = true;
  }
  if (bedsChanged) checkStageProgression();
}

export function checkStageProgression() {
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
    uiHooks.renderAll();
    uiHooks.showStagePromotionModal(2);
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
    uiHooks.renderAll();
    uiHooks.showStagePromotionModal(3);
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
    uiHooks.renderAll();
    uiHooks.showChronicleSummaryModal('500床 完全制覇 経営総括レポート');
    return true;
  }
  return false;
}
