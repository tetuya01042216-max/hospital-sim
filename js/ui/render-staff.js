/* ==========================================================================
   人事タブ・実践シミュレーター・スター医師スカウト画面描画
   ========================================================================== */

import { formatMan, formatManYen } from '../utils.js';
import { MAX_BEDS, STAFF_DEFS, NURSE_TIERS, STAR_DOCTORS, getStarDoctorDef } from '../data/master.js';
import { state, uiState } from '../state/store.js';
import {
  getStarDoctorSlots,
  checkStarDoctorRequirement,
  getHireCost,
  isPublicMode,
  hasPendingLag,
  getSalaryMultiplier,
  requiredNursesForUnits
} from '../engine/projection.js';
import { syncSimParamsWithState, calculateWhatIfSimulation } from '../engine/simulator.js';

export function renderNursingSimulator(proj) {
  syncSimParamsWithState(proj, false);
  const sim = calculateWhatIfSimulation(state, proj, uiState.simParams);

  const simBadge = document.getElementById('sim-current-tier');
  simBadge.textContent = proj.tier.label;
  simBadge.className = `tier-badge inline tier-${proj.tier.id}`;

  const modeNote = isPublicMode(state)
    ? (state.publicIndepCorp ? '公立・独法化' : `公立直営・承認${sim.approvalMonths}M`)
    : '民間法人';
  document.getElementById('sim-patient-base').textContent =
    `現在実績：${state.beds}床 / 平均${proj.avgPatients.toFixed(1)}人 / 看護師${state.staff.nurse}名 / 在院${proj.alos.toFixed(1)}日（${modeNote}）`;

  // コントロールUI同期
  const addLabel = sim.addBeds > 0 ? `（+${sim.addBeds}床増床）` : '（現在値）';
  document.getElementById('sim-beds-readout').textContent =
    `${sim.targetBeds}床${addLabel} ／ 想定患者 ${sim.simAvgPatients.toFixed(1)}人`;

  const slider = document.getElementById('sim-beds-slider');
  slider.min = String(state.beds);
  slider.max = String(MAX_BEDS);
  slider.value = String(sim.targetBeds);

  document.querySelectorAll('#sim-bed-quick-btns .sim-chip-btn').forEach((btn) => {
    const act = btn.dataset.simBeds;
    if (act === 'reset') {
      btn.disabled = false;
    } else {
      btn.disabled = sim.targetBeds >= MAX_BEDS;
    }
  });

  document.querySelectorAll('#sim-occ-btns .sim-seg-btn').forEach((btn) => {
    btn.classList.toggle('active', Math.abs(Number(btn.dataset.simOcc) - sim.targetOccRate) < 0.005);
  });

  document.querySelectorAll('#sim-tier-btns .sim-seg-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.simTier === sim.targetTier.id);
  });

  // ①〜③ 試算結果カードの描画
  const nurseCardCls = sim.shortageMin > 0 ? 'is-warn' : sim.diffMin < 2 ? 'is-warn' : 'is-ok';
  const nurseStatusHtml = sim.shortageMin > 0
    ? `<div class="sim-res-alert is-warn num">あと ${sim.shortageMin}名 必要（安全推奨 +${sim.shortageSafe}名）</div>`
    : `<div class="sim-res-alert is-ok num">基準達成済み・余裕 +${sim.diffMin}名${sim.diffMin < 2 ? '（推奨+2名）' : ''}</div>`;
  const queuedNurseSub = sim.queuedNurses > 0 ? ` / 公募待+${sim.queuedNurses}名` : '';

  const cashCardCls = sim.cashGap < 0 ? 'is-danger' : sim.cashAfterBridge <= 0 ? 'is-warn' : 'is-ok';
  const cashAlertHtml = sim.cashGap < 0
    ? `<div class="sim-res-alert is-danger num">手元資金が ${formatManYen(Math.abs(sim.cashGap))} 不足（融資検討）</div>`
    : sim.cashAfterBridge <= 0
      ? `<div class="sim-res-alert is-warn num">2ヶ月入金待ちの先行資金が不足（融資推奨）</div>`
      : `<div class="sim-res-alert is-ok num">手元現金で着工可（残余 ${formatMan(sim.cashGap)}）</div>`;

  const cashBreakdown = sim.bedBuildCost > 0
    ? `採用費 ${formatMan(sim.hireCostMin)}（${sim.shortageMin}名）＋ 増床費 ${formatMan(sim.bedBuildCost)}`
    : sim.hireCostMin > 0
      ? `看護師採用費 ${formatMan(sim.hireCostMin)}（${sim.nurseHireUnit}万 × ${sim.shortageMin}名）`
      : `追加採用・増床の初期支出なし（安全+2名時は${formatMan(sim.initialCashSafe)}）`;

  const impactCardCls = sim.monthlyProfitImpact > 0 ? 'is-ok' : sim.monthlyProfitImpact < 0 ? 'is-danger' : '';
  const paybackText =
    sim.paybackMonths === 0
      ? '初期投資なし（即時効果）'
      : sim.paybackMonths !== null
        ? `約 ${sim.paybackMonths} ヶ月`
        : '回収困難（月次マイナス）';

  const commNote = sim.simUnits.community > 0 ? `・地域包括${sim.simUnits.community * 10}床(13対1固定)反映` : '';
  const lagSubNote = sim.isPublicLag ? `※公立直営：採用1M / 増床${sim.approvalMonths}M遅れ` : '';

  document.getElementById('sim-results-grid').innerHTML = `
    <div class="sim-res-pair">
      <div class="sim-res-card ${nurseCardCls}">
        <div class="sim-res-label">
          <span>① 必要看護師数（${sim.targetTier.label}）</span>
        </div>
        <div class="sim-res-main num">最低 ${sim.minRequired}名 <span style="font-size:11.5px;font-weight:600;color:var(--text-sub);">/ 安全 ${sim.safeRequired}名</span></div>
        <div class="sim-res-sub num">現在 ${sim.currentNurses}名在籍${queuedNurseSub}${commNote}</div>
        ${nurseStatusHtml}
      </div>

      <div class="sim-res-card ${cashCardCls}">
        <div class="sim-res-label">
          <span>② 初期必要キャッシュ</span>
        </div>
        <div class="sim-res-main num">${formatManYen(sim.initialCashNeeded)}</div>
        <div class="sim-res-sub num">${cashBreakdown}</div>
        ${cashAlertHtml}
      </div>
    </div>

    <div class="sim-res-card ${impactCardCls}">
      <div class="sim-res-label">
        <span>③ 月次収支インパクト（現在比）</span>
        <span class="num">${lagSubNote || `給与単価 ${proj.nurseUnitSalary}万/人`}</span>
      </div>
      <div class="sim-impact-rows">
        <div class="sim-impact-row">
          <span>診療報酬の増加見込み（目標基準・稼働反映）</span>
          <span class="num ${sim.revenueDelta >= 0 ? 'positive' : 'negative'}">${formatMan(sim.revenueDelta, true)}/月</span>
        </div>
        <div class="sim-impact-row">
          <span>看護師増員による人件費増（+${sim.shortageMin}名分）</span>
          <span class="num ${sim.addedNursePayroll > 0 ? 'negative' : ''}">${sim.addedNursePayroll > 0 ? '-' : ''}${formatMan(sim.addedNursePayroll)}/月</span>
        </div>
        <div class="sim-impact-row">
          <span>連動コスト増（材料費${Math.round(proj.materialRate * 100)}%・増床固定・管理費）</span>
          <span class="num ${sim.addedOtherCost > 0 ? 'negative' : sim.addedOtherCost < 0 ? 'positive' : ''}">${sim.addedOtherCost > 0 ? '-' + formatMan(sim.addedOtherCost) : formatMan(-sim.addedOtherCost, true)}/月</span>
        </div>
        <div class="sim-impact-row is-total">
          <span>差し引き 月間利益インパクト</span>
          <span class="num ${sim.monthlyProfitImpact >= 0 ? 'positive' : 'negative'}">${formatMan(sim.monthlyProfitImpact, true)}/月</span>
        </div>
      </div>
      <div class="sim-payback-bar">
        <span>初期投資の回収目安</span>
        <strong class="num ${sim.paybackMonths !== null && sim.paybackMonths <= 18 ? 'positive' : sim.paybackMonths === null ? 'negative' : ''}">${paybackText}</strong>
      </div>
    </div>
  `;

  // ④ 参謀ワンポイント判定
  const verdictBox = document.getElementById('sim-verdict-box');
  verdictBox.className = `sim-verdict-box level-${sim.verdict.level}`;
  verdictBox.innerHTML = `
    <div class="sim-verdict-head">
      <span class="sim-verdict-role">
        <svg class="ic ic-xs"><use href="#ic-briefcase"></use></svg>
        <span>経営参謀 ワンポイント判定</span>
      </span>
      <span class="sim-verdict-badge level-${sim.verdict.level}">${sim.verdict.badge}</span>
    </div>
    <p class="sim-verdict-text num">${sim.verdict.text}</p>
  `;

  // 仮定条件ベースの各基準早見表
  const tierTable = document.getElementById('tier-sim-table');
  tierTable.innerHTML = NURSE_TIERS.map((t) => {
    const req = requiredNursesForUnits(sim.simUnitPatients, t.ratio, Boolean(state.tertiaryErActive));
    const diff = state.staff.nurse - req;
    const maxAlosReq = t.id === '7' ? proj.tier7MaxAlos : t.maxAlos;
    const alosOk = proj.alos <= maxAlosReq;
    const isSelected = sim.targetTier.id === t.id;
    let statusHtml = '';
    if (diff >= 0 && alosOk) {
      statusHtml = `<span class="positive">達成 (+${diff})</span>`;
    } else if (diff < 0) {
      statusHtml = `<span class="negative">不足 ${Math.abs(diff)}名</span>`;
    } else {
      statusHtml = '<span class="warning-text">在院超過</span>';
    }

    const alosReqText = maxAlosReq < 90 ? ` / ${maxAlosReq.toFixed(1).replace(/\.0$/, '')}日以内` : '';
    return `
      <div class="tier-row ${isSelected ? 'is-current' : ''}">
        <span class="tier-row-name num">${t.label}</span>
        <span class="tier-row-req num">必要 ${req}名${alosReqText}</span>
        <span class="tier-row-rate num">${t.baseUnit.toFixed(2)}万/日</span>
        <span class="tier-row-status num">${statusHtml}</span>
      </div>
    `;
  }).join('');
}

