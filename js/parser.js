/**
 * parser.js — Client-side PDF, OCR, and Paste-Text parser for NTA UGC NET documents.
 *
 * Uses:
 * - pdf.js (4.10.38 ESM) for selectable text & high-DPI page rendering.
 * - Tesseract.js v5 for scanned/image-based pages.
 *
 * Special handling:
 * - Answer key scanned pages: locates each Question ID, then crops & OCRs the
 *   Correct Option cell in the SAME row separately for maximum accuracy.
 * - Response sheet: extracts Question ID, Option 1–4 IDs, Status, and Chosen Option
 *   strictly from each question's info box in sheet order.
 * - Never guesses: flags unreadable, missing, and duplicate entries for dropdown review.
 */

const PDFJS_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.min.mjs';
const PDFJS_WORKER_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.worker.min.mjs';

let pdfjsLibPromise = null;

async function loadPdfJs() {
  if (!pdfjsLibPromise) {
    pdfjsLibPromise = import(PDFJS_URL).then((mod) => {
      mod.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
      return mod;
    });
  }
  return pdfjsLibPromise;
}

function throwIfAborted(signal) {
  if (signal?.aborted) {
    const err = new Error('Processing cancelled by user.');
    err.name = 'AbortError';
    throw err;
  }
}

/**
 * Helper to create and cleanly tear down a Tesseract worker.
 */
async function createOcrWorker(signal, onProgress) {
  throwIfAborted(signal);
  if (!window.Tesseract || typeof window.Tesseract.createWorker !== 'function') {
    throw new Error('OCR engine (Tesseract.js) failed to load. Check your internet connection or use Paste Text mode.');
  }
  onProgress?.({ stage: 'Loading OCR', detail: 'Initializing Tesseract.js language pack (first run may take a few seconds)…' });
  const worker = await window.Tesseract.createWorker('eng', 1, {
    logger: () => {
      // Keep UI calm; page-by-page progress is reported explicitly
    },
  });

  if (signal?.aborted) {
    await worker.terminate().catch(() => {});
    throwIfAborted(signal);
  }
  return worker;
}

/**
 * Cleans up an OCR'd Correct Option cell value without guessing.
 * Returns { valid, value, raw, unreadable }
 */
