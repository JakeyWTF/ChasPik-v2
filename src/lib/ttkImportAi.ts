import * as XLSX from 'xlsx';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  compactPlainDocumentText,
  ImportedIngredientDraft,
  ImportedTtkCategory,
  ImportedTtkDraft,
  ImportedTtkSubcategory,
  ImportedTtkUnit,
  isCleanTextValue,
  isMeaningfulCell,
  normalizeCategory,
  normalizeSubcategory,
  normalizeUnit,
  parsePositiveNumber,
  parseSpreadsheetSheetsLocally,
  parseTextLinesLocally,
  sanitizeInstructionLines,
  stripNoiseEdges,
} from './ttkDeterministicParser';

// Configure local bundled PDF.js worker so PDF parsing works offline/in iframe without CDN CORS issues
if (typeof window !== 'undefined') {
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerSrc;
}

export type {
  ImportedIngredientDraft,
  ImportedTtkCategory,
  ImportedTtkDraft,
  ImportedTtkSubcategory,
  ImportedTtkUnit,
};

const AI_KEY_STORAGE_KEY = 'chaspik_ttk_openrouter_api_key_v1';
const OBFUSCATION_SALT = 'ChasPik_TTK_2026_Key_Mask';
const DEFAULT_GEMINI_KEY =
  'AQ.Ab8RN6IQCMxI_hhCjy9ruTAteIL3ZVdMmnkWtJeOgXKY4CNVDA';
const DEFAULT_GEMINI_PROJECT_ID = '744363800848';
const DEFAULT_OPENROUTER_KEY =
  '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';
const GEMINI_VISION_MODEL = 'gemini-3.5-flash-lite';
const MAX_BINARY_BYTES = 20 * 1024 * 1024; // 20 MB

function xorEncodeToBase64(plain: string): string {
  const bytes = new TextEncoder().encode(plain);
  const saltBytes = new TextEncoder().encode(OBFUSCATION_SALT);
  const xored = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    xored[i] = bytes[i] ^ saltBytes[i % saltBytes.length];
  }
  let binary = '';
  for (let i = 0; i < xored.length; i++) {
    binary += String.fromCharCode(xored[i]);
  }
  return `cpk1:${btoa(binary)}`;
}

function xorDecodeFromBase64(stored: string): string {
  if (!stored) return '';
  if (!stored.startsWith('cpk1:')) {
    return stored.trim();
  }
  const b64 = stored.slice(5);
  const binary = atob(b64);
  const xored = new Uint8Array(binary.length);
  const saltBytes = new TextEncoder().encode(OBFUSCATION_SALT);
  for (let i = 0; i < binary.length; i++) {
    xored[i] = binary.charCodeAt(i) ^ saltBytes[i % saltBytes.length];
  }
  return new TextDecoder().decode(xored).trim();
}

export function saveEncodedGeminiApiKey(rawKey: string): string {
  const cleaned = rawKey.trim();
  if (typeof window !== 'undefined') {
    if (!cleaned) {
      window.localStorage.removeItem(AI_KEY_STORAGE_KEY);
    } else {
      window.localStorage.setItem(AI_KEY_STORAGE_KEY, xorEncodeToBase64(cleaned));
    }
  }
  return cleaned;
}

export function loadDecodedGeminiApiKey(): string {
  if (typeof window === 'undefined') return DEFAULT_GEMINI_KEY;
  try {
    const raw = window.localStorage.getItem(AI_KEY_STORAGE_KEY);
    if (!raw) return DEFAULT_GEMINI_KEY;
    return xorDecodeFromBase64(raw) || DEFAULT_GEMINI_KEY;
  } catch {
    return DEFAULT_GEMINI_KEY;
  }
}

export function clearGeminiApiKey(): void {
  if (typeof window === 'undefined') return;
  window.localStorage.removeItem(AI_KEY_STORAGE_KEY);
}

export function maskGeminiApiKey(key: string): string {
  const clean = key.trim();
  if (!clean) return '';
  if (clean.length <= 10) {
    return '••••••••';
  }
  return `${clean.slice(0, 4)}••••••${clean.slice(-4)}`;
}

export async function checkAiServiceConfigured(): Promise<{
  configured: boolean;
  source: 'env' | 'server' | 'local' | 'none';
}> {
  if (loadDecodedGeminiApiKey().trim()) {
    return { configured: true, source: 'local' };
  }
  try {
    const res = await fetch('/api/ttk/ai-status');
    if (res.ok) {
      const data = await res.json();
      if (data?.hasEnvKey) {
        return { configured: true, source: 'server' };
      }
    }
  } catch {
    // ignore
  }
  return { configured: true, source: 'local' };
}

function getFileExtension(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx >= 0 ? filename.slice(idx + 1).toLowerCase() : '';
}

function isSpreadsheetFile(file: File): boolean {
  const ext = getFileExtension(file.name);
  if (['xlsx', 'xls', 'csv', 'ods', 'xlsm', 'tsv'].includes(ext)) return true;
  const mime = (file.type || '').toLowerCase();
  return (
    mime.includes('spreadsheetml') ||
    mime.includes('ms-excel') ||
    mime.includes('opendocument.spreadsheet') ||
    mime === 'text/csv' ||
    mime === 'application/csv' ||
    mime === 'text/tab-separated-values'
  );
}

export function isImageFile(file: File): boolean {
  const ext = getFileExtension(file.name);
  if (['jpg', 'jpeg', 'png', 'webp'].includes(ext)) return true;
  const mime = (file.type || '').toLowerCase();
  return mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp';
}

function isPdfFile(file: File): boolean {
  const ext = getFileExtension(file.name);
  const mime = (file.type || '').toLowerCase();
  return ext === 'pdf' || mime === 'application/pdf';
}

function isTextDocumentFile(file: File): boolean {
  const ext = getFileExtension(file.name);
  if (['txt', 'text', 'md'].includes(ext)) return true;
  const mime = (file.type || '').toLowerCase();
  return mime === 'text/plain' || mime === 'text/markdown';
}

function readTextDocumentWithFileReader(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new TtkAiImportError('FILE_READ_FAILED'));
    reader.onload = () => {
      const buffer = reader.result as ArrayBuffer;
      if (!buffer || buffer.byteLength === 0) {
        reject(new TtkAiImportError('EMPTY_TABLE'));
        return;
      }
      let bytes = new Uint8Array(buffer);
      if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
        bytes = bytes.subarray(3);
      }
      let text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
      if (text.includes('\uFFFD')) {
        try {
          const winText = new TextDecoder('windows-1251').decode(bytes);
          if (!winText.includes('\uFFFD')) {
            text = winText;
          }
        } catch {
          // keep utf-8
        }
      }
      const trimmed = compactPlainDocumentText(text);
      if (!trimmed) {
        reject(new TtkAiImportError('EMPTY_RESULT'));
        return;
      }
      resolve(trimmed);
    };
    reader.readAsArrayBuffer(file);
  });
}

