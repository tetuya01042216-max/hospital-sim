/* ==========================================================================
   業務モーダル群（経営決裁・月次レポート・役員警告・昇格・沿革・初期設定・引き継ぎ）
   ========================================================================== */

import { clamp, formatMan, formatManYen, formatDateLabel, getCompetitionLabel } from '../utils.js';
import {
  SCHEMA_VERSION,
  EXECUTIVES_DEF,
  HOSPITAL_MODES,
  HOSPITAL_STAGES,
  WARD_UNIT_ORDER,
  WARD_UNITS,
  REGIONS
} from '../data/master.js';
import { DECISION_GLOSSARY, BRIEFING_SLIDES } from '../data/glossary.js';
import {
  state,
  uiState,
  uiHooks,
  setState,
  getActiveSlotId,
  listSaveSlots,
  switchSaveSlot,
  deleteSaveSlot,
  createInitialState,
  ensureExecutivesState,
  saveState,
  resetGame,
  addLog,
  exportSaveCode,
  parseSaveData,
  importSaveData
} from '../state/store.js';
import {
  isPublicMode,
  evaluateHospitalRank,
  calculateMonthProjection
} from '../engine/projection.js';
import { buildDecisionDynamicNote } from '../engine/advisor.js';
import { pickDecisionEvent } from '../data/decisions.js';
import { executeMonthSettlement } from '../engine/settlement.js';
import { markBriefingSeen } from '../actions/actions.js';
import { openModal, closeModal, showToast } from './modal-core.js';

export function handleNextTurnClick() {
  if (state.isGameOver) return;

  // 1〜3ターン目は100%確定発生、4ターン目以降は70%確率で経営決裁イベント発生
  const shouldTrigger = state.turn <= 3 || Math.random() < 0.70;
  if (shouldTrigger) {
    const ev = pickDecisionEvent(state);
    if (ev) {
      showDecisionModal(ev);
      return;
    }
  }
  executeMonthSettlement(null);
}

export function showDecisionModal(ev) {
  const currentLabel = formatDateLabel(state.year, state.month);
  const proj = calculateMonthProjection(state);
  const glossaryText = DECISION_GLOSSARY[ev.id] || '病院経営の中長期的な収益・安全性に関わる重要案件です。';
  const dynamicNote = buildDecisionDynamicNote(ev, state, proj);

  const optButtonsHtml = ev.options
    .map((opt, idx) => {
      const cost = opt.cost || 0;
      const canAfford = state.cash >= cost;
      const tagsHtml = opt.tags
        .map((t) => `<span class="effect-pill ${t.type} num">${t.text}</span>`)
        .join('');
      return `
        <button type="button" class="decision-card-btn" data-opt-idx="${idx}" ${canAfford ? '' : 'disabled'}>
          <div class="decision-card-head">
            <div class="decision-card-title-wrap">
              <span class="decision-opt-badge">${opt.code}</span>
              <span class="decision-card-title">${opt.label}</span>
            </div>
            ${!canAfford ? `<span class="decision-shortage-badge num">現金不足（必要${formatMan(cost)}）</span>` : ''}
          </div>
          <div class="decision-tags">${tagsHtml}</div>
        </button>
      `;
    })
    .join('');

  const conflictBannerHtml = ev.isExecutiveConflict
    ? `
    <div class="exec-conflict-banner">
      <span class="exec-conflict-vs">
        <svg class="ic ic-xs"><use href="#ic-zap"></use></svg>
        <span>役員意見対立（二者択一）</span>
      </span>
      <span class="num">事務長 ${ensureExecutivesState(state).admin.loyalty} vs 看護部長 ${ensureExecutivesState(state).nursing.loyalty}</span>
    </div>`
    : '';

  const bodyHtml = `
    ${conflictBannerHtml}
    <div class="decision-meta">
      <span class="decision-code num">${ev.code} // ${currentLabel} ${ev.isExecutiveConflict ? '役員対立決裁' : '経営決裁'}</span>
      <span class="decision-dept">${ev.dept}</span>
    </div>
    <div class="decision-header-box">
      <div class="decision-header-top">
        <svg class="ic ic-xs"><use href="#ic-clipboard"></use></svg>
        <span>院長承認依頼（選択後、当月決算へ反映）</span>
      </div>
      <h4 class="decision-title">${ev.title}</h4>
      <p class="decision-desc">${ev.desc}</p>
    </div>
    <div class="decision-advisor-box">
      <div class="decision-advisor-head">
        <svg class="ic ic-xs"><use href="#ic-briefcase"></use></svg>
        <span>経営企画室 参謀からの補足</span>
      </div>
      <p class="decision-advisor-term">${glossaryText}</p>
      <p class="decision-advisor-note ${dynamicNote.cls} num">${dynamicNote.text}</p>
    </div>
    <div class="decision-cash-line">
      <span>現在の手元現金 / 月末予測残高</span>
      <strong class="num">${formatManYen(state.cash)} / ${formatManYen(proj.projectedEndCash)}</strong>
    </div>
    <div class="decision-options" id="decision-options-wrap">
      ${optButtonsHtml}
    </div>
  `;

  openModal({
    title: ev.isExecutiveConflict ? '役員意見対立（二者択一決裁）' : '経営決裁（稟議承認）',
    bodyHtml,
    footerHtml: `<span style="font-size:11px;color:#64748b;width:100%;text-align:center;">いずれかの対応案をタップして決裁し、当月決算を実行します</span>`,
    lockClose: true
  });

  document.getElementById('decision-options-wrap').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-opt-idx]');
    if (!btn || btn.disabled) return;
    const opt = ev.options[Number(btn.dataset.optIdx)];
    if (!opt) return;

    // 決裁コストの即時引き落としと効果適用（当月の経営計算へ即反映）
    if (opt.cost && opt.cost > 0) {
      state.cash -= opt.cost;
      state.monthlySpotSpend += opt.cost;
    }
    state.lastDecisionId = ev.id;
    const summaryText = opt.apply(state);
    addLog('info', `【決裁】${summaryText}`, currentLabel);

    // そのまま当月の月次決算を実行
    executeMonthSettlement({
      title: ev.title,
      dept: ev.dept,
      choiceLabel: `${opt.code}：${opt.label}`,
      summaryText
    });
  });
}