function parseAnswerKeyValue(rawText) {
  const original = String(rawText ?? '').trim();
  if (!original) return { valid: false, value: null, raw: '', unreadable: true };

  // Strip surrounding noise brackets/colons
  const cleaned = original
    .replace(/^[:=\-\s|]+|[:=\-\s|]+$/g, '')
    .replace(/[()[\]]/g, '')
    .trim();

  const upper = cleaned.toUpperCase();

  if (/^(DROP|DROPPED|BONUS|CANCELLED|CANCELED)$/i.test(upper)) {
    return { valid: true, value: 'DROP', raw: original, unreadable: false };
  }

  // Exact Option ID (6-14 digits)
  if (/^\d{6,14}$/.test(cleaned)) {
    return { valid: true, value: cleaned, raw: original, unreadable: false };
  }

  // Multiple Option IDs separated by comma / & / slash / space
  const tokens = upper
    .replace(/\bAND\b/g, ',')
    .replace(/[&;/|]+/g, ',')
    .split(/[,\s]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  if (tokens.length > 0 && tokens.every((t) => /^\d{6,14}$/.test(t))) {
    return { valid: true, value: tokens.join(', '), raw: original, unreadable: false };
  }

  // Single or multiple option numbers (1–4)
  if (tokens.length > 0 && tokens.every((t) => /^[1-4]$/.test(t))) {
    return { valid: true, value: [...new Set(tokens)].sort().join(', '), raw: original, unreadable: false };
  }

  // Compact multi-option string like "1,2" already split; check "1&3" -> handled;
  // check accidental merged OCR digits ONLY if clearly length 2–4 unique 1-4? NO — never guess!
  return { valid: false, value: null, raw: original, unreadable: true };
}

/**
 * Checks if a token looks like an NTA Question ID (6–14 digits).
 */
function isQuestionIdToken(str) {
  const s = String(str ?? '').replace(/[^0-9]/g, '');
  return /^\d{6,14}$/.test(s) && s.length === String(str ?? '').trim().length;
}

/**
 * Groups pdf.js textContent items into visual horizontal rows using Y coordinates.
 */
function groupItemsIntoRows(items, yTolerance = 4.5) {
  const normalized = [];
  for (const item of items) {
    const str = String(item.str ?? '').trim();
    if (!str) continue;
    const x = item.transform?.[4] ?? 0;
    const y = item.transform?.[5] ?? 0;
    const w = item.width ?? 0;
    const h = item.height ?? 10;
    normalized.push({ str, x, y, w, h });
  }

  // Sort top-to-bottom (PDF Y increases upward), then left-to-right
  normalized.sort((a, b) => {
    if (Math.abs(b.y - a.y) > yTolerance) return b.y - a.y;
    return a.x - b.x;
  });

  const rows = [];
  for (const item of normalized) {
    let row = rows.find((r) => Math.abs(r.y - item.y) <= yTolerance);
    if (!row) {
      row = { y: item.y, items: [] };
      rows.push(row);
    }
    row.items.push(item);
  }

  for (const row of rows) {
    row.items.sort((a, b) => a.x - b.x);
    row.text = row.items.map((it) => it.str).join(' ');
  }
  return rows;
}

/**
 * Renders a PDF page onto an offscreen canvas at a safe high DPI scale.
 */
async function renderPageToCanvas(page, targetScale = 2.6) {
  const baseViewport = page.getViewport({ scale: 1 });
  // Cap canvas dimensions so low-memory phones don't crash
  const maxDim = window.innerWidth < 700 ? 2200 : 3200;
  const maxSide = Math.max(baseViewport.width, baseViewport.height);
  const scale = Math.min(targetScale, maxDim / maxSide);
  const viewport = page.getViewport({ scale: Math.max(scale, 1.4) });

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({ canvasContext: ctx, viewport }).promise;
  return { canvas, width: canvas.width, height: canvas.height, scale };
}

/**
 * Crops a rectangle from a source canvas, upscales, adds crisp white padding,
 * converts to high-contrast grayscale/thresholded image for reliable digit OCR.
 */
function preprocessCellCrop(srcCanvas, rect, upscale = 3, pad = 18) {
  const x = Math.max(0, Math.floor(rect.x));
  const y = Math.max(0, Math.floor(rect.y));
  const w = Math.max(8, Math.min(srcCanvas.width - x, Math.ceil(rect.w)));
  const h = Math.max(8, Math.min(srcCanvas.height - y, Math.ceil(rect.h)));

  const out = document.createElement('canvas');
  out.width = w * upscale + pad * 2;
  out.height = h * upscale + pad * 2;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(srcCanvas, x, y, w, h, pad, pad, w * upscale, h * upscale);

  // Adaptive-friendly Otsu binarization on the cropped cell
  const imgData = ctx.getImageData(0, 0, out.width, out.height);
  const d = imgData.data;
  const hist = new Uint32Array(256);
  const grays = new Uint8Array(out.width * out.height);

  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const g = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
    grays[p] = g;
    hist[g]++;
  }

  // Otsu threshold
  const total = grays.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0;
  let wB = 0;
  let varMax = 0;
  let threshold = 160;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > varMax) {
      varMax = between;
      threshold = t;
    }
  }
  // Slightly soften threshold for anti-aliased strokes
  const cutoff = Math.min(200, Math.max(95, threshold + 8));

  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    // Keep border margins clean white
    const v = grays[p] < cutoff ? 0 : 255;
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
    d[i + 3] = 255;
  }
  ctx.putImageData(imgData, 0, 0);

  // Also return a clean thumbnail URL from un-binarized crop for human verification
  const thumb = document.createElement('canvas');
  thumb.width = Math.min(180, w * 2);
  thumb.height = Math.min(72, h * 2);
  const tctx = thumb.getContext('2d');
  tctx.fillStyle = '#ffffff';
  tctx.fillRect(0, 0, thumb.width, thumb.height);
  tctx.drawImage(srcCanvas, x, y, w, h, 0, 0, thumb.width, thumb.height);

  return { canvas: out, thumbUrl: thumb.toDataURL('image/png') };
}