export function renderStaffTab(proj) {
  // 実践的・看護配置＆増床シミュレーター描画
  renderNursingSimulator(proj);

  // 職種別カード（7対1自動補充用の現在必要人数も算出）
  const req7 = requiredNursesForUnits(proj.unitPatients, 7, Boolean(state.tertiaryErActive));
  document.getElementById('staff-total-payroll').textContent = `月間人件費計: ${formatManYen(proj.payroll)}`;

  const starDocCapNote = proj.starTotals && proj.starTotals.count > 0
    ? `（スター医師 ${proj.starTotals.count}名込み実効 ${proj.effectiveDoctorCount}名分）`
    : '';
  const metricsByRole = {
    doctor: `担当負荷: ${(proj.avgPatients / Math.max(0.5, proj.effectiveDoctorCount)).toFixed(1)}人/医師${starDocCapNote}`,
    nurse: `現在基準: ${proj.tier.label}（必要${proj.reqCurrentTierNurses}名に対し${proj.nurseMargin >= 0 ? `余裕+${proj.nurseMargin}名` : `不足${Math.abs(proj.nurseMargin)}名`}）`,
    therapist: `有効稼働: ${proj.effectiveTherapists.toFixed(1)} / 需要上限 ${proj.rehabDemandCap.toFixed(1)}人分（リハ加算 +${formatMan(proj.rehabRevenue)}）`,
    admin: `適正人員: ${proj.reqAdmin}名（${proj.adminShortage === 0 ? '請求漏れなし' : `不足${proj.adminShortage}名・収益-${Math.round(proj.billingLossRate * 100)}%`}）`
  };

  const listEl = document.getElementById('staff-card-list');
  const unitSalaryByRole = {
    doctor: proj.doctorUnitSalary,
    nurse: proj.nurseUnitSalary,
    therapist: proj.therapistUnitSalary,
    admin: proj.adminUnitSalary
  };
  const isPublicLocked = isPublicMode(state) && !state.publicIndepCorp;
  const isLag = hasPendingLag(state);
  const pubPayrollPct = Math.round((proj.salaryMult - 1) * 100);
  const pubPayrollTag = isPublicMode(state) && pubPayrollPct > 0 ? `（公立+${pubPayrollPct}%）` : '';

  listEl.innerHTML = Object.values(STAFF_DEFS)
    .map((def) => {
      const count = state.staff[def.key];
      const hireCost = getHireCost(state, def.key);
      const unitSalary = unitSalaryByRole[def.key] || def.salary;
      const rolePayroll =
        def.key === 'doctor'
          ? Math.round((count * def.salary - proj.discountedDoctors * 30) * proj.salaryMult)
          : count * unitSalary;
      const severance = unitSalary * 2;
      const queuedCount = (state.pendingQueue || [])
        .filter((x) => x.kind === 'hire' && x.roleKey === def.key)
        .reduce((s, x) => s + (x.count || 0), 0);
      const canHire = state.cash >= hireCost && !state.isGameOver;
      const canDismiss = !isPublicLocked && count > def.minCount && state.cash >= severance && !state.isGameOver;
      const discountNotes = [];
      if (state.month === 4) discountNotes.push('4月30%OFF');
      if (state.decisionMods && state.decisionMods.hireCostMult < 1.0) {
        discountNotes.push(`自社採用-${Math.round((1 - state.decisionMods.hireCostMult) * 100)}%`);
      }
      if (proj.starTotals && proj.starTotals.hireCostMult < 1.0) {
        discountNotes.push(`人脈-${Math.round((1 - proj.starTotals.hireCostMult) * 100)}%`);
      }
      const discountLabel = discountNotes.length > 0 ? `（${discountNotes.join('・')}）` : '';
      const extraDocNote =
        def.key === 'doctor' && proj.discountedDoctors > 0
          ? ` / 医局派遣${proj.discountedDoctors}名`
          : '';
      const queuedNote = queuedCount > 0 ? ` / 公募着任待+${queuedCount}名` : '';
      const dismissLabel = isPublicLocked ? '身分保障（不可）' : `-1 退職（${formatMan(severance)}）`;
      const hireVerb = isLag ? '公募' : '採用';

      return `
        <article class="staff-card">
          <div class="staff-card-top">
            <div>
              <div class="staff-role-name">${def.name}</div>
              <div class="staff-role-cost num">月給 ${unitSalary}万${pubPayrollTag}${extraDocNote} / 採用費 ${hireCost}万${discountLabel}</div>
            </div>
            <div class="staff-count-badge">
              <div class="staff-count-big num">${count}名</div>
              <div class="staff-payroll-sub num">計 ${formatMan(rolePayroll)}/月</div>
            </div>
          </div>
          <div class="staff-metric-line num">${metricsByRole[def.key]}${queuedNote}</div>
          <div class="staff-actions">
            <button type="button" class="btn btn-subtle" data-action="dismiss" data-role="${def.key}" ${canDismiss ? '' : 'disabled'}>
              ${dismissLabel}
            </button>
            <button type="button" class="btn btn-primary-sm" data-action="hire" data-count="1" data-role="${def.key}" ${canHire ? '' : 'disabled'}>
              +1 ${hireVerb}（${formatMan(hireCost)}）
            </button>
          </div>
          ${
            state.beds >= 100
              ? `<div class="bulk-hire-row">
                  <button type="button" class="btn btn-outline" data-action="hire" data-count="5" data-role="${def.key}" ${state.cash >= hireCost * 5 && !state.isGameOver ? '' : 'disabled'}>
                    +5名${isLag ? '公募' : ''}（${formatMan(hireCost * 5)}）
                  </button>
                  <button type="button" class="btn btn-outline" data-action="hire" data-count="10" data-role="${def.key}" ${state.cash >= hireCost * 10 && !state.isGameOver ? '' : 'disabled'}>
                    +10名${isLag ? '公募' : ''}（${formatMan(hireCost * 10)}）
                  </button>
                  ${
                    def.key === 'nurse' && req7 + 2 - (state.staff.nurse + queuedCount) > 0
                      ? `<button type="button" class="btn btn-primary-sm" data-action="fill-tier7" ${state.cash >= hireCost * Math.max(1, req7 + 2 - (state.staff.nurse + queuedCount)) && !state.isGameOver ? '' : 'disabled'}>
                          7対1補充(+${Math.max(1, req7 + 2 - (state.staff.nurse + queuedCount))})
                        </button>`
                      : ''
                  }
                </div>`
              : ''
          }
        </article>
      `;
    })
    .join('');

  // スター医師（ヘッドハンティング）サブ画面の描画
  renderStarDoctorsSubTab(proj);
}

