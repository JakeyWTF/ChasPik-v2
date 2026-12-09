export type ImportedTtkCategory = 'prep' | 'drinks' | 'dishes';
export type ImportedTtkSubcategory = 'lemonades' | 'tea_coffee' | 'cocktails' | '';
export type ImportedTtkUnit = 'г' | 'мл' | 'шт' | 'л' | 'кг' | 'ст.л.' | 'ч.л.' | 'кап.';

export interface ImportedIngredientDraft {
  rowId: string;
  name: string;
  amount: string;
  unit: ImportedTtkUnit;
}

export interface ImportedTtkDraft {
  draftId: string;
  selected: boolean;
  title: string;
  category: ImportedTtkCategory;
  subcategory: ImportedTtkSubcategory;
  outputAmount: string;
  outputUnit: ImportedTtkUnit;
  ingredients: ImportedIngredientDraft[];
  instruction: string;
  source: 'ai';
}

export const DECORATIVE_DIVIDER_RE = /^[-=_*~•·|+\\/\s:;.,!?()[\]{}<>]+$/;

const CULINARY_SHORT_LATIN_WHITELIST = new Set([
  'ice',
  'tea',
  'gin',
  'rum',
  'oil',
  'egg',
  'soy',
  'jam',
  'ham',
  'pea',
  'oat',
  'rye',
  'fig',
  'mix',
  'top',
  'bar',
]);

