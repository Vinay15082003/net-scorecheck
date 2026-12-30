/**
 * app.js — Main UI controller for NET ScoreCheck
 */

import { initAntigravityScene } from './scene3d.js?v=6';
import {
  parseAnswerKeyPdf,
  parseAnswerKeyText,
  parseResponseSheetPdf,
  parseResponseSheetText,
} from './parser.js';
import { calculateScore, buildSampleDataset } from './scoring.js';
import { downloadPdfReport } from './report.js';

const RING_CIRCUMFERENCE = 2 * Math.PI * 76; // 477.52

const state = {
  modes: { key: 'pdf', response: 'pdf' },
  files: { key: null, response: null },
  answerKeyMap: new Map(),
  responses: [],
  manualOverrides: { key: {}, response: {} },
  currentResult: null,
  isSample: false,
  subjectLabel: '',
  activeFilter: 'all',
  searchQuery: '',
  abortController: null,
  motionPaused: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  multiModalTargetQid: null,
};

// DOM References
const $ = (id) => document.getElementById(id);
const els = {
  bgCanvas: $('bg-canvas'),
  explore3dBtn: $('explore-3d-btn'),
  explore3dLabel: $('explore-3d-label'),
  exploreHint: $('explore-hint'),
  motionToggle: $('motion-toggle'),
  orbitLeftBtn: $('orbit-left-btn'),
  orbitRightBtn: $('orbit-right-btn'),
  orbitAutoBtn: $('orbit-auto-btn'),
  orbitZoomInBtn: $('orbit-zoom-in-btn'),
  orbitZoomOutBtn: $('orbit-zoom-out-btn'),
  orbitResetBtn: $('orbit-reset-btn'),
  scoreFlipCard: $('score-flip-card'),
  flipToBackBtn: $('flip-to-back-btn'),
  flipToFrontBtn: $('flip-to-front-btn'),
  alertBanner: $('alert-banner'),
  alertTitle: $('alert-title'),
  alertMessage: $('alert-message'),
  alertDismiss: $('alert-dismiss'),

  keyDropzone: $('key-dropzone'),
  keyFileInput: $('key-file-input'),
  keyFileChip: $('key-file-chip'),
  keyFileName: $('key-file-name'),
  keyFileSize: $('key-file-size'),
  keyFileClear: $('key-file-clear'),
  keyPasteInput: $('key-paste-input'),
  keyPasteCount: $('key-paste-count'),

  responseDropzone: $('response-dropzone'),
  responseFileInput: $('response-file-input'),
  responseFileChip: $('response-file-chip'),
  responseFileName: $('response-file-name'),
  responseFileSize: $('response-file-size'),
  responseFileClear: $('response-file-clear'),
  responsePasteInput: $('response-paste-input'),
  responsePasteCount: $('response-paste-count'),

  subjectLabel: $('subject-label'),
  demoBtn: $('demo-btn'),
  calculateBtn: $('calculate-btn'),

  progressPanel: $('progress-panel'),
  progressStageLabel: $('progress-stage-label'),
  progressTitle: $('progress-title'),
  progressFill: $('progress-fill'),
  progressTrack: $('progress-track'),
  progressDetail: $('progress-detail'),
  progressTimer: $('progress-timer'),
  progressPercent: $('progress-percent'),
  progressLog: $('progress-log'),
  switchPasteBtn: $('switch-paste-btn'),
  cancelBtn: $('cancel-btn'),

  resultsSection: $('results-section'),
  scoreRevealStage: $('score-reveal-stage'),
  partialBadge: $('partial-badge'),
  sampleBadge: $('sample-badge'),
  resultSubjectDisplay: $('result-subject-display'),
  downloadPdfBtn: $('download-pdf-btn'),
  ringProgress: $('ring-progress'),
  totalScoreNum: $('total-score-num'),
  p1ScoreNum: $('p1-score-num'),
  p1Bar: $('p1-bar'),
  p1Breakdown: $('p1-breakdown'),
  p2ScoreNum: $('p2-score-num'),
  p2Bar: $('p2-bar'),
  p2Breakdown: $('p2-breakdown'),
  pctNum: $('pct-num'),
  readSummary: $('read-summary'),
  flaggedSummaryCard: $('flagged-summary-card'),
  flaggedNum: $('flagged-num'),
  flaggedHint: $('flagged-hint'),
  partialWarningText: $('partial-warning-text'),

  issuesPanel: $('issues-panel'),
  issuesCountPill: $('issues-count-pill'),
  issuesList: $('issues-list'),

  tableSearch: $('table-search'),
  resultsTbody: $('results-tbody'),
  tableEmpty: $('table-empty'),

  multiModal: $('multi-modal'),
  multiModalSub: $('multi-modal-sub'),
  multiDropCheckbox: $('multi-drop-checkbox'),
  multiCancelBtn: $('multi-cancel-btn'),
  multiSaveBtn: $('multi-save-btn'),
};