/**
 * Adds an answer key entry into the map while preserving duplicate flags (never silently overwrites!).
 */
function insertKeyEntry(map, entry) {
  const qid = String(entry.questionId ?? '').trim();
  if (!qid) return;
  if (map.has(qid)) {
    const existing = map.get(qid);
    const sameVal =
      !existing.unreadable &&
      !entry.unreadable &&
      String(existing.options ?? existing.raw) === String(entry.options ?? entry.raw);
    if (sameVal) {
      // Exact duplicate row (e.g., repeated header/page break), safe to keep once
      return;
    }
    existing.duplicate = true;
    existing.candidates = [
      ...(existing.candidates || [existing.raw || String(existing.options || '')]),
      entry.raw || String(entry.options || ''),
    ].filter(Boolean);
    existing.unreadable = false;
    return;
  }
  map.set(qid, {
    questionId: qid,
    options: entry.options ?? null,
    raw: entry.raw ?? '',
    unreadable: Boolean(entry.unreadable),
    duplicate: false,
    cellImage: entry.cellImage || null,
    page: entry.page || null,
    candidates: entry.raw ? [entry.raw] : [],
  });
}

/**
 * Extract Answer Key entries from a selectable-text PDF page using spatial row alignment.
 * Handles both single-column and side-by-side multi-column key tables!
 */
function parseAnswerKeyFromTextRows(rows, pageNum, keyMap) {
  let found = 0;

  // Detect table header Y if present
  for (const row of rows) {
    const items = row.items;
    for (let i = 0; i < items.length; i++) {
      const token = items[i].str.replace(/[,:;]/g, '').trim();
      if (!isQuestionIdToken(token)) continue;

      // Skip header dates/application numbers if clearly in header line
      if (/^(date|exam|roll|application|shift|subject|page)/i.test(row.text) && items.length < 4) {
        continue;
      }

      // Find the next non-empty cell to the right in the same row (same table column group)
      const qx = items[i].x;
      const qw = items[i].w || 45;
      const rightItems = items.slice(i + 1).filter((it) => it.x >= qx + qw * 0.4);

      // Stop before the next Question ID in the same horizontal row (multi-column key tables!)
      const nextQIdx = rightItems.findIndex((it) => isQuestionIdToken(it.str.replace(/[,:;]/g, '').trim()));
      const cellItems = nextQIdx >= 0 ? rightItems.slice(0, nextQIdx) : rightItems;

      // Also stop if there's a large gap representing a brand-new column (like next Q.No.)
      const filteredCell = [];
      let prevRight = qx + qw;
      for (const it of cellItems) {
        const s = it.str.trim();
        if (!s) continue;
        // Stop at obvious next serial number far to the right after we already read a value
        if (filteredCell.length > 0 && it.x - prevRight > 55) break;
        filteredCell.push(s);
        prevRight = Math.max(prevRight, it.x + (it.w || 16));
        if (filteredCell.length >= 4) break;
      }

      // Multi-column NTA tables often place the next column's serial number (e.g. "51")
      // immediately before the next Question ID. Strip it if earlier tokens already parse cleanly.
      if (nextQIdx >= 0 && filteredCell.length >= 2) {
        const last = filteredCell[filteredCell.length - 1];
        if (/^\d{1,3}$/.test(last) && Number(last) >= 1 && Number(last) <= 250) {
          const withoutLast = filteredCell.slice(0, -1).join(' ').trim();
          if (parseAnswerKeyValue(withoutLast).valid) {
            filteredCell.pop();
          }
        }
      }

      const candidateRaw = filteredCell.join(' ').trim();
      const parsed = parseAnswerKeyValue(candidateRaw);

      insertKeyEntry(keyMap, {
        questionId: token,
        options: parsed.valid ? parsed.value : null,
        raw: candidateRaw,
        unreadable: !parsed.valid,
        page: pageNum,
      });
      found++;
    }
  }
  return found;
}

