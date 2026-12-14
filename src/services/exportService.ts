import * as XLSX from 'xlsx';
import * as pdfMakeImport from 'pdfmake/build/pdfmake';
import * as pdfFontsImport from 'pdfmake/build/vfs_fonts';
import { formatDateFilename, formatDateRu } from '../data/revisionDefaults';
import { sanitizeExportItemName } from './importService';
import { RevisionBundle, UnitType } from '../types/inventory';

export interface ConsolidatedExportRow {
  code?: string;
  barcode?: string;
  name: string;
  unit: UnitType;
  actual_qty: number | null;
}

function roundDecimal(val: number): number {
  return Math.round(val * 1000) / 1000;
}

export function buildConsolidatedExportRows(bundle: RevisionBundle): ConsolidatedExportRow[] {
  const validZoneIds = new Set(bundle.zones.map((z) => z.id));
  const sortedItems = [...bundle.items].sort((a, b) => a.sort_order - b.sort_order);

  const map = new Map<
    string,
    {
      code?: string;
      barcode?: string;
      name: string;
      unit: UnitType;
      sum: number;
      hasValue: boolean;
    }
  >();

  for (const item of sortedItems) {
    if (validZoneIds.size > 0 && !validZoneIds.has(item.zone_id)) continue;
    const cleanName = sanitizeExportItemName(item.name);
    if (!cleanName) continue;
    const key = `${cleanName.toLowerCase()}__${item.unit}`;
    const existing = map.get(key);
    const hasNumericQty = item.actual_qty !== null && !Number.isNaN(item.actual_qty);
    const itemCode = item.code?.trim() || undefined;
    const itemBarcode = item.barcode?.trim() || undefined;

    if (!existing) {
      map.set(key, {
        code: itemCode,
        barcode: itemBarcode,
        name: cleanName,
        unit: item.unit,
        sum: hasNumericQty ? roundDecimal(item.actual_qty as number) : 0,
        hasValue: hasNumericQty,
      });
    } else {
      if (!existing.code && itemCode) existing.code = itemCode;
      if (!existing.barcode && itemBarcode) existing.barcode = itemBarcode;
      if (hasNumericQty) {
        existing.sum = roundDecimal(existing.sum + (item.actual_qty as number));
        existing.hasValue = true;
      }
    }
  }

  return Array.from(map.values()).map((entry) => ({
    code: entry.code,
    barcode: entry.barcode,
    name: entry.name,
    unit: entry.unit,
    actual_qty: entry.hasValue ? entry.sum : null,
  }));
}

export function isInventoryBlankFormat(
  bundle: RevisionBundle,
  rows?: ConsolidatedExportRow[]
): boolean {
  if (bundle.revision.blank_meta?.layout === 'inventory_blank') return true;
  if (bundle.revision.source_format === 'pdf') return true;
  const targetRows = rows ?? buildConsolidatedExportRows(bundle);
  return targetRows.some((r) => Boolean(r.code || r.barcode));
}

function formatQtyDisplay(qty: number | null): string {
  if (qty === null || Number.isNaN(qty)) return '—';
  return String(roundDecimal(qty));
}

function formatBlankQtyDisplay(qty: number | null): string {
  if (qty === null || Number.isNaN(qty)) return '';
  return String(roundDecimal(qty));
}