function extractWorksheetRows(sheet: XLSX.WorkSheet): {
  rows: string[][];
  compactText: string;
  cellCount: number;
} {
  let minR = Infinity,
    maxR = -Infinity,
    minC = Infinity,
    maxC = -Infinity;
  let cellCount = 0;

  for (const k of Object.keys(sheet)) {
    if (k.charCodeAt(0) === 33) continue;
    try {
      const cell = XLSX.utils.decode_cell(k);
      if (cell.r < minR) minR = cell.r;
      if (cell.r > maxR) maxR = cell.r;
      if (cell.c < minC) minC = cell.c;
      if (cell.c > maxC) maxC = cell.c;
      cellCount++;
    } catch {}
  }

  if (cellCount === 0) {
    return { rows: [], compactText: '', cellCount: 0 };
  }

  sheet['!ref'] = XLSX.utils.encode_range({
    s: { r: minR, c: minC },
    e: { r: maxR, c: maxC },
  });

  let rawRows: any[][] = [];
  try {
    rawRows = XLSX.utils.sheet_to_json<any[]>(sheet, {
      header: 1,
      defval: '',
      blankrows: true,
      raw: false,
    });
  } catch {
    rawRows = [];
  }

  const normalizedRows: string[][] = [];
  const compactLines: string[] = [];
  let nonBlankValues = 0;

  for (const row of rawRows) {
    if (!Array.isArray(row)) {
      normalizedRows.push([]);
      continue;
    }

    const cleanedCells = row.map((v) => isMeaningfulCell(v));
    let lastNonEmpty = cleanedCells.length - 1;
    while (lastNonEmpty >= 0 && !cleanedCells[lastNonEmpty]) {
      lastNonEmpty--;
    }
    if (lastNonEmpty < 0) {
      normalizedRows.push([]);
      continue;
    }

    const alignedRow = cleanedCells.slice(0, lastNonEmpty + 1);
    const nonEmptyCells = alignedRow.filter((v) => v.length > 0);
    nonBlankValues += nonEmptyCells.length;
    normalizedRows.push(alignedRow);
    compactLines.push(nonEmptyCells.join(' | '));
  }

  return {
    rows: normalizedRows,
    compactText: compactLines.join('\n'),
    cellCount: nonBlankValues,
  };
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current);
  return result;
}

function extractCsvRows(
  bytes: Uint8Array,
  filename: string
): { sheets: { name: string; rows: string[][] }[]; compactText: string } {
  let data = bytes;
  if (data.length >= 3 && data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf) {
    data = data.subarray(3);
  }

  let text = new TextDecoder('utf-8', { fatal: false }).decode(data);
  if (text.includes('\uFFFD')) {
    try {
      const winText = new TextDecoder('windows-1251').decode(data);
      if (!winText.includes('\uFFFD')) {
        text = winText;
      }
    } catch {}
  }

  const lines = text.split(/\r?\n/);
  const sample = lines.slice(0, 10).join('\n');
  const delimiter =
    (sample.match(/;/g)?.length || 0) >= (sample.match(/,/g)?.length || 0)
      ? (sample.match(/\t/g)?.length || 0) > (sample.match(/;/g)?.length || 0)
        ? '\t'
        : ';'
      : ',';

  const rows: string[][] = [];
  const compactLines: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      rows.push([]);
      continue;
    }
    const cleanedCells = splitDelimitedLine(trimmed, delimiter).map((c) => isMeaningfulCell(c));
    let lastNonEmpty = cleanedCells.length - 1;
    while (lastNonEmpty >= 0 && !cleanedCells[lastNonEmpty]) {
      lastNonEmpty--;
    }
    if (lastNonEmpty < 0) {
      rows.push([]);
      continue;
    }
    const alignedRow = cleanedCells.slice(0, lastNonEmpty + 1);
    const nonEmptyCells = alignedRow.filter((c) => c.length > 0);
    rows.push(alignedRow);
    compactLines.push(nonEmptyCells.join(' | '));
  }

  if (compactLines.length === 0) {
    throw new TtkAiImportError('EMPTY_TABLE');
  }

  const cleanName = filename.replace(/\.[^/.]+$/, '').trim() || 'Данные';
  return {
    sheets: [{ name: cleanName, rows }],
    compactText: `Лист ${cleanName}:\n${compactLines.join('\n')}`,
  };
}

const MAX_EXTRACTED_DOC_CHARS = 15000;

function truncateDocText(text: string): string {
  const clean = text.trim();
  if (clean.length <= MAX_EXTRACTED_DOC_CHARS) return clean;
  return `${clean.slice(0, MAX_EXTRACTED_DOC_CHARS)}\n[обрезано]`;
}

async function extractSpreadsheetSheets(
  file: File
): Promise<{ sheets: { name: string; rows: string[][] }[]; compactText: string }> {
  const ext = getFileExtension(file.name);
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  if (bytes.length === 0) {
    throw new TtkAiImportError('EMPTY_TABLE');
  }

  if (ext === 'csv' || ext === 'tsv' || (file.type || '').toLowerCase().includes('csv')) {
    const parsed = extractCsvRows(bytes, file.name);
    return {
      sheets: parsed.sheets,
      compactText: truncateDocText(parsed.compactText),
    };
  }

  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(bytes, {
      type: 'array',
      cellDates: true,
      cellNF: false,
      cellText: true,
      dense: false,
    });
  } catch (readErr: any) {
    try {
      let text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
      if (text.includes('\uFFFD')) {
        try {
          text = new TextDecoder('windows-1251').decode(bytes);
        } catch {}
      }

      if (
        text.includes('<table') ||
        text.includes('<Workbook') ||
        text.includes('<?xml') ||
        text.includes('<html')
      ) {
        workbook = XLSX.read(text, { type: 'string' });
      } else {
        try {
          workbook = XLSX.read(bytes, { type: 'array', raw: true });
        } catch {
          const fallbackCsv = extractCsvRows(bytes, file.name);
          return {
            sheets: fallbackCsv.sheets,
            compactText: truncateDocText(fallbackCsv.compactText),
          };
        }
      }
    } catch {
      throw new TtkAiImportError(
        'TABLE_PARSE_FAILED',
        readErr?.message || 'Не удалось открыть файл таблицы'
      );
    }
  }

  if (!workbook || !workbook.SheetNames || workbook.SheetNames.length === 0) {
    throw new TtkAiImportError('EMPTY_TABLE');
  }

  const sheets: { name: string; rows: string[][] }[] = [];
  const sheetBlocks: string[] = [];
  let totalNonEmpty = 0;

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) continue;

    const { rows, compactText, cellCount } = extractWorksheetRows(sheet);
    if (compactText && cellCount > 0) {
      totalNonEmpty += cellCount;
      sheets.push({ name: sheetName, rows });
      sheetBlocks.push(`Лист ${sheetName}:\n${compactText}`);
    }
  }

  if (sheets.length === 0 || totalNonEmpty === 0) {
    throw new TtkAiImportError('EMPTY_TABLE');
  }

  return {
    sheets,
    compactText: truncateDocText(sheetBlocks.join('\n\n')),
  };
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new TtkAiImportError('FILE_READ_FAILED'));
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      if (commaIdx === -1) {
        reject(new TtkAiImportError('FILE_READ_FAILED'));
        return;
      }
      resolve(result.slice(commaIdx + 1));
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Compresses an image to max 1280px on the longest side with 75% JPEG quality in the browser.
 */