export function showExecutiveAlertQueue(alerts, onDone) {
  if (!Array.isArray(alerts) || alerts.length === 0) {
    if (typeof onDone === 'function') onDone();
    return;
  }
  const [head, ...rest] = alerts;
  const def = EXECUTIVES_DEF[head.execId] || EXECUTIVES_DEF.admin;
  const isRampage = head.kind === 'rampage';
  const ex = ensureExecutivesState(state)[head.execId];
  const effectsHtml = (head.effects || [])
    .map((line) => `<div class="event-item ${isRampage ? 'danger' : 'warn'}">${line}</div>`)
    .join('');

  const bodyHtml = `
    <div class="exec-alert-hero ${isRampage ? 'is-rampage' : ''}">
      <div class="exec-alert-top">
        <div class="exec-alert-title-wrap">
          <span class="exec-icon-box"><svg class="ic ic-xs"><use href="#${def.icon}"></use></svg></span>
          <strong>${head.title}</strong>
        </div>
        <span class="exec-alert-badge">${isRampage ? '暴走発動' : '予兆警告'}</span>
      </div>
      <p class="exec-alert-speech">${head.speech}</p>
      <div class="exec-alert-effects">
        <span class="num" style="font-size:11px;color:#475569;">${def.role}（${def.focus}） // 現在忠誠度：<strong>${ex ? ex.loyalty : 0}</strong> / 100</span>
      </div>
    </div>
    <div>
      <div class="section-heading" style="padding: 0 0 6px;">${isRampage ? '独断実行された影響' : '現在の警告・今後のリスク'}</div>
      <div class="event-card-list">${effectsHtml}</div>
    </div>
  `;

  const nextLabel = rest.length > 0 ? `次の役員報告を確認（残${rest.length}件）` : '確認して経営へ戻る';
  openModal({
    title: isRampage ? `緊急報告：${def.role}の独断暴走` : `役員警告：${def.role}からの異議申立て`,
    bodyHtml,
    footerHtml: `<button type="button" class="btn ${isRampage ? 'btn-danger-sm' : 'btn-primary-sm'}" id="modal-exec-alert-ok">${nextLabel}</button>`,
    lockClose: true
  });

  document.getElementById('modal-exec-alert-ok').addEventListener('click', () => {
    if (rest.length > 0) {
      showExecutiveAlertQueue(rest, onDone);
    } else if (typeof onDone === 'function') {
      onDone();
    } else {
      closeModal();
    }
  });
}

export function showMonthlyReportModal(record, proj, events, newlyAchieved, decisionResult, triggerMidtermSummary = false, execAlerts = []) {
  const achievedBanner = newlyAchieved
    ? `<div class="victory-banner"><h4>${newlyAchieved.title}</h4><p>${newlyAchieved.desc} 引き続きエンドレスで病院経営を継続できます。</p></div>`
    : '';

  const decisionBanner = decisionResult
    ? `<div class="decision-result-box"><strong>今月の経営決裁（${decisionResult.dept}）：${decisionResult.choiceLabel}</strong><span>${decisionResult.summaryText}</span></div>`
    : '';

  const eventsHtml =
    events.length > 0
      ? `<div class="event-card-list">${events
          .map((ev) => `<div class="event-item ${ev.type}">${ev.text}</div>`)
          .join('')}</div>`
      : '<div class="event-item">今月の重大なインシデント・突発離職は発生しませんでした。</div>';

  const bodyHtml = `
    ${achievedBanner}
    ${decisionBanner}
    <div class="report-hero">
      <div class="report-hero-box">
        <span>当月営業利益（発生）</span>
        <strong class="num ${record.operatingProfit >= 0 ? 'positive' : 'negative'}">${formatManYen(record.operatingProfit, true)}</strong>
      </div>
      <div class="report-hero-box">
        <span>月末手元現金</span>
        <strong class="num ${record.endCash < 800 ? 'warning-text' : ''}">${formatManYen(record.endCash)}</strong>
      </div>
    </div>

    <div class="fin-block">
      <div class="fin-block-title">
        <span>${record.label} 決算サマリー</span>
        <span class="num">${record.tierLabel} / 稼働 ${record.occupancy}%</span>
      </div>
      <table class="fin-table">
        <tbody>
          <tr><td>今月入金（2ヶ月前診療報酬）</td><td class="val num positive">${formatMan(record.inflow, true)}</td></tr>
          <tr><td>当月総キャッシュアウト</td><td class="val num negative">-${formatMan(record.outflow)}</td></tr>
          <tr class="total-row">
            <td>純キャッシュ増減</td>
            <td class="val num ${record.netCashChange >= 0 ? 'positive' : 'negative'}">${formatMan(record.netCashChange, true)}</td>
          </tr>
          <tr><td>当月確定収益（2ヶ月後入金予定）</td><td class="val num">${formatMan(record.revenue)}</td></tr>
          <tr><td>平均在院日数 / 単価係数</td><td class="val num">${record.alos.toFixed(1)}日 / ${proj.alosUnitMod.toFixed(2)}x</td></tr>
          <tr><td>月末疲労度 / 医療の質</td><td class="val num">${record.fatigue}% / ${record.quality}</td></tr>
        </tbody>
      </table>
    </div>

    <div>
      <div class="section-heading" style="padding: 0 0 6px;">決算後イベント・リスク判定</div>
      ${eventsHtml}
    </div>
  `;

  const hasExecAlerts = Array.isArray(execAlerts) && execAlerts.length > 0;
  const footerBtnText = hasExecAlerts
    ? `役員からの重要報告を確認（${execAlerts.length}件）`
    : triggerMidtermSummary
      ? '36ヶ月 中期決算・総合評価を見る'
      : '翌月の経営へ進む';
  openModal({
    title: `${record.label} 月次決算レポート`,
    bodyHtml,
    footerHtml: `<button type="button" class="btn btn-primary-sm" id="modal-ok-btn">${footerBtnText}</button>`,
    lockClose: hasExecAlerts
  });

  document.getElementById('modal-ok-btn').addEventListener('click', () => {
    const proceedAfterAlerts = () => {
      if (triggerMidtermSummary) {
        showChronicleSummaryModal('36ヶ月 中期決算・総合経営総括');
      } else {
        closeModal();
      }
    };
    if (hasExecAlerts) {
      showExecutiveAlertQueue(execAlerts, proceedAfterAlerts);
    } else {
      proceedAfterAlerts();
    }
  });
}