/**
 * Extracts Answer Key from a SCANNED page by:
 * 1) Running Tesseract OCR to locate Question IDs and column geometry
 * 2) Cropping each row's Correct Option cell SEPARATELY
 * 3) Running dedicated single-line high-contrast OCR on that cell alone
 */
async function parseAnswerKeyScannedPage(canvas, pageNum, worker, keyMap, signal, onProgress, pageProgressBase, pageProgressSpan) {
  throwIfAborted(signal);
  onProgress?.({
    stage: `OCR Page ${pageNum}`,
    detail: `Scanning layout & locating Question IDs on page ${pageNum}…`,
    percent: Math.round(pageProgressBase),
  });

  await worker.setParameters({
    tessedit_pageseg_mode: '6', // Uniform block of text
    tessedit_char_whitelist: '',
  });

  const pageRes = await worker.recognize(canvas);
  throwIfAborted(signal);

  const words = (pageRes?.data?.words || []).filter((w) => w.text && w.text.trim());
  const qidWords = [];

  for (const w of words) {
    const digitsOnly = w.text.replace(/[^0-9]/g, '');
    if (digitsOnly.length >= 6 && digitsOnly.length <= 14 && digitsOnly.length / w.text.trim().length >= 0.75) {
      qidWords.push({
        qid: digitsOnly,
        bbox: w.bbox,
        cx: (w.bbox.x0 + w.bbox.x1) / 2,
        cy: (w.bbox.y0 + w.bbox.y1) / 2,
        h: Math.max(12, w.bbox.y1 - w.bbox.y0),
      });
    }
  }

  if (qidWords.length === 0) {
    return 0;
  }

  // Group QID words into vertical columns (handles 1-col, 2-col, or 3-col NTA answer key sheets)
  const sortedByX = [...qidWords].sort((a, b) => a.bbox.x0 - b.bbox.x0);
  const columns = [];
  for (const qw of sortedByX) {
    const col = columns.find((c) => Math.abs(c.avgX - qw.bbox.x0) < canvas.width * 0.14);
    if (col) {
      col.items.push(qw);
      col.avgX = col.items.reduce((s, it) => s + it.bbox.x0, 0) / col.items.length;
    } else {
      columns.push({ avgX: qw.bbox.x0, items: [qw] });
    }
  }
  columns.sort((a, b) => a.avgX - b.avgX);

  // Detect any "Correct" / "Answer" / "Key" header words to sharpen cell X bounds
  const headerWords = words.filter((w) => /^(correct|answer|ans|key)$/i.test(w.text.replace(/[^a-z]/gi, '')));
  const optionHeaderWords = words.filter((w) => /^option$/i.test(w.text.replace(/[^a-z]/gi, '')));

  // Configure Tesseract for crisp single-cell OCR
  await worker.setParameters({
    tessedit_pageseg_mode: '7', // Single text line
    tessedit_char_whitelist: '0123456789,&/ DROPdrop',
  });

  const totalQids = qidWords.length;
  let processed = 0;

  for (let cIdx = 0; cIdx < columns.length; cIdx++) {
    const col = columns[cIdx];
    const nextCol = columns[cIdx + 1];
    const maxRightX = nextCol ? nextCol.avgX - canvas.width * 0.04 : canvas.width - 12;

    const avgQidRight = col.items.reduce((s, it) => s + it.bbox.x1, 0) / col.items.length;
    const colSpanWidth = maxRightX - avgQidRight;

    // Look for a matching header in this column band (prefer Correct/Key/Ans over generic Option)
    const primaryHeaders = headerWords.filter((hw) => hw.bbox.x0 > avgQidRight - 10 && hw.bbox.x1 < maxRightX + 10);
    const colHeaders = primaryHeaders.length > 0
      ? primaryHeaders
      : optionHeaderWords.filter((hw) => hw.bbox.x0 > avgQidRight - 10 && hw.bbox.x1 < maxRightX + 10);
    let cellX0 = avgQidRight + Math.min(28, colSpanWidth * 0.08);
    let cellX1 = Math.min(maxRightX, avgQidRight + Math.min(canvas.width * 0.24, colSpanWidth * 0.92));

    if (colHeaders.length > 0) {
      // Favor the rightmost header cluster ("Correct Option")
      const rightmost = colHeaders.reduce((best, h) => (h.bbox.x0 > best.bbox.x0 ? h : best), colHeaders[0]);
      cellX0 = Math.max(avgQidRight + 6, rightmost.bbox.x0 - 38);
      cellX1 = Math.min(maxRightX, rightmost.bbox.x1 + 52);
    }

    // Sort top-to-bottom within column
    col.items.sort((a, b) => a.bbox.y0 - b.bbox.y0);

    for (const qItem of col.items) {
      throwIfAborted(signal);
      processed++;
      const cellPadY = Math.max(6, Math.round(qItem.h * 0.38));
      const rect = {
        x: cellX0,
        y: qItem.bbox.y0 - cellPadY,
        w: Math.max(40, cellX1 - cellX0),
        h: qItem.h + cellPadY * 2,
      };

      const { canvas: cropCanvas, thumbUrl } = preprocessCellCrop(canvas, rect, 3, 20);
      const cellRes = await worker.recognize(cropCanvas);
      const rawCellText = (cellRes?.data?.text || '').replace(/\s+/g, ' ').trim();
      const confidence = cellRes?.data?.confidence ?? 0;

      const parsed = parseAnswerKeyValue(rawCellText);
      const isReliable = parsed.valid && (confidence >= 45 || parsed.value === 'DROP');

      insertKeyEntry(keyMap, {
        questionId: qItem.qid,
        options: isReliable ? parsed.value : null,
        raw: rawCellText,
        unreadable: !isReliable,
        cellImage: thumbUrl,
        page: pageNum,
      });

      const pct = pageProgressBase + (processed / totalQids) * pageProgressSpan;
      onProgress?.({
        stage: `Cell OCR · Page ${pageNum}`,
        detail: `Page ${pageNum}: Read cell ${processed}/${totalQids} (QID ${qItem.qid})`,
        percent: Math.round(Math.min(99, pct)),
      });
    }
  }

  return processed;
}

