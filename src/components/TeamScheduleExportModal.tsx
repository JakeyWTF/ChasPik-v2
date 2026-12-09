import React, { useEffect, useState } from 'react';
import { X, FileSpreadsheet, FileText, Check, Clock, Wallet } from 'lucide-react';
import { triggerHaptic } from '../lib/telegram';
import { useLanguage } from '../contexts/LanguageContext';
import { pluralize } from '../lib/i18n';

interface TeamScheduleExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  pointName: string;
  pointCode?: string;
  periodLabel: string;
  shiftsCount: number;
  plannedHours: number;
  plannedEarnings: number;
  currencySymbol: string;
  isSuperadmin?: boolean;
  onExport: (format: 'excel' | 'csv') => void;
}

export const TeamScheduleExportModal: React.FC<TeamScheduleExportModalProps> = ({
  isOpen,
  onClose,
  pointName,
  pointCode,
  periodLabel,
  shiftsCount,
  plannedHours,
  plannedEarnings,
  currencySymbol,
  isSuperadmin = false,
  onExport,
}) => {
  const { lang, locale, t } = useLanguage();
  const [downloadedFormat, setDownloadedFormat] = useState<'excel' | 'csv' | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setDownloadedFormat(null);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const shiftsWord = pluralize(lang, shiftsCount, {
    ruOne: t.plurals.shiftOne,
    ruFew: t.plurals.shiftFew,
    ruMany: t.plurals.shiftMany,
    enOne: t.plurals.shiftOne,
    enMany: t.plurals.shiftMany,
  });

  const hoursWord = pluralize(lang, plannedHours, {
    ruOne: t.plurals.hourOne,
    ruFew: t.plurals.hourFew,
    ruMany: t.plurals.hourMany,
    enOne: t.plurals.hourOne,
    enMany: t.plurals.hourMany,
  });

  const pointDisplay =
    pointCode && pointName && pointName !== pointCode
      ? `${pointName} (${pointCode})`
      : pointName || pointCode || t.common.point;

  const handleTriggerExport = (format: 'excel' | 'csv') => {
    onExport(format);
    setDownloadedFormat(format);
    setTimeout(() => {
      setDownloadedFormat((prev) => (prev === format ? null : prev));
    }, 2500);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={t.teamSchedule.exportModalTitle}
    >
      <div
        className="w-full max-w-md bg-white dark:bg-neutral-900 border-t sm:border border-gray-200 dark:border-neutral-800 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile grab handle */}
        <div className="sm:hidden pt-2.5 pb-1 flex justify-center flex-shrink-0">
          <div className="w-10 h-1 rounded-full bg-gray-300 dark:bg-neutral-700" />
        </div>

        {/* Header */}
        <div className="px-4 pt-3 pb-3 border-b border-gray-100 dark:border-neutral-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center flex-shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-extrabold text-gray-900 dark:text-white truncate">
                {t.teamSchedule.exportModalTitle}
              </h2>
              <p className="text-xs font-medium text-gray-500 dark:text-neutral-400 truncate">
                {pointDisplay} · {periodLabel}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onClose();
            }}
            className="min-h-[40px] min-w-[40px] rounded-xl bg-gray-100 dark:bg-neutral-800 hover:bg-gray-200 dark:hover:bg-neutral-700 text-gray-500 dark:text-neutral-300 flex items-center justify-center transition cursor-pointer flex-shrink-0"
            aria-label={t.common.close}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3.5">
          {/* Point & Period metadata */}
          <div className="p-3 rounded-2xl bg-gray-50 dark:bg-neutral-800/60 border border-gray-200/80 dark:border-neutral-800 space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-gray-500 dark:text-neutral-400 font-medium">
                {t.teamSchedule.exportModalPointLabel}
              </span>
              <span className="font-bold text-gray-900 dark:text-white truncate max-w-[230px]">
                {pointDisplay}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-gray-500 dark:text-neutral-400 font-medium">
                {t.teamSchedule.exportModalPeriodLabel}
              </span>
              <span className="font-bold text-gray-900 dark:text-white">{periodLabel}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-gray-500 dark:text-neutral-400 font-medium">
                {t.teamSchedule.exportModalShiftsLabel}
              </span>
              <span className="font-mono font-bold tabular-nums text-gray-900 dark:text-white">
                {shiftsCount} {shiftsWord}
              </span>
            </div>
          </div>

          {/* Summary Preview Cards */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="p-3.5 rounded-2xl bg-gray-50 dark:bg-neutral-800/70 border border-gray-200/80 dark:border-neutral-800">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-500 dark:text-neutral-400">
                <Clock className="w-3.5 h-3.5 text-blue-500" />
                <span>{t.teamSchedule.exportModalHoursPreview}</span>
              </div>
              <div className="mt-1.5 text-lg font-extrabold font-mono tabular-nums text-gray-900 dark:text-white">
                {plannedHours} {hoursWord}
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-blue-700 dark:text-blue-300">
                <Wallet className="w-3.5 h-3.5" />
                <span>
                  {isSuperadmin
                    ? t.teamSchedule.exportModalAdminPayPreview
                    : t.teamSchedule.exportModalPayPreview}
                </span>
              </div>
              <div className="mt-1.5 text-lg font-extrabold font-mono tabular-nums text-blue-900 dark:text-blue-100">
                ~ {Math.round(plannedEarnings).toLocaleString(locale)} {currencySymbol}
              </div>
            </div>
          </div>

          {shiftsCount === 0 && (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 text-xs font-medium text-amber-800 dark:text-amber-300 text-center">
              {t.teamSchedule.exportModalEmptyNotice}
            </div>
          )}

          {/* Export Format Buttons */}
          <div className="space-y-2 pt-0.5">
            <button
              type="button"
              onClick={() => handleTriggerExport('excel')}
              className="w-full py-3.5 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-500 active:scale-[0.99] text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/20 transition cursor-pointer"
            >
              {downloadedFormat === 'excel' ? (
                <>
                  <Check className="w-4 h-4" />
                  <span>{t.teamSchedule.exportModalDownloadedExcel}</span>
                </>
              ) : (
                <>
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>{t.teamSchedule.exportModalExcelBtn}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleTriggerExport('csv')}
              className="w-full py-3 px-4 rounded-2xl bg-gray-100 hover:bg-gray-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 active:scale-[0.99] text-gray-800 dark:text-gray-100 font-extrabold text-sm flex items-center justify-center gap-2 border border-gray-200 dark:border-neutral-700 transition cursor-pointer"
            >
              {downloadedFormat === 'csv' ? (
                <>
                  <Check className="w-4 h-4 text-emerald-500" />
                  <span>{t.teamSchedule.exportModalDownloadedCsv}</span>
                </>
              ) : (
                <>
                  <FileText className="w-4 h-4 text-gray-500 dark:text-neutral-300" />
                  <span>{t.teamSchedule.exportModalCsvBtn}</span>
                </>
              )}
            </button>

            <p className="text-[11px] text-center text-gray-500 dark:text-neutral-400 leading-snug px-2">
              {t.teamSchedule.exportModalCsvHint}
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 pb-4 pt-1">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onClose();
            }}
            className="w-full py-2.5 px-4 rounded-2xl bg-gray-100 dark:bg-neutral-800/80 hover:bg-gray-200 dark:hover:bg-neutral-800 text-gray-700 dark:text-neutral-300 font-bold text-sm transition cursor-pointer"
          >
            {t.common.close}
          </button>
        </div>
      </div>
    </div>
  );
};