export function showStagePromotionModal(stageNum) {
  const info = HOSPITAL_STAGES[stageNum];
  const isS2 = stageNum === 2;
  const unlocksHtml = isS2
    ? `
      <div class="briefing-point-box">
        <div class="briefing-point-title"><span>新病棟建設（+50床 一括増床）</span><span class="num">8,500万円</span></div>
        <p class="briefing-point-desc">10床単位に加え、50床ブロックの大型増床が可能になりました。</p>
      </div>
      <div class="briefing-point-box">
        <div class="briefing-point-title"><span>一括採用UI ＆ 地域医療支援病院加算</span><span>+5 / +10 / 自動補充</span></div>
        <p class="briefing-point-desc">人事タブで複数名の同時採用と7対1安全枠補充が解放され、広域医療圏からの集患（需要パイ×1.65）が始まります。</p>
      </div>
      <div class="briefing-point-box is-warn">
        <div class="briefing-point-title"><span>新たな課題：組織ガバナンス（縦割り摩擦）</span><span>投資タブ解放</span></div>
        <p class="briefing-point-desc">100床超の組織肥大化により部門間摩擦が発生します。組織マネジメント施策で統治してください。</p>
      </div>
    `
    : `
      <div class="briefing-point-box">
        <div class="briefing-point-title"><span>救命救急センター開設（三次救急・ICU）</span><span class="num">1億5,000万円</span></div>
        <p class="briefing-point-desc">地域最後の砦となる高度救命体制。固定救命加算+1,400万＆重症加算で圧倒的収益を生みます。</p>
      </div>
      <div class="briefing-point-box">
        <div class="briefing-point-title"><span>周辺病院 M&A 統合（+100床）</span><span class="num">1億8,000万円</span></div>
        <p class="briefing-point-desc">近隣中小病院を統合し、病床+100床・職員48名・地域需要パイを一挙に獲得します（6ヶ月PMI負荷あり）。</p>
      </div>
      <div class="briefing-point-box">
        <div class="briefing-point-title"><span>広域基幹病院スケール ＆ 500床制覇へ</span><span>需要パイ ×2.80</span></div>
        <p class="briefing-point-desc">スター医師在籍枠も最大6〜7名へ拡大。500床の巨大基幹病院完成を目指してください。</p>
      </div>
    `;

  const bodyHtml = `
    <div class="briefing-header-card">
      <div class="briefing-emblem"><svg class="ic"><use href="#ic-flag"></use></svg></div>
      <div>
        <div class="briefing-heading-kicker">HOSPITAL STAGE PROMOTION</div>
        <h4 class="briefing-heading-title">${info.label}「${info.name}」へ昇格</h4>
      </div>
    </div>
    <p class="briefing-lead">病床数が ${state.beds}床 に到達し、当院の格付けが進化しました。大病院フェーズの新たな権限と経営課題が解放されます。</p>
    <div class="briefing-points">${unlocksHtml}</div>
  `;

  openModal({
    title: `${info.label} 昇格記念通知`,
    bodyHtml,
    footerHtml: `<button type="button" class="btn btn-primary-sm" id="modal-stage-ok">経営へ戻る</button>`
  });
  document.getElementById('modal-stage-ok').addEventListener('click', closeModal);
}

export function showChronicleSummaryModal(customTitle = '病院沿革・総合経営総括') {
  const proj = calculateMonthProjection(state);
  const rankInfo = evaluateHospitalRank(state, proj);
  const chronicle = Array.isArray(state.chronicle) ? state.chronicle : [];
  const timelineHtml = chronicle
    .slice()
    .reverse()
    .map(
      (ev) => `
      <div class="chronicle-node ${ev.major ? 'is-major' : ''}">
        <div class="chronicle-node-head">
          <span class="chronicle-date num">${ev.dateLabel}（${ev.turn}ヶ月目）</span>
          <span class="chronicle-tag">${ev.tag}</span>
        </div>
        <div class="chronicle-title">${ev.title}</div>
        <div class="chronicle-detail">${ev.detail}</div>
      </div>`
    )
    .join('');

  const modeTagLabel = isPublicMode(state)
    ? (state.publicIndepCorp ? '自治体立・公立（独法化済）' : '自治体立・公立病院')
    : '民間医療法人';
  const modeSubMetric = isPublicMode(state)
    ? `実質黒字 ${state.realProfitYears || 0}年達成 / 信頼度 ${Math.round(state.publicTrust || 60)}pt`
    : `銀行格付 ${proj.bankRating.grade} / スター医師 ${(state.starDoctors || []).length}名`;

  const bodyHtml = `
    <div class="rank-hero-card">
      <div class="rank-emblem rank-${rankInfo.rank}">
        <span class="rank-emblem-letter num">${rankInfo.rank}</span>
        <span class="rank-emblem-sub">RANK</span>
      </div>
      <div class="rank-hero-info">
        <div class="rank-kicker">${modeTagLabel} / ${proj.region.name} / ${proj.stageInfo.name}</div>
        <h4 class="rank-title">${rankInfo.label}</h4>
        <div class="rank-score-line num">総合評価スコア：<strong>${rankInfo.totalScore} / 100点</strong>（規模${rankInfo.breakdown.bedScore}・財務${rankInfo.breakdown.financeScore}・信頼${rankInfo.breakdown.brandScore}・体制${rankInfo.breakdown.orgScore}）</div>
      </div>
    </div>

    <div class="summary-stat-grid">
      <div class="summary-stat-box">
        <span>病床数 / 看護基準</span>
        <strong class="num">${state.beds}床 / ${proj.tier.label}</strong>
        <small>${proj.stageInfo.label}（${state.turn}ヶ月目）</small>
      </div>
      <div class="summary-stat-box">
        <span>累計治療・救命患者数</span>
        <strong class="num">${(state.totalPatientsTreated || 0).toLocaleString('ja-JP')}名</strong>
        <small class="num">地域支持率 ${proj.regionalSupport}% / 質 ${proj.effectiveQuality}</small>
      </div>
      <div class="summary-stat-box">
        <span>手元現金（キャッシュ）</span>
        <strong class="num">${formatManYen(state.cash)}</strong>
        <small class="num">売掛金 ${formatMan(state.receivables[0] + state.receivables[1])}</small>
      </div>
      <div class="summary-stat-box">
        <span>累積営業利益（就任来）</span>
        <strong class="num ${state.cumulativeOperatingProfit >= 0 ? 'positive' : 'negative'}">${formatManYen(state.cumulativeOperatingProfit, true)}</strong>
        <small class="num">${modeSubMetric}</small>
      </div>
    </div>

    <div>
      <div class="section-heading" style="padding: 0 0 6px;">病院沿革（ヒストリー年表・最新順）</div>
      <div class="chronicle-timeline">${timelineHtml || '<div class="star-empty">沿革記録はまだありません。</div>'}</div>
    </div>
  `;

  openModal({
    title: customTitle,
    bodyHtml,
    footerHtml: `<button type="button" class="btn btn-primary-sm" id="modal-chronicle-close">経営を続ける</button>`
  });
  document.getElementById('modal-chronicle-close').addEventListener('click', closeModal);
}