/**
 * Parses Answer Key PDF (selectable text first, OCR fallback per page with cell cropping).
 */
export async function parseAnswerKeyPdf(file, { signal, onProgress, onLog } = {}) {
  throwIfAborted(signal);
  onProgress?.({ stage: 'Loading PDF.js', detail: `Opening ${file.name}…`, percent: 2 });

  const pdfjsLib = await loadPdfJs();
  const data = await file.arrayBuffer();
  throwIfAborted(signal);

  let pdf;
  try {
    pdf = await pdfjsLib.getDocument({ data }).promise;
  } catch (err) {
    if (err?.name === 'PasswordException') {
      throw new Error('The Answer Key PDF is password-protected. Please unlock it or use Paste Text mode.');
    }
    throw new Error(`Could not open Answer Key PDF (${err?.message || 'invalid PDF'}). Try re-downloading it or use Paste Text mode.`);
  }

  const totalPages = pdf.numPages;
  const keyMap = new Map();
  let ocrWorker = null;
  let ocrPages = 0;

  try {
    for (let p = 1; p <= totalPages; p++) {
      throwIfAborted(signal);
      const basePct = 5 + ((p - 1) / totalPages) * 40;
      const spanPct = 40 / totalPages;

      onProgress?.({
        stage: `Answer Key · Page ${p}/${totalPages}`,
        detail: `Checking selectable text on page ${p} of ${totalPages}…`,
        percent: Math.round(basePct),
      });

      const page = await pdf.getPage(p);
      const textContent = await page.getTextContent();
      const rawJoined = textContent.items.map((it) => it.str).join('').trim();
      const hasSelectableText = rawJoined.length >= 25 && /\d{5,}/.test(rawJoined);

      if (hasSelectableText) {
        const rows = groupItemsIntoRows(textContent.items, 4.5);
        const found = parseAnswerKeyFromTextRows(rows, p, keyMap);
        onLog?.(`Answer Key p.${p}: Extracted ${found} entries from selectable text.`);

        // If selectable text existed (e.g. header only) but yielded 0 QIDs, try OCR fallback
        if (found === 0) {
          ocrPages++;
          if (!ocrWorker) ocrWorker = await createOcrWorker(signal, onProgress);
          const { canvas } = await renderPageToCanvas(page, 2.8);
          const ocrFound = await parseAnswerKeyScannedPage(canvas, p, ocrWorker, keyMap, signal, onProgress, basePct, spanPct);
          onLog?.(`Answer Key p.${p}: OCR cell-crop read ${ocrFound} entries.`);
        }
      } else {
        ocrPages++;
        if (!ocrWorker) ocrWorker = await createOcrWorker(signal, onProgress);
        onLog?.(`Answer Key p.${p}: No selectable text — running cell-by-cell OCR.`);
        const { canvas } = await renderPageToCanvas(page, 2.8);
        const ocrFound = await parseAnswerKeyScannedPage(canvas, p, ocrWorker, keyMap, signal, onProgress, basePct, spanPct);
        onLog?.(`Answer Key p.${p}: OCR cell-crop read ${ocrFound} entries.`);
      }
    }
  } finally {
    if (ocrWorker) {
      await ocrWorker.terminate().catch(() => {});
    }
  }

  return { keyMap, totalPages, ocrPages };
}

