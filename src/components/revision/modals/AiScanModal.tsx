import { Camera, Check, ImagePlus, Loader2, RotateCcw, X } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import {
  mapRevisionImportErrorToText,
  scanInventoryImageWithAI,
} from '../../../services/aiScanService';
import {
  ParsedImportItem,
  RevisionBlankMeta,
  RevisionSourceFormat,
  StorageZone,
  UNIT_OPTIONS,
  UnitType,
} from '../../../types/inventory';
import { ModalShell } from './ModalShell';

interface AiScanModalProps {
  isOpen: boolean;
  zones: StorageZone[];
  defaultZoneId: string;
  onClose: () => void;
  onConfirmImport: (
    items: ParsedImportItem[],
    fallbackZoneId: string,
    sourceFormat: RevisionSourceFormat,
    blankMeta?: RevisionBlankMeta
  ) => void;
}

export function AiScanModal({
  isOpen,
  zones,
  defaultZoneId,
  onClose,
  onConfirmImport,
}: AiScanModalProps) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [lastFile, setLastFile] = useState<File | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [error, setError] = useState('');
  const [scannedItems, setScannedItems] = useState<ParsedImportItem[]>([]);
  const [fallbackZoneId, setFallbackZoneId] = useState(defaultZoneId);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (isOpen) {
      setFallbackZoneId(defaultZoneId || zones[0]?.id || '');
      setScannedItems([]);
      setError('');
      setIsScanning(false);
      setLastFile(null);
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    } else {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    }
  }, [isOpen, defaultZoneId, zones]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const handleCancelScan = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsScanning(false);
  };

  const runScan = async (file: File) => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setError('');
    setIsScanning(true);
    setScannedItems([]);
    try {
      const items = await scanInventoryImageWithAI(
        file,
        zones.map((z) => z.name),
        controller.signal
      );
      if (items.length === 0) {
        setError('На изображении не найдено товарных позиций. Попробуйте более чёткое фото.');
      }
      setScannedItems(items);
    } catch (err) {
      setError(mapRevisionImportErrorToText(err));
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setIsScanning(false);
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(URL.createObjectURL(file));
    setLastFile(file);
    await runScan(file);
  };

  const toggleItem = (tempId: string) => {
    setScannedItems((prev) =>
      prev.map((it) => (it.tempId === tempId ? { ...it, selected: !it.selected } : it))
    );
  };

  const updateItemField = (
    tempId: string,
    patch: Partial<Pick<ParsedImportItem, 'name' | 'code' | 'barcode' | 'unit' | 'zoneName' | 'actualQty'>>
  ) => {
    setScannedItems((prev) =>
      prev.map((it) => (it.tempId === tempId ? { ...it, ...patch } : it))
    );
  };

  const selectedCount = scannedItems.filter((i) => i.selected && i.name.trim()).length;
  const hasExplicitFactRows = scannedItems.some(
    (i) => i.selected && typeof i.actualQty === 'number' && i.actualQty > 0
  );

  const handleConfirm = () => {
    const toAdd = scannedItems.filter((i) => i.selected && i.name.trim());
    if (toAdd.length === 0) return;
    const hasCodesOrBarcodes = toAdd.some((i) => Boolean(i.code || i.barcode));
    const blankMeta: RevisionBlankMeta | undefined = hasCodesOrBarcodes
      ? {
          layout: 'inventory_blank',
          docTitle: 'Бланк инвентаризации',
          hasCodeColumn: toAdd.some((i) => Boolean(i.code)),
          hasBarcodeColumn: toAdd.some((i) => Boolean(i.barcode)),
          hasNotesColumn: true,
        }
      : undefined;
    onConfirmImport(toAdd, fallbackZoneId, 'photo', blankMeta);
    onClose();
  };

  return (
    <ModalShell
      isOpen={isOpen}
      title="Сканирование бланка (ИИ)"
      subtitle="Сжимаем фото (1280px JPEG) и распознаём позиции с резервным каналом — проверьте перед добавлением"
      onClose={onClose}
      maxWidthClass="sm:max-w-2xl"
    >
      <div className="space-y-4">
        <input
          ref={cameraInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFileSelected}
          className="hidden"
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileSelected}
          className="hidden"
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => cameraInputRef.current?.click()}
            disabled={isScanning}
            className="min-h-[46px] px-4 py-2.5 rounded-xl bg-[#10B981] hover:bg-[#059669] disabled:opacity-50 text-[#052E1E] text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <Camera className="w-4 h-4 shrink-0" />
            <span>Сделать фото с камеры</span>
          </button>
          <button
            type="button"
            onClick={() => galleryInputRef.current?.click()}
            disabled={isScanning}
            className="min-h-[46px] px-4 py-2.5 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
          >
            <ImagePlus className="w-4 h-4 shrink-0" />
            <span>Выбрать фото / скан</span>
          </button>
        </div>

        {previewUrl && (
          <div className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-[#0D1117] border border-[#30363D]">
            <div className="flex items-center gap-3 min-w-0">
              <img
                src={previewUrl}
                alt="Предпросмотр бланка"
                className="w-12 h-12 rounded-lg object-cover border border-[#30363D] shrink-0"
              />
              <div className="min-w-0">
                <div className="text-xs font-medium text-[#F0F6FC] truncate">
                  {lastFile?.name || 'Снимок бланка'}
                </div>
                <div className="text-[11px] text-[#8B949E]">
                  {isScanning ? 'Распознавание (до 30 сек)...' : 'Обработано'}
                </div>
              </div>
            </div>
            {lastFile && !isScanning && (
              <button
                type="button"
                onClick={() => void runScan(lastFile)}
                className="min-h-[36px] px-3 rounded-lg bg-[#21262D] hover:bg-[#30363D] text-xs text-[#C9D1D9] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Повторить</span>
              </button>
            )}
          </div>
        )}

        {isScanning && (
          <div className="flex flex-col items-center justify-center gap-3 py-7 px-4 rounded-xl bg-[#0D1117] border border-[#30363D]">
            <div className="flex items-center gap-3">
              <Loader2 className="w-5 h-5 text-[#10B981] animate-spin" />
              <span className="text-sm text-[#C9D1D9]">
                Распознаём позиции и единицы измерения...
              </span>
            </div>
            <button
              type="button"
              onClick={handleCancelScan}
              className="min-h-[36px] px-3.5 rounded-lg bg-[#21262D] hover:bg-[#30363D] text-xs font-medium text-[#F0F6FC] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Отменить сканирование</span>
            </button>
          </div>
        )}

        {error && (
          <div className="text-xs sm:text-sm text-red-400 bg-red-500/10 border border-red-500/30 rounded-xl px-3.5 py-2.5">
            {error}
          </div>
        )}

        {scannedItems.length > 0 && !isScanning && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs sm:text-sm font-medium text-[#F0F6FC]">
                Предпросмотр: выбрано{' '}
                <span className="tabular-nums text-[#10B981]">
                  {selectedCount}/{scannedItems.length}
                </span>
              </span>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() =>
                    setScannedItems((prev) => prev.map((it) => ({ ...it, selected: true })))
                  }
                  className="text-[#60A5FA] hover:underline cursor-pointer"
                >
                  Выбрать все
                </button>
                <span className="text-[#30363D]">·</span>
                <button
                  type="button"
                  onClick={() =>
                    setScannedItems((prev) => prev.map((it) => ({ ...it, selected: false })))
                  }
                  className="text-[#8B949E] hover:text-[#F0F6FC] cursor-pointer"
                >
                  Снять все
                </button>
              </div>
            </div>

            <div className="bg-[#0D1117] border border-[#30363D] rounded-xl px-3 py-2 text-xs text-[#8B949E] space-y-2">
              <div>
                Распознанные позиции добавятся во все существующие комнаты с остатком{' '}
                <span className="tabular-nums text-[#F0F6FC]">0</span>.
              </div>
              {hasExplicitFactRows && zones.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[#21262D]">
                  <span className="text-[#C9D1D9]">Комната для строк с остатком без зоны:</span>
                  <select
                    value={fallbackZoneId}
                    onChange={(e) => setFallbackZoneId(e.target.value)}
                    className="bg-[#161B22] border border-[#30363D] rounded-lg px-2 py-1 text-xs text-[#F0F6FC] outline-none"
                  >
                    {zones.map((z) => (
                      <option key={z.id} value={z.id}>
                        {z.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
              {scannedItems.map((item) => (
                <div
                  key={item.tempId}
                  className={`flex flex-wrap sm:flex-nowrap items-center gap-2 p-2 rounded-xl border transition-colors ${
                    item.selected
                      ? 'bg-[#0D1117] border-[#30363D]'
                      : 'bg-[#0D1117]/40 border-[#30363D]/40 opacity-55'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleItem(item.tempId)}
                    aria-label="Выбрать распознанную позицию"
                    className={`w-7 h-7 rounded-lg border flex items-center justify-center shrink-0 cursor-pointer ${
                      item.selected
                        ? 'bg-[#10B981] border-[#10B981] text-[#052E1E]'
                        : 'border-[#30363D] text-transparent'
                    }`}
                  >
                    <Check className="w-4 h-4" />
                  </button>
                  <input
                    type="text"
                    value={item.name}
                    onChange={(e) => updateItemField(item.tempId, { name: e.target.value })}
                    className="flex-1 min-w-[140px] bg-transparent text-xs sm:text-sm text-[#F0F6FC] outline-none px-1"
                  />
                  {item.code && (
                    <span
                      title="Код / артикул из бланка"
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#161B22] border border-[#30363D] text-[11px] font-mono text-[#8B949E] max-w-[110px] truncate shrink-0"
                    >
                      <span className="truncate">{item.code}</span>
                      <button
                        type="button"
                        onClick={() => updateItemField(item.tempId, { code: undefined })}
                        aria-label="Убрать код"
                        className="text-[#8B949E] hover:text-[#F0F6FC] cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )}
                  {item.barcode && (
                    <span
                      title="Штрихкод из бланка"
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#161B22] border border-[#30363D] text-[11px] font-mono text-[#60A5FA] max-w-[120px] truncate shrink-0"
                    >
                      <span className="truncate">{item.barcode}</span>
                      <button
                        type="button"
                        onClick={() => updateItemField(item.tempId, { barcode: undefined })}
                        aria-label="Убрать штрихкод"
                        className="text-[#8B949E] hover:text-[#F0F6FC] cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )}
                  {item.zoneName && (
                    <span
                      title="Зона хранения из бланка"
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#161B22] border border-[#30363D] text-[11px] text-[#8B949E] max-w-[130px] truncate"
                    >
                      <span className="truncate">{item.zoneName}</span>
                      <button
                        type="button"
                        onClick={() => updateItemField(item.tempId, { zoneName: undefined })}
                        aria-label="Убрать зону"
                        className="text-[#8B949E] hover:text-[#F0F6FC] cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  )}
                  {typeof item.actualQty === 'number' && item.actualQty > 0 && (
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={item.actualQty}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        updateItemField(item.tempId, {
                          actualQty: Number.isFinite(v) && v > 0 ? v : undefined,
                        });
                      }}
                      title="Фактический остаток"
                      className="w-16 bg-[#161B22] border border-[#10B981]/40 rounded-lg px-1.5 py-1 text-xs tabular-nums text-[#10B981] text-right outline-none"
                    />
                  )}
                  <select
                    value={item.unit}
                    onChange={(e) =>
                      updateItemField(item.tempId, { unit: e.target.value as UnitType })
                    }
                    className="bg-[#161B22] border border-[#30363D] rounded-lg px-2 py-1 text-xs text-[#C9D1D9] outline-none shrink-0"
                  >
                    {UNIT_OPTIONS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 rounded-xl bg-[#21262D] hover:bg-[#30363D] text-sm font-medium text-[#C9D1D9] cursor-pointer"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                disabled={selectedCount === 0}
                className="min-h-[44px] px-5 rounded-xl bg-[#10B981] hover:bg-[#059669] disabled:opacity-40 text-[#052E1E] text-sm font-semibold cursor-pointer"
              >
                Добавить выбранные ({selectedCount})
              </button>
            </div>
          </div>
        )}
      </div>
    </ModalShell>
  );
}
