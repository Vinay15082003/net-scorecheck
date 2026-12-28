/**
 * report.js — Generates a clean, downloadable PDF score report using jsPDF + AutoTable.
 */

export function downloadPdfReport(result, { subjectLabel = '', isSample = false } = {}) {
  const jspdf = window.jspdf;
  if (!jspdf || !jspdf.jsPDF) {
    throw new Error('PDF generator (jsPDF) is not loaded yet. Please refresh and try again.');
  }

  const { jsPDF } = jspdf;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 38;

  // Header Banner
  doc.setFillColor(10, 18, 44);
  doc.rect(0, 0, pageWidth, 94, 'F');

  doc.setFillColor(56, 189, 248);
  doc.rect(0, 91, pageWidth, 3, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.text('NET ScoreCheck', margin, 38);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(186, 230, 253);
  doc.text('UGC NET December 2026 — Score Estimate Report', margin, 56);

  if (subjectLabel) {
    doc.setTextColor(226, 232, 240);
    doc.setFontSize(9.5);
    doc.text(subjectLabel, margin, 73);
  }

  const dateStr = new Date().toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  doc.setFontSize(8.5);
  doc.setTextColor(148, 163, 184);
  doc.text(`Generated: ${dateStr}`, pageWidth - margin, 38, { align: 'right' });

  if (isSample) {
    doc.setTextColor(196, 181, 253);
    doc.text('SAMPLE / DEMO DATA', pageWidth - margin, 54, { align: 'right' });
  }

  // Disclaimer pill
  let y = 114;
  doc.setFillColor(254, 243, 199);
  doc.setDrawColor(245, 158, 11);
  doc.roundedRect(margin, y, pageWidth - margin * 2, 26, 5, 5, 'FD');
  doc.setTextColor(146, 64, 14);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text(
    'Unofficial estimate based on the answer key you uploaded.',
    pageWidth / 2,
    y + 16.5,
    { align: 'center' }
  );
  y += 38;

  // Partial notice if < 150
  if (result.isPartial) {
    doc.setFillColor(255, 237, 213);
    doc.setDrawColor(234, 88, 12);
    doc.roundedRect(margin, y, pageWidth - margin * 2, 24, 5, 5, 'FD');
    doc.setTextColor(154, 52, 18);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.text(
      `PARTIAL SCORE: Only ${result.responseCount} of 150 responses were extracted from the response sheet.`,
      pageWidth / 2,
      y + 15.5,
      { align: 'center' }
    );
    y += 34;
  }

  // Summary Cards
  const gap = 10;
  const cardW = (pageWidth - margin * 2 - gap * 3) / 4;
  const cards = [
    { label: 'TOTAL SCORE', value: `${result.totalScore} / 300`, sub: result.isPartial ? 'Partial' : 'Full sheet', accent: [56, 189, 248] },
    { label: 'PAPER 1 (Q1–50)', value: `${result.paper1.score} / 100`, sub: `${result.paper1.correct}C · ${result.paper1.wrong}W · ${result.paper1.unanswered}B`, accent: [99, 102, 241] },
    { label: 'PAPER 2 (Q51–150)', value: `${result.paper2.score} / 200`, sub: `${result.paper2.correct}C · ${result.paper2.wrong}W · ${result.paper2.unanswered}B`, accent: [16, 185, 129] },
    { label: 'PERCENTAGE', value: `${result.percentage.toFixed(2)}%`, sub: `${result.flaggedCount} flagged`, accent: result.flaggedCount > 0 ? [245, 158, 11] : [16, 185, 129] },
  ];

  cards.forEach((c, idx) => {
    const x = margin + idx * (cardW + gap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(x, y, cardW, 60, 6, 6, 'FD');

    doc.setFillColor(...c.accent);
    doc.rect(x, y, cardW, 4, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    doc.text(c.label, x + 10, y + 19);

    doc.setFontSize(14.5);
    doc.setTextColor(15, 23, 42);
    doc.text(c.value, x + 10, y + 38);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(c.sub, x + 10, y + 51);
  });

  y += 76;

  // Legend / Key stats line
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Responses read: ${result.responseCount}   |   Correct: ${result.totalCorrect} (+2 each)   |   Wrong: ${result.totalWrong}   |   Unanswered: ${result.totalUnanswered}   |   Flagged: ${result.flaggedCount}`,
    margin,
    y
  );
  y += 14;

  // Table of every Question ID
  const tableBody = result.rows.map((row) => [
    String(row.order),
    row.paper === 1 ? 'P1' : row.paper === 2 ? 'P2' : 'Extra',
    row.questionId,
    row.chosen || '--',
    row.keyDisplay,
    row.status === 'dropped'
      ? 'Dropped (+2)'
      : row.status === 'correct'
        ? 'Correct'
        : row.status === 'wrong'
          ? 'Wrong'
          : row.status === 'unanswered'
            ? 'Unanswered'
            : 'Flagged',
    row.isFlagged ? '?' : row.marks > 0 ? `+${row.marks}` : '0',
  ]);

  doc.autoTable({
    startY: y,
    margin: { left: margin, right: margin, bottom: 38 },
    head: [['#', 'Paper', 'Question ID', 'Chosen', 'Correct Key', 'Status', 'Marks']],
    body: tableBody,
    theme: 'grid',
    styles: {
      fontSize: 7.6,
      cellPadding: 4.5,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.4,
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 7.8,
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 28 },
      1: { halign: 'center', cellWidth: 38 },
      2: { font: 'courier', cellWidth: 118 },
      3: { halign: 'center', cellWidth: 50 },
      4: { halign: 'center', cellWidth: 85 },
      5: { halign: 'center', cellWidth: 82 },
      6: { halign: 'right', fontStyle: 'bold', cellWidth: 42 },
    },
    didParseCell(hook) {
      if (hook.section !== 'body') return;
      const statusText = hook.row.raw[5];
      if (hook.column.index === 5 || hook.column.index === 6) {
        if (statusText === 'Correct') hook.cell.styles.textColor = [5, 150, 105];
        else if (statusText === 'Dropped (+2)') hook.cell.styles.textColor = [2, 132, 199];
        else if (statusText === 'Wrong') hook.cell.styles.textColor = [225, 29, 72];
        else if (statusText === 'Flagged') hook.cell.styles.textColor = [180, 83, 9];
        else hook.cell.styles.textColor = [100, 116, 139];
      }
      if (statusText === 'Flagged') {
        hook.cell.styles.fillColor = [254, 252, 232];
      }
    },
    didDrawPage() {
      const pNo = doc.internal.getNumberOfPages();
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(148, 163, 184);
      doc.text(
        'NET ScoreCheck · Unofficial estimate based on the answer key you uploaded.',
        margin,
        pageHeight - 18
      );
      doc.text(`Page ${pNo}`, pageWidth - margin, pageHeight - 18, { align: 'right' });
    },
  });

  const safeSlug = (subjectLabel || 'ugc-net-dec-2026')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);

  doc.save(`net-scorecheck-${safeSlug || 'report'}.pdf`);
}
