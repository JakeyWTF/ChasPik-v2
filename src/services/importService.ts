import * as XLSX from 'xlsx';
import {
  compactPlainDocumentText,
  DECORATIVE_DIVIDER_RE,
  isCleanTextValue,
  isMeaningfulCell,
  stripNoiseEdges,
} from '../lib/ttkDeterministicParser';
import {
  createId,
  makeCatalogKey,
  normalizeItemName,
  normalizeUnit,
  roundDecimal,
} from '../data/revisionDefaults';
import {
  ParsedImportItem,
  RevisionBlankMeta,
  RevisionSourceFormat,
  UNIT_OPTIONS,
  UnitType,
} from '../types/inventory';

type PdfJsModule = typeof import('pdfjs-dist');
let pdfJsModulePromise: Promise<PdfJsModule> | null = null;

function buildPdfWorkerUrls(version: string): string[] {
  const safeVersion = encodeURIComponent(version || '3.11.174');
  const sameOriginUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/pdf-worker.mjs`
      : '/api/pdf-worker.mjs';
  return [
    `https://cdn.jsdelivr.net/npm/pdfjs-dist@${safeVersion}/build/pdf.worker.min.mjs`,
    `https://unpkg.com/pdfjs-dist@${safeVersion}/build/pdf.worker.min.mjs`,
    sameOriginUrl,
  ];
}

async function loadPdfJsWithWorker(urlIndex = 0): Promise<PdfJsModule> {
  if (!pdfJsModulePromise) {
    pdfJsModulePromise = import('pdfjs-dist');
  }
  const pdfjsLib = await pdfJsModulePromise;
  if (typeof window !== 'undefined' && pdfjsLib.GlobalWorkerOptions) {
    const urls = buildPdfWorkerUrls(pdfjsLib.version);
    const chosenUrl = urls[Math.min(urlIndex, urls.length - 1)];
    pdfjsLib.GlobalWorkerOptions.workerSrc = chosenUrl;
  }
  return pdfjsLib;
}

const MAX_BINARY_BYTES = 20 * 1024 * 1024;
const MAX_EXTRACTED_DOC_CHARS = 15000;

export type RevisionImportErrorCode =
  | 'INVALID_API_KEY'
  | 'QUOTA_EXCEEDED'
  | 'TIMEOUT'
  | 'NETWORK_ERROR'
  | 'API_ERROR'
  | 'BAD_RESPONSE'
  | 'EMPTY_RESULT'
  | 'EMPTY_TABLE'
  | 'FILE_READ_FAILED'
  | 'FILE_TOO_LARGE'
  | 'TABLE_PARSE_FAILED'
  | 'PDF_NO_TEXT'
  | 'PDF_PARSE_FAILED'
  | 'UNSUPPORTED_FORMAT'
  | 'ABORTED';

export class RevisionImportError extends Error {
  code: RevisionImportErrorCode;
  detail?: string;

  constructor(code: RevisionImportErrorCode, detail?: string) {
    super(detail || code);
    this.name = 'RevisionImportError';
    this.code = code;
    this.detail = detail;
  }
}

export function mapRevisionImportErrorToText(err: unknown): string {
  if (err instanceof RevisionImportError) {
    switch (err.code) {
      case 'ABORTED':
        return 'Распознавание остановлено пользователем.';
      case 'INVALID_API_KEY':
        return err.detail || 'Серверный ключ распознавания ИИ не настроен или отклонён.';
      case 'QUOTA_EXCEEDED':
        return err.detail || 'Превышен дневной лимит бесплатных моделей ИИ (429). Попробуйте позже.';
      case 'TIMEOUT':
        return err.detail || 'ИИ-модель не успела ответить за 30 секунд. Попробуйте загрузить более чёткий фрагмент.';
      case 'EMPTY_RESULT':
        return 'Не удалось выделить товарные позиции. Проверьте структуру файла или введите список вручную.';
      case 'EMPTY_TABLE':
        return 'Файл таблицы пустой или не содержит данных.';
      case 'FILE_TOO_LARGE':
        return 'Файл слишком большой (максимум 20 МБ). Уменьшите размер и повторите.';
      case 'PDF_NO_TEXT':
        return 'В PDF не найден текстовый слой и не удалось отрендерить страницы.';
      case 'PDF_PARSE_FAILED':
        return err.detail || 'Не удалось прочитать PDF-файл.';
      case 'TABLE_PARSE_FAILED':
        return err.detail || 'Не удалось разобрать таблицу. Сохраните файл в .xlsx или .csv.';
      case 'UNSUPPORTED_FORMAT':
        return 'Неподдерживаемый формат файла. Поддерживаются .xlsx, .xls, .csv, .txt и .pdf.';
      case 'NETWORK_ERROR':
        return err.detail || 'Ошибка сети при обращении к серверу распознавания.';
      case 'API_ERROR':
      case 'BAD_RESPONSE':
        return err.detail || 'Сервер ИИ вернул некорректный ответ. Попробуйте ещё раз.';
      default:
        return err.detail || 'Не удалось выполнить импорт документа.';
    }
  }
  return err instanceof Error ? err.message : 'Ошибка при импорте документа.';
}

export type RevisionSmartParseResult =
  | {
      status: 'success';
      mode: 'local' | 'vision_ai';
      sourceFormat: RevisionSourceFormat;
      blankMeta?: RevisionBlankMeta;
      items: ParsedImportItem[];
      fileName: string;
    }
  | {
      status: 'no_items_found';
      sourceFormat: RevisionSourceFormat;
      blankMeta?: RevisionBlankMeta;
      items: ParsedImportItem[];
      fallbackText: string;
      fileName: string;
    };