/**
 * Parses Answer Key from pasted text.
 * Supports:
 * - "6119872160  2"
 * - "1  6119872160  1, 3"
 * - "Question ID : 6119872160 Correct Option : 2"
 * - Tab/comma/pipe separated lines
 * - Multi-option keys ("1 & 3", "1,2", "1 and 4") and "DROP" / "DROPPED"
 */
export function parseAnswerKeyText(text) {
  const keyMap = new Map();
  const lines = String(text ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Pattern: labeled "Question ID : X ... Correct Option : Y"
    const labeled = line.match(/question\s*id\s*[:\-]?\s*(\d{5,14}).*?(?:correct\s*option(?:\s*id)?|answer|key)\s*[:\-]?\s*([0-9a-zA-Z,\s&/|]+)$/i);
    if (labeled) {
      const qid = labeled[1].trim();
      const parsed = parseAnswerKeyValue(labeled[2]);
      insertKeyEntry(keyMap, {
        questionId: qid,
        options: parsed.valid ? parsed.value : null,
        raw: labeled[2].trim(),
        unreadable: !parsed.valid,
        page: 1,
      });
      continue;
    }

    // Look for first 6–14 digit Question ID in the line
    const qMatch = line.match(/\b(\d{6,14})\b/);
    if (!qMatch) continue;
    const qid = qMatch[1];
    const afterQid = line.slice(qMatch.index + qMatch[0].length).replace(/^[\t ,:|;\-]+/, '').trim();

    if (!afterQid) {
      // Maybe value is on next line if single token
      const next = lines[i + 1];
      if (next && !/\b\d{6,14}\b/.test(next)) {
        const parsed = parseAnswerKeyValue(next);
        insertKeyEntry(keyMap, {
          questionId: qid,
          options: parsed.valid ? parsed.value : null,
          raw: next,
          unreadable: !parsed.valid,
          page: 1,
        });
        i++;
        continue;
      }
      insertKeyEntry(keyMap, { questionId: qid, options: null, raw: '', unreadable: true, page: 1 });
      continue;
    }

    const parsed = parseAnswerKeyValue(afterQid);
    insertKeyEntry(keyMap, {
      questionId: qid,
      options: parsed.valid ? parsed.value : null,
      raw: afterQid,
      unreadable: !parsed.valid,
      page: 1,
    });
  }

  return keyMap;
}

/**
 * Extracts structured response sheet info boxes from ordered text.
 */