// Initialize Three.js Antigravity Scene
const sceneCtrl = initAntigravityScene(els.bgCanvas);
updateMotionToggleUI();

// Motion Toggle
function updateMotionToggleUI() {
  els.motionToggle.setAttribute('aria-pressed', String(state.motionPaused));
  els.motionToggle.title = state.motionPaused ? 'Resume 3D motion' : 'Pause 3D motion';
}

els.motionToggle.addEventListener('click', () => {
  state.motionPaused = !state.motionPaused;
  sceneCtrl.setPaused(state.motionPaused);
  updateMotionToggleUI();
});

// 3D Orbit / Full-screen 360° Explore Mode
let explore3d = false;
let autoOrbit = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
els.orbitAutoBtn.classList.toggle('active', autoOrbit);
els.orbitAutoBtn.setAttribute('aria-pressed', String(autoOrbit));

els.explore3dBtn.addEventListener('click', () => {
  explore3d = !explore3d;
  document.body.classList.toggle('explore-3d', explore3d);
  els.explore3dBtn.setAttribute('aria-pressed', String(explore3d));
  els.explore3dLabel.textContent = explore3d ? 'Exit 3D' : '3D Orbit';
  els.exploreHint.classList.toggle('hidden', !explore3d);
  if (explore3d && state.motionPaused) {
    state.motionPaused = false;
    sceneCtrl.setPaused(false);
    updateMotionToggleUI();
  }
  sceneCtrl.setExploreMode(explore3d);
});

// Escape key exits 3D Explore Mode
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && explore3d) {
    els.explore3dBtn.click();
  }
});

// Floating 3D Control Dock
els.orbitLeftBtn.addEventListener('click', () => sceneCtrl.rotateBy(-0.55, 0));
els.orbitRightBtn.addEventListener('click', () => sceneCtrl.rotateBy(0.55, 0));
els.orbitZoomInBtn.addEventListener('click', () => sceneCtrl.zoomBy(-2.2));
els.orbitZoomOutBtn.addEventListener('click', () => sceneCtrl.zoomBy(2.2));
els.orbitResetBtn.addEventListener('click', () => {
  sceneCtrl.resetView();
  if (els.scoreFlipCard) els.scoreFlipCard.classList.remove('is-flipped');
});

els.orbitAutoBtn.addEventListener('click', () => {
  autoOrbit = !autoOrbit;
  els.orbitAutoBtn.classList.toggle('active', autoOrbit);
  els.orbitAutoBtn.setAttribute('aria-pressed', String(autoOrbit));
  sceneCtrl.setAutoRotate(autoOrbit);
});

// 3D Score Card Flip (front Score Estimate ↔ back Deep Analytics)
els.flipToBackBtn?.addEventListener('click', () => {
  els.scoreFlipCard.classList.add('is-flipped');
  els.scoreFlipCard.querySelector('.score-back')?.setAttribute('aria-hidden', 'false');
});
els.flipToFrontBtn?.addEventListener('click', () => {
  els.scoreFlipCard.classList.remove('is-flipped');
  els.scoreFlipCard.querySelector('.score-back')?.setAttribute('aria-hidden', 'true');
});

// Premium 3D Card Tilt + Cursor-tracked Specular Sheen (desktop pointers, respects reduced motion)
function initTiltCards() {
  const isCoarse = window.matchMedia('(pointer: coarse)').matches;
  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (isCoarse || prefersReduced) return;

  document.querySelectorAll('.tilt-card').forEach((card) => {
    card.addEventListener('pointermove', (e) => {
      if (state.motionPaused) return;
      const rect = card.getBoundingClientRect();
      const px = (e.clientX - rect.left) / rect.width;
      const py = (e.clientY - rect.top) / rect.height;
      const rotY = (px - 0.5) * 9.5;
      const rotX = (0.5 - py) * 7.5;
      card.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
      card.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
      card.style.transform = `perspective(1100px) rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg) translateZ(10px)`;
    });
    card.addEventListener('pointerleave', () => {
      card.style.transform = '';
      card.style.setProperty('--mx', '50%');
      card.style.setProperty('--my', '0%');
    });
  });
}
initTiltCards();

