import { jsPDF } from 'jspdf';
import { CurrencyCode, LinkedPointAccount, Language, Shift } from '../types';
import { getCurrencySymbol } from './currency';
import { getLocale, getTranslations } from './i18n';

export interface GenerateFactPdfParams {
  shifts: Shift[];
  monthStr: string; // YYYY-MM
  periodLabel: string; // e.g. "Декабрь 2026"
  pointLabel: string; // e.g. "Все точки" or "ChoWara (CHO-319)"
  pointCodeForFilename: string; // e.g. "ALL" or "CHO-319"
  includePointColumn: boolean;
  employeeName: string;
  totalHours: number;
  totalEarned: number;
  currencyCode: CurrencyCode;
  linkedAccounts: LinkedPointAccount[];
  lang: Language;
}

function formatDateDDMMYYYY(dateStr: string): string {
  const parts = String(dateStr || '').split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

function truncateCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) {
    cut = cut.slice(0, -1);
  }
  return `${cut}…`;
}

export async function generateFactShiftsPdf(params: GenerateFactPdfParams): Promise<void> {
  const {
    shifts,
    monthStr,
    periodLabel,
    pointLabel,
    pointCodeForFilename,
    includePointColumn,
    employeeName,
    totalHours,
    totalEarned,
    currencyCode,
    linkedAccounts,
    lang,
  } = params;

  const t = getTranslations(lang);
  const locale = getLocale(lang);
  const primarySymbol = getCurrencySymbol(currencyCode);

  const fontStack =
    "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

  // A4 at 200 DPI (210mm x 297mm)
  const PAGE_W = 1654;
  const PAGE_H = 2339;
  const MARGIN_X = 110;
  const MARGIN_TOP = 110;
  const MARGIN_BOTTOM = 110;
  const CONTENT_W = PAGE_W - MARGIN_X * 2;

  const COL_DATE_X = MARGIN_X;
  const COL_POINT_X = MARGIN_X + 240;
  const COL_POINT_MAX_W = 630;
  const COL_HOURS_RIGHT = PAGE_W - MARGIN_X - 310;
  const COL_EARNED_RIGHT = PAGE_W - MARGIN_X;

  const createPageCanvas = () => {
    const canvas = document.createElement('canvas');
    canvas.width = PAGE_W;
    canvas.height = PAGE_H;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error(t.pdfExport.errorGenerating);
    }
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);
    ctx.textBaseline = 'middle';
    return { canvas, ctx };
  };

  const drawTableHeader = (ctx: CanvasRenderingContext2D, yPos: number): number => {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(MARGIN_X, yPos, CONTENT_W, 64);

    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(MARGIN_X, yPos);
    ctx.lineTo(PAGE_W - MARGIN_X, yPos);
    ctx.moveTo(MARGIN_X, yPos + 64);
    ctx.lineTo(PAGE_W - MARGIN_X, yPos + 64);
    ctx.stroke();

    ctx.fillStyle = '#475569';
    ctx.font = `700 22px ${fontStack}`;

    ctx.textAlign = 'left';
    ctx.fillText(t.pdfExport.colDate, COL_DATE_X + 12, yPos + 33);
    if (includePointColumn) {
      ctx.fillText(t.pdfExport.colPoint, COL_POINT_X, yPos + 33);
    }

    ctx.textAlign = 'right';
    ctx.fillText(t.pdfExport.colHours, COL_HOURS_RIGHT, yPos + 33);
    ctx.fillText(t.pdfExport.colEarned, COL_EARNED_RIGHT - 12, yPos + 33);

    return yPos + 64;
  };

  const pages: HTMLCanvasElement[] = [];
  let current = createPageCanvas();
  pages.push(current.canvas);

  let y = MARGIN_TOP;

  // Document Header
  current.ctx.fillStyle = '#0f172a';
  current.ctx.textAlign = 'left';
  current.ctx.font = `800 38px ${fontStack}`;
  current.ctx.fillText(t.pdfExport.docHeader, MARGIN_X, y + 20);
  y += 66;

  // Accent hairline under document title
  current.ctx.strokeStyle = '#1e88e5';
  current.ctx.lineWidth = 4;
  current.ctx.beginPath();
  current.ctx.moveTo(MARGIN_X, y);
  current.ctx.lineTo(PAGE_W - MARGIN_X, y);
  current.ctx.stroke();
  y += 38;

  // Metadata lines (Period, Point, Employee)
  const metaRows: Array<[string, string]> = [
    [t.pdfExport.docPeriod, periodLabel],
    [t.pdfExport.docPoint, pointLabel],
    [t.pdfExport.docEmployee, employeeName],
  ];

  metaRows.forEach(([label, value]) => {
    current.ctx.font = `700 24px ${fontStack}`;
    current.ctx.fillStyle = '#64748b';
    current.ctx.textAlign = 'left';
    current.ctx.fillText(label, MARGIN_X, y);
    const labelW = current.ctx.measureText(label).width;

    current.ctx.font = `600 24px ${fontStack}`;
    current.ctx.fillStyle = '#0f172a';
    const maxValW = CONTENT_W - labelW - 18;
    current.ctx.fillText(truncateCanvasText(current.ctx, value, maxValW), MARGIN_X + labelW + 14, y);
    y += 40;
  });

  y += 22;

  // Table header
  y = drawTableHeader(current.ctx, y);

  const ROW_H = 62;
  const FOOTER_H = 88;

  if (shifts.length === 0) {
    current.ctx.fillStyle = '#64748b';
    current.ctx.font = `500 24px ${fontStack}`;
    current.ctx.textAlign = 'left';
    current.ctx.fillText(t.pdfExport.noRowsPdf, MARGIN_X + 12, y + 42);
    y += 88;
  } else {
    shifts.forEach((shift, idx) => {
      if (y + ROW_H > PAGE_H - MARGIN_BOTTOM - 20) {
        current = createPageCanvas();
        pages.push(current.canvas);
        y = MARGIN_TOP;
        y = drawTableHeader(current.ctx, y);
      }

      if (idx % 2 === 1) {
        current.ctx.fillStyle = '#f8fafc';
        current.ctx.fillRect(MARGIN_X, y, CONTENT_W, ROW_H);
      }

      const matchedAcc = linkedAccounts.find(
        (a) => a.workplace.code === (shift.workplace_code || shift.workplace_id)
      );
      const rawPointName =
        shift.workplace_name ||
        matchedAcc?.workplace.name ||
        shift.workplace_code ||
        shift.workplace_id ||
        t.common.point;
      const shiftSymbol = getCurrencySymbol(shift.currency || matchedAcc?.user.currency || currencyCode);

      const dateFormatted = formatDateDDMMYYYY(shift.date);
      const hoursText = `${shift.hours_worked ?? 0} ${t.common.hoursShort}`;
      const earnedText = `${Math.round(shift.total_earned || 0).toLocaleString(locale)} ${shiftSymbol}`;

      const centerY = y + ROW_H / 2 + 1;

      current.ctx.fillStyle = '#0f172a';
      current.ctx.textAlign = 'left';
      current.ctx.font = `600 23px ${fontStack}`;
      current.ctx.fillText(dateFormatted, COL_DATE_X + 12, centerY);

      if (includePointColumn) {
        current.ctx.font = `500 23px ${fontStack}`;
        current.ctx.fillStyle = '#1e293b';
        current.ctx.fillText(
          truncateCanvasText(current.ctx, rawPointName, COL_POINT_MAX_W),
          COL_POINT_X,
          centerY
        );
      }

      current.ctx.textAlign = 'right';
      current.ctx.font = `600 23px ${fontStack}`;
      current.ctx.fillStyle = '#334155';
      current.ctx.fillText(hoursText, COL_HOURS_RIGHT, centerY);

      current.ctx.font = `700 24px ${fontStack}`;
      current.ctx.fillStyle = '#0f172a';
      current.ctx.fillText(earnedText, COL_EARNED_RIGHT - 12, centerY);

      current.ctx.strokeStyle = '#e2e8f0';
      current.ctx.lineWidth = 1.5;
      current.ctx.beginPath();
      current.ctx.moveTo(MARGIN_X, y + ROW_H);
      current.ctx.lineTo(PAGE_W - MARGIN_X, y + ROW_H);
      current.ctx.stroke();

      y += ROW_H;
    });
  }

  // Bold Total Summary Bar at bottom of list
  y += 20;
  if (y + FOOTER_H > PAGE_H - MARGIN_BOTTOM) {
    current = createPageCanvas();
    pages.push(current.canvas);
    y = MARGIN_TOP;
  }

  current.ctx.fillStyle = '#f1f5f9';
  current.ctx.fillRect(MARGIN_X, y, CONTENT_W, FOOTER_H);

  current.ctx.strokeStyle = '#0f172a';
  current.ctx.lineWidth = 2.5;
  current.ctx.beginPath();
  current.ctx.moveTo(MARGIN_X, y);
  current.ctx.lineTo(PAGE_W - MARGIN_X, y);
  current.ctx.moveTo(MARGIN_X, y + FOOTER_H);
  current.ctx.lineTo(PAGE_W - MARGIN_X, y + FOOTER_H);
  current.ctx.stroke();

  const footerCenterY = y + FOOTER_H / 2 + 1;
  const roundedHours = Math.round(totalHours * 10) / 10;
  const totalWorkedStr = `${t.pdfExport.totalWorkedPrefix} ${roundedHours} ${t.common.hoursShort}`;
  const totalEarnedStr = `${t.pdfExport.totalEarnedPrefix} ${Math.round(totalEarned).toLocaleString(locale)} ${primarySymbol}`;

  current.ctx.fillStyle = '#0f172a';
  current.ctx.font = `800 26px ${fontStack}`;
  current.ctx.textAlign = 'left';
  current.ctx.fillText(totalWorkedStr, MARGIN_X + 16, footerCenterY);

  current.ctx.textAlign = 'right';
  current.ctx.fillText(totalEarnedStr, PAGE_W - MARGIN_X - 16, footerCenterY);

  // Assemble A4 PDF document
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  pages.forEach((canvasEl, pageIdx) => {
    if (pageIdx > 0) doc.addPage();
    const imgData = canvasEl.toDataURL('image/png');
    doc.addImage(imgData, 'PNG', 0, 0, 210, 297, undefined, 'FAST');
  });

  const safePointTag =
    (pointCodeForFilename || 'ALL').replace(/[^a-zA-Z0-9_-]/g, '') || 'ALL';
  const safeMonthTag = (monthStr || 'report').replace(/[^0-9-]/g, '');
  const fileName = `ChasPik_Fact_${safeMonthTag}_${safePointTag}.pdf`;

  doc.save(fileName);
}