export function showGameOverModal(info, events) {
  const title = info.isAssemblyDismissal
    ? '院長解任：議会不信任決議'
    : info.isKurojiTosan
      ? '経営破綻：黒字倒産'
      : '経営破綻：資金ショート';
  const bannerBody = info.isAssemblyDismissal
    ? `${info.label}の時点で議会・市民からの地域信頼度が <strong>${info.publicTrust}pt（20pt以下）</strong> へ低下し、市議会の不信任決議により病院事業管理者を解任されました。`
    : info.isKurojiTosan
      ? `累積営業利益は <strong>${formatManYen(info.cumulativeProfit, true)}</strong>（当月営業利益 ${formatManYen(info.lastOperatingProfit, true)}）の黒字であり、未回収の診療報酬（売掛金）が <strong>${formatManYen(info.receivablesTotal)}</strong> 残っていましたが、2ヶ月遅れ入金を待てずに手元現金が尽きました。`
      : `${info.label}の決算において手元現金が ${formatManYen(info.endCash)} となり、給与・仕入の支払いが不能になりました。`;

  const eventsHtml =
    events.length > 0
      ? `<div class="event-card-list">${events
          .map((ev) => `<div class="event-item ${ev.type}">${ev.text}</div>`)
          .join('')}</div>`
      : '';

  const bodyHtml = `
    <div class="gameover-banner">
      <h4>${title}</h4>
      <p>${bannerBody}</p>
    </div>
    ${eventsHtml}
    <div class="fin-block">
      <div class="fin-block-title"><span>最終経営リザルト</span></div>
      <table class="fin-table">
        <tbody>
          <tr><td>存続期間</td><td class="val num">${info.turn}ヶ月（${info.label}まで）</td></tr>
          <tr><td>最終病床数 / 看護基準</td><td class="val num">${info.beds}床 / ${info.tierLabel}</td></tr>
          <tr><td>最終現金残高</td><td class="val num negative">${formatManYen(info.endCash)}</td></tr>
          <tr><td>未回収売掛金（2ヶ月分）</td><td class="val num">${formatManYen(info.receivablesTotal)}</td></tr>
          <tr><td>累積営業利益</td><td class="val num ${info.cumulativeProfit >= 0 ? 'positive' : 'negative'}">${formatManYen(info.cumulativeProfit, true)}</td></tr>
        </tbody>
      </table>
    </div>
  `;

  openModal({
    title,
    bodyHtml,
    footerHtml: `<button type="button" class="btn btn-primary-sm" id="modal-restart-btn">新しい病院で再挑戦する</button>`,
    lockClose: true
  });

  document.getElementById('modal-restart-btn').addEventListener('click', () => {
    resetGame({ showBriefing: true });
  });
}