// Alerts
function showAlert(title, message, variant = 'error') {
  els.alertTitle.textContent = title;
  els.alertMessage.textContent = message;
  els.alertBanner.classList.remove('hidden', 'info', 'warning');
  if (variant === 'info') els.alertBanner.classList.add('info');
  if (variant === 'warning') els.alertBanner.classList.add('warning');
}

function hideAlert() {
  els.alertBanner.classList.add('hidden');
}

els.alertDismiss.addEventListener('click', hideAlert);

// Format file size
function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

// Validate readiness of Calculate button
function refreshCalculateState() {
  const keyReady = state.modes.key === 'pdf'
    ? Boolean(state.files.key)
    : els.keyPasteInput.value.trim().length > 0;
  const respReady = state.modes.response === 'pdf'
    ? Boolean(state.files.response)
    : els.responsePasteInput.value.trim().length > 0;

  els.calculateBtn.disabled = !(keyReady && respReady);
}

// Segmented mode switches (PDF / Paste)
document.querySelectorAll('[data-mode-target]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const target = btn.dataset.modeTarget;
    const mode = btn.dataset.mode;
    state.modes[target] = mode;

    document.querySelectorAll(`[data-mode-target="${target}"]`).forEach((b) => {
      const active = b.dataset.mode === mode;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
    });

    document.querySelector(`[data-panel="${target}-pdf"]`).classList.toggle('hidden', mode !== 'pdf');
    document.querySelector(`[data-panel="${target}-text"]`).classList.toggle('hidden', mode !== 'text');
    refreshCalculateState();
  });
});

// Drag-and-drop & file selection binding
function bindDropzone(kind, zone, input, chip, nameEl, sizeEl, clearBtn) {
  const setFile = (file) => {
    if (!file) return;
    if (file.type && file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      showAlert('Unsupported file type', `Please upload a valid PDF file for the ${kind === 'key' ? 'Answer Key' : 'Response Sheet'}.`);
      return;
    }
    hideAlert();
    state.files[kind] = file;
    nameEl.textContent = file.name;
    sizeEl.textContent = formatBytes(file.size);
    chip.classList.remove('hidden');
    zone.classList.add('hidden');
    refreshCalculateState();
  };

  zone.addEventListener('click', () => input.click());
  zone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      input.click();
    }
  });

  input.addEventListener('change', () => {
    if (input.files?.[0]) setFile(input.files[0]);
  });

  ['dragenter', 'dragover'].forEach((evtName) => {
    zone.addEventListener(evtName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      zone.classList.add('drag-over');
    });
  });

  ['dragleave', 'drop'].forEach((evtName) => {
    zone.addEventListener(evtName, (e) => {
      e.preventDefault();
      e.stopPropagation();
      zone.classList.remove('drag-over');
    });
  });

  zone.addEventListener('drop', (e) => {
    const file = e.dataTransfer?.files?.[0];
    if (file) setFile(file);
  });

  clearBtn.addEventListener('click', () => {
    state.files[kind] = null;
    input.value = '';
    chip.classList.add('hidden');
    zone.classList.remove('hidden');
    refreshCalculateState();
  });
}

bindDropzone(
  'key',
  els.keyDropzone,
  els.keyFileInput,
  els.keyFileChip,
  els.keyFileName,
  els.keyFileSize,
  els.keyFileClear
);
bindDropzone(
  'response',
  els.responseDropzone,
  els.responseFileInput,
  els.responseFileChip,
  els.responseFileName,
  els.responseFileSize,
  els.responseFileClear
);

// Paste text listeners
function bindPasteBox(textarea, counterEl) {
  const update = () => {
    const len = textarea.value.length;
    counterEl.textContent = `${len.toLocaleString()} chars`;
    refreshCalculateState();
  };
  textarea.addEventListener('input', update);
}

bindPasteBox(els.keyPasteInput, els.keyPasteCount);
bindPasteBox(els.responsePasteInput, els.responsePasteCount);

document.querySelectorAll('[data-clear-text]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const el = document.getElementById(btn.dataset.clearText);
    if (!el) return;
    el.value = '';
    el.dispatchEvent(new Event('input'));
  });
});

// Progress UI helpers with live elapsed timer
let progressTimerId = null;
let progressStartedAt = 0;