export async function compressImageToJpegBase64(
  file: File,
  maxDimension = 1280,
  quality = 0.75
): Promise<{ base64Data: string; mimeType: 'image/jpeg' }> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      readFileAsBase64(file)
        .then((b64) => resolve({ base64Data: b64, mimeType: 'image/jpeg' }))
        .catch(reject);
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      try {
        let width = img.naturalWidth || img.width;
        let height = img.naturalHeight || img.height;

        if (!width || !height) {
          readFileAsBase64(file)
            .then((b64) => resolve({ base64Data: b64, mimeType: 'image/jpeg' }))
            .catch(reject);
          return;
        }

        if (width > maxDimension || height > maxDimension) {
          if (width > height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          readFileAsBase64(file)
            .then((b64) => resolve({ base64Data: b64, mimeType: 'image/jpeg' }))
            .catch(reject);
          return;
        }

        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        const commaIdx = dataUrl.indexOf(',');
        if (commaIdx === -1) {
          reject(new TtkAiImportError('FILE_READ_FAILED'));
          return;
        }

        resolve({
          base64Data: dataUrl.slice(commaIdx + 1),
          mimeType: 'image/jpeg',
        });
      } catch {
        readFileAsBase64(file)
          .then((b64) => resolve({ base64Data: b64, mimeType: 'image/jpeg' }))
          .catch(reject);
      }
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      readFileAsBase64(file)
        .then((b64) => resolve({ base64Data: b64, mimeType: 'image/jpeg' }))
        .catch(reject);
    };

    img.src = objectUrl;
  });
}

/**
 * Reconstructs natural line breaks from PDF.js TextContent items using Y-coordinates & hasEOL.
 */
function reconstructPdfLines(items: any[]): string {
  const lines: string[] = [];
  let currentLine = '';
  let lastY: number | null = null;
  let lastEndX: number | null = null;

  for (const item of items) {
    if (!item || typeof item !== 'object' || !('str' in item)) continue;
    const str = String(item.str || '');
    const hasTransform = Array.isArray(item.transform) && item.transform.length >= 6;
    const x = hasTransform ? Number(item.transform[4]) : null;
    const y = hasTransform ? Number(item.transform[5]) : null;
    const width = typeof item.width === 'number' ? item.width : 0;

    if (lastY !== null && y !== null && Math.abs(y - lastY) > 3 && currentLine.trim()) {
      lines.push(currentLine.trim());
      currentLine = '';
      lastEndX = null;
    }

    if (str) {
      if (currentLine) {
        if (lastEndX !== null && x !== null && x - lastEndX > 26) {
          currentLine += ' | ';
        } else if (!currentLine.endsWith(' ') && !str.startsWith(' ')) {
          currentLine += ' ';
        }
      }
      currentLine += str;
      if (x !== null) {
        lastEndX = x + width;
      }
    }

    if (y !== null) {
      lastY = y;
    }

    if (item.hasEOL && currentLine.trim()) {
      lines.push(currentLine.trim());
      currentLine = '';
      lastEndX = null;
    }
  }

  if (currentLine.trim()) {
    lines.push(currentLine.trim());
  }

  return compactPlainDocumentText(lines.join('\n'));
}

/**
 * Extracts text layer from PDF via PDF.js; if scanned (< 40 chars text), renders pages to compressed 1280px JPEG 75% for OpenRouter Vision.
 */
async function preparePdfForAi(
  file: File,
  signal?: AbortSignal
): Promise<{ text: string; imageUrls: string[] }> {
  try {
    const arrayBuffer = await file.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
    const pdf = await loadingTask.promise;

    const numPages = pdf.numPages;
    if (!numPages || numPages < 1) {
      throw new TtkAiImportError('PDF_NO_TEXT', 'В PDF нет страниц и текстового слоя');
    }

    const pageBlocks: string[] = [];
    for (let i = 1; i <= numPages; i++) {
      if (signal?.aborted) throw new TtkAiImportError('TIMEOUT');
      const page = await pdf.getPage(i);
      const textContent = await page.getTextContent();
      const pageText = reconstructPdfLines(textContent.items as any[]);
      if (pageText) {
        pageBlocks.push(pageText);
      }
    }

    const cleanFullText = pageBlocks.join('\n').trim();
    // If PDF has enough selectable text (~40+ chars), parse deterministically as text document
    if (cleanFullText.length >= 40) {
      return { text: cleanFullText, imageUrls: [] };
    }

    // Scanned PDF: render up to first 3 pages at max 1280px JPEG 75% for Vision channel
    const imageUrls: string[] = [];
    const pagesToRender = Math.min(numPages, 3);

    for (let i = 1; i <= pagesToRender; i++) {
      if (signal?.aborted) throw new TtkAiImportError('TIMEOUT');
      const page = await pdf.getPage(i);
      const baseViewport = page.getViewport({ scale: 1.0 });
      const maxDim = Math.max(baseViewport.width, baseViewport.height) || 1280;
      const scale = Math.min(2.0, 1280 / maxDim);
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(viewport.width));
      canvas.height = Math.max(1, Math.round(viewport.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      await page.render({ canvasContext: ctx, viewport, canvas }).promise;
      const dataUrl = canvas.toDataURL('image/jpeg', 0.75);
      if (dataUrl && dataUrl.startsWith('data:image/')) {
        imageUrls.push(dataUrl);
      }
    }

    if (imageUrls.length === 0) {
      throw new TtkAiImportError('PDF_NO_TEXT', 'В PDF нет текстового слоя');
    }

    return { text: cleanFullText, imageUrls };
  } catch (err: any) {
    if (err instanceof TtkAiImportError) throw err;
    throw new TtkAiImportError(
      'PDF_PARSE_FAILED',
      err?.message || 'Не удалось обработать PDF-файл'
    );
  }
}

function stripMarkdownAndExtractJson(rawText: string): unknown {
  let text = String(rawText || '')
    .replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, '')
    .trim();
  if (!text) {
    throw new TtkAiImportError('BAD_RESPONSE', 'Пустой ответ модели');
  }

  text = text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(text);
  } catch {
    const firstBracket = text.indexOf('[');
    const lastBracket = text.lastIndexOf(']');
    if (firstBracket !== -1 && lastBracket > firstBracket) {
      const slice = text.slice(firstBracket, lastBracket + 1);
      try {
        return JSON.parse(slice);
      } catch {
        // continue
      }
    }

    const firstBrace = text.indexOf('{');
    const lastBrace = text.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      const slice = text.slice(firstBrace, lastBrace + 1);
      try {
        return JSON.parse(slice);
      } catch {
        // continue
      }
    }

    throw new TtkAiImportError('BAD_RESPONSE');
  }
}

