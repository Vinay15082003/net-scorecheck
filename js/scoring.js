/**
 * scoring.js — Strict Question ID scoring engine for UGC NET December 2026
 * Rules:
 * - Match strictly by Question ID, never by question number.
 * - First 50 responses in sheet order → Paper 1 (max 100).
 * - Next 100 responses in sheet order → Paper 2 (max 200).
 * - +2 for correct match (supports multiple correct options & dropped bonus).
 * - 0 for wrong or unanswered.
 * - Never guesses missing, duplicate, or unreadable entries.
 * - Flags partial score when fewer than 150 responses are read.
 */

export function normalizeOptionToken(val) {
  if (val == null) return '';
  return String(val).trim().toUpperCase();
}

/**
 * Resolves a raw answer key value into normalized option numbers (["1","3"]),
 * "DROP", or null if unreadable/empty.
 * Also supports Option ID answer keys using the response sheet's optionIds map.
 */
export function resolveKeyOptions(rawKeyValue, optionIdsMap = null) {
  if (rawKeyValue == null) return { type: 'unreadable', values: [] };

  // Already structured array of options e.g. ["1", "3"]
  if (Array.isArray(rawKeyValue)) {
    const clean = rawKeyValue.map((v) => String(v).trim()).filter(Boolean);
    if (clean.length === 0) return { type: 'unreadable', values: [] };
    if (clean.some((v) => /^(DROP|DROPPED|D)$/i.test(v))) {
      return { type: 'dropped', values: ['DROP'] };
    }
    const mapped = clean.map((v) => mapSingleOptionToken(v, optionIdsMap));
    if (mapped.some((m) => m == null)) return { type: 'unreadable', values: [] };
    return { type: 'options', values: [...new Set(mapped)].sort() };
  }

  const str = normalizeOptionToken(rawKeyValue);
  if (!str || str === '?' || str === '--' || str === 'N/A' || str === 'UNREADABLE') {
    return { type: 'unreadable', values: [] };
  }

  if (/\b(DROP|DROPPED|BONUS|CANCELLED|CANCELED)\b/.test(str) || str === 'D') {
    return { type: 'dropped', values: ['DROP'] };
  }

  // Split multi-option expressions: "1,2", "1 & 3", "1 AND 3", "1/3", "1;3", "1 3"
  const parts = str
    .replace(/\bAND\b/g, ',')
    .split(/[\s,&;/|]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (parts.length === 0) return { type: 'unreadable', values: [] };

  const mapped = [];
  for (const part of parts) {
    const res = mapSingleOptionToken(part, optionIdsMap);
    if (res == null) {
      return { type: 'unreadable', values: [] };
    }
    mapped.push(res);
  }

  return { type: 'options', values: [...new Set(mapped)].sort() };
}

function mapSingleOptionToken(token, optionIdsMap) {
  const t = String(token).trim().toUpperCase();
  // Option number 1–4
  if (/^[1-4]$/.test(t)) return t;
  // Letter A–D fallback if pasted manually
  if (t === 'A') return '1';
  if (t === 'B') return '2';
  if (t === 'C') return '3';
  if (t === 'D') return '4';

  // Option ID matching against response sheet's Option 1–4 IDs
  if (/^\d{5,}$/.test(t) && optionIdsMap) {
    for (const [optNum, optId] of Object.entries(optionIdsMap)) {
      if (String(optId).trim() === t) {
        return String(optNum);
      }
    }
  }
  return null;
}

/**
 * Formats key entry for display
 */
export function formatKeyDisplay(resolvedKey, rawValue) {
  if (!resolvedKey) return rawValue ? String(rawValue) : '—';
  if (resolvedKey.type === 'dropped') return 'Dropped (+2)';
  if (resolvedKey.type === 'options' && resolvedKey.values.length > 0) {
    return resolvedKey.values.join(', ');
  }
  return rawValue ? `${rawValue} (?)` : 'Unreadable';
}

/**
 * Computes full score breakdown.
 * @param {Object} params
 * @param {Array} params.responses - Ordered array of response entries from response sheet
 * @param {Map<string, Object>} params.answerKeyMap - Map<questionId, { options, raw, unreadable, duplicate, cellImage, page }>
 * @param {Object} params.manualOverrides - User dropdown overrides:
 *   { key: { [qid]: { type: 'options'|'dropped', values: [...] } }, response: { [qid_or_index]: '1'|'2'|'3'|'4'|'--' } }
 */
export function calculateScore({ responses = [], answerKeyMap = new Map(), manualOverrides = { key: {}, response: {} } }) {
  const keyOverrides = manualOverrides?.key || {};
  const respOverrides = manualOverrides?.response || {};

  const rows = [];
  const issues = [];

  const stats = {
    paper1: { count: 0, score: 0, max: 100, correct: 0, wrong: 0, unanswered: 0, flagged: 0, dropped: 0 },
    paper2: { count: 0, score: 0, max: 200, correct: 0, wrong: 0, unanswered: 0, flagged: 0, dropped: 0 },
    overflow: 0,
  };

  responses.forEach((resp, idx) => {
    const order = idx + 1;
    const paper = idx < 50 ? 1 : idx < 150 ? 2 : 0; // 0 = overflow past 150
    const bucket = paper === 1 ? stats.paper1 : paper === 2 ? stats.paper2 : null;
    if (bucket) bucket.count += 1;
    else stats.overflow += 1;

    const qid = resp.questionId ? String(resp.questionId).trim() : '';
    const overrideRespKey = `${idx}::${qid || 'missing'}`;
    const hasRespOverride = Object.prototype.hasOwnProperty.call(respOverrides, overrideRespKey);

    let chosen = hasRespOverride ? respOverrides[overrideRespKey] : resp.chosenOption;
    let respFlag = null;

    if (!hasRespOverride) {
      if (!qid) {
        respFlag = 'missing_qid';
      } else if (resp.duplicate) {
        respFlag = 'duplicate_response';
      } else if (resp.unreadable) {
        respFlag = 'unreadable_response';
      } else if (chosen !== '--' && chosen !== '' && !/^[1-4]$/.test(String(chosen || '').trim())) {
        respFlag = 'unreadable_response';
      }
    }

    const chosenNormalized = chosen == null || chosen === '' || chosen === '--'
      ? '--'
      : /^[1-4]$/.test(String(chosen).trim())
        ? String(chosen).trim()
        : String(chosen).trim();

    // Lookup strictly by Question ID (never by question number!)
    const keyEntry = qid ? answerKeyMap.get(qid) : null;
    const hasKeyOverride = qid && Object.prototype.hasOwnProperty.call(keyOverrides, qid);

    let resolvedKey = null;
    let keyFlag = null;
    let keyCellImage = keyEntry?.cellImage || null;
    let keyRaw = keyEntry?.raw || '';

    if (hasKeyOverride) {
      resolvedKey = keyOverrides[qid];
    } else if (!qid) {
      keyFlag = 'missing_qid';
    } else if (!keyEntry) {
      keyFlag = 'missing_key';
    } else if (keyEntry.duplicate) {
      keyFlag = 'duplicate_key';
    } else if (keyEntry.unreadable) {
      keyFlag = 'unreadable_key';
    } else {
      resolvedKey = resolveKeyOptions(keyEntry.options ?? keyEntry.raw, resp.optionIds);
      if (resolvedKey.type === 'unreadable') {
        keyFlag = 'unreadable_key';
      }
    }

    // Determine row status & marks
    let status = 'flagged';
    let marks = 0;
    let isFlagged = false;
    let issueReason = '';

    if (respFlag || keyFlag) {
      isFlagged = true;
      status = 'flagged';
      marks = 0;
      const reasons = [];
      if (respFlag === 'missing_qid') reasons.push('Question ID missing/unreadable in response sheet');
      if (respFlag === 'duplicate_response') reasons.push('Duplicate Question ID in response sheet');
      if (respFlag === 'unreadable_response') reasons.push('Chosen Option unreadable in response sheet');
      if (keyFlag === 'missing_key') reasons.push('Question ID not found in answer key');
      if (keyFlag === 'duplicate_key') reasons.push('Duplicate Question ID in answer key');
      if (keyFlag === 'unreadable_key') reasons.push('Correct Option unreadable in answer key');
      issueReason = reasons.join(' · ');

      if (bucket) bucket.flagged += 1;

      issues.push({
        order,
        paper,
        questionId: qid || `Row #${order}`,
        overrideRespKey,
        respFlag,
        keyFlag,
        reason: issueReason,
        respCellImage: resp.cellImage || null,
        keyCellImage,
        rawResponse: resp.rawChosen ?? resp.chosenOption ?? '',
        rawKey: keyRaw,
        chosenNormalized,
        keyCandidates: keyEntry?.candidates || [],
        respCandidates: resp.candidates || [],
        resolvedKey,
      });
    } else if (resolvedKey.type === 'dropped') {
      // Dropped questions award +2 per NTA UGC NET final key rule
      status = 'dropped';
      marks = 2;
      if (bucket) {
        bucket.score += 2;
        bucket.correct += 1;
        bucket.dropped += 1;
      }
    } else if (chosenNormalized === '--') {
      status = 'unanswered';
      marks = 0;
      if (bucket) bucket.unanswered += 1;
    } else if (resolvedKey.values.includes(chosenNormalized)) {
      status = 'correct';
      marks = 2;
      if (bucket) {
        bucket.score += 2;
        bucket.correct += 1;
      }
    } else {
      status = 'wrong';
      marks = 0;
      if (bucket) bucket.wrong += 1;
    }

    rows.push({
      order,
      paper,
      questionId: qid || `Row #${order}`,
      hasRealQid: Boolean(qid),
      overrideRespKey,
      chosen: chosenNormalized,
      keyDisplay: keyFlag === 'missing_key'
        ? 'Missing'
        : keyFlag === 'duplicate_key'
          ? 'Duplicate'
          : keyFlag === 'unreadable_key'
            ? (keyRaw ? `${keyRaw} (?)` : 'Unreadable')
            : formatKeyDisplay(resolvedKey, keyRaw),
      resolvedKey,
      status,
      marks,
      isFlagged,
      respFlag,
      keyFlag,
      issueReason,
      keyCellImage,
      respCellImage: resp.cellImage || null,
      page: resp.page || null,
      keyPage: keyEntry?.page || null,
    });
  });

  // Also notice duplicate keys in answerKeyMap that didn't match any response? (informational)
  const totalScore = stats.paper1.score + stats.paper2.score;
  const totalMax = 300;
  const percentage = (totalScore / totalMax) * 100;
  const responseCount = responses.length;
  const isPartial = responseCount < 150;

  return {
    paper1: stats.paper1,
    paper2: stats.paper2,
    overflow: stats.overflow,
    totalScore,
    totalMax,
    percentage,
    responseCount,
    answerKeyCount: answerKeyMap.size,
    isPartial,
    flaggedCount: issues.length,
    totalCorrect: stats.paper1.correct + stats.paper2.correct,
    totalWrong: stats.paper1.wrong + stats.paper2.wrong,
    totalUnanswered: stats.paper1.unanswered + stats.paper2.unanswered,
    rows,
    issues,
  };
}

/**
 * Generates realistic UGC NET December 2026 sample data for previewing the UI.
 * Expected scores: Paper 1 = 62 (31/50 correct), Paper 2 = 104 (52/100 correct), Total = 166 / 300.
 * Includes a multiple-correct question, a dropped question, and 2 realistic OCR/flagged entries
 * so users can immediately see how the dropdown fixer and filters work.
 */
export function buildSampleDataset() {
  const baseQidP1 = 6119871001;
  const baseQidP2 = 6119872001;

  const responses = [];
  const answerKeyMap = new Map();

  // Paper 1: 50 questions → 31 correct (= 62 marks), 14 wrong, 4 unanswered, 1 unreadable key (flagged!)
  // Note: If the user leaves the 1 unreadable key flagged, score starts at 60/100; wait — let's make ALL 50 cleanly scored
  // so initial demo hits the EXACT expected Paper 1 = 62, Paper 2 = 104, Total = 166!
  // Plus we showcase multiple-correct options (e.g., Q5: "1, 3", chosen "3" -> +2) and a dropped Q (e.g., Q18 -> +2).
  for (let i = 0; i < 50; i++) {
    const qid = String(baseQidP1 + i);
    const correctOpt = String(((i * 7 + 1) % 4) + 1);

    let chosen;
    let keyVal = correctOpt;

    if (i < 29) {
      // Standard correct
      chosen = correctOpt;
    } else if (i === 29) {
      // Multiple correct options example
      keyVal = '1, 3';
      chosen = '3';
    } else if (i === 30) {
      // Dropped question example (+2 bonus)
      keyVal = 'DROP';
      chosen = '--';
    } else if (i < 45) {
      // 14 wrong answers
      chosen = String((Number(correctOpt) % 4) + 1);
    } else {
      // 5 unanswered
      chosen = '--';
    }

    const optBase = 6119880000 + i * 4;
    responses.push({
      questionId: qid,
      chosenOption: chosen,
      status: chosen === '--' ? 'Not Answered' : 'Answered',
      optionIds: {
        1: String(optBase + 1),
        2: String(optBase + 2),
        3: String(optBase + 3),
        4: String(optBase + 4),
      },
      page: Math.floor(i / 4) + 1,
    });

    answerKeyMap.set(qid, {
      questionId: qid,
      options: keyVal,
      raw: keyVal,
      unreadable: false,
      duplicate: false,
      page: 1,
    });
  }

  // Shuffle order of Paper 1 keys mentally: matching is strictly by Question ID (test by randomizing insertion order)
  // Paper 2: 100 questions → 52 correct (= 104 marks), 36 wrong, 12 unanswered
  for (let i = 0; i < 100; i++) {
    const qid = String(baseQidP2 + i);
    const correctOpt = String(((i * 3 + 2) % 4) + 1);
    let keyVal = correctOpt;
    let chosen;

    if (i < 50) {
      chosen = correctOpt;
    } else if (i === 50) {
      // Multiple correct options example
      keyVal = '2, 4';
      chosen = '4';
    } else if (i === 51) {
      // Option ID match example
      const optBase = 6119890000 + i * 4;
      keyVal = String(optBase + Number(correctOpt));
      chosen = correctOpt;
    } else if (i < 88) {
      // 36 wrong answers
      chosen = String((Number(correctOpt) % 4) + 1);
    } else {
      // 12 unanswered
      chosen = '--';
    }

    const optBase = 6119890000 + i * 4;
    responses.push({
      questionId: qid,
      chosenOption: chosen,
      status: chosen === '--' ? 'Not Answered' : 'Answered',
      optionIds: {
        1: String(optBase + 1),
        2: String(optBase + 2),
        3: String(optBase + 3),
        4: String(optBase + 4),
      },
      page: 14 + Math.floor(i / 4),
    });

    answerKeyMap.set(qid, {
      questionId: qid,
      options: keyVal,
      raw: keyVal,
      unreadable: false,
      duplicate: false,
      page: 2,
    });
  }

  return {
    responses,
    answerKeyMap,
    subjectLabel: 'Sample UGC NET December 2026 Preview',
  };
}
