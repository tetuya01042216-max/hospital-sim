/* ==========================================================================
   モーダル基盤・トースト通知・用語解説／役員詳細ボトムシート
   ========================================================================== */

import { EXECUTIVES_DEF } from '../data/master.js';
import { TERM_GLOSSARY } from '../data/glossary.js';
import { state, uiState, ensureExecutivesState } from '../state/store.js';

export function openModal({ title, bodyHtml, footerHtml, lockClose = false, footerClass = '', onClose = null }) {
  document.getElementById('modal-title').textContent = title;
  const bodyEl = document.getElementById('modal-body');
  bodyEl.innerHTML = bodyHtml;
  bodyEl.scrollTop = 0;

  const footerEl = document.getElementById('modal-footer');
  footerEl.className = footerClass ? `modal-footer ${footerClass}` : 'modal-footer';
  footerEl.innerHTML = footerHtml;

  const closeX = document.getElementById('modal-close-x');
  closeX.style.display = lockClose ? 'none' : 'inline-flex';
  uiState.modalOnClose = onClose;
  document.getElementById('modal-backdrop').classList.remove('hidden');
}

export function closeModal() {
  document.getElementById('modal-backdrop').classList.add('hidden');
  if (typeof uiState.modalOnClose === 'function') {
    const cb = uiState.modalOnClose;
    uiState.modalOnClose = null;
    cb();
  }
}

export function showToast(message, isDanger = false) {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = `toast ${isDanger ? 'danger' : ''}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 2400);
}

export function openTermSheet(termKey) {
  const entry = TERM_GLOSSARY[termKey];
  if (!entry) return;
  document.getElementById('term-sheet-title').textContent = entry.title;
  document.getElementById('term-sheet-body').innerHTML = `
    <div>
      <div class="term-block-label">用語の意味</div>
      <p class="term-meaning">${entry.meaning}</p>
    </div>
    <div class="term-tip-box">
      <div class="term-block-label">経営での活かし方</div>
      <p>${entry.tip}</p>
    </div>
  `;
  document.getElementById('term-sheet-backdrop').classList.remove('hidden');
}

export function closeTermSheet() {
  document.getElementById('term-sheet-backdrop').classList.add('hidden');
}

export function openExecutiveSheet(execId) {
  const def = EXECUTIVES_DEF[execId];
  const execs = ensureExecutivesState(state);
  const ex = execs[execId];
  if (!def || !ex) return;

  const statusLabels = { normal: '通常（協調）', warning: '予兆（不満蓄積）', rampage: '暴走警戒（限界）' };
  const buffText =
    ex.status === 'normal'
      ? def.normalBuffText
      : ex.status === 'warning'
        ? def.warningBuffText
        : def.rampageBuffText;

  document.getElementById('term-sheet-title').textContent = `${def.role}（${def.focus}）`;
  document.getElementById('term-sheet-body').innerHTML = `
    <div>
      <div class="term-block-label">現在の状態・忠誠度</div>
      <p class="term-meaning num"><strong>${statusLabels[ex.status]}</strong> ／ 忠誠度 <strong>${ex.loyalty} / 100</strong>（直近要因：${ex.lastReason}）</p>
    </div>
    <div>
      <div class="term-block-label">現在の常時効果</div>
      <p class="term-meaning">${buffText}</p>
    </div>
    <div class="term-tip-box">
      <div class="term-block-label">忠誠度の増減条件と暴走ライン</div>
      <p><strong>低下要因：</strong>${def.downTriggers}<br><strong>回復要因：</strong>${def.upTriggers}<br><strong>警戒ライン：</strong>30以下で予兆警告、10以下で独断の暴走イベントが発動します。</p>
    </div>
  `;
  document.getElementById('term-sheet-backdrop').classList.remove('hidden');
}