const PAGE_NUMBER_LINE_RE =
  /(?:^(?:стр\.?|страница|лист|page)\s*(?:№|#)?\s*\d+(?:\s*(?:из|\/)\s*\d+)?\s*$)|(?:^\s*\d+\s*(?:из|\/)\s*\d+\s*$)/iu;

const HEADER_OR_SUMMARY_RE =
  /^(итого|всего|промежуточный\s+итог|подпись|дата|бланк|ревизия|инвентаризаци\p{L}*|опись|составил|принял|сдал|ответственный|страница|стр\.|лист|документ|организация|предприятие|ведомость|период|утверждаю|согласовано|руководитель|директор|бухгалтер|комиссия|председатель|члены\s+комиссии|адрес|телефон|тел\.|форма\s+(?:по\s+)?(?:окуд|инв))(?=$|[\s:.,№#-])/iu;

const REQUISITE_LINE_RE =
  /(?:^|[\s«"(.,:;№#-])(?:организация|предприятие|ип|ооо|оао|зао|пао|ао|инн|кпп|огрн|огрнип|бик|октмо|окпо|бланк\s+инвентаризац\p{L}*|инвентаризационн\p{L}*\s+опис\p{L}*|сличительн\p{L}*\s+ведомост\p{L}*|сводн\p{L}*\s+ведомост\p{L}*|ведомост\p{L}*|единица\s+измерения|ед\.?\s*изм\.?|наименование|номенклатура|количество|кол-во|материально\s+ответственн\p{L}*|подпись\s+ответственн\p{L}*|м\.\s*п\.|итого\s+(?:по|к|позиц)|всего\s+(?:по|позиц|наименован)|(?:итого|всего)(?=$|[\s»").:,№#-]))(?=$|[\s»").:,№#-])/iu;

const TABLE_HEADER_KEYWORDS = [
  'наименование',
  'наименование товара',
  'название',
  'товар',
  'позиция',
  'номенклатура',
  'ингредиент',
  'продукт',
  'артикул',
  'код',
  'код товара',
  'ед. изм',
  'ед изм',
  'единица измерения',
  'единица',
  'место хранения',
  'склад',
  'зона',
  'комната',
  'факт',
  'остаток',
  'количество',
  'кол-во',
  'отклонение',
  'цена',
  'сумма',
  'итого',
  'всего',
];

const UNIT_REGEX_TOKEN =
  '(шт|штук|штука|штуки|ед|pcs|pc|бут|бутылка|бутылок|бутылки|бт|btl|мл|ml|л|литр|литра|литров|ltr|кг|килограмм|килограмма|килограммов|kg|гр|г|грамм|грамма|граммов|gr|уп|упак|упаковка|упаковок|пач|пачка|кор|коробка|pack)\\.?';

export function inferRevisionUnitFromContext(name: string): UnitType {
  const lower = name.toLowerCase();

  if (
    /(виски|вино|водка|ром|джин|текила|ликер|ликёр|коньяк|бренди|вермут|шампан|пиво|сидр|тоник|кола|швепс|спрайт|фанта|боржоми|нарзан|биттер|апероль|кампари|мартини|бейлис|егермейстер|просекко|абсент|самбука|калуа|трипл\s*сек|кюрасао)/i.test(
      lower
    )
  ) {
    return 'бут';
  }

  if (
    /(сироп|сок|молоко|сливки|морс|фреш|масло\s*олив|масло\s*раст|масло\s*подсолн|уксус|соус\s*соев|вода\s*питьев|лимонад)/i.test(
      lower
    )
  ) {
    return /\b(0[.,]\d+|1|1[.,]5|2|5)\s*л\b/i.test(lower) ? 'бут' : 'л';
  }

  if (
    /(кофе\s*зерн|зерно|чай\s*лист|лимон|лайм|апельсин|грейпфрут|яблок|банан|мята|базилик|ягод|клубник|малин|фрукт|овощ|сыр|творог|масло\s*слив|мука|сахар|соль|перец|спец|мясо|говядин|свинин|куриц|филе|рыб|лосось|форель|кревет|лед\b|лёд\b|пюре|орех|шоколад|какао|круп|рис|греч)/i.test(
      lower
    )
  ) {
    return 'кг';
  }

  if (
    /(салфет|стакан|трубоч|крышк|перчат|пакет|фольг|пленк|плёнк|губк|упаков|короб|зубочист|размешивател|шпажк|контейнер)/i.test(
      lower
    )
  ) {
    return 'уп';
  }

  return 'шт';
}

function tryMatchExplicitUnit(raw: string): UnitType | null {
  const cleaned = raw.trim().toLowerCase().replace(/\.$/, '');
  if (!cleaned || cleaned.length > 16) return null;
  if (!new RegExp(`^${UNIT_REGEX_TOKEN}$`, 'i').test(cleaned)) {
    return null;
  }
  return normalizeUnit(cleaned);
}

function parseExplicitNumber(raw: string): number | null {
  const cleaned = raw
    .trim()
    .replace(/\u00A0/g, '')
    .replace(/\s+/g, '')
    .replace(',', '.');
  if (!cleaned || !/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return null;
  return roundDecimal(num);
}

function stripPageNumberFragments(raw: string): string {
  return String(raw || '')
    .replace(
      /(?:^|\s)(?:стр\.?|страница|лист|page)\s*(?:№|#)?\s*\d+(?:\s*(?:из|\/)\s*\d+)?(?=$|\s|[,;.)])/giu,
      ' '
    )
    .replace(/(?:^|\s)\d+\s+из\s+\d+(?=$|\s|[,;.)])/giu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isPageNumberText(raw: string): boolean {
  const cleaned = stripNoiseEdges(raw).replace(/\s+/g, ' ').trim();
  if (!cleaned) return false;
  if (PAGE_NUMBER_LINE_RE.test(cleaned)) return true;
  if (/^(?:стр\.?|страница|лист|page)\s*(?:№|#)?\s*\d+/iu.test(cleaned)) return true;
  return /^[№#\d\s.,/-]+$/.test(cleaned);
}

function isLikelyHeaderOrSummaryText(raw: string): boolean {
  const cleaned = stripNoiseEdges(raw).toLowerCase().replace(/\s+/g, ' ').trim();
  if (!cleaned || cleaned.length < 2) return true;
  if (DECORATIVE_DIVIDER_RE.test(cleaned)) return true;
  if (isPageNumberText(cleaned)) return true;
  if (HEADER_OR_SUMMARY_RE.test(cleaned)) return true;
  if (REQUISITE_LINE_RE.test(cleaned) && cleaned.length < 120) return true;

  const matched = TABLE_HEADER_KEYWORDS.filter(
    (kw) => cleaned === kw || cleaned.startsWith(`${kw} `) || cleaned.endsWith(` ${kw}`)
  );
  if (matched.length > 0 && cleaned.length < 64) return true;
  if (matched.length >= 2) return true;
  return false;
}

export function sanitizeExportItemName(raw: string): string | null {
  const cleaned = stripNoiseEdges(stripPageNumberFragments(raw))
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned.length < 2) return null;
  const lower = cleaned.toLowerCase();
  if (DECORATIVE_DIVIDER_RE.test(lower)) return null;
  if (isPageNumberText(lower)) return null;
  if (HEADER_OR_SUMMARY_RE.test(lower)) return null;
  if (REQUISITE_LINE_RE.test(lower) && lower.length < 120) return null;
  return normalizeItemName(cleaned);
}

export function extractBlankMetaFromText(
  text: string,
  items?: ParsedImportItem[]
): RevisionBlankMeta {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let organization: string | undefined;
  let warehouse: string | undefined;
  let docTitle: string | undefined;
  let docDate: string | undefined;
  let hasCodeColumn = false;
  let hasBarcodeColumn = false;
  let hasNotesColumn = false;
  let hasInventoryBlankSignature = false;

  for (const rawLine of lines.slice(0, 90)) {
    const cleanLine = stripPageNumberFragments(rawLine)
      .replace(/\s*\|\s*/g, ' | ')
      .trim();
    if (!cleanLine) continue;

    if (!organization) {
      const orgMatch = cleanLine.match(/^организация\s*[:|]?\s*(.+)$/iu);
      if (orgMatch) {
        const val = orgMatch[1].replace(/\|/g, ' ').replace(/\s+/g, ' ').trim();
        if (val && !/^(?:бланк|на\s+дату|склад)/iu.test(val)) {
          organization = val;
          hasInventoryBlankSignature = true;
        }
      }
    }

    if (!warehouse) {
      const whMatch = cleanLine.match(/(?:^|\|\s*)склад\s*[:|]?\s*(.+)$/iu);
      if (whMatch) {
        const val = whMatch[1].replace(/\|/g, ' ').replace(/\s+/g, ' ').trim();
        if (val && !/^(?:товар|код|штрихкод|наименование)/iu.test(val)) {
          warehouse = val;
          hasInventoryBlankSignature = true;
        }
      }
    }

    if (!docDate) {
      const dateMatch = cleanLine.match(/на\s+дату\s*[:|]?\s*(\d{2}\.\d{2}\.\d{4})/iu);
      if (dateMatch) {
        docDate = dateMatch[1];
        hasInventoryBlankSignature = true;
      }
    }

    if (!docTitle) {
      const titleMatch = cleanLine.match(
        /(бланк\s+инвентаризац\p{L}*|инвентаризационн\p{L}*\s+опис\p{L}*|сличительн\p{L}*\s+ведомост\p{L}*)/iu
      );
      if (titleMatch) {
        const rawTitle = titleMatch[1].trim();
        docTitle = rawTitle.charAt(0).toUpperCase() + rawTitle.slice(1);
        hasInventoryBlankSignature = true;
      }
    }

    if (/(?:^|[\s|])(?:код|артикул)(?=$|[\s|])/iu.test(cleanLine)) {
      hasCodeColumn = true;
    }
    if (/штрихкод/iu.test(cleanLine)) {
      hasBarcodeColumn = true;
      hasInventoryBlankSignature = true;
    }
    if (/отметк|остаток\s+фактический/iu.test(cleanLine)) {
      hasNotesColumn = true;
      hasInventoryBlankSignature = true;
    }
  }

  const hasItemCodes = Boolean(items?.some((i) => Boolean(i.code)));
  const hasItemBarcodes = Boolean(items?.some((i) => Boolean(i.barcode)));
  if (hasItemCodes) hasCodeColumn = true;
  if (hasItemBarcodes) hasBarcodeColumn = true;

  const isInventoryBlank =
    hasInventoryBlankSignature ||
    (hasCodeColumn && (hasItemCodes || hasBarcodeColumn || hasNotesColumn));

  return {
    layout: isInventoryBlank ? 'inventory_blank' : 'standard',
    ...(docTitle ? { docTitle } : {}),
    ...(organization ? { organization } : {}),
    ...(warehouse ? { warehouse } : {}),
    ...(docDate ? { docDate } : {}),
    ...(hasCodeColumn ? { hasCodeColumn } : {}),
    ...(hasBarcodeColumn ? { hasBarcodeColumn } : {}),
    ...(hasNotesColumn ? { hasNotesColumn } : {}),
  };
}

function findMatchingKnownZone(
  candidate: string,
  knownZones: string[],
  allowHeuristic = true
): string | undefined {
  const trimmed = stripNoiseEdges(stripPageNumberFragments(candidate));
  if (!trimmed || trimmed.length > 48 || isLikelyHeaderOrSummaryText(trimmed)) return undefined;
  const lower = trimmed.toLowerCase();

  const exact = knownZones.find((z) => z.toLowerCase() === lower);
  if (exact) return exact;

  const partial = knownZones.find(
    (z) =>
      (lower.length >= 4 && z.toLowerCase().includes(lower)) ||
      (z.length >= 4 && lower.includes(z.toLowerCase()))
  );
  if (partial) return partial;

  if (
    allowHeuristic &&
    /(склад|холод|мороз|бар|комнат|цех|витрин|бэк|кухн|зал|полк|мороз)/i.test(lower) &&
    !/^(сок|сироп|вода|сахар|соль|молоко|сыр|мясо)\b/i.test(lower)
  ) {
    return trimmed;
  }
  return undefined;
}

function normalizeCleanSkuCode(rawCode?: string): string | undefined {
  if (typeof rawCode !== 'string') return undefined;
  const cleaned = stripNoiseEdges(rawCode)
    .replace(/^(?:арт\.?|артикул|код|sku|№)\s*[:#-]?\s*/iu, '')
    .replace(/\s+/g, '')
    .trim();
  if (!cleaned || cleaned.length > 28) return undefined;
  return cleaned;
}

function extractSkuCodeFromStandaloneCell(
  cell: string,
  allowShortAlnumOrFourDigits: boolean
): string | null {
  const trimmed = stripNoiseEdges(cell).replace(/\s+/g, ' ').trim();
  if (!trimmed) return null;

  const prefixed = trimmed.match(
    /^(?:арт\.?|артикул|код|sku)\s*[:#-]?\s*([A-Za-zА-ЯЁа-яё0-9][A-Za-zА-ЯЁа-яё0-9._/-]{0,24})$/iu
  );
  if (prefixed) {
    return normalizeCleanSkuCode(prefixed[1]) ?? null;
  }

  const compact = trimmed.replace(/\s+/g, '');
  if (/^0\d{2,14}$/.test(compact) || /^\d{5,14}$/.test(compact)) {
    return compact;
  }

  if (/^[A-ZА-ЯЁ]{1,4}[-_/.]\d{2,10}$/u.test(compact)) {
    return compact;
  }

  if (allowShortAlnumOrFourDigits && /^\d{4}$/.test(compact)) {
    return compact;
  }

  return null;
}

function extractCodeAndCleanName(
  rawName: string,
  explicitCode?: string
): { name: string; code?: string } {
  let working = stripNoiseEdges(stripPageNumberFragments(rawName))
    .replace(/\s+/g, ' ')
    .trim();

  let code = normalizeCleanSkuCode(explicitCode);

  const prefixedCodeMatch = working.match(
    /^(?:арт\.?|артикул|код|sku|№)\s*[:#-]?\s*([A-Za-zА-ЯЁа-яё0-9][A-Za-zА-ЯЁа-яё0-9._/-]{0,24})\s*[-–—:.)]?\s+(.+)$/iu
  );
  if (prefixedCodeMatch) {
    const candidateCode = prefixedCodeMatch[1].trim();
    const restName = prefixedCodeMatch[2].trim();
    if (restName.length >= 2) {
      if (
        !code &&
        (candidateCode.length >= 4 || /^0\d+/.test(candidateCode) || /[A-Za-zА-ЯЁа-яё]/.test(candidateCode))
      ) {
        code = normalizeCleanSkuCode(candidateCode);
      }
      working = restName;
    }
  } else {
    const leadingSkuMatch = working.match(
      /^(\d{4,14}|0\d{2,12}|[A-ZА-ЯЁ]{1,4}[-_/.]\d{2,10})\s*[-–—:.)]?\s+([А-ЯЁA-Za-z«"].+)$/u
    );
    if (leadingSkuMatch) {
      if (!code) {
        code = normalizeCleanSkuCode(leadingSkuMatch[1]);
      }
      working = leadingSkuMatch[2].trim();
    } else {
      working = working
        .replace(/^№\s*\d+\s*/i, '')
        .replace(/^\d{1,3}[.)]\s+/, '')
        .trim();
    }
  }

  working = stripNoiseEdges(stripPageNumberFragments(working))
    .replace(/\s+/g, ' ')
    .trim();

  const normalizedName = normalizeItemName(working);
  return code ? { name: normalizedName, code } : { name: normalizedName };
}

function parseCellsRow(cells: string[], knownZones: string[]): ParsedImportItem | null {
  const cleaned = cells
    .map((c) => stripPageNumberFragments(isMeaningfulCell(c).replace(/\n+/g, ' ').trim()))
    .filter((c) => c.length > 0);
  if (cleaned.length === 0) return null;

  // Strip leading 1..3 digit row index (e.g. "1", "12.", "№ 3") without treating it as SKU code
  if (cleaned.length > 1 && /^(№\s*)?\d{1,3}\.?$/.test(cleaned[0])) {
    cleaned.shift();
  }
  if (cleaned.length === 0) return null;

  const joined = cleaned.join(' ');
  if (isLikelyHeaderOrSummaryText(joined)) {
    return null;
  }

  let explicitUnit: UnitType | null = null;
  let zoneName: string | undefined;
  let explicitQty: number | undefined;
  let extractedCode: string | undefined;
  let extractedBarcode: string | undefined;
  const textCandidates: string[] = [];

  for (let i = 0; i < cleaned.length; i++) {
    const cell = cleaned[i];
    if (isPageNumberText(cell)) {
      if (i === 0 || textCandidates.length === 0) {
        const leadingCode = extractSkuCodeFromStandaloneCell(cell, cleaned.length >= 2);
        if (leadingCode) {
          if (!extractedCode) {
            extractedCode = leadingCode;
          } else if (!extractedBarcode && /^\d{8,14}$/.test(leadingCode)) {
            extractedBarcode = leadingCode;
          }
        }
      }
      continue;
    }

    const skuCandidate = extractSkuCodeFromStandaloneCell(
      cell,
      textCandidates.length === 0 && cleaned.length >= 2
    );
    if (skuCandidate) {
      if (!extractedCode) {
        extractedCode = skuCandidate;
      } else if (!extractedBarcode && /^\d{8,14}$/.test(skuCandidate)) {
        extractedBarcode = skuCandidate;
      }
      continue;
    }

    const matchedUnit: UnitType | null = explicitUnit === null ? tryMatchExplicitUnit(cell) : null;
    if (matchedUnit) {
      explicitUnit = matchedUnit;
      continue;
    }

    const numVal = parseExplicitNumber(cell);
    if (numVal !== null) {
      // Only treat compact numbers (<100000 and not 5+ digit barcodes) as quantity
      if (numVal < 100000 && !/^\d{5,}$/.test(cell.replace(/\s+/g, ''))) {
        if (explicitQty === undefined) {
          explicitQty = numVal;
        }
      }
      continue;
    }

    textCandidates.push(cell);
  }

  if (textCandidates.length === 0) return null;

  let rawName = '';
  if (textCandidates.length === 1) {
    rawName = textCandidates[0];
  } else {
    const firstAsZone = findMatchingKnownZone(textCandidates[0], knownZones, true);
    const lastAsZone = findMatchingKnownZone(
      textCandidates[textCandidates.length - 1],
      knownZones,
      true
    );

    if (firstAsZone && textCandidates.length >= 2) {
      zoneName = firstAsZone;
      rawName = textCandidates.slice(1).join(' ');
    } else if (lastAsZone && textCandidates.length >= 2) {
      zoneName = lastAsZone;
      rawName = textCandidates.slice(0, -1).join(' ');
    } else {
      rawName = textCandidates[0];
      const secondZone = findMatchingKnownZone(textCandidates[1], knownZones, true);
      if (secondZone) {
        zoneName = secondZone;
      }
    }
  }

  // Extract trailing "<qty> <unit>" or "<unit>" only when separated from product volume like "Ром 1л"
  if (!explicitUnit) {
    const trailingQtyUnit = rawName.match(
      new RegExp(`(?:,|;|\\s[-—]\\s|\\s)\\s*(\\d+(?:[.,]\\d+)?)\\s*${UNIT_REGEX_TOKEN}$`, 'i')
    );
    if (trailingQtyUnit) {
      const qtyCandidate = parseExplicitNumber(trailingQtyUnit[1]);
      const unitCandidate = tryMatchExplicitUnit(trailingQtyUnit[2]);
      const prefix = rawName.slice(0, trailingQtyUnit.index ?? rawName.length).trim();
      const looksLikeBottleSize =
        unitCandidate === 'л' || unitCandidate === 'мл' || unitCandidate === 'г'
          ? qtyCandidate !== null && [0.25, 0.33, 0.5, 0.7, 0.75, 1, 1.5, 2, 5, 250, 330, 500, 700, 750, 1000].includes(qtyCandidate)
          : false;

      if (prefix && unitCandidate && !looksLikeBottleSize) {
        explicitUnit = unitCandidate;
        if (qtyCandidate !== null && explicitQty === undefined) {
          explicitQty = qtyCandidate;
        }
        rawName = prefix;
      }
    }
  }

  if (!explicitUnit) {
    const trailingUnitOnly = rawName.match(
      new RegExp(`(?:,|;|\\(|\\s[-—]\\s|\\s)\\s*${UNIT_REGEX_TOKEN}\\)?$`, 'i')
    );
    if (trailingUnitOnly) {
      const candidateUnit = tryMatchExplicitUnit(trailingUnitOnly[1]);
      const before = rawName.slice(0, trailingUnitOnly.index ?? rawName.length);
      if (candidateUnit && before.trim() && !/\d\s*$/.test(before)) {
        explicitUnit = candidateUnit;
        rawName = before.trim();
      }
    }
  }

  const { name, code } = extractCodeAndCleanName(rawName, extractedCode);
  if (!name || !isCleanTextValue(name) || isLikelyHeaderOrSummaryText(name)) {
    return null;
  }

  const finalUnit = explicitUnit ?? inferRevisionUnitFromContext(name);

  const item: ParsedImportItem = {
    tempId: createId('imp'),
    name,
    unit: finalUnit,
    selected: true,
  };
  if (code) item.code = code;
  if (extractedBarcode) item.barcode = extractedBarcode;
  if (zoneName) item.zoneName = zoneName;
  if (explicitQty !== undefined && explicitQty > 0) {
    item.actualQty = explicitQty;
  }

  return item;
}

export function deduplicateImportedItems(items: ParsedImportItem[]): ParsedImportItem[] {
  const resultMap = new Map<string, ParsedImportItem>();
  const unzonedFallback = new Map<string, ParsedImportItem>();
  const zonedKeys = new Set<string>();

  for (const raw of items) {
    const { name: cleanName, code } = extractCodeAndCleanName(raw.name, raw.code);
    if (!cleanName || !isCleanTextValue(cleanName) || isLikelyHeaderOrSummaryText(cleanName)) {
      continue;
    }
    const cleanBarcode =
      typeof raw.barcode === 'string' && raw.barcode.trim()
        ? raw.barcode.trim().slice(0, 32)
        : undefined;
    const unit = raw.unit && (UNIT_OPTIONS as readonly string[]).includes(raw.unit)
      ? raw.unit
      : inferRevisionUnitFromContext(cleanName);
    const catalogKey = makeCatalogKey(cleanName, unit);
    const cleanZone = raw.zoneName ? normalizeItemName(raw.zoneName) : undefined;
    const qty =
      typeof raw.actualQty === 'number' && Number.isFinite(raw.actualQty) && raw.actualQty > 0
        ? roundDecimal(raw.actualQty)
        : undefined;

    if (cleanZone) {
      zonedKeys.add(catalogKey);
      const compositeKey = `${catalogKey}::${cleanZone.toLowerCase()}`;
      const existing = resultMap.get(compositeKey);
      if (!existing) {
        const entry: ParsedImportItem = {
          ...raw,
          name: cleanName,
          unit,
          zoneName: cleanZone,
          actualQty: qty,
        };
        if (code) entry.code = code;
        else delete entry.code;
        if (cleanBarcode) entry.barcode = cleanBarcode;
        else delete entry.barcode;
        resultMap.set(compositeKey, entry);
      } else {
        resultMap.set(compositeKey, {
          ...existing,
          code: existing.code || code,
          barcode: existing.barcode || cleanBarcode,
          actualQty:
            qty !== undefined ? roundDecimal((existing.actualQty ?? 0) + qty) : existing.actualQty,
        });
      }
    } else {
      const existingUnzoned = unzonedFallback.get(catalogKey);
      if (!existingUnzoned) {
        const entry: ParsedImportItem = {
          ...raw,
          name: cleanName,
          unit,
          zoneName: undefined,
          actualQty: qty,
        };
        if (code) entry.code = code;
        else delete entry.code;
        if (cleanBarcode) entry.barcode = cleanBarcode;
        else delete entry.barcode;
        unzonedFallback.set(catalogKey, entry);
      } else {
        unzonedFallback.set(catalogKey, {
          ...existingUnzoned,
          code: existingUnzoned.code || code,
          barcode: existingUnzoned.barcode || cleanBarcode,
          actualQty:
            qty !== undefined
              ? roundDecimal((existingUnzoned.actualQty ?? 0) + qty)
              : existingUnzoned.actualQty,
        });
      }
    }
  }

  const combined: ParsedImportItem[] = [...resultMap.values()];
  for (const [catalogKey, item] of unzonedFallback.entries()) {
    // Drop unzoned 0-qty duplicate if zoned entry for same item already exists
    if (zonedKeys.has(catalogKey) && (item.actualQty === undefined || item.actualQty === 0)) {
      continue;
    }
    combined.push(item);
  }

  return combined;
}

export function parsePlainTextLines(text: string, knownZones: string[]): ParsedImportItem[] {
  const compacted = compactPlainDocumentText(text);
  if (!compacted) return [];

  const lines = compacted.split(/\r?\n/);
  const result: ParsedImportItem[] = [];
  let activeSectionZone: string | undefined;
  let prevWasDelimitedTableItem = false;

  for (const rawLine of lines) {
    let line = stripPageNumberFragments(rawLine.trim());
    if (!line || DECORATIVE_DIVIDER_RE.test(line)) continue;
    if (isLikelyHeaderOrSummaryText(line.replace(/\|/g, ' '))) {
      prevWasDelimitedTableItem = false;
      continue;
    }

    // Handle standalone wrapped unit line in PDF tables (e.g. vertically centered "кг" after "00102 | Грибы ...")
    if (prevWasDelimitedTableItem && result.length > 0 && !line.includes('|') && !line.includes('\t')) {
      const standaloneUnit = tryMatchExplicitUnit(line);
      if (standaloneUnit) {
        result[result.length - 1].unit = standaloneUnit;
        continue;
      }
    }

    // Detect standalone section zone header (e.g. "=== Склад 1 ===" or "Холодильник 1:")
    const sectionMatch = line.match(/^(?:[-=*#]+\s*)?([А-ЯЁA-Z0-9\s/.-]+?)(?:\s*[-=*#]+)?[:]?$/i);
    if (sectionMatch && !line.includes('\t') && !line.includes(';') && !line.includes('|')) {
      const possibleZone = findMatchingKnownZone(sectionMatch[1], knownZones, true);
      if (possibleZone && sectionMatch[1].trim().length <= 42) {
        activeSectionZone = possibleZone;
        prevWasDelimitedTableItem = false;
        continue;
      }
    }

    line = line.replace(/^\d{1,3}[.)]\s+/, '').replace(/^[-•*]\s+/, '').trim();
    if (!line || DECORATIVE_DIVIDER_RE.test(line) || isLikelyHeaderOrSummaryText(line.replace(/\|/g, ' '))) {
      prevWasDelimitedTableItem = false;
      continue;
    }

    const hasTableDelimiter = line.includes('\t') || line.includes(';') || line.includes('|');

    // Merge short wrapped PDF continuation lines (e.g. "п/ф", "ПРОРАБОТКА ПФ") into previous table item
    if (
      prevWasDelimitedTableItem &&
      result.length > 0 &&
      !hasTableDelimiter &&
      !/^\d/.test(line) &&
      line.length <= 28 &&
      (/^(?:п\/?ф|пф|проработка\s+п\/?ф|с\/?м|зам\.?)$/iu.test(line) ||
        /^[а-яё]/u.test(line))
    ) {
      const prev = result[result.length - 1];
      prev.name = normalizeItemName(`${prev.name} ${line}`);
      continue;
    }

    let cells: string[];
    if (line.includes('\t')) {
      cells = line.split('\t');
    } else if (line.includes(';')) {
      cells = line.split(';');
    } else if (line.includes('|')) {
      cells = line.split('|');
    } else if (/\s+[—–-]\s+/.test(line)) {
      cells = line.split(/\s+[—–-]\s+/);
    } else if (line.includes(',')) {
      const commaParts = line.split(/,\s+/);
      cells = commaParts.length > 1 ? commaParts : [line];
    } else {
      cells = [line];
    }

    const parsed = parseCellsRow(cells, knownZones);
    if (parsed) {
      if (
        prevWasDelimitedTableItem &&
        result.length > 0 &&
        !parsed.code &&
        result[result.length - 1].code &&
        parsed.name.length <= 24 &&
        /^(?:п\/?ф|пф|проработка)/iu.test(parsed.name)
      ) {
        const prev = result[result.length - 1];
        prev.name = normalizeItemName(`${prev.name} ${parsed.name}`);
        prev.unit = parsed.unit;
        continue;
      }

      if (!parsed.zoneName && activeSectionZone) {
        parsed.zoneName = activeSectionZone;
      }
      result.push(parsed);
      prevWasDelimitedTableItem = hasTableDelimiter && Boolean(parsed.code || cells.length >= 2);
    } else {
      prevWasDelimitedTableItem = false;
    }
  }

  return deduplicateImportedItems(result);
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

function isPdfFile(file: File): boolean {
  const ext = getFileExtension(file.name);
  const mime = (file.type || '').toLowerCase();
  return ext === 'pdf' || mime === 'application/pdf';
}

export function detectRevisionSourceFormatFromFile(file: File): RevisionSourceFormat {
  if (isPdfFile(file)) return 'pdf';
  if (isSpreadsheetFile(file)) return 'excel';
  return 'manual';
}

function isTextDocumentFile(file: File): boolean {
  const ext = getFileExtension(file.name);
  if (['txt', 'text', 'md'].includes(ext)) return true;
  const mime = (file.type || '').toLowerCase();
  return mime === 'text/plain' || mime === 'text/markdown';
}

function decodeTextBytesWithEncodingFallback(rawBytes: Uint8Array): string {
  let bytes = rawBytes;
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
      // Keep UTF-8 output
    }
  }
  return text;
}

function truncateDocText(text: string): string {
  const clean = text.trim();
  if (clean.length <= MAX_EXTRACTED_DOC_CHARS) return clean;
  return `${clean.slice(0, MAX_EXTRACTED_DOC_CHARS)}\n[обрезано]`;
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
  const text = decodeTextBytesWithEncodingFallback(bytes);
  const lines = text.split(/\r?\n/);
  const sample = lines.slice(0, 12).join('\n');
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
    if (!trimmed) continue;
    const cleanedCells = splitDelimitedLine(trimmed, delimiter).map((c) => isMeaningfulCell(c));
    let lastNonEmpty = cleanedCells.length - 1;
    while (lastNonEmpty >= 0 && !cleanedCells[lastNonEmpty]) {
      lastNonEmpty--;
    }
    if (lastNonEmpty < 0) continue;
    const alignedRow = cleanedCells.slice(0, lastNonEmpty + 1);
    const nonEmptyCells = alignedRow.filter((c) => c.length > 0);
    rows.push(alignedRow);
    compactLines.push(nonEmptyCells.join(' | '));
  }

  if (compactLines.length === 0) {
    throw new RevisionImportError('EMPTY_TABLE');
  }

  const cleanName = filename.replace(/\.[^/.]+$/, '').trim() || 'Данные';
  return {
    sheets: [{ name: cleanName, rows }],
    compactText: `Лист ${cleanName}:\n${compactLines.join('\n')}`,
  };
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
    } catch {
      // ignore invalid key
    }
  }

  if (cellCount === 0) {
    return { rows: [], compactText: '', cellCount: 0 };
  }

  // Recover broken/missing !ref ranges just like TTK parser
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
    if (!Array.isArray(row)) continue;
    const cleanedCells = row.map((v) => isMeaningfulCell(v));
    let lastNonEmpty = cleanedCells.length - 1;
    while (lastNonEmpty >= 0 && !cleanedCells[lastNonEmpty]) {
      lastNonEmpty--;
    }
    if (lastNonEmpty < 0) continue;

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

async function extractRevisionSpreadsheetSheets(
  file: File
): Promise<{ sheets: { name: string; rows: string[][] }[]; compactText: string }> {
  const ext = getFileExtension(file.name);
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  if (bytes.length === 0) {
    throw new RevisionImportError('EMPTY_TABLE');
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
      const text = decodeTextBytesWithEncodingFallback(bytes);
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
      throw new RevisionImportError(
        'TABLE_PARSE_FAILED',
        readErr?.message || 'Не удалось открыть файл таблицы'
      );
    }
  }

  if (!workbook || !workbook.SheetNames || workbook.SheetNames.length === 0) {
    throw new RevisionImportError('EMPTY_TABLE');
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
    throw new RevisionImportError('EMPTY_TABLE');
  }

  return {
    sheets,
    compactText: truncateDocText(sheetBlocks.join('\n\n')),
  };
}

function parseSpreadsheetSheetsLocally(
  sheets: { name: string; rows: string[][] }[],
  knownZones: string[]
): ParsedImportItem[] {
  const results: ParsedImportItem[] = [];

  for (const sheet of sheets) {
    const rows = sheet.rows;
    if (!rows || rows.length === 0) continue;

    // Optional sheet name -> zone matching ONLY if sheet name is explicitly one of knownZones
    const sheetKnownZone = findMatchingKnownZone(sheet.name, knownZones, false);

    let nameCol = -1;
    let codeCol = -1;
    let barcodeCol = -1;
    let unitCol = -1;
    let zoneCol = -1;
    let factCol = -1;
    let headerRowIdx = -1;

    for (let r = 0; r < Math.min(rows.length, 15); r++) {
      const row = rows[r];
      if (!Array.isArray(row)) continue;
      const lowerCells = row.map((c) => String(c ?? '').trim().toLowerCase());
      const foundName = lowerCells.findIndex((c) =>
        ['наименование', 'название', 'товар', 'позиция', 'номенклатура', 'ингредиент', 'продукт'].some(
          (k) => c.includes(k)
        )
      );
      if (foundName >= 0) {
        // Skip super-header row like "Товар" if the very next row has the actual "Наименование" sub-header
        const nextRow = rows[r + 1];
        if (
          lowerCells[foundName] === 'товар' &&
          Array.isArray(nextRow) &&
          nextRow.some((nc) => String(nc ?? '').toLowerCase().includes('наименование'))
        ) {
          continue;
        }
        headerRowIdx = r;
        nameCol = foundName;
        codeCol = lowerCells.findIndex(
          (c, idx) =>
            idx !== nameCol &&
            (c.includes('артикул') ||
              c === 'код' ||
              c.startsWith('код ') ||
              c.includes('код товар') ||
              c.includes('sku'))
        );
        barcodeCol = lowerCells.findIndex(
          (c, idx) =>
            idx !== nameCol &&
            idx !== codeCol &&
            (c.includes('штрихкод') || c.includes('barcode') || c.includes('ean'))
        );
        unitCol = lowerCells.findIndex(
          (c, idx) => idx !== nameCol && (c.includes('ед') || c.includes('изм'))
        );
        zoneCol = lowerCells.findIndex(
          (c, idx) =>
            idx !== nameCol &&
            (c.includes('место') || c.includes('зона') || c.includes('склад') || c.includes('комнат'))
        );
        factCol = lowerCells.findIndex(
          (c, idx) =>
            idx !== nameCol &&
            (c.includes('факт') ||
              c.includes('остат') ||
              c.includes('кол-во') ||
              c.includes('количеств') ||
              c === 'qty' ||
              c === 'fact')
        );
        break;
      }
    }

    const startRow = headerRowIdx >= 0 ? headerRowIdx + 1 : 0;
    let activeSectionZone: string | undefined = sheetKnownZone;

    for (let r = startRow; r < rows.length; r++) {
      const stringCells = rows[r].map((c) => String(c ?? '').replace(/\n+/g, ' ').trim());
      if (stringCells.every((c) => !c)) continue;

      if (headerRowIdx >= 0 && nameCol >= 0) {
        if (isLikelyHeaderOrSummaryText(stringCells.join(' '))) {
          continue;
        }
        const rawNameCell = stringCells[nameCol] ?? '';

        // Check if single-column or section divider inside table marks a known storage zone
        const nonEmptyCount = stringCells.filter(Boolean).length;
        if (nonEmptyCount === 1 && rawNameCell) {
          const sectionZone = findMatchingKnownZone(rawNameCell, knownZones, true);
          if (sectionZone) {
            activeSectionZone = sectionZone;
            continue;
          }
        }

        const rawCodeCell = codeCol >= 0 ? stringCells[codeCol] ?? '' : '';
        const rawBarcodeCell = barcodeCol >= 0 ? stringCells[barcodeCol] ?? '' : '';
        const { name: cleanName, code } = extractCodeAndCleanName(rawNameCell, rawCodeCell);
        if (!cleanName || !isCleanTextValue(cleanName) || isLikelyHeaderOrSummaryText(cleanName)) {
          continue;
        }

        const rawUnit = unitCol >= 0 ? stringCells[unitCol] ?? '' : '';
        const explicitUnit = tryMatchExplicitUnit(rawUnit);
        const unit = explicitUnit ?? inferRevisionUnitFromContext(cleanName);

        const rawZone = zoneCol >= 0 ? stringCells[zoneCol] ?? '' : '';
        const matchedZone = rawZone
          ? findMatchingKnownZone(rawZone, knownZones, true) || normalizeItemName(rawZone)
          : activeSectionZone;

        const rawFact = factCol >= 0 ? stringCells[factCol] ?? '' : '';
        const parsedFact = rawFact ? parseExplicitNumber(rawFact) : null;

        const item: ParsedImportItem = {
          tempId: createId('imp'),
          name: cleanName,
          unit,
          selected: true,
        };
        if (code) item.code = code;
        if (rawBarcodeCell.trim()) item.barcode = rawBarcodeCell.trim().slice(0, 32);
        if (matchedZone) item.zoneName = matchedZone;
        if (parsedFact !== null && parsedFact > 0) item.actualQty = parsedFact;

        results.push(item);
      } else {
        const nonEmpty = stringCells.filter(Boolean);
        if (nonEmpty.length === 1) {
          const sectionZone = findMatchingKnownZone(nonEmpty[0], knownZones, true);
          if (sectionZone) {
            activeSectionZone = sectionZone;
            continue;
          }
        }
        const parsed = parseCellsRow(stringCells, knownZones);
        if (parsed) {
          if (!parsed.zoneName && activeSectionZone) {
            parsed.zoneName = activeSectionZone;
          }
          results.push(parsed);
        }
      }
    }
  }

  return deduplicateImportedItems(results);
}

function reconstructPdfLines(items: any[]): string {
  const validItems = items
    .filter((item) => item && typeof item === 'object' && 'str' in item)
    .map((item) => {
      const hasTransform = Array.isArray(item.transform) && item.transform.length >= 6;
      return {
        str: String(item.str || ''),
        x: hasTransform ? Number(item.transform[4]) : 0,
        y: hasTransform ? Number(item.transform[5]) : 0,
        width: typeof item.width === 'number' ? item.width : 0,
        hasTransform,
      };
    });

  // Sort by visual reading order: top-to-bottom (Y desc within 3.5pt bands), then left-to-right (X asc)
  if (validItems.every((i) => i.hasTransform)) {
    validItems.sort((a, b) => {
      if (Math.abs(a.y - b.y) > 3.5) {
        return b.y - a.y;
      }
      return a.x - b.x;
    });
  }

  const lines: string[] = [];
  let currentLine = '';
  let lastY: number | null = null;
  let lastEndX: number | null = null;

  for (const item of validItems) {
    const str = item.str;
    if (lastY !== null && Math.abs(item.y - lastY) > 3.5 && currentLine.trim()) {
      lines.push(currentLine.trim());
      currentLine = '';
      lastEndX = null;
    }

    if (str.trim() || currentLine) {
      if (currentLine) {
        if (lastEndX !== null && item.x - lastEndX > 16) {
          currentLine += ' | ';
        } else if (!currentLine.endsWith(' ') && !str.startsWith(' ')) {
          currentLine += ' ';
        }
      }
      currentLine += str;
      lastEndX = item.x + item.width;
    }

    lastY = item.y;
  }

  if (currentLine.trim()) {
    lines.push(currentLine.trim());
  }

  return compactPlainDocumentText(lines.join('\n'));
}

async function openPdfDocumentLazily(bytes: Uint8Array) {
  let lastWorkerErr: unknown = null;

  // Attempt 1: same-origin /api/pdf-worker.mjs Web Worker (no cross-origin blob wrapper)
  try {
    const pdfjsLib = await loadPdfJsWithWorker(0);
    const loadingTask = pdfjsLib.getDocument({ data: bytes.slice() });
    return await loadingTask.promise;
  } catch (err: any) {
    lastWorkerErr = err;
    const msg = String(err?.message || '');
    const isWorkerSetupError =
      /worker|dynamically imported module|failed to fetch|import/i.test(msg);
    if (!isWorkerSetupError) {
      throw err;
    }
  }

  // Attempt 2: in-process main-thread worker via same-origin module (bypasses Worker instantiation completely)
  try {
    const pdfjsLib = await loadPdfJsWithWorker(0);
    if (typeof window !== 'undefined' && !(globalThis as any).pdfjsWorker?.WorkerMessageHandler) {
      const sameOriginUrl = `${window.location.origin}/api/pdf-worker.mjs`;
      const workerMod = await import(/* @vite-ignore */ sameOriginUrl);
      if (workerMod?.WorkerMessageHandler) {
        (globalThis as any).pdfjsWorker = workerMod;
      }
    }
    const loadingTask = pdfjsLib.getDocument({ data: bytes.slice() });
    return await loadingTask.promise;
  } catch (err2: any) {
    lastWorkerErr = err2;
  }

  // Attempt 3: CDN fallbacks
  for (let urlIdx = 1; urlIdx <= 2; urlIdx++) {
    try {
      const pdfjsLib = await loadPdfJsWithWorker(urlIdx);
      const loadingTask = pdfjsLib.getDocument({ data: bytes.slice() });
      return await loadingTask.promise;
    } catch (err3: any) {
      lastWorkerErr = err3;
    }
  }

  throw lastWorkerErr;
}

async function preparePdfForRevision(
  file: File,
  signal?: AbortSignal
): Promise<{ text: string; imageUrls: string[] }> {
  let pdf: any = null;
  try {
    const arrayBuffer = await file.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    pdf = await openPdfDocumentLazily(bytes);

    const numPages = pdf.numPages;
    if (!numPages || numPages < 1) {
      throw new RevisionImportError('PDF_NO_TEXT');
    }

    const pageBlocks: string[] = [];
    let textPageErrors = 0;
    for (let i = 1; i <= numPages; i++) {
      if (signal?.aborted) throw new RevisionImportError('ABORTED');
      try {
        const page = await pdf.getPage(i);
        const textContent = await page.getTextContent();
        const pageText = reconstructPdfLines(textContent.items as any[]);
        if (pageText) {
          pageBlocks.push(pageText);
        }
      } catch (pageErr) {
        textPageErrors++;
        console.warn(`PDF text extraction skipped on page ${i}:`, pageErr);
      }
    }

    const cleanFullText = pageBlocks.join('\n').trim();
    if (cleanFullText.length >= 40) {
      return { text: cleanFullText, imageUrls: [] };
    }

    // Scanned PDF (<40 chars text): render up to 3 pages as compressed JPEG 1280px 75%
    const imageUrls: string[] = [];
    const pagesToRender = Math.min(numPages, 3);
    let renderPageErrors = 0;
    for (let i = 1; i <= pagesToRender; i++) {
      if (signal?.aborted) throw new RevisionImportError('ABORTED');
      try {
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
      } catch (renderErr) {
        renderPageErrors++;
        console.warn(`PDF page render skipped on page ${i}:`, renderErr);
      }
    }

    if (imageUrls.length === 0) {
      if (textPageErrors === numPages && renderPageErrors === pagesToRender) {
        throw new RevisionImportError('PDF_PARSE_FAILED', 'Не удалось прочитать страницы PDF-документа.');
      }
      throw new RevisionImportError('PDF_NO_TEXT');
    }

    return { text: cleanFullText, imageUrls };
  } catch (err: any) {
    if (err instanceof RevisionImportError) throw err;
    throw new RevisionImportError('PDF_PARSE_FAILED', err?.message);
  } finally {
    if (pdf) {
      try {
        await pdf.cleanup?.();
      } catch {
        // ignore PDF cleanup error
      }
      try {
        await pdf.destroy?.();
      } catch {
        // ignore PDF destroy error
      }
    }
  }
}

export function normalizeServerScanItemsToImportItems(
  rawItems: Array<{
    name?: unknown;
    code?: unknown;
    barcode?: unknown;
    unit?: unknown;
    zone?: unknown;
    actualQty?: unknown;
  }>
): ParsedImportItem[] {
  const mapped: ParsedImportItem[] = [];

  for (const entry of rawItems) {
    if (!entry || typeof entry !== 'object') continue;
    const rawName = typeof entry.name === 'string' ? entry.name : '';
    const rawCode = typeof entry.code === 'string' ? entry.code : '';
    const rawBarcode = typeof entry.barcode === 'string' ? entry.barcode.trim().slice(0, 32) : '';
    const { name: cleanName, code } = extractCodeAndCleanName(rawName, rawCode);
    if (!cleanName || !isCleanTextValue(cleanName) || isLikelyHeaderOrSummaryText(cleanName)) {
      continue;
    }

    const rawUnit = typeof entry.unit === 'string' ? entry.unit.trim() : '';
    const unit = tryMatchExplicitUnit(rawUnit) ?? inferRevisionUnitFromContext(cleanName);

    const zoneName =
      typeof entry.zone === 'string' && entry.zone.trim()
        ? normalizeItemName(entry.zone)
        : undefined;

    let actualQty: number | undefined;
    if (typeof entry.actualQty === 'number' && Number.isFinite(entry.actualQty) && entry.actualQty > 0) {
      actualQty = roundDecimal(entry.actualQty);
    }

    const item: ParsedImportItem = {
      tempId: createId('ai'),
      name: cleanName,
      unit,
      selected: true,
    };
    if (code) item.code = code;
    if (rawBarcode) item.barcode = rawBarcode;
    if (zoneName) item.zoneName = zoneName;
    if (actualQty !== undefined) item.actualQty = actualQty;

    mapped.push(item);
  }

  return deduplicateImportedItems(mapped);
}

export async function callRevisionAiServer(payload: {
  channel: 'vision' | 'text';
  imageBase64?: string;
  mimeType?: string;
  imageUrls?: string[];
  fileText?: string;
  knownZones: string[];
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<ParsedImportItem[]> {
  const controller = new AbortController();
  const timeoutMs = payload.timeoutMs ?? (payload.channel === 'vision' ? 30000 : 25000);
  let didTimeout = false;

  const timer = setTimeout(() => {
    didTimeout = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => controller.abort();
  payload.signal?.addEventListener('abort', onExternalAbort);

  try {
    const response = await fetch('/api/ai/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        channel: payload.channel,
        imageBase64: payload.imageBase64,
        mimeType: payload.mimeType,
        imageUrls: payload.imageUrls,
        fileText: payload.fileText,
        knownZones: payload.knownZones,
      }),
      signal: controller.signal,
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const codeRaw = typeof data?.error === 'string' ? data.error : '';
      const detail =
        typeof data?.detail === 'string'
          ? data.detail
          : typeof data?.error === 'string' && data.error.length > 24
          ? data.error
          : `Ошибка сервера распознавания (${response.status})`;

      if (codeRaw === 'TIMEOUT' || response.status === 504) {
        throw new RevisionImportError('TIMEOUT', detail);
      }
      if (codeRaw === 'QUOTA_EXCEEDED' || response.status === 429) {
        throw new RevisionImportError('QUOTA_EXCEEDED', detail);
      }
      if (codeRaw === 'INVALID_API_KEY' || response.status === 401 || response.status === 403) {
        throw new RevisionImportError('INVALID_API_KEY', detail);
      }
      if (codeRaw === 'FILE_TOO_LARGE' || response.status === 413) {
        throw new RevisionImportError('FILE_TOO_LARGE', detail);
      }
      if (codeRaw === 'NETWORK_ERROR') {
        throw new RevisionImportError('NETWORK_ERROR', detail);
      }
      throw new RevisionImportError('API_ERROR', detail);
    }

    const rawItems = Array.isArray(data?.items) ? data.items : [];
    const normalized = normalizeServerScanItemsToImportItems(rawItems);
    if (normalized.length === 0) {
      throw new RevisionImportError('EMPTY_RESULT');
    }
    return normalized;
  } catch (err: any) {
    if (err instanceof RevisionImportError) throw err;
    if (err?.name === 'AbortError' || controller.signal.aborted) {
      if (payload.signal?.aborted && !didTimeout) {
        throw new RevisionImportError('ABORTED');
      }
      throw new RevisionImportError('TIMEOUT');
    }
    throw new RevisionImportError('NETWORK_ERROR', err?.message);
  } finally {
    clearTimeout(timer);
    payload.signal?.removeEventListener('abort', onExternalAbort);
  }
}

export async function parseRevisionTextWithAiFallback(
  compactText: string,
  fileName: string,
  knownZones: string[],
  signal?: AbortSignal
): Promise<ParsedImportItem[]> {
  const truncated = truncateDocText(compactText);
  if (!truncated) {
    throw new RevisionImportError('EMPTY_TABLE');
  }
  return callRevisionAiServer({
    channel: 'text',
    fileText: `Бланк ревизии из файла ${fileName}:\n${truncated}`,
    knownZones,
    timeoutMs: 25000,
    signal,
  });
}

export async function parseRevisionFileSmart(
  file: File,
  knownZones: string[],
  signal?: AbortSignal
): Promise<RevisionSmartParseResult> {
  if (file.size > MAX_BINARY_BYTES) {
    throw new RevisionImportError('FILE_TOO_LARGE');
  }

  if (isSpreadsheetFile(file)) {
    const { sheets, compactText } = await extractRevisionSpreadsheetSheets(file);
    const items = parseSpreadsheetSheetsLocally(sheets, knownZones);
    const blankMeta = extractBlankMetaFromText(compactText, items);
    if (items.length > 0) {
      return {
        status: 'success',
        mode: 'local',
        sourceFormat: 'excel',
        blankMeta,
        items,
        fileName: file.name,
      };
    }
    return {
      status: 'no_items_found',
      sourceFormat: 'excel',
      blankMeta,
      items: [],
      fallbackText: compactText,
      fileName: file.name,
    };
  }

  if (isTextDocumentFile(file)) {
    const buffer = await file.arrayBuffer().catch(() => {
      throw new RevisionImportError('FILE_READ_FAILED');
    });
    const decoded = compactPlainDocumentText(
      decodeTextBytesWithEncodingFallback(new Uint8Array(buffer))
    );
    if (!decoded) {
      throw new RevisionImportError('EMPTY_TABLE');
    }
    const items = parsePlainTextLines(decoded, knownZones);
    const blankMeta = extractBlankMetaFromText(decoded, items);
    if (items.length > 0) {
      return {
        status: 'success',
        mode: 'local',
        sourceFormat: 'manual',
        blankMeta,
        items,
        fileName: file.name,
      };
    }
    return {
      status: 'no_items_found',
      sourceFormat: 'manual',
      blankMeta,
      items: [],
      fallbackText: truncateDocText(decoded),
      fileName: file.name,
    };
  }

  if (isPdfFile(file)) {
    const pdfData = await preparePdfForRevision(file, signal);
    if (pdfData.imageUrls.length > 0) {
      const items = await callRevisionAiServer({
        channel: 'vision',
        imageUrls: pdfData.imageUrls,
        fileText: `Распознай позиции бланка ревизии со страниц PDF (${file.name}).`,
        knownZones,
        timeoutMs: 30000,
        signal,
      });
      const blankMeta: RevisionBlankMeta = {
        layout: 'inventory_blank',
        hasCodeColumn: items.some((i) => Boolean(i.code)),
        hasBarcodeColumn: items.some((i) => Boolean(i.barcode)),
        hasNotesColumn: true,
      };
      return {
        status: 'success',
        mode: 'vision_ai',
        sourceFormat: 'pdf',
        blankMeta,
        items,
        fileName: file.name,
      };
    }

    if (pdfData.text) {
      const items = parsePlainTextLines(pdfData.text, knownZones);
      const blankMeta = extractBlankMetaFromText(pdfData.text, items);
      if (items.length > 0) {
        return {
          status: 'success',
          mode: 'local',
          sourceFormat: 'pdf',
          blankMeta,
          items,
          fileName: file.name,
        };
      }
      return {
        status: 'no_items_found',
        sourceFormat: 'pdf',
        blankMeta,
        items: [],
        fallbackText: truncateDocText(pdfData.text),
        fileName: file.name,
      };
    }

    throw new RevisionImportError('PDF_NO_TEXT');
  }

  throw new RevisionImportError('UNSUPPORTED_FORMAT');
}

export async function parseSpreadsheetOrTextFile(
  file: File,
  knownZones: string[]
): Promise<ParsedImportItem[]> {
  const result = await parseRevisionFileSmart(file, knownZones);
  return result.items;
}

export function isSupportedUnit(unit: string): unit is UnitType {
  return (UNIT_OPTIONS as readonly string[]).includes(unit);
}
