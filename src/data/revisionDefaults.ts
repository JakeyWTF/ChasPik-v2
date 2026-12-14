import {
  InventoryItem,
  RevisionBundle,
  StorageZone,
  UNIT_OPTIONS,
  UnitType,
} from '../types/inventory';

export const DEFAULT_ZONE_NAMES: readonly string[] = [
  'Основной зал / Бар',
  'Склад 1',
  'Склад 2',
  'Холодильник 1',
  'Холодильник 2',
  'Морозильник бар',
  'Холодильник на бэке',
  'Рабочее место бар полки',
  'Рабочее место холодный цех',
];

export const PRIMARY_DEFAULT_ZONE_NAME = 'Основной зал / Бар';

export function createUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function createId(prefix = 'id'): string {
  return `${prefix}_${createUuid()}`;
}

export function formatDateRu(isoDate: string): string {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return isoDate;
  return `${match[3]}.${match[2]}.${match[1]}`;
}

export function formatDateFilename(isoDate: string): string {
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return isoDate;
  return `${match[3]}-${match[2]}-${match[1]}`;
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function roundDecimal(val: number): number {
  return Math.round(val * 1000) / 1000;
}

export function normalizeItemName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

export function makeCatalogKey(name: string, unit: UnitType): string {
  return `${normalizeItemName(name).toLowerCase()}__${unit}`;
}

export function normalizeUnit(raw?: string): UnitType {
  if (!raw) return 'шт';
  const cleaned = raw.trim().toLowerCase().replace(/\.$/, '');
  if ((UNIT_OPTIONS as readonly string[]).includes(cleaned)) {
    return cleaned as UnitType;
  }
  if (['шт', 'штук', 'штука', 'штуки', 'ед', 'pcs', 'pc'].includes(cleaned)) return 'шт';
  if (['л', 'литр', 'литра', 'литров', 'l', 'ltr'].includes(cleaned)) return 'л';
  if (['мл', 'миллилитр', 'миллилитров', 'ml'].includes(cleaned)) return 'мл';
  if (['кг', 'килограмм', 'килограмма', 'килограммов', 'kg'].includes(cleaned)) return 'кг';
  if (['г', 'гр', 'грамм', 'грамма', 'граммов', 'g', 'gr'].includes(cleaned)) return 'г';
  if (['бут', 'бутылка', 'бутылок', 'бутылки', 'бт', 'btl'].includes(cleaned)) return 'бут';
  if (
    ['уп', 'упак', 'упаковка', 'упаковок', 'пач', 'пачка', 'кор', 'коробка', 'pack'].includes(
      cleaned
    )
  ) {
    return 'уп';
  }
  return 'шт';
}

export function createDefaultZones(
  revisionId: string,
  nowIso: string,
  pointCode?: string
): StorageZone[] {
  return DEFAULT_ZONE_NAMES.map((name, index) => ({
    id: createUuid(),
    revision_id: revisionId,
    point_code: pointCode,
    name,
    sort_order: index,
    created_at: nowIso,
  }));
}

export interface CatalogEntry {
  key: string;
  name: string;
  code?: string;
  barcode?: string;
  unit: UnitType;
  sortOrder: number;
}

/**
 * Ensures every unique item in the revision exists in every zone with actual_qty defaulting to 0.
 * Removes orphaned items whose zone no longer exists.
 */
export function syncCatalogAcrossZones(bundle: RevisionBundle): RevisionBundle {
  const now = new Date().toISOString();
  const ensuredZones: StorageZone[] =
    bundle.zones.length > 0
      ? bundle.zones
      : [
          {
            id: createUuid(),
            revision_id: bundle.revision.id,
            point_code: bundle.revision.point_code,
            name: PRIMARY_DEFAULT_ZONE_NAME,
            sort_order: 0,
            created_at: now,
          },
        ];

  const validZoneIds = new Set(ensuredZones.map((z) => z.id));
  const sortedZones = [...ensuredZones].sort((a, b) => a.sort_order - b.sort_order);
  const sortedItems = [...bundle.items].sort((a, b) => a.sort_order - b.sort_order);

  const catalogMap = new Map<string, CatalogEntry>();
  const existingByZoneAndKey = new Map<string, InventoryItem>();

  for (const item of sortedItems) {
    const cleanName = normalizeItemName(item.name);
    if (!cleanName) continue;
    const key = makeCatalogKey(cleanName, item.unit);

    const existingCat = catalogMap.get(key);
    if (!existingCat) {
      catalogMap.set(key, {
        key,
        name: cleanName,
        code: item.code,
        barcode: item.barcode,
        unit: item.unit,
        sortOrder: catalogMap.size,
      });
    } else {
      if (!existingCat.code && item.code) existingCat.code = item.code;
      if (!existingCat.barcode && item.barcode) existingCat.barcode = item.barcode;
    }

    if (validZoneIds.has(item.zone_id)) {
      const composite = `${item.zone_id}::${key}`;
      const prev = existingByZoneAndKey.get(composite);
      const qty =
        item.actual_qty !== null && !Number.isNaN(item.actual_qty)
          ? roundDecimal(Math.max(0, item.actual_qty))
          : 0;

      if (!prev) {
        existingByZoneAndKey.set(composite, {
          ...item,
          name: catalogMap.get(key)!.name,
          code: item.code ?? catalogMap.get(key)!.code,
          barcode: item.barcode ?? catalogMap.get(key)!.barcode,
          actual_qty: qty,
        });
      } else {
        existingByZoneAndKey.set(composite, {
          ...prev,
          code: prev.code || item.code || catalogMap.get(key)!.code,
          barcode: prev.barcode || item.barcode || catalogMap.get(key)!.barcode,
          actual_qty: roundDecimal((prev.actual_qty ?? 0) + qty),
        });
      }
    }
  }

  const catalog = Array.from(catalogMap.values());
  const nextItems: InventoryItem[] = [];

  for (const zone of sortedZones) {
    for (const entry of catalog) {
      const composite = `${zone.id}::${entry.key}`;
      const existing = existingByZoneAndKey.get(composite);
      if (existing) {
        nextItems.push({
          ...existing,
          name: entry.name,
          code: existing.code ?? entry.code,
          barcode: existing.barcode ?? entry.barcode,
          unit: entry.unit,
          sort_order: entry.sortOrder,
        });
      } else {
        nextItems.push({
          id: createUuid(),
          revision_id: bundle.revision.id,
          zone_id: zone.id,
          point_code: bundle.revision.point_code,
          name: entry.name,
          code: entry.code,
          barcode: entry.barcode,
          unit: entry.unit,
          actual_qty: 0,
          sort_order: entry.sortOrder,
          updated_at: now,
        });
      }
    }
  }

  return {
    ...bundle,
    zones: sortedZones,
    items: nextItems,
  };
}
