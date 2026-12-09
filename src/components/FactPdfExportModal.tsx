import React, { useState, useEffect } from 'react';
import { X, FileDown, Check, Loader2, Clock, CalendarCheck } from 'lucide-react';
import { CurrencyCode, LinkedPointAccount, Shift, User } from '../types';
import { getCurrencyCode, getCurrencySymbol } from '../lib/currency';
import { triggerHaptic } from '../lib/telegram';
import { useLanguage } from '../contexts/LanguageContext';
import { pluralize } from '../lib/i18n';
import { generateFactShiftsPdf } from '../lib/pdfExport';

interface FactPdfExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  shifts: Shift[];
  monthStr: string; // YYYY-MM
  periodLabel: string; // e.g. "Декабрь 2026"
  selectedPointFilter: string; // 'ALL' or point_code
  currentUser: User;
  linkedAccounts: LinkedPointAccount[];
  totalHours: number;
  totalEarned: number;
}

export const FactPdfExportModal: React.FC<FactPdfExportModalProps> = ({
  isOpen,
  onClose,
  shifts,
  monthStr,
  periodLabel,
  selectedPointFilter,
  currentUser,
  linkedAccounts,
  totalHours,
  totalEarned,
}) => {
  const { lang, locale, t } = useLanguage();
  const [isGenerating, setIsGenerating] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setDownloaded(false);
    setErrorMsg('');

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  // Strictly actual worked shifts in the active selected calendar month
  const factMonthShifts = shifts
    .filter((s) => s.date.startsWith(monthStr) && !s.is_day_off)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.start_time || '').localeCompare(b.start_time || ''));

  const activeFilterAccount =
    selectedPointFilter !== 'ALL'
      ? linkedAccounts.find((a) => a.workplace.code === selectedPointFilter)
      : undefined;

  const pointLabel =
    selectedPointFilter === 'ALL' && linkedAccounts.length > 1
      ? t.dashboard.allPointsLabel
      : activeFilterAccount
      ? `${activeFilterAccount.workplace.name || activeFilterAccount.workplace.code} (${activeFilterAccount.workplace.code})`
      : currentUser.workplace_name && currentUser.workplace_name !== currentUser.workplace_code
      ? `${currentUser.workplace_name} (${currentUser.workplace_code})`
      : currentUser.workplace_code || t.dashboard.allPointsLabel;

  const currencyCode: CurrencyCode = getCurrencyCode(
    activeFilterAccount?.user.currency || currentUser.currency
  );
  const currencySymbol = getCurrencySymbol(currencyCode);

  const shiftsWord = pluralize(lang, factMonthShifts.length, {
    ruOne: t.plurals.shiftOne,
    ruFew: t.plurals.shiftFew,
    ruMany: t.plurals.shiftMany,
    enOne: t.plurals.shiftOne,
    enMany: t.plurals.shiftMany,
  });

  const hoursWord = pluralize(lang, totalHours, {
    ruOne: t.plurals.hourOne,
    ruFew: t.plurals.hourFew,
    ruMany: t.plurals.hourMany,
    enOne: t.plurals.hourOne,
    enMany: t.plurals.hourMany,
  });

  const handleDownloadPdf = async () => {
    try {
      setIsGenerating(true);
      setErrorMsg('');
      triggerHaptic('medium');

      const employeeName =
        activeFilterAccount?.user.name ||
        currentUser.name ||
        currentUser.username ||
        t.common.employee;

      const isAllPointsMode = selectedPointFilter === 'ALL' && linkedAccounts.length > 1;
      await generateFactShiftsPdf({
        shifts: factMonthShifts,
        monthStr,
        periodLabel,
        pointLabel,
        pointCodeForFilename: isAllPointsMode
          ? 'ALL'
          : activeFilterAccount?.workplace.code || currentUser.workplace_code || 'ALL',
        includePointColumn: true,
        employeeName,
        totalHours,
        totalEarned,
        currencyCode,
        linkedAccounts,
        lang,
      });

      triggerHaptic('success');
      setDownloaded(true);
      setTimeout(() => setDownloaded(false), 2600);
    } catch (err: any) {
      console.error('PDF export error:', err);
      triggerHaptic('error');
      setErrorMsg(err?.message || t.pdfExport.errorGenerating);
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={t.pdfExport.modalTitle}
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
              <FileDown className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-extrabold text-gray-900 dark:text-white truncate">
                {t.pdfExport.modalTitle}
              </h2>
              <p className="text-xs font-medium text-gray-500 dark:text-neutral-400 truncate">
                {periodLabel} · {pointLabel}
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
            aria-label={t.pdfExport.closeAria}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 space-y-3.5">
          {/* Period & Filter meta */}
          <div className="p-3 rounded-2xl bg-gray-50 dark:bg-neutral-800/60 border border-gray-200/80 dark:border-neutral-800 space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-gray-500 dark:text-neutral-400 font-medium">
                {t.pdfExport.periodLabel}
              </span>
              <span className="font-bold text-gray-900 dark:text-white">{periodLabel}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-gray-500 dark:text-neutral-400 font-medium">
                {t.pdfExport.pointFilterLabel}
              </span>
              <span className="font-bold text-gray-900 dark:text-white truncate max-w-[230px]">
                {pointLabel}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-gray-500 dark:text-neutral-400 font-medium">
                {t.pdfExport.actualShiftsCount}
              </span>
              <span className="font-mono font-bold tabular-nums text-gray-900 dark:text-white">
                {factMonthShifts.length} {shiftsWord}
              </span>
            </div>
          </div>

          {/* Summary Preview Cards */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="p-3.5 rounded-2xl bg-gray-50 dark:bg-neutral-800/70 border border-gray-200/80 dark:border-neutral-800">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-gray-500 dark:text-neutral-400">
                <Clock className="w-3.5 h-3.5 text-blue-500" />
                <span>{t.pdfExport.workedHoursPreview}</span>
              </div>
              <div className="mt-1.5 text-lg font-extrabold font-mono tabular-nums text-gray-900 dark:text-white">
                {totalHours} {hoursWord}
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800/60">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-blue-700 dark:text-blue-300">
                <CalendarCheck className="w-3.5 h-3.5" />
                <span>{t.pdfExport.earnedTotalPreview}</span>
              </div>
              <div className="mt-1.5 text-lg font-extrabold font-mono tabular-nums text-blue-900 dark:text-blue-100">
                {Math.round(totalEarned).toLocaleString(locale)} {currencySymbol}
              </div>
            </div>
          </div>

          {factMonthShifts.length === 0 && (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 text-xs font-medium text-amber-800 dark:text-amber-300 text-center">
              {t.pdfExport.emptyMonthNotice}
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/60 text-xs font-semibold text-rose-700 dark:text-rose-300 text-center">
              {errorMsg}
            </div>
          )}
        </div>

        {/* Footer Buttons */}
        <div className="p-4 pt-2 flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onClose();
            }}
            className="flex-1 py-3 px-4 rounded-2xl bg-gray-100 dark:bg-neutral-800 hover:bg-gray-200 dark:hover:bg-neutral-700 text-gray-700 dark:text-neutral-200 font-bold text-sm transition cursor-pointer"
          >
            {t.common.close}
          </button>

          <button
            type="button"
            disabled={isGenerating}
            onClick={handleDownloadPdf}
            className={`flex-[1.6] py-3 px-4 rounded-2xl font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg transition cursor-pointer disabled:opacity-60 ${
              downloaded
                ? 'bg-emerald-600 text-white shadow-emerald-600/20'
                : 'bg-[#1E88E5] hover:bg-blue-500 active:scale-[0.99] text-white shadow-blue-600/25'
            }`}
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{t.pdfExport.generatingBtn}</span>
              </>
            ) : downloaded ? (
              <>
                <Check className="w-4 h-4" />
                <span>{t.pdfExport.downloadedBtn}</span>
              </>
            ) : (
              <>
                <FileDown className="w-4 h-4" />
                <span>{t.pdfExport.downloadBtn}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
