import { Check, Download, FileSpreadsheet, FileText } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { formatDateFilename, formatDateRu } from '../../../data/revisionDefaults';
import {
  buildConsolidatedExportRows,
  isInventoryBlankFormat,
} from '../../../services/exportService';
import { ExportFormat, RevisionBundle } from '../../../types/inventory';
import { ModalShell } from './ModalShell';

interface ExportModalProps {
  isOpen: boolean;
  bundle: RevisionBundle;
  onClose: () => void;
  onExport: (format: ExportFormat) => void;
}

export function ExportModal({ isOpen, bundle, onClose, onExport }: ExportModalProps) {
  const sourceFormat = bundle.revision.source_format ?? 'manual';
  const defaultFormat: ExportFormat | null =
    sourceFormat === 'pdf' ? 'pdf' : sourceFormat === 'excel' ? 'xlsx' : null;

  const [selectedFormat, setSelectedFormat] = useState<ExportFormat | null>(defaultFormat);

  useEffect(() => {
    if (isOpen) {
      setSelectedFormat(defaultFormat);
    }
  }, [isOpen, bundle.revision.id, defaultFormat]);

  const consolidatedRows = useMemo(() => buildConsolidatedExportRows(bundle), [bundle]);
  const isBlankLayout = useMemo(
    () => isInventoryBlankFormat(bundle, consolidatedRows),
    [bundle, consolidatedRows]
  );
  const uniqueCount = consolidatedRows.length;
  const nonZeroCount = useMemo(
    () => consolidatedRows.filter((r) => (r.actual_qty ?? 0) > 0).length,
    [consolidatedRows]
  );

  const triggerExport = (format: ExportFormat) => {
    onExport(format);
    onClose();
  };

  const handleCardClick = (format: ExportFormat) => {
    if (defaultFormat === null) {
      triggerExport(format);
    } else {
      setSelectedFormat(format);
    }
  };

  const fileBase = `Ревизия_${formatDateFilename(bundle.revision.revision_date)}`;
  const dateRu = formatDateRu(bundle.revision.revision_date);

  const isXlsxSelected = selectedFormat === 'xlsx';
  const isPdfSelected = selectedFormat === 'pdf';
  const blankMeta = bundle.revision.blank_meta;
  const columnsLabel = isBlankLayout
    ? 'Код, Штрихкод, Наименование, Ед. изм., Остаток фактический, Отметки'
    : '№, Наименование, Факт, Ед. изм.';

  return (
    <ModalShell
      isOpen={isOpen}
      title="Экспорт итоговой ведомости"
      subtitle={`Единый сводный список по всей ревизии от ${dateRu} без разбивки по комнатам`}
      onClose={onClose}
      maxWidthClass="sm:max-w-lg"
    >
      <div className="space-y-4">
        <div className="p-3.5 rounded-xl bg-[#0D1117] border border-[#30363D] space-y-1">
          <div className="text-xs sm:text-sm font-medium text-[#F0F6FC]">
            Уникальных позиций в ведомости:{' '}
            <span className="tabular-nums text-[#10B981] font-semibold">{uniqueCount}</span>
          </div>
          <p className="text-xs text-[#8B949E]">
            Суммируются актуальные остатки из {bundle.zones.length} комнат (с ненулевым остатком:{' '}
            {nonZeroCount} из {uniqueCount}).
          </p>
          {isBlankLayout && (
            <p className="text-[11px] text-[#60A5FA] pt-0.5">
              Форма выгрузки: «{blankMeta?.docTitle || 'Бланк инвентаризации'}»
              {blankMeta?.warehouse ? ` · ${blankMeta.warehouse}` : ''}
            </p>
          )}
        </div>

        {defaultFormat !== null && (
          <div className="px-3 py-2 rounded-xl bg-[#161B22] border border-[#30363D] text-xs text-[#C9D1D9]">
            {sourceFormat === 'pdf'
              ? 'Бланк загружен из PDF — по умолчанию выбран PDF (.pdf). Можно переключиться на Excel.'
              : 'Бланк загружен из таблицы — по умолчанию выбран Excel (.xlsx). Можно переключиться на PDF.'}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          <button
            type="button"
            onClick={() => handleCardClick('xlsx')}
            aria-pressed={defaultFormat !== null ? isXlsxSelected : undefined}
            className={`relative flex flex-col items-start gap-1 p-4 rounded-xl text-left transition-colors cursor-pointer border ${
              isXlsxSelected
                ? 'bg-[#10B981]/10 border-[#10B981] ring-1 ring-[#10B981]/40'
                : 'bg-[#0D1117] hover:bg-[#1C2128] border-[#30363D] hover:border-[#10B981]'
            }`}
          >
            <div className="w-full flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[#10B981] font-semibold text-sm">
                <FileSpreadsheet className="w-5 h-5" />
                <span>Excel (.xlsx)</span>
              </div>
              {isXlsxSelected && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#10B981]">
                  <Check className="w-3.5 h-3.5" />
                </span>
              )}
            </div>
            <span className="text-xs text-[#8B949E]">Колонки: {columnsLabel}</span>
            <span className="text-[11px] tabular-nums text-[#6E7681] mt-1">
              {fileBase}.xlsx
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleCardClick('pdf')}
            aria-pressed={defaultFormat !== null ? isPdfSelected : undefined}
            className={`relative flex flex-col items-start gap-1 p-4 rounded-xl text-left transition-colors cursor-pointer border ${
              isPdfSelected
                ? 'bg-[#2563EB]/12 border-[#2563EB] ring-1 ring-[#2563EB]/40'
                : 'bg-[#0D1117] hover:bg-[#1C2128] border-[#30363D] hover:border-[#2563EB]'
            }`}
          >
            <div className="w-full flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[#60A5FA] font-semibold text-sm">
                <FileText className="w-5 h-5" />
                <span>Печатный PDF (.pdf)</span>
              </div>
              {isPdfSelected && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#60A5FA]">
                  <Check className="w-3.5 h-3.5" />
                </span>
              )}
            </div>
            <span className="text-xs text-[#8B949E]">
              {isBlankLayout
                ? 'Оригинальная форма бланка с кодами, порядком строк и фактическими остатками'
                : 'Сводный бланк с датой и суммой по всем комнатам'}
            </span>
            <span className="text-[11px] tabular-nums text-[#6E7681] mt-1">
              {fileBase}.pdf
            </span>
          </button>
        </div>

        {defaultFormat !== null && selectedFormat && (
          <div className="flex items-center justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-xl bg-[#21262D] hover:bg-[#30363D] text-sm font-medium text-[#C9D1D9] cursor-pointer"
            >
              Отмена
            </button>
            <button
              type="button"
              onClick={() => triggerExport(selectedFormat)}
              className={`min-h-[44px] px-5 rounded-xl text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors ${
                selectedFormat === 'xlsx'
                  ? 'bg-[#10B981] hover:bg-[#059669] text-[#052E1E]'
                  : 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white'
              }`}
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>
                {selectedFormat === 'xlsx' ? 'Выгрузить Excel (.xlsx)' : 'Выгрузить PDF (.pdf)'}
              </span>
            </button>
          </div>
        )}
      </div>
    </ModalShell>
  );
}