function openProgress(title) {
  els.progressPanel.classList.remove('hidden');
  els.progressTitle.textContent = title;
  els.progressLog.innerHTML = '';
  progressStartedAt = Date.now();
  els.progressTimer.textContent = '0s';
  if (progressTimerId) clearInterval(progressTimerId);
  progressTimerId = setInterval(() => {
    const secs = Math.floor((Date.now() - progressStartedAt) / 1000);
    els.progressTimer.textContent = secs >= 60 ? `${Math.floor(secs / 60)}m ${secs % 60}s` : `${secs}s`;
  }, 1000);
  updateProgress({ stage: 'Starting', detail: 'Preparing local parser…', percent: 2 });
  els.progressPanel.scrollIntoView({ behavior: state.motionPaused ? 'auto' : 'smooth', block: 'center' });
}

function updateProgress({ stage, detail, percent }) {
  if (stage) els.progressStageLabel.textContent = stage;
  if (detail) els.progressDetail.textContent = detail;
  if (typeof percent === 'number') {
    const clamped = Math.max(0, Math.min(100, Math.round(percent)));
    els.progressFill.style.width = `${clamped}%`;
    els.progressPercent.textContent = `${clamped}%`;
    els.progressTrack.setAttribute('aria-valuenow', String(clamped));
  }
}

function appendLog(line) {
  const div = document.createElement('div');
  div.textContent = line;
  els.progressLog.appendChild(div);
  els.progressLog.scrollTop = els.progressLog.scrollHeight;
}

function closeProgress() {
  if (progressTimerId) {
    clearInterval(progressTimerId);
    progressTimerId = null;
  }
  els.progressPanel.classList.add('hidden');
}

// Cancel button
els.cancelBtn.addEventListener('click', () => {
  if (state.abortController) {
    state.abortController.abort();
    appendLog('Cancelling… stopping active OCR worker.');
  }
});

// Switch to Paste Text shortcut while processing
els.switchPasteBtn.addEventListener('click', () => {
  if (state.abortController) state.abortController.abort();
  document.querySelectorAll('[data-mode="text"]').forEach((btn) => btn.click());
  els.keyPasteInput.focus();
  window.scrollTo({ top: 0, behavior: state.motionPaused ? 'auto' : 'smooth' });
});

// Main Calculate Flow
els.calculateBtn.addEventListener('click', async () => {
  hideAlert();
  if (state.abortController) state.abortController.abort();

  const controller = new AbortController();
  state.abortController = controller;
  els.calculateBtn.disabled = true;

  // Shared OCR worker pool so Tesseract initializes at most once across both PDFs
  const ocrPoolRef = { pool: null };

  openProgress('Processing your documents in the browser…');

  try {
    let keyMap;
    let responses;

    // 1) Parse Answer Key
    if (state.modes.key === 'pdf') {
      const keyRes = await parseAnswerKeyPdf(state.files.key, {
        signal: controller.signal,
        onProgress: updateProgress,
        onLog: appendLog,
        ocrPoolRef,
      });
      keyMap = keyRes.keyMap;
      appendLog(`Answer Key complete: ${keyMap.size} unique Question ID(s) from ${keyRes.totalPages} page(s)${keyRes.ocrPages ? ` (${keyRes.ocrPages} OCR)` : ''}.`);
    } else {
      updateProgress({ stage: 'Answer Key Text', detail: 'Parsing pasted answer key…', percent: 35 });
      keyMap = parseAnswerKeyText(els.keyPasteInput.value);
      appendLog(`Answer Key text parsed: ${keyMap.size} unique Question ID(s).`);
    }

    if (keyMap.size === 0) {
      throw new Error('No Question IDs were found in the Answer Key. If it is a heavily compressed scan, try pasting the Answer Key text directly.');
    }

    // 2) Parse Response Sheet
    if (state.modes.response === 'pdf') {
      const respRes = await parseResponseSheetPdf(state.files.response, {
        signal: controller.signal,
        onProgress: updateProgress,
        onLog: appendLog,
        ocrPoolRef,
      });
      responses = respRes.responses;
      appendLog(`Response Sheet complete: ${responses.length} response(s) from ${respRes.totalPages} page(s)${respRes.ocrPages ? ` (${respRes.ocrPages} OCR)` : ''}.`);
    } else {
      updateProgress({ stage: 'Response Sheet Text', detail: 'Parsing pasted response sheet…', percent: 85 });
      responses = parseResponseSheetText(els.responsePasteInput.value);
      appendLog(`Response Sheet text parsed: ${responses.length} response(s).`);
    }

    if (responses.length === 0) {
      throw new Error('No question info boxes were found in the Response Sheet. Make sure you uploaded the official NTA response sheet PDF or switch to Paste Text mode.');
    }

    updateProgress({ stage: 'Scoring', detail: 'Matching strictly by Question ID…', percent: 100 });

    state.answerKeyMap = keyMap;
    state.responses = responses;
    state.manualOverrides = { key: {}, response: {} };
    state.isSample = false;
    state.subjectLabel = els.subjectLabel.value.trim();
    resetTableFilters();

    closeProgress();
    recalculateAndRender(true);
  } catch (err) {
    closeProgress();
    if (err?.name === 'AbortError') {
      showAlert('Cancelled', 'Processing was cancelled. You can restart anytime or use Paste Text mode for instant scoring.', 'info');
    } else {
      showAlert('Could not process documents', err?.message || 'An unexpected error occurred while reading the files.');
    }
  } finally {
    if (ocrPoolRef.pool) {
      await ocrPoolRef.pool.terminate().catch(() => {});
      ocrPoolRef.pool = null;
    }
    state.abortController = null;
    refreshCalculateState();
  }
});