export function exportRevisionToExcel(bundle: RevisionBundle): {
  fileName: string;
  rowCount: number;
} {
  const rows = buildConsolidatedExportRows(bundle);
  const dateRu = formatDateRu(bundle.revision.revision_date);
  const useInventoryBlank = isInventoryBlankFormat(bundle, rows);
  const workbook = XLSX.utils.book_new();

  if (useInventoryBlank) {
    const meta = bundle.revision.blank_meta;
    const docTitle = meta?.docTitle || 'Бланк инвентаризации';
    const organization = meta?.organization || '';
    const warehouse = meta?.warehouse || bundle.revision.venue_name || '';

    const sheetData: Array<Array<string | number>> = [];
    const merges: XLSX.Range[] = [];

    if (organization) {
      sheetData.push(['Организация:', organization]);
    }
    const titleRowIdx = sheetData.length;
    sheetData.push([docTitle]);
    merges.push({ s: { r: titleRowIdx, c: 0 }, e: { r: titleRowIdx, c: 5 } });

    sheetData.push(['На дату:', dateRu]);
    sheetData.push(['Склад:', warehouse]);
    sheetData.push([]);

    const h1 = sheetData.length;
    sheetData.push(['Товар', '', '', 'Ед. изм.', 'Остаток фактический', 'Отметки']);
    const h2 = sheetData.length;
    sheetData.push(['Код', 'Штрихкод', 'Наименование', '', '', '']);

    merges.push(
      { s: { r: h1, c: 0 }, e: { r: h1, c: 2 } },
      { s: { r: h1, c: 3 }, e: { r: h2, c: 3 } },
      { s: { r: h1, c: 4 }, e: { r: h2, c: 4 } },
      { s: { r: h1, c: 5 }, e: { r: h2, c: 5 } }
    );

    for (const row of rows) {
      sheetData.push([
        row.code || '',
        row.barcode || '',
        row.name,
        row.unit,
        row.actual_qty !== null ? row.actual_qty : '',
        '',
      ]);
    }

    const worksheet = XLSX.utils.aoa_to_sheet(sheetData);
    worksheet['!merges'] = merges;
    worksheet['!cols'] = [
      { wch: 11 },
      { wch: 15 },
      { wch: 44 },
      { wch: 10 },
      { wch: 20 },
      { wch: 18 },
    ];
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Бланк инвентаризации');
  } else {
    const headerTitle = `Итоговая ведомость фактических остатков от ${dateRu}`;

    const sheetData: Array<Array<string | number>> = [
      [headerTitle],
      ['№', 'Наименование', 'Факт', 'Ед. изм.'],
      ...rows.map((row, idx) => [
        idx + 1,
        row.name,
        row.actual_qty !== null ? row.actual_qty : '',
        row.unit,
      ]),
      ['', 'Всего уникальных позиций в ведомости:', rows.length, ''],
    ];

    const worksheet = XLSX.utils.aoa_to_sheet(sheetData);
    worksheet['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 3 } }];
    worksheet['!cols'] = [{ wch: 6 }, { wch: 46 }, { wch: 14 }, { wch: 12 }];
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Итого по ревизии');
  }

  const fileName = `Ревизия_${formatDateFilename(bundle.revision.revision_date)}.xlsx`;
  XLSX.writeFile(workbook, fileName);

  return { fileName, rowCount: rows.length };
}

interface PdfMakeRuntime {
  addVirtualFileSystem?: (vfs: Record<string, string>) => void;
  vfs?: Record<string, string>;
  fonts?: Record<string, Record<string, string>>;
  createPdf: (docDefinition: Record<string, unknown>) => {
    download: (fileName: string) => void;
  };
}

function getPdfMakeInstance(): PdfMakeRuntime {
  const pdfMakeAny =
    (pdfMakeImport as unknown as { default?: PdfMakeRuntime }).default ??
    (pdfMakeImport as unknown as PdfMakeRuntime);

  const vfsAny =
    (pdfFontsImport as unknown as { default?: Record<string, string> }).default ??
    (pdfFontsImport as unknown as {
      vfs?: Record<string, string>;
      pdfMake?: { vfs?: Record<string, string> };
    });

  const resolvedVfs: Record<string, string> =
    (vfsAny as { pdfMake?: { vfs?: Record<string, string> } })?.pdfMake?.vfs ??
    (vfsAny as { vfs?: Record<string, string> })?.vfs ??
    (vfsAny as Record<string, string>);

  if (typeof pdfMakeAny.addVirtualFileSystem === 'function') {
    pdfMakeAny.addVirtualFileSystem(resolvedVfs);
  } else {
    pdfMakeAny.vfs = resolvedVfs;
  }

  pdfMakeAny.fonts = {
    Roboto: {
      normal: 'Roboto-Regular.ttf',
      bold: 'Roboto-Medium.ttf',
      italics: 'Roboto-Italic.ttf',
      bolditalics: 'Roboto-MediumItalic.ttf',
    },
  };

  return pdfMakeAny;
}

export function exportRevisionToPdf(bundle: RevisionBundle): {
  fileName: string;
  rowCount: number;
} {
  const pdfMake = getPdfMakeInstance();
  const rows = buildConsolidatedExportRows(bundle);
  const dateRu = formatDateRu(bundle.revision.revision_date);
  const useInventoryBlank = isInventoryBlankFormat(bundle, rows);
  const fileName = `Ревизия_${formatDateFilename(bundle.revision.revision_date)}.pdf`;

  if (useInventoryBlank) {
    const meta = bundle.revision.blank_meta;
    const docTitle = meta?.docTitle || 'Бланк инвентаризации';
    const organization = meta?.organization;
    const warehouse = meta?.warehouse || bundle.revision.venue_name || '';

    const content: Array<Record<string, unknown>> = [];

    if (organization) {
      content.push({
        columns: [
          { text: 'Организация:', width: 72, style: 'blankMetaLabel' },
          { text: organization, width: '*', style: 'blankMetaOrgValue' },
        ],
        margin: [0, 0, 0, 2],
      });
    }

    content.push({
      text: docTitle,
      style: 'blankDocTitle',
      alignment: 'center',
      margin: [0, 2, 0, 8],
    });

    content.push({
      columns: [
        { text: 'На дату:', width: 72, style: 'blankMetaLabel' },
        { text: dateRu, width: '*', style: 'blankMetaUnderlined' },
      ],
      margin: [0, 0, 0, 2],
    });

    content.push({
      columns: [
        { text: 'Склад:', width: 72, style: 'blankMetaLabel' },
        { text: warehouse, width: '*', style: 'blankMetaUnderlined' },
      ],
      margin: [0, 0, 0, 8],
    });

    if (rows.length === 0) {
      content.push({
        text: 'В ведомости пока нет позиций для выгрузки.',
        style: 'emptyNote',
        margin: [0, 20, 0, 20],
      });
    } else {
      const blankBody: Array<Array<Record<string, unknown>>> = [
        [
          { text: 'Товар', colSpan: 3, style: 'blankTh', alignment: 'center' },
          {},
          {},
          {
            text: 'Ед. изм.',
            rowSpan: 2,
            style: 'blankTh',
            alignment: 'center',
            margin: [0, 5, 0, 0],
          },
          {
            text: 'Остаток фактический',
            rowSpan: 2,
            style: 'blankTh',
            alignment: 'center',
            margin: [0, 5, 0, 0],
          },
          {
            text: 'Отметки',
            rowSpan: 2,
            style: 'blankTh',
            alignment: 'center',
            margin: [0, 5, 0, 0],
          },
        ],
        [
          { text: 'Код', style: 'blankTh', alignment: 'center' },
          { text: 'Штрихкод', style: 'blankTh', alignment: 'center' },
          { text: 'Наименование', style: 'blankTh', alignment: 'center' },
          {},
          {},
          {},
        ],
        ...rows.map((row) => [
          { text: row.code || '', style: 'blankCellCode', alignment: 'center' },
          { text: row.barcode || '', style: 'blankCellCode', alignment: 'center' },
          { text: row.name, style: 'blankCellName' },
          { text: row.unit, style: 'blankCellCenter', alignment: 'center' },
          {
            text: formatBlankQtyDisplay(row.actual_qty),
            style: 'blankCellQty',
            alignment: 'right',
          },
          { text: '', style: 'blankCellName' },
        ]),
      ];

      content.push({
        table: {
          headerRows: 2,
          dontBreakRows: true,
          widths: [42, 54, '*', 36, 94, 80],
          body: blankBody,
        },
        layout: {
          hLineWidth: () => 0.6,
          vLineWidth: () => 0.6,
          hLineColor: () => '#000000',
          vLineColor: () => '#000000',
          paddingLeft: () => 4,
          paddingRight: () => 4,
          paddingTop: () => 2,
          paddingBottom: () => 2,
        },
      });
    }

    const blankDocDefinition: Record<string, unknown> = {
      pageSize: 'A4',
      pageMargins: [24, 24, 24, 28],
      defaultStyle: {
        font: 'Roboto',
        fontSize: 8,
        color: '#000000',
      },
      content,
      footer: (currentPage: number, pageCount: number) => ({
        text: `${currentPage} из ${pageCount}`,
        style: 'blankFooterText',
        alignment: 'center',
        margin: [0, 4, 0, 0],
      }),
      styles: {
        blankMetaLabel: { fontSize: 8, color: '#000000' },
        blankMetaOrgValue: { fontSize: 8.5, italics: true, color: '#000000' },
        blankMetaUnderlined: { fontSize: 8, decoration: 'underline', color: '#000000' },
        blankDocTitle: { fontSize: 11, bold: true, color: '#000000' },
        blankTh: { fontSize: 8, bold: false, color: '#000000' },
        blankCellCode: { fontSize: 8, color: '#000000' },
        blankCellName: { fontSize: 8, color: '#000000' },
        blankCellCenter: { fontSize: 8, color: '#000000' },
        blankCellQty: { fontSize: 8, bold: true, color: '#000000' },
        blankFooterText: { fontSize: 7.5, color: '#000000' },
        emptyNote: { fontSize: 10, color: '#64748B', alignment: 'center' },
      },
    };

    pdfMake.createPdf(blankDocDefinition).download(fileName);
    return { fileName, rowCount: rows.length };
  }

  const headerTitle = `Итоговая ведомость фактических остатков от ${dateRu}`;

  const content: Array<Record<string, unknown>> = [
    {
      text: headerTitle,
      style: 'docTitle',
      margin: [0, 0, 0, 14],
    },
  ];

  if (rows.length === 0) {
    content.push({
      text: 'В ведомости пока нет позиций для выгрузки.',
      style: 'emptyNote',
      margin: [0, 20, 0, 20],
    });
  } else {
    const tableBody: Array<Array<Record<string, unknown>>> = [
      [
        { text: '№', style: 'tableHeader', alignment: 'center' },
        { text: 'Наименование', style: 'tableHeader' },
        { text: 'Факт', style: 'tableHeader', alignment: 'right' },
        { text: 'Ед. изм.', style: 'tableHeader', alignment: 'center' },
      ],
      ...rows.map((row, idx) => [
        { text: String(idx + 1), style: 'cellMuted', alignment: 'center' },
        { text: row.name, style: 'cellText' },
        {
          text: formatQtyDisplay(row.actual_qty),
          style: row.actual_qty !== null ? 'cellQty' : 'cellMuted',
          alignment: 'right',
        },
        { text: row.unit, style: 'cellCenter', alignment: 'center' },
      ]),
    ];

    content.push({
      table: {
        headerRows: 1,
        dontBreakRows: true,
        widths: [30, '*', 68, 56],
        body: tableBody,
      },
      layout: {
        hLineWidth: (i: number, node: { table: { body: unknown[] } }) =>
          i === 0 || i === 1 || i === node.table.body.length ? 0.8 : 0.4,
        vLineWidth: () => 0.4,
        hLineColor: (i: number) => (i <= 1 ? '#CBD5E1' : '#E2E8F0'),
        vLineColor: () => '#E2E8F0',
        paddingLeft: () => 6,
        paddingRight: () => 6,
        paddingTop: () => 5,
        paddingBottom: () => 5,
      },
      margin: [0, 0, 0, 14],
    });
  }

  content.push({
    text: `Всего уникальных позиций в ведомости: ${rows.length}`,
    style: 'totalSummary',
    margin: [0, 2, 0, 0],
  });

  const docDefinition: Record<string, unknown> = {
    pageSize: 'A4',
    pageMargins: [32, 32, 32, 36],
    defaultStyle: {
      font: 'Roboto',
      fontSize: 9.5,
      color: '#0F172A',
    },
    content,
    footer: (currentPage: number, pageCount: number) => ({
      columns: [
        {
          text: headerTitle,
          style: 'footerText',
          margin: [32, 0, 0, 0],
        },
        {
          text: `Стр. ${currentPage} из ${pageCount}`,
          style: 'footerText',
          alignment: 'right',
          margin: [0, 0, 32, 0],
        },
      ],
    }),
    styles: {
      docTitle: { fontSize: 14, bold: true, color: '#0F172A' },
      tableHeader: {
        fontSize: 8.5,
        bold: true,
        color: '#334155',
        fillColor: '#F1F5F9',
      },
      cellText: { fontSize: 9.5, color: '#0F172A' },
      cellQty: { fontSize: 9.5, bold: true, color: '#0F172A' },
      cellMuted: { fontSize: 9, color: '#64748B' },
      cellCenter: { fontSize: 9, color: '#334155' },
      totalSummary: { fontSize: 10.5, bold: true, color: '#0F172A' },
      footerText: { fontSize: 8, color: '#64748B' },
      emptyNote: { fontSize: 10, color: '#64748B', alignment: 'center' },
    },
  };

  pdfMake.createPdf(docDefinition).download(fileName);

  return { fileName, rowCount: rows.length };
}
