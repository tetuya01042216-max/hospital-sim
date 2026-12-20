/* ==========================================================================
   ユーティリティ・フォーマット・季節/競合ラベル（純粋関数群）
   ========================================================================== */

export function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

export function round1(val) {
  return Math.round(val * 10) / 10;
}

export function toFiniteNum(val, fallback) {
  const n = Number(val);
  return Number.isFinite(n) ? n : fallback;
}

export function formatMan(val, withSign = false) {
  const rounded = Math.round(val);
  const abs = Math.abs(rounded);
  const sign = rounded < 0 ? '-' : withSign && rounded > 0 ? '+' : '';
  if (abs >= 10000) {
    const oku = Math.floor(abs / 10000);
    const rem = abs % 10000;
    if (rem === 0) return `${sign}${oku}億`;
    return `${sign}${oku}億${rem.toLocaleString('ja-JP')}万`;
  }
  return `${sign}${abs.toLocaleString('ja-JP')}万`;
}

export function formatManYen(val, withSign = false) {
  return `${formatMan(val, withSign)}円`;
}

export function formatDateLabel(year, month) {
  return `${year}年目 ${month}月`;
}

export function getSeasonInfo(month) {
  if (month === 4) {
    return { tag: '4月 採用30%OFF', hireDiscount: 0.7, demandMod: 0.0, fatigueMod: 0 };
  }
  if (month === 12 || month === 1 || month === 2) {
    return { tag: '冬季感染症期', hireDiscount: 1.0, demandMod: 0.08, fatigueMod: 4 };
  }
  if (month === 7 || month === 8) {
    return { tag: '夏季救急増', hireDiscount: 1.0, demandMod: 0.03, fatigueMod: 1 };
  }
  return { tag: '', hireDiscount: 1.0, demandMod: 0.0, fatigueMod: 0 };
}

export function getCompetitionLabel(comp) {
  if (comp <= 0.35) return { text: '競合弱（空白）', cls: 'low' };
  if (comp <= 0.60) return { text: '競合中', cls: 'mid' };
  return { text: '激戦区', cls: 'high' };
}

export function pickNearestOccPreset(rate) {
  const presets = [0.70, 0.80, 0.90, 0.95];
  let best = 0.80;
  let minDiff = Infinity;
  for (const p of presets) {
    const d = Math.abs(rate - p);
    if (d < minDiff) {
      minDiff = d;
      best = p;
    }
  }
  return best;
}
