import {
  HandoverChecklistCategory,
  HandoverChecklistTemplateItem,
} from '../types/handover';

export const DEFAULT_HANDOVER_CHECKLIST_TEMPLATE: readonly HandoverChecklistTemplateItem[] = [
  {
    title: 'Сверка кассы, терминалов и снятие Z-отчёта',
    category: 'касса',
  },
  {
    title: 'Размен в кассе пересчитан и оставлен на смену',
    category: 'касса',
  },
  {
    title: 'Ключи от точки, бара и сейфа на месте / переданы',
    category: 'ключи',
  },
  {
    title: 'Входные двери, подсобка и сейф проверены и закрыты',
    category: 'ключи',
  },
  {
    title: 'Свет, вытяжки, плиты и кофемашина выключены / в ночном режиме',
    category: 'безопасность',
  },
  {
    title: 'Холодильники и морозильники плотно закрыты, температура в норме',
    category: 'безопасность',
  },
  {
    title: 'Рабочие места бара, кухни и зала убраны и протёрты',
    category: 'зал/бар/кухня',
  },
  {
    title: 'Стоп-лист обновлён, заготовки и маркировки проверены',
    category: 'зал/бар/кухня',
  },
  {
    title: 'Мусор вынесен, расходники (лёд, салфетки, стаканы) пополнены',
    category: 'зал/бар/кухня',
  },
];

export const CASH_STATUS_PRESETS: readonly string[] = [
  'Сверена без расхождений',
  'Есть расхождение',
  'Z-отчёт снят, смена закрыта',
];

export const KEYS_STATUS_PRESETS: readonly string[] = [
  'Ключи переданы лично',
  'Ключи в сейфе / кейс-боксе',
  'Двери, сейф и точка закрыты',
];

export const QUICK_NOTE_TEMPLATES: readonly { label: string; text: string }[] = [
  { label: 'Закончился лёд / расходники', text: 'Закончился лёд / расходники: ' },
  { label: 'Поломка оборудования', text: 'Неисправность оборудования: ' },
  { label: 'Особые гости / брони', text: 'Важно по гостям / броням: ' },
  { label: 'Ожидание поставки', text: 'Ожидается поставка: ' },
];

const TEMPLATE_STORAGE_PREFIX = 'chaspik_handover_template_v1_';

export function normalizeChecklistCategory(raw?: string): HandoverChecklistCategory {
  const val = String(raw || '')
    .trim()
    .toLowerCase();
  if (val === 'касса') return 'касса';
  if (val === 'ключи') return 'ключи';
  if (val === 'безопасность') return 'безопасность';
  return 'зал/бар/кухня';
}

export function getPointChecklistTemplate(pointCode: string): HandoverChecklistTemplateItem[] {
  const code = String(pointCode || '')
    .trim()
    .toUpperCase();
  if (!code) return [...DEFAULT_HANDOVER_CHECKLIST_TEMPLATE];
  try {
    const raw = localStorage.getItem(`${TEMPLATE_STORAGE_PREFIX}${code}`);
    if (!raw) return [...DEFAULT_HANDOVER_CHECKLIST_TEMPLATE];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return [...DEFAULT_HANDOVER_CHECKLIST_TEMPLATE];
    }
    const valid = parsed
      .filter(
        (item): item is { title: string; category?: string } =>
          Boolean(item && typeof item.title === 'string' && item.title.trim())
      )
      .map((item) => ({
        title: item.title.trim(),
        category: normalizeChecklistCategory(item.category),
      }));
    return valid.length > 0 ? valid : [...DEFAULT_HANDOVER_CHECKLIST_TEMPLATE];
  } catch {
    return [...DEFAULT_HANDOVER_CHECKLIST_TEMPLATE];
  }
}

export function hasCustomPointChecklistTemplate(pointCode: string): boolean {
  const code = String(pointCode || '')
    .trim()
    .toUpperCase();
  if (!code) return false;
  try {
    return Boolean(localStorage.getItem(`${TEMPLATE_STORAGE_PREFIX}${code}`));
  } catch {
    return false;
  }
}

export function savePointChecklistTemplate(
  pointCode: string,
  items: HandoverChecklistTemplateItem[]
): void {
  const code = String(pointCode || '')
    .trim()
    .toUpperCase();
  if (!code) return;
  try {
    localStorage.setItem(`${TEMPLATE_STORAGE_PREFIX}${code}`, JSON.stringify(items));
  } catch {
    // Ignore storage quota errors
  }
}

export function addItemToPointChecklistTemplate(
  pointCode: string,
  item: HandoverChecklistTemplateItem
): void {
  const current = getPointChecklistTemplate(pointCode);
  const exists = current.some(
    (entry) => entry.title.trim().toLowerCase() === item.title.trim().toLowerCase()
  );
  if (exists) return;
  savePointChecklistTemplate(pointCode, [
    ...current,
    {
      title: item.title.trim(),
      category: normalizeChecklistCategory(item.category),
    },
  ]);
}

export function resetPointChecklistTemplate(pointCode: string): HandoverChecklistTemplateItem[] {
  const code = String(pointCode || '')
    .trim()
    .toUpperCase();
  if (code) {
    try {
      localStorage.removeItem(`${TEMPLATE_STORAGE_PREFIX}${code}`);
    } catch {
      // Ignore storage errors
    }
  }
  return [...DEFAULT_HANDOVER_CHECKLIST_TEMPLATE];
}

export function formatHandoverDateRu(isoDate: string): string {
  const match = String(isoDate || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return isoDate;
  return `${match[3]}.${match[2]}.${match[1]}`;
}

export function formatHandoverDateTimeRu(isoTimestamp?: string | null): string {
  if (!isoTimestamp) return '';
  const dt = new Date(isoTimestamp);
  if (Number.isNaN(dt.getTime())) return '';
  const dd = String(dt.getDate()).padStart(2, '0');
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const yyyy = dt.getFullYear();
  const hh = String(dt.getHours()).padStart(2, '0');
  const min = String(dt.getMinutes()).padStart(2, '0');
  return `${dd}.${mm}.${yyyy} в ${hh}:${min}`;
}