function normalizeAiPayloadToDrafts(parsedJson: unknown): ImportedTtkDraft[] {
  let rawItems: unknown[] = [];

  if (Array.isArray(parsedJson)) {
    rawItems = parsedJson;
  } else if (parsedJson && typeof parsedJson === 'object') {
    const record = parsedJson as Record<string, unknown>;
    const candidateArray =
      record.recipes || record.cards || record.items || record.ttk || record.data;
    if (Array.isArray(candidateArray)) {
      rawItems = candidateArray;
    } else if (record.recipe && typeof record.recipe === 'object') {
      rawItems = Array.isArray(record.recipe) ? record.recipe : [record.recipe];
    } else if (record.card && typeof record.card === 'object') {
      rawItems = Array.isArray(record.card) ? record.card : [record.card];
    } else if (
      typeof record.title === 'string' ||
      typeof record.name === 'string' ||
      Array.isArray(record.ingredients)
    ) {
      rawItems = [record];
    }
  }

  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new TtkAiImportError('EMPTY_RESULT');
  }

  const now = Date.now();
  const drafts: ImportedTtkDraft[] = [];

  rawItems.forEach((rawItem, idx) => {
    if (!rawItem || typeof rawItem !== 'object') return;
    const item = rawItem as Record<string, unknown>;

    const rawTitle = String(
      item.title ?? item.name ?? item.recipeName ?? item.dish ?? ''
    ).trim();
    const cleanedTitle = stripNoiseEdges(rawTitle);
    const title = isCleanTextValue(cleanedTitle) ? cleanedTitle : '';

    const rawIngredients = Array.isArray(item.ingredients)
      ? item.ingredients
      : Array.isArray(item.composition)
      ? item.composition
      : [];

    const normalizedIngredients: ImportedIngredientDraft[] = rawIngredients
      .map((rawIng, ingIdx) => {
        if (!rawIng || typeof rawIng !== 'object') return null;
        const ingObj = rawIng as Record<string, unknown>;
        const rawIngName = stripNoiseEdges(
          String(ingObj.name || ingObj.title || ingObj.item || ingObj.ingredient || '')
        );
        const cleanName = isCleanTextValue(rawIngName) ? rawIngName : '';

        const parsedAmount = parsePositiveNumber(
          ingObj.amount ?? ingObj.qty ?? ingObj.quantity
        );

        // If neither clean name nor positive amount exists, drop this garbage/noise row completely
        if (!cleanName && parsedAmount === null) return null;

        const unit = normalizeUnit(ingObj.unit ?? ingObj.amount);

        return {
          rowId: `ai-ing-${now}-${idx}-${ingIdx}-${Math.random().toString(36).slice(2, 6)}`,
          name: cleanName,
          amount:
            parsedAmount !== null
              ? String(Math.round(parsedAmount * 100) / 100)
              : '',
          unit,
        };
      })
      .filter((x): x is ImportedIngredientDraft => x !== null);

    let instructionText = '';
    if (Array.isArray(item.instruction)) {
      instructionText = sanitizeInstructionLines(item.instruction.map((s) => String(s)));
    } else if (Array.isArray(item.steps)) {
      instructionText = sanitizeInstructionLines(item.steps.map((s) => String(s)));
    } else if (typeof item.instruction === 'string') {
      instructionText = sanitizeInstructionLines(item.instruction.split(/\r?\n/));
    }

    // Drop completely empty/garbage items
    if (!title && normalizedIngredients.length === 0 && !instructionText) {
      return;
    }

    if (normalizedIngredients.length === 0) {
      normalizedIngredients.push({
        rowId: `ai-ing-${now}-${idx}-0`,
        name: '',
        amount: '',
        unit: 'г',
      });
    }

    // Only keep outputAmount if explicitly provided and > 0; otherwise leave empty ""
    const parsedOutputAmount = parsePositiveNumber(
      item.outputAmount ?? item.yieldAmount ?? item.yield
    );
    const outputUnit = normalizeUnit(
      item.outputUnit ?? item.yieldUnit ?? item.yield
    );
    const outputAmount =
      parsedOutputAmount !== null
        ? String(Math.round(parsedOutputAmount * 100) / 100)
        : '';

    const category = normalizeCategory(item.category, title);
    const subcategory =
      category === 'drinks'
        ? normalizeSubcategory(
            item.subcategory || item.subCategory || item.type,
            item.category,
            title
          )
        : '';

    drafts.push({
      draftId: `ai-draft-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      selected: true,
      title,
      category,
      subcategory,
      outputAmount,
      outputUnit,
      ingredients: normalizedIngredients,
      instruction: instructionText,
      source: 'ai',
    });
  });

  if (drafts.length === 0) {
    throw new TtkAiImportError('EMPTY_RESULT');
  }

  return drafts;
}

export type TtkAiErrorCode =
  | 'NO_KEY'
  | 'TIMEOUT'
  | 'UNSUPPORTED_FORMAT'
  | 'FILE_TOO_LARGE'
  | 'FILE_READ_FAILED'
  | 'EMPTY_TABLE'
  | 'TABLE_PARSE_FAILED'
  | 'PDF_NO_TEXT'
  | 'PDF_PARSE_FAILED'
  | 'INVALID_API_KEY'
  | 'QUOTA_EXCEEDED'
  | 'NETWORK_ERROR'
  | 'BAD_RESPONSE'
  | 'EMPTY_RESULT'
  | 'API_ERROR';

export class TtkAiImportError extends Error {
  code: TtkAiErrorCode;
  detail?: string;

  constructor(code: TtkAiErrorCode, detail?: string) {
    super(detail || code);
    this.code = code;
    this.detail = detail;
  }
}

export const TTK_SYSTEM_PROMPT = `Ты технолог общепита. Извлеки из документа/таблицы/фото все ТТК (рецепты).
Верни СТРОГО валидный JSON-массив (без \`\`\`json, без рассуждений и лишнего текста):
[{"title":"Название (или \"\")","category":"Заготовки"|"Напитки"|"Блюда","subcategory":"Лимонады"|"Чай и кофе"|"Коктейли"|"","outputAmount":0,"outputUnit":"г"|"мл"|"л"|"шт"|"кг","ingredients":[{"name":"Продукт","amount":100,"unit":"г"|"мл"|"л"|"шт"|"кг"}],"instruction":"Технология приготовления (или \"\")"}]
Правила очистки:
1. Не добавляй в ingredients символы, тире, равно, звездочки и мусор ("=", "==", "ho =", "S", "EE pe nee", "---").
2. Каждый ингредиент — реальный продукт, число amount (иначе 0) и unit (г/мл/л/шт/кг).
3. Если title нечитаем — ставь "".
4. outputAmount бери только если выход явно указан, иначе 0.
5. В instruction только процесс приготовления/сборки, без строк ингредиентов.`;

const TEXT_FREE_MODELS = [
  'nvidia/nemotron-3.5-lightning:free',
  'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free',
  'nvidia/nemotron-3-ultra-550b-a55b:free',
  'nvidia/nemotron-3.5-super-vl:free',
  'openrouter/free',
];

const VISION_FREE_MODELS = [
  'nvidia/nemotron-3.5-super-vl:free',
  'openrouter/free',
];

function extractMessageTextContent(content: unknown): string {
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object') {
          const obj = part as Record<string, unknown>;
          if (typeof obj.text === 'string') return obj.text;
          if (typeof obj.content === 'string') return obj.content;
          if (typeof obj.summary === 'string') return obj.summary;
        }
        return '';
      })
      .join('\n')
      .trim();
  }
  return '';
}

function tryExtractJsonString(rawText: string): string | null {
  let text = String(rawText || '')
    .replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, '')
    .trim();
  if (!text) return null;

  text = text
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    JSON.parse(text);
    return text;
  } catch {
    const firstBracket = text.indexOf('[');
    const lastBracket = text.lastIndexOf(']');
    if (firstBracket !== -1 && lastBracket > firstBracket) {
      const slice = text.slice(firstBracket, lastBracket + 1);
      try {
        JSON.parse(slice);
        return slice;
      } catch {
        // continue
      }
    }

    const firstBrace = text.indexOf('{');
    const lastBrace = text.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      const slice = text.slice(firstBrace, lastBrace + 1);
      try {
        JSON.parse(slice);
        return slice;
      } catch {
        // continue
      }
    }
  }
  return null;
}

