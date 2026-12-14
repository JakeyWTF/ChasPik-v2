import { Check, ClipboardPaste, FileSpreadsheet, Loader2, Sparkles, Upload, X } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import {
  detectRevisionSourceFormatFromFile,
  extractBlankMetaFromText,
  mapRevisionImportErrorToText,
  parsePlainTextLines,
  parseRevisionFileSmart,
  parseRevisionTextWithAiFallback,
} from '../../../services/importService';
import {
  ParsedImportItem,
  RevisionBlankMeta,
  RevisionSourceFormat,
  StorageZone,
  UNIT_OPTIONS,
  UnitType,
} from '../../../types/inventory';
import { ModalShell } from './ModalShell';

interface SpreadsheetImportModalProps {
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

export function SpreadsheetImportModal({
  isOpen,
  zones,
  defaultZoneId,
  onClose,
  onConfirmImport,
}: SpreadsheetImportModalProps) {
  const [mode, setMode] = useState<'file' | 'text'>('file');
  const [pastedText, setPastedText] = useState('');
  const [parsedItems, setParsedItems] = useState<ParsedImportItem[]>([]);
  const [fallbackZoneId, setFallbackZoneId] = useState(defaultZoneId);
  const [fileName, setFileName] = useState('');
  const [isParsing, setIsParsing] = useState(false);
  const [parsingLabel, setParsingLabel] = useState('Разбираем строки документа...');
  const [error, setError] = useState('');
  const [zeroItemsFallback, setZeroItemsFallback] = useState<{
    fileName: string;
    fallbackText: string;
    sourceFormat: RevisionSourceFormat;
    blankMeta?: RevisionBlankMeta;
  } | null>(null);
  const [importSourceFormat, setImportSourceFormat] = useState<RevisionSourceFormat>('manual');
  const [importBlankMeta, setImportBlankMeta] = useState<RevisionBlankMeta | undefined>(undefined);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (isOpen) {
      setMode('file');
      setPastedText('');
      setParsedItems([]);
      setFileName('');
      setError('');
      setZeroItemsFallback(null);
      setImportSourceFormat('manual');
      setImportBlankMeta(undefined);
      setIsParsing(false);
      setFallbackZoneId(defaultZoneId || zones[0]?.id || '');
    } else {
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    }
  }, [isOpen, defaultZoneId, zones]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const knownZoneNames = zones.map((z) => z.name);

  const handleCancelOperation = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsParsing(false);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setError('');
    setZeroItemsFallback(null);
    setParsedItems([]);
    setImportBlankMeta(undefined);
    setIsParsing(true);
    setParsingLabel(
      file.name.toLowerCase().endsWith('.pdf')
        ? 'Читаем PDF (или подготавливаем скан для ИИ)...'
        : 'Разбираем строки таблицы...'
    );
    const detectedFormat = detectRevisionSourceFormatFromFile(file);
    setImportSourceFormat(detectedFormat);
    setFileName(file.name);