export function stripNoiseEdges(raw: string): string {
  return String(raw || '')
    .replace(/^[\s\-=*•·.,:;!?/\\|+_~`"'()[\]{}<>]+|[\s\-=*•·.,:;!?/\\|+_~`]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isCleanTextValue(value: string): boolean {
  const trimmed = stripNoiseEdges(value);
  if (!trimmed) return false;

  if (/[=*|~_\\]/.test(trimmed)) return false;
  if (/^[-=*_~•·.,:;!?/\\|+()[\]{}<>0-9\s]+$/.test(trimmed)) return false;

  const letters = trimmed.match(/[а-яёa-z]/gi);
  if (!letters || letters.length < 2) return false;

  if (letters.length === 2 && !/[аеёиоуыэюяaeiouy]/i.test(trimmed)) return false;
  if (!/[аеёиоуыэюяaeiouy]/i.test(trimmed)) return false;

  if (/([а-яёa-z])\1{3,}/i.test(trimmed)) return false;

  const hasCyrillic = /[а-яё]/i.test(trimmed);
  if (!hasCyrillic) {
    const tokens = trimmed
      .toLowerCase()
      .split(/\s+/)
      .map((t) => t.replace(/[^a-z]/g, ''))
      .filter(Boolean);
    if (tokens.length === 0) return false;
    const hasRealWord = tokens.some(
      (t) => t.length >= 4 || CULINARY_SHORT_LATIN_WHITELIST.has(t)
    );
    if (!hasRealWord) return false;
  }

  return true;
}

/**
 * Cleans a cell string while preserving internal line breaks (\n) for multi-line Excel cells.
 */
export function isMeaningfulCell(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  const lines = String(raw)
    .split(/\r?\n/)
    .map((l) => l.replace(/[^\S\r\n]+/g, ' ').trim())
    .filter((l) => l.length > 0 && !DECORATIVE_DIVIDER_RE.test(l));
  if (lines.length === 0) return '';
  return lines.join('\n');
}

export function compactPlainDocumentText(rawText: string): string {
  const lines = String(rawText || '').split(/\r?\n/);
  const compacted: string[] = [];
  for (const line of lines) {
    const collapsed = line.replace(/[^\S\r\n]+/g, ' ').trim();
    if (!collapsed) continue;
    if (DECORATIVE_DIVIDER_RE.test(collapsed)) continue;
    compacted.push(collapsed);
  }
  return compacted.join('\n').trim();
}

const UNIT_PATTERN =
  '(?:ст\\.?\\s*л\\.?|ч\\.?\\s*л\\.?|ст\\.?\\s*лож(?:ка|ки|ек)?|ч\\.?\\s*лож(?:ка|ки|ек)?|столов(?:ая|ые|ых)?\\s+лож(?:ка|ки|ек)?|чайн(?:ая|ые|ых)?\\s+лож(?:ка|ки|ек)?|кап(?:ля|ли|ель|\\.?)|дэш|деш|dash|drops?|tbsp|tsp|миллилитр(?:ов|а|ы)?|литр(?:ов|а|ы)?|килограмм(?:ов|а|ы)?|грамм(?:ов|а|ы)?|порц(?:ия|ии|ий|\\.?)|штук(?:а|и)?|шт\\.?|мл\\.?|кг\\.?|гр\\.?|г\\.?|л\\.?|pcs?|ml|kg|gr|g|l)';

export function normalizeUnit(rawUnit: unknown): ImportedTtkUnit {
  const raw = String(rawUnit || '').trim().toLowerCase();
  const compact = raw.replace(/\s+/g, '').replace(/\.$/, '');

  if (
    compact.startsWith('стл') ||
    compact.startsWith('ст.л') ||
    compact.includes('столов') ||
    compact === 'tbsp'
  ) {
    return 'ст.л.';
  }
  if (
    compact.startsWith('чл') ||
    compact.startsWith('ч.л') ||
    compact.includes('чайн') ||
    compact === 'tsp'
  ) {
    return 'ч.л.';
  }
  if (
    compact.startsWith('кап') ||
    compact === 'дэш' ||
    compact === 'деш' ||
    compact === 'dash' ||
    compact === 'drop' ||
    compact === 'drops'
  ) {
    return 'кап.';
  }
  const token = raw.replace(/\./g, '').trim();
  if (['мл', 'ml', 'миллилитр', 'миллилитра', 'миллилитры', 'миллилитров'].includes(token)) {
    return 'мл';
  }
  if (['л', 'l', 'литр', 'литра', 'литры', 'литров'].includes(token)) {
    return 'л';
  }
  if (['кг', 'kg', 'килограмм', 'килограмма', 'килограммы', 'килограммов'].includes(token)) {
    return 'кг';
  }
  if (
    ['шт', 'pcs', 'pc', 'штука', 'штуки', 'штук', 'порц', 'порция', 'порции', 'порций'].includes(
      token
    )
  ) {
    return 'шт';
  }
  if (['г', 'гр', 'g', 'gr', 'gram', 'grams', 'грамм', 'грамма', 'граммы', 'граммов'].includes(token)) {
    return 'г';
  }
  return 'г';
}

function tryRecognizeUnitExact(rawUnit: unknown): ImportedTtkUnit | null {
  const raw = String(rawUnit || '').trim().toLowerCase();
  if (!raw) return null;
  const re = new RegExp(`^${UNIT_PATTERN}$`, 'i');
  if (!re.test(raw)) return null;
  return normalizeUnit(raw);
}

export function normalizeCategory(rawCategory: unknown, title: string): ImportedTtkCategory {
  const token = `${String(rawCategory || '').trim()} ${String(title || '').trim()}`.toLowerCase();
  if (
    token.includes('напит') ||
    token.includes('drink') ||
    token.includes('beverag') ||
    token.includes('кофе') ||
    token.includes('чай') ||
    token.includes('лимонад') ||
    token.includes('коктейл') ||
    token.includes('латте') ||
    token.includes('раф') ||
    token.includes('капучино') ||
    token.includes('эспрессо') ||
    token.includes('американо') ||
    token.includes('матча') ||
    token.includes('бар') ||
    token.includes('смузи') ||
    token.includes('морс') ||
    token.includes('айс') ||
    token.includes('бамбл') ||
    token.includes('глинтвейн') ||
    token.includes('ппучино') ||
    token.includes('флэт') ||
    token.includes('тоник')
  ) {
    return 'drinks';
  }
  if (
    token.includes('блюд') ||
    token.includes('dish') ||
    token.includes('food') ||
    token.includes('кухн') ||
    token.includes('бургер') ||
    token.includes('салат') ||
    token.includes('суп') ||
    token.includes('десерт') ||
    token.includes('паста') ||
    token.includes('пицц') ||
    token.includes('завтрак')
  ) {
    return 'dishes';
  }
  return 'prep';
}

export function normalizeSubcategory(
  rawSub: unknown,
  rawCategory: unknown,
  title: string
): ImportedTtkSubcategory {
  const token = String(rawSub || '').trim().toLowerCase();
  const catToken = String(rawCategory || '').trim().toLowerCase();
  const titleLower = String(title || '').trim().toLowerCase();
  const combined = `${token} ${catToken} ${titleLower}`;

  if (
    combined.includes('лимонад') ||
    combined.includes('lemonad') ||
    combined.includes('морс') ||
    combined.includes('компот') ||
    combined.includes('смузи') ||
    combined.includes('тоник')
  ) {
    return 'lemonades';
  }
  if (
    combined.includes('чай') ||
    combined.includes('coffee') ||
    combined.includes('кофе') ||
    combined.includes('капучин') ||
    combined.includes('латте') ||
    combined.includes('эспрессо') ||
    combined.includes('американо') ||
    combined.includes('раф') ||
    combined.includes('матча') ||
    combined.includes('какао') ||
    combined.includes('бамбл') ||
    combined.includes('флэт')
  ) {
    return 'tea_coffee';
  }
  if (
    combined.includes('коктейл') ||
    combined.includes('cocktail') ||
    combined.includes('шейк') ||
    combined.includes('мохито') ||
    combined.includes('спритц') ||
    combined.includes('апероль') ||
    combined.includes('алкоголь')
  ) {
    return 'cocktails';
  }
  return '';
}

export function parsePositiveNumber(rawValue: unknown): number | null {
  if (typeof rawValue === 'number') {
    return Number.isFinite(rawValue) && rawValue > 0 ? rawValue : null;
  }
  const str = String(rawValue || '').trim();
  if (!str) return null;

  // Mixed fraction like "1 1/2"
  const mixedFracMatch = str.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)$/);
  if (mixedFracMatch) {
    const whole = Number(mixedFracMatch[1]);
    const num = Number(mixedFracMatch[2]);
    const den = Number(mixedFracMatch[3]);
    if (den > 0 && (whole > 0 || num > 0)) {
      return whole + num / den;
    }
  }

  // Simple fraction like "1/2"
  const fracMatch = str.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (fracMatch) {
    const num = Number(fracMatch[1]);
    const den = Number(fracMatch[2]);
    if (den > 0 && num > 0) {
      return num / den;
    }
  }

  // Range like "17,5–18" or "17.5 - 18" -> pick first positive bound (or second if first is 0)
  const rangeMatch = str.match(
    /^(\d+(?:[.,]\d+)?)\s*[-–—]\s*(\d+(?:[.,]\d+)?)$/
  );
  if (rangeMatch) {
    const first = Number(rangeMatch[1].replace(',', '.'));
    const second = Number(rangeMatch[2].replace(',', '.'));
    if (Number.isFinite(first) && first > 0) return first;
    if (Number.isFinite(second) && second > 0) return second;
    return null;
  }

  const cleaned = str.replace(/[\s\u00A0]/g, '').replace(',', '.');
  const match = cleaned.match(/^[0-9]+(?:\.[0-9]+)?/);
  if (match) {
    const parsed = Number(match[0]);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }

  const innerMatch = cleaned.match(/[0-9]+(?:\.[0-9]+)?/);
  if (!innerMatch) return null;
  const parsed = Number(innerMatch[0]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function formatCleanNumber(val: number): string {
  return String(Math.round(val * 100) / 100);
}

const SINGLE_INGREDIENT_LINE_RE = new RegExp(
  `^[а-яёa-z0-9\\s"«»().\\-/]{2,45}\\s*[\\-–—:=]+\\s*\\d+(?:[.,]\\d+)?\\s*${UNIT_PATTERN}[.,;]*$`,
  'i'
);

export function sanitizeInstructionLines(lines: string[]): string {
  const cleaned = lines
    .map((l) => l.trim())
    .filter((line) => {
      if (!isCleanTextValue(line)) return false;
      if (SINGLE_INGREDIENT_LINE_RE.test(line)) return false;
      if (!COOKING_VERBS_RE.test(line) && parseIngredientFromLine(line)) return false;
      return true;
    });
  return cleaned.join('\n').trim();
}

const SUMMARY_OR_META_LINE_RE =
  /^(?:итого|всего|сумма|итого\s+(?:вес|масса|нетто|брутто)|всего\s+(?:вес|масса|нетто|брутто)|общая\s+масса|себестоимость|стоимость|цена|наценка|калорийность|энергетическая\s+ценность|ккал|бжу|белки|жиры|углеводы|подпись|утверждаю|согласовано|разработал|технолог|шеф-?повар|дата|срок\s+годности|условия\s+хранения|температура\s+подачи|срок\s+реализации|органолепт[а-яё]*)(?=$|\s|[:.,;\-–—])/i;

const TABLE_HEADER_WORDS_RE =
  /^(?:№|n|п\/п|наименование(?:\s+(?:продукта|позиции|блюда|напитка))?|название(?:\s+(?:позиции|блюда|напитка))?|позиция|продукт|сырь[её]|ингредиент[ы]?|состав|рецептура|компонент[ы]?|брутто|нетто|выход(?:\s+готового\s+блюда)?|объ[её]м|кол-?во|количество|масса|вес|ед\.?\s*изм\.?|единиц[аы]|посуда(?:\s+подачи)?|бокал(?:\s+подачи)?|инвентарь|метод(?:\s+приготовления)?|способ(?:\s+приготовления)?|технология(?:\s+приготовления)?|приготовление|подача|украшение|гарнир|категория|примечани[ея])$/i;

const HEADER_BANNER_KEYWORDS_RE =
  /(?:ингредиент[ы]?|состав|рецептура|посуда(?:\s+подачи)?|бокал(?:\s+подачи)?|инвентарь|метод(?:\s+приготовления)?|способ(?:\s+приготовления)?|технология(?:\s+приготовления)?|наименование|кол-?во|количество|ед\.?\s*изм|брутто|нетто|выход)/gi;

const TITLE_PREFIX_RE =
  /^(?:технико-?технологическая\s+карта|технологическая\s+карта|ттк|рецепт|наименование\s+блюда|наименование\s+напитка|наименование\s+позиции|наименование|название\s+блюда|название\s+напитка|название\s+позиции|название|блюдо|напиток|позиция|карта)\s*(?:№\s*[a-zа-яё0-9\-/]+)?\s*[:\-–—]?\s*/i;

const INSTRUCTION_HEADER_RE =
  /^(?:метод\s+приготовления|технология\s+приготовления|способ\s+приготовления|процесс\s+приготовления|порядок\s+приготовления|технология|метод|приготовление|инструкция|описание\s+процесса|оформление\s+и\s+подача)\s*[:\-–—]?\s*/i;

const GLASSWARE_HEADER_RE =
  /^(?:посуда\s+подачи|бокал\s+подачи|посуда|бокал|подача)\s*[:\-–—]?\s*/i;

const YIELD_PREFIX_RE =
  /(?:выход\s+готового\s+блюда|выход\s+порции|общий\s+выход|выход|объ[её]м\s+порции|объ[её]м|масса\s+готового\s+блюда)\s*[:\-–—]?\s*/i;

const COOKING_VERBS_RE =
  /(?:^|[\s.,;:!?()\-–—])(?:смешать|смешайте|взбить|взбейте|добавить|добавьте|залить|залейте|варить|варите|нарезать|нарежьте|украсить|украсьте|подавать|подавайте|охладить|охладите|процедить|процедите|размять|разомните|перемешать|перемешайте|выложить|выложите|пролить|пролейте|подогреть|нагреть|запечь|обжарить|тушить|растопить|настоять|остудить|пробить|измельчить|насыпать|засыпать|долить|влить|полить|посыпать|перелить|уложить|свернуть|разогреть|билд|шейк|стир|стрейн|фроу|вспенить)(?=$|[\s.,;:!?()\-–—])/i;

const GENERIC_SHEET_NAME_RE = /^(?:лист\s*\d*|sheet\s*\d*|page\s*\d*|данные|data|ttk|ттк)$/i;

function isSummaryOrMetaRow(text: string): boolean {
  const clean = stripNoiseEdges(text);
  if (!clean) return true;
  if (SUMMARY_OR_META_LINE_RE.test(clean)) return true;
  if (/^(?:итого|всего)(?=$|\s|[:.,;\-–—])/i.test(clean)) return true;
  return false;
}

function isHeaderOrSectionLabel(text: string): boolean {
  const trimmed = String(text || '').trim();
  const clean = stripNoiseEdges(trimmed).replace(/[:.,()]/g, '').trim();
  if (!clean) return true;
  if (TABLE_HEADER_WORDS_RE.test(clean)) return true;
  if (INSTRUCTION_HEADER_RE.test(trimmed)) {
    const rest = stripNoiseEdges(trimmed.replace(INSTRUCTION_HEADER_RE, ''));
    if (!rest) return true;
  }
  if (GLASSWARE_HEADER_RE.test(trimmed)) {
    const rest = stripNoiseEdges(trimmed.replace(GLASSWARE_HEADER_RE, ''));
    if (!rest) return true;
  }

  const hits = clean.match(HEADER_BANNER_KEYWORDS_RE);
  if (hits && hits.length >= 2 && clean.split(/\s+/).length <= 8) return true;
  return false;
}

function isTableHeaderRow(cells: string[]): boolean {
  const nonEmpty = cells.map((c) => c.trim()).filter(Boolean);
  if (nonEmpty.length === 0) return false;

  let headerHits = 0;
  for (const cell of nonEmpty) {
    const clean = cell.replace(/\s+/g, ' ').replace(/[:.,()]/g, '').trim();
    if (TABLE_HEADER_WORDS_RE.test(clean)) {
      headerHits++;
    } else {
      const innerHits = clean.match(HEADER_BANNER_KEYWORDS_RE);
      if (innerHits && innerHits.length >= 2 && clean.split(/\s+/).length <= 8) {
        return true;
      }
    }
  }
  return headerHits >= 2 || (nonEmpty.length === 1 && isHeaderOrSectionLabel(nonEmpty[0]));
}

/**
 * Extracts yield both from "Выход: 350 мл" and parenthetical "(800 мл)" inside drink/dish titles.
 */
function extractYieldFromText(rawText: string): {
  amount: string;
  unit: ImportedTtkUnit;
  remainder: string;
} | null {
  const text = String(rawText || '').trim();
  if (!text) return null;

  const explicitYieldRe = new RegExp(
    `(?:выход\\s+готового\\s+блюда|выход\\s+порции|общий\\s+выход|выход|объ[её]м\\s+порции|объ[её]м|масса\\s+готового\\s+блюда)\\s*[:\\-–—]?\\s*(\\d+(?:[.,]\\d+)?|\\d+\\s*\\/\\s*\\d+)\\s*(${UNIT_PATTERN})?`,
    'i'
  );
  const m = text.match(explicitYieldRe);
  if (m) {
    const num = parsePositiveNumber(m[1]);
    if (num !== null) {
      const unit = m[2] ? normalizeUnit(m[2]) : 'г';
      const remainder = text
        .replace(m[0], ' ')
        .replace(/^[\s|,:;\-–—]+|[\s|,:;\-–—]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      return { amount: formatCleanNumber(num), unit, remainder };
    }
  }

  return null;
}

function extractParentheticalYield(rawText: string): {
  amount: string;
  unit: ImportedTtkUnit;
  cleanedText: string;
} | null {
  const text = String(rawText || '').trim();
  if (!text) return null;

  const parenRe = new RegExp(
    `\\(\\s*(\\d+(?:[.,]\\d+)?|\\d+\\s*\\/\\s*\\d+)\\s*(${UNIT_PATTERN})\\s*\\)`,
    'i'
  );
  const m = text.match(parenRe);
  if (!m) return null;

  const num = parsePositiveNumber(m[1]);
  if (num === null) return null;
  const unit = normalizeUnit(m[2]);

  const cleanedText = text
    .replace(m[0], ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    amount: formatCleanNumber(num),
    unit,
    cleanedText,
  };
}

function stripLeadingIndexBullet(raw: string): string {
  return raw
    .replace(/^\s*(?:[•·*\-–—]+|\d{1,3}\s*[.)])\s+/, '')
    .trim();
}

const NUMBER_OR_RANGE_PATTERN =
  '(?:\\d+(?:[.,]\\d+)?(?:\\s*[-–—]\\s*\\d+(?:[.,]\\d+)?)?|\\d+\\s+\\d+\\s*\\/\\s*\\d+|\\d+\\s*\\/\\s*\\d+)';

const DRINK_CUP_VOLUME_TITLE_RE =
  /^(?:айс[\s\-]+)?(?:латте|капучино|раф|американо|флэт[\s\-]+уайт|матча(?:\s+латте)?|какао|бамбл|милкшейк|мокко|глясе|горячий\s+шоколад)(?:\s+[^\-–—:=|]+)?\s+0[.,][2-6]\s*л?$/i;

function splitByCommaOutsideNumbers(text: string): string[] {
  const parts: string[] = [];
  let current = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === ',') {
      const prev = i > 0 ? text[i - 1] : '';
      const next = i + 1 < text.length ? text[i + 1] : '';
      if (/\d/.test(prev) && /\d/.test(next)) {
        current += ch;
        continue;
      }
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) {
    parts.push(current.trim());
  }
  return parts.filter(Boolean);
}

function parseAmountUnitPair(rawText: string): {
  amount: string;
  unit: ImportedTtkUnit;
} | null {
  const text = String(rawText || '').trim();
  if (!text) return null;
  const re = new RegExp(`^(${NUMBER_OR_RANGE_PATTERN})\\s*(${UNIT_PATTERN})$`, 'i');
  const m = text.match(re);
  if (!m) return null;
  const num = parsePositiveNumber(m[1]);
  if (num === null) return null;
  return {
    amount: formatCleanNumber(num),
    unit: normalizeUnit(m[2]),
  };
}

/**
 * Parses a single text line into an ingredient if it contains a meaningful name + numeric amount + unit.
 */
export function parseIngredientFromLine(rawLine: string): {
  name: string;
  amount: string;
  unit: ImportedTtkUnit;
} | null {
  let line = String(rawLine || '').replace(/\s+/g, ' ').trim();
  if (!line || DECORATIVE_DIVIDER_RE.test(line)) return null;
  if (isSummaryOrMetaRow(line)) return null;
  if (isHeaderOrSectionLabel(line)) return null;
  if (YIELD_PREFIX_RE.test(line) && /^(?:выход|объ[её]м|масса)/i.test(line)) return null;
  if (INSTRUCTION_HEADER_RE.test(line)) return null;
  if (GLASSWARE_HEADER_RE.test(line)) return null;

  line = stripLeadingIndexBullet(line);
  if (!line) return null;

  // Percentage specs like "лёд — 40%" or "лёд 40%" are not gram/ml ingredients
  if (/\d+(?:[.,]\d+)?\s*%[.,;]*$/.test(line)) {
    return null;
  }

  // Reject title lines that carry parenthetical yield like "Лимонад Малина-Мята (800 мл)"
  const parenYieldCheck = new RegExp(`\\(\\s*\\d+(?:[.,]\\d+)?\\s*${UNIT_PATTERN}\\s*\\)\\s*$`, 'i');
  if (parenYieldCheck.test(line) && !/[-–—:=]/.test(line.replace(parenYieldCheck, ''))) {
    return null;
  }

  // Reject drink titles with cup volume like "Айс Латте 0.4 л"
  if (DRINK_CUP_VOLUME_TITLE_RE.test(line) && !/[-–—:=|]/.test(line)) {
    return null;
  }

  // Reject candidate names that themselves already contain another "<number> <unit>" (multiple glued ingredients)
  const embeddedUnitRe = new RegExp(`\\d+(?:[.,]\\d+)?\\s*${UNIT_PATTERN}(?=$|[\\s,;])`, 'i');

  // Pattern 1: <name> [sep] <amount or range> <unit> (optionally trailing parenthesis note)
  const tailRe = new RegExp(
    `^(.+?)\\s*(?:[\\-–—:=|]+|\\s)\\s*(${NUMBER_OR_RANGE_PATTERN})\\s*(${UNIT_PATTERN})(?:\\s*\\([^)]*\\))?[.,;]*$`,
    'i'
  );
  const tailMatch = line.match(tailRe);
  if (tailMatch) {
    const candidateName = stripNoiseEdges(tailMatch[1]);
    const num = parsePositiveNumber(tailMatch[2]);
    const unit = normalizeUnit(tailMatch[3]);
    if (
      num !== null &&
      !embeddedUnitRe.test(candidateName) &&
      isCleanTextValue(candidateName) &&
      !isSummaryOrMetaRow(candidateName) &&
      !isHeaderOrSectionLabel(candidateName)
    ) {
      return {
        name: candidateName,
        amount: formatCleanNumber(num),
        unit,
      };
    }
  }

  // Pattern 2: <amount or range> <unit> <name>
  const headRe = new RegExp(
    `^(${NUMBER_OR_RANGE_PATTERN})\\s*(${UNIT_PATTERN})\\s*(?:[\\-–—:|]+)?\\s+(.+)$`,
    'i'
  );
  const headMatch = line.match(headRe);
  if (headMatch) {
    const num = parsePositiveNumber(headMatch[1]);
    const unit = normalizeUnit(headMatch[2]);
    const candidateName = stripNoiseEdges(headMatch[3]);
    if (
      num !== null &&
      !embeddedUnitRe.test(candidateName) &&
      isCleanTextValue(candidateName) &&
      !isSummaryOrMetaRow(candidateName) &&
      !isHeaderOrSectionLabel(candidateName)
    ) {
      return {
        name: candidateName,
        amount: formatCleanNumber(num),
        unit,
      };
    }
  }

  return null;
}

/**
 * Extracts one or multiple ingredients from a multi-line or inline-separated cell/fragment
 * (e.g. "Пюре малина — 40 г\nСироп — 20 мл" or "Кофе 17,5–18 г, Молоко — 250 мл, Лёд — 40%").
 */
function extractIngredientsFromMixedText(rawText: string): {
  ingredients: { name: string; amount: string; unit: ImportedTtkUnit }[];
  leftoverLines: string[];
} {
  const ingredients: { name: string; amount: string; unit: ImportedTtkUnit }[] = [];
  const leftoverLines: string[] = [];

  const chunks = String(rawText || '')
    .split(/[\r\n;•]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const initialChunk of chunks) {
    let chunk = initialChunk;

    // Handle leading "<Drink Title>: <ing1>, <ing2>..." prefix
    const colonIdx = chunk.indexOf(':');
    if (colonIdx > 1 && colonIdx < 60) {
      const beforeColon = chunk.slice(0, colonIdx).trim();
      const afterColon = chunk.slice(colonIdx + 1).trim();
      const unitCheck = new RegExp(`\\d\\s*${UNIT_PATTERN}`, 'i');
      if (
        afterColon &&
        !unitCheck.test(beforeColon) &&
        !INSTRUCTION_HEADER_RE.test(chunk) &&
        !GLASSWARE_HEADER_RE.test(chunk) &&
        isCleanTextValue(beforeColon)
      ) {
        leftoverLines.push(beforeColon);
        chunk = afterColon;
      }
    }

    // Try comma-separated list FIRST ("Кофе 17,5–18 г, Молоко 250 мл, Лёд — 40%") without splitting decimal commas
    if (chunk.includes(',')) {
      const subParts = splitByCommaOutsideNumbers(chunk);
      if (subParts.length >= 2) {
        const parsedSubs = subParts.map((p) => parseIngredientFromLine(p));
        const matchedCount = parsedSubs.filter(Boolean).length;
        const hasPercentPart = subParts.some((p) => /\d+(?:[.,]\d+)?\s*%[.,;]*$/.test(p));
        const onlyDescriptivePrefix =
          matchedCount === 1 &&
          !hasPercentPart &&
          parsedSubs[0] === null &&
          (parsedSubs[subParts.length - 1]?.name.length || 0) <= 5;

        if (matchedCount >= 2 || (matchedCount >= 1 && !onlyDescriptivePrefix)) {
          subParts.forEach((p, idx) => {
            const item = parsedSubs[idx];
            if (item) {
              ingredients.push(item);
            } else if (isCleanTextValue(p) && !isHeaderOrSectionLabel(p) && !isSummaryOrMetaRow(p)) {
              leftoverLines.push(p);
            }
          });
          continue;
        }
      }
    }

    const direct = parseIngredientFromLine(chunk);
    if (direct) {
      ingredients.push(direct);
      continue;
    }

    // Try finding multiple "<name> — <amount or range> <unit>" items glued on a single line without commas
    const globalDashRe = new RegExp(
      `([а-яёa-z][а-яёa-z0-9\\s"«»()%.,/\\-]{1,45}?)\\s*[\\-–—:]+\\s*(${NUMBER_OR_RANGE_PATTERN})\\s*(${UNIT_PATTERN})(?=$|[\\s,;])`,
      'gi'
    );
    const matches = Array.from(chunk.matchAll(globalDashRe));
    if (matches.length >= 2) {
      for (const m of matches) {
        const candName = stripNoiseEdges(m[1]);
        const num = parsePositiveNumber(m[2]);
        const unit = normalizeUnit(m[3]);
        if (
          num !== null &&
          isCleanTextValue(candName) &&
          !isSummaryOrMetaRow(candName) &&
          !isHeaderOrSectionLabel(candName)
        ) {
          ingredients.push({
            name: candName,
            amount: formatCleanNumber(num),
            unit,
          });
        }
      }
      continue;
    }

    leftoverLines.push(chunk);
  }

  return { ingredients, leftoverLines };
}

interface DetectedTableColumns {
  nameCol: number;
  nettoCol: number;
  bruttoCol: number;
  amountCol: number;
  unitCol: number;
  defaultUnitFromHeader: ImportedTtkUnit | null;
  dishCol: number;
  ingredientsCol: number;
  yieldCol: number;
  instructionCol: number;
  glasswareCol: number;
  categoryCol: number;
}

function detectColumnMapping(headerCells: string[]): DetectedTableColumns | null {
  const cols: DetectedTableColumns = {
    nameCol: -1,
    nettoCol: -1,
    bruttoCol: -1,
    amountCol: -1,
    unitCol: -1,
    defaultUnitFromHeader: null,
    dishCol: -1,
    ingredientsCol: -1,
    yieldCol: -1,
    instructionCol: -1,
    glasswareCol: -1,
    categoryCol: -1,
  };

  let matches = 0;

  headerCells.forEach((cell, idx) => {
    const low = cell.toLowerCase().replace(/[:.,()]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!low) return;

    if (
      /^(?:блюдо|напиток|коктейль|карта|позиция|название|название\s+(?:блюда|напитка|позиции)|наименование\s+(?:блюда|напитка|позиции))$/i.test(
        low
      )
    ) {
      cols.dishCol = idx;
      matches++;
    } else if (/^(?:состав|ингредиенты|рецептура)(?:\s|\(|\/|,|$)/i.test(low)) {
      cols.ingredientsCol = idx;
      matches++;
    } else if (/(?:наименование|ингредиент|продукт|сырь[её]|компонент|товар)/i.test(low)) {
      if (cols.nameCol === -1) cols.nameCol = idx;
      matches++;
    } else if (/нетто/i.test(low)) {
      cols.nettoCol = idx;
      const unitInHeader = low.match(new RegExp(`(?:,|\\(|\\s)(${UNIT_PATTERN})\\)?$`, 'i'));
      if (unitInHeader) cols.defaultUnitFromHeader = normalizeUnit(unitInHeader[1]);
      matches++;
    } else if (/брутто/i.test(low)) {
      cols.bruttoCol = idx;
      const unitInHeader = low.match(new RegExp(`(?:,|\\(|\\s)(${UNIT_PATTERN})\\)?$`, 'i'));
      if (unitInHeader && !cols.defaultUnitFromHeader) {
        cols.defaultUnitFromHeader = normalizeUnit(unitInHeader[1]);
      }
      matches++;
    } else if (/(?:кол-?во|количество|вес|масса|объ[её]м|норма|закладка)/i.test(low)) {
      cols.amountCol = idx;
      const unitInHeader = low.match(new RegExp(`(?:,|\\(|\\s)(${UNIT_PATTERN})\\)?$`, 'i'));
      if (unitInHeader) cols.defaultUnitFromHeader = normalizeUnit(unitInHeader[1]);
      matches++;
    } else if (/(?:ед\.?\s*изм|единиц|ед(?=$|\s|[.,:;)]))/i.test(low)) {
      cols.unitCol = idx;
      matches++;
    } else if (/выход/i.test(low)) {
      cols.yieldCol = idx;
      matches++;
    } else if (/(?:посуда|бокал|инвентарь)/i.test(low)) {
      cols.glasswareCol = idx;
      matches++;
    } else if (/(?:метод|технология|способ|приготовление|инструкция|описание)/i.test(low)) {
      cols.instructionCol = idx;
      matches++;
    } else if (/(?:категория|раздел|группа)/i.test(low)) {
      cols.categoryCol = idx;
      matches++;
    }
  });

  // If table has Ingredients/Method/Glassware and a generic "Наименование" col, treat it as dishCol when no amount/unit col exists
  if (
    cols.dishCol === -1 &&
    cols.nameCol >= 0 &&
    cols.ingredientsCol >= 0 &&
    cols.amountCol === -1 &&
    cols.nettoCol === -1
  ) {
    cols.dishCol = cols.nameCol;
    cols.nameCol = -1;
  }

  if (matches < 2) return null;
  return cols;
}

function makeDraftId(idx: number): string {
  return `local-draft-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
}

function makeIngredientRowId(cardIdx: number, ingIdx: number): string {
  return `local-ing-${Date.now()}-${cardIdx}-${ingIdx}-${Math.random().toString(36).slice(2, 6)}`;
}

function buildDraftObject(params: {
  idx: number;
  title: string;
  categoryHint?: string;
  outputAmount?: string;
  outputUnit?: ImportedTtkUnit;
  ingredients: { name: string; amount: string; unit: ImportedTtkUnit }[];
  instructionLines: string[];
}): ImportedTtkDraft {
  const cleanTitle =
    isCleanTextValue(params.title) && !isHeaderOrSectionLabel(params.title)
      ? stripNoiseEdges(params.title)
      : '';
  const category = normalizeCategory(params.categoryHint || '', cleanTitle);
  const subcategory =
    category === 'drinks'
      ? normalizeSubcategory('', params.categoryHint || '', cleanTitle)
      : '';

  const instruction = sanitizeInstructionLines(params.instructionLines);

  const normalizedIngredients: ImportedIngredientDraft[] =
    params.ingredients.length > 0
      ? params.ingredients.map((ing, ingIdx) => ({
          rowId: makeIngredientRowId(params.idx, ingIdx),
          name: ing.name,
          amount: ing.amount,
          unit: ing.unit,
        }))
      : [
          {
            rowId: makeIngredientRowId(params.idx, 0),
            name: '',
            amount: '',
            unit: 'г',
          },
        ];

  return {
    draftId: makeDraftId(params.idx),
    selected: true,
    title: cleanTitle,
    category,
    subcategory,
    outputAmount: params.outputAmount || '',
    outputUnit: params.outputUnit || 'г',
    ingredients: normalizedIngredients,
    instruction,
    source: 'ai',
  };
}

function parseIngredientFromCells(
  rawCells: string[],
  colMap: DetectedTableColumns | null
): { name: string; amount: string; unit: ImportedTtkUnit } | null {
  const cells = rawCells.map((c) => isMeaningfulCell(c)).filter(Boolean);
  if (cells.length === 0) return null;

  if (cells.length === 1) {
    if (cells[0].includes('\n')) return null; // handled by extractIngredientsFromMixedText
    return parseIngredientFromLine(cells[0]);
  }

  const joined = cells.join(' ');
  if (isSummaryOrMetaRow(cells[0]) || isSummaryOrMetaRow(joined)) return null;
  if (isTableHeaderRow(cells)) return null;
  if (/^(?:выход|объ[её]м|масса\s+готового)(?=$|\s|[:.,;\-–—])/i.test(cells[0])) return null;

  if (colMap && colMap.nameCol >= 0 && rawCells[colMap.nameCol]) {
    const rawName = stripNoiseEdges(stripLeadingIndexBullet(rawCells[colMap.nameCol]));
    if (
      isCleanTextValue(rawName) &&
      !isSummaryOrMetaRow(rawName) &&
      !isHeaderOrSectionLabel(rawName)
    ) {
      const amountColIdx =
        colMap.nettoCol >= 0 && rawCells[colMap.nettoCol]
          ? colMap.nettoCol
          : colMap.amountCol >= 0 && rawCells[colMap.amountCol]
          ? colMap.amountCol
          : colMap.bruttoCol;

      if (amountColIdx >= 0 && rawCells[amountColIdx]) {
        const amountCell = rawCells[amountColIdx].trim();
        const combined = parseAmountUnitPair(amountCell);
        if (combined) {
          return { name: rawName, amount: combined.amount, unit: combined.unit };
        }
        const num = parsePositiveNumber(amountCell);
        if (num !== null) {
          const explicitUnitCell = colMap.unitCol >= 0 ? rawCells[colMap.unitCol] : '';
          const recognizedUnit =
            tryRecognizeUnitExact(explicitUnitCell) || colMap.defaultUnitFromHeader;
          if (recognizedUnit) {
            return {
              name: rawName,
              amount: formatCleanNumber(num),
              unit: recognizedUnit,
            };
          }
        }
      }
    }
  }

  let workingCells = [...cells];
  if (workingCells.length >= 3 && /^\d{1,3}[.)]?$/.test(workingCells[0])) {
    workingCells = workingCells.slice(1);
  }

  const firstCandidate = stripNoiseEdges(stripLeadingIndexBullet(workingCells[0]));
  if (
    isCleanTextValue(firstCandidate) &&
    !isSummaryOrMetaRow(firstCandidate) &&
    !isHeaderOrSectionLabel(firstCandidate)
  ) {
    for (let i = workingCells.length - 1; i >= 1; i--) {
      const pair = parseAmountUnitPair(workingCells[i]);
      if (pair) {
        return { name: firstCandidate, amount: pair.amount, unit: pair.unit };
      }

      const unitToken = tryRecognizeUnitExact(workingCells[i]);
      if (unitToken && i - 1 >= 1) {
        const num = parsePositiveNumber(workingCells[i - 1]);
        if (num !== null) {
          return {
            name: firstCandidate,
            amount: formatCleanNumber(num),
            unit: unitToken,
          };
        }
      }
    }

    if (workingCells.length >= 3) {
      const unitToken = tryRecognizeUnitExact(workingCells[1]);
      const num = parsePositiveNumber(workingCells[2]);
      if (unitToken && num !== null) {
        return { name: firstCandidate, amount: formatCleanNumber(num), unit: unitToken };
      }
    }

    if (colMap?.defaultUnitFromHeader) {
      for (let i = workingCells.length - 1; i >= 1; i--) {
        if (/^\d+(?:[.,]\d+)?$/.test(workingCells[i])) {
          const num = parsePositiveNumber(workingCells[i]);
          if (num !== null) {
            return {
              name: firstCandidate,
              amount: formatCleanNumber(num),
              unit: colMap.defaultUnitFromHeader,
            };
          }
        }
      }
    }
  }

  if (!workingCells.some((c) => c.includes('\n'))) {
    return parseIngredientFromLine(workingCells.join(' '));
  }
  return null;
}

function isLikelyTitleLine(line: string): boolean {
  const clean = stripNoiseEdges(line);
  if (!clean || !isCleanTextValue(clean)) return false;
  if (isSummaryOrMetaRow(clean)) return false;
  if (isHeaderOrSectionLabel(clean)) return false;
  if (INSTRUCTION_HEADER_RE.test(clean)) return false;
  if (GLASSWARE_HEADER_RE.test(clean)) return false;
  if (/\d+(?:[.,]\d+)?\s*%[.,;]*$/.test(clean)) return false;
  if (COOKING_VERBS_RE.test(clean) && clean.split(/\s+/).length >= 4) return false;
  if (clean.length > 90) return false;
  return true;
}

function extractTitleAndParenYield(rawLine: string): {
  title: string;
  yieldAmount?: string;
  yieldUnit?: ImportedTtkUnit;
} {
  let cleaned = String(rawLine || '').trim();
  let yieldAmount: string | undefined;
  let yieldUnit: ImportedTtkUnit | undefined;

  const explicitYield = extractYieldFromText(cleaned);
  if (explicitYield) {
    yieldAmount = explicitYield.amount;
    yieldUnit = explicitYield.unit;
    cleaned = explicitYield.remainder;
  }

  const parenYield = extractParentheticalYield(cleaned);
  if (parenYield) {
    if (!yieldAmount) {
      yieldAmount = parenYield.amount;
      yieldUnit = parenYield.unit;
    }
    cleaned = parenYield.cleanedText;
  }

  cleaned = cleaned.replace(TITLE_PREFIX_RE, '').trim();
  cleaned = stripNoiseEdges(cleaned);

  if (!isCleanTextValue(cleaned) || isHeaderOrSectionLabel(cleaned)) {
    return { title: '', yieldAmount, yieldUnit };
  }

  return { title: cleaned, yieldAmount, yieldUnit };
}

function rowContainsAnyIngredient(row: string[], colMap: DetectedTableColumns | null): boolean {
  const cells = row.map((c) => isMeaningfulCell(c)).filter(Boolean);
  if (cells.length === 0) return false;
  if (parseIngredientFromCells(cells, colMap)) return true;
  for (const c of cells) {
    if (extractIngredientsFromMixedText(c).ingredients.length > 0) {
      return true;
    }
  }
  return false;
}

function parseSingleBlockRows(
  rows: string[][],
  sheetName: string,
  cardIdx: number,
  initialColMap: DetectedTableColumns | null = null
): { draft: ImportedTtkDraft; ingredientsCount: number } {
  let title = '';
  let outputAmount = '';
  let outputUnit: ImportedTtkUnit = 'г';
  const ingredients: { name: string; amount: string; unit: ImportedTtkUnit }[] = [];
  const instructionLines: string[] = [];
  let inInstructionSection = false;
  let colMap: DetectedTableColumns | null = initialColMap;

  for (const rawRow of rows) {
    const cleanCells = rawRow.map((c) => isMeaningfulCell(c));
    const nonEmptyCells = cleanCells.filter(Boolean);
    if (nonEmptyCells.length === 0) continue;

    const spaceJoined = nonEmptyCells.join(' ');

    // 1. Skip column headers / section banners ("Ингредиенты | Посуда подачи | Метод приготовления")
    if (isTableHeaderRow(nonEmptyCells) || isHeaderOrSectionLabel(spaceJoined)) {
      const detected = detectColumnMapping(cleanCells);
      if (detected) colMap = detected;
      continue;
    }

    // 2. Skip summary/totals/metadata rows ("Итого", "Всего", "Себестоимость", "Ккал")
    if (isSummaryOrMetaRow(nonEmptyCells[0]) || isSummaryOrMetaRow(spaceJoined)) {
      continue;
    }

    // 3. Extract Yield ("Выход: 350 мл")
    const yieldFound = extractYieldFromText(spaceJoined);
    if (yieldFound) {
      if (!outputAmount) {
        outputAmount = yieldFound.amount;
        outputUnit = yieldFound.unit;
      }
      if (!title && yieldFound.remainder) {
        const extracted = extractTitleAndParenYield(yieldFound.remainder);
        if (extracted.title && isLikelyTitleLine(extracted.title)) {
          title = extracted.title;
        }
      }
      if (
        /^(?:выход|объ[её]м|масса)/i.test(nonEmptyCells[0]) ||
        !yieldFound.remainder ||
        yieldFound.remainder === title
      ) {
        continue;
      }
    }

    // 4. Instruction section header ("Метод приготовления: ...", "Технология приготовления: ...")
    if (INSTRUCTION_HEADER_RE.test(spaceJoined)) {
      inInstructionSection = true;
      const afterPrefix = spaceJoined.replace(INSTRUCTION_HEADER_RE, '').trim();
      if (afterPrefix) {
        const mixed = extractIngredientsFromMixedText(afterPrefix);
        if (mixed.ingredients.length > 0) {
          ingredients.push(...mixed.ingredients);
        }
        for (const rem of mixed.leftoverLines) {
          if (isCleanTextValue(rem) && !isHeaderOrSectionLabel(rem)) {
            instructionLines.push(rem);
          }
        }
      }
      continue;
    }

    // 5. Glassware line ("Посуда подачи: Графин", "Бокал: Хайбол")
    if (GLASSWARE_HEADER_RE.test(nonEmptyCells[0])) {
      const afterPrefix = spaceJoined.replace(GLASSWARE_HEADER_RE, '').trim();
      if (afterPrefix && isCleanTextValue(afterPrefix) && !isHeaderOrSectionLabel(afterPrefix)) {
        instructionLines.push(`Посуда подачи: ${afterPrefix}`);
      }
      continue;
    }

    // 6. Explicit Title line ("ТТК: ...", "Название: ...", "Блюдо: ...", "Напиток: ...")
    if (TITLE_PREFIX_RE.test(nonEmptyCells[0]) && !title) {
      const extracted = extractTitleAndParenYield(spaceJoined);
      if (extracted.title) {
        title = extracted.title;
        if (extracted.yieldAmount && !outputAmount) {
          outputAmount = extracted.yieldAmount;
          outputUnit = extracted.yieldUnit || outputUnit;
        }
        continue;
      }
    }

    // 7. Try structured table row ingredient FIRST
    const parsedIng = parseIngredientFromCells(cleanCells, colMap);
    if (parsedIng) {
      ingredients.push(parsedIng);
      continue;
    }

    // 8. Check multi-cell or multi-line row (e.g. col 0 = Title (800 мл), col 1 = ingredients list, col 2 = glassware, col 3 = method)
    if (nonEmptyCells.length >= 2) {
      let rowYieldedData = false;
      for (let cellIdx = 0; cellIdx < cleanCells.length; cellIdx++) {
        const cell = cleanCells[cellIdx];
        if (!cell) continue;
        if (isHeaderOrSectionLabel(cell) || isSummaryOrMetaRow(cell)) continue;
        const mixed = extractIngredientsFromMixedText(cell);
        if (mixed.ingredients.length > 0) {
          ingredients.push(...mixed.ingredients);
          rowYieldedData = true;
          for (const rem of mixed.leftoverLines) {
            if (!title && ingredients.length <= mixed.ingredients.length && isLikelyTitleLine(rem)) {
              const info = extractTitleAndParenYield(rem);
              if (info.title) {
                title = info.title;
                if (info.yieldAmount && !outputAmount) {
                  outputAmount = info.yieldAmount;
                  outputUnit = info.yieldUnit || outputUnit;
                }
                continue;
              }
            }
            if (isCleanTextValue(rem) && !isHeaderOrSectionLabel(rem)) {
              instructionLines.push(rem);
            }
          }
        } else if (
          colMap &&
          colMap.glasswareCol === cellIdx &&
          isCleanTextValue(cell)
        ) {
          const glass = cell.replace(/\s+/g, ' ').trim();
          instructionLines.push(
            GLASSWARE_HEADER_RE.test(glass) ? glass : `Посуда подачи: ${glass}`
          );
          rowYieldedData = true;
        } else if (
          !title &&
          (!colMap || colMap.instructionCol !== cellIdx) &&
          isLikelyTitleLine(cell) &&
          extractTitleAndParenYield(cell).title
        ) {
          const info = extractTitleAndParenYield(cell);
          title = info.title;
          if (info.yieldAmount && !outputAmount) {
            outputAmount = info.yieldAmount;
            outputUnit = info.yieldUnit || outputUnit;
          }
          rowYieldedData = true;
        } else if (isCleanTextValue(cell) && !isHeaderOrSectionLabel(cell)) {
          instructionLines.push(cell.replace(/\s+/g, ' ').trim());
          rowYieldedData = true;
        }
      }
      if (rowYieldedData) continue;
    } else {
      // Single-cell / single-line text: try extractIngredientsFromMixedText even if inInstructionSection was set!
      const mixed = extractIngredientsFromMixedText(nonEmptyCells[0]);
      if (mixed.ingredients.length > 0) {
        ingredients.push(...mixed.ingredients);
        for (const rem of mixed.leftoverLines) {
          if (isCleanTextValue(rem) && !isHeaderOrSectionLabel(rem)) {
            instructionLines.push(rem);
          }
        }
        continue;
      }
    }

    // 9. Remaining meaningful text: either card Title (if before ingredients & looks like heading) or Instruction
    if (!title && ingredients.length === 0 && !inInstructionSection) {
      const info = extractTitleAndParenYield(nonEmptyCells[0]);
      if (info.title && isLikelyTitleLine(info.title)) {
        title = info.title;
        if (info.yieldAmount && !outputAmount) {
          outputAmount = info.yieldAmount;
          outputUnit = info.yieldUnit || outputUnit;
        }
        continue;
      }
    }

    const cleanLine = nonEmptyCells.join(' ').replace(/\s+/g, ' ').trim();
    if (
      isCleanTextValue(cleanLine) &&
      !isHeaderOrSectionLabel(cleanLine) &&
      (inInstructionSection ||
        COOKING_VERBS_RE.test(cleanLine) ||
        cleanLine.split(/\s+/).length >= 3)
    ) {
      instructionLines.push(cleanLine);
    } else if (!title && ingredients.length === 0) {
      const info = extractTitleAndParenYield(nonEmptyCells.join(' '));
      if (info.title) {
        title = info.title;
        if (info.yieldAmount && !outputAmount) {
          outputAmount = info.yieldAmount;
          outputUnit = info.yieldUnit || outputUnit;
        }
      }
    }
  }

  if (!title && sheetName && !GENERIC_SHEET_NAME_RE.test(sheetName.trim())) {
    const info = extractTitleAndParenYield(sheetName);
    if (info.title) {
      title = info.title;
      if (info.yieldAmount && !outputAmount) {
        outputAmount = info.yieldAmount;
        outputUnit = info.yieldUnit || outputUnit;
      }
    }
  }

  const draft = buildDraftObject({
    idx: cardIdx,
    title,
    categoryHint: sheetName,
    outputAmount,
    outputUnit,
    ingredients,
    instructionLines,
  });

  return { draft, ingredientsCount: ingredients.length };
}

/**
 * Splits a worksheet or text line array into multiple TTK cards:
 *  - Mode 1: Wide horizontal table ("Позиция/Напиток | Ингредиенты | Посуда подачи | Метод приготовления")
 *  - Mode 2: Flat vertical catalog grouped by Dish col ("Блюдо | Ингредиент | Кол-во | Ед.изм")
 *  - Mode 3: Multi-card stacked blocks separated by drink/dish titles, explicit prefixes, headers, or blank gaps.
 */
function parseWorksheetToDrafts(
  sheetName: string,
  rawRows: string[][],
  startCardIdx: number
): { drafts: ImportedTtkDraft[]; totalIngredients: number } {
  const drafts: ImportedTtkDraft[] = [];
  let totalIngredients = 0;
  let initialColMap: DetectedTableColumns | null = null;

  // Inspect top rows (up to 30) for an explicit table header
  for (let r = 0; r < Math.min(rawRows.length, 30); r++) {
    const cells = rawRows[r].map((c) => isMeaningfulCell(c));
    if (isTableHeaderRow(cells)) {
      let colMap = detectColumnMapping(cells);
      if (colMap) {
        initialColMap = colMap;
        // Mode 1 & 2: Wide table (1 dish per row) or grouped vertical catalog
        if (colMap.dishCol >= 0 && (colMap.nameCol >= 0 || colMap.ingredientsCol >= 0)) {
          const grouped = new Map<
            string,
            {
              displayTitle: string;
              category: string;
              outputAmount: string;
              outputUnit: ImportedTtkUnit;
              ingredients: { name: string; amount: string; unit: ImportedTtkUnit }[];
              instructions: string[];
            }
          >();

          let currentKey = '';

          for (let i = r + 1; i < rawRows.length; i++) {
            const row = rawRows[i].map((c) => isMeaningfulCell(c));
            const nonEmpty = row.filter(Boolean);
            if (nonEmpty.length === 0) continue;

            if (isTableHeaderRow(row)) {
              const updatedMap = detectColumnMapping(row);
              if (updatedMap && updatedMap.dishCol >= 0) {
                colMap = updatedMap;
              }
              continue;
            }

            if (isSummaryOrMetaRow(nonEmpty.join(' '))) {
              continue;
            }

            // If PDF line-wrap spilled an ingredient-only or continuation instruction row into col 0 (dishCol === 0), attach to current card
            if (
              nonEmpty.length === 1 &&
              colMap.dishCol === 0 &&
              colMap.ingredientsCol >= 1 &&
              currentKey &&
              !TITLE_PREFIX_RE.test(nonEmpty[0])
            ) {
              const wrappedMixed = extractIngredientsFromMixedText(nonEmpty[0]);
              if (wrappedMixed.ingredients.length > 0) {
                const prevBucket = grouped.get(currentKey)!;
                prevBucket.ingredients.push(...wrappedMixed.ingredients);
                for (const rem of wrappedMixed.leftoverLines) {
                  if (isCleanTextValue(rem) && !isHeaderOrSectionLabel(rem) && !isSummaryOrMetaRow(rem)) {
                    prevBucket.instructions.push(rem);
                  }
                }
                continue;
              }
              const singleVal = nonEmpty[0].trim();
              if (
                /^[a-zа-яё]/.test(singleVal) ||
                COOKING_VERBS_RE.test(singleVal)
              ) {
                const prevBucket = grouped.get(currentKey)!;
                if (isCleanTextValue(singleVal) && !isHeaderOrSectionLabel(singleVal)) {
                  prevBucket.instructions.push(singleVal);
                }
                continue;
              }
            }

            const rawDish = row[colMap.dishCol] || '';
            let dishInfo: { title: string; yieldAmount?: string; yieldUnit?: ImportedTtkUnit } = {
              title: '',
            };
            if (rawDish) {
              // Skip section subheader rows that only have rawDish while next non-empty row also has rawDish
              const otherCellsHaveData = row.some((val, idx) => idx !== colMap!.dishCol && Boolean(val));
              if (!otherCellsHaveData) {
                let nextHasDish = false;
                for (let j = i + 1; j < rawRows.length; j++) {
                  const nextRow = rawRows[j].map((c) => isMeaningfulCell(c));
                  if (nextRow.every((c) => !c)) continue;
                  nextHasDish = Boolean(nextRow[colMap.dishCol]) || isTableHeaderRow(nextRow);
                  break;
                }
                if (nextHasDish) {
                  continue;
                }
              }

              dishInfo = extractTitleAndParenYield(rawDish);
              if (
                dishInfo.title &&
                !isSummaryOrMetaRow(dishInfo.title) &&
                !isHeaderOrSectionLabel(dishInfo.title)
              ) {
                let bucketKey = dishInfo.title;
                // In wide tables (ingredientsCol >= 0), don't merge separate rows that happen to share base title (e.g. "Латте (200 мл)" & "Латте (300 мл)")
                if (colMap.ingredientsCol >= 0 && grouped.has(bucketKey)) {
                  const existing = grouped.get(bucketKey)!;
                  const rowHasOwnContent = Boolean(
                    row[colMap.ingredientsCol] ||
                      (colMap.instructionCol >= 0 && row[colMap.instructionCol]) ||
                      (colMap.glasswareCol >= 0 && row[colMap.glasswareCol])
                  );
                  if (existing.ingredients.length > 0 && rowHasOwnContent) {
                    bucketKey = `${dishInfo.title}__row_${i}`;
                  }
                }
                currentKey = bucketKey;
              } else {
                continue;
              }
            }

            if (!currentKey) continue;

            if (!grouped.has(currentKey)) {
              grouped.set(currentKey, {
                displayTitle: dishInfo.title || currentKey,
                category: colMap.categoryCol >= 0 ? row[colMap.categoryCol] || '' : sheetName,
                outputAmount: dishInfo.yieldAmount || '',
                outputUnit: dishInfo.yieldUnit || 'г',
                ingredients: [],
                instructions: [],
              });
            }
            const bucket = grouped.get(currentKey)!;

            if (colMap.yieldCol >= 0 && row[colMap.yieldCol] && !bucket.outputAmount) {
              const yPair = parseAmountUnitPair(row[colMap.yieldCol]);
              if (yPair) {
                bucket.outputAmount = yPair.amount;
                bucket.outputUnit = yPair.unit;
              } else {
                const yNum = parsePositiveNumber(row[colMap.yieldCol]);
                if (yNum !== null) bucket.outputAmount = formatCleanNumber(yNum);
              }
            }

            if (colMap.glasswareCol >= 0 && row[colMap.glasswareCol]) {
              const glass = row[colMap.glasswareCol].replace(/\s+/g, ' ').trim();
              if (isCleanTextValue(glass) && !isHeaderOrSectionLabel(glass)) {
                bucket.instructions.push(
                  GLASSWARE_HEADER_RE.test(glass) ? glass : `Посуда подачи: ${glass}`
                );
              }
            }

            if (colMap.instructionCol >= 0 && row[colMap.instructionCol]) {
              const method = row[colMap.instructionCol].replace(/\s+/g, ' ').trim();
              if (isCleanTextValue(method) && !isHeaderOrSectionLabel(method)) {
                bucket.instructions.push(method);
              }
            }

            if (colMap.ingredientsCol >= 0 && row[colMap.ingredientsCol]) {
              const mixed = extractIngredientsFromMixedText(row[colMap.ingredientsCol]);
              if (mixed.ingredients.length > 0) {
                bucket.ingredients.push(...mixed.ingredients);
              }
              for (const rem of mixed.leftoverLines) {
                if (isCleanTextValue(rem) && !isHeaderOrSectionLabel(rem) && !isSummaryOrMetaRow(rem)) {
                  bucket.instructions.push(rem);
                }
              }
            } else if (colMap.nameCol >= 0) {
              const parsed = parseIngredientFromCells(row, colMap);
              if (parsed) bucket.ingredients.push(parsed);
            }
          }

          if (grouped.size > 0 && Array.from(grouped.values()).some((b) => b.ingredients.length > 0)) {
            let localIdx = startCardIdx;
            for (const info of grouped.values()) {
              if (info.ingredients.length === 0 && info.instructions.length === 0) {
                continue;
              }
              totalIngredients += info.ingredients.length;
              drafts.push(
                buildDraftObject({
                  idx: localIdx++,
                  title: info.displayTitle,
                  categoryHint: info.category,
                  outputAmount: info.outputAmount,
                  outputUnit: info.outputUnit,
                  ingredients: info.ingredients,
                  instructionLines: info.instructions,
                })
              );
            }
            return { drafts, totalIngredients };
          }
        } else if (
          colMap.dishCol === -1 &&
          colMap.ingredientsCol >= 0 &&
          (colMap.glasswareCol >= 0 || colMap.instructionCol >= 0)
        ) {
          // Mode 1b: Wide table without separate Dish column ("Ингредиенты | Посуда подачи | Метод приготовления")
          // where each spreadsheet row carries a full drink (e.g. "Лимонад (800 мл)\nПюре — 40 г\n...")
          const wideRowCards: {
            title: string;
            outputAmount: string;
            outputUnit: ImportedTtkUnit;
            ingredients: { name: string; amount: string; unit: ImportedTtkUnit }[];
            instructions: string[];
          }[] = [];

          for (let i = r + 1; i < rawRows.length; i++) {
            const row = rawRows[i].map((c) => isMeaningfulCell(c));
            const nonEmpty = row.filter(Boolean);
            if (nonEmpty.length === 0) continue;
            if (isTableHeaderRow(nonEmpty)) continue;
            if (isSummaryOrMetaRow(nonEmpty.join(' '))) continue;

            const ingCell = row[colMap.ingredientsCol] || '';
            const mixed = extractIngredientsFromMixedText(ingCell);
            const glassCell =
              colMap.glasswareCol >= 0 ? (row[colMap.glasswareCol] || '').replace(/\s+/g, ' ').trim() : '';
            const methodCell =
              colMap.instructionCol >= 0 ? (row[colMap.instructionCol] || '').replace(/\s+/g, ' ').trim() : '';
            const yieldCell = colMap.yieldCol >= 0 ? (row[colMap.yieldCol] || '').trim() : '';

            let rowTitle = '';
            let rowYieldAmt = '';
            let rowYieldUnit: ImportedTtkUnit = 'г';
            const extraInstructions: string[] = [];

            for (const rem of mixed.leftoverLines) {
              if (!rowTitle && isLikelyTitleLine(rem)) {
                const info = extractTitleAndParenYield(rem);
                if (info.title) {
                  rowTitle = info.title;
                  if (info.yieldAmount) {
                    rowYieldAmt = info.yieldAmount;
                    rowYieldUnit = info.yieldUnit || 'г';
                  }
                  continue;
                }
              }
              if (isCleanTextValue(rem) && !isHeaderOrSectionLabel(rem)) {
                extraInstructions.push(rem);
              }
            }

            if (yieldCell && !rowYieldAmt) {
              const yPair = parseAmountUnitPair(yieldCell);
              if (yPair) {
                rowYieldAmt = yPair.amount;
                rowYieldUnit = yPair.unit;
              } else {
                const yNum = parsePositiveNumber(yieldCell);
                if (yNum !== null) rowYieldAmt = formatCleanNumber(yNum);
              }
            }

            if (glassCell && isCleanTextValue(glassCell) && !isHeaderOrSectionLabel(glassCell)) {
              extraInstructions.push(
                GLASSWARE_HEADER_RE.test(glassCell) ? glassCell : `Посуда подачи: ${glassCell}`
              );
            }
            if (methodCell && isCleanTextValue(methodCell) && !isHeaderOrSectionLabel(methodCell)) {
              extraInstructions.push(methodCell);
            }

            // Decide if this row starts a new card (has title or has multi-line/own glassware/method) or continues previous
            const startsNewCard =
              Boolean(rowTitle) ||
              wideRowCards.length === 0 ||
              (mixed.ingredients.length > 0 && Boolean(glassCell || methodCell));

            if (startsNewCard) {
              wideRowCards.push({
                title: rowTitle,
                outputAmount: rowYieldAmt,
                outputUnit: rowYieldUnit,
                ingredients: [...mixed.ingredients],
                instructions: extraInstructions,
              });
            } else {
              const prev = wideRowCards[wideRowCards.length - 1];
              prev.ingredients.push(...mixed.ingredients);
              prev.instructions.push(...extraInstructions);
              if (!prev.outputAmount && rowYieldAmt) {
                prev.outputAmount = rowYieldAmt;
                prev.outputUnit = rowYieldUnit;
              }
            }
          }

          if (
            wideRowCards.length > 0 &&
            wideRowCards.some((c) => c.ingredients.length > 0) &&
            (wideRowCards.length === 1 || wideRowCards.filter((c) => Boolean(c.title)).length >= 1)
          ) {
            // Only accept Mode 1b if cards look like distinct rows (multi-line cells or titles present);
            // otherwise let Mode 3 handle stacked PDF-style lines where row 1 = title, rows 2..N = single ingredients
            const looksLikeWideRowCards = wideRowCards.some(
              (c) => c.title && c.ingredients.length > 0
            );
            if (looksLikeWideRowCards) {
              let localIdx = startCardIdx;
              for (const card of wideRowCards) {
                if (card.ingredients.length === 0 && !card.title && card.instructions.length === 0) {
                  continue;
                }
                totalIngredients += card.ingredients.length;
                drafts.push(
                  buildDraftObject({
                    idx: localIdx++,
                    title: card.title,
                    categoryHint: sheetName,
                    outputAmount: card.outputAmount,
                    outputUnit: card.outputUnit,
                    ingredients: card.ingredients,
                    instructionLines: card.instructions,
                  })
                );
              }
              if (drafts.length > 0) {
                return { drafts, totalIngredients };
              }
            }
          }
        }
      }
      break;
    }
  }

  // Mode 3: Multi-card stacked blocks with smart heading + lookahead boundary detection
  const blocks: string[][][] = [];
  let currentBlock: string[][] = [];
  let seenIngredientsInBlock = false;
  let blankRun = 0;

  for (let i = 0; i < rawRows.length; i++) {
    const row = rawRows[i];
    const nonEmpty = row.map((c) => isMeaningfulCell(c)).filter(Boolean);
    if (nonEmpty.length === 0) {
      blankRun++;
      continue;
    }

    const first = nonEmpty[0];
    const spaceJoined = nonEmpty.join(' ');

    // Skip standalone header banners at document start before first card
    if (
      currentBlock.length === 0 &&
      (isTableHeaderRow(nonEmpty) || isHeaderOrSectionLabel(spaceJoined))
    ) {
      blankRun = 0;
      continue;
    }

    const rowIsHeader = isTableHeaderRow(nonEmpty) || isHeaderOrSectionLabel(spaceJoined);
    const rowHasIng = rowContainsAnyIngredient(nonEmpty, initialColMap);
    const rowIsInstruction =
      INSTRUCTION_HEADER_RE.test(spaceJoined) || GLASSWARE_HEADER_RE.test(first);
    const rowIsMeta = isSummaryOrMetaRow(spaceJoined);
    const rowHasExplicitYield = Boolean(extractYieldFromText(spaceJoined));

    // Check lookahead: does an ingredient or yield appear within the next 1..3 non-empty rows?
    let upcomingIngredientNearby = false;
    if (seenIngredientsInBlock && !rowHasIng && !rowIsHeader && !rowIsInstruction && !rowIsMeta && !rowHasExplicitYield) {
      let checked = 0;
      for (let j = i + 1; j < rawRows.length && checked < 3; j++) {
        const nextCells = rawRows[j].map((c) => isMeaningfulCell(c)).filter(Boolean);
        if (nextCells.length === 0) continue;
        checked++;
        const nextSpace = nextCells.join(' ');
        if (isTableHeaderRow(nextCells) || isHeaderOrSectionLabel(nextSpace)) continue;
        if (rowContainsAnyIngredient(nextCells, initialColMap) || extractYieldFromText(nextSpace)) {
          upcomingIngredientNearby = true;
          break;
        }
        // Stop lookahead if the next row starts an instruction block
        if (INSTRUCTION_HEADER_RE.test(nextSpace) || COOKING_VERBS_RE.test(nextSpace)) {
          break;
        }
      }
    }

    const hasTitleParenYield = Boolean(extractParentheticalYield(first));

    const isExplicitCardBoundary =
      TITLE_PREFIX_RE.test(first) &&
      currentBlock.length > 0 &&
      (seenIngredientsInBlock || blankRun >= 1);

    const isRepeatedHeaderBoundary =
      seenIngredientsInBlock && rowIsHeader;

    const isDrinkOrDishHeadingBoundary =
      seenIngredientsInBlock &&
      !rowHasIng &&
      !rowIsHeader &&
      !rowIsInstruction &&
      !rowIsMeta &&
      !rowHasExplicitYield &&
      !INSTRUCTION_HEADER_RE.test(first) &&
      !GLASSWARE_HEADER_RE.test(first) &&
      (hasTitleParenYield || upcomingIngredientNearby) &&
      isLikelyTitleLine(first) &&
      !COOKING_VERBS_RE.test(first);

    const isBlankSeparatedHeading =
      blankRun >= 2 &&
      seenIngredientsInBlock &&
      !rowHasIng &&
      !rowIsInstruction &&
      !rowIsMeta &&
      isLikelyTitleLine(first);

    if (
      isExplicitCardBoundary ||
      isRepeatedHeaderBoundary ||
      isDrinkOrDishHeadingBoundary ||
      isBlankSeparatedHeading
    ) {
      if (currentBlock.length > 0) {
        blocks.push(currentBlock);
      }
      currentBlock = rowIsHeader ? [] : [row];
      seenIngredientsInBlock = !rowIsHeader && rowHasIng;
      blankRun = 0;
      continue;
    }

    blankRun = 0;
    currentBlock.push(row);
    if (rowHasIng) {
      seenIngredientsInBlock = true;
    }
  }

  if (currentBlock.length > 0) {
    blocks.push(currentBlock);
  }

  blocks.forEach((blockRows, idx) => {
    const parsed = parseSingleBlockRows(blockRows, sheetName, startCardIdx + idx, initialColMap);
    // Drop header-only / empty banner blocks (0 ingredients AND 0 instructions)
    if (
      parsed.ingredientsCount > 0 ||
      (parsed.draft.title && parsed.draft.instruction)
    ) {
      totalIngredients += parsed.ingredientsCount;
      drafts.push(parsed.draft);
    }
  });

  return { drafts, totalIngredients };
}

export function parseSpreadsheetSheetsLocally(
  sheets: { name: string; rows: string[][] }[]
): { drafts: ImportedTtkDraft[]; totalIngredientsFound: number } {
  const allDrafts: ImportedTtkDraft[] = [];
  let totalIngredientsFound = 0;

  for (const sheet of sheets) {
    if (!sheet.rows || sheet.rows.length === 0) continue;
    const { drafts, totalIngredients } = parseWorksheetToDrafts(
      sheet.name,
      sheet.rows,
      allDrafts.length
    );
    allDrafts.push(...drafts);
    totalIngredientsFound += totalIngredients;
  }

  return { drafts: allDrafts, totalIngredientsFound };
}

export function parseTextLinesLocally(
  rawText: string,
  fallbackTitle?: string
): { drafts: ImportedTtkDraft[]; totalIngredientsFound: number } {
  const lines = String(rawText || '').split(/\r?\n/);
  const rows: string[][] = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return [];
    if (trimmed.includes('|')) {
      return trimmed.split('|').map((c) => c.trim());
    }
    return [trimmed];
  });

  const cleanDocName = (fallbackTitle || '')
    .replace(/\.[^/.]+$/, '')
    .replace(/[_]+/g, ' ')
    .trim();

  const { drafts, totalIngredients } = parseWorksheetToDrafts(
    cleanDocName || 'Лист1',
    rows,
    0
  );

  return { drafts, totalIngredientsFound: totalIngredients };
}