export function showBriefingModal(stepIdx = 0) {
  const total = BRIEFING_SLIDES.length;
  const idx = clamp(stepIdx, 0, total - 1);
  const slide = BRIEFING_SLIDES[idx];
  const isFirst = idx === 0;
  const isLast = idx === total - 1;

  const segsHtml = BRIEFING_SLIDES.map((_, i) => {
    const cls = i < idx ? 'is-done' : i === idx ? 'is-current' : '';
    return `<div class="briefing-seg ${cls}"></div>`;
  }).join('');

  const bodyHtml = `
    <div class="briefing-meta-row">
      <span class="briefing-doc-code">${slide.docCode}</span>
      <span class="briefing-step-count num">STEP ${idx + 1} / ${total}</span>
    </div>
    <div class="briefing-progress" aria-hidden="true">${segsHtml}</div>
    <div class="briefing-header-card">
      <div class="briefing-emblem ${slide.emblemClass}">
        <svg class="ic"><use href="#${slide.icon}"></use></svg>
      </div>
      <div>
        <div class="briefing-heading-kicker">${slide.kicker}</div>
        <h4 class="briefing-heading-title">${slide.title}</h4>
      </div>
    </div>
    <p class="briefing-lead">${slide.lead}</p>
    ${slide.contentHtml}
  `;

  const startLabel = state.turn === 1 && state.history.length === 0 ? '経営を開始する' : '経営へ戻る';
  const leftBtnHtml = isFirst
    ? `<button type="button" class="btn btn-subtle" id="briefing-skip-btn">スキップ</button>`
    : `<button type="button" class="btn btn-outline" id="briefing-prev-btn"><svg class="ic ic-xs"><use href="#ic-arrow-left"></use></svg><span>戻る</span></button>`;

  const rightBtnHtml = isLast
    ? `<button type="button" class="btn btn-primary-sm" id="briefing-start-btn"><svg class="ic ic-xs"><use href="#ic-check"></use></svg><span>${startLabel}</span></button>`
    : `<button type="button" class="btn btn-primary-sm" id="briefing-next-btn"><span>次へ（${idx + 2}/${total}）</span><svg class="ic ic-xs"><use href="#ic-arrow-right"></use></svg></button>`;

  const skipRowHtml = !isFirst && !isLast
    ? `<div class="briefing-skip-row"><button type="button" class="btn-skip-text" id="briefing-skip-btn">引き継ぎをスキップ</button></div>`
    : '';

  const footerHtml = `
    <div class="briefing-footer-main">
      ${leftBtnHtml}
      ${rightBtnHtml}
    </div>
    ${skipRowHtml}
  `;

  openModal({
    title: '前任院長からの経営引き継ぎ',
    bodyHtml,
    footerHtml,
    footerClass: 'is-briefing',
    onClose: markBriefingSeen
  });

  const btnPrev = document.getElementById('briefing-prev-btn');
  const btnNext = document.getElementById('briefing-next-btn');
  const btnSkip = document.getElementById('briefing-skip-btn');
  const btnStart = document.getElementById('briefing-start-btn');

  if (btnPrev) btnPrev.addEventListener('click', () => showBriefingModal(idx - 1));
  if (btnNext) btnNext.addEventListener('click', () => showBriefingModal(idx + 1));
  if (btnSkip) btnSkip.addEventListener('click', closeModal);
  if (btnStart) btnStart.addEventListener('click', closeModal);
}

export function showResetConfirmModal() {
  openModal({
    title: 'データの初期化',
    bodyHtml: '<p style="margin:0;">現在の経営データをすべて削除し、1年目 4月（50床）からやり直します。よろしいですか？</p>',
    footerHtml: `
      <button type="button" class="btn btn-outline" id="modal-reset-cancel">キャンセル</button>
      <button type="button" class="btn btn-danger-outline" id="modal-reset-confirm">初期化する</button>
    `
  });
  document.getElementById('modal-reset-cancel').addEventListener('click', closeModal);
  document.getElementById('modal-reset-confirm').addEventListener('click', () => {
    resetGame({ showBriefing: true });
    showToast('経営データを初期化しました');
  });
}

export function showModeSelectModal({ nextShowBriefing = false } = {}) {
  const cardsHtml = Object.values(HOSPITAL_MODES)
    .map((m) => {
      const bulletsHtml = (m.tags || [])
        .map((b) => `<span class="effect-pill ${b.type}">${b.text}</span>`)
        .join('');
      return `
        <button type="button" class="mode-select-card ${m.id === 'public' ? 'is-public' : ''}" data-select-mode="${m.id}">
          <div class="region-select-head">
            <div>
              <div class="region-select-name">${m.name}</div>
              <div style="font-size:11px;font-weight:600;color:#64748b;margin-top:2px;">${m.roleTitle}</div>
            </div>
            <span class="region-diff-badge ${m.diffClass}">${m.difficulty}</span>
          </div>
          <p class="region-select-desc">${m.desc}</p>
          <div class="decision-tags">${bulletsHtml}</div>
        </button>
      `;
    })
    .join('');

  const activeSlot = getActiveSlotId();
  const bodyHtml = `
    <div class="mode-slot-bar">
      <span class="num">新規保存先：<strong>スロット ${activeSlot}</strong></span>
      <button type="button" class="btn btn-subtle btn-xs" id="btn-mode-switch-slot">別スロットを選択 / ロード</button>
    </div>
    <p class="help-caption" style="margin-bottom:4px;">病院の開設主体（経営モード）を選択してください。モードにより税務・補助金・採用や投資の意思決定スピードが大きく異なります。</p>
    <div class="mode-select-list" id="mode-select-list">${cardsHtml}</div>
  `;

  openModal({
    title: '開設主体（経営モード）の選択',
    bodyHtml,
    footerHtml: `<span style="font-size:11px;color:#64748b;width:100%;text-align:center;">モード選択後、立地する医療圏を選択します</span>`,
    lockClose: true
  });

  document.getElementById('btn-mode-switch-slot').addEventListener('click', () => {
    showSaveManagerModal({ isStartup: true });
  });

  document.getElementById('mode-select-list').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-select-mode]');
    if (!btn) return;
    const modeId = btn.dataset.selectMode === 'public' ? 'public' : 'private';
    setState(createInitialState('suburb_aging', false, modeId, true));
    uiState.convertSourceUnit = 'general';
    uiState.activeStaffSubTab = 'general';
    uiState.advisorViewMode = 'auto';
    uiState.simParams.initialized = false;
    saveState();
    uiHooks.renderAll();
    showRegionSelectModal({ nextShowBriefing });
  });
}