function extractValidJsonFromChoice(choice: any): string {
  const msg = choice?.message;
  if (!msg || typeof msg !== 'object') return '';

  const candidates = [
    extractMessageTextContent(msg.content),
    extractMessageTextContent(msg.reasoning),
    extractMessageTextContent(msg.reasoning_content),
    extractMessageTextContent(msg.reasoning_details),
  ].filter(Boolean);

  for (const candidate of candidates) {
    const validJson = tryExtractJsonString(candidate);
    if (validJson) {
      return validJson;
    }
  }

  return '';
}

export type TtkSmartParseResult =
  | {
      status: 'success';
      mode: 'local' | 'vision_ai';
      drafts: ImportedTtkDraft[];
      fileName: string;
    }
  | {
      status: 'no_ingredients_found';
      drafts: ImportedTtkDraft[];
      fallbackText: string;
      fileName: string;
    };

function parseDataUrlToInlineData(dataUrl: string): { mimeType: string; data: string } | null {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/i);
  if (!match) return null;
  return {
    mimeType: match[1].trim() || 'image/jpeg',
    data: match[2].trim(),
  };
}

let geminiThinkingBudgetZeroSupported = true;

function extractValidJsonFromGeminiResponse(jsonBody: any): string {
  const parts = jsonBody?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';

  const nonThoughtText = parts
    .filter((p: any) => p && typeof p.text === 'string' && p.thought !== true)
    .map((p: any) => p.text)
    .join('\n')
    .trim();
  if (nonThoughtText) {
    const valid = tryExtractJsonString(nonThoughtText);
    if (valid) return valid;
  }

  return '';
}

function isOpenRouterDailyFreeLimitError(status: number, apiMessage: string): boolean {
  if (status !== 429) return false;
  return /free-models-per-day|per[- ]day|daily/i.test(apiMessage);
}

