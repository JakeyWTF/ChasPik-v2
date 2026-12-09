import React, { useState } from 'react';
import {
  Lock,
  Crown,
  Store,
  CheckCircle2,
  CircleDashed,
  RefreshCw,
  Users,
  ShieldCheck,
  MessageCircle,
  X,
  AlertCircle,
  Loader2,
  Eye,
} from 'lucide-react';
import { PointPremiumStatus, User } from '../types';
import { getTelegramUser, triggerHaptic } from '../lib/telegram';
import { useLanguage } from '../contexts/LanguageContext';
import {
  bindTelegramToCurrentUserInSupabase,
  setPointPremiumAccessBySuperadmin,
} from '../services/supabaseService';

interface PremiumAccessStubProps {
  currentUser: User | null;
  status: PointPremiumStatus;
  isSuperadmin?: boolean;
  isRefreshing?: boolean;
  onRefreshStatus: () => Promise<void>;
  onUserUpdated?: (user: User) => void;
  onSuperadminBypass?: () => void;
}

const TelegramIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z" />
  </svg>
);

export const PremiumAccessStub: React.FC<PremiumAccessStubProps> = ({
  currentUser,
  status,
  isSuperadmin = false,
  isRefreshing = false,
  onRefreshStatus,
  onUserUpdated,
  onSuperadminBypass,
}) => {
  const { t } = useLanguage();
  const pa = t.myShift.premiumAccess;

  const [isLinkingTg, setIsLinkingTg] = useState(false);
  const [isManualTgModalOpen, setIsManualTgModalOpen] = useState(false);
  const [manualTgId, setManualTgId] = useState('');
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');
  const [isUnlockingPoint, setIsUnlockingPoint] = useState(false);

  const requiredUsers = status.required_active_users || 3;
  const activeCount = Math.max(0, status.active_tg_users_count || 0);
  const cappedCount = Math.min(requiredUsers, activeCount);
  const progressPercent = Math.min(100, Math.round((cappedCount / requiredUsers) * 100));
  const remainingUsers = Math.max(0, requiredUsers - activeCount);
  const isThresholdMet = activeCount >= requiredUsers;

  const pointLabel =
    status.point_name && status.point_code && status.point_name !== status.point_code
      ? `${status.point_name} (${status.point_code})`
      : status.point_name || status.point_code || currentUser?.workplace_name || currentUser?.workplace_code || '';

  const performTelegramBind = async (tgPayload: {
    id: string | number;
    first_name?: string;
    last_name?: string;
    username?: string;
  }) => {
    if (!currentUser || isSuperadmin) return;
    setActionError('');
    setActionSuccess('');
    setIsLinkingTg(true);
    triggerHaptic('medium');

    try {
      const updatedUser = await bindTelegramToCurrentUserInSupabase({
        userId: currentUser.id,
        tgUser: tgPayload,
      });
      try {
        localStorage.setItem('chaspik_tg_id', String(tgPayload.id));
      } catch {}
      onUserUpdated?.(updatedUser);
      await onRefreshStatus();
      setIsManualTgModalOpen(false);
      setManualTgId('');
      setActionSuccess(pa.authTelegramLinkedSuccess);
      triggerHaptic('success');
    } catch (err: any) {
      triggerHaptic('error');
      setActionError(err?.message || t.errors.cannotGetTgId);
    } finally {
      setIsLinkingTg(false);
    }
  };

  const handleTelegramAuthClick = async () => {
    setActionError('');
    setActionSuccess('');
    const tgUser = getTelegramUser();
    if (tgUser?.id) {
      await performTelegramBind(tgUser);
      return;
    }

    // Outside Telegram WebApp (e.g. desktop browser): prompt for numeric Telegram ID
    triggerHaptic('light');
    setManualTgId(
      currentUser?.telegram_id && /^\d{4,}$/.test(currentUser.telegram_id)
        ? currentUser.telegram_id
        : ''
    );
    setIsManualTgModalOpen(true);
  };

  const handleManualTgSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = manualTgId.replace(/\D/g, '').trim();
    if (!/^\d{4,15}$/.test(cleaned)) {
      setActionError(pa.manualTgInvalidError);
      triggerHaptic('error');
      return;
    }
    await performTelegramBind({ id: cleaned });
  };

  const handleSuperadminUnlockPoint = async () => {
    if (!status.point_id && !status.point_code) return;
    setActionError('');
    setIsUnlockingPoint(true);
    triggerHaptic('medium');
    try {
      await setPointPremiumAccessBySuperadmin({
        pointId: status.point_id || status.point_code,
        enabled: true,
      });
      await onRefreshStatus();
      triggerHaptic('success');
    } catch (err: any) {
      triggerHaptic('error');
      setActionError(err?.message || t.superadmin.savePointError);
    } finally {
      setIsUnlockingPoint(false);
    }
  };

  return (
    <div className="px-4 py-3 pb-24 space-y-4">
      {/* Header */}
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-extrabold text-gray-900 dark:text-white font-sans">
              {t.myShift.title}
            </h2>
            <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-md bg-amber-100/90 dark:bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-300/80 dark:border-amber-500/30">
              <Crown className="w-3 h-3" />
              <span>{t.common.premiumBadge}</span>
            </span>
          </div>
        </div>
        <p className="text-xs text-gray-500 dark:text-neutral-400">{t.myShift.subtitle}</p>
      </div>

      {/* Active Point Pill */}
      {pointLabel && (
        <div className="px-3.5 py-2.5 rounded-2xl bg-neutral-100 dark:bg-neutral-800/60 border border-gray-200/80 dark:border-neutral-800 flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Store className="w-4 h-4 text-teal-500 flex-shrink-0" />
            <span className="text-gray-500 dark:text-neutral-400 font-medium flex-shrink-0">
              {t.myShift.modalPointHintPrefix}
            </span>
            <span className="font-bold text-gray-900 dark:text-white truncate">{pointLabel}</span>
          </div>
          <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 flex-shrink-0">
            <Lock className="w-2.5 h-2.5" />
            <span>{pa.badgeLocked}</span>
          </span>
        </div>
      )}

      {/* Main Stub Card */}
      <div className="p-4 sm:p-5 rounded-3xl bg-white dark:bg-neutral-900 border border-amber-200/80 dark:border-amber-800/40 shadow-sm space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-500 flex items-center justify-center flex-shrink-0">
            <Lock className="w-5 h-5" />
          </div>
          <div className="min-w-0 space-y-1">
            <h3 className="text-base font-extrabold text-gray-900 dark:text-white leading-snug">
              {pa.title}
            </h3>
            <p className="text-xs font-semibold text-amber-700 dark:text-amber-300 leading-relaxed">
              {pa.line1}
            </p>
          </div>
        </div>

        {/* Exact Instruction Message Block */}
        <div className="p-3.5 rounded-2xl bg-amber-50/75 dark:bg-amber-950/25 border border-amber-200/70 dark:border-amber-800/40 space-y-2 text-xs text-gray-800 dark:text-neutral-200 leading-relaxed">
          <p className="font-semibold flex items-start gap-2">
            <MessageCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
            <span>{pa.line2}</span>
          </p>
          <p className="text-gray-700 dark:text-neutral-300">{pa.line3}</p>
        </div>

        {/* Point Qualification Progress (X из 3) */}
        <div className="p-3.5 rounded-2xl bg-gray-50 dark:bg-neutral-800/60 border border-gray-200/80 dark:border-neutral-800 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Users className="w-4 h-4 text-teal-500 flex-shrink-0" />
              <span className="text-xs font-extrabold text-gray-900 dark:text-white truncate">
                {pa.progressTitle}
              </span>
            </div>
            <span
              className={`text-xs font-mono font-extrabold px-2.5 py-0.5 rounded-lg flex-shrink-0 ${
                isThresholdMet
                  ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                  : 'bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
              }`}
            >
              {activeCount} {pa.progressOfWord} {requiredUsers}
            </span>
          </div>

          <div className="w-full h-2.5 rounded-full bg-gray-200 dark:bg-neutral-700 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                isThresholdMet ? 'bg-emerald-500' : 'bg-[#1E88E5]'
              }`}
              style={{ width: `${progressPercent}%` }}
            />
          </div>

          <p
            className={`text-[11px] leading-snug font-medium ${
              isThresholdMet
                ? 'text-emerald-700 dark:text-emerald-300'
                : 'text-gray-500 dark:text-neutral-400'
            }`}
          >
            {isThresholdMet
              ? pa.progressReadyHint
              : `${pa.progressRemainingHintPrefix} ${remainingUsers}`}
          </p>
        </div>

        {/* Current Employee Readiness Checklist */}
        {!isSuperadmin && currentUser && (
          <div className="space-y-1.5">
            <div
              className={`px-3 py-2 rounded-xl border text-xs flex items-center gap-2 ${
                status.current_user_has_tg
                  ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-200/80 dark:border-emerald-800/40 text-emerald-700 dark:text-emerald-300'
                  : 'bg-gray-50 dark:bg-neutral-800/50 border-gray-200/80 dark:border-neutral-800 text-gray-600 dark:text-neutral-300'
              }`}
            >
              {status.current_user_has_tg ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-500 flex-shrink-0" />
              ) : (
                <CircleDashed className="w-4 h-4 text-amber-500 flex-shrink-0" />
              )}
              <span className="font-semibold">
                {status.current_user_has_tg
                  ? `${pa.tgLinkedStatusOk}${
                      currentUser.telegram_id ? ` (${currentUser.telegram_id})` : ''
                    }`
                  : pa.tgLinkedStatusMissing}
              </span>
            </div>

            <div
              className={`px-3 py-2 rounded-xl border text-xs flex items-center gap-2 ${
                status.current_user_has_activity
                  ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-200/80 dark:border-emerald-800/40 text-emerald-700 dark:text-emerald-300'
                  : 'bg-gray-50 dark:bg-neutral-800/50 border-gray-200/80 dark:border-neutral-800 text-gray-600 dark:text-neutral-300'
              }`}
            >
              {status.current_user_has_activity ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-500 flex-shrink-0" />
              ) : (
                <CircleDashed className="w-4 h-4 text-gray-400 flex-shrink-0" />
              )}
              <span className="font-semibold">
                {status.current_user_has_activity ? pa.activityStatusOk : pa.activityStatusMissing}
              </span>
            </div>
          </div>
        )}

        {/* Feedback Banners */}
        {actionError && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 text-xs font-semibold flex items-start gap-2">
            <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
            <span>{actionError}</span>
          </div>
        )}

        {actionSuccess && (
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 flex-shrink-0 mt-0.5" />
            <span>{actionSuccess}</span>
          </div>
        )}

        {/* Primary Action Buttons */}
        <div className="space-y-2 pt-1">
          {!isSuperadmin && (
            <button
              type="button"
              onClick={handleTelegramAuthClick}
              disabled={isLinkingTg}
              className={`w-full py-3 px-4 rounded-2xl font-extrabold text-sm flex items-center justify-center gap-2 transition cursor-pointer active:scale-[0.99] disabled:opacity-60 ${
                status.current_user_has_tg
                  ? 'bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100 dark:hover:bg-sky-900/50 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800/70'
                  : 'bg-[#229ED9] hover:bg-[#1e8ec4] text-white shadow-lg shadow-sky-500/20'
              }`}
            >
              {isLinkingTg ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{pa.authTelegramLinkingBtn}</span>
                </>
              ) : (
                <>
                  <TelegramIcon className="w-4 h-4 flex-shrink-0" />
                  <span>{pa.authTelegramBtn}</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              setActionError('');
              void onRefreshStatus();
            }}
            disabled={isRefreshing}
            className="w-full py-2.5 px-4 rounded-2xl bg-gray-100 dark:bg-neutral-800 hover:bg-gray-200 dark:hover:bg-neutral-700 active:scale-[0.99] text-gray-800 dark:text-gray-200 font-bold text-xs flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin text-teal-500' : ''}`} />
            <span>{pa.refreshStatusBtn}</span>
          </button>
        </div>

        {/* Superadmin Inline Controls when viewing a locked point */}
        {isSuperadmin && (
          <div className="pt-3 border-t border-gray-100 dark:border-neutral-800 space-y-2">
            <div className="flex items-start gap-2 text-[11px] text-purple-700 dark:text-purple-300 font-semibold">
              <ShieldCheck className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <span>{pa.superadminHint}</span>
            </div>
            <div className="grid grid-cols-1 gap-2">
              <button
                type="button"
                onClick={handleSuperadminUnlockPoint}
                disabled={isUnlockingPoint}
                className="w-full py-2.5 px-4 rounded-xl bg-purple-600 hover:bg-purple-700 active:scale-[0.99] text-white font-extrabold text-xs flex items-center justify-center gap-1.5 shadow-md shadow-purple-600/20 transition cursor-pointer disabled:opacity-60"
              >
                {isUnlockingPoint ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Crown className="w-3.5 h-3.5" />
                )}
                <span>{pa.superadminUnlockPointBtn}</span>
              </button>

              {onSuperadminBypass && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('light');
                    onSuperadminBypass();
                  }}
                  className="w-full py-2 px-3 rounded-xl border border-purple-200 dark:border-purple-800/60 bg-purple-50/70 dark:bg-purple-950/30 hover:bg-purple-100 dark:hover:bg-purple-900/40 text-purple-700 dark:text-purple-300 font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{pa.superadminPreviewBtn}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Browser Fallback Modal for Telegram ID entry */}
      {isManualTgModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
          onClick={() => !isLinkingTg && setIsManualTgModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label={pa.manualTgModalTitle}
        >
          <div
            className="w-full max-w-md bg-white dark:bg-neutral-900 border-t sm:border border-gray-200 dark:border-neutral-800 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sm:hidden pt-2.5 pb-1 flex justify-center">
              <div className="w-10 h-1 rounded-full bg-gray-300 dark:bg-neutral-700" />
            </div>

            <div className="px-4 pt-3 pb-3 border-b border-gray-100 dark:border-neutral-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-500/30 text-sky-500 flex items-center justify-center flex-shrink-0">
                  <TelegramIcon className="w-4 h-4" />
                </div>
                <h3 className="text-base font-extrabold text-gray-900 dark:text-white truncate">
                  {pa.manualTgModalTitle}
                </h3>
              </div>
              <button
                type="button"
                disabled={isLinkingTg}
                onClick={() => setIsManualTgModalOpen(false)}
                className="min-h-[40px] min-w-[40px] rounded-xl bg-gray-100 dark:bg-neutral-800 hover:bg-gray-200 dark:hover:bg-neutral-700 text-gray-500 dark:text-neutral-300 flex items-center justify-center transition cursor-pointer"
                aria-label={t.common.close}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleManualTgSubmit} className="p-4 space-y-4">
              <p className="text-xs text-gray-600 dark:text-neutral-300 leading-relaxed">
                {pa.manualTgModalDesc}
              </p>

              <div>
                <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">
                  {pa.manualTgInputLabel}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={manualTgId}
                  onChange={(e) => setManualTgId(e.target.value.replace(/\D/g, ''))}
                  placeholder={pa.manualTgInputPlaceholder}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 dark:border-neutral-700 bg-gray-50 dark:bg-neutral-800 text-sm font-mono font-bold text-gray-900 dark:text-white focus:ring-2 focus:ring-sky-500 outline-none"
                  required
                />
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={isLinkingTg}
                  onClick={() => setIsManualTgModalOpen(false)}
                  className="flex-1 py-3 rounded-2xl border border-gray-200 dark:border-neutral-700 text-xs font-bold text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-neutral-800 transition cursor-pointer"
                >
                  {t.common.cancel}
                </button>
                <button
                  type="submit"
                  disabled={isLinkingTg}
                  className="flex-[2] py-3 rounded-2xl bg-[#229ED9] hover:bg-[#1e8ec4] disabled:opacity-60 text-white text-xs font-extrabold shadow-lg shadow-sky-500/20 flex items-center justify-center gap-2 transition cursor-pointer"
                >
                  {isLinkingTg ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>{pa.authTelegramLinkingBtn}</span>
                    </>
                  ) : (
                    <>
                      <TelegramIcon className="w-4 h-4" />
                      <span>{pa.manualTgSubmitBtn}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