function resetTableFilters() {
  state.searchQuery = '';
  state.activeFilter = 'all';
  els.tableSearch.value = '';
  document.querySelectorAll('.filter-pill').forEach((p) => {
    p.classList.toggle('active', p.dataset.filter === 'all');
  });
}

// Sample Demo Loader (Paper 1 = 62, Paper 2 = 104, Total = 166)
els.demoBtn.addEventListener('click', () => {
  hideAlert();
  const sample = buildSampleDataset();
  state.responses = sample.responses;
  state.answerKeyMap = sample.answerKeyMap;
  state.manualOverrides = { key: {}, response: {} };
  state.isSample = true;
  state.subjectLabel = els.subjectLabel.value.trim() || sample.subjectLabel;
  resetTableFilters();
  recalculateAndRender(true);
});

// Score Count-Up Animation
function animateNumber(el, target, formatter = (v) => String(Math.round(v)), duration = 700) {
  if (state.motionPaused || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    el.textContent = formatter(target);
    return;
  }
  const start = performance.now();
  const from = 0;
  function tick(now) {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    const val = from + (target - from) * eased;
    el.textContent = formatter(val);
    if (t < 1) requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

// Recompute score & update UI
function recalculateAndRender(triggerReveal = false) {
  const result = calculateScore({
    responses: state.responses,
    answerKeyMap: state.answerKeyMap,
    manualOverrides: state.manualOverrides,
  });
  state.currentResult = result;

  els.resultsSection.classList.remove('hidden');
  els.partialBadge.classList.toggle('hidden', !result.isPartial);
  els.sampleBadge.classList.toggle('hidden', !state.isSample);
  els.partialWarningText.classList.toggle('hidden', !result.isPartial);

  if (state.subjectLabel) {
    els.resultSubjectDisplay.textContent = state.subjectLabel;
    els.resultSubjectDisplay.classList.remove('hidden');
  } else {
    els.resultSubjectDisplay.classList.add('hidden');
  }

  // Trigger 3D score reveal animation + antigravity pulse
  if (triggerReveal) {
    els.scoreRevealStage.classList.remove('reveal-animate');
    void els.scoreRevealStage.offsetWidth;
    if (!state.motionPaused) {
      els.scoreRevealStage.classList.add('reveal-animate');
      sceneCtrl.pulseReveal();
    }
    animateNumber(els.totalScoreNum, result.totalScore, (v) => String(Math.round(v)));
    animateNumber(els.p1ScoreNum, result.paper1.score, (v) => String(Math.round(v)));
    animateNumber(els.p2ScoreNum, result.paper2.score, (v) => String(Math.round(v)));
    animateNumber(els.pctNum, result.percentage, (v) => `${v.toFixed(2)}%`);
    els.resultsSection.scrollIntoView({ behavior: state.motionPaused ? 'auto' : 'smooth', block: 'start' });
  } else {
    els.totalScoreNum.textContent = String(result.totalScore);
    els.p1ScoreNum.textContent = String(result.paper1.score);
    els.p2ScoreNum.textContent = String(result.paper2.score);
    els.pctNum.textContent = `${result.percentage.toFixed(2)}%`;
  }

  // Gauge ring & bars
  const ratio = Math.max(0, Math.min(1, result.totalScore / result.totalMax));
  els.ringProgress.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - ratio));
  els.p1Bar.style.width = `${Math.min(100, (result.paper1.score / 100) * 100)}%`;
  els.p2Bar.style.width = `${Math.min(100, (result.paper2.score / 200) * 100)}%`;

  // Breakdown text
  els.p1Breakdown.textContent = `${result.paper1.correct} correct · ${result.paper1.wrong} wrong · ${result.paper1.unanswered} blank${result.paper1.flagged ? ` · ${result.paper1.flagged} flagged` : ''}`;
  els.p2Breakdown.textContent = `${result.paper2.correct} correct · ${result.paper2.wrong} wrong · ${result.paper2.unanswered} blank${result.paper2.flagged ? ` · ${result.paper2.flagged} flagged` : ''}`;
  els.readSummary.textContent = `${result.responseCount} / 150 responses read${result.isPartial ? ' (partial)' : ''}`;

  els.flaggedNum.textContent = String(result.flaggedCount);
  els.flaggedSummaryCard.classList.toggle('has-issues', result.flaggedCount > 0);
  els.flaggedHint.textContent = result.flaggedCount > 0
    ? 'Select values below to resolve without guessing'
    : 'All Question IDs matched cleanly';

  // Populate 3D Card Back-Face Analytics
  const p1Attempted = result.paper1.correct + result.paper1.wrong;
  const p2Attempted = result.paper2.correct + result.paper2.wrong;
  const totalAttempted = p1Attempted + p2Attempted;
  const overallAcc = totalAttempted > 0 ? (result.totalCorrect / totalAttempted) * 100 : 0;
  const attemptRate = (totalAttempted / 150) * 100;
  const p1Acc = p1Attempted > 0 ? (result.paper1.correct / p1Attempted) * 100 : 0;
  const p2Acc = p2Attempted > 0 ? (result.paper2.correct / p2Attempted) * 100 : 0;
  const totalDropped = (result.paper1.dropped || 0) + (result.paper2.dropped || 0);

  $('an-accuracy').textContent = `${overallAcc.toFixed(1)}%`;
  $('an-accuracy-bar').style.width = `${Math.min(100, overallAcc)}%`;
  $('an-attempted-sub').textContent = `${totalAttempted} attempted · ${result.totalUnanswered} blank`;

  $('an-attempt-rate').textContent = `${attemptRate.toFixed(1)}%`;
  $('an-attempt-bar').style.width = `${Math.min(100, attemptRate)}%`;
  $('an-dropped-sub').textContent = `${totalDropped} dropped bonus question${totalDropped === 1 ? '' : 's'}`;

  $('an-p1-acc').textContent = `${p1Acc.toFixed(1)}%`;
  $('an-p1-acc-bar').style.width = `${Math.min(100, p1Acc)}%`;
  $('an-p1-sub').textContent = `${p1Attempted} / ${Math.max(50, result.paper1.count)} attempted`;

  $('an-p2-acc').textContent = `${p2Acc.toFixed(1)}%`;
  $('an-p2-acc-bar').style.width = `${Math.min(100, p2Acc)}%`;
  $('an-p2-sub').textContent = `${p2Attempted} / ${Math.max(100, result.paper2.count)} attempted`;

  // Always show front score face on fresh reveal
  if (triggerReveal && els.scoreFlipCard) {
    els.scoreFlipCard.classList.remove('is-flipped');
  }

  // Filter pill counts
  $('fc-all').textContent = String(result.rows.length);
  $('fc-paper1').textContent = String(result.rows.filter((r) => r.paper === 1).length);
  $('fc-paper2').textContent = String(result.rows.filter((r) => r.paper === 2).length);
  $('fc-correct').textContent = String(result.rows.filter((r) => r.status === 'correct' || r.status === 'dropped').length);
  $('fc-wrong').textContent = String(result.rows.filter((r) => r.status === 'wrong').length);
  $('fc-unanswered').textContent = String(result.rows.filter((r) => r.status === 'unanswered').length);
  $('fc-unreadable').textContent = String(result.rows.filter((r) => r.isFlagged).length);

  renderIssuesPanel(result.issues);
  renderTable(result.rows);
}