function extractResponsesFromText(fullText, pageNum = 1) {
  const responses = [];
  const text = String(fullText ?? '').replace(/\r/g, '\n');

  // Primary NTA format: info boxes containing "Question ID : X" ... "Chosen Option : Y"
  const qidRegex = /question\s*(?:id|no\.?\s*id)\s*[:\-]?\s*(\d{5,14})/gi;
  const matches = [];
  let m;
  while ((m = qidRegex.exec(text)) !== null) {
    matches.push({ index: m.index, qid: m[1].trim() });
  }

  if (matches.length > 0) {
    for (let i = 0; i < matches.length; i++) {
      const start = matches[i].index;
      const end = i + 1 < matches.length ? matches[i + 1].index : text.length;
      const block = text.slice(start, end);

      // Extract Option 1–4 IDs (for Option ID answer keys!)
      const optionIds = {};
      const optIdRegex = /option\s*([1-4])\s*id\s*[:\-]?\s*(\d{5,14})/gi;
      let om;
      while ((om = optIdRegex.exec(block)) !== null) {
        optionIds[om[1]] = om[2].trim();
      }

      // Extract Status
      const statusMatch = block.match(/status\s*[:\-]?\s*(answered(?:\s+and\s+marked\s+for\s+review)?|not\s+answered|not\s+visited|marked\s+for\s+review)/i);
      const status = statusMatch ? statusMatch[1].replace(/\s+/g, ' ').trim() : '';

      // Extract Chosen Option
      const chosenMatch = block.match(/chosen\s*option\s*[:\-]?\s*([1-4]|--|—|-|N\/A|none|blank|[^\s\n]{1,6})?/i);
      let rawChosen = chosenMatch && chosenMatch[1] ? chosenMatch[1].trim() : '';
      let chosenOption = '--';
      let unreadable = false;

      if (rawChosen === '--' || rawChosen === '—' || rawChosen === '-' || /^(none|blank|n\/a)$/i.test(rawChosen)) {
        chosenOption = '--';
      } else if (/^[1-4]$/.test(rawChosen)) {
        chosenOption = rawChosen;
      } else if (!rawChosen) {
        if (/not\s+answered|not\s+visited/i.test(status)) {
          chosenOption = '--';
        } else if (/answered/i.test(status)) {
          // Status says answered, but chosen option could not be read -> flag!
          unreadable = true;
          chosenOption = '';
        } else {
          chosenOption = '--';
        }
      } else {
        // Unexpected token in Chosen Option -> flag without guessing
        unreadable = true;
        chosenOption = rawChosen;
      }

      responses.push({
        questionId: matches[i].qid,
        chosenOption,
        rawChosen,
        status,
        optionIds: Object.keys(optionIds).length > 0 ? optionIds : null,
        unreadable,
        duplicate: false,
        page: pageNum,
      });
    }
    return responses;
  }

  // Fallback compact format (e.g. pasted "6119872160  2" or "6119872160  --")
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  for (const line of lines) {
    const cm = line.match(/\b(\d{6,14})\b[\s,:\t|\-]+([1-4]|--|—|-|\?)\s*$/);
    if (!cm) continue;
    const raw = cm[2];
    const isDash = raw === '--' || raw === '—' || raw === '-';
    const isUnreadable = raw === '?';
    responses.push({
      questionId: cm[1],
      chosenOption: isDash ? '--' : isUnreadable ? '' : raw,
      rawChosen: raw,
      status: isDash ? 'Not Answered' : 'Answered',
      optionIds: null,
      unreadable: isUnreadable,
      duplicate: false,
      page: pageNum,
    });
  }

  return responses;
}

/**
 * Flags duplicate Question IDs in response list without deleting or silently merging them.
 */
function markDuplicateResponses(responses) {
  const seen = new Map();
  for (const r of responses) {
    if (!r.questionId) continue;
    if (seen.has(r.questionId)) {
      const first = seen.get(r.questionId);
      first.duplicate = true;
      r.duplicate = true;
    } else {
      seen.set(r.questionId, r);
    }
  }
  return responses;
}

/**
 * Parses Response Sheet PDF (selectable text first, OCR fallback per page).
 */
