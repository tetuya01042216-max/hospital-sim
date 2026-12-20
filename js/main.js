/* ==========================================================================
   急性期病院マネジメント — アプリケーションエントリポイント（ES Modules）
   ========================================================================== */

import { clamp } from './utils.js';
import { MAX_BEDS } from './data/master.js';
import {
  state,
  uiState,
  listSaveSlots,
  registerUiHooks,
  initStore
} from './state/store.js';
import { calculateMonthProjection } from './engine/projection.js';
import { syncSimParamsWithState } from './engine/simulator.js';
import {
  setPolicy,
  hireStaff,
  fillNursesForTier7,
  dismissStaff,
  executeWelfare,
  expandBeds,
  buildNewWing50,
  openTertiaryErCenter,
  executeHospitalMA,
  buyGovernanceInvestment,
  executeGovernanceMeeting,
  convertWardUnit,
  hireStarDoctor,
  dismissStarDoctor,
  extendStarContract,
  refreshScoutPoolPaid,
  buySoftInvestment,
  buyFacility,
  revokeFacilityEr,
  borrowLoan,
  repayLoanExtra
} from './actions/actions.js';
import {
  closeModal,
  showToast,
  openTermSheet,
  closeTermSheet,
  openExecutiveSheet
} from './ui/modal-core.js';
import {
  renderHeader,
  renderAdvisorCard,
  cycleAdvisorView,
  renderHomeTab,
  renderBottomBar
} from './ui/render-home.js';
import {
  renderNursingSimulator,
  renderStaffTab,
  renderStarDoctorsSubTab
} from './ui/render-staff.js';
import { renderInvestTab } from './ui/render-invest.js';
import { renderFinanceTab } from './ui/render-finance.js';
import {
  handleNextTurnClick,
  showMonthlyReportModal,
  showStagePromotionModal,
  showChronicleSummaryModal,
  showGameOverModal,
  showBriefingModal,
  showResetConfirmModal,
  showModeSelectModal,
  showRegionSelectModal,
  showRegionMapModal,
  showMigrationNoticeModal,
  showSaveManagerModal
} from './ui/modals-flow.js';

export function renderAll() {
  const proj = calculateMonthProjection(state);
  renderHeader(proj);
  renderHomeTab(proj);
  renderStaffTab(proj);
  renderInvestTab(proj);
  renderFinanceTab(proj);
  renderBottomBar(proj);
}

export function switchTab(tabName) {
  uiState.activeTab = tabName;
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.dataset.tab === tabName);
  });
  document.querySelectorAll('.nav-item').forEach((item) => {
    item.classList.toggle('active', item.dataset.tab === tabName);
  });
  document.getElementById('main-content').scrollTop = 0;
}

export function bindEvents() {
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
    uiState.simParams.targetBeds = clamp(Math.round(Number(e.target.value) / 10) * 10, state.beds, MAX_BEDS);
    uiState.simParams.initialized = true;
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
      uiState.simParams.targetBeds = clamp(uiState.simParams.targetBeds + delta, state.beds, MAX_BEDS);
      uiState.simParams.initialized = true;
    }
    renderNursingSimulator(proj);
  });
  document.getElementById('sim-occ-btns').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-sim-occ]');
    if (!btn) return;
    uiState.simParams.targetOccRate = Number(btn.dataset.simOcc) || 0.80;
    uiState.simParams.initialized = true;
    renderNursingSimulator(calculateMonthProjection(state));
  });
  document.getElementById('sim-tier-btns').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-sim-tier]');
    if (!btn) return;
    uiState.simParams.targetTierId = btn.dataset.simTier || '7';
    uiState.simParams.initialized = true;
    renderNursingSimulator(calculateMonthProjection(state));
  });

  // 人事サブタブ切替＆採用・退職・スター医師アクション（イベント委譲）
  document.getElementById('staff-sub-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('.sub-tab-btn');
    if (!btn) return;
    uiState.activeStaffSubTab = btn.dataset.subtab;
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
    uiState.convertSourceUnit = btn.dataset.convertSrc;
    renderInvestTab();
  });
  document.getElementById('ward-unit-list').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-convert-to]');
    if (!btn || btn.disabled) return;
    convertWardUnit(uiState.convertSourceUnit, btn.dataset.convertTo);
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
    uiState.advisorViewMode = btn.dataset.view;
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

  // 引き継ぎ書・セーブ管理・リセット・モーダル閉じる
  document.getElementById('btn-help').addEventListener('click', () => showBriefingModal(0));
  document.getElementById('btn-home-briefing').addEventListener('click', () => showBriefingModal(0));
  const btnHeaderSave = document.getElementById('btn-save-manager');
  if (btnHeaderSave) btnHeaderSave.addEventListener('click', showSaveManagerModal);
  const btnOpenSave = document.getElementById('btn-open-save-manager');
  if (btnOpenSave) btnOpenSave.addEventListener('click', showSaveManagerModal);
  document.getElementById('btn-reset-game').addEventListener('click', showResetConfirmModal);
  document.getElementById('modal-close-x').addEventListener('click', closeModal);
  document.getElementById('modal-backdrop').addEventListener('click', (e) => {
    if (e.target === e.currentTarget && !state.isGameOver) {
      closeModal();
    }
  });
}

// 下位レイヤー向け UI フックを登録（循環依存防止）
registerUiHooks({
  renderAll,
  showToast,
  showStagePromotionModal,
  showChronicleSummaryModal,
  showMonthlyReportModal,
  showGameOverModal,
  showModeSelectModal,
  switchTab
});

// PWA Service Worker 登録（HTTPS または localhost 環境で自動有効化）
function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const isLocal = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  if (location.protocol !== 'https:' && !isLocal) return;
  navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {
    // 登録失敗時もアプリ本体の動作には影響させない
  });
}

// 起動シーケンス
document.addEventListener('DOMContentLoaded', () => {
  initStore();
  bindEvents();
  renderAll();
  registerServiceWorker();

  if (state.isGameOver && state.gameOverInfo) {
    showGameOverModal(state.gameOverInfo, []);
  } else if (uiState.needsMigrationNotice) {
    uiState.needsMigrationNotice = false;
    showMigrationNoticeModal();
  } else if (!state.modeSelected) {
    const hasAnySavedSlot = listSaveSlots().some((sl) => !sl.empty);
    if (hasAnySavedSlot) {
      showSaveManagerModal({ isStartup: true });
    } else {
      showModeSelectModal({ nextShowBriefing: true });
    }
  } else if (!state.regionSelected) {
    showRegionSelectModal({ nextShowBriefing: true });
  } else if (!state.briefingSeen) {
    showBriefingModal(0);
  }
});