async function executeOpenRouterParse(params: {
  channel: 'text' | 'vision';
  fileTextContent: string;
  imageUrls: string[];
  backupApiKey?: string;
  totalBudgetMs: number;
  signal?: AbortSignal;
}): Promise<ImportedTtkDraft[]> {
  const { channel, fileTextContent, imageUrls, backupApiKey, totalBudgetMs, signal } = params;

  const rawSavedKey = (backupApiKey || '').trim() || loadDecodedGeminiApiKey().trim();
  const isSavedOpenRouter = rawSavedKey.startsWith('sk-or-');

  const geminiKey = (!isSavedOpenRouter && rawSavedKey ? rawSavedKey : '') || DEFAULT_GEMINI_KEY;
  const openRouterKey = (isSavedOpenRouter && rawSavedKey ? rawSavedKey : '') || DEFAULT_OPENROUTER_KEY;

  const controller = new AbortController();
  const externalAbortHandler = () => controller.abort();
  signal?.addEventListener('abort', externalAbortHandler);

  const startedAt = Date.now();
  const timeoutSec = Math.round(totalBudgetMs / 1000);
  const timeoutMsg = `Модель не ответила за ${timeoutSec} сек`;

  const timeoutTimer = setTimeout(() => {
    controller.abort();
  }, totalBudgetMs);

  try {
    let textOutput: string | null = null;
    let shouldFallbackToClient = false;

    // 1. Try server proxy endpoint (/api/ttk/parse-file) — handles Gemini primary + OpenRouter fallback
    try {
      const serverHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        'x-goog-user-project': DEFAULT_GEMINI_PROJECT_ID,
      };
      if (geminiKey) {
        serverHeaders['x-custom-gemini-key'] = geminiKey;
      }
      if (openRouterKey) {
        serverHeaders['x-custom-openrouter-key'] = openRouterKey;
      }

      const serverRes = await fetch('/api/ttk/parse-file', {
        method: 'POST',
        headers: serverHeaders,
        body: JSON.stringify({
          channel,
          imageUrl: imageUrls[0],
          imageUrls: imageUrls.length > 0 ? imageUrls : undefined,
          fileText: fileTextContent,
          geminiApiKey: geminiKey,
          geminiProjectId: DEFAULT_GEMINI_PROJECT_ID,
          apiKey: openRouterKey,
        }),
        signal: controller.signal,
      });

      const contentType = serverRes.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        shouldFallbackToClient = true;
      } else {
        const serverJson = (await serverRes.json()) as any;
        if (serverRes.ok && serverJson?.success && serverJson?.textOutput) {
          textOutput = serverJson.textOutput;
        } else if (serverJson?.error === 'TIMEOUT' || serverRes.status === 504) {
          throw new TtkAiImportError('TIMEOUT', serverJson?.detail || timeoutMsg);
        } else if (serverJson?.error === 'INVALID_API_KEY') {
          throw new TtkAiImportError('INVALID_API_KEY', serverJson?.detail);
        } else if (serverJson?.error === 'QUOTA_EXCEEDED') {
          throw new TtkAiImportError('QUOTA_EXCEEDED', serverJson?.detail);
        } else if (serverJson?.error) {
          throw new TtkAiImportError('API_ERROR', serverJson.detail || serverJson.error);
        } else if (
          serverRes.status === 404 ||
          serverRes.status === 502 ||
          serverRes.status === 503
        ) {
          shouldFallbackToClient = true;
        } else {
          throw new TtkAiImportError('API_ERROR', `[${serverRes.status}] ${serverRes.statusText}`);
        }
      }
    } catch (err: any) {
      if (err instanceof TtkAiImportError) throw err;
      if (controller.signal.aborted || err?.name === 'AbortError') {
        throw new TtkAiImportError('TIMEOUT', timeoutMsg);
      }
      shouldFallbackToClient = true;
    }

    const combineErrorDetails = (geminiNote: string, fallbackNote?: string): string => {
      const parts: string[] = [];
      if (geminiNote) parts.push(geminiNote);
      if (fallbackNote && fallbackNote !== geminiNote) {
        parts.push(`OpenRouter: ${fallbackNote}`);
      }
      return parts.join(' | ').trim();
    };

    // 2. Direct client fallback if server proxy is unavailable: Gemini primary (17.5s) -> OpenRouter :free fallback
    if (!textOutput && shouldFallbackToClient) {
      const isVisionChannel = channel === 'vision' || imageUrls.length > 0;
      let lastError: any = null;
      let geminiErrorNote = '';

      if (geminiKey && isVisionChannel) {
        const geminiParts: any[] = [{ text: fileTextContent }];
        for (const url of imageUrls) {
          const parsed = parseDataUrlToInlineData(url);
          if (parsed) {
            geminiParts.push({ inlineData: parsed });
          }
        }

        const geminiPhaseDeadline = startedAt + Math.min(18500, totalBudgetMs - 10500);
        let retries5xxLeft = 2;
        let useThinkingBudgetZero = geminiThinkingBudgetZeroSupported;
        let shouldPauseMs = 0;

        while (true) {
          if (controller.signal.aborted) {
            throw new TtkAiImportError('TIMEOUT', combineErrorDetails(geminiErrorNote, timeoutMsg));
          }

          if (shouldPauseMs > 0) {
            await new Promise<void>((resolve) => {
              const timer = setTimeout(() => {
                controller.signal.removeEventListener('abort', onAbortPause);
                resolve();
              }, shouldPauseMs);
              const onAbortPause = () => {
                clearTimeout(timer);
                controller.signal.removeEventListener('abort', onAbortPause);
                resolve();
              };
              controller.signal.addEventListener('abort', onAbortPause, { once: true });
            });
            shouldPauseMs = 0;
          }

          if (controller.signal.aborted) {
            throw new TtkAiImportError('TIMEOUT', combineErrorDetails(geminiErrorNote, timeoutMsg));
          }

          const remainingGeminiMs = geminiPhaseDeadline - Date.now();
          if (remainingGeminiMs <= 2500) {
            if (!geminiErrorNote) {
              geminiErrorNote = 'Gemini [504 Timeout]: недостаточно времени на повтор';
              lastError = { status: 504, message: geminiErrorNote };
            }
            break;
          }

          const generationConfig: Record<string, unknown> = {
            responseMimeType: 'application/json',
            temperature: 0.1,
            maxOutputTokens: 8192,
          };
          if (useThinkingBudgetZero) {
            generationConfig.thinkingConfig = { thinkingBudget: 0 };
          }

          const attemptTimeoutMs = Math.min(16500, remainingGeminiMs);
          const geminiController = new AbortController();
          const geminiTimer = setTimeout(() => geminiController.abort(), attemptTimeoutMs);
          const onParentAbort = () => geminiController.abort();
          controller.signal.addEventListener('abort', onParentAbort);

          try {
            const geminiRes = await fetch(
              `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_VISION_MODEL}:generateContent?key=${encodeURIComponent(geminiKey)}`,
              {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'x-goog-api-key': geminiKey,
                  'x-goog-user-project': DEFAULT_GEMINI_PROJECT_ID,
                },
                body: JSON.stringify({
                  systemInstruction: {
                    parts: [{ text: TTK_SYSTEM_PROMPT }],
                  },
                  contents: [{ role: 'user', parts: geminiParts }],
                  generationConfig,
                }),
                signal: geminiController.signal,
              }
            );

            let geminiJson: any = null;
            try {
              geminiJson = await geminiRes.json();
            } catch {
              geminiJson = null;
            }

            if (geminiRes.ok) {
              const extracted = extractValidJsonFromGeminiResponse(geminiJson);
              if (extracted) {
                textOutput = extracted;
                break;
              }
              const finishReason = geminiJson?.candidates?.[0]?.finishReason;
              geminiErrorNote =
                finishReason === 'MAX_TOKENS'
                  ? 'Модель исчерпала лимит токенов при разборе фото — попробуйте кропнуть область техкарты или повторить'
                  : finishReason
                  ? `Gemini [200]: пустой ответ (${finishReason})`
                  : 'Gemini [200]: пустой или невалидный JSON-ответ';
              lastError = { status: 502, message: geminiErrorNote };
              break;
            }

            const errStatus = geminiJson?.error?.status || '';
            const rawErrMsg = String(geminiJson?.error?.message || geminiRes.statusText || `HTTP ${geminiRes.status}`).trim();
            const shortErrMsg = rawErrMsg.length > 150 ? `${rawErrMsg.slice(0, 147)}...` : rawErrMsg;
            geminiErrorNote = `Gemini [${geminiRes.status}${errStatus ? ` ${errStatus}` : ''}]: ${shortErrMsg}`;
            lastError = {
              status: geminiRes.status === 429 || errStatus === 'RESOURCE_EXHAUSTED' ? 429 : geminiRes.status,
              message: geminiErrorNote,
            };

            if (geminiRes.status === 400 && useThinkingBudgetZero) {
              geminiThinkingBudgetZeroSupported = false;
              useThinkingBudgetZero = false;
              if (geminiPhaseDeadline - Date.now() > 2500) {
                continue;
              }
            }

            const isRetryable5xx = [500, 502, 503].includes(geminiRes.status);
            if (isRetryable5xx && retries5xxLeft > 0 && geminiPhaseDeadline - Date.now() > 3800) {
              retries5xxLeft--;
              shouldPauseMs = 1200;
              continue;
            }
            break;
          } catch (gemErr: any) {
            if (controller.signal.aborted) {
              throw new TtkAiImportError('TIMEOUT', combineErrorDetails(geminiErrorNote, timeoutMsg));
            }
            if (gemErr?.name === 'AbortError') {
              geminiErrorNote = 'Gemini [504 Timeout]: превышен таймаут ожидания';
              lastError = { status: 504, message: geminiErrorNote };
              break;
            }
            geminiErrorNote = `Gemini [Network]: ${gemErr?.message || 'Ошибка сети при обращении к Gemini'}`;
            lastError = { status: 502, message: geminiErrorNote };
            if (retries5xxLeft > 0 && geminiPhaseDeadline - Date.now() > 3800) {
              retries5xxLeft--;
              shouldPauseMs = 1200;
              continue;
            }
            break;
          } finally {
            clearTimeout(geminiTimer);
            controller.signal.removeEventListener('abort', onParentAbort);
          }
        }
      }

      if (!textOutput) {
        const modelSequence = isVisionChannel ? VISION_FREE_MODELS : TEXT_FREE_MODELS;
        const maxAttempts = modelSequence.length;
        let omitReasoningParam = false;
        let mergeSystemIntoUser = false;

        const userContent = isVisionChannel
          ? [
              { type: 'text', text: fileTextContent },
              ...imageUrls.map((url) => ({ type: 'image_url', image_url: { url } })),
            ]
          : fileTextContent;

        const buildMessages = (inlineSystem: boolean) => {
          if (!inlineSystem) {
            return [
              { role: 'system', content: TTK_SYSTEM_PROMPT },
              { role: 'user', content: userContent },
            ];
          }
          if (typeof userContent === 'string') {
            return [{ role: 'user', content: `${TTK_SYSTEM_PROMPT}\n\n${userContent}` }];
          }
          return [
            {
              role: 'user',
              content: [
                { type: 'text', text: `${TTK_SYSTEM_PROMPT}\n\n${fileTextContent}` },
                ...imageUrls.map((url) => ({ type: 'image_url', image_url: { url } })),
              ],
            },
          ];
        };

        for (let attempt = 0; attempt < maxAttempts; attempt++) {
          if (controller.signal.aborted) {
            throw new TtkAiImportError('TIMEOUT', timeoutMsg);
          }

          const remainingMs = totalBudgetMs - (Date.now() - startedAt);
          if (remainingMs <= 1200) {
            throw new TtkAiImportError('TIMEOUT', timeoutMsg);
          }

          const modelName = modelSequence[attempt];

          try {
            if (attempt > 0) {
              await new Promise((resolve) => setTimeout(resolve, 250));
            }

            const payload: Record<string, unknown> = {
              model: modelName,
              messages: buildMessages(mergeSystemIntoUser),
              max_tokens: 1800,
              temperature: 0.1,
            };
            if (!omitReasoningParam) {
              payload.reasoning = { effort: 'none', exclude: true };
            }

            const attemptTimeoutMs = Math.min(
              isVisionChannel ? 11000 : 10000,
              totalBudgetMs - (Date.now() - startedAt)
            );

            const attemptController = new AbortController();
            const attemptTimer = setTimeout(
              () => attemptController.abort(),
              Math.max(1500, attemptTimeoutMs)
            );
            const onParentAbort = () => attemptController.abort();
            controller.signal.addEventListener('abort', onParentAbort);

            let response: Response;
            try {
              response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'Authorization': `Bearer ${openRouterKey}`,
                  'HTTP-Referer': 'https://chaspik.app',
                  'X-Title': 'ChasPik TTK Import',
                },
                body: JSON.stringify(payload),
                signal: attemptController.signal,
              });
            } finally {
              clearTimeout(attemptTimer);
              controller.signal.removeEventListener('abort', onParentAbort);
            }

            let jsonBody: any = null;
            try {
              jsonBody = await response.json();
            } catch {
              jsonBody = null;
            }

            if (response.ok) {
              const choice = jsonBody?.choices?.[0];
              const extracted = extractValidJsonFromChoice(choice);

              if (extracted) {
                textOutput = extracted;
                break;
              }
              lastError = {
                status: 502,
                message: `Пустой или некорректный ответ от модели ${modelName}`,
              };
            } else {
              const apiErrObj = jsonBody?.error;
              const apiMessage = String(apiErrObj?.message || `HTTP ${response.status}`);
              const status = response.status;

              if (status === 401 || status === 403 || /api key|unauthorized/i.test(apiMessage)) {
                throw new TtkAiImportError(
                  'INVALID_API_KEY',
                  combineErrorDetails(geminiErrorNote, `[${status}] ${apiMessage}`)
                );
              }

              if (isOpenRouterDailyFreeLimitError(status, apiMessage)) {
                throw new TtkAiImportError(
                  'QUOTA_EXCEEDED',
                  `Дневной лимит бесплатных моделей OpenRouter исчерпан (429 free-models-per-day).${geminiErrorNote ? ` Основной канал: ${geminiErrorNote}` : ''}`
                );
              }

              if (status === 400) {
                omitReasoningParam = true;
                mergeSystemIntoUser = true;
              }

              lastError = { status, message: `[${status}] ${apiMessage}` };
              if (
                ![400, 404, 408, 429, 500, 502, 503, 504].includes(status) &&
                !/rate limit|quota|not found|unavailable|bad request|timeout/i.test(apiMessage)
              ) {
                break;
              }
            }
          } catch (err: any) {
            if (controller.signal.aborted) {
              throw new TtkAiImportError(
                'TIMEOUT',
                combineErrorDetails(geminiErrorNote, timeoutMsg) || timeoutMsg
              );
            }
            if (err?.name === 'AbortError') {
              lastError = { status: 504, message: `[504 Timeout] ${modelName}` };
              continue;
            }
            if (err instanceof TtkAiImportError) throw err;
            lastError = { status: 502, message: err?.message || 'Ошибка сети OpenRouter' };
          }
        }
      }

      if (!textOutput) {
        const combined = combineErrorDetails(geminiErrorNote, lastError?.message);
        if (lastError?.status === 504) {
          throw new TtkAiImportError('TIMEOUT', combined || timeoutMsg);
        }
        if (lastError?.status === 429) {
          throw new TtkAiImportError('QUOTA_EXCEEDED', combined || lastError?.message);
        }
        throw new TtkAiImportError('API_ERROR', combined || 'Не удалось получить ответ от ИИ');
      }
    }

    if (!textOutput) {
      throw new TtkAiImportError('BAD_RESPONSE', 'Пустой ответ модели');
    }

    const parsedJson = stripMarkdownAndExtractJson(textOutput);
    return normalizeAiPayloadToDrafts(parsedJson);
  } finally {
    clearTimeout(timeoutTimer);
    signal?.removeEventListener('abort', externalAbortHandler);
  }
}