export async function parseResponseSheetPdf(file, { signal, onProgress, onLog } = {}) {
  throwIfAborted(signal);
  onProgress?.({ stage: 'Loading PDF.js', detail: `Opening ${file.name}…`, percent: 50 });

  const pdfjsLib = await loadPdfJs();
  const data = await file.arrayBuffer();
  throwIfAborted(signal);

  let pdf;
  try {
    pdf = await pdfjsLib.getDocument({ data }).promise;
  } catch (err) {
    if (err?.name === 'PasswordException') {
      throw new Error('The Response Sheet PDF is password-protected. Please unlock it or use Paste Text mode.');
    }
    throw new Error(`Could not open Response Sheet PDF (${err?.message || 'invalid PDF'}). Try re-downloading it or use Paste Text mode.`);
  }

  const totalPages = pdf.numPages;
  const allResponses = [];
  let ocrWorker = null;
  let ocrPages = 0;

  try {
    for (let p = 1; p <= totalPages; p++) {
      throwIfAborted(signal);
      const pct = Math.round(52 + ((p - 1) / totalPages) * 44);
      onProgress?.({
        stage: `Response Sheet · Page ${p}/${totalPages}`,
        detail: `Reading page ${p} of ${totalPages}…`,
        percent: pct,
      });

      const page = await pdf.getPage(p);
      const textContent = await page.getTextContent();
      const rawJoined = textContent.items.map((it) => it.str).join(' ').trim();
      const hasSelectableText = rawJoined.replace(/\s/g, '').length >= 25;

      let pageText = '';
      if (hasSelectableText) {
        // Reconstruct reading order by visual rows
        const rows = groupItemsIntoRows(textContent.items, 4.5);
        pageText = rows.map((r) => r.text).join('\n');
        const extracted = extractResponsesFromText(pageText, p);

        // If page had text containing "Question ID" or "Chosen Option" but parser got 0, fallback to OCR
        if (extracted.length === 0 && /question\s*id|chosen\s*option/i.test(pageText)) {
          ocrPages++;
          if (!ocrWorker) ocrWorker = await createOcrWorker(signal, onProgress);
          const { canvas } = await renderPageToCanvas(page, 2.4);
          onProgress?.({
            stage: `OCR Response · Page ${p}/${totalPages}`,
            detail: `Re-reading question info boxes on page ${p} with OCR…`,
            percent: pct,
          });
          const res = await ocrWorker.recognize(canvas);
          throwIfAborted(signal);
          const ocrExtracted = extractResponsesFromText(res?.data?.text || '', p);
          allResponses.push(...ocrExtracted);
          onLog?.(`Response p.${p}: OCR recovered ${ocrExtracted.length} info box(es).`);
        } else {
          allResponses.push(...extracted);
          if (extracted.length > 0) {
            onLog?.(`Response p.${p}: Read ${extracted.length} question info box(es).`);
          }
        }
      } else {
        ocrPages++;
        if (!ocrWorker) ocrWorker = await createOcrWorker(signal, onProgress);
        onLog?.(`Response p.${p}: No selectable text — running OCR on page ${p}.`);
        onProgress?.({
          stage: `OCR Response · Page ${p}/${totalPages}`,
          detail: `Scanning image page ${p} of ${totalPages} with Tesseract.js…`,
          percent: pct,
        });
        const { canvas } = await renderPageToCanvas(page, 2.4);
        const res = await ocrWorker.recognize(canvas);
        throwIfAborted(signal);
        const ocrExtracted = extractResponsesFromText(res?.data?.text || '', p);
        allResponses.push(...ocrExtracted);
        onLog?.(`Response p.${p}: OCR read ${ocrExtracted.length} question info box(es).`);
      }
    }
  } finally {
    if (ocrWorker) {
      await ocrWorker.terminate().catch(() => {});
    }
  }

  markDuplicateResponses(allResponses);
  return { responses: allResponses, totalPages, ocrPages };
}

/**
 * Parses Response Sheet from pasted text.
 */
export function parseResponseSheetText(text) {
  const responses = extractResponsesFromText(text, 1);
  markDuplicateResponses(responses);
  return responses;
}
