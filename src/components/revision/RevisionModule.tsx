import { AlertCircle, ArrowLeft, Check, Loader2, Pencil, Plus, RefreshCw, Search, X } from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from '../../types';
import { triggerHaptic } from '../../lib/telegram';
import {
  formatDateRu,
  makeCatalogKey,
  normalizeItemName,
  PRIMARY_DEFAULT_ZONE_NAME,
  roundDecimal,
  syncCatalogAcrossZones,
} from '../../data/revisionDefaults';
import { exportRevisionToExcel, exportRevisionToPdf } from '../../services/exportService';
import { normalizeRevisionPointCode, revisionRepository } from '../../services/revisionService';
import {
  ExportFormat,
  ParsedImportItem,
  RevisionBlankMeta,
  RevisionBundle,
  RevisionSourceFormat,
  STEP_PRESETS,
  StepIncrement,
  UnitType,
  ZoneFilterSelection,
} from '../../types/inventory';
import { BottomActionBar } from './BottomActionBar';
import { ConsolidatedCatalogItem, ConsolidatedItemCard } from './ConsolidatedItemCard';
import { EmptyItemCard } from './EmptyItemCard';
import { HeaderBar } from './HeaderBar';
import { ImportPanel } from './ImportPanel';
import { InventoryItemCard } from './InventoryItemCard';
import { ZoneFilterBar } from './ZoneFilterBar';
import { AddItemModal } from './modals/AddItemModal';
import { AiScanModal } from './modals/AiScanModal';
import { ExportModal } from './modals/ExportModal';
import { RevisionManagerModal } from './modals/RevisionManagerModal';
import { SpreadsheetImportModal } from './modals/SpreadsheetImportModal';

interface RevisionModuleProps {
  currentUser: User | null;
  pointCode?: string;
  initialRevisionId?: string | null;
  onBack: () => void;
}