/**
 * Optional 25s OpenRouter text fallback when deterministic document parser found 0 ingredients.
 */
export async function parseTtkTextWithOpenRouterFallback(
  compactText: string,
  fileName: string,
  backupApiKey?: string,
  signal?: AbortSignal
): Promise<ImportedTtkDraft[]> {
  return executeOpenRouterParse({
    channel: 'text',
    fileTextContent: `ТТК из файла ${fileName}:\n${truncateDocText(compactText)}`,
    imageUrls: [],
    backupApiKey,
    totalBudgetMs: 25000,
    signal,
  });
}

/**
 * Smart two-path TTK importer:
 *  - Tables (Excel/CSV) & text documents (TXT/text-PDF) -> instant deterministic local parser first;
 *    returns `no_ingredients_found` if 0 ingredients detected so UI can offer 25s OpenRouter fallback or manual preview editing.
 *  - Photos & scanned PDFs (<40 chars text) -> JPEG 1280px 75% -> OpenRouter Vision (30s timeout).
 */
export async function parseTtkFileSmart(
  file: File,
  backupApiKey?: string,
  signal?: AbortSignal
): Promise<TtkSmartParseResult> {
  if (isSpreadsheetFile(file)) {
    const { sheets, compactText } = await extractSpreadsheetSheets(file);
    const localResult = parseSpreadsheetSheetsLocally(sheets);
    if (localResult.totalIngredientsFound > 0 && localResult.drafts.length > 0) {
      return {
        status: 'success',
        mode: 'local',
        drafts: localResult.drafts,
        fileName: file.name,
      };
    }
    return {
      status: 'no_ingredients_found',
      drafts: localResult.drafts,
      fallbackText: compactText,
      fileName: file.name,
    };
  }

  if (isTextDocumentFile(file)) {
    const rawText = await readTextDocumentWithFileReader(file);
    const localResult = parseTextLinesLocally(rawText, file.name);
    if (localResult.totalIngredientsFound > 0 && localResult.drafts.length > 0) {
      return {
        status: 'success',
        mode: 'local',
        drafts: localResult.drafts,
        fileName: file.name,
      };
    }
    return {
      status: 'no_ingredients_found',
      drafts: localResult.drafts,
      fallbackText: truncateDocText(rawText),
      fileName: file.name,
    };
  }

  if (isPdfFile(file)) {
    if (file.size > MAX_BINARY_BYTES) {
      throw new TtkAiImportError('FILE_TOO_LARGE');
    }
    const pdfData = await preparePdfForAi(file, signal);
    if (pdfData.imageUrls.length > 0) {
      // Scanned PDF -> Vision AI
      const drafts = await executeOpenRouterParse({
        channel: 'vision',
        fileTextContent: `Распознай технологические карты со страниц PDF (${file.name}).`,
        imageUrls: pdfData.imageUrls,
        backupApiKey,
        totalBudgetMs: 30000,
        signal,
      });
      return {
        status: 'success',
        mode: 'vision_ai',
        drafts,
        fileName: file.name,
      };
    }

    if (pdfData.text) {
      const localResult = parseTextLinesLocally(pdfData.text, file.name);
      if (localResult.totalIngredientsFound > 0 && localResult.drafts.length > 0) {
        return {
          status: 'success',
          mode: 'local',
          drafts: localResult.drafts,
          fileName: file.name,
        };
      }
      return {
        status: 'no_ingredients_found',
        drafts: localResult.drafts,
        fallbackText: truncateDocText(pdfData.text),
        fileName: file.name,
      };
    }

    throw new TtkAiImportError('PDF_NO_TEXT', 'В PDF нет текстового слоя');
  }

  if (isImageFile(file) || (file.type || '').toLowerCase().startsWith('image/')) {
    if (file.size > MAX_BINARY_BYTES) {
      throw new TtkAiImportError('FILE_TOO_LARGE');
    }
    const { base64Data, mimeType } = await compressImageToJpegBase64(file, 1280, 0.75);
    const drafts = await executeOpenRouterParse({
      channel: 'vision',
      fileTextContent: `Распознай технологическую карту с изображения (${file.name}) строго по правилам анти-мусорной очистки и JSON-схеме.`,
      imageUrls: [`data:${mimeType};base64,${base64Data}`],
      backupApiKey,
      totalBudgetMs: 30000,
      signal,
    });
    return {
      status: 'success',
      mode: 'vision_ai',
      drafts,
      fileName: file.name,
    };
  }

  throw new TtkAiImportError('UNSUPPORTED_FORMAT');
}

export async function parseTtkFileWithOpenRouter(
  file: File,
  backupApiKey?: string,
  signal?: AbortSignal
): Promise<ImportedTtkDraft[]> {
  const result = await parseTtkFileSmart(file, backupApiKey, signal);
  if (result.status === 'success') {
    return result.drafts;
  }
  return parseTtkTextWithOpenRouterFallback(
    result.fallbackText,
    result.fileName,
    backupApiKey,
    signal
  );
}

export const parseTtkFileWithGemini = parseTtkFileWithOpenRouter;


