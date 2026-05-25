import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { GrainOperation } from '../domain/interfaces/types';
import type { GrainBalance } from '../ui/stores/useGrainLedgerStore';
import fontUrl from '../assets/DejaVuSans.ttf?url';

/**
 * Generates a Form 36 report (Книга кількісно-якісного обліку зерна) as a real PDF
 * using jsPDF + autoTable. Cyrillic supported via embedded DejaVu Sans font.
 */
export class LedgerPdfExport {
  private fontBase64: string | null = null;

  private async loadFont(): Promise<string> {
    if (this.fontBase64) return this.fontBase64;
    const response = await fetch(fontUrl);
    const buffer = await response.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    this.fontBase64 = btoa(binary);
    return this.fontBase64;
  }

  private async initFont(doc: jsPDF): Promise<void> {
    const base64 = await this.loadFont();
    doc.addFileToVFS('DejaVuSans.ttf', base64);
    // Register the same font file for both normal and bold styles.
    // jsPDF-autoTable uses 'bold' for headers by default; without this
    // registration the header falls back to Helvetica which has no Cyrillic.
    doc.addFont('DejaVuSans.ttf', 'DejaVuSans', 'normal');
    doc.addFont('DejaVuSans.ttf', 'DejaVuSans', 'bold');
    doc.setFont('DejaVuSans', 'normal');
  }