    try {
      const result = await parseRevisionFileSmart(file, knownZoneNames, controller.signal);
      setImportSourceFormat(result.sourceFormat);
      setImportBlankMeta(result.blankMeta);
      if (result.status === 'success') {
        setParsedItems(result.items);
      } else {
        setZeroItemsFallback({
          fileName: result.fileName,
          fallbackText: result.fallbackText,
          sourceFormat: result.sourceFormat,
          blankMeta: result.blankMeta,
        });
      }
    } catch (err) {
      setError(mapRevisionImportErrorToText(err));
      setParsedItems([]);
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setIsParsing(false);
    }
  };

  const handleParseText = () => {
    setError('');
    setZeroItemsFallback(null);
    setImportSourceFormat('manual');
    const rows = parsePlainTextLines(pastedText, knownZoneNames);
    const meta = extractBlankMetaFromText(pastedText, rows);
    setImportBlankMeta(meta);
    if (rows.length === 0) {
      if (pastedText.trim().length >= 6) {
        setZeroItemsFallback({
          fileName: 'Вставленный текст',
          fallbackText: pastedText.trim(),
          sourceFormat: 'manual',
          blankMeta: meta,
        });
      } else {
        setError('Не удалось выделить позиции из текста. Укажите хотя бы одну товарную позицию.');
      }
    }
    setParsedItems(rows);
  };

  const runAiFallbackOnText = async (
    fileNameLabel: string,
    textToAnalyze: string,
    sourceFormat: RevisionSourceFormat,
    baseMeta?: RevisionBlankMeta
  ) => {
    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setError('');
    setIsParsing(true);
    setParsingLabel('Распознаём позиции через ИИ (до 25 сек)...');

    try {
      const items = await parseRevisionTextWithAiFallback(
        textToAnalyze,
        fileNameLabel,
        knownZoneNames,
        controller.signal
      );
      const textMeta = extractBlankMetaFromText(textToAnalyze, items);
      const mergedMeta: RevisionBlankMeta = {
        layout:
          baseMeta?.layout === 'inventory_blank' || textMeta.layout === 'inventory_blank'
            ? 'inventory_blank'
            : 'standard',
        docTitle: baseMeta?.docTitle || textMeta.docTitle,
        organization: baseMeta?.organization || textMeta.organization,
        warehouse: baseMeta?.warehouse || textMeta.warehouse,
        docDate: baseMeta?.docDate || textMeta.docDate,
        hasCodeColumn: Boolean(
          baseMeta?.hasCodeColumn || textMeta.hasCodeColumn || items.some((i) => Boolean(i.code))
        ),
        hasBarcodeColumn: Boolean(
          baseMeta?.hasBarcodeColumn ||
            textMeta.hasBarcodeColumn ||
            items.some((i) => Boolean(i.barcode))
        ),
        hasNotesColumn: Boolean(baseMeta?.hasNotesColumn || textMeta.hasNotesColumn),
      };
      setImportSourceFormat(sourceFormat);
      setImportBlankMeta(mergedMeta);
      setZeroItemsFallback(null);
      setParsedItems(items);
    } catch (err) {
      setError(mapRevisionImportErrorToText(err));
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setIsParsing(false);
    }
  };

  const handleRunAiFallback = async () => {
    if (!zeroItemsFallback) return;
    await runAiFallbackOnText(
      zeroItemsFallback.fileName,
      zeroItemsFallback.fallbackText,
      zeroItemsFallback.sourceFormat,
      zeroItemsFallback.blankMeta
    );
  };

  const toggleItem = (tempId: string) => {
    setParsedItems((prev) =>
      prev.map((it) => (it.tempId === tempId ? { ...it, selected: !it.selected } : it))
    );
  };

  const updateItemField = (
    tempId: string,
    patch: Partial<Pick<ParsedImportItem, 'name' | 'code' | 'barcode' | 'unit' | 'zoneName' | 'actualQty'>>
  ) => {
    setParsedItems((prev) =>
      prev.map((it) => (it.tempId === tempId ? { ...it, ...patch } : it))
    );
  };

  const selectedCount = parsedItems.filter((i) => i.selected && i.name.trim()).length;
  const hasExplicitFactRows = parsedItems.some(
    (i) => i.selected && typeof i.actualQty === 'number' && i.actualQty > 0
  );

  const handleConfirm = () => {
    const toAdd = parsedItems.filter((i) => i.selected && i.name.trim());
    if (toAdd.length === 0) return;
    onConfirmImport(toAdd, fallbackZoneId, importSourceFormat, importBlankMeta);
    onClose();
  };

  return (
    <ModalShell
      isOpen={isOpen}
      title="Импорт Excel / CSV / PDF / Текст"
      subtitle="Локальный парсер таблиц и PDF + резервное распознавание через ИИ"
      onClose={onClose}
      maxWidthClass="sm:max-w-2xl"
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#0D1117] border border-[#30363D] rounded-xl">
          <button
            type="button"
            disabled={isParsing}
            onClick={() => {
              setMode('file');
              setZeroItemsFallback(null);
              setError('');
            }}
            className={`min-h-[40px] rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              mode === 'file'
                ? 'bg-[#2563EB] text-white'
                : 'text-[#8B949E] hover:text-[#F0F6FC]'
            }`}
          >
            <FileSpreadsheet className="w-4 h-4 shrink-0" />
            <span>Файл (.xlsx, .csv, .pdf)</span>
          </button>
          <button
            type="button"
            disabled={isParsing}
            onClick={() => {
              setMode('text');
              setZeroItemsFallback(null);
              setError('');
            }}
            className={`min-h-[40px] rounded-lg text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              mode === 'text'
                ? 'bg-[#2563EB] text-white'
                : 'text-[#8B949E] hover:text-[#F0F6FC]'
            }`}
          >
            <ClipboardPaste className="w-4 h-4 shrink-0" />
            <span>Вставить текстом</span>
          </button>
        </div>

        {mode === 'file' ? (
          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.xlsm,.ods,.csv,.tsv,.txt,.md,.pdf"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isParsing}
              className="w-full min-h-[112px] rounded-xl border-2 border-dashed border-[#30363D] hover:border-[#2563EB] disabled:opacity-60 bg-[#0D1117] hover:bg-[#0D1117]/80 flex flex-col items-center justify-center gap-2 px-4 py-5 transition-colors cursor-pointer"
            >
              <Upload className="w-6 h-6 text-[#2563EB]" />
              <span className="text-sm font-medium text-[#F0F6FC] text-center">
                {isParsing
                  ? parsingLabel
                  : fileName
                  ? `Выбран файл: ${fileName} (нажмите, чтобы заменить)`
                  : 'Выбрать .xlsx, .xls, .csv, .txt или .pdf'}
              </span>
              <span className="text-xs text-[#8B949E] text-center">
                Кодировки UTF-8 / Windows-1251, текстовые и скан-PDF определяются автоматически
              </span>
            </button>
          </div>
        ) : (
          <div className="space-y-2.5">
            <textarea
              value={pastedText}
              onChange={(e) => setPastedText(e.target.value)}
              rows={5}
              placeholder={
                'Вставьте список или таблицу построчно, например:\nРом Bacardi 1л; бут; Склад 1\nКофе зерно Lavazza, кг, 3.5\nЛимоны свежие — кг'
              }
              className="w-full p-3 rounded-xl bg-[#0D1117] border border-[#30363D] focus:border-[#2563EB] text-sm text-[#F0F6FC] placeholder-[#484F58] outline-none"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleParseText}
                disabled={!pastedText.trim() || isParsing}
                className="min-h-[42px] px-4 rounded-xl bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-40 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
              >
                Распознать строки
              </button>
              {pastedText.trim().length >= 6 && !isParsing && (
                <button
                  type="button"
                  onClick={() =>
                    void runAiFallbackOnText('Вставленный текст', pastedText.trim(), 'manual')
                  }
                  className="min-h-[42px] px-3.5 rounded-xl bg-[#21262D] hover:bg-[#30363D] text-[#C9D1D9] text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#10B981]" />
                  <span>Разобрать через ИИ</span>
                </button>
              )}
            </div>
          </div>
        )}

        {isParsing && (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-4 rounded-xl bg-[#0D1117] border border-[#30363D]">
            <div className="flex items-center gap-3">
              <Loader2 className="w-5 h-5 text-[#2563EB] animate-spin shrink-0" />
              <span className="text-xs sm:text-sm text-[#C9D1D9]">{parsingLabel}</span>
            </div>
            <button
              type="button"
              onClick={handleCancelOperation}
              className="min-h-[36px] px-3 rounded-lg bg-[#21262D] hover:bg-[#30363D] text-xs font-medium text-[#F0F6FC] inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
              <span>Отмена</span>
            </button>
          </div>
        )}

        {zeroItemsFallback && !isParsing && (
          <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 space-y-2.5">
            <div className="text-xs sm:text-sm text-amber-200 leading-relaxed">
              Локальный парсер не нашёл стандартную таблицу позиций в «{zeroItemsFallback.fileName}».
              Вы можете запустить интеллектуальное распознавание текста через ИИ (до 25 сек).
            </div>
            <button
              type="button"
              onClick={() => void handleRunAiFallback()}
              className="min-h-[40px] px-4 rounded-xl bg-[#10B981] hover:bg-[#059669] text-[#052E1E] text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>Распознать через ИИ (до 25 сек)</span>
            </button>
          </div>
        )}

        {error && (
          <div className="text-xs sm:text-sm text-red-400 bg-red-500/10 border border-red-500/30 rounded-xl px-3.5 py-2.5">
            {error}
          </div>
        )}

        {parsedItems.length > 0 && !isParsing && (
          <div className="space-y-3 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs sm:text-sm font-medium text-[#F0F6FC]">
                Найдено позиций: <span className="tabular-nums">{parsedItems.length}</span> (выбрано{' '}
                <span className="tabular-nums text-[#10B981]">{selectedCount}</span>)
              </span>
              <div className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() =>
                    setParsedItems((prev) => prev.map((it) => ({ ...it, selected: true })))
                  }
                  className="text-[#60A5FA] hover:underline cursor-pointer"
                >
                  Выбрать все
                </button>
                <span className="text-[#30363D]">·</span>
                <button
                  type="button"
                  onClick={() =>
                    setParsedItems((prev) => prev.map((it) => ({ ...it, selected: false })))
                  }
                  className="text-[#8B949E] hover:text-[#F0F6FC] cursor-pointer"
                >
                  Снять все
                </button>
              </div>
            </div>

            <div className="bg-[#0D1117] border border-[#30363D] rounded-xl px-3 py-2 text-xs text-[#8B949E] space-y-2">
              <div>
                Новые позиции добавятся во все комнаты с остатком{' '}
                <span className="tabular-nums text-[#F0F6FC]">0</span> (дубликаты по названию и
                единице измерения объединяются).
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
              {parsedItems.map((item) => (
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
                    aria-label="Выбрать позицию"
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
                      title="Зона хранения из файла"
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
                Добавить ({selectedCount})
              </button>
            </div>
          </div>
        )}
      </div>
    </ModalShell>
  );
}