export function showRegionSelectModal({ nextShowBriefing = false } = {}) {
  const cardsHtml = Object.values(REGIONS)
    .map((reg) => {
      const domHtml = WARD_UNIT_ORDER.map((id) => {
        const d = reg.domains[id];
        const comp = getCompetitionLabel(d.competition);
        return `<div class="region-mini-dom num"><span>${WARD_UNITS[id].shortName}</span><span class="unit-comp-badge ${comp.cls}">${d.potentialPatients}床 / ${comp.text.replace('（空白）', '')}</span></div>`;
      }).join('');

      return `
        <button type="button" class="region-select-card" data-select-region="${reg.id}">
          <div class="region-select-head">
            <span class="region-select-name">${reg.name}</span>
            <span class="region-diff-badge ${reg.diffClass}">${reg.difficulty}</span>
          </div>
          <p class="region-select-desc">${reg.summary}</p>
          <div class="region-mini-domains">${domHtml}</div>
        </button>
      `;
    })
    .join('');

  const bodyHtml = `
    <p class="help-caption" style="margin-bottom:4px;">就任する病院の立地（二次医療圏）を選択してください。医療圏ごとに4診療領域の需要規模と競合の強さが異なります。</p>
    <div class="region-select-list" id="region-select-list">${cardsHtml}</div>
  `;

  openModal({
    title: '医療圏（立地エリア）の選択',
    bodyHtml,
    footerHtml: `<button type="button" class="btn btn-outline" id="btn-random-region">ランダムに医療圏を決定</button>`,
    lockClose: true
  });

  const finalizeRegion = (regId) => {
    const reg = REGIONS[regId] || REGIONS.suburb_aging;
    const pubMode = isPublicMode(state);
    state.regionId = reg.id;
    state.regionSelected = true;
    state.modeSelected = true;
    state.logs = [
      {
        monthLabel: '1年目 4月',
        type: 'info',
        text: pubMode
          ? `「${reg.name}」の自治体立・公立病院（50床・二次救急保有）の事業管理者に就任しました。公募・議会承認ラグと割高な人件費を乗り越え、繰入金に頼らない実質黒字を目指してください。`
          : `「${reg.name}」の民間医療法人（50床・10対1）の理事長に就任しました。スピード経営と3月法人税・銀行格付けを見据え、地域を代表する病院へ成長させてください。`
      }
    ];
    state.chronicle = [
      {
        turn: 1,
        dateLabel: '1年目 4月',
        tag: '就任',
        title: pubMode
          ? `${reg.name}・公立病院 事業管理者就任（50床）`
          : `${reg.name}・民間医療法人 理事長就任（50床）`,
        detail: pubMode
          ? '二次救急体制保有・手元現金2,500万円で自治体立病院の経営を引き継ぎました。'
          : '看護基準10対1・手元現金2,000万円で地域急性期病院の経営を引き継ぎました。',
        major: true
      }
    ];
    saveState();
    uiHooks.renderAll();
    if (nextShowBriefing && !state.briefingSeen) {
      showBriefingModal(0);
    } else {
      closeModal();
    }
    showToast(`${HOSPITAL_MODES[state.hospitalMode].shortLabel}・${reg.name}で経営開始`);
  };

  document.getElementById('region-select-list').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-select-region]');
    if (!btn) return;
    finalizeRegion(btn.dataset.selectRegion);
  });

  document.getElementById('btn-random-region').addEventListener('click', () => {
    const keys = Object.keys(REGIONS);
    const picked = keys[Math.floor(Math.random() * keys.length)];
    finalizeRegion(picked);
  });
}

export function showRegionMapModal() {
  const proj = calculateMonthProjection(state);
  const reg = proj.region;
  const rowsHtml = WARD_UNIT_ORDER.map((id) => {
    const ds = proj.domainStats[id];
    const uDef = WARD_UNITS[id];
    const comp = getCompetitionLabel(ds.competition);
    const transferNote = id === 'community' && ds.internalTransfer > 0 ? `（うち院内転棟 +${ds.internalTransfer}人）` : '';
    return `
      <div class="region-map-row">
        <div class="region-map-row-head">
          <span>${uDef.name}</span>
          <span class="unit-comp-badge ${comp.cls}">${comp.text}</span>
        </div>
        <div class="region-map-metrics num">
          <div><span>地域潜在需要</span><strong>${ds.potentialPatients}床相当</strong></div>
          <div><span>当院の獲得上限</span><strong>${ds.maxPatients}人</strong></div>
          <div><span>当院配置 / 稼働</span><strong>${ds.beds}床 / ${ds.units > 0 ? Math.round(ds.actualRate * 100) + '%' : '未配置'}</strong></div>
        </div>
        ${transferNote ? `<div style="font-size:10.5px;color:#0369a1;margin-top:4px;" class="num">${transferNote}</div>` : ''}
      </div>
    `;
  }).join('');

  const bodyHtml = `
    <div class="decision-header-box">
      <div class="decision-header-top">
        <svg class="ic ic-xs"><use href="#ic-map"></use></svg>
        <span>二次医療圏 競合分析（${reg.difficulty}）</span>
      </div>
      <h4 class="decision-title">${reg.name}</h4>
      <p class="decision-desc">${reg.summary}</p>
    </div>
    <div class="decision-cash-line">
      <span>当院の地域支持率 / 医療圏シェア</span>
      <strong class="num">${proj.regionalSupport}% / ${proj.regionSharePct}%</strong>
    </div>
    <div class="region-map-table">${rowsHtml}</div>
    <p class="help-caption" style="margin:0;">同じ領域の病床だけを増やすと「当院の獲得上限」に達して空きベッドが増えます。「投資・融資」タブから競合の弱い領域へ10床単位で転換するのが有効です。</p>
  `;

  openModal({
    title: '医療圏 競合マップ',
    bodyHtml,
    footerHtml: `<button type="button" class="btn btn-primary-sm" id="modal-region-close">閉じる</button>`
  });
  document.getElementById('modal-region-close').addEventListener('click', closeModal);
}

export function showMigrationNoticeModal() {
  const bodyHtml = `
    <div class="decision-result-box">
      <strong>STEP 2（医療圏・病棟ユニット・バランス改定）を適用しました</strong>
      <span>既存のセーブデータは安全に引き継がれています（初期医療圏：郊外ベッドタウン／既存病床は一般急性期ユニットとして編成済み）。</span>
    </div>
    <p style="margin:0;font-size:12.5px;color:#475569;line-height:1.55;">
      このまま既存の経営データで続行することも、新しい4種類の医療圏を選んで1年目4月から新規スタートすることも可能です。
    </p>
  `;
  openModal({
    title: 'アップデート移行のお知らせ',
    bodyHtml,
    footerHtml: `
      <button type="button" class="btn btn-outline" id="modal-mig-reset">医療圏を選び直す</button>
      <button type="button" class="btn btn-primary-sm" id="modal-mig-continue">既存データで続行</button>
    `
  });
  document.getElementById('modal-mig-continue').addEventListener('click', () => {
    state.schemaVersion = SCHEMA_VERSION;
    saveState();
    closeModal();
  });
  document.getElementById('modal-mig-reset').addEventListener('click', () => {
    resetGame({ showBriefing: true });
  });
}