export const RevisionModule: React.FC<RevisionModuleProps> = ({
  currentUser,
  pointCode,
  initialRevisionId,
  onBack,
}) => {
  const resolvedPointCode = normalizeRevisionPointCode(
    pointCode ||
      (currentUser as (User & { point_code?: string }) | null)?.point_code ||
      currentUser?.workplace_code ||
      currentUser?.raw_point_code ||
      ''
  );

  const defaultVenueName =
    currentUser?.workplace_name || resolvedPointCode || 'Основная точка';

  const createdByLabel =
    currentUser?.name || currentUser?.username || currentUser?.telegram_id || null;

  const pointBadgeLabel =
    currentUser?.workplace_name &&
    resolvedPointCode &&
    currentUser.workplace_name !== resolvedPointCode
      ? `${currentUser.workplace_name} (${resolvedPointCode})`
      : currentUser?.workplace_name || resolvedPointCode;

  const [bundles, setBundles] = useState<RevisionBundle[]>([]);
  const [activeId, setActiveId] = useState<string>('');
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isSavingSnapshot, setIsSavingSnapshot] = useState(false);

  const [selectedFilter, setSelectedFilter] = useState<ZoneFilterSelection>('all');
  const [lastActiveRoomId, setLastActiveRoomId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [stepIncrement, setStepIncrement] = useState<StepIncrement>(1);
  const [isCustomStepOpen, setIsCustomStepOpen] = useState(false);
  const [customStepDraft, setCustomStepDraft] = useState('');
  const [justSaved, setJustSaved] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isFileImportOpen, setIsFileImportOpen] = useState(false);
  const [isAiScanOpen, setIsAiScanOpen] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isRevisionManagerOpen, setIsRevisionManagerOpen] = useState(false);

  const pendingQtyTimersRef = useRef<Map<string, number>>(new Map());
  const pendingQtyValuesRef = useRef<Map<string, number>>(new Map());

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  const flushPendingQtySaves = useCallback(async () => {
    if (!resolvedPointCode) return;
    const entries = Array.from(pendingQtyValuesRef.current.entries());
    if (entries.length === 0) return;

    for (const timerId of pendingQtyTimersRef.current.values()) {
      window.clearTimeout(timerId);
    }
    pendingQtyTimersRef.current.clear();
    pendingQtyValuesRef.current.clear();

    await Promise.all(
      entries.map(([itemId, qty]) =>
        revisionRepository.updateItemQty(resolvedPointCode, itemId, qty).catch((err) => {
          console.error('Failed to flush item qty save:', err);
          showToast(
            err instanceof Error ? err.message : 'Не удалось сохранить остаток в базу'
          );
        })
      )
    );
  }, [resolvedPointCode, showToast]);

  const scheduleQtySave = useCallback(
    (itemId: string, nextQty: number) => {
      if (!resolvedPointCode) return;
      const existingTimer = pendingQtyTimersRef.current.get(itemId);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
      }
      pendingQtyValuesRef.current.set(itemId, nextQty);
      const timerId = window.setTimeout(() => {
        pendingQtyTimersRef.current.delete(itemId);
        const latestQty = pendingQtyValuesRef.current.get(itemId);
        pendingQtyValuesRef.current.delete(itemId);
        if (latestQty === undefined) return;
        void revisionRepository.updateItemQty(resolvedPointCode, itemId, latestQty).catch((err) => {
          console.error('Failed to persist item qty:', err);
          showToast(
            err instanceof Error ? err.message : 'Не удалось сохранить остаток в базу'
          );
        });
      }, 400);
      pendingQtyTimersRef.current.set(itemId, timerId);
    },
    [resolvedPointCode, showToast]
  );

  useEffect(() => {
    return () => {
      void flushPendingQtySaves();
    };
  }, [flushPendingQtySaves]);

  const loadRevisions = useCallback(async () => {
    if (!resolvedPointCode) {
      setLoadError('Не удалось определить код точки. Выберите точку в профиле.');
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setLoadError(null);
    try {
      const loaded = await revisionRepository.listBundles(resolvedPointCode, {
        defaultVenueName,
        createdBy: createdByLabel,
      });
      setBundles(loaded);
      const savedActive = revisionRepository.getActiveRevisionId(resolvedPointCode);
      const resolvedActive =
        initialRevisionId && loaded.some((b) => b.revision.id === initialRevisionId)
          ? initialRevisionId
          : savedActive && loaded.some((b) => b.revision.id === savedActive)
            ? savedActive
            : loaded[0]?.revision.id || '';
      setActiveId(resolvedActive);
      if (resolvedActive) {
        revisionRepository.setActiveRevisionId(resolvedPointCode, resolvedActive);
      }
    } catch (err) {
      console.error('Failed to load revisions:', err);
      setLoadError(
        err instanceof Error ? err.message : 'Не удалось загрузить ревизии из Supabase.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [resolvedPointCode, defaultVenueName, createdByLabel, initialRevisionId]);

  useEffect(() => {
    void loadRevisions();
  }, [loadRevisions]);

  useEffect(() => {
    if (!toastMessage) return;
    const t = window.setTimeout(() => setToastMessage(null), 3200);
    return () => window.clearTimeout(t);
  }, [toastMessage]);

  useEffect(() => {
    if (!justSaved) return;
    const t = window.setTimeout(() => setJustSaved(false), 2200);
    return () => window.clearTimeout(t);
  }, [justSaved]);

  const activeBundle = useMemo(
    () => bundles.find((b) => b.revision.id === activeId) ?? bundles[0] ?? null,
    [bundles, activeId]
  );

  const updateActiveBundleState = useCallback(
    (updater: (current: RevisionBundle) => RevisionBundle) => {
      if (!activeBundle) return;
      const targetRevId = activeBundle.revision.id;
      setBundles((prev) =>
        prev.map((bundle) => (bundle.revision.id === targetRevId ? updater(bundle) : bundle))
      );
    },
    [activeBundle]
  );

  const sortedZones = useMemo(
    () =>
      activeBundle
        ? [...activeBundle.zones].sort((a, b) => a.sort_order - b.sort_order)
        : [],
    [activeBundle]
  );

  const zoneNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const z of sortedZones) {
      map.set(z.id, z.name);
    }
    return map;
  }, [sortedZones]);

  const primaryRoomId = useMemo(() => {
    if (lastActiveRoomId && sortedZones.some((z) => z.id === lastActiveRoomId)) {
      return lastActiveRoomId;
    }
    return sortedZones[0]?.id ?? '';
  }, [lastActiveRoomId, sortedZones]);

  const handleSelectFilter = (next: ZoneFilterSelection) => {
    setSelectedFilter(next);
    if (next !== 'all' && next !== 'empty') {
      setLastActiveRoomId(next);
    }
  };

  const enteredCountsByZone = useMemo(() => {
    const counts: Record<string, number> = {};
    if (!activeBundle) return counts;
    for (const item of activeBundle.items) {
      if ((item.actual_qty ?? 0) > 0) {
        counts[item.zone_id] = (counts[item.zone_id] ?? 0) + 1;
      }
    }
    return counts;
  }, [activeBundle]);

  const consolidatedCatalog = useMemo<ConsolidatedCatalogItem[]>(() => {
    if (!activeBundle) return [];
    const sortedItems = [...activeBundle.items].sort((a, b) => a.sort_order - b.sort_order);
    const zoneById = new Map(sortedZones.map((z) => [z.id, z]));

    const map = new Map<
      string,
      {
        key: string;
        name: string;
        unit: UnitType;
        sortOrder: number;
        itemsByZoneId: Map<string, (typeof activeBundle.items)[number]>;
      }
    >();

    for (const item of sortedItems) {
      if (!zoneById.has(item.zone_id)) continue;
      const cleanName = normalizeItemName(item.name);
      if (!cleanName) continue;
      const key = makeCatalogKey(cleanName, item.unit);
      let entry = map.get(key);
      if (!entry) {
        entry = {
          key,
          name: cleanName,
          unit: item.unit,
          sortOrder: item.sort_order,
          itemsByZoneId: new Map(),
        };
        map.set(key, entry);
      }
      entry.itemsByZoneId.set(item.zone_id, item);
    }

    return Array.from(map.values()).map((entry) => {
      let totalQty = 0;
      const zoneBreakdown: ConsolidatedCatalogItem['zoneBreakdown'] = [];
      for (const zone of sortedZones) {
        const zItem = entry.itemsByZoneId.get(zone.id);
        if (!zItem) continue;
        const qty = roundDecimal(Math.max(0, zItem.actual_qty ?? 0));
        totalQty = roundDecimal(totalQty + qty);
        zoneBreakdown.push({ zone, item: zItem, qty });
      }
      return {
        key: entry.key,
        name: entry.name,
        unit: entry.unit,
        totalQty,
        sortOrder: entry.sortOrder,
        zoneBreakdown,
      };
    });
  }, [activeBundle, sortedZones]);

  const totalCount = consolidatedCatalog.length;
  const enteredCount = useMemo(
    () => consolidatedCatalog.filter((entry) => entry.totalQty > 0).length,
    [consolidatedCatalog]
  );
  const emptyCatalogItems = useMemo(
    () => consolidatedCatalog.filter((entry) => entry.totalQty === 0),
    [consolidatedCatalog]
  );
  const emptyCount = emptyCatalogItems.length;

  const filteredConsolidated = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return consolidatedCatalog;
    return consolidatedCatalog.filter((entry) => entry.name.toLowerCase().includes(query));
  }, [consolidatedCatalog, searchQuery]);

  const filteredEmptyItems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return emptyCatalogItems;
    return emptyCatalogItems.filter((entry) => entry.name.toLowerCase().includes(query));
  }, [emptyCatalogItems, searchQuery]);

  const selectedRoom = useMemo(() => {
    if (selectedFilter === 'all' || selectedFilter === 'empty') return null;
    return sortedZones.find((z) => z.id === selectedFilter) ?? null;
  }, [sortedZones, selectedFilter]);

  const filteredRoomItems = useMemo(() => {
    if (!selectedRoom || !activeBundle) return [];
    const query = searchQuery.trim().toLowerCase();
    return activeBundle.items
      .filter((item) => {
        if (item.zone_id !== selectedRoom.id) return false;
        if (query && !item.name.toLowerCase().includes(query)) return false;
        return true;
      })
      .sort((a, b) => a.sort_order - b.sort_order);
  }, [activeBundle, selectedRoom, searchQuery]);

  // Zone CRUD (persisted to Supabase)
  const handleAddZone = async (name: string) => {
    if (!activeBundle || !resolvedPointCode) return;
    const cleanName = normalizeItemName(name);
    if (!cleanName) return;

    const existing = sortedZones.find((z) => z.name.toLowerCase() === cleanName.toLowerCase());
    if (existing) {
      handleSelectFilter(existing.id);
      showToast(`Комната «${existing.name}» уже существует`);
      return;
    }

    try {
      const catalogMetaByKey = new Map<
        string,
        { code?: string; barcode?: string; sortOrder: number }
      >();
      for (const it of activeBundle.items) {
        const key = makeCatalogKey(it.name, it.unit);
        const existingMeta = catalogMetaByKey.get(key);
        if (!existingMeta) {
          catalogMetaByKey.set(key, {
            code: it.code,
            barcode: it.barcode,
            sortOrder: it.sort_order,
          });
        } else {
          if (!existingMeta.code && it.code) existingMeta.code = it.code;
          if (!existingMeta.barcode && it.barcode) existingMeta.barcode = it.barcode;
        }
      }

      const { zone, createdItems } = await revisionRepository.addZone(
        resolvedPointCode,
        activeBundle.revision.id,
        cleanName,
        sortedZones.length,
        consolidatedCatalog.map((c) => {
          const meta = catalogMetaByKey.get(c.key);
          return {
            name: c.name,
            unit: c.unit,
            code: meta?.code,
            barcode: meta?.barcode,
            sortOrder: meta?.sortOrder ?? c.sortOrder,
          };
        })
      );

      updateActiveBundleState((curr) =>
        syncCatalogAcrossZones({
          ...curr,
          zones: [...curr.zones, zone],
          items: [...curr.items, ...createdItems],
        })
      );
      handleSelectFilter(zone.id);
      triggerHaptic('success');
      showToast(`Добавлена комната «${cleanName}»`);
    } catch (err) {
      triggerHaptic('error');
      showToast(err instanceof Error ? err.message : 'Не удалось создать комнату');
    }
  };

  const handleRenameZone = async (zoneId: string, newName: string) => {
    if (!resolvedPointCode) return;
    const clean = normalizeItemName(newName);
    if (!clean) return;

    try {
      await revisionRepository.renameZone(resolvedPointCode, zoneId, clean);
      updateActiveBundleState((curr) => ({
        ...curr,
        zones: curr.zones.map((z) => (z.id === zoneId ? { ...z, name: clean } : z)),
      }));
      showToast('Комната переименована');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось переименовать комнату');
    }
  };

  const handleDeleteZone = async (zoneId: string) => {
    if (!resolvedPointCode || sortedZones.length <= 1) return;
    const targetZone = sortedZones.find((z) => z.id === zoneId);
    if (!targetZone) return;

    try {
      await revisionRepository.deleteZone(resolvedPointCode, zoneId);
      updateActiveBundleState((curr) => ({
        ...curr,
        zones: curr.zones.filter((z) => z.id !== zoneId),
        items: curr.items.filter((item) => item.zone_id !== zoneId),
      }));
      if (selectedFilter === zoneId) {
        setSelectedFilter('all');
      }
      if (lastActiveRoomId === zoneId) {
        setLastActiveRoomId(null);
      }
      showToast(`Комната «${targetZone.name}» удалена · номенклатура в других местах сохранена`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось удалить комнату');
    }
  };

  // Item CRUD (persisted to Supabase)
  const handleAddManualItem = async (payload: {
    name: string;
    zoneId: string;
    unit: UnitType;
    actualQty: number;
  }) => {
    if (!activeBundle || !resolvedPointCode) return;
    const cleanName = normalizeItemName(payload.name);
    const key = makeCatalogKey(cleanName, payload.unit);
    const targetZoneId = payload.zoneId || primaryRoomId;
    const alreadyExists = consolidatedCatalog.some((c) => c.key === key);

    try {
      const { updatedItems, insertedItems } = await revisionRepository.addManualItem(
        resolvedPointCode,
        activeBundle.revision.id,
        activeBundle.zones,
        activeBundle.items,
        {
          name: cleanName,
          zoneId: targetZoneId,
          unit: payload.unit,
          actualQty: payload.actualQty,
        }
      );

      const updatedById = new Map(updatedItems.map((it) => [it.id, it]));
      updateActiveBundleState((curr) =>
        syncCatalogAcrossZones({
          ...curr,
          items: [
            ...curr.items.map((it) => updatedById.get(it.id) ?? it),
            ...insertedItems,
          ],
        })
      );
      triggerHaptic('success');
      showToast(
        alreadyExists
          ? `Позиция «${cleanName}» уже есть в справочнике · остаток обновлён`
          : `Позиция «${cleanName}» добавлена во все комнаты`
      );
    } catch (err) {
      triggerHaptic('error');
      showToast(err instanceof Error ? err.message : 'Не удалось добавить позицию');
    }
  };

  const handleUpdateQty = (itemId: string, nextQty: number) => {
    const now = new Date().toISOString();
    const safeQty = roundDecimal(Math.max(0, nextQty));
    updateActiveBundleState((curr) => ({
      ...curr,
      items: curr.items.map((item) =>
        item.id === itemId ? { ...item, actual_qty: safeQty, updated_at: now } : item
      ),
    }));
    scheduleQtySave(itemId, safeQty);
  };

  const handleSaveEmptyItemToZone = (itemId: string, nextQty: number, zoneName: string) => {
    handleUpdateQty(itemId, nextQty);
    showToast(`Записано ${roundDecimal(nextQty)} в «${zoneName}»`);
  };

  const handleUpdateCatalogUnit = async (
    name: string,
    prevUnit: UnitType,
    nextUnit: UnitType
  ) => {
    if (!activeBundle || !resolvedPointCode || prevUnit === nextUnit) return;
    const now = new Date().toISOString();
    const targetKey = makeCatalogKey(name, prevUnit);
    const targetItemIds = activeBundle.items
      .filter((it) => makeCatalogKey(it.name, it.unit) === targetKey)
      .map((it) => it.id);

    try {
      await revisionRepository.updateCatalogUnit(
        resolvedPointCode,
        activeBundle.revision.id,
        targetItemIds,
        nextUnit
      );
      updateActiveBundleState((curr) =>
        syncCatalogAcrossZones({
          ...curr,
          items: curr.items.map((item) =>
            makeCatalogKey(item.name, item.unit) === targetKey
              ? { ...item, unit: nextUnit, updated_at: now }
              : item
          ),
        })
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось обновить единицу измерения');
    }
  };

  const handleResetQtyInZone = (itemId: string) => {
    handleUpdateQty(itemId, 0);
    showToast('Остаток в текущей комнате обнулён');
  };

  const handleDeleteFromCatalog = async (name: string, unit: UnitType) => {
    if (!activeBundle || !resolvedPointCode) return;
    const targetKey = makeCatalogKey(name, unit);
    const matchingItems = activeBundle.items.filter(
      (item) => makeCatalogKey(item.name, item.unit) === targetKey
    );
    const idsToDelete = matchingItems.map((it) => it.id);

    for (const id of idsToDelete) {
      const timerId = pendingQtyTimersRef.current.get(id);
      if (timerId !== undefined) {
        window.clearTimeout(timerId);
        pendingQtyTimersRef.current.delete(id);
      }
      pendingQtyValuesRef.current.delete(id);
    }

    try {
      await revisionRepository.deleteCatalogItems(resolvedPointCode, idsToDelete);
      updateActiveBundleState((curr) => ({
        ...curr,
        items: curr.items.filter((item) => makeCatalogKey(item.name, item.unit) !== targetKey),
      }));
      showToast(`Позиция «${name}» удалена из всех комнат`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось удалить позицию');
    }
  };

  const handleConfirmBulkImport = async (
    rows: ParsedImportItem[],
    defaultTargetZoneId: string,
    incomingSourceFormat: RevisionSourceFormat,
    incomingBlankMeta?: RevisionBlankMeta
  ) => {
    if (!activeBundle || !resolvedPointCode) return;
    try {
      const {
        createdZones,
        updatedItems,
        createdItems,
        addedUniqueCount,
        updatedExistingCount,
        skippedDuplicatesCount,
      } = await revisionRepository.bulkImportItems(
        resolvedPointCode,
        activeBundle.revision.id,
        activeBundle.zones,
        activeBundle.items,
        rows,
        defaultTargetZoneId || primaryRoomId
      );

      const currentSourceFormat = activeBundle.revision.source_format ?? 'manual';
      const nextSourceFormat: RevisionSourceFormat =
        incomingSourceFormat === 'manual' &&
        (currentSourceFormat === 'pdf' || currentSourceFormat === 'excel')
          ? currentSourceFormat
          : incomingSourceFormat;

      const prevBlankMeta = activeBundle.revision.blank_meta;
      const mergedBlankMeta: RevisionBlankMeta | undefined =
        incomingBlankMeta?.layout === 'inventory_blank' || prevBlankMeta?.layout === 'inventory_blank'
          ? {
              layout: 'inventory_blank',
              docTitle: incomingBlankMeta?.docTitle || prevBlankMeta?.docTitle || 'Бланк инвентаризации',
              organization: incomingBlankMeta?.organization || prevBlankMeta?.organization,
              warehouse: incomingBlankMeta?.warehouse || prevBlankMeta?.warehouse,
              docDate: incomingBlankMeta?.docDate || prevBlankMeta?.docDate,
              hasCodeColumn: Boolean(
                incomingBlankMeta?.hasCodeColumn ||
                  prevBlankMeta?.hasCodeColumn ||
                  rows.some((r) => Boolean(r.code))
              ),
              hasBarcodeColumn: Boolean(
                incomingBlankMeta?.hasBarcodeColumn ||
                  prevBlankMeta?.hasBarcodeColumn ||
                  rows.some((r) => Boolean(r.barcode))
              ),
              hasNotesColumn: Boolean(
                incomingBlankMeta?.hasNotesColumn ?? prevBlankMeta?.hasNotesColumn ?? true
              ),
            }
          : incomingBlankMeta ?? prevBlankMeta;

      let updatedRevision: RevisionBundle['revision'] = {
        ...activeBundle.revision,
        source_format: nextSourceFormat,
        blank_meta: mergedBlankMeta,
      };
      const shouldPersistMeta =
        activeBundle.revision.source_format !== nextSourceFormat ||
        JSON.stringify(prevBlankMeta ?? null) !== JSON.stringify(mergedBlankMeta ?? null);

      if (shouldPersistMeta) {
        try {
          updatedRevision = await revisionRepository.updateRevisionMeta(
            resolvedPointCode,
            activeBundle.revision.id,
            {
              source_format: nextSourceFormat,
              blank_meta: mergedBlankMeta,
            }
          );
        } catch (metaErr) {
          console.warn('Failed to persist revision metadata to DB, kept local fallback:', metaErr);
        }
      }

      const updatedById = new Map(updatedItems.map((it) => [it.id, it]));
      updateActiveBundleState((curr) =>
        syncCatalogAcrossZones({
          ...curr,
          revision: updatedRevision,
          zones: [...curr.zones, ...createdZones],
          items: [
            ...curr.items.map((it) => updatedById.get(it.id) ?? it),
            ...createdItems,
          ],
        })
      );
      triggerHaptic('success');

      const summaryParts: string[] = [];
      if (addedUniqueCount > 0) summaryParts.push(`добавлено позиций: ${addedUniqueCount}`);
      if (updatedExistingCount > 0) summaryParts.push(`обновлено остатков: ${updatedExistingCount}`);
      if (skippedDuplicatesCount > 0) summaryParts.push(`дубликатов пропущено: ${skippedDuplicatesCount}`);

      showToast(
        summaryParts.length > 0
          ? summaryParts.join(' · ')
          : 'Все выбранные позиции уже присутствуют в справочнике'
      );
    } catch (err) {
      triggerHaptic('error');
      showToast(err instanceof Error ? err.message : 'Ошибка при сохранении импорта в базу');
    }
  };

  // Revision management
  const handleSelectRevision = async (revisionId: string) => {
    await flushPendingQtySaves();
    setActiveId(revisionId);
    if (resolvedPointCode) {
      revisionRepository.setActiveRevisionId(resolvedPointCode, revisionId);
    }
    setSelectedFilter('all');
    setLastActiveRoomId(null);
    setSearchQuery('');
  };

  const handleCreateRevision = async (options: {
    dateIso: string;
    venueName: string;
    copyZones: boolean;
  }) => {
    if (!resolvedPointCode) return;
    await flushPendingQtySaves();
    try {
      const created = await revisionRepository.createNewRevision(resolvedPointCode, {
        dateIso: options.dateIso,
        venueName: options.venueName,
        sourceFormat: 'manual',
        createdBy: createdByLabel,
        copyZonesFrom: options.copyZones && activeBundle ? activeBundle : undefined,
      });
      setBundles((prev) => [created, ...prev]);
      setActiveId(created.revision.id);
      setSelectedFilter('all');
      setLastActiveRoomId(null);
      setSearchQuery('');
      triggerHaptic('success');
      showToast(`Создана ревизия от ${formatDateRu(created.revision.revision_date)}`);
    } catch (err) {
      triggerHaptic('error');
      showToast(err instanceof Error ? err.message : 'Не удалось создать ревизию');
    }
  };

  const handleUpdateCurrentRevision = async (patch: {
    revision_date?: string;
    venue_name?: string;
  }) => {
    if (!activeBundle || !resolvedPointCode) return;
    try {
      const updated = await revisionRepository.updateRevisionMeta(
        resolvedPointCode,
        activeBundle.revision.id,
        patch
      );
      updateActiveBundleState((curr) => ({
        ...curr,
        revision: updated,
      }));
      showToast('Параметры ревизии обновлены');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось обновить параметры');
    }
  };

  const handleDeleteRevision = async (revisionId: string) => {
    if (!resolvedPointCode) return;
    await flushPendingQtySaves();
    try {
      await revisionRepository.deleteRevision(resolvedPointCode, revisionId);
      const updatedList = await revisionRepository.listBundles(resolvedPointCode, {
        defaultVenueName,
        createdBy: createdByLabel,
      });
      setBundles(updatedList);
      if (revisionId === activeId && updatedList[0]) {
        const nextActive = updatedList[0].revision.id;
        setActiveId(nextActive);
        revisionRepository.setActiveRevisionId(resolvedPointCode, nextActive);
        setSelectedFilter('all');
        setLastActiveRoomId(null);
      }
      showToast('Ревизия удалена');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Не удалось удалить ревизию');
    }
  };

  const handleSaveRevision = async () => {
    if (!activeBundle || !resolvedPointCode) return;
    setIsSavingSnapshot(true);
    try {
      await flushPendingQtySaves();
      const savedAt = await revisionRepository.touchRevisionSaved(
        resolvedPointCode,
        activeBundle.revision.id
      );
      updateActiveBundleState((curr) => ({
        ...curr,
        revision: {
          ...curr.revision,
          saved_at: savedAt,
          updated_at: savedAt,
        },
      }));
      setJustSaved(true);
      triggerHaptic('success');
      showToast('Ревизия сохранена в Supabase');
    } catch (err) {
      triggerHaptic('error');
      showToast(err instanceof Error ? err.message : 'Не удалось сохранить ревизию');
    } finally {
      setIsSavingSnapshot(false);
    }
  };

  const handleExport = async (format: ExportFormat) => {
    if (!activeBundle) return;
    await flushPendingQtySaves();
    try {
      if (format === 'xlsx') {
        const { fileName } = exportRevisionToExcel(activeBundle);
        showToast(`Файл ${fileName} выгружен`);
      } else {
        const { fileName } = exportRevisionToPdf(activeBundle);
        showToast(`PDF ${fileName} сформирован`);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Ошибка при формировании файла';
      showToast(message);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-[60vh] bg-[#0D1117] text-[#F0F6FC] rounded-3xl border border-[#30363D] px-4 py-12 flex flex-col items-center justify-center gap-3 text-center">
        <Loader2 className="w-7 h-7 animate-spin text-[#10B981]" />
        <p className="text-xs font-semibold text-[#8B949E]">Загрузка ревизий из базы...</p>
      </div>
    );
  }

  if (loadError || !activeBundle) {
    return (
      <div className="bg-[#0D1117] text-[#F0F6FC] rounded-3xl border border-[#30363D] p-4 space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#161B22] border border-[#30363D] text-xs font-semibold text-[#F0F6FC] cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5 text-[#60A5FA]" />
          <span>Назад в Premium</span>
        </button>

        <div className="p-4 rounded-2xl bg-red-500/10 border border-red-500/30 space-y-3 text-center">
          <AlertCircle className="w-7 h-7 text-red-400 mx-auto" />
          <p className="text-xs text-red-200 leading-relaxed">
            {loadError || 'Не удалось загрузить данные ревизий.'}
          </p>
          <button
            type="button"
            onClick={() => void loadRevisions()}
            className="min-h-[38px] px-4 rounded-xl bg-[#21262D] hover:bg-[#30363D] text-xs font-semibold text-[#F0F6FC] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Повторить</span>
          </button>
        </div>
      </div>
    );
  }

  const displayedCount =
    selectedFilter === 'all'
      ? filteredConsolidated.length
      : selectedFilter === 'empty'
      ? filteredEmptyItems.length
      : filteredRoomItems.length;

  return (
    <div className="min-h-full bg-[#0D1117] text-[#F0F6FC] pb-24">
      <div className="px-3 pt-3 space-y-3.5">
        <HeaderBar
          revision={activeBundle.revision}
          pointLabel={pointBadgeLabel}
          onBack={() => {
            triggerHaptic('light');
            void flushPendingQtySaves().finally(onBack);
          }}
          onOpenRevisionManager={() => setIsRevisionManagerOpen(true)}
        />

        <ImportPanel
          onOpenFileImport={() => setIsFileImportOpen(true)}
          onOpenAiScan={() => setIsAiScanOpen(true)}
        />

        {/* Search & Manual Add Row */}
        <section aria-label="Поиск и добавление позиции" className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[#8B949E] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Поиск позиции..."
              aria-label="Поиск позиции по названию"
              className="w-full min-h-[44px] pl-9 pr-8 rounded-xl bg-[#161B22] border border-[#30363D] focus:border-[#2563EB] text-sm text-[#F0F6FC] placeholder-[#8B949E] outline-none transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Очистить поиск"
                className="w-7 h-7 rounded-lg text-[#8B949E] hover:text-[#F0F6FC] flex items-center justify-center absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setIsAddModalOpen(true)}
            className="min-h-[44px] px-3 rounded-xl bg-[#10B981] hover:bg-[#059669] active:scale-[0.98] text-[#052E1E] text-xs font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>Добавить</span>
          </button>
        </section>

        <ZoneFilterBar
          zones={sortedZones}
          enteredCountsByZone={enteredCountsByZone}
          uniqueCatalogCount={totalCount}
          emptyCount={emptyCount}
          selectedFilter={selectedFilter}
          onSelectFilter={handleSelectFilter}
          onAddZone={(name) => void handleAddZone(name)}
          onRenameZone={(zoneId, newName) => void handleRenameZone(zoneId, newName)}
          onDeleteZone={(zoneId) => void handleDeleteZone(zoneId)}
        />

        {/* Items Section Header & Step Toggle */}
        <div className="space-y-2 pt-0.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#F0F6FC] truncate max-w-full">
              {selectedFilter === 'all'
                ? 'Сводный список позиций'
                : selectedFilter === 'empty'
                ? 'Пустые позиции (не введены)'
                : `Позиции: ${selectedRoom?.name ?? ''}`}{' '}
              <span className="tabular-nums text-[#8B949E]">({displayedCount})</span>
            </h2>

            {selectedFilter !== 'all' && (
              <div
                className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#161B22] border border-[#30363D] text-xs"
                role="group"
                aria-label="Шаг кнопок минус и плюс"
              >
                {STEP_PRESETS.map((preset) => {
                  const isActive = stepIncrement === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setStepIncrement(preset);
                        setIsCustomStepOpen(false);
                      }}
                      className={`min-h-[28px] px-2 py-0.5 rounded-lg tabular-nums font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        isActive
                          ? 'bg-[#2563EB] text-white'
                          : 'text-[#8B949E] hover:text-[#F0F6FC] hover:bg-[#21262D]'
                      }`}
                    >
                      ±{preset}
                    </button>
                  );
                })}

                {(() => {
                  const isCustomActive = !(STEP_PRESETS as readonly number[]).includes(
                    stepIncrement
                  );
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        setCustomStepDraft(String(stepIncrement));
                        setIsCustomStepOpen((prev) => !prev);
                      }}
                      title="Указать произвольный шаг"
                      className={`min-h-[28px] px-2 py-0.5 rounded-lg font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap cursor-pointer ${
                        isCustomActive || isCustomStepOpen
                          ? 'bg-[#10B981]/20 border border-[#10B981]/60 text-[#10B981]'
                          : 'text-[#8B949E] hover:text-[#F0F6FC] hover:bg-[#21262D]'
                      }`}
                    >
                      <Pencil className="w-3 h-3 shrink-0" />
                      <span className="tabular-nums">
                        {isCustomActive ? `±${stepIncrement}` : 'Свой'}
                      </span>
                    </button>
                  );
                })()}
              </div>
            )}
          </div>

          {selectedFilter !== 'all' && isCustomStepOpen && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const normalized = customStepDraft.replace(',', '.').trim();
                const parsed = Number(normalized);
                if (!Number.isNaN(parsed) && parsed > 0) {
                  setStepIncrement(roundDecimal(parsed));
                  setIsCustomStepOpen(false);
                }
              }}
              className="flex items-center gap-2 p-2.5 rounded-xl bg-[#161B22] border border-[#30363D]"
            >
              <span className="text-xs text-[#8B949E] whitespace-nowrap">Шаг (±):</span>
              <input
                type="number"
                inputMode="decimal"
                step="any"
                min="0.001"
                value={customStepDraft}
                onChange={(e) => setCustomStepDraft(e.target.value)}
                placeholder="Напр. 0.25 или 6"
                autoFocus
                className="flex-1 min-w-0 min-h-[38px] px-2.5 rounded-lg bg-[#0D1117] border border-[#30363D] focus:border-[#10B981] text-sm tabular-nums text-[#F0F6FC] placeholder-[#484F58] outline-none"
              />
              <button
                type="submit"
                className="min-h-[38px] px-3 rounded-lg bg-[#10B981] hover:bg-[#059669] text-[#052E1E] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Check className="w-3.5 h-3.5" />
                <span>ОК</span>
              </button>
              <button
                type="button"
                onClick={() => setIsCustomStepOpen(false)}
                aria-label="Закрыть ввод шага"
                className="w-9 h-[38px] rounded-lg bg-[#21262D] hover:bg-[#30363D] text-[#8B949E] hover:text-[#F0F6FC] flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </form>
          )}
        </div>

        {/* Items List */}
        {displayedCount === 0 ? (
          <div className="bg-[#161B22] border border-[#30363D] rounded-2xl p-6 text-center space-y-3">
            <p className="text-sm text-[#8B949E]">
              {searchQuery
                ? `По запросу «${searchQuery}» ничего не найдено.`
                : selectedFilter === 'empty'
                ? 'Все позиции ревизии уже заполнены — пустых позиций нет.'
                : 'Справочник ревизии пуст. Импортируйте бланк или добавьте первую позицию.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="min-h-[40px] px-4 rounded-xl bg-[#21262D] hover:bg-[#30363D] text-xs font-medium text-[#F0F6FC] cursor-pointer"
                >
                  Сбросить поиск
                </button>
              )}
              {selectedFilter === 'empty' && !searchQuery ? (
                <button
                  type="button"
                  onClick={() => handleSelectFilter('all')}
                  className="min-h-[40px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] text-xs font-semibold text-white cursor-pointer"
                >
                  Перейти ко всем местам
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(true)}
                  className="min-h-[40px] px-4 rounded-xl bg-[#10B981] hover:bg-[#059669] text-xs font-semibold text-[#052E1E] cursor-pointer"
                >
                  + Добавить позицию
                </button>
              )}
            </div>
          </div>
        ) : selectedFilter === 'all' ? (
          <div className="grid grid-cols-1 gap-2.5">
            {filteredConsolidated.map((entry) => (
              <ConsolidatedItemCard
                key={entry.key}
                entry={entry}
                onSelectZone={handleSelectFilter}
                onUpdateZoneItemQty={handleUpdateQty}
                onUpdateCatalogUnit={(name, prevUnit, nextUnit) =>
                  void handleUpdateCatalogUnit(name, prevUnit, nextUnit)
                }
                onDeleteFromCatalog={(name, unit) => void handleDeleteFromCatalog(name, unit)}
              />
            ))}
          </div>
        ) : selectedFilter === 'empty' ? (
          <div className="grid grid-cols-1 gap-2.5">
            {filteredEmptyItems.map((entry) => (
              <EmptyItemCard
                key={entry.key}
                entry={entry}
                zones={sortedZones}
                defaultTargetZoneId={primaryRoomId}
                stepIncrement={stepIncrement}
                onSaveToZone={handleSaveEmptyItemToZone}
                onUpdateCatalogUnit={(name, prevUnit, nextUnit) =>
                  void handleUpdateCatalogUnit(name, prevUnit, nextUnit)
                }
                onDeleteFromCatalog={(name, unit) => void handleDeleteFromCatalog(name, unit)}
              />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5">
            {filteredRoomItems.map((item) => (
              <InventoryItemCard
                key={item.id}
                item={item}
                zoneName={zoneNameById.get(item.zone_id) ?? PRIMARY_DEFAULT_ZONE_NAME}
                stepIncrement={stepIncrement}
                onUpdateQty={handleUpdateQty}
                onUpdateCatalogUnit={(name, prevUnit, nextUnit) =>
                  void handleUpdateCatalogUnit(name, prevUnit, nextUnit)
                }
                onResetQtyInZone={handleResetQtyInZone}
                onDeleteFromCatalog={(name, unit) => void handleDeleteFromCatalog(name, unit)}
              />
            ))}
          </div>
        )}

        {/* Embedded Bottom Action Bar (leaves ЧасПик bottom nav free) */}
        <BottomActionBar
          totalCount={totalCount}
          enteredCount={enteredCount}
          justSaved={justSaved}
          isSaving={isSavingSnapshot}
          onOpenExport={() => setIsExportOpen(true)}
          onSaveRevision={() => void handleSaveRevision()}
        />
      </div>

      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-24 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-xl bg-[#1C2128] border border-[#30363D] shadow-xl text-xs text-[#F0F6FC] max-w-[90vw] text-center"
        >
          {toastMessage}
        </div>
      )}

      <AddItemModal
        isOpen={isAddModalOpen}
        zones={sortedZones}
        defaultZoneId={selectedRoom?.id || primaryRoomId}
        onClose={() => setIsAddModalOpen(false)}
        onAdd={(payload) => void handleAddManualItem(payload)}
      />

      <SpreadsheetImportModal
        isOpen={isFileImportOpen}
        zones={sortedZones}
        defaultZoneId={selectedRoom?.id || primaryRoomId}
        onClose={() => setIsFileImportOpen(false)}
        onConfirmImport={(items, fallbackZoneId, sourceFormat, blankMeta) =>
          void handleConfirmBulkImport(items, fallbackZoneId, sourceFormat, blankMeta)
        }
      />

      <AiScanModal
        isOpen={isAiScanOpen}
        zones={sortedZones}
        defaultZoneId={selectedRoom?.id || primaryRoomId}
        onClose={() => setIsAiScanOpen(false)}
        onConfirmImport={(items, fallbackZoneId, sourceFormat, blankMeta) =>
          void handleConfirmBulkImport(items, fallbackZoneId, sourceFormat, blankMeta)
        }
      />

      <ExportModal
        isOpen={isExportOpen}
        bundle={activeBundle}
        onClose={() => setIsExportOpen(false)}
        onExport={(format) => void handleExport(format)}
      />

      <RevisionManagerModal
        isOpen={isRevisionManagerOpen}
        bundles={bundles}
        activeBundle={activeBundle}
        onClose={() => setIsRevisionManagerOpen(false)}
        onSelectRevision={(id) => void handleSelectRevision(id)}
        onCreateRevision={(opts) => void handleCreateRevision(opts)}
        onUpdateCurrentRevision={(patch) => void handleUpdateCurrentRevision(patch)}
        onDeleteRevision={(id) => void handleDeleteRevision(id)}
      />
    </div>
  );
};
