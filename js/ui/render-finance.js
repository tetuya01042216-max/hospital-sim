/* ==========================================================================
   財務諸表（P/L・C/F）＆ SVG 推移チャート描画
   ========================================================================== */

import { formatMan, formatDateLabel } from '../utils.js';
import { state } from '../state/store.js';
import { getTotalStaff, isPublicMode, evaluateHospitalRank } from '../engine/projection.js';

export function renderFinanceTab(proj) {
  document.getElementById('fin-period-label').textContent = `${formatDateLabel(state.year, state.month)} 見込`;
  const rankInfo = evaluateHospitalRank(state, proj);
  document.getElementById('fin-rank-badge').textContent = `ランク ${rankInfo.rank}（${rankInfo.totalScore}点）`;

  const finEl = document.getElementById('fin-statement');
  const netCfEst = proj.inflow + state.monthlyLoanInflow - (proj.regularOutflow + state.monthlySpotSpend + state.monthlyLoanRepayExtra);

  finEl.innerHTML = `
    <div class="fin-block">
      <div class="fin-block-title">
        <span>損益計算書（P/L・発生ベース）</span>
        <span class="num">2ヶ月後入金分</span>
      </div>
      <table class="fin-table">
        <tbody>
          <tr><td>入院基本診療報酬（${proj.tier.label}）</td><td class="val num">${formatMan(proj.inpatientRevenue)}</td></tr>
          <tr><td>リハビリテーション加算</td><td class="val num">${formatMan(proj.rehabRevenue)}</td></tr>
          <tr><td>設備・施設基準・付帯加算</td><td class="val num">${formatMan(proj.facilityAddonRevenue)}</td></tr>
          ${proj.receiptAiBonus > 0 ? `<tr><td>レセプト点検AI 査定減防止（+3%）</td><td class="val num positive">+${formatMan(proj.receiptAiBonus)}</td></tr>` : ''}
          ${proj.billingLoss > 0 ? `<tr><td>査定・請求漏れロス</td><td class="val num negative">-${formatMan(proj.billingLoss)}</td></tr>` : ''}
          <tr class="total-row"><td>医業収益 計（発生）</td><td class="val num">${formatMan(proj.totalRevenue)}</td></tr>
          <tr><td>人件費（${getTotalStaff(state)}名）</td><td class="val num">-${formatMan(proj.payroll)}</td></tr>
          <tr><td>薬剤・診療材料費（${Math.round(proj.materialRate * 100)}%）</td><td class="val num">-${formatMan(proj.materialCost)}</td></tr>
          <tr><td>病床維持・設備保守・固定費${proj.overheadCost > 0 ? `（管理費${formatMan(proj.overheadCost)}込）` : ''}${proj.publicPolicyCost > 0 ? `（政策義務${formatMan(proj.publicPolicyCost)}込）` : ''}${proj.adminExpenseSaving > 0 ? `（事務長圧縮-${formatMan(proj.adminExpenseSaving)}）` : ''}</td><td class="val num">-${formatMan(proj.bedAndFixedCost)}</td></tr>
          <tr class="total-row">
            <td>営業利益（発生ベース）</td>
            <td class="val num ${proj.operatingProfit >= 0 ? 'positive' : 'negative'}">${formatMan(proj.operatingProfit, true)}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="fin-block">
      <div class="fin-block-title">
        <span>キャッシュフロー計算書（C/F・現金ベース）</span>
        <span class="num">当月現金移動</span>
      </div>
      <table class="fin-table">
        <tbody>
          <tr><td>診療報酬入金（2ヶ月前発生分）</td><td class="val num positive">${formatMan(proj.inflow, true)}</td></tr>
          ${state.monthlyLoanInflow > 0 ? `<tr><td>銀行融資による資金調達</td><td class="val num positive">${formatMan(state.monthlyLoanInflow, true)}</td></tr>` : ''}
          <tr><td>定常営業支出（人件・材料・固定）</td><td class="val num">-${formatMan(proj.operatingExpense)}</td></tr>
          <tr><td>借入金 定時返済（元金+利息）</td><td class="val num">-${formatMan(proj.loanPayment.total)}</td></tr>
          <tr><td>当月スポット支出（採用・投資等）</td><td class="val num">-${formatMan(state.monthlySpotSpend + state.monthlyLoanRepayExtra)}</td></tr>
          <tr class="total-row">
            <td>当月 純キャッシュ増減（予測）</td>
            <td class="val num ${netCfEst >= 0 ? 'positive' : 'negative'}">${formatMan(netCfEst, true)}</td>
          </tr>
          <tr><td>売掛金残高（来月＋2ヶ月後入金）</td><td class="val num">${formatMan(state.receivables[1] + proj.totalRevenue)}</td></tr>
          <tr><td>累積営業利益（就任来）</td><td class="val num ${state.cumulativeOperatingProfit >= 0 ? 'positive' : 'negative'}">${formatMan(state.cumulativeOperatingProfit, true)}</td></tr>
          ${
            isPublicMode(state)
              ? `<tr><td>当年度 実質収支（繰入金抜き見込）</td><td class="val num ${proj.projectedFyRealProfit >= 0 ? 'positive' : 'negative'}">${formatMan(proj.projectedFyRealProfit, true)}</td></tr>
                 <tr><td>3月予測 自治体繰入金（基礎＋赤字70%補填）</td><td class="val num positive">+${formatMan(proj.estimatedAnnualSubsidy)}</td></tr>
                 <tr><td>地域信頼度 / 実質黒字達成回数</td><td class="val num">${Math.round(state.publicTrust ?? 50)}pt / ${state.realProfitYears || 0}回</td></tr>`
              : `<tr><td>当年度 累積営業利益 / 特別償却控除</td><td class="val num">${formatMan(proj.projectedFyRealProfit, true)} / 控除${formatMan(state.taxDeductionBonus || 0)}</td></tr>
                 <tr><td>次回予定納税（${proj.nextTaxMonth}月${proj.nextTaxMonth === 9 ? '中間14%' : '確定残額'}）</td><td class="val num warning-text">-${formatMan(proj.estimatedNextTax)}</td></tr>
                 <tr><td>銀行格付け（自己資本比率 ${Math.round(proj.bankRating.equityRatio * 100)}%）</td><td class="val num">${proj.bankRating.grade}（${proj.bankRating.label}）</td></tr>`
          }
        </tbody>
      </table>
    </div>
  `;

  renderCharts();
}

