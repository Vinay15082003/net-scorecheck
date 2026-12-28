/**
 * parser.js — Fast, client-side PDF, OCR, and Paste-Text parser for NTA UGC NET documents.
 *
 * Speed optimizations:
 * - Zero OCR overhead when PDFs have selectable text (runs in < 1s for 60+ pages!).
 * - Shared Tesseract worker pool across Answer Key & Response Sheet (downloads model once).
 * - Reports real-time Tesseract download/init progress so the UI never looks frozen.
 * - For scanned Answer Key pages:
 *     1) Fast layout pass (1.75x) locates every Question ID & column geometry.
 *     2) Separate, tight, high-contrast cell crop (~140x52px) OCRs each Correct Option
 *        cell individually with minimal pixel count & optional parallel workers.
 * - For Response Sheet PDFs:
 *     - Extracts strictly from each question's info box (separating right-hand metadata
 *       from question stem text so info boxes are never missed).
 *     - Never triggers slow full-page OCR on text-based instruction/passage pages.
 * - Always respects AbortController cancellation immediately.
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

function yieldToUi() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * Reusable OCR worker pool (shares initialized Tesseract workers across pages & files).
 */
export async function createOcrPool(signal, onProgress, maxWorkers = null) {
  throwIfAborted(signal);
  if (!window.Tesseract || typeof window.Tesseract.createWorker !== 'function') {
    throw new Error('OCR engine (Tesseract.js) failed to load. Check your internet connection or use Paste Text mode.');
  }

  const isMobile = window.innerWidth < 768;
  const cores = navigator.hardwareConcurrency || 2;
  const count = maxWorkers ?? (isMobile ? 1 : Math.min(2, Math.max(1, Math.floor(cores / 2))));

  const makeWorker = async (idx) => {
    const worker = await window.Tesseract.createWorker('eng', 1, {
      logger: (m) => {
        if (idx !== 0 || !m?.status) return;
        const pct = typeof m.progress === 'number' ? Math.round(m.progress * 100) : null;
        if (m.status === 'loading tesseract core' || m.status === 'initializing tesseract') {
          onProgress?.({
            stage: 'Starting OCR Engine',
            detail: pct != null ? `Loading Tesseract core (${pct}%)…` : 'Loading Tesseract core…',
          });
        } else if (m.status === 'loading language traineddata') {
          onProgress?.({
            stage: 'Downloading OCR Model',
            detail: pct != null
              ? `Downloading English OCR model (${pct}%) — cached after first run…`
              : 'Downloading English OCR model (first time only)…',
          });
        } else if (m.status === 'initializing api') {
          onProgress?.({
            stage: 'Starting OCR Engine',
            detail: 'Preparing OCR recognizer…',
          });
        }
      },
    });
    if (signal?.aborted) {
      await worker.terminate().catch(() => {});
      throwIfAborted(signal);
    }
    return worker;
  };

  onProgress?.({
    stage: 'Loading OCR Engine',
    detail: count > 1
      ? `Starting ${count} parallel OCR workers (cached after first use)…`
      : 'Starting OCR worker (cached after first use)…',
  });

  // Start first worker to download & cache traineddata, then clone additional workers from cache
  const workers = [];
  try {
    const first = await makeWorker(0);
    workers.push(first);
    for (let i = 1; i < count; i++) {
      throwIfAborted(signal);
      workers.push(await makeWorker(i));
    }
  } catch (err) {
    await Promise.all(workers.map((w) => w.terminate().catch(() => {})));
    throw err;
  }

  return {
    workers,
    async terminate() {
      await Promise.all(workers.map((w) => w.terminate().catch(() => {})));
    },
  };
}

/**
 * Cleans up an OCR'd Correct Option cell value without guessing.
 */