// Helper to escape HTML safely
function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Build dropdown HTML for choosing answer key option
function buildKeySelectHtml(qid) {
  return `
    <select class="select-control" data-fix-key="${esc(qid)}" aria-label="Pick correct option for Question ID ${esc(qid)}">
      <option value="">Key option…</option>
      <option value="1">Option 1</option>
      <option value="2">Option 2</option>
      <option value="3">Option 3</option>
      <option value="4">Option 4</option>
      <option value="DROP">Dropped (+2)</option>
      <option value="MULTI">Multiple options…</option>
    </select>
  `;
}

// Build dropdown HTML for choosing response option
function buildRespSelectHtml(overrideRespKey, qid) {
  return `
    <select class="select-control" data-fix-resp="${esc(overrideRespKey)}" aria-label="Pick chosen option for Question ID ${esc(qid)}">
      <option value="">Chosen option…</option>
      <option value="1">Option 1</option>
      <option value="2">Option 2</option>
      <option value="3">Option 3</option>
      <option value="4">Option 4</option>
      <option value="--">Unanswered (--)</option>
    </select>
  `;
}

// Render flagged/unreadable review drawer
function renderIssuesPanel(issues) {
  if (issues.length === 0) {
    els.issuesPanel.classList.add('hidden');
    els.issuesList.innerHTML = '';
    return;
  }

  els.issuesPanel.classList.remove('hidden');
  els.issuesCountPill.textContent = `${issues.length} pending`;

  els.issuesList.innerHTML = issues
    .map((iss) => {
      const paperBadge = iss.paper === 1
        ? '<span class="paper-tag p1">P1</span>'
        : iss.paper === 2
          ? '<span class="paper-tag p2">P2</span>'
          : '';
      const thumbHtml = iss.keyCellImage
        ? `<img class="issue-thumb" src="${iss.keyCellImage}" alt="Cropped OCR cell for ${esc(iss.questionId)}" title="Cropped Correct Option cell from Answer Key" />`
        : '';

      const controls = [];
      if (iss.respFlag && iss.respFlag !== 'missing_qid') {
        controls.push(buildRespSelectHtml(iss.overrideRespKey, iss.questionId));
      }
      if (iss.keyFlag && iss.keyFlag !== 'missing_qid') {
        controls.push(buildKeySelectHtml(iss.questionId));
      }

      return `
        <div class="issue-row">
          <div class="issue-info">
            ${thumbHtml}
            <div>
              <div class="issue-title">
                ${paperBadge}
                <strong class="mono">${esc(iss.questionId)}</strong>
                <span class="status-pill flagged">#${iss.order}</span>
              </div>
              <div class="issue-desc">${esc(iss.reason)}${iss.rawKey ? ` · OCR read: "${esc(iss.rawKey)}"` : ''}</div>
            </div>
          </div>
          <div class="issue-controls">${controls.join('')}</div>
        </div>
      `;
    })
    .join('');

  bindFixerEvents(els.issuesList);
}