export function renderCharts() {
  const recent = state.history.slice(-12);
  const wrapCP = document.getElementById('chart-cash-profit');
  const wrapOF = document.getElementById('chart-occ-fatigue');

  if (recent.length < 2) {
    const emptyHtml = '<div class="chart-empty">2ヶ月以上の月次決算データが集まると推移グラフが表示されます。</div>';
    wrapCP.innerHTML = emptyHtml;
    wrapOF.innerHTML = emptyHtml;
    return;
  }

  wrapCP.innerHTML = buildDualSeriesSvg(recent, {
    seriesA: { values: recent.map((r) => r.endCash), color: '#0284c7', unit: '万' },
    seriesB: { values: recent.map((r) => r.operatingProfit), color: '#059669', unit: '万' },
    fixedBounds: null
  });

  wrapOF.innerHTML = buildDualSeriesSvg(recent, {
    seriesA: { values: recent.map((r) => r.occupancy), color: '#0369a1', unit: '%' },
    seriesB: { values: recent.map((r) => r.fatigue), color: '#dc2626', unit: '%' },
    fixedBounds: { min: 0, max: 100 }
  });
}

export function buildDualSeriesSvg(records, cfg) {
  const w = 380;
  const h = 152;
  const padL = 48;
  const padR = 14;
  const padT = 14;
  const padB = 24;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const allVals = [...cfg.seriesA.values, ...cfg.seriesB.values, 0];
  let minVal = cfg.fixedBounds ? cfg.fixedBounds.min : Math.min(...allVals);
  let maxVal = cfg.fixedBounds ? cfg.fixedBounds.max : Math.max(...allVals);
  if (maxVal === minVal) {
    maxVal += 100;
    minVal -= 100;
  } else if (!cfg.fixedBounds) {
    const margin = (maxVal - minVal) * 0.12;
    maxVal = Math.ceil((maxVal + margin) / 100) * 100;
    minVal = Math.floor((minVal - margin) / 100) * 100;
  }

  const xOf = (idx) => padL + (idx / (records.length - 1)) * plotW;
  const yOf = (val) => padT + ((maxVal - val) / (maxVal - minVal)) * plotH;
  const fmtY = (val) => {
    const r = Math.round(val);
    const abs = Math.abs(r);
    if (abs >= 10000) {
      const oku = (r / 10000).toFixed(abs >= 100000 ? 0 : 1).replace(/\.0$/, '');
      return `${oku}億`;
    }
    return r.toLocaleString('ja-JP');
  };

  const gridSteps = 4;
  let gridSvg = '';
  for (let i = 0; i <= gridSteps; i++) {
    const v = minVal + ((maxVal - minVal) * i) / gridSteps;
    const y = yOf(v);
    gridSvg += `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${w - padR}" y2="${y.toFixed(1)}" stroke="#e2e8f0" stroke-width="1" />`;
    gridSvg += `<text x="${padL - 5}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" font-size="9" fill="#64748b">${fmtY(v)}</text>`;
  }

  // ゼロ基準線
  let zeroLine = '';
  if (minVal < 0 && maxVal > 0) {
    const zy = yOf(0);
    zeroLine = `<line x1="${padL}" y1="${zy.toFixed(1)}" x2="${w - padR}" y2="${zy.toFixed(1)}" stroke="#94a3b8" stroke-width="1.2" stroke-dasharray="3 2" />`;
  }

  const makePath = (vals) =>
    vals.map((v, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(1)} ${yOf(v).toFixed(1)}`).join(' ');

  const pathA = makePath(cfg.seriesA.values);
  const pathB = makePath(cfg.seriesB.values);

  const dotsA = cfg.seriesA.values
    .map((v, i) => `<circle cx="${xOf(i).toFixed(1)}" cy="${yOf(v).toFixed(1)}" r="2.6" fill="${cfg.seriesA.color}" />`)
    .join('');
  const dotsB = cfg.seriesB.values
    .map((v, i) => `<circle cx="${xOf(i).toFixed(1)}" cy="${yOf(v).toFixed(1)}" r="2.6" fill="${cfg.seriesB.color}" />`)
    .join('');

  // X軸ラベル（間引き表示）
  const step = records.length > 7 ? 2 : 1;
  const xLabels = records
    .map((r, i) => {
      if (i % step !== 0 && i !== records.length - 1) return '';
      return `<text x="${xOf(i).toFixed(1)}" y="${h - 6}" text-anchor="middle" font-size="9" fill="#64748b">${r.shortLabel}</text>`;
    })
    .join('');

  return `
    <svg viewBox="0 0 ${w} ${h}" role="img" aria-label="経営推移チャート">
      ${gridSvg}
      ${zeroLine}
      <path d="${pathA}" fill="none" stroke="${cfg.seriesA.color}" stroke-width="2" stroke-linejoin="round" />
      <path d="${pathB}" fill="none" stroke="${cfg.seriesB.color}" stroke-width="2" stroke-linejoin="round" />
      ${dotsA}
      ${dotsB}
      ${xLabels}
    </svg>
  `;
}