// ==========================================================================
// 3スロット・セーブデータ管理＆引き継ぎモーダル
// ==========================================================================
export function showSaveManagerModal({ isStartup = false } = {}) {
  const activeSlot = getActiveSlotId();
  const slots = listSaveSlots();
  const currentCode = exportSaveCode(state);
  const dateStr = formatDateLabel(state.year, state.month);
  let selectedRestoreSlot = activeSlot;
  let pendingDeleteSlot = null;

  const formatSlotMode = (summary) =>
    summary.hospitalMode === 'public'
      ? (summary.publicIndepCorp ? '公立（独法化済）' : '公立')
      : '民間';

  const slotsHtml = slots
    .map((sl) => {
      const isCurrent = sl.slotId === activeSlot;
      if (sl.empty) {
        return `
          <div class="save-slot-card is-empty ${isCurrent ? 'is-active' : ''}" data-slot-card="${sl.slotId}">
            <div class="save-slot-head">
              <div class="save-slot-id-wrap">
                <span class="save-slot-num num">スロット ${sl.slotId}</span>
                ${isCurrent ? '<span class="save-slot-badge">選択中</span>' : '<span class="save-slot-badge is-empty">空き</span>'}
              </div>
              <button type="button" class="btn btn-primary-sm btn-xs" data-slot-action="start" data-slot-id="${sl.slotId}">新規開始</button>
            </div>
            <div class="save-slot-meta">空きデータ（タップして新しい病院経営を開始）</div>
          </div>
        `;
      }
      const s = sl.summary;
      const modeText = formatSlotMode(s);
      const statusSuffix = s.isGameOver ? '［終了］' : '';
      return `
        <div class="save-slot-card ${isCurrent ? 'is-active' : ''}" data-slot-card="${sl.slotId}">
          <div class="save-slot-head">
            <div class="save-slot-id-wrap">
              <span class="save-slot-num num">スロット ${sl.slotId}</span>
              ${isCurrent ? '<span class="save-slot-badge is-playing">プレイ中</span>' : '<span class="save-slot-badge">保存済</span>'}
            </div>
            <div class="save-slot-actions">
              ${
                isCurrent && !isStartup
                  ? `<button type="button" class="btn btn-outline btn-xs" data-slot-action="save-now" data-slot-id="${sl.slotId}">手動セーブ</button>`
                  : `<button type="button" class="btn btn-primary-sm btn-xs" data-slot-action="load" data-slot-id="${sl.slotId}">${isCurrent ? '続きから再開' : '切替・ロード'}</button>`
              }
              <button type="button" class="btn btn-danger-outline btn-xs" data-slot-action="ask-delete" data-slot-id="${sl.slotId}">削除</button>
            </div>
          </div>
          <div class="save-slot-meta num">${s.dateLabel} / ${modeText} / ${s.beds}床 / 現金 ${formatMan(s.cash)}${statusSuffix}</div>
          <div class="save-delete-confirm hidden" id="slot-del-confirm-${sl.slotId}">
            <span>スロット ${sl.slotId} のデータを完全に削除しますか？</span>
            <div class="save-delete-confirm-btns">
              <button type="button" class="btn btn-danger-sm btn-xs" data-slot-action="confirm-delete" data-slot-id="${sl.slotId}">削除実行</button>
              <button type="button" class="btn btn-subtle btn-xs" data-slot-action="cancel-delete" data-slot-id="${sl.slotId}">キャンセル</button>
            </div>
          </div>
        </div>
      `;
    })
    .join('');

  const restoreTargetPillsHtml = [1, 2, 3]
    .map(
      (id) =>
        `<button type="button" class="save-target-pill num ${id === selectedRestoreSlot ? 'active' : ''}" data-restore-slot="${id}">スロット ${id}</button>`
    )
    .join('');

  const bodyHtml = `
    <div class="save-section" style="padding-top:0;border-top:none;">
      <div class="save-section-title">セーブスロット一覧（全3枠・毎月末に自動保存）</div>
      <div class="save-slot-list" id="save-slot-list">${slotsHtml}</div>
    </div>

    <div class="save-section">
      <div class="save-section-title">バックアップ（現在のスロット ${activeSlot} を書き出し）</div>
      <p class="save-section-desc">機種変更やホーム画面アイコンの再追加前に、引き継ぎコードをコピーしてメモ帳などへ保存してください。</p>
      <div class="save-btn-row">
        <button type="button" class="btn btn-primary-sm btn-full" id="btn-copy-save-code">引き継ぎコードをコピー</button>
      </div>
      <textarea class="save-code-box num" id="save-export-code" rows="2" readonly aria-label="書き出し用引き継ぎコード">${currentCode}</textarea>
    </div>

    <div class="save-section">
      <div class="save-section-title">データ復元（引き継ぎコードを読み込み）</div>
      <div class="save-target-row">
        <span class="save-target-label">復元先スロット：</span>
        <div class="save-target-pills" id="save-restore-slot-pills">${restoreTargetPillsHtml}</div>
      </div>
      <textarea class="save-code-box num" id="save-import-input" rows="2" placeholder="保存しておいた引き継ぎコード（HSIM1:...）を貼り付け"></textarea>
      <div class="save-btn-row">
        <button type="button" class="btn btn-outline btn-full" id="btn-verify-save-import">内容を確認して復元</button>
      </div>
      <div class="save-preview-area hidden" id="save-import-preview"></div>
    </div>
  `;

  openModal({
    title: isStartup ? 'セーブスロット選択' : 'セーブスロット・データ引き継ぎ',
    bodyHtml,
    footerHtml: isStartup
      ? `<span style="font-size:11px;color:#64748b;width:100%;text-align:center;">再開するスロットを選ぶか、空きスロットで新規開始してください</span>`
      : `<button type="button" class="btn btn-outline" id="modal-save-close">閉じる</button>`,
    lockClose: isStartup
  });

  const closeBtn = document.getElementById('modal-save-close');
  if (closeBtn) closeBtn.addEventListener('click', closeModal);

  // スロット一覧アクション委譲
  document.getElementById('save-slot-list').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-slot-action]');
    if (!btn) return;
    const action = btn.dataset.slotAction;
    const slotId = Number(btn.dataset.slotId);

    if (action === 'save-now') {
      saveState(slotId);
      showToast(`スロット ${slotId}（${dateStr}）へ手動セーブしました`);
      showSaveManagerModal({ isStartup: false });
      return;
    }

    if (action === 'load') {
      const res = switchSaveSlot(slotId);
      uiHooks.renderAll();
      if (res.isNew) {
        showModeSelectModal({ nextShowBriefing: true });
      } else {
        closeModal();
        showToast(`スロット ${slotId} を読み込みました`);
      }
      return;
    }

    if (action === 'start') {
      switchSaveSlot(slotId);
      uiHooks.renderAll();
      showModeSelectModal({ nextShowBriefing: true });
      return;
    }

    if (action === 'ask-delete') {
      if (pendingDeleteSlot !== null) {
        const prevBox = document.getElementById(`slot-del-confirm-${pendingDeleteSlot}`);
        if (prevBox) prevBox.classList.add('hidden');
      }
      pendingDeleteSlot = slotId;
      const box = document.getElementById(`slot-del-confirm-${slotId}`);
      if (box) box.classList.remove('hidden');
      return;
    }

    if (action === 'cancel-delete') {
      const box = document.getElementById(`slot-del-confirm-${slotId}`);
      if (box) box.classList.add('hidden');
      pendingDeleteSlot = null;
      return;
    }

    if (action === 'confirm-delete') {
      const delRes = deleteSaveSlot(slotId);
      uiHooks.renderAll();
      showToast(`スロット ${slotId} のデータを削除しました`);
      showSaveManagerModal({ isStartup: isStartup || delRes.deletedActive });
    }
  });

  // 書き出しテキストエリアはタップで全選択
  const exportArea = document.getElementById('save-export-code');
  exportArea.addEventListener('focus', () => exportArea.select());

  // 引き継ぎコードをクリップボードへコピー（iOS Safari / PWAフォールバック対応）
  document.getElementById('btn-copy-save-code').addEventListener('click', async () => {
    const code = exportSaveCode(state);
    exportArea.value = code;
    let copied = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(code);
        copied = true;
      }
    } catch (e) {
      copied = false;
    }
    if (!copied) {
      try {
        exportArea.focus();
        exportArea.select();
        exportArea.setSelectionRange(0, code.length);
        copied = document.execCommand('copy');
      } catch (e) {
        copied = false;
      }
    }
    if (copied) {
      showToast(`スロット ${activeSlot} の引き継ぎコードをコピーしました`);
    } else {
      showToast('自動コピーできない環境です。枠内のコードを手動でコピーしてください', true);
    }
  });

  // 復元先スロット選択ピル
  const importInput = document.getElementById('save-import-input');
  const previewBox = document.getElementById('save-import-preview');
  const targetPillsWrap = document.getElementById('save-restore-slot-pills');
  targetPillsWrap.addEventListener('click', (e) => {
    const pill = e.target.closest('button[data-restore-slot]');
    if (!pill) return;
    selectedRestoreSlot = Number(pill.dataset.restoreSlot) || activeSlot;
    targetPillsWrap.querySelectorAll('.save-target-pill').forEach((p) => {
      p.classList.toggle('active', Number(p.dataset.restoreSlot) === selectedRestoreSlot);
    });
    if (!previewBox.classList.contains('hidden') && importInput.value.trim()) {
      showImportPreview(importInput.value);
    }
  });

  // 復元プレビュー表示ヘルパー
  function showImportPreview(rawText) {
    const parsed = parseSaveData(rawText);
    previewBox.classList.remove('hidden');
    if (!parsed.ok) {
      previewBox.className = 'save-preview-area is-error';
      previewBox.innerHTML = `<p class="save-preview-msg">${parsed.error}</p>`;
      return;
    }
    const st = parsed.state;
    const pMode = isPublicMode(st) ? (st.publicIndepCorp ? '公立（独法化済）' : '公立・自治体立') : '民間医療法人';
    const pDate = formatDateLabel(st.year, st.month);
    previewBox.className = 'save-preview-area is-ok';
    previewBox.innerHTML = `
      <div class="save-preview-title">復元対象データを確認（復元先：スロット ${selectedRestoreSlot}）</div>
      <div class="save-preview-meta num">${pDate} / ${pMode} / ${st.beds}床 / 現金 ${formatMan(st.cash)}</div>
      <p class="save-preview-warn">実行すると、スロット ${selectedRestoreSlot} を上記データで上書きし、そのスロットへ切り替えます。</p>
      <button type="button" class="btn btn-primary-sm btn-full" id="btn-confirm-save-restore">スロット ${selectedRestoreSlot} へ上書き復元する</button>
    `;
    document.getElementById('btn-confirm-save-restore').addEventListener('click', () => {
      const res = importSaveData(rawText, selectedRestoreSlot, { switchToTarget: true });
      if (!res.ok) {
        showToast(res.error, true);
        return;
      }
      uiHooks.renderAll();
      closeModal();
      showToast(`スロット ${selectedRestoreSlot} へ ${pDate}（${st.beds}床）を復元しました`);
    });
  }

  document.getElementById('btn-verify-save-import').addEventListener('click', () => {
    showImportPreview(importInput.value);
  });
}
