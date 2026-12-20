/* ==========================================================================
   投資・融資・病棟ユニット編成・大型拡張・組織ガバナンス画面描画
   ========================================================================== */

import { formatMan, formatManYen, getCompetitionLabel } from '../utils.js';
import {
  MAX_BEDS,
  WARD_UNIT_ORDER,
  WARD_UNITS,
  SOFT_INVESTMENTS,
  FACILITIES,
  GOVERNANCE_INVESTMENTS
} from '../data/master.js';
import { state, uiState } from '../state/store.js';
import {
  getTotalStaff,
  isPublicMode,
  hasPendingLag,
  getApprovalMonths,
  getLoanBalance,
  getLoanLimit,
  getMonthlyLoanPayment,
  calculateMonthProjection
} from '../engine/projection.js';
import { isQueued, getQueuedBedAdditions } from '../engine/pending.js';

export function renderInvestTab() {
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
  if (units[uiState.convertSourceUnit] <= 0) {
    uiState.convertSourceUnit = WARD_UNIT_ORDER.find((id) => units[id] > 0) || 'general';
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
    const active = uiState.convertSourceUnit === id;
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
    const isSource = uiState.convertSourceUnit === id;
    const canConvert = !isSource && units[uiState.convertSourceUnit] > 0 && state.cash >= uDef.convertCost && !state.isGameOver;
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