// Render breakdown table
function renderTable(rows) {
  const q = state.searchQuery.trim().toLowerCase();
  const filtered = rows.filter((row) => {
    if (q && !row.questionId.toLowerCase().includes(q)) return false;
    switch (state.activeFilter) {
      case 'paper1': return row.paper === 1;
      case 'paper2': return row.paper === 2;
      case 'correct': return row.status === 'correct' || row.status === 'dropped';
      case 'wrong': return row.status === 'wrong';
      case 'unanswered': return row.status === 'unanswered';
      case 'unreadable': return row.isFlagged;
      default: return true;
    }
  });

  if (filtered.length === 0) {
    els.resultsTbody.innerHTML = '';
    els.tableEmpty.classList.remove('hidden');
    return;
  }

  els.tableEmpty.classList.add('hidden');
  els.resultsTbody.innerHTML = filtered
    .map((row) => {
      const paperHtml = row.paper === 1
        ? '<span class="paper-tag p1">Paper 1</span>'
        : row.paper === 2
          ? '<span class="paper-tag p2">Paper 2</span>'
          : '<span class="paper-tag">Extra</span>';

      const statusLabel =
        row.status === 'dropped' ? 'Dropped (+2)'
        : row.status === 'correct' ? 'Correct'
        : row.status === 'wrong' ? 'Wrong'
        : row.status === 'unanswered' ? 'Unanswered'
        : 'Flagged';

      const statusClass = row.status === 'dropped' ? 'dropped' : row.status;
      const marksText = row.isFlagged ? '?' : row.marks > 0 ? `+${row.marks}` : '0';
      const marksClass = row.isFlagged ? 'pending' : row.marks > 0 ? 'plus' : 'zero';

      let chosenCell = `<span class="mono">${esc(row.chosen || '--')}</span>`;
      if (row.respFlag && row.respFlag !== 'missing_qid') {
        chosenCell = `<select class="inline-select" data-fix-resp="${esc(row.overrideRespKey)}" aria-label="Choose response for ${esc(row.questionId)}">
          <option value="">Fix…</option>
          <option value="1">1</option>
          <option value="2">2</option>
          <option value="3">3</option>
          <option value="4">4</option>
          <option value="--">--</option>
        </select>`;
      }

      let keyCell = `<span class="mono">${esc(row.keyDisplay)}</span>`;
      if (row.keyFlag && row.keyFlag !== 'missing_qid') {
        keyCell = `<select class="inline-select" data-fix-key="${esc(row.questionId)}" aria-label="Choose correct key for ${esc(row.questionId)}">
          <option value="">${esc(row.keyDisplay)} · Fix</option>
          <option value="1">1</option>
          <option value="2">2</option>
          <option value="3">3</option>
          <option value="4">4</option>
          <option value="DROP">Dropped (+2)</option>
          <option value="MULTI">Multiple…</option>
        </select>`;
      }

      return `
        <tr>
          <td class="mono">${row.order}</td>
          <td>${paperHtml}</td>
          <td class="mono"><strong>${esc(row.questionId)}</strong></td>
          <td>${chosenCell}</td>
          <td>${keyCell}</td>
          <td><span class="status-pill ${statusClass}" title="${esc(row.issueReason)}">${statusLabel}</span></td>
          <td class="num-col marks-cell ${marksClass}">${marksText}</td>
        </tr>
      `;
    })
    .join('');

  bindFixerEvents(els.resultsTbody);
}

