import React, { useState, useEffect } from 'react';
import { X, Check, Copy, Layers, PlusCircle } from 'lucide-react';
import { LinkedPointAccount, MonthStats, User } from '../types';
import { getPointColorTheme } from '../lib/pointColors';
import { getCurrencyCode, getCurrencySymbol } from '../lib/currency';
import { triggerHaptic } from '../lib/telegram';
import { useLanguage } from '../contexts/LanguageContext';
import { pluralize } from '../lib/i18n';

interface PointsManagerModalProps {
  isOpen: boolean;
  accounts: LinkedPointAccount[];
  currentUser: User;
  activePointCode: string;
  isAllPointsSelected: boolean;
  monthName: string;
  multiPointStats: MonthStats;
  statsByPoint: Record<string, MonthStats>;
  onClose: () => void;
  onSelectAllPoints: () => void;
  onSelectPoint: (account: LinkedPointAccount) => void;
  onAddPoint: () => void;
}

export const PointsManagerModal: React.FC<PointsManagerModalProps> = ({
  isOpen,
  accounts,
  currentUser,
  activePointCode,
  isAllPointsSelected,
  monthName,
  multiPointStats,
  statsByPoint,
  onClose,
  onSelectAllPoints,
  onSelectPoint,
  onAddPoint,
}) => {
  const { lang, locale, t } = useLanguage();
  const [copiedPointCode, setCopiedPointCode] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const effectiveAccounts: LinkedPointAccount[] =
    accounts.length > 0
      ? accounts
      : currentUser.workplace_code
      ? [
          {
            user: currentUser,
            workplace: {
              id: currentUser.workplace_id || currentUser.workplace_code,
              code: currentUser.workplace_code,
              name: currentUser.workplace_name || currentUser.workplace_code,
            },
          },
        ]
      : [];

  const pointsWord = pluralize(lang, effectiveAccounts.length, {
    ruOne: t.plurals.pointOne,
    ruFew: t.plurals.pointFew,
    ruMany: t.plurals.pointMany,
    enOne: t.plurals.pointOne,
    enMany: t.plurals.pointMany,
  });

  const allCurrencyCodes = new Set(
    effectiveAccounts.map((acc) => getCurrencyCode(acc.user.currency || currentUser.currency))
  );
  const singleCurrencyCode =
    allCurrencyCodes.size <= 1
      ? getCurrencyCode(effectiveAccounts[0]?.user.currency || currentUser.currency)
      : null;
  const primaryCurrencySymbol = getCurrencySymbol(singleCurrencyCode || currentUser.currency);

  const totalShiftsWord = pluralize(lang, multiPointStats.shiftsCount, {
    ruOne: t.plurals.shiftOne,
    ruFew: t.plurals.shiftFew,
    ruMany: t.plurals.shiftMany,
    enOne: t.plurals.shiftOne,
    enMany: t.plurals.shiftMany,
  });

  const handleCopyCode = (e: React.MouseEvent, code: string) => {
    e.stopPropagation();
    triggerHaptic('light');
    navigator.clipboard.writeText(code);
    setCopiedPointCode(code);
    setTimeout(() => {
      setCopiedPointCode((prev) => (prev === code ? null : prev));
    }, 1800);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={t.pointsModal.title}
    >
      <div
        className="w-full max-w-md bg-white dark:bg-neutral-900 border-t sm:border border-gray-200 dark:border-neutral-800 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh] animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile grab handle */}
        <div className="sm:hidden pt-2.5 pb-1 flex justify-center flex-shrink-0">
          <div className="w-10 h-1 rounded-full bg-gray-300 dark:bg-neutral-700" />
        </div>

        {/* Header */}
        <div className="px-4 pt-3 pb-3 border-b border-gray-100 dark:border-neutral-800 flex items-center justify-between gap-2 flex-shrink-0">
          <div className="min-w-0">
            <h2 className="text-base font-extrabold text-gray-900 dark:text-white truncate">
              {t.pointsModal.title}
            </h2>
            <p className="text-[11px] font-medium text-gray-500 dark:text-neutral-400 truncate mt-0.5">
              {t.pointsModal.summaryForMonthPrefix} {monthName}
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onClose();
            }}
            className="min-h-[40px] min-w-[40px] rounded-xl bg-gray-100 dark:bg-neutral-800 hover:bg-gray-200 dark:hover:bg-neutral-700 text-gray-500 dark:text-neutral-300 flex items-center justify-center transition cursor-pointer flex-shrink-0"
            aria-label={t.pointsModal.closeAria}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="px-4 py-3.5 space-y-3.5 overflow-y-auto flex-1">
          {/* Option 1: All Points */}
          <button
            type="button"
            onClick={() => {
              triggerHaptic('medium');
              onSelectAllPoints();
              onClose();
            }}
            className={`w-full p-3.5 rounded-2xl border text-left transition flex items-center justify-between gap-3 cursor-pointer active:scale-[0.99] ${
              isAllPointsSelected
                ? 'bg-teal-50/90 dark:bg-teal-950/50 border-teal-400 dark:border-teal-600/80 shadow-sm'
                : 'bg-gray-50/80 dark:bg-neutral-800/60 border-gray-200 dark:border-neutral-800 hover:bg-gray-100 dark:hover:bg-neutral-800'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 ${
                  isAllPointsSelected
                    ? 'bg-teal-600 text-white shadow-sm'
                    : 'bg-white dark:bg-neutral-900 text-teal-600 dark:text-teal-400 border border-gray-200 dark:border-neutral-700'
                }`}
              >
                <Layers className="w-5 h-5" />
              </div>

              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-sm font-extrabold text-gray-900 dark:text-white">
                    {t.dashboard.allPointsLabel}
                  </span>
                  <span className="text-xs font-semibold text-gray-500 dark:text-neutral-400 tabular-nums">
                    · {effectiveAccounts.length} {pointsWord}
                  </span>
                </div>
                <div className="text-[11px] text-gray-500 dark:text-neutral-400 truncate mt-0.5">
                  {t.pointsModal.allPointsCalendarHint}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2.5 flex-shrink-0">
              <div className="text-right">
                <div className="text-xs font-extrabold font-mono tabular-nums text-gray-900 dark:text-white">
                  {singleCurrencyCode
                    ? `${multiPointStats.totalEarned.toLocaleString(locale)} ${primaryCurrencySymbol}`
                    : `${multiPointStats.totalHours} ${t.common.hoursShort}`}
                </div>
                <div className="text-[11px] font-mono tabular-nums text-gray-500 dark:text-neutral-400">
                  {multiPointStats.totalHours} {t.common.hoursShort} · {multiPointStats.shiftsCount} {totalShiftsWord}
                </div>
              </div>

              {isAllPointsSelected && (
                <div className="w-6 h-6 rounded-full bg-teal-600 text-white flex items-center justify-center flex-shrink-0">
                  <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                </div>
              )}
            </div>
          </button>

          {/* Section 2: Connected Locations List */}
          <div className="space-y-2">
            <div className="px-1 flex items-center justify-between text-[11px] font-bold text-gray-500 dark:text-neutral-400">
              <span>{t.pointsModal.connectedLocationsLabel}</span>
              <span className="font-mono tabular-nums">{effectiveAccounts.length}</span>
            </div>

            <div className="space-y-2">
              {effectiveAccounts.map((acc) => {
                const code = acc.workplace.code;
                const theme = getPointColorTheme(code, effectiveAccounts);
                const isActive = !isAllPointsSelected && activePointCode === code;
                const ptStats = statsByPoint[code] || {
                  totalEarned: 0,
                  totalHours: 0,
                  shiftsCount: 0,
                };
                const ptCurrencySymbol = getCurrencySymbol(
                  acc.user.currency || currentUser.currency
                );
                const isCopied = copiedPointCode === code;
                const ptShiftsWord = pluralize(lang, ptStats.shiftsCount, {
                  ruOne: t.plurals.shiftOne,
                  ruFew: t.plurals.shiftFew,
                  ruMany: t.plurals.shiftMany,
                  enOne: t.plurals.shiftOne,
                  enMany: t.plurals.shiftMany,
                });

                return (
                  <div
                    key={`pm-${code}-${acc.user.id}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      triggerHaptic('medium');
                      onSelectPoint(acc);
                      onClose();
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        triggerHaptic('medium');
                        onSelectPoint(acc);
                        onClose();
                      }
                    }}
                    className={`w-full p-3.5 rounded-2xl border text-left transition flex items-center justify-between gap-2.5 cursor-pointer active:scale-[0.99] ${
                      isActive
                        ? 'bg-teal-50/85 dark:bg-teal-950/45 border-teal-400 dark:border-teal-600/80 shadow-sm'
                        : 'bg-gray-50/70 dark:bg-neutral-800/50 border-gray-200/80 dark:border-neutral-800 hover:bg-gray-100 dark:hover:bg-neutral-800'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <span className={`w-3 h-3 rounded-full mt-1 flex-shrink-0 ${theme.dot}`} />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-extrabold text-gray-900 dark:text-white truncate">
                          {acc.workplace.name || code}
                        </div>
                        <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                          <span className="text-[11px] font-mono font-bold text-teal-700 dark:text-teal-300">
                            {code}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => handleCopyCode(e, code)}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-white dark:bg-neutral-900 border border-gray-200 dark:border-neutral-700 text-[10px] font-semibold text-gray-600 dark:text-neutral-300 hover:text-teal-600 dark:hover:text-teal-400 transition cursor-pointer"
                            title={t.pointsModal.copyCodeTitle}
                            aria-label={`${t.pointsModal.copyCodeTitle} ${code}`}
                          >
                            {isCopied ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-500" />
                                <span className="text-emerald-600 dark:text-emerald-400">
                                  {t.common.copied}
                                </span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>{t.common.copy}</span>
                              </>
                            )}
                          </button>
                          {acc.user.role_title && (
                            <span className="text-[11px] text-gray-500 dark:text-neutral-400 truncate">
                              · {acc.user.role_title}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 flex-shrink-0">
                      <div className="text-right">
                        <div className="text-xs font-extrabold font-mono tabular-nums text-gray-900 dark:text-white">
                          {ptStats.totalEarned.toLocaleString(locale)} {ptCurrencySymbol}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-gray-500 dark:text-neutral-400">
                          {ptStats.totalHours} {t.common.hoursShort} · {ptStats.shiftsCount} {ptShiftsWord}
                        </div>
                      </div>

                      {isActive && (
                        <div className="w-6 h-6 rounded-full bg-teal-600 text-white flex items-center justify-center flex-shrink-0">
                          <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer CTA */}
        <div className="p-4 border-t border-gray-100 dark:border-neutral-800 bg-gray-50/70 dark:bg-neutral-900/95 flex-shrink-0">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              onClose();
              onAddPoint();
            }}
            className="w-full py-3 px-4 rounded-2xl bg-blue-600 hover:bg-blue-500 active:scale-[0.99] text-white font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-blue-600/20 transition cursor-pointer"
          >
            <PlusCircle className="w-4 h-4 flex-shrink-0" />
            <span>{t.pointsModal.addPointBtn}</span>
          </button>
          <p className="text-center text-[11px] text-gray-500 dark:text-neutral-400 mt-1.5">
            {t.pointsModal.addPointSub}
          </p>
        </div>
      </div>
    </div>
  );
};
