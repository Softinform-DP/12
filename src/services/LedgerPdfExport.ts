import type { GrainOperation } from '../domain/interfaces/types';
import type { GrainBalance } from '../ui/stores/useGrainLedgerStore';

/**
 * Generates a printable HTML report styled after Form 36
 * (Книга кількісно-якісного обліку зерна).
 * Adapted for GrainCheck ledger data.
 */
export class LedgerPdfExport {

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

  generate(
    balance: GrainBalance,
    operations: GrainOperation[],
    locale: string = 'uk',
    currencySymbol: string = '',
  ): void {
    const html = this.buildHtml(balance, operations, locale, currencySymbol);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const printWindow = window.open(url, '_blank');

    if (!printWindow) {
      URL.revokeObjectURL(url);
      return;
    }

    const cleanup = () => { try { URL.revokeObjectURL(url); } catch { /* already revoked */ } };
    printWindow.onload = () => {
      printWindow.print();
      cleanup();
    };
    setTimeout(cleanup, 10000);
  }

  buildHtml(
    balance: GrainBalance,
    operations: GrainOperation[],
    locale: string,
    currencySymbol: string,
  ): string {
    const L = this.getLabels(locale);
    const localeTag = locale === 'uk' ? 'uk-UA' : locale === 'ru' ? 'ru-RU' : 'kk-KZ';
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
      },
      ru: {
        formTitle: 'Книга количественно-качественного учета зерна',
        formLabel: 'Адаптировано из Формы № 36',
        elevator: 'Элеватор',
        culture: 'Культура',
        period: 'Период',
        operations: 'Операций',
        avgPrice: 'Средняя цена',
        totalValue: 'Стоимость остатка',
        tonnes: 'т',
        date: 'Дата',
        opType: 'Операция',
        receipt: 'Приход',
        expense: 'Расход',
        balance: 'Остаток',
        humShort: 'Вл.%',
        mixShort: 'Пр.%',
        physShort: 'Физ. т',
        credShort: 'Зач. т',
        price: 'Цена',
        note: 'Примечание',
        total: 'ИТОГО',
        op_receipt: 'Приход',
        op_dispatch: 'Отгрузка',
        op_adjustment: 'Корректировка',
      },
      kk: {
        formTitle: 'Астық сандық-сапалық есеп кітабы',
        formLabel: 'Нысан № 36 бойынша бейімделген',
        elevator: 'Элеватор',
        culture: 'Дақыл',
        period: 'Кезең',
        operations: 'Операциялар',
        avgPrice: 'Орташа баға',
        totalValue: 'Қалдық құны',
        tonnes: 'т',
        date: 'Күні',
        opType: 'Операция',
        receipt: 'Кіріс',
        expense: 'Шығыс',
        balance: 'Қалдық',
        humShort: 'Ыл.%',
        mixShort: 'Қос.%',
        physShort: 'Физ. т',
        credShort: 'Есеп. т',
        price: 'Баға',
        note: 'Ескертпе',
        total: 'БАРЛЫҒЫ',
        op_receipt: 'Кіріс',
        op_dispatch: 'Жөнелту',
        op_adjustment: 'Түзету',
      },
    };
    return all[locale] ?? all['uk'];
  }
}

export const ledgerPdfExport = new LedgerPdfExport();