  private escapeHtml(str: string): string {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  formatAsText(
    balance: GrainBalance,
    operations: GrainOperation[],
    locale: string = 'uk',
    currencySymbol: string = '',
  ): string {
    const L = this.getLabels(locale);
    const cur = currencySymbol ? ` ${currencySymbol}` : '';
    const fmt = (n: number, d = 3) => n.toFixed(d);

    const sorted = [...operations].sort(
      (a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt),
    );

    const lines: string[] = [
      `📋 GrainCheck — ${L.formTitle}`,
      '',
      `${L.elevator}: ${balance.elevatorName}`,
      `${L.culture}: ${balance.cultureName}`,
      `${L.operations}: ${sorted.length}`,
      '',
    ];

    let runPhys = 0;
    let runCred = 0;

    for (const op of sorted) {
      const typeLabel = L[`op_${op.type}`] || op.type;
      const isReceipt = op.type === 'receipt';
      const isDispatch = op.type === 'dispatch';

      if (isReceipt) {
        runPhys += op.physicalWeight;
        runCred += op.creditedWeight;
      } else if (isDispatch) {
        runPhys -= op.physicalWeight;
        runCred -= op.creditedWeight;
      } else {
        runPhys += op.physicalWeight;
        runCred += op.creditedWeight;
      }

      const qual = (op.humidity !== undefined || op.mixin !== undefined)
        ? ` (${op.humidity !== undefined ? op.humidity.toFixed(1) + '%' : ''}${op.humidity !== undefined && op.mixin !== undefined ? ' / ' : ''}${op.mixin !== undefined ? op.mixin.toFixed(1) + '%' : ''})`
        : '';

      const sign = isReceipt || (op.type === 'adjustment' && op.creditedWeight >= 0) ? '+' : '−';
      const price = op.pricePerTonne && op.pricePerTonne > 0 ? ` @ ${op.pricePerTonne.toFixed(2)}${cur}` : '';

      const noteLine = op.note ? `\n  📝 ${op.note}` : '';
      lines.push(
        `${op.date} ${typeLabel}${qual}`,
        `  ${sign}${fmt(op.physicalWeight)} ${L.physShort} / ${sign}${fmt(Math.abs(op.creditedWeight))} ${L.credShort}${price}`,
        `  ${L.balance}: ${fmt(runCred)} ${L.credShort}${noteLine}`,
      );
    }

    lines.push(
      '',
      `${L.total}:`,
      `  ${L.receipt}: ${fmt(balance.totalPhysical)} ${L.physShort} / ${fmt(balance.totalCredited)} ${L.credShort}`,
      `  ${L.expense}: ${fmt(balance.totalDispatched)} ${L.credShort}`,
      `  ${L.balance}: ${fmt(runCred)} ${L.credShort}`,
    );

    if (balance.avgPricePerTonne > 0) {
      lines.push(`  ${L.avgPrice}: ${balance.avgPricePerTonne.toFixed(2)}${cur}/${L.tonnes}`);
    }
    if (balance.totalValue > 0) {
      lines.push(`  ${L.totalValue}: ${balance.totalValue.toFixed(2)}${cur}`);
    }

    return lines.join('\n');
  }

  async generate(
    balance: GrainBalance,
    operations: GrainOperation[],
    locale: string = 'uk',
    currencySymbol: string = '',
  ): Promise<void> {
    // A4 landscape — Form 36 has 13 columns, needs wide page
    const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
    await this.initFont(doc);

    const L = this.getLabels(locale);
    const localeTag = locale === 'uk' ? 'uk-UA' : locale === 'kk' ? 'kk-KZ' : 'en-US';
    const cur = currencySymbol ? ` ${currencySymbol}` : '';
    const fmt = (n: number, d = 3) => n.toFixed(d);

    const sorted = [...operations].sort(
      (a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt),
    );

    // Header
    doc.setFontSize(14);
    doc.setTextColor(46, 125, 50);
    doc.text(`GrainCheck — ${L.formTitle}`, 10, 12);
    doc.setFontSize(8);
    doc.setTextColor(120, 120, 120);
    doc.text(L.formLabel, 287 - 10, 12, { align: 'right' });

    // Meta
    doc.setFontSize(9);
    doc.setTextColor(33, 33, 33);
    const firstDate = sorted.length > 0 ? this.formatDate(sorted[0].date, localeTag) : '—';
    const lastDate = sorted.length > 0 ? this.formatDate(sorted[sorted.length - 1].date, localeTag) : '—';
    doc.text(`${L.elevator}: ${balance.elevatorName}`, 10, 20);
    doc.text(`${L.culture}: ${balance.cultureName}`, 100, 20);
    doc.text(`${L.period}: ${firstDate} — ${lastDate}`, 190, 20);
    doc.text(`${L.operations}: ${sorted.length}`, 10, 25);
    if (balance.avgPricePerTonne > 0) {
      doc.text(`${L.avgPrice}: ${balance.avgPricePerTonne.toFixed(2)}${cur}/${L.tonnes}`, 100, 25);
    }
    if (balance.totalValue > 0) {
      doc.text(`${L.totalValue}: ${balance.totalValue.toFixed(2)}${cur}`, 190, 25);
    }

    // Build table data
    let runCredited = 0;
    let totalReceiptPhys = 0;
    let totalReceiptCred = 0;
    let totalExpensePhys = 0;
    let totalExpenseCred = 0;

    const body = sorted.map(op => {
      const isReceipt = op.type === 'receipt';
      const isDispatch = op.type === 'dispatch';
      const typeLabel = L[`op_${op.type}`] || op.type;

      let rHum = '', rMix = '', rPhys = '', rCred = '';
      let eHum = '', eMix = '', ePhys = '', eCred = '';

      if (isReceipt) {
        rHum = op.humidity !== undefined ? op.humidity.toFixed(1) : '';
        rMix = op.mixin !== undefined ? op.mixin.toFixed(1) : '';
        rPhys = fmt(op.physicalWeight);
        rCred = fmt(op.creditedWeight);
        runCredited += op.creditedWeight;
        totalReceiptPhys += op.physicalWeight;
        totalReceiptCred += op.creditedWeight;
      } else if (isDispatch) {
        eHum = op.humidity !== undefined ? op.humidity.toFixed(1) : '';
        eMix = op.mixin !== undefined ? op.mixin.toFixed(1) : '';
        ePhys = fmt(op.physicalWeight);
        eCred = fmt(op.creditedWeight);
        runCredited -= op.creditedWeight;
        totalExpensePhys += op.physicalWeight;
        totalExpenseCred += op.creditedWeight;
      } else {
        // adjustment
        if (op.creditedWeight >= 0) {
          rPhys = fmt(op.physicalWeight);
          rCred = fmt(op.creditedWeight);
          totalReceiptPhys += op.physicalWeight;
          totalReceiptCred += op.creditedWeight;
        } else {
          ePhys = fmt(Math.abs(op.physicalWeight));
          eCred = fmt(Math.abs(op.creditedWeight));
          totalExpensePhys += Math.abs(op.physicalWeight);
          totalExpenseCred += Math.abs(op.creditedWeight);
        }
        runCredited += op.creditedWeight;
      }

      const price = op.pricePerTonne && op.pricePerTonne > 0 ? op.pricePerTonne.toFixed(2) : '';

      return [
        this.formatDate(op.date, localeTag),
        typeLabel,
        rHum, rMix, rPhys, rCred,
        eHum, eMix, ePhys, eCred,
        fmt(runCredited),
        price,
        op.note || '',
      ];
    });

    // Summary row
    body.push([
      L.total, '',
      '', '', fmt(totalReceiptPhys), fmt(totalReceiptCred),
      '', '', fmt(totalExpensePhys), fmt(totalExpenseCred),
      fmt(runCredited),
      '', '',
    ]);

    autoTable(doc, {
      startY: 32,
      head: [
        [
          { content: L.date, rowSpan: 2 },
          { content: L.opType, rowSpan: 2 },
          { content: L.receipt, colSpan: 4 },
          { content: L.expense, colSpan: 4 },
          { content: `${L.balance}\n${L.credShort}`, rowSpan: 2 },
          { content: `${L.price}${cur ? `\n${cur.trim()}/${L.tonnes}` : ''}`, rowSpan: 2 },
          { content: L.note, rowSpan: 2 },
        ],
        [
          L.humShort, L.mixShort, L.physShort, L.credShort,
          L.humShort, L.mixShort, L.physShort, L.credShort,
        ],
      ],
      body,
      theme: 'grid',
      styles: {
        font: 'DejaVuSans',
        fontSize: 7,
        cellPadding: 1.5,
        lineColor: [200, 200, 200],
        lineWidth: 0.1,
      },
      headStyles: {
        font: 'DejaVuSans',
        fillColor: [232, 245, 233],
        textColor: [46, 125, 50],
        fontSize: 7,
        halign: 'center',
        valign: 'middle',
      },
      columnStyles: {
        0: { cellWidth: 18 },  // date
        1: { cellWidth: 22 },  // type
        2: { cellWidth: 12, halign: 'right' }, // receipt humidity
        3: { cellWidth: 12, halign: 'right' }, // receipt mixin
        4: { cellWidth: 18, halign: 'right' }, // receipt phys
        5: { cellWidth: 18, halign: 'right' }, // receipt cred
        6: { cellWidth: 12, halign: 'right' }, // expense humidity
        7: { cellWidth: 12, halign: 'right' }, // expense mixin
        8: { cellWidth: 18, halign: 'right' }, // expense phys
        9: { cellWidth: 18, halign: 'right' }, // expense cred
        10: { cellWidth: 22, halign: 'right', fontStyle: 'normal' }, // balance
        11: { cellWidth: 16, halign: 'right' }, // price
        12: { cellWidth: 'auto' }, // note
      },
      didParseCell: (data) => {
        // Highlight summary row
        if (data.row.index === body.length - 1 && data.section === 'body') {
          data.cell.styles.fillColor = [240, 247, 240];
          data.cell.styles.textColor = [46, 125, 50];
        }
      },
    });

    // Footer
    const pageHeight = doc.internal.pageSize.getHeight();
    doc.setFontSize(7);
    doc.setTextColor(180, 180, 180);
    doc.text('GrainCheck — graincheck.app', 287 / 2, pageHeight - 5, { align: 'center' });

    const pdfBlob = doc.output('blob');
    await this.sharePdf(pdfBlob, `Form36-${balance.elevatorName}-${balance.cultureName}.pdf`);
  }

  /**
   * Task #31 — generate «Аналіз партії» (Pool Analysis) PDF.
   *
   * Sections:
   *   1. Header: pool meta + locked method badge.
   *   2. Підсумок партії — totals (receipts, dispatches, current balance, realized margin).
   *   3. Структура поточного залишку — purchase / services / storage / total cost / market price / unrealized margin.
   *   4. Історія продажів — table of dispatch ops with sale price, cost basis, realized margin.
   *
   * Caller supplies `costAnalysis` (the same data the balance card shows) so the PDF
   * uses identical numbers — no risk of display vs PDF divergence.
   */
  async generateAnalysisReport(
    balance: GrainBalance,
    operations: GrainOperation[],
    costAnalysis: {
      avgPurchasePrice: number;
      avgServiceCost: number | null;
      ongoingStoragePerTonne: number | null;
      fullCostPerTonne: number | null;
      sellPrice: number;
      profitPerTonne: number | null;
      method: 'fifo' | 'weighted_average';
    },
    locale: string = 'uk',
    currencySymbol: string = '',
  ): Promise<void> {
    const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
    await this.initFont(doc);

    const L = this.getLabels(locale);
    const localeTag = locale === 'uk' ? 'uk-UA' : locale === 'kk' ? 'kk-KZ' : 'en-US';
    const cur = currencySymbol ? ` ${currencySymbol}` : '';
    const fmt = (n: number, d = 3) => n.toFixed(d);
    const money = (n: number) => n.toFixed(2);
    const W = 210; // A4 portrait width in mm
    const M = 15; // page margin

    const sorted = [...operations].sort(
      (a, b) => a.date.localeCompare(b.date)
        || a.createdAt.localeCompare(b.createdAt)
        || a.id.localeCompare(b.id),
    );

    // ─── Header ─────────────────────────────────────────────
    doc.setFontSize(16);
    doc.setTextColor(46, 125, 50);
    doc.text(`GrainCheck — ${L.analysisTitle}`, M, 18);

    doc.setFontSize(9);
    doc.setTextColor(33, 33, 33);
    const firstDate = sorted.length > 0 ? this.formatDate(sorted[0].date, localeTag) : '—';
    const lastDate = sorted.length > 0 ? this.formatDate(sorted[sorted.length - 1].date, localeTag) : '—';

    doc.text(`${L.elevator}: ${balance.elevatorName}`, M, 26);
    doc.text(`${L.culture}: ${balance.cultureName}`, M, 31);
    doc.text(`${L.period}: ${firstDate} — ${lastDate}`, M, 36);

    // Method badge — right-aligned to page margin; width computed at runtime
    // so UK «Метод обліку» (long) and EN «Method» (short) both align correctly.
    const methodLabel = L[`method_${costAnalysis.method}`] || costAnalysis.method;
    const methodColor: [number, number, number] = costAnalysis.method === 'fifo'
      ? [21, 101, 192]   // FIFO — blue
      : [106, 27, 154];  // weighted — purple
    doc.setFontSize(9);
    const methodValueWidth = doc.getTextWidth(methodLabel);
    doc.setTextColor(...methodColor);
    doc.text(methodLabel, W - M, 26, { align: 'right' });
    doc.setTextColor(33, 33, 33);
    doc.text(`${L.method}: `, W - M - methodValueWidth - 1, 26, { align: 'right' });

    // ─── Section 1: Підсумок партії ─────────────────────────
    let y = 46;
    doc.setFontSize(12);
    doc.setTextColor(46, 125, 50);
    doc.text(L.summaryTitle, M, y);
    y += 2;
    doc.setDrawColor(46, 125, 50);
    doc.setLineWidth(0.3);
    doc.line(M, y, W - M, y);
    y += 6;

    // Split receipts and dispatches into "with-price" vs "without-price" buckets
    // so labels don't lie about "totals" when data is incomplete (Task #J1, #J2).
    const receipts = sorted.filter(o => o.type === 'receipt');
    const dispatchesAll = sorted.filter(o => o.type === 'dispatch');
    const sales = dispatchesAll.filter(o => o.salePriceProvided);
    const neutralRemovals = dispatchesAll.filter(o => !o.salePriceProvided);

    const totalReceiptCredited = receipts.reduce((s, o) => s + o.creditedWeight, 0);
    const allReceiptsHavePrice = receipts.length > 0 && receipts.every(o => o.totalValue != null && o.totalValue > 0);
    const totalReceiptValue = allReceiptsHavePrice ? receipts.reduce((s, o) => s + (o.totalValue ?? 0), 0) : null;

    const totalSoldCredited = sales.reduce((s, o) => s + o.creditedWeight, 0);
    const totalSoldRevenue = sales.reduce((s, o) => s + (o.totalValue ?? 0), 0);
    const totalNeutralCredited = neutralRemovals.reduce((s, o) => s + o.creditedWeight, 0);
    const totalRealizedMargin = sales.reduce((s, o) => s + (o.realizedMargin ?? 0), 0);

    // Labels are honest: "received N t" alone, then "paid X ₴" only if data complete.
    const summaryRows: [string, string][] = [
      [L.totalReceived, `${fmt(totalReceiptCredited)} ${L.tonnes}`],
    ];
    if (totalReceiptValue !== null) {
      summaryRows.push([L.totalReceiptValue, `${money(totalReceiptValue)}${cur}`]);
    }
    if (totalSoldCredited > 0) {
      summaryRows.push([L.totalSold, `${fmt(totalSoldCredited)} ${L.tonnes}`]);
      summaryRows.push([L.totalRevenue, `${money(totalSoldRevenue)}${cur}`]);
    }
    if (totalNeutralCredited > 0) {
      summaryRows.push([L.totalNeutralRemoval, `${fmt(totalNeutralCredited)} ${L.tonnes}`]);
    }
    summaryRows.push([L.currentBalance, `${fmt(balance.balance)} ${L.tonnes}`]);
    if (sales.length > 0) {
      summaryRows.push([L.totalRealizedMargin, `${money(totalRealizedMargin)}${cur}`]);
    }

    doc.setFontSize(10);
    doc.setTextColor(33, 33, 33);
    for (const [k, v] of summaryRows) {
      doc.text(k, M, y);
      doc.text(v, W - M, y, { align: 'right' });
      y += 6;
    }

    // ─── Section 2: Структура поточного залишку ──────────────
    if (balance.balance > 0 && costAnalysis.fullCostPerTonne !== null) {
      y += 6;
      doc.setFontSize(12);
      doc.setTextColor(46, 125, 50);
      doc.text(L.structureTitle, M, y);
      y += 2;
      doc.line(M, y, W - M, y);
      y += 4;

      // Header row — Component + Per tonne + Total-for-balance.
      // For the "Total" column we use the SAME number that appears in cost analysis
      // (i.e., per-tonne × balance, rounded once), so the bolded full-cost row equals
      // the sum of the visible component rows — no kopeck drift on screen (Task #J3).
      doc.setFontSize(8);
      doc.setTextColor(120, 120, 120);
      doc.text(L.component, M, y + 4);
      doc.text(`${L.perTonne}${cur ? ` (${cur.trim()}/${L.tonnes})` : ''}`, 110, y + 4, { align: 'right' });
      doc.text(`${L.totalForBalance}${cur ? ` (${cur.trim()})` : ''}`, W - M, y + 4, { align: 'right' });

      // For the full-cost row, sum the displayed components so the table is internally consistent
      // (avoids the situation where Закупка+Послуги+Зберігання rows visually don't add up to Повна).
      const visiblePurchase = costAnalysis.avgPurchasePrice;
      const visibleServices = costAnalysis.avgServiceCost ?? 0;
      const visibleStorage = costAnalysis.ongoingStoragePerTonne ?? 0;
      const visibleFullCost = Math.round((visiblePurchase + visibleServices + visibleStorage) * 100) / 100;

      const structRows: { label: string; perTonne: number | null; bold?: boolean; color?: [number, number, number] }[] = [
        { label: L.purchaseRow, perTonne: costAnalysis.avgPurchasePrice },
        { label: L.servicesRow, perTonne: costAnalysis.avgServiceCost },
        { label: L.storageRow, perTonne: costAnalysis.ongoingStoragePerTonne },
        { label: L.fullCostRow, perTonne: visibleFullCost, bold: true },
      ];
      if (costAnalysis.sellPrice > 0) {
        structRows.push({ label: L.marketPriceRow, perTonne: costAnalysis.sellPrice });
        // Unrealized profit/loss derived from the SAME visible full-cost we just summed
        // (not costAnalysis.profitPerTonne — keeps the table internally consistent).
        const visibleUnrealized = Math.round((costAnalysis.sellPrice - visibleFullCost) * 100) / 100;
        structRows.push({
          label: visibleUnrealized >= 0 ? L.unrealizedProfit : L.unrealizedLoss,
          perTonne: visibleUnrealized,
          bold: true,
          color: visibleUnrealized >= 0 ? [27, 94, 32] : [183, 28, 28],
        });
      }

      y += 8;
      doc.setDrawColor(200, 200, 200);
      doc.line(M, y - 2, W - M, y - 2);

      doc.setFontSize(10);
      for (const row of structRows) {
        doc.setTextColor(row.color?.[0] ?? 33, row.color?.[1] ?? 33, row.color?.[2] ?? 33);
        doc.setFont('DejaVuSans', row.bold ? 'bold' : 'normal');
        doc.text(row.label, M, y + 4);
        if (row.perTonne !== null) {
          doc.text(money(row.perTonne), 110, y + 4, { align: 'right' });
          // Total = per-tonne × balance, rounded to nearest currency unit (avoids fractional kopecks).
          const total = Math.round(row.perTonne * balance.balance);
          doc.text(total.toString(), W - M, y + 4, { align: 'right' });
        } else {
          doc.text('—', 110, y + 4, { align: 'right' });
          doc.text('—', W - M, y + 4, { align: 'right' });
        }
        y += 6;
        if (row.bold) {
          doc.setDrawColor(200, 200, 200);
          doc.line(M, y - 2, W - M, y - 2);
        }
      }
      doc.setFont('DejaVuSans', 'normal');
    }

    // ─── Section 3: Історія продажів ─────────────────────────
    const dispatches = dispatchesAll;
    if (dispatches.length > 0) {
      y += 6;
      // Note: autoTable auto-handles page-break when startY would overflow.
      // No manual addPage() here — that would risk an empty page (Task #J5).

      doc.setFontSize(12);
      doc.setTextColor(46, 125, 50);
      doc.text(L.historyTitle, M, y);
      y += 2;
      doc.setDrawColor(46, 125, 50);
      doc.line(M, y, W - M, y);
      y += 4;

      const historyBody = dispatches.map(d => {
        // J4: if no sale → both sale price and margin are «—», not 0.00.
        const hasSale = d.salePriceProvided && d.pricePerTonne != null && d.pricePerTonne > 0;
        return [
          this.formatDate(d.date, localeTag),
          fmt(d.creditedWeight),
          hasSale ? money(d.pricePerTonne!) : '—',
          d.writeOffCostBasisTotal != null && d.creditedWeight > 0
            ? money(d.writeOffCostBasisTotal / d.creditedWeight)
            : '—',
          hasSale && d.realizedMargin != null ? money(d.realizedMargin) : '—',
          d.valuationMethodUsed ? (L[`method_${d.valuationMethodUsed}`] || d.valuationMethodUsed) : '—',
        ];
      });

      // Summary row — totals are over the SOLD dispatches only (those that contribute margin).
      // Total weight is over ALL dispatches (sold + neutral) for honest physical accounting.
      const totalW = dispatches.reduce((s, d) => s + d.creditedWeight, 0);
      const totalMargin = sales.reduce((s, d) => s + (d.realizedMargin ?? 0), 0);
      historyBody.push([
        L.total,
        fmt(totalW),
        '',
        '',
        sales.length > 0 ? money(totalMargin) : '—',
        '',
      ]);

      autoTable(doc, {
        startY: y,
        head: [[L.date, `${L.weight} (${L.tonnes})`, `${L.salePriceCol}${cur}`, `${L.costBasisCol}${cur}`, `${L.marginCol}${cur}`, L.method]],
        body: historyBody,
        theme: 'grid',
        styles: { font: 'DejaVuSans', fontSize: 8, cellPadding: 1.5, lineColor: [200, 200, 200], lineWidth: 0.1 },
        headStyles: { font: 'DejaVuSans', fillColor: [232, 245, 233], textColor: [46, 125, 50], fontSize: 8, halign: 'center', valign: 'middle' },
        columnStyles: {
          0: { cellWidth: 22 }, 1: { cellWidth: 22, halign: 'right' },
          2: { cellWidth: 28, halign: 'right' }, 3: { cellWidth: 32, halign: 'right' },
          4: { cellWidth: 32, halign: 'right' }, 5: { cellWidth: 'auto', halign: 'center' },
        },
        didParseCell: (data) => {
          if (data.row.index === historyBody.length - 1 && data.section === 'body') {
            data.cell.styles.fillColor = [240, 247, 240];
            data.cell.styles.textColor = [46, 125, 50];
          }
          // color realized margin column
          if (data.section === 'body' && data.column.index === 4 && data.row.index < historyBody.length - 1) {
            const m = dispatches[data.row.index]?.realizedMargin;
            if (m != null) {
              data.cell.styles.textColor = m >= 0 ? [27, 94, 32] : [183, 28, 28];
            }
          }
        },
      });
    }

    // ─── Footer ──────────────────────────────────────────────
    const pageCount = doc.getNumberOfPages();
    for (let i = 1; i <= pageCount; i++) {
      doc.setPage(i);
      doc.setFontSize(7);
      doc.setTextColor(180, 180, 180);
      const pageHeight = doc.internal.pageSize.getHeight();
      doc.text(`GrainCheck — graincheck.app · ${L.analysisTitle}`, W / 2, pageHeight - 6, { align: 'center' });
      doc.text(`${i} / ${pageCount}`, W - M, pageHeight - 6, { align: 'right' });
    }

    const fileName = `Analysis-${balance.elevatorName}-${balance.cultureName}-${new Date().toISOString().slice(0, 10)}.pdf`;
    const pdfBlob = doc.output('blob');
    await this.sharePdf(pdfBlob, fileName);
  }

  /**
   * v72.5 — HTML preview of analysis report for in-app viewing BEFORE saving PDF.
   * Mirrors `buildHtml` (Form 36) pattern: returns HTML string for iframe srcdoc.
   * Caller shows in BottomSheet with optional Share button that triggers
   * `generateAnalysisReport` for actual PDF.
   */
  buildAnalysisHtml(
    balance: GrainBalance,
    operations: GrainOperation[],
    costAnalysis: {
      avgPurchasePrice: number;
      avgServiceCost: number | null;
      ongoingStoragePerTonne: number | null;
      fullCostPerTonne: number | null;
      sellPrice: number;
      profitPerTonne: number | null;
      method: 'fifo' | 'weighted_average';
    },
    locale: string = 'uk',
    currencySymbol: string = '',
  ): string {
    const L = this.getLabels(locale);
    const localeTag = locale === 'uk' ? 'uk-UA' : locale === 'kk' ? 'kk-KZ' : 'en-US';
    const cur = currencySymbol ? ` ${this.escapeHtml(currencySymbol)}` : '';
    const money = (n: number) => n.toFixed(2);
    const fmt = (n: number, d = 3) => n.toFixed(d);

    const sorted = [...operations].sort(
      (a, b) => a.date.localeCompare(b.date)
        || a.createdAt.localeCompare(b.createdAt)
        || a.id.localeCompare(b.id),
    );
    const firstDate = sorted.length > 0 ? this.formatDate(sorted[0].date, localeTag) : '—';
    const lastDate = sorted.length > 0 ? this.formatDate(sorted[sorted.length - 1].date, localeTag) : '—';

    const receipts = sorted.filter(o => o.type === 'receipt');
    const dispatchesAll = sorted.filter(o => o.type === 'dispatch');
    const sales = dispatchesAll.filter(o => o.salePriceProvided);
    const neutralRemovals = dispatchesAll.filter(o => !o.salePriceProvided);

    const totalReceiptCredited = receipts.reduce((s, o) => s + o.creditedWeight, 0);
    const allReceiptsHavePrice = receipts.length > 0 && receipts.every(o => o.totalValue != null && o.totalValue > 0);
    const totalReceiptValue = allReceiptsHavePrice ? receipts.reduce((s, o) => s + (o.totalValue ?? 0), 0) : null;
    const totalSoldCredited = sales.reduce((s, o) => s + o.creditedWeight, 0);
    const totalSoldRevenue = sales.reduce((s, o) => s + (o.totalValue ?? 0), 0);
    const totalNeutralCredited = neutralRemovals.reduce((s, o) => s + o.creditedWeight, 0);
    const totalRealizedMargin = sales.reduce((s, o) => s + (o.realizedMargin ?? 0), 0);

    const safeName = this.escapeHtml(balance.elevatorName);
    const safeCulture = this.escapeHtml(balance.cultureName);
    const methodLabel = L[`method_${costAnalysis.method}`] || costAnalysis.method;
    const methodColor = costAnalysis.method === 'fifo' ? '#1565c0' : '#6a1b9a';

    const summaryRows: [string, string][] = [
      [L.totalReceived, `${fmt(totalReceiptCredited)} ${L.tonnes}`],
    ];
    if (totalReceiptValue !== null) {
      summaryRows.push([L.totalReceiptValue, `${money(totalReceiptValue)}${cur}`]);
    }
    if (totalSoldCredited > 0) {
      summaryRows.push([L.totalSold, `${fmt(totalSoldCredited)} ${L.tonnes}`]);
      summaryRows.push([L.totalRevenue, `${money(totalSoldRevenue)}${cur}`]);
    }
    if (totalNeutralCredited > 0) {
      summaryRows.push([L.totalNeutralRemoval, `${fmt(totalNeutralCredited)} ${L.tonnes}`]);
    }
    summaryRows.push([L.currentBalance, `${fmt(balance.balance)} ${L.tonnes}`]);
    if (sales.length > 0) {
      summaryRows.push([L.totalRealizedMargin, `${money(totalRealizedMargin)}${cur}`]);
    }

    const summaryHtml = summaryRows.map(([k, v]) => `<tr><td>${this.escapeHtml(k)}</td><td class="r">${this.escapeHtml(v)}</td></tr>`).join('');

    let structureHtml = '';
    if (balance.balance > 0 && costAnalysis.fullCostPerTonne !== null) {
      const vp = costAnalysis.avgPurchasePrice;
      const vs = costAnalysis.avgServiceCost ?? 0;
      const vst = costAnalysis.ongoingStoragePerTonne ?? 0;
      const vfull = Math.round((vp + vs + vst) * 100) / 100;
      const rows: { label: string; perTonne: number | null; bold?: boolean; color?: string }[] = [
        { label: L.purchaseRow, perTonne: costAnalysis.avgPurchasePrice },
        { label: L.servicesRow, perTonne: costAnalysis.avgServiceCost },
        { label: L.storageRow, perTonne: costAnalysis.ongoingStoragePerTonne },
        { label: L.fullCostRow, perTonne: vfull, bold: true },
      ];
      if (costAnalysis.sellPrice > 0) {
        rows.push({ label: L.marketPriceRow, perTonne: costAnalysis.sellPrice });
        const vunr = Math.round((costAnalysis.sellPrice - vfull) * 100) / 100;
        rows.push({
          label: vunr >= 0 ? L.unrealizedProfit : L.unrealizedLoss,
          perTonne: vunr,
          bold: true,
          color: vunr >= 0 ? '#1b5e20' : '#b71c1c',
        });
      }
      const rowsHtml = rows.map(r => {
        const style = (r.color ? `color:${r.color};` : '') + (r.bold ? 'font-weight:600;' : '');
        const pt = r.perTonne !== null ? money(r.perTonne) : '—';
        const total = r.perTonne !== null ? Math.round(r.perTonne * balance.balance).toString() : '—';
        return `<tr style="${style}"><td>${this.escapeHtml(r.label)}</td><td class="r">${pt}</td><td class="r">${total}</td></tr>`;
      }).join('');
      structureHtml = `
        <h3>${this.escapeHtml(L.structureTitle)}</h3>
        <table class="t2">
          <thead><tr><th>${this.escapeHtml(L.component)}</th><th class="r">${this.escapeHtml(L.perTonne)}${cur ? ` (${cur.trim()}/${L.tonnes})` : ''}</th><th class="r">${this.escapeHtml(L.totalForBalance)}${cur ? ` (${cur.trim()})` : ''}</th></tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>`;
    }

    let historyHtml = '';
    if (dispatchesAll.length > 0) {
      const rows = dispatchesAll.map(d => {
        const hasSale = d.salePriceProvided && d.pricePerTonne != null && d.pricePerTonne > 0;
        const salePrice = hasSale ? money(d.pricePerTonne!) : '—';
        const costBasisPerT = d.writeOffCostBasisTotal != null && d.creditedWeight > 0
          ? money(d.writeOffCostBasisTotal / d.creditedWeight) : '—';
        const margin = hasSale && d.realizedMargin != null ? money(d.realizedMargin) : '—';
        const marginColor = d.realizedMargin != null
          ? (d.realizedMargin >= 0 ? '#1b5e20' : '#b71c1c') : '#666';
        const methodCell = d.valuationMethodUsed ? (L[`method_${d.valuationMethodUsed}`] || d.valuationMethodUsed) : '—';
        return `<tr><td>${this.formatDate(d.date, localeTag)}</td><td class="r">${fmt(d.creditedWeight)}</td><td class="r">${salePrice}</td><td class="r">${costBasisPerT}</td><td class="r" style="color:${marginColor}">${margin}</td><td>${this.escapeHtml(methodCell)}</td></tr>`;
      }).join('');
      const totalW = dispatchesAll.reduce((s, d) => s + d.creditedWeight, 0);
      const totalMargin = sales.reduce((s, d) => s + (d.realizedMargin ?? 0), 0);
      historyHtml = `
        <h3>${this.escapeHtml(L.historyTitle)}</h3>
        <table class="t2">
          <thead><tr><th>${this.escapeHtml(L.date)}</th><th class="r">${this.escapeHtml(L.weight)} (${L.tonnes})</th><th class="r">${this.escapeHtml(L.salePriceCol)}${cur}</th><th class="r">${this.escapeHtml(L.costBasisCol)}${cur}</th><th class="r">${this.escapeHtml(L.marginCol)}${cur}</th><th>${this.escapeHtml(L.method)}</th></tr></thead>
          <tbody>${rows}<tr style="font-weight:600;background:#f0f7f0;"><td>${this.escapeHtml(L.total)}</td><td class="r">${fmt(totalW)}</td><td></td><td></td><td class="r">${sales.length > 0 ? money(totalMargin) : '—'}</td><td></td></tr></tbody>
        </table>`;
    }

    return `<!DOCTYPE html>
<html lang="${locale}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${this.escapeHtml(L.analysisTitle)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; padding: 20px; max-width: 800px; margin: 0 auto; color: #333; font-size: 14px; }
    h1 { color: #2e7d32; font-size: 22px; margin: 0 0 8px; }
    h3 { color: #2e7d32; font-size: 16px; margin: 24px 0 8px; padding-bottom: 4px; border-bottom: 2px solid #2e7d32; }
    .meta { display: flex; flex-wrap: wrap; gap: 12px 24px; font-size: 13px; margin-bottom: 20px; color: #555; }
    .meta strong { color: #333; }
    .method-badge { font-weight: 600; padding: 2px 8px; border-radius: 10px; font-size: 11px; background: #f0f0f0; }
    table { width: 100%; border-collapse: collapse; margin: 8px 0; }
    table.t2 { font-size: 13px; }
    th, td { padding: 6px 8px; text-align: left; border-bottom: 1px solid #eee; }
    th { background: #e8f5e9; color: #2e7d32; font-size: 11px; text-transform: uppercase; }
    td.r, th.r { text-align: right; }
    .footer { margin-top: 24px; padding-top: 8px; border-top: 1px solid #ddd; font-size: 10px; color: #999; text-align: center; }
  </style>
</head>
<body>
  <h1>${this.escapeHtml(L.analysisTitle)}</h1>
  <div class="meta">
    <div><strong>${this.escapeHtml(L.elevator)}:</strong> ${safeName}</div>
    <div><strong>${this.escapeHtml(L.culture)}:</strong> ${safeCulture}</div>
    <div><strong>${this.escapeHtml(L.period)}:</strong> ${firstDate} — ${lastDate}</div>
    <div><strong>${this.escapeHtml(L.method)}:</strong> <span class="method-badge" style="color:${methodColor}">${this.escapeHtml(methodLabel)}</span></div>
  </div>

  <h3>${this.escapeHtml(L.summaryTitle)}</h3>
  <table><tbody>${summaryHtml}</tbody></table>

  ${structureHtml}
  ${historyHtml}

  <div class="footer">GrainCheck — graincheck.app · ${this.escapeHtml(L.analysisTitle)}</div>
</body>
</html>`;
  }

  private async sharePdf(blob: Blob, fileName: string): Promise<void> {
    try {
      const { Capacitor, registerPlugin } = await import('@capacitor/core');
      if (Capacitor.isNativePlatform()) {
        const { Filesystem, Directory } = await import('@capacitor/filesystem');

        const arrayBuffer = await blob.arrayBuffer();
        const bytes = new Uint8Array(arrayBuffer);
        let binary = '';
        for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
        const base64 = btoa(binary);

        await Filesystem.deleteFile({ path: fileName, directory: Directory.Cache }).catch(() => {});
        const result = await Filesystem.writeFile({
          path: fileName,
          data: base64,
          directory: Directory.Cache,
        });

        if (Capacitor.getPlatform() === 'android') {
          const SimpleShare = registerPlugin<{
            shareFile(opts: { path: string; mimeType: string }): Promise<void>;
          }>('SimpleShare');
          const path = result.uri.replace('file://', '');
          await SimpleShare.shareFile({ path, mimeType: 'application/pdf' });
        } else {
          const { Share } = await import('@capacitor/share');
          await Share.share({ title: 'GrainCheck', url: result.uri });
        }
        return;
      }
    } catch (e) {
      console.error('Native PDF share failed:', e);
    }

    // Web fallback
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  buildHtml(
    balance: GrainBalance,
    operations: GrainOperation[],
    locale: string,
    currencySymbol: string,
  ): string {
    const L = this.getLabels(locale);
    const localeTag = locale === 'uk' ? 'uk-UA' : locale === 'kk' ? 'kk-KZ' : 'en-US';
    const cur = currencySymbol ? ` ${this.escapeHtml(currencySymbol)}` : '';
    const fmt = (n: number, d = 3) => n.toFixed(d);

    const sorted = [...operations].sort(
      (a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt),
    );

    // Date range
    const firstDate = sorted.length > 0 ? this.formatDate(sorted[0].date, localeTag) : '—';
    const lastDate = sorted.length > 0 ? this.formatDate(sorted[sorted.length - 1].date, localeTag) : '—';

    // Build rows with running balance
    let runPhysical = 0;
    let runCredited = 0;
    // Totals
    let totalReceiptPhysical = 0;
    let totalReceiptCredited = 0;
    let totalExpensePhysical = 0;
    let totalExpenseCredited = 0;

    const rows = sorted.map(op => {
      const isReceipt = op.type === 'receipt';
      const isDispatch = op.type === 'dispatch';
      const isAdjustment = op.type === 'adjustment';
      const typeLabel = L[`op_${op.type}`] || op.type;

      // Receipt columns
      let rHum = '';
      let rMix = '';
      let rPhys = '';
      let rCred = '';
      // Expense columns
      let eHum = '';
      let eMix = '';
      let ePhys = '';
      let eCred = '';

      if (isReceipt) {
        rHum = op.humidity !== undefined ? op.humidity.toFixed(1) : '';
        rMix = op.mixin !== undefined ? op.mixin.toFixed(1) : '';
        rPhys = fmt(op.physicalWeight);
        rCred = fmt(op.creditedWeight);
        runPhysical += op.physicalWeight;
        runCredited += op.creditedWeight;
        totalReceiptPhysical += op.physicalWeight;
        totalReceiptCredited += op.creditedWeight;
      } else if (isDispatch) {
        eHum = op.humidity !== undefined ? op.humidity.toFixed(1) : '';
        eMix = op.mixin !== undefined ? op.mixin.toFixed(1) : '';
        ePhys = fmt(op.physicalWeight);
        eCred = fmt(op.creditedWeight);
        runPhysical -= op.physicalWeight;
        runCredited -= op.creditedWeight;
        totalExpensePhysical += op.physicalWeight;
        totalExpenseCredited += op.creditedWeight;
      } else if (isAdjustment) {
        // Adjustment: positive = receipt, negative = expense
        if (op.creditedWeight >= 0) {
          rPhys = fmt(op.physicalWeight);
          rCred = fmt(op.creditedWeight);
          runPhysical += op.physicalWeight;
          runCredited += op.creditedWeight;
          totalReceiptPhysical += op.physicalWeight;
          totalReceiptCredited += op.creditedWeight;
        } else {
          ePhys = fmt(Math.abs(op.physicalWeight));
          eCred = fmt(Math.abs(op.creditedWeight));
          runPhysical += op.physicalWeight;
          runCredited += op.creditedWeight;
          totalExpensePhysical += Math.abs(op.physicalWeight);
          totalExpenseCredited += Math.abs(op.creditedWeight);
        }
      }

      const price = op.pricePerTonne && op.pricePerTonne > 0 ? op.pricePerTonne.toFixed(2) : '';

      return `<tr>
  <td>${this.formatDate(op.date, localeTag)}</td>
  <td class="type-col">${this.escapeHtml(typeLabel)}</td>
  <td class="num-col">${rHum}</td>
  <td class="num-col">${rMix}</td>
  <td class="num-col">${rPhys}</td>
  <td class="num-col">${rCred}</td>
  <td class="num-col">${eHum}</td>
  <td class="num-col">${eMix}</td>
  <td class="num-col">${ePhys}</td>
  <td class="num-col">${eCred}</td>
  <td class="num-col bal">${fmt(runCredited)}</td>
  <td class="num-col">${price}</td>
  <td class="note-col">${this.escapeHtml(op.note || '')}</td>
</tr>`;
    }).join('\n');

    // Summary row
    const summaryRow = `<tr class="summary-row">
  <td colspan="2">${L.total}</td>
  <td></td><td></td>
  <td class="num-col">${fmt(totalReceiptPhysical)}</td>
  <td class="num-col">${fmt(totalReceiptCredited)}</td>
  <td></td><td></td>
  <td class="num-col">${fmt(totalExpensePhysical)}</td>
  <td class="num-col">${fmt(totalExpenseCredited)}</td>
  <td class="num-col bal">${fmt(runCredited)}</td>
  <td></td><td></td>
</tr>`;

    const safeName = this.escapeHtml(balance.elevatorName);
    const safeCulture = this.escapeHtml(balance.cultureName);

    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>GrainCheck — ${L.formTitle}</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: -apple-system, 'Segoe UI', Roboto, sans-serif; padding: 20px; color: #333; font-size: 12px; }
    .header { margin-bottom: 16px; }
    .header h1 { font-size: 18px; color: #2E7D32; margin-bottom: 2px; }
    .header .form-id { float: right; font-size: 11px; color: #666; }
    .meta { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 24px; margin-bottom: 16px; font-size: 12px; }
    .meta .label { color: #666; }
    .meta .value { font-weight: 600; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    th { background: #f5f5f5; border: 1px solid #ccc; padding: 4px 6px; text-align: center; font-weight: 600; font-size: 10px; line-height: 1.3; }
    td { border: 1px solid #ccc; padding: 3px 5px; vertical-align: middle; }
    .num-col { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .type-col { white-space: nowrap; }
    .note-col { font-size: 10px; color: #666; max-width: 100px; overflow: hidden; text-overflow: ellipsis; }
    .bal { font-weight: 600; }
    .summary-row td { font-weight: 700; background: #f0f7f0; border-top: 2px solid #2E7D32; }
    .group-header { background: #e8f5e9; }
    .group-header th { font-size: 11px; color: #2E7D32; text-align: center; border-bottom: 2px solid #2E7D32; }
    .footer { margin-top: 16px; padding-top: 8px; border-top: 1px solid #ddd; font-size: 10px; color: #999; text-align: center; }
    @media print {
      body { padding: 10px; font-size: 11px; }
      table { page-break-inside: auto; }
      tr { page-break-inside: avoid; }
      .footer { position: fixed; bottom: 10px; left: 0; right: 0; }
    }
  </style>
</head>
<body>
  <div class="header">
    <span class="form-id">${L.formLabel}</span>
    <h1>GrainCheck — ${L.formTitle}</h1>
  </div>

  <div class="meta">
    <div><span class="label">${L.elevator}:</span> <span class="value">${safeName}</span></div>
    <div><span class="label">${L.culture}:</span> <span class="value">${safeCulture}</span></div>
    <div><span class="label">${L.period}:</span> <span class="value">${firstDate} — ${lastDate}</span></div>
    <div><span class="label">${L.operations}:</span> <span class="value">${sorted.length}</span></div>
    ${balance.avgPricePerTonne > 0 ? `<div><span class="label">${L.avgPrice}:</span> <span class="value">${balance.avgPricePerTonne.toFixed(2)}${cur}/${L.tonnes}</span></div>` : ''}
    ${balance.totalValue > 0 ? `<div><span class="label">${L.totalValue}:</span> <span class="value">${balance.totalValue.toFixed(2)}${cur}</span></div>` : ''}
  </div>

  <table>
    <thead>
      <tr class="group-header">
        <th rowspan="2">${L.date}</th>
        <th rowspan="2">${L.opType}</th>
        <th colspan="4">${L.receipt}</th>
        <th colspan="4">${L.expense}</th>
        <th rowspan="2">${L.balance}<br>${L.credShort}</th>
        <th rowspan="2">${L.price}${cur ? `<br>${cur.trim()}/${L.tonnes}` : ''}</th>
        <th rowspan="2">${L.note}</th>
      </tr>
      <tr>
        <th>${L.humShort}</th>
        <th>${L.mixShort}</th>
        <th>${L.physShort}</th>
        <th>${L.credShort}</th>
        <th>${L.humShort}</th>
        <th>${L.mixShort}</th>
        <th>${L.physShort}</th>
        <th>${L.credShort}</th>
      </tr>
    </thead>
    <tbody>
      ${rows}
      ${summaryRow}
    </tbody>
  </table>

  <div class="footer">GrainCheck — graincheck.app</div>
</body>
</html>`;
  }

  private formatDate(dateStr: string, localeTag: string): string {
    try {
      const d = new Date(dateStr + 'T00:00:00');
      return d.toLocaleDateString(localeTag, { day: '2-digit', month: '2-digit', year: '2-digit' });
    } catch {
      return dateStr;
    }
  }

  private getLabels(locale: string): Record<string, string> {
    const all: Record<string, Record<string, string>> = {
      uk: {
        formTitle: 'Книга кількісно-якісного обліку зерна',
        formLabel: 'Адаптовано з Форми № 36',
        elevator: 'Елеватор',
        culture: 'Культура',
        period: 'Період',
        operations: 'Операцій',
        avgPrice: 'Середня ціна',
        totalValue: 'Вартість залишку',
        tonnes: 'т',
        date: 'Дата',
        opType: 'Операція',
        receipt: 'Надходження',
        expense: 'Видаток',
        balance: 'Залишок',
        humShort: 'Вол.%',
        mixShort: 'Сміт.%',
        physShort: 'Фіз. т',
        credShort: 'Зал. т',
        price: 'Ціна',
        note: 'Примітка',
        total: 'РАЗОМ',
        op_receipt: 'Надходження',
        op_dispatch: 'Відвантаження',
        op_adjustment: 'Коригування',
        // Task #31 — Analysis report labels
        analysisTitle: 'Аналіз партії',
        method: 'Метод обліку',
        method_fifo: 'FIFO',
        method_weighted_average: 'Середньозважена',
        summaryTitle: 'Підсумок партії',
        totalReceived: 'Усього прийнято',
        totalDispatched: 'Усього відвантажено',
        currentBalance: 'Поточний залишок',
        totalRealizedMargin: 'Реалізована маржа (всього)',
        structureTitle: 'Структура поточного залишку',
        component: 'Компонент',
        perTonne: 'За тонну',
        purchaseRow: 'Надходження',
        servicesRow: 'Послуги',
        storageRow: 'Зберігання',
        fullCostRow: 'Повна собівартість',
        marketPriceRow: 'Ринкова ціна',
        unrealizedProfit: 'Нереалізований прибуток',
        unrealizedLoss: 'Нереалізований збиток',
        historyTitle: 'Історія продажів',
        weight: 'Вага',
        salePriceCol: 'Ціна продажу',
        costBasisCol: 'Собівартість/т',
        marginCol: 'Маржа',
        // Task #J1+J2 — clearer split labels for incomplete data
        totalReceiptValue: 'Вартість надходження',
        totalSold: 'Продано всього',
        totalRevenue: 'Виручка з продажів',
        totalNeutralRemoval: 'Списано без продажу',
        totalForBalance: 'Усього за залишок',
      },
      kk: {
        formTitle: 'Астықты сандық-сапалық есепке алу кітабы',
        formLabel: '№ 36 нысан бойынша бейімделген',
        elevator: 'Элеватор',
        culture: 'Дақыл',
        period: 'Кезең',
        operations: 'Операциялар',
        avgPrice: 'Орташа баға',
        totalValue: 'Қалдық құны',
        tonnes: 'т',
        date: 'Күні',
        opType: 'Операция түрі',
        receipt: 'Кіріс',
        expense: 'Шығыс',
        balance: 'Қалдық',
        humShort: 'Ылғ.%',
        mixShort: 'Арам.%',
        physShort: 'Физ. т',
        credShort: 'Есепт. т',
        price: 'Баға',
        note: 'Ескертпе',
        total: 'БАРЛЫҒЫ',
        op_receipt: 'Кіріс',
        op_dispatch: 'Жөнелту',
        op_adjustment: 'Түзету',
        // Task #31 — Analysis report labels
        analysisTitle: 'Партия талдауы',
        method: 'Әдіс',
        method_fifo: 'FIFO',
        method_weighted_average: 'Орташа өлшенген',
        summaryTitle: 'Партия қорытындысы',
        totalReceived: 'Барлығы қабылданды',
        totalDispatched: 'Барлығы жөнелтілді',
        currentBalance: 'Ағымдағы қалдық',
        totalRealizedMargin: 'Іске асырылған маржа (барлығы)',
        structureTitle: 'Ағымдағы қалдық құрылымы',
        component: 'Компонент',
        perTonne: 'Тоннаға',
        purchaseRow: 'Кіріс',
        servicesRow: 'Қызметтер',
        storageRow: 'Сақтау',
        fullCostRow: 'Толық өзіндік құн',
        marketPriceRow: 'Нарықтық баға',
        unrealizedProfit: 'Іске асырылмаған пайда',
        unrealizedLoss: 'Іске асырылмаған залал',
        historyTitle: 'Сату тарихы',
        weight: 'Салмақ',
        salePriceCol: 'Сату бағасы',
        costBasisCol: 'Өзіндік құн/т',
        marginCol: 'Маржа',
        // Task #J1+J2 — clearer split labels
        totalReceiptValue: 'Кіріс құны',
        totalSold: 'Барлығы сатылды',
        totalRevenue: 'Сатудан түскен табыс',
        totalNeutralRemoval: 'Сатусыз есептен шығарылды',
        totalForBalance: 'Қалдықтың жалпы құны',
      },
      en: {
        formTitle: 'Grain Quantity-Quality Ledger',
        formLabel: 'Adapted from Form 36',
        elevator: 'Elevator',
        culture: 'Crop',
        period: 'Period',
        operations: 'Operations',
        avgPrice: 'Average price',
        totalValue: 'Balance value',
        tonnes: 't',
        date: 'Date',
        opType: 'Operation',
        receipt: 'Receipt',
        expense: 'Dispatch',
        balance: 'Balance',
        humShort: 'Moist.%',
        mixShort: 'Imp.%',
        physShort: 'Phys. t',
        credShort: 'Cred. t',
        price: 'Price',
        note: 'Note',
        total: 'TOTAL',
        op_receipt: 'Receipt',
        op_dispatch: 'Dispatch',
        op_adjustment: 'Adjustment',
        // Task #31 — Analysis report labels (Task #J6 — EN parity)
        analysisTitle: 'Pool analysis',
        method: 'Method',
        method_fifo: 'FIFO',
        method_weighted_average: 'Weighted average',
        summaryTitle: 'Pool summary',
        totalReceived: 'Total received',
        totalDispatched: 'Total dispatched',
        currentBalance: 'Current balance',
        totalRealizedMargin: 'Realized margin (total)',
        structureTitle: 'Current balance structure',
        component: 'Component',
        perTonne: 'Per tonne',
        purchaseRow: 'Receipt',
        servicesRow: 'Services',
        storageRow: 'Storage',
        fullCostRow: 'Full cost',
        marketPriceRow: 'Market price',
        unrealizedProfit: 'Unrealized profit',
        unrealizedLoss: 'Unrealized loss',
        historyTitle: 'Sales history',
        weight: 'Weight',
        salePriceCol: 'Sale price',
        costBasisCol: 'Cost basis/t',
        marginCol: 'Margin',
        totalReceiptValue: 'Receipt value',
        totalSold: 'Total sold',
        totalRevenue: 'Revenue from sales',
        totalNeutralRemoval: 'Written off without sale',
        totalForBalance: 'Total for current balance',
      },
    };
    return all[locale] ?? all['uk'];
  }
}

export const ledgerPdfExport = new LedgerPdfExport();
