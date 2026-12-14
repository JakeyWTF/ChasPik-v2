import { supabase } from '../lib/supabase';
import {
  createDefaultZones,
  createUuid,
  formatDateRu,
  getTodayIsoDate,
  makeCatalogKey,
  normalizeItemName,
  normalizeUnit,
  roundDecimal,
  syncCatalogAcrossZones,
} from '../data/revisionDefaults';
import {
  InventoryItem,
  ParsedImportItem,
  Revision,
  RevisionBlankMeta,
  RevisionBundle,
  RevisionSourceFormat,
  StorageZone,
  UnitType,
} from '../types/inventory';

interface RevisionRow {
  id: string;
  point_code: string;
  title: string;
  revision_date: string;
  location_name: string | null;
  source_format?: string | null;
  blank_meta?: RevisionBlankMeta | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

interface RevisionZoneRow {
  id: string;
  revision_id: string;
  point_code: string;
  name: string;
  sort_order: number | null;
  created_at: string;
}

interface RevisionItemRow {
  id: string;
  revision_id: string;
  zone_id: string;
  point_code: string;
  name: string;
  code?: string | null;
  barcode?: string | null;
  unit: string | null;
  actual_qty: number | string | null;
  sort_order?: number | null;
  updated_at: string;
}

interface StoredItemTemplateMeta {
  code?: string;
  barcode?: string;
  sortOrder: number;
}

interface StoredRevisionTemplateData {
  blankMeta?: RevisionBlankMeta;
  catalogMeta?: Record<string, StoredItemTemplateMeta>;
}

export interface IRevisionRepository {
  listBundles(
    pointCode: string,
    options?: { defaultVenueName?: string; createdBy?: string | null }
  ): Promise<RevisionBundle[]>;
  getActiveRevisionId(pointCode: string): string | null;
  setActiveRevisionId(pointCode: string, revisionId: string): void;
  createNewRevision(
    pointCode: string,
    options: {
      dateIso?: string;
      venueName?: string;
      sourceFormat?: RevisionSourceFormat;
      blankMeta?: RevisionBlankMeta;
      createdBy?: string | null;
      copyZonesFrom?: RevisionBundle;
    }
  ): Promise<RevisionBundle>;
  updateRevisionMeta(
    pointCode: string,
    revisionId: string,
    patch: {
      revision_date?: string;
      venue_name?: string;
      title?: string;
      source_format?: RevisionSourceFormat;
      blank_meta?: RevisionBlankMeta;
    }
  ): Promise<Revision>;
  touchRevisionSaved(pointCode: string, revisionId: string): Promise<string>;
  deleteRevision(pointCode: string, revisionId: string): Promise<void>;
  addZone(
    pointCode: string,
    revisionId: string,
    name: string,
    sortOrder: number,
    existingCatalog: Array<{
      name: string;
      unit: UnitType;
      code?: string;
      barcode?: string;
      sortOrder?: number;
    }>
  ): Promise<{ zone: StorageZone; createdItems: InventoryItem[] }>;
  renameZone(pointCode: string, zoneId: string, name: string): Promise<void>;
  deleteZone(pointCode: string, zoneId: string): Promise<void>;
  addManualItem(
    pointCode: string,
    revisionId: string,
    zones: StorageZone[],
    existingItems: InventoryItem[],
    payload: { name: string; zoneId: string; unit: UnitType; actualQty: number }
  ): Promise<{ updatedItems: InventoryItem[]; insertedItems: InventoryItem[] }>;
  bulkImportItems(
    pointCode: string,
    revisionId: string,
    existingZones: StorageZone[],
    existingItems: InventoryItem[],
    rows: ParsedImportItem[],
    defaultTargetZoneId: string
  ): Promise<{
    createdZones: StorageZone[];
    updatedItems: InventoryItem[];
    createdItems: InventoryItem[];
    addedUniqueCount: number;
    updatedExistingCount: number;
    skippedDuplicatesCount: number;
  }>;
  updateItemQty(pointCode: string, itemId: string, actualQty: number): Promise<void>;
  updateCatalogUnit(
    pointCode: string,
    revisionId: string,
    itemIds: string[],
    nextUnit: UnitType
  ): Promise<void>;
  deleteCatalogItems(pointCode: string, itemIds: string[]): Promise<void>;
}

const ACTIVE_REVISION_STORAGE_PREFIX = 'chaspik_revision_active_v1_';
const SOURCE_FORMAT_STORAGE_PREFIX = 'chaspik_revision_source_format_v1_';
const TEMPLATE_STORAGE_PREFIX = 'chaspik_revision_template_v1_';
const BATCH_SIZE = 200;

let supportsSourceFormatColumn: boolean | null = null;
let supportsBlankMetaColumn: boolean | null = null;
let supportsItemTemplateColumns: boolean | null = null;

export function normalizeRevisionSourceFormat(raw?: unknown): RevisionSourceFormat {
  if (raw === 'pdf' || raw === 'excel' || raw === 'photo' || raw === 'manual') {
    return raw;
  }
  return 'manual';
}

function getSourceFormatFallback(revisionId: string): RevisionSourceFormat | null {
  try {
    const val = localStorage.getItem(`${SOURCE_FORMAT_STORAGE_PREFIX}${revisionId}`);
    if (val === 'pdf' || val === 'excel' || val === 'photo' || val === 'manual') {
      return val;
    }
    return null;
  } catch {
    return null;
  }
}

function setSourceFormatFallback(revisionId: string, format: RevisionSourceFormat): void {
  try {
    localStorage.setItem(`${SOURCE_FORMAT_STORAGE_PREFIX}${revisionId}`, format);
  } catch {
    // Ignore storage quota errors
  }
}

function removeSourceFormatFallback(revisionId: string): void {
  try {
    localStorage.removeItem(`${SOURCE_FORMAT_STORAGE_PREFIX}${revisionId}`);
  } catch {
    // Ignore storage errors
  }
}

function getRevisionTemplateFallback(revisionId: string): StoredRevisionTemplateData | null {
  try {
    const raw = localStorage.getItem(`${TEMPLATE_STORAGE_PREFIX}${revisionId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredRevisionTemplateData;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function setRevisionTemplateFallback(revisionId: string, data: StoredRevisionTemplateData): void {
  try {
    localStorage.setItem(`${TEMPLATE_STORAGE_PREFIX}${revisionId}`, JSON.stringify(data));
  } catch {
    // Ignore storage quota errors
  }
}

function mergeRevisionTemplateFallback(
  revisionId: string,
  patch: Partial<StoredRevisionTemplateData>
): void {
  const existing = getRevisionTemplateFallback(revisionId) ?? {};
  const next: StoredRevisionTemplateData = {
    blankMeta: patch.blankMeta ?? existing.blankMeta,
    catalogMeta: patch.catalogMeta
      ? { ...(existing.catalogMeta ?? {}), ...patch.catalogMeta }
      : existing.catalogMeta,
  };
  setRevisionTemplateFallback(revisionId, next);
}

function removeRevisionTemplateFallback(revisionId: string): void {
  try {
    localStorage.removeItem(`${TEMPLATE_STORAGE_PREFIX}${revisionId}`);
  } catch {
    // Ignore storage errors
  }
}

function getErrorText(err: unknown): string {
  const obj = (err && typeof err === 'object' ? err : {}) as {
    message?: string;
    details?: string;
    hint?: string;
    code?: string;
  };
  return [obj.code, obj.message, obj.details, obj.hint].filter(Boolean).join(' ');
}

function isMissingColumnError(err: unknown): boolean {
  const combined = getErrorText(err);
  return /42703|PGRST204|column .* does not exist|schema cache/i.test(combined);
}

function detectMissingRevisionColumns(err: unknown): void {
  const combined = getErrorText(err);
  if (/source_format/i.test(combined)) supportsSourceFormatColumn = false;
  if (/blank_meta/i.test(combined)) supportsBlankMetaColumn = false;
  if (!/source_format|blank_meta/i.test(combined) && isMissingColumnError(err)) {
    supportsSourceFormatColumn = false;
    supportsBlankMetaColumn = false;
  }
}

function isMissingItemTemplateColumnError(err: unknown): boolean {
  const combined = getErrorText(err);
  return (
    isMissingColumnError(err) ||
    /(?:sort_order|barcode|\bcode\b).*(?:does not exist|schema cache)/i.test(combined)
  );
}

export function normalizeRevisionPointCode(pointCode: string): string {
  return String(pointCode || '')
    .trim()
    .toUpperCase();
}

function formatSupabaseRevisionError(err: unknown, fallback: string): Error {
  const obj = (err && typeof err === 'object' ? err : {}) as {
    message?: string;
    details?: string;
    hint?: string;
    code?: string;
  };
  const parts = [obj.message, obj.details, obj.hint].filter(Boolean);
  const raw = parts.join(' ').trim();
  if (!raw) return new Error(fallback);
  if (/column .* does not exist|schema cache/i.test(raw)) {
    return new Error(`${fallback}: несовпадение колонок в базе Supabase (${raw})`);
  }
  return new Error(`${fallback}: ${raw}`);
}

function normalizeBlankMeta(raw: unknown): RevisionBlankMeta | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  if (obj.layout !== 'inventory_blank' && obj.layout !== 'standard') return undefined;
  return {
    layout: obj.layout,
    docTitle: typeof obj.docTitle === 'string' && obj.docTitle.trim() ? obj.docTitle.trim() : undefined,
    organization:
      typeof obj.organization === 'string' && obj.organization.trim()
        ? obj.organization.trim()
        : undefined,
    warehouse:
      typeof obj.warehouse === 'string' && obj.warehouse.trim() ? obj.warehouse.trim() : undefined,
    docDate: typeof obj.docDate === 'string' && obj.docDate.trim() ? obj.docDate.trim() : undefined,
    hasCodeColumn: Boolean(obj.hasCodeColumn),
    hasBarcodeColumn: Boolean(obj.hasBarcodeColumn),
    hasNotesColumn: Boolean(obj.hasNotesColumn),
  };
}

function mapRevisionRow(row: RevisionRow): Revision {
  const rowHasValidFormat =
    row.source_format === 'pdf' ||
    row.source_format === 'excel' ||
    row.source_format === 'photo' ||
    row.source_format === 'manual';

  const resolvedFormat: RevisionSourceFormat = rowHasValidFormat
    ? (row.source_format as RevisionSourceFormat)
    : getSourceFormatFallback(row.id) ?? 'manual';

  if (rowHasValidFormat) {
    setSourceFormatFallback(row.id, resolvedFormat);
  }

  const dbBlankMeta = normalizeBlankMeta(row.blank_meta);
  const fallbackTemplate = getRevisionTemplateFallback(row.id);
  const resolvedBlankMeta = dbBlankMeta ?? normalizeBlankMeta(fallbackTemplate?.blankMeta);
  if (dbBlankMeta) {
    mergeRevisionTemplateFallback(row.id, { blankMeta: dbBlankMeta });
  }

  return {
    id: row.id,
    point_code: row.point_code,
    title: row.title || `Ревизия от ${formatDateRu(row.revision_date)}`,
    revision_date: row.revision_date,
    venue_name: row.location_name || 'Основная точка',
    source_format: resolvedFormat,
    blank_meta: resolvedBlankMeta,
    created_by: row.created_by,
    saved_at: row.updated_at || null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function mapZoneRow(row: RevisionZoneRow, fallbackIndex: number): StorageZone {
  return {
    id: row.id,
    revision_id: row.revision_id,
    point_code: row.point_code,
    name: row.name,
    sort_order: typeof row.sort_order === 'number' ? row.sort_order : fallbackIndex,
    created_at: row.created_at,
  };
}

function mapItemRow(
  row: RevisionItemRow,
  sortOrder: number,
  extra?: { code?: string; barcode?: string }
): InventoryItem {
  const numericQty =
    row.actual_qty === null || row.actual_qty === undefined || row.actual_qty === ''
      ? 0
      : Number(row.actual_qty);
  const code = (row.code && row.code.trim()) || extra?.code || undefined;
  const barcode = (row.barcode && row.barcode.trim()) || extra?.barcode || undefined;

  return {
    id: row.id,
    revision_id: row.revision_id,
    zone_id: row.zone_id,
    point_code: row.point_code,
    name: row.name,
    code,
    barcode,
    unit: normalizeUnit(row.unit ?? undefined),
    actual_qty: Number.isNaN(numericQty) ? 0 : roundDecimal(Math.max(0, numericQty)),
    sort_order: sortOrder,
    updated_at: row.updated_at,
  };
}

function stripOptionalItemColumns(row: RevisionItemRow): RevisionItemRow {
  return {
    id: row.id,
    revision_id: row.revision_id,
    zone_id: row.zone_id,
    point_code: row.point_code,
    name: row.name,
    unit: row.unit,
    actual_qty: row.actual_qty,
    updated_at: row.updated_at,
  };
}

async function insertItemsInChunks(rows: RevisionItemRow[]): Promise<void> {
  if (rows.length === 0) return;
  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    const slice = rows.slice(i, i + BATCH_SIZE);
    const payload =
      supportsItemTemplateColumns === false ? slice.map(stripOptionalItemColumns) : slice;
    let { error } = await supabase.from('revision_items').insert(payload);
    if (error && supportsItemTemplateColumns !== false && isMissingItemTemplateColumnError(error)) {
      supportsItemTemplateColumns = false;
      ({ error } = await supabase
        .from('revision_items')
        .insert(slice.map(stripOptionalItemColumns)));
    } else if (!error && supportsItemTemplateColumns === null) {
      supportsItemTemplateColumns = true;
    }
    if (error) {
      throw formatSupabaseRevisionError(error, 'Не удалось сохранить позиции ревизии');
    }
  }
}

async function fetchRevisionRowsWithFallback(code: string): Promise<RevisionRow[]> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res =
      supportsSourceFormatColumn === false && supportsBlankMetaColumn === false
        ? await supabase
            .from('revisions')
            .select('id, point_code, title, revision_date, location_name, created_by, created_at, updated_at')
            .eq('point_code', code)
            .order('revision_date', { ascending: false })
            .order('created_at', { ascending: false })
        : supportsSourceFormatColumn === false
        ? await supabase
            .from('revisions')
            .select(
              'id, point_code, title, revision_date, location_name, blank_meta, created_by, created_at, updated_at'
            )
            .eq('point_code', code)
            .order('revision_date', { ascending: false })
            .order('created_at', { ascending: false })
        : supportsBlankMetaColumn === false
        ? await supabase
            .from('revisions')
            .select(
              'id, point_code, title, revision_date, location_name, source_format, created_by, created_at, updated_at'
            )
            .eq('point_code', code)
            .order('revision_date', { ascending: false })
            .order('created_at', { ascending: false })
        : await supabase
            .from('revisions')
            .select(
              'id, point_code, title, revision_date, location_name, source_format, blank_meta, created_by, created_at, updated_at'
            )
            .eq('point_code', code)
            .order('revision_date', { ascending: false })
            .order('created_at', { ascending: false });

    if (!res.error) {
      if (supportsSourceFormatColumn === null) supportsSourceFormatColumn = true;
      if (supportsBlankMetaColumn === null) supportsBlankMetaColumn = true;
      return (res.data ?? []) as RevisionRow[];
    }

    if (
      (supportsSourceFormatColumn !== false || supportsBlankMetaColumn !== false) &&
      isMissingColumnError(res.error)
    ) {
      detectMissingRevisionColumns(res.error);
      continue;
    }

    throw formatSupabaseRevisionError(res.error, 'Не удалось загрузить список ревизий');
  }
  return [];
}

async function fetchItemRowsWithFallback(code: string): Promise<RevisionItemRow[]> {
  const res =
    supportsItemTemplateColumns === false
      ? await supabase
          .from('revision_items')
          .select('id, revision_id, zone_id, point_code, name, unit, actual_qty, updated_at')
          .eq('point_code', code)
      : await supabase
          .from('revision_items')
          .select(
            'id, revision_id, zone_id, point_code, name, code, barcode, unit, actual_qty, sort_order, updated_at'
          )
          .eq('point_code', code);

  if (!res.error) {
    if (supportsItemTemplateColumns === null) supportsItemTemplateColumns = true;
    return (res.data ?? []) as RevisionItemRow[];
  }

  if (supportsItemTemplateColumns !== false && isMissingItemTemplateColumnError(res.error)) {
    supportsItemTemplateColumns = false;
    const retryRes = await supabase
      .from('revision_items')
      .select('id, revision_id, zone_id, point_code, name, unit, actual_qty, updated_at')
      .eq('point_code', code);
    if (retryRes.error) {
      throw formatSupabaseRevisionError(retryRes.error, 'Не удалось загрузить позиции ревизии');
    }
    return (retryRes.data ?? []) as RevisionItemRow[];
  }

  throw formatSupabaseRevisionError(res.error, 'Не удалось загрузить позиции ревизии');
}

class SupabaseRevisionRepository implements IRevisionRepository {
  getActiveRevisionId(pointCode: string): string | null {
    const code = normalizeRevisionPointCode(pointCode);
    if (!code) return null;
    try {
      return localStorage.getItem(`${ACTIVE_REVISION_STORAGE_PREFIX}${code}`);
    } catch {
      return null;
    }
  }

  setActiveRevisionId(pointCode: string, revisionId: string): void {
    const code = normalizeRevisionPointCode(pointCode);
    if (!code) return;
    try {
      localStorage.setItem(`${ACTIVE_REVISION_STORAGE_PREFIX}${code}`, revisionId);
    } catch {
      // Ignore storage quota errors
    }
  }

  async listBundles(
    pointCode: string,
    options?: { defaultVenueName?: string; createdBy?: string | null }
  ): Promise<RevisionBundle[]> {
    const code = normalizeRevisionPointCode(pointCode);
    if (!code) {
      throw new Error('Код точки (point_code) не указан.');
    }

    const [revRows, zonesRes, rawItemRows] = await Promise.all([
      fetchRevisionRowsWithFallback(code),
      supabase
        .from('revision_zones')
        .select('id, revision_id, point_code, name, sort_order, created_at')
        .eq('point_code', code)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true }),
      fetchItemRowsWithFallback(code),
    ]);

    if (zonesRes.error) {
      throw formatSupabaseRevisionError(zonesRes.error, 'Не удалось загрузить зоны ревизии');
    }

    if (revRows.length === 0) {
      const starter = await this.createNewRevision(code, {
        dateIso: getTodayIsoDate(),
        venueName: options?.defaultVenueName || 'Основная точка',
        createdBy: options?.createdBy ?? null,
      });
      this.setActiveRevisionId(code, starter.revision.id);
      return [starter];
    }

    const zonesByRev = new Map<string, StorageZone[]>();
    ((zonesRes.data ?? []) as RevisionZoneRow[]).forEach((row, idx) => {
      const list = zonesByRev.get(row.revision_id) ?? [];
      list.push(mapZoneRow(row, idx));
      zonesByRev.set(row.revision_id, list);
    });

    const rawItemsByRev = new Map<string, RevisionItemRow[]>();
    for (const row of rawItemRows) {
      const list = rawItemsByRev.get(row.revision_id) ?? [];
      list.push(row);
      rawItemsByRev.set(row.revision_id, list);
    }

    const itemsByRev = new Map<string, InventoryItem[]>();
    for (const [revId, revItems] of rawItemsByRev.entries()) {
      const templateData = getRevisionTemplateFallback(revId);
      const catalogMeta = templateData?.catalogMeta ?? {};

      const enriched = revItems.map((row) => {
        const normUnit = normalizeUnit(row.unit ?? undefined);
        const catKey = makeCatalogKey(row.name, normUnit);
        const fallbackMeta = catalogMeta[catKey];
        const resolvedCode =
          (typeof row.code === 'string' && row.code.trim()) || fallbackMeta?.code || undefined;
        const resolvedBarcode =
          (typeof row.barcode === 'string' && row.barcode.trim()) ||
          fallbackMeta?.barcode ||
          undefined;
        const resolvedSortOrder =
          typeof row.sort_order === 'number' && Number.isFinite(row.sort_order)
            ? row.sort_order
            : typeof fallbackMeta?.sortOrder === 'number' && Number.isFinite(fallbackMeta.sortOrder)
            ? fallbackMeta.sortOrder
            : null;
        return {
          row,
          resolvedCode,
          resolvedBarcode,
          resolvedSortOrder,
        };
      });

      enriched.sort((a, b) => {
        if (a.resolvedSortOrder !== null && b.resolvedSortOrder !== null) {
          if (a.resolvedSortOrder !== b.resolvedSortOrder) {
            return a.resolvedSortOrder - b.resolvedSortOrder;
          }
        } else if (a.resolvedSortOrder !== null) {
          return -1;
        } else if (b.resolvedSortOrder !== null) {
          return 1;
        }
        const nameCmp = a.row.name.localeCompare(b.row.name, 'ru');
        if (nameCmp !== 0) return nameCmp;
        return a.row.id.localeCompare(b.row.id);
      });

      const mappedItems = enriched.map((entry, idx) =>
        mapItemRow(
          entry.row,
          entry.resolvedSortOrder !== null ? entry.resolvedSortOrder : idx,
          {
            code: entry.resolvedCode,
            barcode: entry.resolvedBarcode,
          }
        )
      );
      itemsByRev.set(revId, mappedItems);
    }

    const bundles: RevisionBundle[] = [];
    for (const rRow of revRows) {
      const revision = mapRevisionRow(rRow);
      let zones = zonesByRev.get(rRow.id) ?? [];

      // Guarantee every revision has at least default zones persisted
      if (zones.length === 0) {
        const now = new Date().toISOString();
        zones = createDefaultZones(rRow.id, now, code);
        const zoneInsertRows: RevisionZoneRow[] = zones.map((z) => ({
          id: z.id,
          revision_id: z.revision_id,
          point_code: code,
          name: z.name,
          sort_order: z.sort_order,
          created_at: z.created_at,
        }));
        await supabase.from('revision_zones').insert(zoneInsertRows);
      }

      const rawItems = itemsByRev.get(rRow.id) ?? [];
      const existingIds = new Set(rawItems.map((it) => it.id));
      const synced = syncCatalogAcrossZones({ revision, zones, items: rawItems });

      // Persist any missing cross-zone cells generated by syncCatalogAcrossZones
      const missingCells = synced.items.filter((it) => !existingIds.has(it.id));
      if (missingCells.length > 0) {
        await insertItemsInChunks(
          missingCells.map((it) => ({
            id: it.id,
            revision_id: it.revision_id,
            zone_id: it.zone_id,
            point_code: code,
            name: it.name,
            code: it.code ?? null,
            barcode: it.barcode ?? null,
            unit: it.unit,
            actual_qty: it.actual_qty ?? 0,
            sort_order: it.sort_order,
            updated_at: it.updated_at,
          }))
        );
      }

      bundles.push(synced);
    }

    return bundles;
  }

  async createNewRevision(
    pointCode: string,
    options: {
      dateIso?: string;
      venueName?: string;
      sourceFormat?: RevisionSourceFormat;
      blankMeta?: RevisionBlankMeta;
      createdBy?: string | null;
      copyZonesFrom?: RevisionBundle;
    }
  ): Promise<RevisionBundle> {
    const code = normalizeRevisionPointCode(pointCode);
    if (!code) {
      throw new Error('Код точки (point_code) не указан.');
    }

    const now = new Date().toISOString();
    const dateIso = options.dateIso || getTodayIsoDate();
    const venueName = (options.venueName || '').trim() || 'Основная точка';
    const sourceFormat = normalizeRevisionSourceFormat(options.sourceFormat);
    const blankMeta = normalizeBlankMeta(options.blankMeta);
    const revisionId = createUuid();
    const title = `Ревизия от ${formatDateRu(dateIso)}`;

    setSourceFormatFallback(revisionId, sourceFormat);
    if (blankMeta) {
      mergeRevisionTemplateFallback(revisionId, { blankMeta });
    }

    const buildInsertPayload = (): RevisionRow => {
      const row: RevisionRow = {
        id: revisionId,
        point_code: code,
        title,
        revision_date: dateIso,
        location_name: venueName,
        created_by: options.createdBy ?? null,
        created_at: now,
        updated_at: now,
      };
      if (supportsSourceFormatColumn !== false) {
        row.source_format = sourceFormat;
      }
      if (supportsBlankMetaColumn !== false && blankMeta) {
        row.blank_meta = blankMeta;
      }
      return row;
    };

    let revError: unknown = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const res = await supabase.from('revisions').insert(buildInsertPayload());
      revError = res.error;
      if (!revError) break;
      if (
        (supportsSourceFormatColumn !== false || supportsBlankMetaColumn !== false) &&
        isMissingColumnError(revError)
      ) {
        detectMissingRevisionColumns(revError);
        continue;
      }
      break;
    }

    if (revError) {
      throw formatSupabaseRevisionError(revError, 'Не удалось создать новую ревизию');
    }

    const zones: StorageZone[] = options.copyZonesFrom?.zones.length
      ? [...options.copyZonesFrom.zones]
          .sort((a, b) => a.sort_order - b.sort_order)
          .map((z, idx) => ({
            id: createUuid(),
            revision_id: revisionId,
            point_code: code,
            name: z.name,
            sort_order: idx,
            created_at: now,
          }))
      : createDefaultZones(revisionId, now, code);

    const zoneRows: RevisionZoneRow[] = zones.map((z) => ({
      id: z.id,
      revision_id: revisionId,
      point_code: code,
      name: z.name,
      sort_order: z.sort_order,
      created_at: z.created_at,
    }));

    const { error: zoneError } = await supabase.from('revision_zones').insert(zoneRows);
    if (zoneError) {
      throw formatSupabaseRevisionError(zoneError, 'Не удалось создать зоны для новой ревизии');
    }

    this.setActiveRevisionId(code, revisionId);

    return {
      revision: mapRevisionRow({
        id: revisionId,
        point_code: code,
        title,
        revision_date: dateIso,
        location_name: venueName,
        source_format: sourceFormat,
        blank_meta: blankMeta ?? null,
        created_by: options.createdBy ?? null,
        created_at: now,
        updated_at: now,
      }),
      zones,
      items: [],
    };
  }

  async updateRevisionMeta(
    pointCode: string,
    revisionId: string,
    patch: {
      revision_date?: string;
      venue_name?: string;
      title?: string;
      source_format?: RevisionSourceFormat;
      blank_meta?: RevisionBlankMeta;
    }
  ): Promise<Revision> {
    const code = normalizeRevisionPointCode(pointCode);
    const now = new Date().toISOString();

    if (patch.source_format !== undefined) {
      setSourceFormatFallback(revisionId, normalizeRevisionSourceFormat(patch.source_format));
    }
    const normalizedBlankMeta = normalizeBlankMeta(patch.blank_meta);
    if (normalizedBlankMeta) {
      mergeRevisionTemplateFallback(revisionId, { blankMeta: normalizedBlankMeta });
    }

    let data: RevisionRow | null = null;
    let error: unknown = null;

    for (let attempt = 0; attempt < 3; attempt++) {
      const updatePayload: Record<string, unknown> = { updated_at: now };
      if (patch.revision_date !== undefined) {
        updatePayload.revision_date = patch.revision_date;
        updatePayload.title = patch.title || `Ревизия от ${formatDateRu(patch.revision_date)}`;
      } else if (patch.title !== undefined) {
        updatePayload.title = patch.title;
      }
      if (patch.venue_name !== undefined) {
        updatePayload.location_name = patch.venue_name;
      }
      if (patch.source_format !== undefined && supportsSourceFormatColumn !== false) {
        updatePayload.source_format = normalizeRevisionSourceFormat(patch.source_format);
      }
      if (normalizedBlankMeta && supportsBlankMetaColumn !== false) {
        updatePayload.blank_meta = normalizedBlankMeta;
      }

      const res =
        supportsSourceFormatColumn === false && supportsBlankMetaColumn === false
          ? await supabase
              .from('revisions')
              .update(updatePayload)
              .eq('id', revisionId)
              .eq('point_code', code)
              .select('id, point_code, title, revision_date, location_name, created_by, created_at, updated_at')
              .single()
          : supportsSourceFormatColumn === false
          ? await supabase
              .from('revisions')
              .update(updatePayload)
              .eq('id', revisionId)
              .eq('point_code', code)
              .select(
                'id, point_code, title, revision_date, location_name, blank_meta, created_by, created_at, updated_at'
              )
              .single()
          : supportsBlankMetaColumn === false
          ? await supabase
              .from('revisions')
              .update(updatePayload)
              .eq('id', revisionId)
              .eq('point_code', code)
              .select(
                'id, point_code, title, revision_date, location_name, source_format, created_by, created_at, updated_at'
              )
              .single()
          : await supabase
              .from('revisions')
              .update(updatePayload)
              .eq('id', revisionId)
              .eq('point_code', code)
              .select(
                'id, point_code, title, revision_date, location_name, source_format, blank_meta, created_by, created_at, updated_at'
              )
              .single();

      data = res.data as RevisionRow | null;
      error = res.error;

      if (!error) break;
      if (
        (supportsSourceFormatColumn !== false || supportsBlankMetaColumn !== false) &&
        isMissingColumnError(error)
      ) {
        detectMissingRevisionColumns(error);
        continue;
      }
      break;
    }

    if (error || !data) {
      throw formatSupabaseRevisionError(error, 'Не удалось обновить параметры ревизии');
    }

    const mapped = mapRevisionRow(data);
    if (patch.source_format !== undefined) {
      mapped.source_format = normalizeRevisionSourceFormat(patch.source_format);
    }
    if (normalizedBlankMeta) {
      mapped.blank_meta = normalizedBlankMeta;
    }
    return mapped;
  }

  async touchRevisionSaved(pointCode: string, revisionId: string): Promise<string> {
    const code = normalizeRevisionPointCode(pointCode);
    const now = new Date().toISOString();
    const { error } = await supabase
      .from('revisions')
      .update({ updated_at: now })
      .eq('id', revisionId)
      .eq('point_code', code);

    if (error) {
      throw formatSupabaseRevisionError(error, 'Не удалось сохранить отметку ревизии');
    }
    return now;
  }

  async deleteRevision(pointCode: string, revisionId: string): Promise<void> {
    const code = normalizeRevisionPointCode(pointCode);

    const { error: itemsErr } = await supabase
      .from('revision_items')
      .delete()
      .eq('revision_id', revisionId)
      .eq('point_code', code);
    if (itemsErr) {
      throw formatSupabaseRevisionError(itemsErr, 'Не удалось удалить позиции ревизии');
    }

    const { error: zonesErr } = await supabase
      .from('revision_zones')
      .delete()
      .eq('revision_id', revisionId)
      .eq('point_code', code);
    if (zonesErr) {
      throw formatSupabaseRevisionError(zonesErr, 'Не удалось удалить зоны ревизии');
    }

    const { error: revErr } = await supabase
      .from('revisions')
      .delete()
      .eq('id', revisionId)
      .eq('point_code', code);
    if (revErr) {
      throw formatSupabaseRevisionError(revErr, 'Не удалось удалить ревизию');
    }
    removeSourceFormatFallback(revisionId);
    removeRevisionTemplateFallback(revisionId);
  }

  async addZone(
    pointCode: string,
    revisionId: string,
    name: string,
    sortOrder: number,
    existingCatalog: Array<{
      name: string;
      unit: UnitType;
      code?: string;
      barcode?: string;
      sortOrder?: number;
    }>
  ): Promise<{ zone: StorageZone; createdItems: InventoryItem[] }> {
    const code = normalizeRevisionPointCode(pointCode);
    const now = new Date().toISOString();
    const zoneId = createUuid();
    const cleanName = normalizeItemName(name);

    const zoneRow: RevisionZoneRow = {
      id: zoneId,
      revision_id: revisionId,
      point_code: code,
      name: cleanName,
      sort_order: sortOrder,
      created_at: now,
    };

    const { error: zoneError } = await supabase.from('revision_zones').insert(zoneRow);
    if (zoneError) {
      throw formatSupabaseRevisionError(zoneError, 'Не удалось создать комнату хранения');
    }

    const createdItems: InventoryItem[] = existingCatalog.map((entry, idx) => ({
      id: createUuid(),
      revision_id: revisionId,
      zone_id: zoneId,
      point_code: code,
      name: entry.name,
      code: entry.code,
      barcode: entry.barcode,
      unit: entry.unit,
      actual_qty: 0,
      sort_order: typeof entry.sortOrder === 'number' ? entry.sortOrder : idx,
      updated_at: now,
    }));

    if (createdItems.length > 0) {
      await insertItemsInChunks(
        createdItems.map((it) => ({
          id: it.id,
          revision_id: revisionId,
          zone_id: zoneId,
          point_code: code,
          name: it.name,
          code: it.code ?? null,
          barcode: it.barcode ?? null,
          unit: it.unit,
          actual_qty: 0,
          sort_order: it.sort_order,
          updated_at: now,
        }))
      );
    }

    return {
      zone: mapZoneRow(zoneRow, sortOrder),
      createdItems,
    };
  }

  async renameZone(pointCode: string, zoneId: string, name: string): Promise<void> {
    const code = normalizeRevisionPointCode(pointCode);
    const cleanName = normalizeItemName(name);
    if (!cleanName) return;

    const { error } = await supabase
      .from('revision_zones')
      .update({ name: cleanName })
      .eq('id', zoneId)
      .eq('point_code', code);

    if (error) {
      throw formatSupabaseRevisionError(error, 'Не удалось переименовать комнату');
    }
  }

  async deleteZone(pointCode: string, zoneId: string): Promise<void> {
    const code = normalizeRevisionPointCode(pointCode);

    const { error: itemsErr } = await supabase
      .from('revision_items')
      .delete()
      .eq('zone_id', zoneId)
      .eq('point_code', code);
    if (itemsErr) {
      throw formatSupabaseRevisionError(itemsErr, 'Не удалось удалить позиции комнаты');
    }

    const { error: zoneErr } = await supabase
      .from('revision_zones')
      .delete()
      .eq('id', zoneId)
      .eq('point_code', code);
    if (zoneErr) {
      throw formatSupabaseRevisionError(zoneErr, 'Не удалось удалить комнату');
    }
  }

  async addManualItem(
    pointCode: string,
    revisionId: string,
    zones: StorageZone[],
    existingItems: InventoryItem[],
    payload: { name: string; zoneId: string; unit: UnitType; actualQty: number }
  ): Promise<{ updatedItems: InventoryItem[]; insertedItems: InventoryItem[] }> {
    const code = normalizeRevisionPointCode(pointCode);
    const now = new Date().toISOString();
    const cleanName = normalizeItemName(payload.name);
    const key = makeCatalogKey(cleanName, payload.unit);
    const safeQty = roundDecimal(Math.max(0, payload.actualQty));

    const matchingByZone = new Map<string, InventoryItem>();
    let existingCode: string | undefined;
    let existingBarcode: string | undefined;
    let existingSortOrder: number | undefined;

    for (const item of existingItems) {
      if (makeCatalogKey(item.name, item.unit) === key) {
        matchingByZone.set(item.zone_id, item);
        if (!existingCode && item.code) existingCode = item.code;
        if (!existingBarcode && item.barcode) existingBarcode = item.barcode;
        if (existingSortOrder === undefined && typeof item.sort_order === 'number') {
          existingSortOrder = item.sort_order;
        }
      }
    }

    if (matchingByZone.size > 0) {
      const updatedItems: InventoryItem[] = [];
      const insertedItems: InventoryItem[] = [];

      const targetExisting = matchingByZone.get(payload.zoneId);
      if (targetExisting) {
        await this.updateItemQty(code, targetExisting.id, safeQty);
        updatedItems.push({ ...targetExisting, actual_qty: safeQty, updated_at: now });
      }

      const nextOrder =
        existingSortOrder ??
        existingItems.reduce((max, it) => Math.max(max, it.sort_order), -1) + 1;

      for (const zone of zones) {
        if (!matchingByZone.has(zone.id)) {
          insertedItems.push({
            id: createUuid(),
            revision_id: revisionId,
            zone_id: zone.id,
            point_code: code,
            name: cleanName,
            code: existingCode,
            barcode: existingBarcode,
            unit: payload.unit,
            actual_qty: zone.id === payload.zoneId ? safeQty : 0,
            sort_order: nextOrder,
            updated_at: now,
          });
        }
      }

      if (insertedItems.length > 0) {
        await insertItemsInChunks(
          insertedItems.map((it) => ({
            id: it.id,
            revision_id: revisionId,
            zone_id: it.zone_id,
            point_code: code,
            name: it.name,
            code: it.code ?? null,
            barcode: it.barcode ?? null,
            unit: it.unit,
            actual_qty: it.actual_qty ?? 0,
            sort_order: it.sort_order,
            updated_at: now,
          }))
        );
      }

      return { updatedItems, insertedItems };
    }

    const nextOrder = existingItems.reduce((max, it) => Math.max(max, it.sort_order), -1) + 1;
    mergeRevisionTemplateFallback(revisionId, {
      catalogMeta: {
        [key]: {
          sortOrder: nextOrder,
        },
      },
    });

    const insertedItems: InventoryItem[] = zones.map((zone) => ({
      id: createUuid(),
      revision_id: revisionId,
      zone_id: zone.id,
      point_code: code,
      name: cleanName,
      unit: payload.unit,
      actual_qty: zone.id === payload.zoneId ? safeQty : 0,
      sort_order: nextOrder,
      updated_at: now,
    }));

    await insertItemsInChunks(
      insertedItems.map((it) => ({
        id: it.id,
        revision_id: revisionId,
        zone_id: it.zone_id,
        point_code: code,
        name: it.name,
        code: null,
        barcode: null,
        unit: it.unit,
        actual_qty: it.actual_qty ?? 0,
        sort_order: it.sort_order,
        updated_at: now,
      }))
    );

    return { updatedItems: [], insertedItems };
  }

  async bulkImportItems(
    pointCode: string,
    revisionId: string,
    existingZones: StorageZone[],
    existingItems: InventoryItem[],
    rows: ParsedImportItem[],
    defaultTargetZoneId: string
  ): Promise<{
    createdZones: StorageZone[];
    updatedItems: InventoryItem[];
    createdItems: InventoryItem[];
    addedUniqueCount: number;
    updatedExistingCount: number;
    skippedDuplicatesCount: number;
  }> {
    const code = normalizeRevisionPointCode(pointCode);
    const now = new Date().toISOString();

    const workingZones = [...existingZones];
    const createdZones: StorageZone[] = [];

    const ensureZoneId = (zoneName?: string): string => {
      if (!zoneName || !zoneName.trim()) {
        return defaultTargetZoneId || workingZones[0]?.id || '';
      }
      const trimmed = normalizeItemName(zoneName);
      const found = workingZones.find(
        (z) =>
          z.name.toLowerCase() === trimmed.toLowerCase() ||
          z.name.toLowerCase().includes(trimmed.toLowerCase())
      );
      if (found) return found.id;

      const newZone: StorageZone = {
        id: createUuid(),
        revision_id: revisionId,
        point_code: code,
        name: trimmed,
        sort_order: workingZones.length,
        created_at: now,
      };
      workingZones.push(newZone);
      createdZones.push(newZone);
      return newZone.id;
    };

    const existingCatalogKeys = new Set(
      existingItems.map((it) => makeCatalogKey(it.name, it.unit))
    );
    const existingItemByComposite = new Map<string, InventoryItem>();
    for (const it of existingItems) {
      existingItemByComposite.set(`${it.zone_id}::${makeCatalogKey(it.name, it.unit)}`, it);
    }

    let nextOrder = existingItems.reduce((max, it) => Math.max(max, it.sort_order), -1) + 1;
    let addedUniqueCount = 0;
    let updatedExistingCount = 0;
    let skippedDuplicatesCount = 0;

    // Deduplicate incoming rows within batch while preserving exact row order and code/barcode
    const newCatalogEntries = new Map<
      string,
      { name: string; code?: string; barcode?: string; unit: UnitType; sortOrder: number }
    >();
    const incomingMetaByKey = new Map<string, { code?: string; barcode?: string }>();
    const explicitQtyByZoneAndKey = new Map<string, number>();
    const batchSeenCatalogKeys = new Set<string>();

    for (const row of rows) {
      const cleanName = normalizeItemName(row.name);
      if (!cleanName) continue;
      const targetZoneId = ensureZoneId(row.zoneName);
      const key = makeCatalogKey(cleanName, row.unit);
      const rowCode = row.code?.trim() || undefined;
      const rowBarcode = row.barcode?.trim() || undefined;
      const hasExplicitQty =
        typeof row.actualQty === 'number' && Number.isFinite(row.actualQty) && row.actualQty > 0;
      const qtyVal = hasExplicitQty ? roundDecimal(row.actualQty!) : 0;

      if (rowCode || rowBarcode) {
        const prevMeta = incomingMetaByKey.get(key) ?? {};
        incomingMetaByKey.set(key, {
          code: prevMeta.code || rowCode,
          barcode: prevMeta.barcode || rowBarcode,
        });
      }

      if (hasExplicitQty && targetZoneId) {
        const composite = `${targetZoneId}::${key}`;
        explicitQtyByZoneAndKey.set(
          composite,
          roundDecimal((explicitQtyByZoneAndKey.get(composite) ?? 0) + qtyVal)
        );
      }

      if (existingCatalogKeys.has(key)) {
        if (!hasExplicitQty) {
          skippedDuplicatesCount++;
        }
        continue;
      }

      if (!batchSeenCatalogKeys.has(key)) {
        batchSeenCatalogKeys.add(key);
        addedUniqueCount++;
        newCatalogEntries.set(key, {
          name: cleanName,
          code: rowCode,
          barcode: rowBarcode,
          unit: row.unit,
          sortOrder: nextOrder++,
        });
      } else {
        const existingBatch = newCatalogEntries.get(key);
        if (existingBatch) {
          if (!existingBatch.code && rowCode) existingBatch.code = rowCode;
          if (!existingBatch.barcode && rowBarcode) existingBatch.barcode = rowBarcode;
        }
      }
    }

    if (createdZones.length > 0) {
      const { error: zErr } = await supabase.from('revision_zones').insert(
        createdZones.map((z) => ({
          id: z.id,
          revision_id: revisionId,
          point_code: code,
          name: z.name,
          sort_order: z.sort_order,
          created_at: z.created_at,
        }))
      );
      if (zErr) {
        throw formatSupabaseRevisionError(zErr, 'Не удалось создать зоны при импорте');
      }
    }

    // Update existing catalog rows if imported row carried actualQty > 0 or newly discovered code/barcode
    const updatedItemsMap = new Map<string, InventoryItem>();
    for (const [composite, explicitQty] of explicitQtyByZoneAndKey.entries()) {
      const existingItem = existingItemByComposite.get(composite);
      if (existingItem) {
        await this.updateItemQty(code, existingItem.id, explicitQty);
        const key = makeCatalogKey(existingItem.name, existingItem.unit);
        const incomingMeta = incomingMetaByKey.get(key);
        updatedItemsMap.set(existingItem.id, {
          ...existingItem,
          code: existingItem.code || incomingMeta?.code,
          barcode: existingItem.barcode || incomingMeta?.barcode,
          actual_qty: explicitQty,
          updated_at: now,
        });
        updatedExistingCount++;
      }
    }

    for (const existingItem of existingItems) {
      const key = makeCatalogKey(existingItem.name, existingItem.unit);
      const incomingMeta = incomingMetaByKey.get(key);
      if (!incomingMeta) continue;
      const nextCode = existingItem.code || incomingMeta.code;
      const nextBarcode = existingItem.barcode || incomingMeta.barcode;
      if (nextCode !== existingItem.code || nextBarcode !== existingItem.barcode) {
        const currentUpdated = updatedItemsMap.get(existingItem.id) ?? existingItem;
        updatedItemsMap.set(existingItem.id, {
          ...currentUpdated,
          code: nextCode,
          barcode: nextBarcode,
        });
      }
    }
    const updatedItems = Array.from(updatedItemsMap.values());

    const existingCells = new Set(existingItemByComposite.keys());

    // Build full catalog to ensure all zones have every item (new + backfilled zones)
    const fullCatalogMap = new Map<
      string,
      { name: string; code?: string; barcode?: string; unit: UnitType; sortOrder: number }
    >();
    for (const it of existingItems) {
      const cleanName = normalizeItemName(it.name);
      if (!cleanName) continue;
      const key = makeCatalogKey(cleanName, it.unit);
      const incomingMeta = incomingMetaByKey.get(key);
      if (!fullCatalogMap.has(key)) {
        fullCatalogMap.set(key, {
          name: cleanName,
          code: it.code || incomingMeta?.code,
          barcode: it.barcode || incomingMeta?.barcode,
          unit: it.unit,
          sortOrder: it.sort_order,
        });
      }
    }
    for (const [key, entry] of newCatalogEntries.entries()) {
      if (!fullCatalogMap.has(key)) {
        fullCatalogMap.set(key, entry);
      }
    }

    const catalogMetaToPersist: Record<string, StoredItemTemplateMeta> = {};
    for (const [key, entry] of fullCatalogMap.entries()) {
      catalogMetaToPersist[key] = {
        code: entry.code,
        barcode: entry.barcode,
        sortOrder: entry.sortOrder,
      };
    }
    mergeRevisionTemplateFallback(revisionId, { catalogMeta: catalogMetaToPersist });

    const createdItems: InventoryItem[] = [];
    for (const zone of workingZones) {
      for (const [key, entry] of fullCatalogMap.entries()) {
        const composite = `${zone.id}::${key}`;
        if (existingCells.has(composite)) continue;
        existingCells.add(composite);
        const explicitQty = explicitQtyByZoneAndKey.get(composite) ?? 0;
        createdItems.push({
          id: createUuid(),
          revision_id: revisionId,
          zone_id: zone.id,
          point_code: code,
          name: entry.name,
          code: entry.code,
          barcode: entry.barcode,
          unit: entry.unit,
          actual_qty: explicitQty,
          sort_order: entry.sortOrder,
          updated_at: now,
        });
      }
    }

    if (createdItems.length > 0) {
      await insertItemsInChunks(
        createdItems.map((it) => ({
          id: it.id,
          revision_id: revisionId,
          zone_id: it.zone_id,
          point_code: code,
          name: it.name,
          code: it.code ?? null,
          barcode: it.barcode ?? null,
          unit: it.unit,
          actual_qty: it.actual_qty ?? 0,
          sort_order: it.sort_order,
          updated_at: now,
        }))
      );
    }

    return {
      createdZones,
      updatedItems,
      createdItems,
      addedUniqueCount,
      updatedExistingCount,
      skippedDuplicatesCount,
    };
  }

  async updateItemQty(pointCode: string, itemId: string, actualQty: number): Promise<void> {
    const code = normalizeRevisionPointCode(pointCode);
    const safeQty = roundDecimal(Math.max(0, actualQty));
    const now = new Date().toISOString();

    const { error } = await supabase
      .from('revision_items')
      .update({ actual_qty: safeQty, updated_at: now })
      .eq('id', itemId)
      .eq('point_code', code);

    if (error) {
      throw formatSupabaseRevisionError(error, 'Не удалось обновить остаток позиции');
    }
  }

  async updateCatalogUnit(
    pointCode: string,
    revisionId: string,
    itemIds: string[],
    nextUnit: UnitType
  ): Promise<void> {
    const code = normalizeRevisionPointCode(pointCode);
    if (itemIds.length === 0) return;
    const now = new Date().toISOString();

    for (let i = 0; i < itemIds.length; i += BATCH_SIZE) {
      const slice = itemIds.slice(i, i + BATCH_SIZE);
      const { error } = await supabase
        .from('revision_items')
        .update({ unit: nextUnit, updated_at: now })
        .eq('revision_id', revisionId)
        .eq('point_code', code)
        .in('id', slice);

      if (error) {
        throw formatSupabaseRevisionError(error, 'Не удалось изменить единицу измерения');
      }
    }
  }

  async deleteCatalogItems(pointCode: string, itemIds: string[]): Promise<void> {
    const code = normalizeRevisionPointCode(pointCode);
    if (itemIds.length === 0) return;

    for (let i = 0; i < itemIds.length; i += BATCH_SIZE) {
      const slice = itemIds.slice(i, i + BATCH_SIZE);
      const { error } = await supabase
        .from('revision_items')
        .delete()
        .eq('point_code', code)
        .in('id', slice);

      if (error) {
        throw formatSupabaseRevisionError(error, 'Не удалось удалить позицию из базы');
      }
    }
  }
}

export const revisionRepository: IRevisionRepository = new SupabaseRevisionRepository();
