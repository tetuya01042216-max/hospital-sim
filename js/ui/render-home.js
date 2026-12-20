/* ==========================================================================
   ホームタブ・ヘッダーKPI・参謀カード・院内役員ストリップ・ボトムバー描画
   ========================================================================== */

import { round1, formatMan, formatManYen, formatDateLabel } from '../utils.js';
import {
  MAX_BEDS,
  EXECUTIVES_DEF,
  WARD_UNIT_ORDER,
  WARD_UNITS,
  getFeeRevisionDef,
  getStarDoctorDef,
  getWardUnits
} from '../data/master.js';
import {
  state,
  uiState,
  getActiveSlotId,
  createDefaultDecisionMods,
  ensureExecutivesState
} from '../state/store.js';
import {
  checkStarDoctorRequirement,
  getTotalStaff,
  isPublicMode,
  calculateMonthProjection
} from '../engine/projection.js';
import { evaluateAdvisorBriefing } from '../engine/advisor.js';

export function renderHeader(proj) {
  const elDate = document.getElementById('hdr-date');
  const elTier = document.getElementById('hdr-tier');
  const elSeason = document.getElementById('hdr-season');
  const elQuality = document.getElementById('hdr-quality');

  elDate.textContent = formatDateLabel(state.year, state.month);
  elTier.textContent = proj.tier.label;
  elTier.className = `tier-badge tier-${proj.tier.id}`;
  elSeason.textContent = proj.season.tag;
  elQuality.textContent = String(proj.effectiveQuality);
  const elSlotBadge = document.getElementById('hdr-slot-badge');
  if (elSlotBadge) elSlotBadge.textContent = `S${getActiveSlotId()}`;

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

export function renderAdvisorCard(proj) {
  const briefing = evaluateAdvisorBriefing(state, proj);
  const activeView = uiState.advisorViewMode === 'auto' ? briefing.autoView : uiState.advisorViewMode;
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

export function cycleAdvisorView() {
  const proj = calculateMonthProjection(state);
  const briefing = evaluateAdvisorBriefing(state, proj);
  const current = uiState.advisorViewMode === 'auto' ? briefing.autoView : uiState.advisorViewMode;
  const order = ['finance', 'staff', 'efficiency'];
  const nextIdx = (order.indexOf(current) + 1) % order.length;
  uiState.advisorViewMode = order[nextIdx];
  renderAdvisorCard(proj);
}

export function getExecutiveQuote(execId, ex, proj) {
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

export function renderExecutivesStrip(proj) {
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

export function renderHomeTab(proj) {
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

export function renderBottomBar(proj) {
  const btnNext = document.getElementById('btn-next-turn');
  const preview = document.getElementById('btn-next-preview');
  btnNext.disabled = state.isGameOver;
  btnNext.classList.toggle('is-danger', proj.projectedEndCash <= 0);
  preview.textContent = `予測残高 ${formatMan(proj.projectedEndCash)}`;
}