// Bind dropdown resolution handlers inside any container
function bindFixerEvents(root) {
  root.querySelectorAll('[data-fix-key]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const qid = sel.dataset.fixKey;
      const val = sel.value;
      if (!val) return;
      if (val === 'MULTI') {
        openMultiModal(qid);
        sel.value = '';
        return;
      }
      if (val === 'DROP') {
        state.manualOverrides.key[qid] = { type: 'dropped', values: ['DROP'] };
      } else {
        state.manualOverrides.key[qid] = { type: 'options', values: [val] };
      }
      recalculateAndRender(false);
    });
  });

  root.querySelectorAll('[data-fix-resp]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const key = sel.dataset.fixResp;
      const val = sel.value;
      if (!val) return;
      state.manualOverrides.response[key] = val;
      recalculateAndRender(false);
    });
  });
}

// Multi-option picker modal
function openMultiModal(qid) {
  state.multiModalTargetQid = qid;
  els.multiModalSub.textContent = `Choose all options accepted by the NTA answer key for Question ID ${qid}.`;
  els.multiDropCheckbox.checked = false;
  els.multiModal.querySelectorAll('.multi-check input').forEach((cb) => {
    cb.checked = false;
    cb.disabled = false;
  });
  els.multiModal.classList.remove('hidden');
}

function closeMultiModal() {
  state.multiModalTargetQid = null;
  els.multiModal.classList.add('hidden');
}

els.multiDropCheckbox.addEventListener('change', () => {
  const dropped = els.multiDropCheckbox.checked;
  els.multiModal.querySelectorAll('.multi-check input').forEach((cb) => {
    cb.disabled = dropped;
    if (dropped) cb.checked = false;
  });
});

els.multiCancelBtn.addEventListener('click', closeMultiModal);
els.multiModal.addEventListener('click', (e) => {
  if (e.target === els.multiModal) closeMultiModal();
});

els.multiSaveBtn.addEventListener('click', () => {
  const qid = state.multiModalTargetQid;
  if (!qid) return;
  if (els.multiDropCheckbox.checked) {
    state.manualOverrides.key[qid] = { type: 'dropped', values: ['DROP'] };
  } else {
    const selected = [...els.multiModal.querySelectorAll('.multi-check input:checked')].map((cb) => cb.value).sort();
    if (selected.length === 0) {
      closeMultiModal();
      return;
    }
    state.manualOverrides.key[qid] = { type: 'options', values: selected };
  }
  closeMultiModal();
  recalculateAndRender(false);
});

// Filter pills
document.querySelectorAll('.filter-pill').forEach((pill) => {
  pill.addEventListener('click', () => {
    state.activeFilter = pill.dataset.filter;
    document.querySelectorAll('.filter-pill').forEach((p) => p.classList.toggle('active', p === pill));
    if (state.currentResult) renderTable(state.currentResult.rows);
  });
});

// Table Search
els.tableSearch.addEventListener('input', () => {
  state.searchQuery = els.tableSearch.value;
  if (state.currentResult) renderTable(state.currentResult.rows);
});

// Download PDF Report
els.downloadPdfBtn.addEventListener('click', () => {
  if (!state.currentResult) return;
  try {
    downloadPdfReport(state.currentResult, {
      subjectLabel: state.subjectLabel,
      isSample: state.isSample,
    });
  } catch (err) {
    showAlert('PDF export failed', err?.message || 'Could not generate the PDF report.');
  }
});