export function renderStarDoctorsSubTab(proj) {
  const active = Array.isArray(state.starDoctors) ? state.starDoctors : [];
  const maxSlots = getStarDoctorSlots(state);
  document.getElementById('subtab-star-count').textContent = `${active.length}/${maxSlots}`;
  document.getElementById('star-slot-badge').textContent = `${active.length} / ${maxSlots}枠`;

  // サブタブ表示同期
  document.querySelectorAll('#staff-sub-tabs .sub-tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.subtab === uiState.activeStaffSubTab);
  });
  document.getElementById('staff-sub-general').classList.toggle('active', uiState.activeStaffSubTab === 'general');
  document.getElementById('staff-sub-stars').classList.toggle('active', uiState.activeStaffSubTab === 'stars');

  // 在籍中スター医師一覧
  const activeEl = document.getElementById('active-star-list');
  if (active.length === 0) {
    activeEl.innerHTML = `<div class="star-empty">現在在籍中のスター医師はいません。下のヘッドハンティング候補から、医療圏の戦略に合う専門医を招聘できます（最大${maxSlots}名／80床で3名・110床で4名へ拡大）。</div>`;
  } else {
    activeEl.innerHTML = active
      .map((entry) => {
        const def = getStarDoctorDef(entry.id);
        if (!def) return '';
        const req = checkStarDoctorRequirement(def, state, proj);
        const dissat = entry.dissatisfaction || 0;
        const pipsHtml = [0, 1, 2]
          .map((i) => `<span class="dissat-pip ${i < dissat ? 'filled' : ''}"></span>`)
          .join('');
        const tagsHtml = def.tags.map((t) => `<span class="effect-pill ${t.type} num">${t.text}</span>`).join('');
        const contractText = typeof entry.monthsRemaining === 'number' ? ` / 契約残 ${entry.monthsRemaining}ヶ月` : '';
        const extendBtn = typeof entry.monthsRemaining === 'number'
          ? `<button type="button" class="btn btn-outline" data-star-extend="${def.id}" ${state.cash >= def.signCost && !state.isGameOver ? '' : 'disabled'}>延長+${def.contractMonths}M (${def.signCost}万)</button>`
          : '';

        return `
          <article class="star-card ${!req.met || dissat > 0 ? 'is-dissatisfied' : ''}">
            <div class="star-card-head">
              <div>
                <div class="star-name-row">
                  <span class="star-name">${def.name}</span>
                  <span class="star-domain-tag">${def.domainTag}</span>
                </div>
                <div class="star-title">${def.title}</div>
              </div>
              <div class="star-cost-box num">
                <div class="star-salary">月給 ${def.salary}万</div>
                <div class="star-cap">キャパ ${def.doctorCapacity}名${contractText}</div>
              </div>
            </div>
            <div class="decision-tags">${tagsHtml}</div>
            <div class="star-req-box ${req.met ? 'met' : 'unmet'}">
              <span>要求：${def.requirements.label}</span>
              <span class="star-req-status">${req.met ? '条件達成' : '未達'}</span>
            </div>
            <div class="star-dissat-row num">
              <span>不満度（3で電撃退局）: ${dissat} / 3</span>
              <span class="dissat-pips" aria-hidden="true">${pipsHtml}</span>
            </div>
            <div class="star-actions">
              ${extendBtn}
              <button type="button" class="btn btn-subtle" data-star-dismiss="${def.id}" ${state.cash >= def.salary && !state.isGameOver ? '' : 'disabled'}>
                契約解除（違約金 ${def.salary}万）
              </button>
            </div>
          </article>
        `;
      })
      .join('');
  }

  // ヘッドハンティング候補一覧
  const scoutIds = Array.isArray(state.scoutPool) ? state.scoutPool : [];
  const activeSet = new Set(active.map((x) => x.id));
  const candidates = scoutIds
    .filter((id) => !activeSet.has(id))
    .map((id) => getStarDoctorDef(id))
    .filter(Boolean);

  const btnRefresh = document.getElementById('btn-refresh-scout');
  const remainPoolCount = STAR_DOCTORS.filter((d) => !activeSet.has(d.id)).length;
  btnRefresh.disabled = state.cash < 50 || remainPoolCount === 0 || state.isGameOver;

  const scoutEl = document.getElementById('scout-star-list');
  if (candidates.length === 0) {
    scoutEl.innerHTML = `<div class="star-empty">${remainPoolCount > 0 ? '今期の候補はすべて招聘済みです。「再検索 50万」または次の四半期更新をお待ちください。' : 'すべてのスター医師が当院に在籍しています。'}</div>`;
  } else {
    const slotFull = active.length >= maxSlots;
    scoutEl.innerHTML = candidates
      .map((def) => {
        const req = checkStarDoctorRequirement(def, state, proj);
        const tagsHtml = def.tags.map((t) => `<span class="effect-pill ${t.type} num">${t.text}</span>`).join('');
        const canHire = !slotFull && state.cash >= def.signCost && !state.isGameOver;
        const btnLabel = slotFull ? '在籍枠満員' : `招聘する（契約金 ${def.signCost}万）`;

        return `
          <article class="star-card is-scout">
            <div class="star-card-head">
              <div>
                <div class="star-name-row">
                  <span class="star-name">${def.name}</span>
                  <span class="star-domain-tag">${def.domainTag}</span>
                </div>
                <div class="star-title">${def.title}</div>
              </div>
              <div class="star-cost-box num">
                <div class="star-salary">月給 ${def.salary}万</div>
                <div class="star-cap">契約金 ${def.signCost}万 / キャパ ${def.doctorCapacity}</div>
              </div>
            </div>
            <p class="star-bio">${def.bio}</p>
            <div class="decision-tags">${tagsHtml}</div>
            <div class="star-req-box ${req.met ? 'met' : 'unmet'}">
              <span>維持条件：${def.requirements.label}</span>
              <span class="star-req-status">${req.met ? '現在達成' : '現在未達'}</span>
            </div>
            <div class="star-actions">
              <button type="button" class="btn btn-primary-sm" data-star-hire="${def.id}" ${canHire ? '' : 'disabled'}>
                ${btnLabel}
              </button>
            </div>
          </article>
        `;
      })
      .join('');
  }
}