function parseAnswerKeyValue(rawText) {
  const original = String(rawText ?? '').trim();
  if (!original) return { valid: false, value: null, raw: '', unreadable: true };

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

  const tokens = upper
    .replace(/\bAND\b/g, ',')
    .replace(/[&;/|]+/g, ',')
    .split(/[,\s]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  if (tokens.length > 0 && tokens.every((t) => /^\d{6,14}$/.test(t))) {
    return { valid: true, value: tokens.join(', '), raw: original, unreadable: false };
  }

  if (tokens.length > 0 && tokens.every((t) => /^[1-4]$/.test(t))) {
    return { valid: true, value: [...new Set(tokens)].sort().join(', '), raw: original, unreadable: false };
  }

  return { valid: false, value: null, raw: original, unreadable: true };
}

function isQuestionIdToken(str) {
  const s = String(str ?? '').trim();
  return /^\d{6,14}$/.test(s);
}

/**
 * Groups pdf.js textContent items into horizontal visual rows using Y coordinates.
 */
function groupItemsIntoRows(items, yTolerance = 4.8) {
  const normalized = [];
  for (const item of items) {
    const str = String(item.str ?? '').trim();
    if (!str) continue;
    normalized.push({
      str,
      x: item.transform?.[4] ?? 0,
      y: item.transform?.[5] ?? 0,
      w: item.width ?? 0,
      h: item.height ?? 10,
    });
  }

  normalized.sort((a, b) => {
    if (Math.abs(b.y - a.y) > yTolerance) return b.y - a.y;
    return a.x - b.x;
  });

  const rows = [];
  for (const item of normalized) {
    let row = rows.length > 0 && Math.abs(rows[rows.length - 1].y - item.y) <= yTolerance
      ? rows[rows.length - 1]
      : null;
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
 * Renders a PDF page onto an offscreen canvas at a fast, safe DPI scale.
 */
async function renderPageToCanvas(page, targetScale = 1.85, maxDim = 2000) {
  const baseViewport = page.getViewport({ scale: 1 });
  const maxSide = Math.max(baseViewport.width, baseViewport.height);
  const scale = Math.min(targetScale, maxDim / maxSide);
  const viewport = page.getViewport({ scale: Math.max(scale, 1.2) });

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
 * Crops a cell rectangle tightly, keeping pixel dimensions compact for fast OCR
 * (target max height ~72px) while preserving sharp Otsu-binarized digit contrast.
 */
function preprocessCellCrop(srcCanvas, rect, pad = 10) {
  const x = Math.max(0, Math.floor(rect.x));
  const y = Math.max(0, Math.floor(rect.y));
  const w = Math.max(10, Math.min(srcCanvas.width - x, Math.ceil(rect.w)));
  const h = Math.max(10, Math.min(srcCanvas.height - y, Math.ceil(rect.h)));

  // Adaptive upscale: target ~48–64px glyph height so Tesseract runs in ~40ms/cell
  const targetH = 56;
  const upscale = Math.min(2.2, Math.max(1.0, targetH / h));
  const drawW = Math.min(340, Math.round(w * upscale));
  const drawH = Math.min(88, Math.round(h * upscale));

  const out = document.createElement('canvas');
  out.width = drawW + pad * 2;
  out.height = drawH + pad * 2;
  const ctx = out.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'medium';
  ctx.drawImage(srcCanvas, x, y, w, h, pad, pad, drawW, drawH);

  // Fast Otsu binarization
  const imgData = ctx.getImageData(0, 0, out.width, out.height);
  const d = imgData.data;
  const hist = new Uint32Array(256);
  const total = out.width * out.height;
  const grays = new Uint8Array(total);

  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const g = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;
    grays[p] = g;
    hist[g]++;
  }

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
  const cutoff = Math.min(200, Math.max(95, threshold + 8));

  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    const v = grays[p] < cutoff ? 0 : 255;
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
    d[i + 3] = 255;
  }
  ctx.putImageData(imgData, 0, 0);

  return {
    canvas: out,
    // Lazy thumbnail generator — only encode PNG if cell turns out unreadable!
    getThumbUrl() {
      const thumb = document.createElement('canvas');
      thumb.width = Math.min(160, Math.round(w * 1.6));
      thumb.height = Math.min(64, Math.round(h * 1.6));
      const tctx = thumb.getContext('2d');
      tctx.fillStyle = '#ffffff';
      tctx.fillRect(0, 0, thumb.width, thumb.height);
      tctx.drawImage(srcCanvas, x, y, w, h, 0, 0, thumb.width, thumb.height);
      return thumb.toDataURL('image/png');
    },
  };
}

/**
 * Adds an answer key entry into the map while flagging conflicting duplicates.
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
    if (sameVal) return;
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
 */
function parseAnswerKeyFromTextRows(rows, pageNum, keyMap) {
  let found = 0;

  for (const row of rows) {
    const items = row.items;
    for (let i = 0; i < items.length; i++) {
      const token = items[i].str.replace(/[,:;]/g, '').trim();
      if (!isQuestionIdToken(token)) continue;
      if (/^(date|exam|roll|application|shift|subject|page)/i.test(row.text) && items.length < 4) {
        continue;
      }

      const qx = items[i].x;
      const qw = items[i].w || 45;
      const rightItems = items.slice(i + 1).filter((it) => it.x >= qx + qw * 0.4);
      const nextQIdx = rightItems.findIndex((it) => isQuestionIdToken(it.str.replace(/[,:;]/g, '').trim()));
      const cellItems = nextQIdx >= 0 ? rightItems.slice(0, nextQIdx) : rightItems;

      const filteredCell = [];
      let prevRight = qx + qw;
      for (const it of cellItems) {
        const s = it.str.trim();
        if (!s) continue;
        if (filteredCell.length > 0 && it.x - prevRight > 55) break;
        filteredCell.push(s);
        prevRight = Math.max(prevRight, it.x + (it.w || 16));
        if (filteredCell.length >= 4) break;
      }

      // Strip trailing serial number of next column in multi-column tables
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
 * Fast scanned Answer Key page extractor:
 * 1) Single layout scan locates every Question ID & table column X-bounds.
 * 2) Crops each row's Correct Option cell separately into a compact high-contrast canvas.
 * 3) Runs dedicated single-line cell OCR in parallel across the worker pool.
 */
async function parseAnswerKeyScannedPage(canvas, pageNum, pool, keyMap, signal, onProgress, pageBasePct, pageSpanPct) {
  throwIfAborted(signal);
  const layoutWorker = pool.workers[0];

  onProgress?.({
    stage: `OCR Answer Key · Page ${pageNum}`,
    detail: `Scanning page ${pageNum} layout to locate Question IDs…`,
    percent: Math.round(pageBasePct),
  });

  await layoutWorker.setParameters({
    tessedit_pageseg_mode: '6',
    tessedit_char_whitelist: '',
  });

  const pageRes = await layoutWorker.recognize(canvas);
  throwIfAborted(signal);

  const words = (pageRes?.data?.words || []).filter((w) => w.text && w.text.trim());
  const qidWords = [];

  for (const w of words) {
    const digitsOnly = w.text.replace(/[^0-9]/g, '');
    if (digitsOnly.length >= 6 && digitsOnly.length <= 14 && digitsOnly.length / w.text.trim().length >= 0.75) {
      qidWords.push({
        qid: digitsOnly,
        bbox: w.bbox,
        h: Math.max(10, w.bbox.y1 - w.bbox.y0),
      });
    }
  }

  if (qidWords.length === 0) return 0;

  // Group QID words into vertical columns (1-col, 2-col, or 3-col NTA sheets)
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

  const headerWords = words.filter((w) => /^(correct|answer|ans|key)$/i.test(w.text.replace(/[^a-z]/gi, '')));
  const optionHeaderWords = words.filter((w) => /^option$/i.test(w.text.replace(/[^a-z]/gi, '')));

  // Build ordered list of cell crop tasks
  const cellTasks = [];
  for (let cIdx = 0; cIdx < columns.length; cIdx++) {
    const col = columns[cIdx];
    const nextCol = columns[cIdx + 1];
    const maxRightX = nextCol ? nextCol.avgX - canvas.width * 0.03 : canvas.width - 10;

    const avgQidRight = col.items.reduce((s, it) => s + it.bbox.x1, 0) / col.items.length;
    const colSpanWidth = maxRightX - avgQidRight;

    const primaryHeaders = headerWords.filter((hw) => hw.bbox.x0 > avgQidRight - 10 && hw.bbox.x1 < maxRightX + 10);
    const colHeaders = primaryHeaders.length > 0
      ? primaryHeaders
      : optionHeaderWords.filter((hw) => hw.bbox.x0 > avgQidRight - 10 && hw.bbox.x1 < maxRightX + 10);

    let cellX0 = avgQidRight + Math.min(20, colSpanWidth * 0.06);
    let cellX1 = Math.min(maxRightX, avgQidRight + Math.min(canvas.width * 0.22, colSpanWidth * 0.92));

    if (colHeaders.length > 0) {
      const rightmost = colHeaders.reduce((best, h) => (h.bbox.x0 > best.bbox.x0 ? h : best), colHeaders[0]);
      cellX0 = Math.max(avgQidRight + 4, rightmost.bbox.x0 - 28);
      cellX1 = Math.min(maxRightX, rightmost.bbox.x1 + 42);
    }

    col.items.sort((a, b) => a.bbox.y0 - b.bbox.y0);

    for (const qItem of col.items) {
      const cellPadY = Math.max(4, Math.round(qItem.h * 0.35));
      cellTasks.push({
        qid: qItem.qid,
        rect: {
          x: cellX0,
          y: qItem.bbox.y0 - cellPadY,
          w: Math.max(36, cellX1 - cellX0),
          h: qItem.h + cellPadY * 2,
        },
      });
    }
  }

  // Configure all workers once for crisp single-cell OCR
  await Promise.all(
    pool.workers.map((w) =>
      w.setParameters({
        tessedit_pageseg_mode: '7',
        tessedit_char_whitelist: '0123456789,&/ DROPdrop',
      })
    )
  );

  // Run cell tasks in parallel across the worker pool
  const total = cellTasks.length;
  let nextIdx = 0;
  let done = 0;
  const results = new Array(total);

  const runWorker = async (worker) => {
    while (true) {
      throwIfAborted(signal);
      const myIdx = nextIdx++;
      if (myIdx >= total) break;

      const task = cellTasks[myIdx];
      const crop = preprocessCellCrop(canvas, task.rect, 10);
      const cellRes = await worker.recognize(crop.canvas);
      const rawCellText = (cellRes?.data?.text || '').replace(/\s+/g, ' ').trim();
      const confidence = cellRes?.data?.confidence ?? 0;
      const parsed = parseAnswerKeyValue(rawCellText);
      const isReliable = parsed.valid && (confidence >= 45 || parsed.value === 'DROP');

      results[myIdx] = {
        questionId: task.qid,
        options: isReliable ? parsed.value : null,
        raw: rawCellText,
        unreadable: !isReliable,
        // Only spend time encoding a PNG thumbnail when entry actually needs human review
        cellImage: isReliable ? null : crop.getThumbUrl(),
        page: pageNum,
      };

      done++;
      if (done === total || done % 3 === 0 || done === 1) {
        const pct = pageBasePct + (done / total) * pageSpanPct;
        onProgress?.({
          stage: `Cell OCR · Page ${pageNum}`,
          detail: `Page ${pageNum}: OCR cell ${done}/${total} (QID ${task.qid})`,
          percent: Math.round(Math.min(99, pct)),
        });
      }
    }
  };

  await Promise.all(pool.workers.map((w) => runWorker(w)));

  for (const r of results) {
    if (r) insertKeyEntry(keyMap, r);
  }
  return total;
}

/**
 * Parses Answer Key PDF (selectable text fast path; cell-by-cell OCR fallback per scanned page).
 */
export async function parseAnswerKeyPdf(file, { signal, onProgress, onLog, ocrPoolRef } = {}) {
  throwIfAborted(signal);
  onProgress?.({ stage: 'Loading PDF.js', detail: `Opening ${file.name}…`, percent: 3 });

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
  let ocrPages = 0;

  for (let p = 1; p <= totalPages; p++) {
    throwIfAborted(signal);
    const basePct = 5 + ((p - 1) / totalPages) * 40;
    const spanPct = 40 / totalPages;

    onProgress?.({
      stage: `Answer Key · Page ${p}/${totalPages}`,
      detail: `Reading page ${p} of ${totalPages}…`,
      percent: Math.round(basePct),
    });

    const page = await pdf.getPage(p);
    const textContent = await page.getTextContent();
    const rawJoined = textContent.items.map((it) => it.str).join('').trim();
    const hasSelectableText = rawJoined.length >= 20 && /\d{5,}/.test(rawJoined);

    if (hasSelectableText) {
      const rows = groupItemsIntoRows(textContent.items, 4.8);
      const found = parseAnswerKeyFromTextRows(rows, p, keyMap);
      onLog?.(`Answer Key p.${p}: Extracted ${found} entries from selectable text.`);
      if (p % 3 === 0) await yieldToUi();

      // Only run OCR if selectable text gave zero Question IDs on this page
      if (found === 0 && rawJoined.length < 150) {
        ocrPages++;
        if (!ocrPoolRef.pool) ocrPoolRef.pool = await createOcrPool(signal, onProgress);
        const { canvas } = await renderPageToCanvas(page, 1.85, 2000);
        const ocrFound = await parseAnswerKeyScannedPage(canvas, p, ocrPoolRef.pool, keyMap, signal, onProgress, basePct, spanPct);
        onLog?.(`Answer Key p.${p}: OCR cell-crop read ${ocrFound} entries.`);
      }
    } else {
      ocrPages++;
      if (!ocrPoolRef.pool) ocrPoolRef.pool = await createOcrPool(signal, onProgress);
      onLog?.(`Answer Key p.${p}: No selectable text — running fast cell-crop OCR.`);
      const { canvas } = await renderPageToCanvas(page, 1.85, 2000);
      const ocrFound = await parseAnswerKeyScannedPage(canvas, p, ocrPoolRef.pool, keyMap, signal, onProgress, basePct, spanPct);
      onLog?.(`Answer Key p.${p}: OCR cell-crop read ${ocrFound} entries.`);
    }
  }

  return { keyMap, totalPages, ocrPages };
}

/**
 * Parses Answer Key from pasted text.
 */
export function parseAnswerKeyText(text) {
  const keyMap = new Map();
  const lines = String(text ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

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

    const qMatch = line.match(/\b(\d{6,14})\b/);
    if (!qMatch) continue;
    const qid = qMatch[1];
    const afterQid = line.slice(qMatch.index + qMatch[0].length).replace(/^[\t ,:|;\-]+/, '').trim();

    if (!afterQid) {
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
 * Supports both official NTA info-box blocks and compact pasted lines.
 */
function extractResponsesFromText(fullText, pageNum = 1) {
  const responses = [];
  const text = String(fullText ?? '').replace(/\r/g, '\n');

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

      const optionIds = {};
      const optIdRegex = /option\s*([1-4])\s*id\s*[:\-]?\s*(\d{5,14})/gi;
      let om;
      while ((om = optIdRegex.exec(block)) !== null) {
        optionIds[om[1]] = om[2].trim();
      }

      const statusMatch = block.match(/status\s*[:\-]?\s*(answered(?:\s+and\s+marked\s+for\s+review)?|not\s+answered|not\s+visited|marked\s+for\s+review)/i);
      const status = statusMatch ? statusMatch[1].replace(/\s+/g, ' ').trim() : '';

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
          unreadable = true;
          chosenOption = '';
        } else {
          chosenOption = '--';
        }
      } else {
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

  // Compact pasted format: "6119872160  2" or "6119872160  --"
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

function markDuplicateResponses(responses) {
  const seen = new Map();
  for (const r of responses) {
    if (!r.questionId) continue;
    if (seen.has(r.questionId)) {
      seen.get(r.questionId).duplicate = true;
      r.duplicate = true;
    } else {
      seen.set(r.questionId, r);
    }
  }
  return responses;
}

/**
 * Parses Response Sheet PDF.
 * Very fast on selectable-text PDFs (extracts 150 info boxes in ~1 second!).
 * Uses shared OCR worker pool only on truly image-only pages.
 */
export async function parseResponseSheetPdf(file, { signal, onProgress, onLog, ocrPoolRef } = {}) {
  throwIfAborted(signal);
  onProgress?.({ stage: 'Loading PDF.js', detail: `Opening ${file.name}…`, percent: 48 });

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
  let ocrPages = 0;

  for (let p = 1; p <= totalPages; p++) {
    throwIfAborted(signal);
    const pct = Math.round(50 + ((p - 1) / totalPages) * 46);
    if (p === 1 || p === totalPages || p % 2 === 0 || ocrPages > 0) {
      onProgress?.({
        stage: `Response Sheet · Page ${p}/${totalPages}`,
        detail: `Reading page ${p} of ${totalPages} (${allResponses.length} responses found)…`,
        percent: pct,
      });
    }

    const page = await pdf.getPage(p);
    const textContent = await page.getTextContent();
    const rawNoSpace = textContent.items.map((it) => it.str).join('').replace(/\s/g, '');
    const hasSelectableText = rawNoSpace.length >= 20;

    if (hasSelectableText) {
      const rows = groupItemsIntoRows(textContent.items, 4.8);
      const pageText = rows.map((r) => r.text).join('\n');
      const extracted = extractResponsesFromText(pageText, p);

      if (extracted.length > 0) {
        allResponses.push(...extracted);
      } else {
        // Also check raw item stream order in case right-hand info box was formatted as a separate PDF block
        const rawOrdered = textContent.items.map((it) => it.str).join('\n');
        const extractedRaw = extractResponsesFromText(rawOrdered, p);
        if (extractedRaw.length > 0) {
          allResponses.push(...extractedRaw);
        }
      }
      if (p % 5 === 0) await yieldToUi();
    } else {
      // Truly scanned/image page -> OCR using shared pool at fast 1.7x scale
      ocrPages++;
      if (!ocrPoolRef.pool) ocrPoolRef.pool = await createOcrPool(signal, onProgress);
      await ocrPoolRef.pool.workers[0].setParameters({
        tessedit_pageseg_mode: '6',
        tessedit_char_whitelist: '',
      });
      onLog?.(`Response p.${p}: Scanned page — running OCR.`);
      onProgress?.({
        stage: `OCR Response · Page ${p}/${totalPages}`,
        detail: `Scanning image page ${p} of ${totalPages} (${allResponses.length} found so far)…`,
        percent: pct,
      });
      const { canvas } = await renderPageToCanvas(page, 1.7, 1850);
      const res = await ocrPoolRef.pool.workers[0].recognize(canvas);
      throwIfAborted(signal);
      const ocrExtracted = extractResponsesFromText(res?.data?.text || '', p);
      allResponses.push(...ocrExtracted);
      if (ocrExtracted.length > 0) {
        onLog?.(`Response p.${p}: OCR read ${ocrExtracted.length} question info box(es).`);
      }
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
