import React from 'react';
import { Zap, Clock, CalendarCheck, TrendingUp, Sparkles, ChevronRight, FileDown } from 'lucide-react';
import { MonthStats, User, LinkedPointAccount } from '../types';
import { triggerHaptic } from '../lib/telegram';
import { getCurrencySymbol, getCurrencyCode } from '../lib/currency';
import { useLanguage } from '../contexts/LanguageContext';
import { pluralize } from '../lib/i18n';

interface FinancialDashboardProps {
  stats: MonthStats;
  monthName: string;
  user: User | null;
  onOpenRateSettings: () => void;
  onOpenPdfExport?: () => void;
  isSuperadmin?: boolean;
  linkedAccounts?: LinkedPointAccount[];
  selectedPointFilter?: string; // 'ALL' or point_code
}

export const FinancialDashboard: React.FC<FinancialDashboardProps> = ({
  stats,
  monthName,
  user,
  onOpenRateSettings,
  onOpenPdfExport,
  isSuperadmin = false,
  linkedAccounts = [],
  selectedPointFilter = 'ALL',
}) => {
  const { lang, locale, t } = useLanguage();
  const avgPerShift = stats.shiftsCount > 0 ? Math.round(stats.totalEarned / stats.shiftsCount) : 0;
  const avgPerHour = stats.totalHours > 0 ? Math.round(stats.totalEarned / stats.totalHours) : 0;

  const activeFilterAccount =
    selectedPointFilter !== 'ALL'
      ? linkedAccounts.find((a) => a.workplace.code === selectedPointFilter)
      : undefined;

  const activeCurrencyCode = getCurrencyCode(activeFilterAccount?.user.currency || user?.currency);
  const currencySymbol = getCurrencySymbol(activeCurrencyCode);
  const hoursWord = pluralize(lang, stats.totalHours, {
    ruOne: t.plurals.hourOne,
    ruFew: t.plurals.hourFew,
    ruMany: t.plurals.hourMany,
    enOne: t.plurals.hourOne,
    enMany: t.plurals.hourMany,
  });

  return (
    <div className="px-4 pt-3 pb-2">
      {/* Main Blue Gradient Card */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#1E88E5] via-[#2196F3] to-[#1565C0] text-white p-5 shadow-lg shadow-blue-500/20">
        {/* Subtle decorative background glow */}
        <div className="absolute -right-6 -bottom-8 w-36 h-36 bg-white/10 rounded-full blur-2xl pointer-events-none" />
        <div className="absolute right-3 top-3 opacity-20 pointer-events-none">
          <Sparkles className="w-16 h-16" />
        </div>

        <div className="relative z-10">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-blue-100 text-xs font-semibold tracking-wide uppercase min-w-0">
              <Zap className="w-4 h-4 text-amber-300 fill-amber-300 flex-shrink-0" />
              <span className="truncate">{t.dashboard.earnedInPrefix} {monthName}:</span>
            </div>

            {user && !isSuperadmin && (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  onOpenRateSettings();
                }}
                className="text-[11px] font-medium text-white/90 bg-white/15 hover:bg-white/25 px-2.5 py-0.5 rounded-full flex items-center gap-1 backdrop-blur transition cursor-pointer flex-shrink-0"
              >
                <span>
                  {user.default_rate_type === 'hourly'
                    ? `${user.hourly_rate} ${currencySymbol}${t.common.perHourShort}`
                    : user.default_rate_type === 'percent'
                    ? `${user.sales_percent}%`
                    : t.dashboard.rateBadgeFallback}
                </span>
                <ChevronRight className="w-3 h-3 text-white/70" />
              </button>
            )}
          </div>

          {/* Total earned amount */}
          <div className="mt-2 flex items-baseline gap-1.5 flex-wrap">
            <span className="text-3xl sm:text-4xl font-extrabold tracking-tight font-sans tabular-nums">
              {stats.totalEarned.toLocaleString(locale)}
            </span>
            <span className="text-xl sm:text-2xl font-bold text-blue-100">{currencySymbol}</span>
            <span className="text-[11px] font-mono font-bold px-1.5 py-0.5 rounded bg-white/15 text-blue-100 self-center">
              {activeCurrencyCode}
            </span>
          </div>

          {/* Metrics row: hours (clickable PDF export) & shifts */}
          <div className="mt-4 pt-3 border-t border-white/20 grid grid-cols-2 gap-3 text-sm items-center">
            {onOpenPdfExport ? (
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  onOpenPdfExport();
                }}
                title={t.pdfExport.tapHintTitle}
                aria-label={t.pdfExport.tapHintTitle}
                className="group flex items-center justify-between gap-2 text-left rounded-xl bg-white/10 hover:bg-white/20 active:bg-white/25 active:scale-[0.98] border border-white/15 hover:border-white/30 px-2.5 py-1.5 transition cursor-pointer min-w-0"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <div className="w-7 h-7 rounded-lg bg-white/15 flex items-center justify-center flex-shrink-0">
                    <Clock className="w-4 h-4 text-white" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11px] text-blue-100 font-medium truncate">
                      {t.dashboard.workedLabel}
                    </div>
                    <div className="font-bold text-white text-sm truncate tabular-nums">
                      {stats.totalHours} {hoursWord}
                    </div>
                  </div>
                </div>
                <FileDown className="w-3.5 h-3.5 text-blue-100/85 group-hover:text-white flex-shrink-0 transition" />
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-white/15 flex items-center justify-center flex-shrink-0">
                  <Clock className="w-4 h-4 text-white" />
                </div>
                <div>
                  <div className="text-[11px] text-blue-100 font-medium">{t.dashboard.workedLabel}</div>
                  <div className="font-bold text-white text-sm tabular-nums">
                    {stats.totalHours} {hoursWord}
                  </div>
                </div>
              </div>
            )}

            <div className="flex items-center gap-2 px-1">
              <div className="w-7 h-7 rounded-lg bg-white/15 flex items-center justify-center flex-shrink-0">
                <CalendarCheck className="w-4 h-4 text-white" />
              </div>
              <div>
                <div className="text-[11px] text-blue-100 font-medium">{t.dashboard.shiftsCountLabel}</div>
                <div className="font-bold text-white text-sm tabular-nums">{stats.shiftsCount}</div>
              </div>
            </div>
          </div>

          {/* Sub-summary pill */}
          {stats.shiftsCount > 0 && (
            <div className="mt-3 text-[11px] text-blue-100/90 flex items-center justify-between bg-black/10 px-2.5 py-1.5 rounded-lg">
              <span className="flex items-center gap-1">
                <TrendingUp className="w-3.5 h-3.5 text-emerald-300" />
                {t.dashboard.avgShiftLabel} <b className="text-white font-semibold">{avgPerShift.toLocaleString(locale)} {currencySymbol}</b>
              </span>
              <span>
                {t.dashboard.avgPerHourLabel} <b className="text-white font-semibold">{avgPerHour.toLocaleString(locale)} {currencySymbol}</b>
              </span>
            </div>
          )}

          {/* Detailed Salary Breakdown if complex percentage or tips are present */}
          {stats.shiftsCount > 0 &&
            ((stats.personalPercentEarned ?? 0) > 0 ||
              (stats.sharedPercentEarned ?? 0) > 0 ||
              (stats.tipsTotal ?? 0) > 0) && (
              <div className="mt-3 pt-2.5 border-t border-white/20 text-[11px] space-y-1">
                <div className="text-[10px] uppercase font-bold text-blue-200 tracking-wider">
                  {t.dashboard.breakdownHeading}
                </div>
                <div className="grid grid-cols-2 gap-1.5 font-mono text-[11px]">
                  {(stats.baseEarned ?? 0) > 0 && (
                    <div className="bg-black/15 px-2 py-1 rounded flex justify-between">
                      <span className="text-blue-100 font-sans">{t.dashboard.baseBreakdown}</span>
                      <span className="font-bold">{(stats.baseEarned ?? 0).toLocaleString(locale)} {currencySymbol}</span>
                    </div>
                  )}
                  {(stats.personalPercentEarned ?? 0) > 0 && (
                    <div className="bg-black/15 px-2 py-1 rounded flex justify-between text-emerald-200">
                      <span className="font-sans">{t.dashboard.personalBreakdown}</span>
                      <span className="font-bold">
                        +{(stats.personalPercentEarned ?? 0).toLocaleString(locale)} {currencySymbol}
                      </span>
                    </div>
                  )}
                  {(stats.sharedPercentEarned ?? 0) > 0 && (
                    <div className="bg-black/15 px-2 py-1 rounded flex justify-between text-cyan-200">
                      <span className="font-sans">{t.dashboard.sharedBreakdown}</span>
                      <span className="font-bold">
                        +{(stats.sharedPercentEarned ?? 0).toLocaleString(locale)} {currencySymbol}
                      </span>
                    </div>
                  )}
                  {(stats.tipsTotal ?? 0) > 0 && (
                    <div className="bg-black/15 px-2 py-1 rounded flex justify-between text-amber-200">
                      <span className="font-sans">{t.dashboard.tipsBreakdown}</span>
                      <span className="font-bold">+{(stats.tipsTotal ?? 0).toLocaleString(locale)} {currencySymbol}</span>
                    </div>
                  )}
                </div>
              </div>
            )}
        </div>
      </div>
    </div>
  );
};

